(function initSheetModule(global) {
  const LabelGen = global.LabelGen || (global.LabelGen = {});

  const SHEET_MARGIN_MM = 5;
  const LABEL_GAP_MM = 2;
  const MIN_LABEL_MM = 10;
  const MAX_CANVAS_PX = 12e6; // phones refuse much larger pictures
  const FULL_PAGE_PRESETS = new Set(["a4-full", "a3-full"]);

  function isFullPageLabel(labelSize) {
    return FULL_PAGE_PRESETS.has(labelSize);
  }

  function getSheetDimensions(sheetSize) {
    return (
      LabelGen.Label.SHEET_SIZES[sheetSize] || LabelGen.Label.SHEET_SIZES.A4
    );
  }

  function calculateGrid(labelDimensions, options) {
    const sheetDimensions = getSheetDimensions(options.sheetSize);

    if (
      labelDimensions.widthMm < MIN_LABEL_MM ||
      labelDimensions.heightMm < MIN_LABEL_MM
    ) {
      return { error: `A label has to be at least ${MIN_LABEL_MM} mm wide and high.` };
    }

    if (
      labelDimensions.widthMm > sheetDimensions.widthMm ||
      labelDimensions.heightMm > sheetDimensions.heightMm
    ) {
      return {
        error: "Label larger than sheet — pick A3 or a smaller label",
      };
    }

    if (isFullPageLabel(options.labelSize)) {
      return {
        sheetDimensions,
        columns: 1,
        rows: 1,
        perPage: 1,
        marginMm: 0,
        gapMm: 0,
        fullPage: true,
      };
    }

    const usableWidth = sheetDimensions.widthMm - SHEET_MARGIN_MM * 2;
    const usableHeight = sheetDimensions.heightMm - SHEET_MARGIN_MM * 2;

    const columns = Math.floor(
      (usableWidth + LABEL_GAP_MM) / (labelDimensions.widthMm + LABEL_GAP_MM),
    );
    const rows = Math.floor(
      (usableHeight + LABEL_GAP_MM) / (labelDimensions.heightMm + LABEL_GAP_MM),
    );

    if (columns < 1 || rows < 1) {
      return {
        error: "Label larger than sheet — pick A3 or a smaller label",
      };
    }

    return {
      sheetDimensions,
      columns,
      rows,
      perPage: columns * rows,
      marginMm: SHEET_MARGIN_MM,
      gapMm: LABEL_GAP_MM,
      fullPage: false,
    };
  }

  function getLabelPosition(indexInPage, layout, labelDimensions) {
    const col = indexInPage % layout.columns;
    const row = Math.floor(indexInPage / layout.columns);

    return {
      xMm: layout.marginMm + col * (labelDimensions.widthMm + layout.gapMm),
      yMm: layout.marginMm + row * (labelDimensions.heightMm + layout.gapMm),
    };
  }

  // Which labels go on which sheet. skip: places already used up on the first sheet.
  function planSheets(count, layout, skip = 0) {
    const used = Math.min(Math.max(0, Math.floor(skip) || 0), layout.perPage - 1);
    const sheets = [];
    for (let index = 0; index < count; index += 1) {
      const place = index + used;
      const sheet = Math.floor(place / layout.perPage);
      (sheets[sheet] = sheets[sheet] || []).push({ index, place: place % layout.perPage });
    }
    return sheets;
  }

  // Draws one sheet as a few strips, each a picture of whole rows of labels.
  async function renderStrips(rows, places, options, layout, labelDimensions, scale) {
    const { widthMm } = layout.sheetDimensions;
    const rowMm = labelDimensions.heightMm + layout.gapMm;
    const px = LabelGen.Label.mmToPx;
    const rowsPerStrip = Math.max(1, Math.floor(MAX_CANVAS_PX / (px(widthMm) * px(rowMm) * scale * scale)));
    const strips = new Map();
    for (const item of places) {
      const strip = Math.floor(Math.floor(item.place / layout.columns) / rowsPerStrip);
      strips.set(strip, [...(strips.get(strip) || []), item]);
    }

    const surface = document.createElement("div");
    surface.className = "sheet-render-surface";
    document.body.appendChild(surface);
    const drawn = [];
    const tooLong = [];
    try {
      for (const [strip, items] of strips) {
        const firstRow = strip * rowsPerStrip;
        const lastRow = Math.floor(items[items.length - 1].place / layout.columns);
        const topMm = layout.marginMm + firstRow * rowMm;
        const heightMm = (lastRow - firstRow) * rowMm + labelDimensions.heightMm;
        const page = document.createElement("div");
        page.className = "sheet-page";
        page.style.width = `${widthMm}mm`;
        page.style.height = `${heightMm}mm`;
        surface.appendChild(page); // before the labels, so their text can be measured

        for (const { index, place } of items) {
          const label = await LabelGen.Label.renderLabel(rows[index], options);
          const position = getLabelPosition(place, layout, labelDimensions);
          label.style.position = "absolute";
          label.style.left = `${position.xMm}mm`;
          label.style.top = `${position.yMm - topMm}mm`;
          page.appendChild(label);
          if (!LabelGen.Label.applyAutoShrink(label, labelDimensions)) {
            tooLong.push(rows[index].assetId);
          }
        }

        const canvas = await html2canvas(page, { scale, backgroundColor: "#ffffff", logging: false });
        drawn.push({ canvas, topMm, widthMm, heightMm });
        page.remove();
      }
    } finally {
      surface.remove();
    }
    return { strips: drawn, tooLong };
  }

  LabelGen.Sheet = {
    SHEET_MARGIN_MM,
    LABEL_GAP_MM,
    isFullPageLabel,
    getSheetDimensions,
    calculateGrid,
    getLabelPosition,
    planSheets,
    renderStrips,
  };
})(window);
