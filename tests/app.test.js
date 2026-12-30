// Runs the real page in Chromium. npm install && npx playwright install chromium && npm test
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");
const jsQR = require("jsqr");

const PAGE = pathToFileURL(path.join(__dirname, "..", "index.html")).href;
const HEAD = "Asset ID,Serial Number,Device Type,Department,Location\n";
const OPTIONS = {
  qrLink: "https://example.com/assets/{id}", companyName: "Example Company", footerText: "Property of Example Company",
  labelSize: "small", sheetSize: "A4", showCompanyName: true, showDetails: true, showFooter: true, logoDataUrl: "",
};
let browser, page, errors;

before(async () => { browser = await chromium.launch(); });
after(() => browser.close());
beforeEach(async () => {
  await page?.context().close();
  page = await (await browser.newContext({ acceptDownloads: true, timezoneId: "Asia/Kolkata" })).newPage();
  errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(PAGE);
  await page.waitForSelector(".preview-canvas .asset-label");
});

const parse = (content) => page.evaluate(async (bytes) => {
  try { return await LabelGen.Data.parseAssetFile(new File([Uint8Array.from(bytes)], "assets")); } catch (error) { return { error: error.message }; }
}, [...(typeof content === "string" ? Buffer.from(content) : content)]);
const choose = (csv, name = "assets.csv") => page.setInputFiles("#assetFile", { name, mimeType: "text/csv", buffer: Buffer.from(csv) });
const exportFile = async (button) => { const [file] = await Promise.all([page.waitForEvent("download"), page.click(button)]); return { name: file.suggestedFilename(), bytes: fs.readFileSync(await file.path()) }; };
const list = (count) => HEAD + Array.from({ length: count }, (_, i) => `LAP-${String(i + 1).padStart(6, "0")},SER-${i + 1},Laptop,IT,HQ\n`).join("");
// Draws labels the way both exports do, and hands back each strip as pixels.
const draw = (rows, options = {}, scale = 6) => page.evaluate(async ([rows, options, scale]) => {
  const size = LabelGen.Label.getLabelDimensions(options.labelSize, options.customWidthMm, options.customHeightMm);
  const layout = LabelGen.Sheet.calculateGrid(size, options);
  const [places] = LabelGen.Sheet.planSheets(rows.length, layout, options.skipPlaces);
  const { strips, tooLong } = await LabelGen.Sheet.renderStrips(rows, places, options, layout, size, scale);
  const px = (mm) => Math.round(LabelGen.Label.mmToPx(mm) * scale);
  const cuts = places.map(({ place }) => {
    const at = LabelGen.Sheet.getLabelPosition(place, layout, size);
    const strip = strips.find((s) => at.yMm >= s.topMm - 0.01 && at.yMm < s.topMm + s.heightMm);
    const cut = document.createElement("canvas");
    cut.width = px(size.widthMm); cut.height = px(size.heightMm);
    cut.getContext("2d").drawImage(strip.canvas, -px(at.xMm), -px(at.yMm - strip.topMm));
    const data = cut.getContext("2d").getImageData(0, 0, cut.width, cut.height).data;
    let text = "";
    for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768));
    return { width: cut.width, height: cut.height, data: btoa(text) };
  });
  return { cuts, tooLong, strips: strips.length };
}, [rows, { ...OPTIONS, ...options }, scale]);
const scan = ({ width, height, data }) => jsQR(new Uint8ClampedArray(Buffer.from(data, "base64")), width, height)?.data;

test("a CSV keeps zeros, long numbers and things that look like dates", async () => {
  const { rows } = await parse(`${HEAD}000123,490154203237518,Phone,IT,A\n12-05,5E10,Laptop,IT,1/2\n`);
  assert.deepEqual(rows.map((r) => [r.assetId, r.serialNumber, r.location]), [["000123", "490154203237518", "A"], ["12-05", "5E10", "1/2"]]);
});

test("an Excel file keeps every digit of a long serial number", async () => {
  const bytes = await page.evaluate(() => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Notes"], ["nothing here"]]), "Read me");
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Asset ID", "Serial Number"], [1001, 490154203237518], ["0007", 123456789012]]), "Assets");
    return [...new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }))];
  });
  const { rows } = await parse(bytes);
  assert.deepEqual(rows.map((r) => [r.assetId, r.serialNumber]), [["1001", "490154203237518"], ["0007", "123456789012"]]);
});

test("every usual text encoding is read correctly", async () => {
  const text = `${HEAD}A1,S1,Laptop,Año,சென்னை\n`;
  for (const bytes of [Buffer.from(text), Buffer.from(`\ufeff${text}`), Buffer.from(`\ufeff${text}`, "utf16le")]) {
    const { rows } = await parse(bytes);
    assert.deepEqual([rows[0].department, rows[0].location], ["Año", "சென்னை"]);
  }
  const { rows } = await parse(Buffer.from(`${HEAD}A1,S1,Laptop,Año,x\n`, "latin1"));
  assert.equal(rows[0].department, "Año");
});

