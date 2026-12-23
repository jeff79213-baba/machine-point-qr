(function () {
  'use strict';

  var STORAGE_KEY = 'mpq-settings';
  var FALLBACK_SETTINGS = { fc: '張智翔(244881)', si: '傅思華(256891)' };

  var fcInput;
  var siInput;
  var machineInput;
  var pointsInput;
  var generateBtn;
  var errorBox;
  var resultsEl;
  var excelPanel;
  var excelListEl;
  var layoutButtons = [];
  var qrOptionsEl;
  var needQrInput;
  var includeFcsiInput;
  var fcsiItem;
  var selectedLayout = 'auto';
  var LAYOUTS_WITH_QR = { auto: true, qr: true };

  function updateLayoutUI() {
    layoutButtons.forEach(function (btn) {
      var active = btn.getAttribute('data-layout') === selectedLayout;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    var hasQrLayout = Boolean(LAYOUTS_WITH_QR[selectedLayout]);
    if (qrOptionsEl) qrOptionsEl.classList.toggle('hidden', !hasQrLayout);
    if (needQrInput && includeFcsiInput) {
      var disabled = !needQrInput.checked;
      includeFcsiInput.disabled = disabled;
      if (fcsiItem) fcsiItem.classList.toggle('is-disabled', disabled);
    }
  }

  function selectLayout(layout) {
    selectedLayout = layout;
    if (includeFcsiInput) {
      // QR 版預設不含 FC / SI；其他版面（原版／置中／Glycol）其餘系統照原版含 FC / SI
      includeFcsiInput.checked = layout !== 'qr';
    }
    updateLayoutUI();
  }

  function getDefaults() {
    var logic = window.MPQLogic;
    if (logic && logic.DEFAULT_SETTINGS) {
      return logic.DEFAULT_SETTINGS;
    }
    return FALLBACK_SETTINGS;
  }

  function readSettings() {
    var defaults = getDefaults();
    var fallback = { fc: defaults.fc, si: defaults.si };
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return fallback;
      return {
        fc: typeof parsed.fc === 'string' ? parsed.fc : defaults.fc,
        si: typeof parsed.si === 'string' ? parsed.si : defaults.si,
      };
    } catch (err) {
      return fallback;
    }
  }

  function saveSettings() {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ fc: fcInput.value, si: siInput.value })
      );
    } catch (err) {
      // localStorage 不可用（私密瀏覽、配額已滿）時略過，不影響產生 QR
    }
  }

  function hideError() {
    errorBox.classList.add('hidden');
    errorBox.textContent = '';
  }

  function clearExcelJobs() {
    if (excelListEl) excelListEl.textContent = '';
    if (excelPanel) excelPanel.classList.add('hidden');
  }

  function showError(title, detailLines) {
    errorBox.textContent = '';

    var titleEl = document.createElement('p');
    titleEl.className = 'error-title';
    titleEl.textContent = title;
    errorBox.appendChild(titleEl);

    if (detailLines && detailLines.length) {
      var list = document.createElement('ul');
      list.className = 'error-list';
      detailLines.forEach(function (line) {
        var li = document.createElement('li');
        li.textContent = line;
        list.appendChild(li);
      });
      errorBox.appendChild(list);
    }

    errorBox.classList.remove('hidden');
    resultsEl.textContent = '';
    clearExcelJobs();
  }

  function buildCard(item) {
    var logic = window.MPQLogic;
    var dataUrl = window.MPQQR.renderDataUrl(item.qrText, 8);

    var card = document.createElement('article');
    card.className = 'qr-card';
    card.setAttribute('data-takeoff', item.takeoff);
    card.setAttribute('data-system', item.system);

    var head = document.createElement('div');
    head.className = 'qr-card-head';

    var badge = document.createElement('span');
    badge.className = 'qr-system';
    badge.textContent = item.system;
    head.appendChild(badge);

    var takeoff = document.createElement('p');
    takeoff.className = 'qr-takeoff';
    takeoff.textContent = item.takeoff;
    head.appendChild(takeoff);

    card.appendChild(head);

    var imgWrap = document.createElement('div');
    imgWrap.className = 'qr-img-wrap';

    var img = document.createElement('img');
    img.className = 'qr-img';
    img.src = dataUrl;
    img.alt = 'QR Code：' + item.system + ' ' + item.takeoff;
    img.width = 240;
    img.height = 240;
    imgWrap.appendChild(img);
    card.appendChild(imgWrap);

    var previewWrap = document.createElement('div');
    previewWrap.className = 'qr-preview-wrap';

    var previewLabel = document.createElement('p');
    previewLabel.className = 'qr-preview-label';
    previewLabel.textContent = '掃碼內容預覽';
    previewWrap.appendChild(previewLabel);

    var previewText = document.createElement('pre');
    previewText.className = 'qr-preview';
    previewText.textContent = item.qrText;
    previewWrap.appendChild(previewText);
    card.appendChild(previewWrap);

    var download = document.createElement('a');
    download.className = 'qr-download';
    download.href = dataUrl;
    download.setAttribute('download', item.fileName || logic.sanitizeFilename(item.takeoff) + '.png');
    download.textContent = '下載 PNG';
    card.appendChild(download);

    return card;
  }

  function renderResults(items) {
    resultsEl.textContent = '';
    var fragment = document.createDocumentFragment();
    items.forEach(function (item) {
      fragment.appendChild(buildCard(item));
    });
    resultsEl.appendChild(fragment);
  }

  function triggerDownload(blob, fileName) {
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function handleExcelDownload(job, button) {
    if (
      !window.MPQExcel ||
      !window.JSZip ||
      !window.MPQQR ||
      typeof window.MPQQR.renderDataUrl !== 'function'
    ) {
      showError('Excel 元件載入失敗，請重新整理頁面');
      return;
    }

    var originalLabel = button.textContent;
    button.disabled = true;
    button.textContent = '產生中…';

    var sheets = job.sheets.map(function (sheet) {
      var entry = {
        sheetName: sheet.sheetName,
        templateKey: sheet.templateKey,
        templateSheetName: sheet.templateSheetName,
        machineCode: job.machineCode,
        takeoff: sheet.takeoff,
        needsQr: sheet.needsQr,
      };
      if (sheet.title != null) entry.title = sheet.title;
      if (sheet.needsQr) {
        // Excel 的 QR 圖不放留白邊，直接填滿方框
        var dataUrl = window.MPQQR.renderDataUrl(sheet.qrText, 16, 0);
        entry.qrPngBase64 = dataUrl.split(',')[1];
      }
      return entry;
    });

    Promise.resolve()
      .then(function () {
        return window.MPQExcel.buildFile({
          JSZipImpl: window.JSZip,
          sheets: sheets,
        });
      })
      .then(function (bytes) {
        var blob = new Blob([bytes], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
        triggerDownload(blob, job.fileName);
      })
      .catch(function (err) {
        showError('Excel 產生失敗：' + (err && err.message ? err.message : err));
      })
      .then(function () {
        button.disabled = false;
        button.textContent = originalLabel;
      });
  }

  function renderExcelJobs(jobs) {
    if (!excelPanel || !excelListEl) return;
    excelListEl.textContent = '';
    if (!jobs.length) {
      excelPanel.classList.add('hidden');
      return;
    }
    jobs.forEach(function (job) {
      var row = document.createElement('div');
      row.className = 'excel-item';
      row.setAttribute('data-file', job.fileName);

      var name = document.createElement('span');
      name.className = 'excel-name';
      name.textContent = job.fileName;
      row.appendChild(name);

      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn-excel';
      button.textContent = '下載 Excel';
      button.addEventListener('click', function () {
        handleExcelDownload(job, button);
      });
      row.appendChild(button);

      excelListEl.appendChild(row);
    });
    excelPanel.classList.remove('hidden');
  }

  function handleGenerate() {
    var logic = window.MPQLogic;
    if (!logic) {
      showError('程式載入失敗，請重新整理頁面');
      return;
    }

    var defaults = getDefaults();
    var machineCode = machineInput.value.trim();
    if (!machineCode) {
      showError('請輸入機台碼');
      return;
    }

    var pointsText = pointsInput.value;
    var layout = selectedLayout;
    var visibleQrOptions = layout === 'auto' || layout === 'qr';
    // 置中版／Glycol 版本身不嵌 QR；但同批不符的 PV / PCW / JW 照原版處理（A3 照常嵌 QR、含 FC / SI）
    var needQr = visibleQrOptions ? needQrInput.checked : true;
    var includeFcSi = visibleQrOptions ? needQr && includeFcsiInput.checked : true;

    var invalid = logic.findInvalidPoints
      ? logic.findInvalidPoints(pointsText, layout)
      : logic.findNonA3(pointsText);
    if (invalid.length > 0) {
      showError(
        '以下點位格式無法辨識（需包含 PV / PCW / GCW / JW）：',
        invalid
      );
      return;
    }

    var expanded = logic.expandPoints(pointsText);
    if (expanded.length === 0) {
      showError('請輸入至少一個點位');
      return;
    }

    if (!window.MPQQR || typeof window.MPQQR.renderDataUrl !== 'function') {
      showError('QR 元件載入失敗，請重新整理頁面');
      return;
    }

    var fc = fcInput.value.trim() || defaults.fc;
    var si = siInput.value.trim() || defaults.si;

    var items = logic.buildItems({
      machineCode: machineCode,
      pointsText: pointsText,
      fc: fc,
      si: si,
      includeFcSi: includeFcSi,
    });
    var excelJobs = logic.buildExcelJobs({
      machineCode: machineCode,
      pointsText: pointsText,
      fc: fc,
      si: si,
      layout: layout,
      needQr: needQr,
      includeFcSi: includeFcSi,
    });
    // QR 卡片只顯示 Excel 分頁裡真的有嵌 QR 的點位
    var cardItems = [];
    if (needQr) {
      var pool = {};
      items.forEach(function (item) {
        if (!pool[item.takeoff]) pool[item.takeoff] = [];
        pool[item.takeoff].push(item);
      });
      excelJobs.forEach(function (job) {
        job.sheets.forEach(function (sheet) {
          if (!sheet.needsQr || !sheet.qrText) return;
          var list = pool[sheet.takeoff];
          if (list && list.length) cardItems.push(list.shift());
        });
      });
    }

    hideError();
    resultsEl.textContent = '';
    renderResults(cardItems);
    renderExcelJobs(excelJobs);
  }

  function init() {
    fcInput = document.getElementById('fc-input');
    siInput = document.getElementById('si-input');
    machineInput = document.getElementById('machine-code');
    pointsInput = document.getElementById('points-input');
    generateBtn = document.getElementById('generate-btn');
    errorBox = document.getElementById('error-box');
    resultsEl = document.getElementById('results');
    excelPanel = document.getElementById('excel-panel');
    excelListEl = document.getElementById('excel-list');
    layoutButtons = Array.prototype.slice.call(
      document.querySelectorAll('#layout-picker .layout-option')
    );
    qrOptionsEl = document.getElementById('qr-options');
    needQrInput = document.getElementById('opt-need-qr');
    includeFcsiInput = document.getElementById('opt-include-fcsi');
    fcsiItem = document.getElementById('opt-fcsi-item');

    if (
      !fcInput ||
      !siInput ||
      !machineInput ||
      !pointsInput ||
      !generateBtn ||
      !errorBox ||
      !resultsEl ||
      !excelPanel ||
      !excelListEl ||
      !layoutButtons.length ||
      !qrOptionsEl ||
      !needQrInput ||
      !includeFcsiInput ||
      !fcsiItem
    ) {
      return;
    }

    var settings = readSettings();
    fcInput.value = settings.fc;
    siInput.value = settings.si;

    fcInput.addEventListener('input', saveSettings);
    siInput.addEventListener('input', saveSettings);
    layoutButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        selectLayout(btn.getAttribute('data-layout'));
      });
    });
    needQrInput.addEventListener('change', updateLayoutUI);
    updateLayoutUI();
    generateBtn.addEventListener('click', handleGenerate);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
