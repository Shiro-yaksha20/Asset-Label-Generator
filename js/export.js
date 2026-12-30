(function initExportModule(global) {
  const LabelGen = global.LabelGen || (global.LabelGen = {});

  // The date where the user is, not in London.
  function getDateStamp(date = new Date()) {
    const two = (number) => String(number).padStart(2, "0");
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  }

  function downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000); // a slow browser may still be reading it
  }

  function canvasToBlob(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("This browser could not make the picture. Try fewer labels or smaller paper."))),
        "image/png",
      );
    });
  }

  function crc32(bytes) {
    let crc = -1;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    return ~crc >>> 0;
  }

  // A PNG without a transparency layer. jsPDF puts it in the file as it is; the browser's own PNG
  // always has that layer, and jsPDF then needs several seconds per sheet to take it out.
  async function toOpaquePng(canvas) {
    const { width, height } = canvas;
    const rgba = canvas.getContext("2d").getImageData(0, 0, width, height).data;
    const lines = new Uint8Array((width * 3 + 1) * height); // each line starts with a 0: no filter
    for (let y = 0, from = 0, to = 0; y < height; y += 1) {
      to += 1;
      for (let x = 0; x < width; x += 1, from += 4) {
        lines[to++] = rgba[from];
        lines[to++] = rgba[from + 1];
        lines[to++] = rgba[from + 2];
      }
    }
    const packed = new Uint8Array(
      await new Response(new Blob([lines]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer(),
    );
    const chunk = (name, data) => {
      const out = new Uint8Array(data.length + 12);
      out.set([...name].map((letter) => letter.charCodeAt(0)), 4);
      out.set(data, 8);
      const view = new DataView(out.buffer);
      view.setUint32(0, data.length);
      view.setUint32(data.length + 8, crc32(out.subarray(4, data.length + 8)));
      return out;
    };
    const head = new Uint8Array(13);
    new DataView(head.buffer).setUint32(0, width);
    new DataView(head.buffer).setUint32(4, height);
    head.set([8, 2], 8); // 8 bits each of red, green and blue
    const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", packed), chunk("IEND", new Uint8Array(0))];
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }

  // Goes through the sheets one at a time, so a long list does not fill up the memory.
  async function drawSheets(rows, options, scaleFor, onProgress, useSheet) {
    if (!rows.length) {
      throw new Error("There are no labels to export.");
    }
    const dimensions = LabelGen.Label.getLabelDimensions(
      options.labelSize,
      options.customWidthMm,
      options.customHeightMm,
    );
    const layout = LabelGen.Sheet.calculateGrid(dimensions, options);
    if (layout.error) {
      throw new Error(layout.error);
    }
    const sheets = LabelGen.Sheet.planSheets(rows.length, layout, options.skipPlaces);
    const tooLong = [];
    for (let index = 0; index < sheets.length; index += 1) {
      onProgress(index + 1, sheets.length);
      const drawn = await LabelGen.Sheet.renderStrips(rows, sheets[index], options, layout, dimensions, scaleFor(layout));
      tooLong.push(...drawn.tooLong);
      await useSheet(drawn.strips, index, layout, sheets.length);
    }
    return tooLong;
  }

  async function exportPdf(rows, options, onProgress = () => {}) {
    const pdf = new global.jspdf.jsPDF({
      unit: "mm",
      format: options.sheetSize === "A3" ? "a3" : "a4",
      orientation: "portrait",
    });
    // About 600 dpi for labels, about 300 dpi for full pages.
    const tooLong = await drawSheets(rows, options, (layout) => (layout.fullPage ? 3 : 6), onProgress, async (strips, index) => {
      if (index > 0) {
        pdf.addPage();
      }
      for (const { canvas, topMm, widthMm, heightMm } of strips) {
        const picture = global.CompressionStream ? await toOpaquePng(canvas) : canvas.toDataURL("image/png");
        pdf.addImage(picture, "PNG", 0, topMm, widthMm, heightMm, undefined, "FAST");
      }
    });
    downloadBlob(pdf.output("blob"), `asset-labels-${getDateStamp()}.pdf`);
    return tooLong;
  }

  async function exportPng(rows, options, onProgress = () => {}) {
    const scale = 3;
    const zip = new JSZip();
    let only = null;
    const tooLong = await drawSheets(rows, options, () => scale, onProgress, async (strips, index, layout, total) => {
      const px = (mm) => Math.round(LabelGen.Label.mmToPx(mm) * scale);
      const sheet = document.createElement("canvas");
      sheet.width = px(layout.sheetDimensions.widthMm);
      sheet.height = px(layout.sheetDimensions.heightMm);
      const pen = sheet.getContext("2d");
      pen.fillStyle = "#ffffff";
      pen.fillRect(0, 0, sheet.width, sheet.height);
      strips.forEach(({ canvas, topMm }) => pen.drawImage(canvas, 0, px(topMm)));
      const blob = await canvasToBlob(sheet);
      if (total === 1) {
        only = blob;
      } else {
        zip.file(`asset-labels-sheet-${String(index + 1).padStart(String(total).length, "0")}.png`, blob);
      }
    });
    if (only) {
      downloadBlob(only, `asset-labels-${getDateStamp()}.png`);
    } else {
      downloadBlob(await zip.generateAsync({ type: "blob" }), `asset-labels-${getDateStamp()}.zip`);
    }
    return tooLong;
  }

  LabelGen.Export = {
    exportPdf,
    exportPng,
    getDateStamp,
    toOpaquePng,
  };
})(window);