test("semicolons, a title above the table and other column names work", async () => {
  assert.equal((await parse("Asset ID;Serial Number;Location\nA1;S1;HQ\n")).rows[0].location, "HQ");
  const { rows } = await parse("Assets 2026,,\n,,\nAsset Tag,Serial No.,Dept\nA1,S1,IT\n");
  assert.deepEqual([rows[0].assetId, rows[0].serialNumber, rows[0].department], ["A1", "S1", "IT"]);
});

test("empty rows are ignored, incomplete and repeated ones are named", async () => {
  const { rows, warnings } = await parse(`${HEAD}A1,S1,,,\n,,,,\n\nA2,,,,\nA1,S3,,,\n,,,,\n`);
  assert.equal(rows.length, 2);
  assert.match(warnings[0], /row 5:/);
  assert.match(warnings[1], /more than once: A1/);
});

test("files that cannot be used say why", async () => {
  assert.match((await parse("")).error, /empty/);
  assert.match((await parse("Name,Serial Number\nx,y\n")).error, /“Asset ID”\.$/);
  assert.match((await parse("a,b\n1,2\n")).error, /“Asset ID” and one named “Serial Number”/);
});

test("each exported label has its own QR code that scans", async () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ assetId: `LAP-${i + 1}`, serialNumber: `S${i}`, deviceType: "Laptop", department: "IT", location: "HQ" }));
  const { cuts, strips } = await draw(rows);
  assert.ok(strips > 1, "a sheet is drawn in strips");
  assert.deepEqual(cuts.map(scan), rows.map((r) => `https://example.com/assets/${r.assetId}`));
});

test("every label size scans, narrow and tall ones too", async () => {
  const row = [{ assetId: "LAP-000001", serialNumber: "SAMPLE-0001", deviceType: "Laptop", department: "IT", location: "HEAD OFFICE" }];
  const sizes = [["extra-small"], ["small"], ["medium"], ["large"], ["a4-full"], ["custom", 25, 50], ["custom", 40, 40], ["custom", 90, 15]];
  for (const [labelSize, customWidthMm, customHeightMm] of sizes) {
    const { cuts, tooLong } = await draw(row, { labelSize, customWidthMm, customHeightMm }, labelSize === "a4-full" ? 2 : 6);
    assert.equal(scan(cuts[0]), "https://example.com/assets/LAP-000001", `${labelSize} ${customWidthMm ?? ""}`);
    assert.deepEqual(tooLong, [], `text fits on ${labelSize} ${customWidthMm ?? ""}`);
  }
});

test("a link with other letters has no hidden character in its code", async () => {
  const { cuts } = await draw([{ assetId: "A 1/ñ", serialNumber: "S" }], { qrLink: "https://example.com/சென்னை/{id}" });
  assert.equal(scan(cuts[0]), `https://example.com/${encodeURIComponent("சென்னை")}/A%201%2F%C3%B1`);
});

test("long text shrinks to fit in the export, and is reported when it cannot", async () => {
  const long = { assetId: "WAREHOUSE-LAPTOP-000001", serialNumber: "SN-ABCDEFGHIJKLMNOPQRSTUV", deviceType: "Laptop", department: "Human resources", location: "Second floor" };
  assert.deepEqual((await draw([long])).tooLong, []);
  assert.equal((await draw([{ ...long, assetId: "X".repeat(200) }])).tooLong.length, 1);
});

test("a logo keeps its shape in the export", async () => {
  const logoDataUrl = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 160; c.height = 80; const pen = c.getContext("2d"); pen.fillStyle = "#f00"; pen.fillRect(0, 0, 160, 80); return c.toDataURL(); });
  for (const showCompanyName of [true, false]) {
    const { cuts: [{ width, data }] } = await draw([{ assetId: "A1", serialNumber: "S1" }], { logoDataUrl, showCompanyName, labelSize: "large" }, 3);
    const px = Buffer.from(data, "base64"); let left = 1e9, right = 0, top = 1e9, bottom = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i] > 200 && px[i + 1] < 60) { const x = (i / 4) % width, y = Math.floor(i / 4 / width); left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
    assert.ok(Math.abs((right - left) / (bottom - top) - 2) < 0.1, `twice as wide as high, name shown: ${showCompanyName}`);
  }
});

