(function initLabelModule(global) {
  const LabelGen = global.LabelGen || (global.LabelGen = {});

  const LABEL_SIZE_PRESETS = {
    "extra-small": { widthMm: 38, heightMm: 19, name: "Extra Small" },
    small: { widthMm: 50, heightMm: 25, name: "Small" },
    medium: { widthMm: 63, heightMm: 38, name: "Medium" },
    large: { widthMm: 100, heightMm: 50, name: "Large" },
    "a4-full": { widthMm: 210, heightMm: 297, name: "A4 Full Page" },
    "a3-full": { widthMm: 297, heightMm: 420, name: "A3 Full Page" },
  };

  const SHEET_SIZES = {
    A4: { widthMm: 210, heightMm: 297 },
    A3: { widthMm: 297, heightMm: 420 },
  };

  function getLabelDimensions(labelSize, customWidthMm, customHeightMm) {
    if (labelSize === "custom") {
      const widthMm = Number(customWidthMm) || 50;
      const heightMm = Number(customHeightMm) || 25;
      return { widthMm, heightMm, name: "Custom" };
    }

    return LABEL_SIZE_PRESETS[labelSize] || LABEL_SIZE_PRESETS.small;
  }

  function mmToPx(mm) {
    return mm * (96 / 25.4);
  }

  function toPxByHeight(heightMm, percent) {
    return mmToPx(heightMm) * (percent / 100);
  }

  function createSectionGap(heightMm) {
    return `${toPxByHeight(heightMm, 3)}px`;
  }

  // Text sizes follow the height, but a narrow label has no room for them.
  function getTextUnitMm(dimensions) {
    return Math.min(dimensions.heightMm, dimensions.widthMm * 0.62);
  }

  function isTall(dimensions) {
    return dimensions.widthMm < dimensions.heightMm * 1.2;
  }

  // Returns false when the text is cut off even at the smallest size.
  function fitTextToWidth(
    element,
    maxWidthPx,
    initialFontSizePx,
    minFontSizePx,
  ) {
    let size = initialFontSizePx;
    element.style.fontSize = `${size}px`;
    while (element.scrollWidth > maxWidthPx && size > minFontSizePx) {
      size = Math.max(minFontSizePx, Math.min(size - 0.25, size * (maxWidthPx / element.scrollWidth)));
      element.style.fontSize = `${size}px`;
    }
    return element.scrollWidth <= maxWidthPx;
  }

  // The label has to be in the page, or nothing can be measured. Returns true if all the text fits.
  function applyAutoShrink(label, dimensions) {
    const unit = getTextUnitMm(dimensions);
    return [
      [".label-company", 8, 3],
      [".label-asset-id", 20, 5],
      [".label-serial", 9, 4],
      [".label-details", 7, 3],
      [".label-footer", 6, 3],
    ].reduce((fits, [selector, start, smallest]) => {
      const element = label.querySelector(selector);
      return (
        (!element ||
          fitTextToWidth(element, element.clientWidth, toPxByHeight(unit, start), toPxByHeight(unit, smallest))) && fits
      );
    }, true);
  }

  function buildDetailsText(row) {
    const parts = [];

    if (row.deviceType) {
      parts.push(`Type: ${row.deviceType}`);
    }
    if (row.department) {
      parts.push(`Dept: ${row.department}`);
    }
    if (row.location) {
      parts.push(`Loc: ${row.location}`);
    }

    return parts.join(" | ");
  }

  async function createHeader(row, options, heightMm) {
    const header = document.createElement("div");
    header.className = "label-header";
    header.style.height = `${toPxByHeight(heightMm, options.logoDataUrl ? 22 : 12)}px`;

    if (!options.logoDataUrl) {
      const company = document.createElement("div");
      company.className = "label-company";
      company.textContent = options.companyName || "";
      company.style.flexGrow = "1";
      header.appendChild(company);
      return header;
    }

    const logo = document.createElement("img");
    logo.className = "label-logo";
    logo.src = options.logoDataUrl;
    logo.alt = "Company logo";

    await logo.decode().catch(() => {}); // its width decides how much room the name gets

    const logoMaxHeightPx = toPxByHeight(heightMm, 18);

    if (options.showCompanyName) {
      header.classList.add("with-company");
      header.style.alignItems = "center";

      logo.style.flexShrink = "0";
      logo.style.maxWidth = "30%";
      logo.style.maxHeight = `${logoMaxHeightPx}px`;
      logo.style.width = "auto";
      logo.style.height = "auto";

      const company = document.createElement("div");
      company.className = "label-company";
      company.textContent = options.companyName || "";
      company.style.flexGrow = "1";
      company.style.fontSize = `${toPxByHeight(heightMm, 8)}px`;

      header.append(logo, company);
      return header;
    }

    // Sized here and not with object-fit, which the export ignores.
    logo.style.margin = "0 auto";
    logo.style.maxWidth = "100%";
    logo.style.maxHeight = `${logoMaxHeightPx}px`;
    header.appendChild(logo);
    return header;
  }

  async function createMainBody(row, options, heightMm, dimensions) {
    const main = document.createElement("div");
    main.className = "label-main";

    const textWrap = document.createElement("div");
    textWrap.className = "label-main-text";

    const assetId = document.createElement("div");
    assetId.className = "label-asset-id";
    assetId.textContent = row.assetId || "N/A";
    assetId.style.fontSize = `${toPxByHeight(heightMm, 20)}px`;

    const serial = document.createElement("div");
    serial.className = "label-serial";
    serial.textContent = `S/N: ${row.serialNumber || "N/A"}`;
    serial.style.fontSize = `${toPxByHeight(heightMm, 9)}px`;

    textWrap.append(assetId, serial);

    const qrWrap = document.createElement("div");
    qrWrap.className = "label-qr";
    const qrSizePx = isTall(dimensions)
      ? mmToPx(Math.min(dimensions.widthMm * 0.62, dimensions.heightMm * 0.42))
      : toPxByHeight(dimensions.heightMm, 38);
    main.classList.toggle("tall", isTall(dimensions));
    qrWrap.style.width = `${qrSizePx}px`;
    qrWrap.style.height = `${qrSizePx}px`;

    const qrCanvas = await LabelGen.QR.generateQrCanvas(
      (options.qrLink || "").replaceAll(
        "{id}",
        encodeURIComponent(row.assetId || ""),
      ),
      qrSizePx,
    );
    qrWrap.appendChild(qrCanvas);

    main.append(textWrap, qrWrap);
    return main;
  }

  function createDetailsRow(row, options, heightMm) {
    if (!options.showDetails) {
      return null;
    }

    const text = buildDetailsText(row);
    if (!text) {
      return null;
    }

    const details = document.createElement("div");
    details.className = "label-details";
    details.textContent = text;
    details.style.fontSize = `${toPxByHeight(heightMm, 7)}px`;
    details.style.padding = `${toPxByHeight(heightMm, 1.5)}px ${toPxByHeight(heightMm, 2)}px`;
    return details;
  }

  function createFooter(options, heightMm) {
    if (!options.showFooter || !options.footerText) {
      return null;
    }

    const footer = document.createElement("div");
    footer.className = "label-footer";
    footer.textContent = options.footerText;
    footer.style.fontSize = `${toPxByHeight(heightMm, 6)}px`;
    footer.style.paddingTop = `${toPxByHeight(heightMm, 1.5)}px`;
    return footer;
  }

  async function renderLabel(row, options) {
    const safeRow = row || {
      assetId: "LAP-000001",
      serialNumber: "SAMPLE-0001",
      deviceType: "Laptop",
      department: "IT",
      location: "HEAD OFFICE",
    };

    const dimensions = getLabelDimensions(
      options.labelSize,
      options.customWidthMm,
      options.customHeightMm,
    );

    const label = document.createElement("div");
    label.className = "asset-label";
    label.style.width = `${dimensions.widthMm}mm`;
    label.style.height = `${dimensions.heightMm}mm`;

    const unit = getTextUnitMm(dimensions);
    const paddingPx = toPxByHeight(unit, 4);
    label.style.padding = `${paddingPx}px`;
    label.style.gap = createSectionGap(unit);

    const header = await createHeader(safeRow, options, unit);
    const main = await createMainBody(safeRow, options, unit, dimensions);
    const details = createDetailsRow(safeRow, options, unit);
    const footer = createFooter(options, unit);

    if (options.logoDataUrl || (options.showCompanyName && options.companyName)) {
      label.appendChild(header);
    }
    label.appendChild(main);

    if (details) {
      label.appendChild(details);
    }

    if (footer) {
      label.appendChild(footer);
    }

    label.__labelDimensions = dimensions;
    return label;
  }

  LabelGen.Label = {
    LABEL_SIZE_PRESETS,
    SHEET_SIZES,
    getLabelDimensions,
    mmToPx,
    toPxByHeight,
    buildDetailsText,
    fitTextToWidth,
    applyAutoShrink,
    renderLabel,
  };
})(window);
