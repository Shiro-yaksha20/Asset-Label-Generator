(function initDataModule(global) {
  const LabelGen = global.LabelGen || (global.LabelGen = {});

  // The first name is the one shown to people. The others are common ways to write it.
  const HEADERS = {
    assetId: ["Asset ID", "asset tag", "asset no", "asset number", "asset code"],
    serialNumber: ["Serial Number", "serial no", "serial", "serial num", "s n", "sn"],
    deviceType: ["Device Type", "type", "asset type", "category"],
    department: ["Department", "dept"],
    location: ["Location", "site", "branch"],
  };
  const REQUIRED = ["assetId", "serialNumber"];
  const HEADER_SEARCH_ROWS = 20;
  const MAX_LISTED = 5;

  function normalizeHeader(value) {
    return String(value ?? "")
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
      .trim();
  }

  function normalizeCell(value) {
    return String(value ?? "").trim();
  }

  function findColumns(rawRow) {
    const headers = rawRow.map(normalizeHeader);
    const columns = {};
    for (const [key, names] of Object.entries(HEADERS)) {
      // The proper name wins over the others, wherever its column is.
      columns[key] = names
        .map((name) => headers.indexOf(normalizeHeader(name)))
        .find((index) => index >= 0) ?? -1;
    }
    return columns;
  }

  // Some sheets have a title above the table, so the headers can be a few rows down.
  function findHeaderRow(matrix) {
    for (let index = 0; index < Math.min(matrix.length, HEADER_SEARCH_ROWS); index += 1) {
      const columns = findColumns(matrix[index]);
      if (REQUIRED.every((key) => columns[key] >= 0)) {
        return { index, columns };
      }
    }
    return null;
  }

  function listSome(values) {
    const shown = values.slice(0, MAX_LISTED).join(", ");
    const left = values.length - MAX_LISTED;
    return left > 0 ? `${shown} and ${left} more` : shown;
  }

  function parseRows(matrix, firstRowNumber = 1) {
    const isBlank = (row) => row.every((cell) => !normalizeCell(cell));
    if (!Array.isArray(matrix) || matrix.every(isBlank)) {
      throw new Error("This file is empty.");
    }

    const header = findHeaderRow(matrix);
    if (!header) {
      const best = matrix
        .slice(0, HEADER_SEARCH_ROWS)
        .map(findColumns)
        .find((columns) => REQUIRED.some((key) => columns[key] >= 0));
      const missing = REQUIRED.filter((key) => !best || best[key] < 0).map((key) => `“${HEADERS[key][0]}”`);
      throw new Error(`This file needs a column named ${missing.join(" and one named ")}.`);
    }

    const rows = [];
    const skipped = [];
    const counts = new Map();
    for (let index = header.index + 1; index < matrix.length; index += 1) {
      if (isBlank(matrix[index])) {
        continue;
      }
      const asset = {};
      for (const [key, column] of Object.entries(header.columns)) {
        asset[key] = column < 0 ? "" : normalizeCell(matrix[index][column]);
      }
      if (!asset.assetId || !asset.serialNumber) {
        skipped.push(firstRowNumber + index);
        continue;
      }
      rows.push(asset);
      counts.set(asset.assetId, (counts.get(asset.assetId) || 0) + 1);
    }

    const warnings = [];
    if (skipped.length) {
      warnings.push(
        `Left out ${skipped.length === 1 ? "row" : "rows"} ${listSome(skipped)}: each label needs an asset ID and a serial number.`,
      );
    }
    const repeated = [...counts].filter(([, count]) => count > 1).map(([id]) => id);
    if (repeated.length) {
      warnings.push(`Used more than once: ${listSome(repeated)}. Their QR codes will be the same.`);
    }
    if (!rows.length && !skipped.length) {
      warnings.push("There are no assets below the column names.");
    }

    return { rows, warnings };
  }

  function isWorkbook(bytes) {
    const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
    const ole = bytes[0] === 0xd0 && bytes[1] === 0xcf;
    return zip || ole;
  }

  // Excel saves plain CSV in the Windows encoding, most other programs use UTF-8.
  function decodeText(bytes) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder("utf-16le").decode(bytes);
    }
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder("utf-16be").decode(bytes);
    }
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return new TextDecoder("windows-1252").decode(bytes);
    }
  }

  // Excel shows long numbers as 4.90154E+14. A serial number has to keep every digit.
  function restoreLongNumbers(sheet) {
    for (const cell of Object.values(sheet)) {
      if (cell && cell.t === "n" && Number.isSafeInteger(cell.v) && /\dE[+-]?\d/i.test(cell.w || "")) {
        cell.w = String(cell.v);
      }
    }
  }

  async function parseAssetFile(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!bytes.length) {
      throw new Error("This file is empty.");
    }
    const workbook = isWorkbook(bytes)
      ? XLSX.read(bytes, { type: "array" })
      : XLSX.read(decodeText(bytes), { type: "string", raw: true });

    let firstError = null;
    for (const name of workbook.SheetNames) {
      const sheet = workbook.Sheets[name];
      if (!sheet || !sheet["!ref"]) {
        continue;
      }
      restoreLongNumbers(sheet);
      const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: "", blankrows: true });
      try {
        return parseRows(matrix, XLSX.utils.decode_range(sheet["!ref"]).s.r + 1);
      } catch (error) {
        firstError = firstError || error; // the assets may be on another sheet
      }
    }
    throw firstError || new Error("This file is empty.");
  }

  LabelGen.Data = {
    parseAssetFile,
    parseRows,
    normalizeHeader,
  };
})(window);