test("the ID keeps clear of the QR code, and a full page is centred in the preview", async () => {
  for (const size of ["extra-small", "small", "medium", "large", "a4-full", "a3-full"]) {
    await page.selectOption("#labelSize", size);
    await page.selectOption("#sheetSize", size === "a3-full" ? "A3" : "A4");
    await page.waitForFunction((s) => document.querySelector(".asset-label").__labelDimensions === LabelGen.Label.LABEL_SIZE_PRESETS[s], size);
    const gaps = await page.evaluate(() => {
      const box = (selector) => document.querySelector(selector).getBoundingClientRect();
      const view = box("#previewViewport"), label = box(".asset-label"), id = box(".label-main-text"), qr = box(".label-qr");
      return { inside: label.top >= view.top && label.bottom <= view.bottom, off: Math.abs(label.top + label.bottom - view.top - view.bottom), free: Math.max(qr.left - id.right, qr.top - id.bottom) / label.width };
    });
    assert.ok(gaps.inside && gaps.off < 3, `${size} is centred ${JSON.stringify(gaps)}`);
    assert.ok(gaps.free > 0.015, `${size} has room before the QR code ${JSON.stringify(gaps)}`);
  }
});

test("used stickers are skipped on the first sheet only", async () => {
  const sheets = await page.evaluate(() => LabelGen.Sheet.planSheets(5, { perPage: 4 }, 3).map((s) => s.map((x) => x.place)));
  assert.deepEqual(sheets, [[3], [0, 1, 2, 3]]);
  const odd = await page.evaluate(() => [99, -2, NaN].map((skip) => LabelGen.Sheet.planSheets(1, { perPage: 4 }, skip)[0][0].place));
  assert.deepEqual(odd, [3, 0, 0]);
});

test("PDF: right number of pages, local date in the name", async () => {
  await choose(list(65));
  await page.waitForFunction(() => document.getElementById("previewCount").textContent === "1 of 65");
  const { name, bytes } = await exportFile("#exportPdf");
  assert.equal((bytes.toString("latin1").match(/\/Type \/Page\b/g) || []).length, 3); // 30 on a sheet
  const today = new Intl.DateTimeFormat("sv", { timeZone: "Asia/Kolkata" }).format(new Date());
  assert.equal(name, `asset-labels-${today}.pdf`);
  assert.equal((await page.textContent("#exportPdf")).trim(), "Export PDF");
  assert.deepEqual(errors, []);
});

test("PNG: one sheet is a picture, more are a zip", async () => {
  assert.match((await exportFile("#exportPng")).name, /\.png$/);
  await choose(list(31));
  await page.waitForFunction(() => document.getElementById("previewCount").textContent === "1 of 31");
  assert.match((await exportFile("#exportPng")).name, /\.zip$/);
  assert.deepEqual(errors, []);
});

test("problems are shown on the page, and the page recovers", async () => {
  await page.fill("#qrLink", `https://example.com/${"x".repeat(3000)}`);
  await page.waitForFunction(() => /too long/.test(document.getElementById("warningBox").textContent));
  await page.click("#exportPdf");
  await page.waitForFunction(() => !document.getElementById("exportPdf").disabled);
  assert.match(await page.textContent("#warningBox"), /link is too long/);
  await page.fill("#qrLink", "https://example.com/{id}");
  await page.waitForFunction(() => !document.getElementById("warningBox").textContent);

  await choose("no,headers\n1,2\n");
  await page.waitForFunction(() => /needs a column/.test(document.getElementById("warningBox").textContent));
  assert.equal(await page.isDisabled("#exportPdf"), true);
  assert.equal(await page.locator(".preview-canvas .asset-label").count(), 0);
  await choose(list(2));
  await page.waitForFunction(() => document.getElementById("previewCount").textContent === "1 of 2");
  assert.equal(await page.isDisabled("#exportPdf"), false);

  await page.selectOption("#labelSize", "custom");
  await page.fill("#customWidth", "-5");
  await page.waitForFunction(() => /at least 10 mm/.test(document.getElementById("warningBox").textContent));
  await page.setInputFiles("#logoFile", { name: "x.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
  await page.waitForFunction(() => /logo could not be read/.test(document.getElementById("warningBox").textContent));
  assert.deepEqual(errors, []);
});

test("a changed file can be chosen again, and settings are remembered", async () => {
  await choose(list(2));
  await page.waitForFunction(() => document.getElementById("previewCount").textContent === "1 of 2");
  await choose(list(3));
  await page.waitForFunction(() => document.getElementById("previewCount").textContent === "1 of 3");
  assert.match(await page.textContent("#sourceNote"), /assets\.csv: 3 labels/);
  await page.fill("#companyName", "Acme");
  await page.uncheck("#showFooter");
  await page.selectOption("#labelSize", "medium");
  await page.reload();
  await page.waitForSelector(".preview-canvas .asset-label");
  assert.deepEqual([await page.inputValue("#companyName"), await page.isChecked("#showFooter"), await page.inputValue("#labelSize")], ["Acme", false, "medium"]);
});
