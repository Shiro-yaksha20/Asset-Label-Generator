(function initAppModule(global) {
  const LabelGen = global.LabelGen || (global.LabelGen = {});

  // Shown until a file is chosen, so the page never opens empty.
  const SAMPLE_ROWS = [
    ["LAP-000001", "SAMPLE-0001", "Laptop", "IT", "HEAD OFFICE"],
    ["DSK-000001", "SAMPLE-0003", "Desktop", "FINANCE", "BRANCH OFFICE"],
    ["PRT-000001", "SAMPLE-0005", "Printer", "ADMIN", "HEAD OFFICE"],
  ].map(([assetId, serialNumber, deviceType, department, location]) => ({
    assetId,
    serialNumber,
    deviceType,
    department,
    location,
  }));

  const state = {
    rows: SAMPLE_ROWS,
    currentIndex: 0,
    warnings: [],
    runtimeWarning: "",
    logoDataUrl: "",
    source: "", // name of the chosen file
  };

  // Kept in this browser only, so the next visit starts where the last one ended.
  const SETTINGS_KEY = "asset-label-settings";
  const SAVED_INPUTS = [
    "qrLink",
    "companyName",
    "footerText",
    "labelSize",
    "customWidth",
    "customHeight",
    "sheetSize",
    "showCompanyName",
    "showDetails",
    "showFooter",
  ];

  const el = {
    assetFile: document.getElementById("assetFile"),
    logoFile: document.getElementById("logoFile"),
    qrLink: document.getElementById("qrLink"),
    companyName: document.getElementById("companyName"),
    footerText: document.getElementById("footerText"),
    labelSize: document.getElementById("labelSize"),
    customSizeInputs: document.getElementById("customSizeInputs"),
    customWidth: document.getElementById("customWidth"),
    customHeight: document.getElementById("customHeight"),
    sheetSize: document.getElementById("sheetSize"),
    skipPlaces: document.getElementById("skipPlaces"),
    showCompanyName: document.getElementById("showCompanyName"),
    showDetails: document.getElementById("showDetails"),
    showFooter: document.getElementById("showFooter"),
    sourceNote: document.getElementById("sourceNote"),
    warningBox: document.getElementById("warningBox"),
    prevLabel: document.getElementById("prevLabel"),
    nextLabel: document.getElementById("nextLabel"),
    previewCount: document.getElementById("previewCount"),
    labelDimensions: document.getElementById("labelDimensions"),
    previewViewport: document.getElementById("previewViewport"),
    previewCanvas: document.getElementById("previewCanvas"),
    exportPdf: document.getElementById("exportPdf"),
    exportPng: document.getElementById("exportPng"),
  };

  function currentRowsCount() {
    return state.rows.length;
  }

  function getCurrentRow() {
    return state.rows[state.currentIndex] || state.rows[0];
  }

  function getRenderOptions() {
    return {
      qrLink: el.qrLink.value.trim(),
      companyName: el.companyName.value.trim(),
      footerText: el.footerText.value.trim(),
      labelSize: el.labelSize.value,
      customWidthMm: Number(el.customWidth.value),
      customHeightMm: Number(el.customHeight.value),
      sheetSize: el.sheetSize.value,
      showCompanyName: el.showCompanyName.checked,
      showDetails: el.showDetails.checked,
      showFooter: el.showFooter.checked,
      logoDataUrl: state.logoDataUrl,
      skipPlaces: Number(el.skipPlaces.value),
    };
  }

  function saveSettings() {
    const saved = {};
    SAVED_INPUTS.forEach((name) => {
      saved[name] = el[name].type === "checkbox" ? el[name].checked : el[name].value;
    });
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(saved));
    } catch {
      // Private windows can refuse. The page works without it.
    }
  }

  function loadSettings() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
    } catch {
      return;
    }
    SAVED_INPUTS.forEach((name) => {
      const input = el[name];
      if (input.type === "checkbox") {
        if (typeof saved[name] === "boolean") input.checked = saved[name];
      } else if (typeof saved[name] === "string") {
        const before = input.value;
        input.value = saved[name];
        if (input.tagName === "SELECT" && input.selectedIndex < 0) input.value = before;
      }
    });
  }

  function updateWarningBox() {
    const messages = [...state.warnings];
    if (state.runtimeWarning) {
      messages.unshift(state.runtimeWarning);
    }

    el.warningBox.textContent = messages.join("\n");
  }

  function setRuntimeWarning(message) {
    state.runtimeWarning = message || "";
    updateWarningBox();
  }

  function updateNavUi() {
    const total = currentRowsCount();

    if (total === 0) {
      el.previewCount.textContent = "No labels";
      el.prevLabel.disabled = true;
      el.nextLabel.disabled = true;
      el.exportPdf.disabled = true;
      el.exportPng.disabled = true;
      return;
    }

    el.exportPdf.disabled = false;
    el.exportPng.disabled = false;

    el.previewCount.textContent = `${state.currentIndex + 1} of ${total}`;
    el.prevLabel.disabled = total <= 1;
    el.nextLabel.disabled = total <= 1;
  }

  function updateDimensionsText(dimensions, layout, options) {
    const size = `${dimensions.widthMm} × ${dimensions.heightMm} mm`;
    if (layout.error || !state.rows.length) {
      el.labelDimensions.textContent = size;
      return;
    }
    const sheets = LabelGen.Sheet.planSheets(state.rows.length, layout, options.skipPlaces).length;
    el.labelDimensions.textContent = `${size}. ${layout.perPage} fit on one ${options.sheetSize} sheet, so this prints on ${sheets} ${sheets === 1 ? "sheet" : "sheets"}.`;
  }

  function updateSourceNote() {
    const count = state.rows.length;
    el.sourceNote.firstElementChild.textContent = state.source
      ? `${state.source}: ${count} ${count === 1 ? "label" : "labels"}. If you change the file, choose it again.`
      : "Showing sample assets until you choose a file.";
  }

  function updateCustomSizeVisibility() {
    const isCustom = el.labelSize.value === "custom";
    el.customSizeInputs.classList.toggle("hidden", !isCustom);
  }

  function fitLabelInViewport(label) {
    const viewportWidth = el.previewViewport.clientWidth * 0.82;
    const viewportHeight = el.previewViewport.clientHeight * 0.82;
    const labelWidth = label.offsetWidth;
    const labelHeight = label.offsetHeight;

    if (
      !labelWidth ||
      !labelHeight ||
      viewportWidth <= 0 ||
      viewportHeight <= 0
    ) {
      el.previewCanvas.style.transform = "scale(1)";
      return;
    }

    const fitScale = Math.min(
      viewportWidth / labelWidth,
      viewportHeight / labelHeight,
    );
    const scale = Math.min(8, fitScale);
    el.previewCanvas.style.transform = `scale(${scale})`;
  }

  let renders = 0;

  async function renderPreview() {
    renders += 1;
    const turn = renders;
    const options = getRenderOptions();
    const dimensions = LabelGen.Label.getLabelDimensions(
      options.labelSize,
      options.customWidthMm,
      options.customHeightMm,
    );
    const layout = LabelGen.Sheet.calculateGrid(dimensions, options);
    updateDimensionsText(dimensions, layout, options);
    setRuntimeWarning(layout.error);

    const row = getCurrentRow();
    if (!row || dimensions.widthMm <= 0 || dimensions.heightMm <= 0) {
      el.previewCanvas.replaceChildren();
      return;
    }

    let label;
    try {
      label = await LabelGen.Label.renderLabel(row, options);
    } catch (error) {
      if (turn === renders) setRuntimeWarning(error.message);
      return;
    }
    if (turn !== renders) {
      return; // something newer is already on its way
    }

    el.previewCanvas.replaceChildren(label);
    if (!LabelGen.Label.applyAutoShrink(label, dimensions) && !layout.error) {
      setRuntimeWarning("Some text is too long for this label and gets cut off. Pick a larger label.");
    }
    fitLabelInViewport(label);
  }

  async function handleAssetFileChange() {
    const file = el.assetFile.files && el.assetFile.files[0];
    state.currentIndex = 0;
    state.source = file ? file.name : "";
    if (!file) {
      state.rows = SAMPLE_ROWS;
      state.warnings = [];
    } else {
      try {
        const result = await LabelGen.Data.parseAssetFile(file);
        state.rows = result.rows;
        state.warnings = result.warnings;
      } catch (error) {
        state.rows = [];
        state.warnings = [error.message || "This file could not be read."];
      }
      // Without this the browser stays silent when the same file is chosen again after a change.
      el.assetFile.value = "";
    }
    updateNavUi();
    updateSourceNote();
    await renderPreview();
  }

  async function handleLogoFileChange() {
    const file = el.logoFile.files && el.logoFile.files[0];
    let problem = "";
    let dataUrl = "";
    if (file) {
      try {
        dataUrl = await readFileAsDataUrl(file);
        const picture = new Image();
        picture.src = dataUrl;
        await picture.decode();
      } catch {
        dataUrl = "";
        el.logoFile.value = "";
        problem = "This logo could not be read. Use a PNG, JPG or WebP picture.";
      }
    }
    state.logoDataUrl = dataUrl;
    await renderPreview();
    if (problem) {
      setRuntimeWarning(problem);
    }
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Failed to read logo file."));
      reader.readAsDataURL(file);
    });
  }

  async function handlePrev() {
    if (state.rows.length <= 1) {
      return;
    }

    state.currentIndex =
      (state.currentIndex - 1 + state.rows.length) % state.rows.length;
    updateNavUi();
    await renderPreview();
  }

  async function handleNext() {
    if (state.rows.length <= 1) {
      return;
    }

    state.currentIndex = (state.currentIndex + 1) % state.rows.length;
    updateNavUi();
    await renderPreview();
  }

  async function handleExport(button, exportLabels) {
    const label = button.textContent;
    const buttons = [el.exportPdf, el.exportPng];
    buttons.forEach((each) => { each.disabled = true; });
    button.setAttribute("aria-busy", "true");
    try {
      const tooLong = await exportLabels(state.rows, getRenderOptions(), (sheet, sheets) => {
        button.textContent = sheets > 1 ? `Sheet ${sheet} of ${sheets}` : "Working…";
      });
      setRuntimeWarning(
        tooLong.length
          ? `Some text was too long and got cut off on ${tooLong.length} ${tooLong.length === 1 ? "label" : "labels"}, starting with ${tooLong[0]}. Pick a larger label.`
          : "",
      );
    } catch (error) {
      setRuntimeWarning(error.message || "The export did not work. Please try again.");
    } finally {
      button.textContent = label;
      button.setAttribute("aria-busy", "false");
      updateNavUi();
    }
  }

  function bindEvents() {
    el.assetFile.addEventListener("change", () => {
      handleAssetFileChange();
    });

    el.logoFile.addEventListener("change", () => {
      handleLogoFileChange();
    });

    [
      el.qrLink,
      el.companyName,
      el.footerText,
      el.sheetSize,
      el.showCompanyName,
      el.showDetails,
      el.showFooter,
      el.customWidth,
      el.customHeight,
      el.skipPlaces,
    ].forEach((input) => {
      input.addEventListener("input", () => {
        saveSettings();
        renderPreview();
      });
    });

    el.labelSize.addEventListener("change", () => {
      updateCustomSizeVisibility();
      saveSettings();
      renderPreview();
    });

    el.prevLabel.addEventListener("click", () => {
      handlePrev();
    });

    el.nextLabel.addEventListener("click", () => {
      handleNext();
    });

    el.exportPdf.addEventListener("click", () => {
      handleExport(el.exportPdf, LabelGen.Export.exportPdf);
    });

    el.exportPng.addEventListener("click", () => {
      handleExport(el.exportPng, LabelGen.Export.exportPng);
    });

    global.addEventListener("resize", () => {
      const label = el.previewCanvas.firstElementChild;
      if (label) {
        fitLabelInViewport(label);
      }
    });
  }

  async function init() {
    loadSettings();
    updateCustomSizeVisibility();
    updateNavUi();
    setRuntimeWarning("");
    bindEvents();
    await renderPreview();
  }

  init();
})(window);
