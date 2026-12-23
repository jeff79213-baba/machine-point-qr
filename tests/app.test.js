// @vitest-environment jsdom
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
const appSource = fs.readFileSync(path.join(rootDir, 'app.js'), 'utf8');
const logic = require('../logic.js');

const STUB_DATA_URL = 'data:image/png;base64,STUB';
let excelBuildStub;

function extractBodyHtml(html) {
  const match = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (!match) throw new Error('index.html 找不到 <body>');
  return match[1].replace(/<script[\s\S]*?<\/script>/gi, '');
}

const bodyHtml = extractBodyHtml(indexHtml);

function mountBody() {
  document.body.innerHTML = bodyHtml;
}

function bootApp() {
  window.MPQLogic = logic;
  const renderStub = vi.fn(() => STUB_DATA_URL);
  window.MPQQR = { renderDataUrl: renderStub };
  excelBuildStub = vi.fn(() => Promise.resolve(new Uint8Array([80, 75, 3, 4])));
  window.MPQExcel = { buildFile: excelBuildStub };
  window.JSZip = { name: 'JSZipStub' };
  const run = new Function('window', 'document', appSource);
  run(window, document);
  return renderStub;
}

function $(selector) {
  return document.querySelector(selector);
}

function setInput(selector, value) {
  const el = $(selector);
  el.value = value;
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function clickGenerate() {
  $('#generate-btn').click();
}

describe('機台點位 QR 產生器頁面', () => {
  let renderStub;

  beforeEach(() => {
    window.localStorage.clear();
    window.URL.createObjectURL = vi.fn(() => 'blob:stub');
    window.URL.revokeObjectURL = vi.fn();
    mountBody();
    renderStub = bootApp();
  });

  it('1. 初始載入時 FC / SI 欄位為預設值', () => {
    expect($('#fc-input').value).toBe('張智翔(244881)');
    expect($('#si-input').value).toBe('傅思華(256891)');
    expect($('#error-box').classList.contains('hidden')).toBe(true);
    expect($('#results').children).toHaveLength(0);
  });

  it('2. 修改 FC / SI 會存到 localStorage，重新載入後回復新值', () => {
    setInput('#fc-input', '王先生(123456)');
    setInput('#si-input', '李小姐(6543)');

    expect(JSON.parse(window.localStorage.getItem('mpq-settings'))).toEqual({
      fc: '王先生(123456)',
      si: '李小姐(6543)',
    });

    // 模擬重新整理頁面：重建 DOM 並重新執行 app.js
    mountBody();
    bootApp();

    expect($('#fc-input').value).toBe('王先生(123456)');
    expect($('#si-input').value).toBe('李小姐(6543)');
  });

  it('3. 機台碼空白時按產生：顯示錯誤、不產生任何卡片', () => {
    $('#machine-code').value = '   ';
    $('#points-input').value = 'A3-2-PV(S)-L55-f-15-06';
    clickGenerate();

    const errorBox = $('#error-box');
    expect(errorBox.classList.contains('hidden')).toBe(false);
    expect(errorBox.textContent).toContain('請輸入機台碼');
    expect(document.querySelectorAll('#results .qr-card')).toHaveLength(0);
    expect(renderStub).not.toHaveBeenCalled();
  });

  it('4. 無法辨識系統的點位：顯示警告並列出違規行，不產生任何卡片', () => {
    $('#machine-code').value = 'ABC12345678';
    $('#points-input').value = [
      'A3-2-PV(S)-L55-f-15-06',
      'XYZ-123-456',
      'INVALID-POINT-01',
    ].join('\n');
    clickGenerate();

    const errorBox = $('#error-box');
    expect(errorBox.classList.contains('hidden')).toBe(false);
    expect(errorBox.textContent).toContain('PV');
    expect(errorBox.textContent).toContain('XYZ-123-456');
    expect(errorBox.textContent).toContain('INVALID-POINT-01');
    expect(document.querySelectorAll('#results .qr-card')).toHaveLength(0);
    expect(renderStub).not.toHaveBeenCalled();
  });

  it('5. 輸入機台碼與 3 行點位（含 PCW）產生 4 張卡片，內容與下載連結正確', () => {
    $('#machine-code').value = 'ABC12345678';
    $('#points-input').value = [
      'A3-2-PV(S)-L55-f-15-06',
      'A3-2-PCW(S)-L55-e-20-08',
      'A3-2-JW(S)-L55-e-15-01',
    ].join('\n');
    clickGenerate();

    expect($('#error-box').classList.contains('hidden')).toBe(true);

    const cards = Array.from(document.querySelectorAll('#results .qr-card'));
    expect(cards).toHaveLength(4);

    const expectedTakeoffs = [
      'A3-2-PV(S)-L55-f-15-06',
      'A3-2-PCWS(S)-L55-e-20-08',
      'A3-2-PCWR(S)-L55-e-20-08',
      'A3-2-JW(S)-L55-e-15-01',
    ];
    expect(cards.map((c) => c.getAttribute('data-takeoff'))).toEqual(expectedTakeoffs);
    expect(cards.map((c) => c.querySelector('.qr-system').textContent)).toEqual([
      'PV',
      'PCW',
      'PCW',
      'JW',
    ]);
    expect(cards.map((c) => c.querySelector('.qr-takeoff').textContent)).toEqual(
      expectedTakeoffs
    );

    // PCW 展開的兩張卡片：系統都是 PCW，Take-off 分別是 PCWS 與 PCWR
    const pcwCards = cards.filter(
      (c) => c.querySelector('.qr-system').textContent === 'PCW'
    );
    expect(pcwCards).toHaveLength(2);
    expect(pcwCards.map((c) => c.querySelector('.qr-takeoff').textContent)).toEqual([
      'A3-2-PCWS(S)-L55-e-20-08',
      'A3-2-PCWR(S)-L55-e-20-08',
    ]);

    const expectedFileNames = [
      'ABC12345678-PV.png',
      'ABC12345678-PCW-S.png',
      'ABC12345678-PCW-R.png',
      'ABC12345678-JW.png',
    ];
    cards.forEach((card, index) => {
      const img = card.querySelector('img.qr-img');
      const link = card.querySelector('a.qr-download');
      expect(img).not.toBeNull();
      expect(img.getAttribute('src')).toBe(STUB_DATA_URL);
      expect(link).not.toBeNull();
      expect(link.getAttribute('download')).toBe(expectedFileNames[index]);
      expect(link.getAttribute('href')).toBe(STUB_DATA_URL);
    });

    expect(renderStub).toHaveBeenCalledTimes(4);
    const renderedTexts = renderStub.mock.calls.map((call) => call[0]);
    expect(renderedTexts).toContain(
      '機台碼 ABC12345678\n系統:PCW--\nTake-off: A3-2-PCWS(S)-L55-e-20-08\nFC:張智翔(244881) SI:傅思華(256891)'
    );
    expect(renderedTexts).toContain(
      '機台碼 ABC12345678\n系統:PCW--\nTake-off: A3-2-PCWR(S)-L55-e-20-08\nFC:張智翔(244881) SI:傅思華(256891)'
    );
    expect(renderedTexts).toContain(
      '機台碼 ABC12345678\n系統:JW--\nTake-off: A3-2-JW(S)-L55-e-15-01\nFC:張智翔(244881) SI:傅思華(256891)'
    );
    expect(renderedTexts).toContain(
      '機台碼 ABC12345678\n系統:PV--\nTake-off: A3-2-PV(S)-L55-f-15-06\nFC:張智翔(244881) SI:傅思華(256891)'
    );

    // 每張卡片都有四行掃碼內容預覽，順序固定：機台碼 → 系統 → Take-off → FC/SI
    cards.forEach((card) => {
      const preview = card.querySelector('.qr-preview');
      expect(preview).not.toBeNull();
      const lines = preview.textContent.split('\n');
      expect(lines).toHaveLength(4);
      expect(lines[0]).toBe('機台碼 ABC12345678');
      expect(lines[1]).toMatch(/^系統:(PV|PCW|JW)--$/);
      expect(lines[2]).toBe('Take-off: ' + card.getAttribute('data-takeoff'));
      expect(lines[3]).toBe('FC:張智翔(244881) SI:傅思華(256891)');

      const img = card.querySelector('img.qr-img');
      expect(card.querySelector('.qr-preview-wrap').contains(img)).toBe(false);
    });
  });

  it('6. localStorage 存了壞掉的 JSON：載入不當機，FC / SI 回到預設值', () => {
    window.localStorage.setItem('mpq-settings', '{broken-json');
    mountBody();

    expect(() => bootApp()).not.toThrow();
    expect($('#fc-input').value).toBe('張智翔(244881)');
    expect($('#si-input').value).toBe('傅思華(256891)');
  });

  it('沒有輸入任何點位時顯示「請輸入至少一個點位」', () => {
    $('#machine-code').value = 'ABC12345678';
    $('#points-input').value = '   \n\n  ';
    clickGenerate();

    const errorBox = $('#error-box');
    expect(errorBox.classList.contains('hidden')).toBe(false);
    expect(errorBox.textContent).toContain('請輸入至少一個點位');
    expect(document.querySelectorAll('#results .qr-card')).toHaveLength(0);
  });

  it('index.html 的 CSS/JS 都帶版本參數，避免手機快取舊程式', () => {
    [
      'styles.css',
      'vendor/qrcode.js',
      'vendor/jszip.min.js',
      'logic.js',
      'qr-render.js',
      'excel-export.js',
      'app.js',
    ].forEach((asset) => {
      const escaped = asset.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      expect(indexHtml).toMatch(new RegExp(escaped + '\\?v='));
    });
    expect(indexHtml).toContain('版本 20261223k');
  });

  it('兩行相同 PCW 點位：下載檔名自動加上 (1)', () => {
    $('#machine-code').value = 'AVZHLM0100';
    $('#points-input').value = [
      'A3-2-PCW(S)-L55-e-20-08',
      'A3-2-PCW(S)-L55-e-20-02',
    ].join('\n');
    clickGenerate();

    const links = Array.from(document.querySelectorAll('#results a.qr-download'));
    expect(links.map((a) => a.getAttribute('download'))).toEqual([
      'AVZHLM0100-PCW-S.png',
      'AVZHLM0100-PCW-R.png',
      'AVZHLM0100-PCW-S(1).png',
      'AVZHLM0100-PCW-R(1).png',
    ]);
  });

  it('FC / SI 留空時產生 QR 會退回預設值', () => {
    setInput('#fc-input', '');
    setInput('#si-input', '   ');
    $('#machine-code').value = 'ABC12345678';
    $('#points-input').value = 'A3-2-PV(S)-L55-f-15-06';
    clickGenerate();

    expect(renderStub).toHaveBeenCalledTimes(1);
    expect(renderStub.mock.calls[0][0]).toBe(
      '機台碼 ABC12345678\n系統:PV--\nTake-off: A3-2-PV(S)-L55-f-15-06\nFC:張智翔(244881) SI:傅思華(256891)'
    );
  });

  function excelFiles() {
    return Array.from(document.querySelectorAll('#excel-list .excel-item')).map(
      (row) => row.getAttribute('data-file')
    );
  }

  it('A3 輸入產生 Excel 清單：PV / PCW（裸 PCW 合併一檔）/ JW', () => {
    $('#machine-code').value = 'AVZHLM0100';
    $('#points-input').value = [
      'A3-2-PV(S)-L20-f-14-04',
      'A3-2-PCW(S)-L55-e-20-08',
      'A3-2-JW(S)-L55-e-15-01',
    ].join('\n');
    clickGenerate();

    expect($('#excel-panel').classList.contains('hidden')).toBe(false);
    expect(excelFiles()).toEqual([
      'AVZHLM0100-PV.xlsx',
      'AVZHLM0100-PCW.xlsx',
      'AVZHLM0100-JW.xlsx',
    ]);
    expect(document.querySelectorAll('#excel-list .btn-excel')).toHaveLength(3);
  });

  it('A3 多點位：同系統同一檔（不同點位分頁）；A1 / A2 不產生 QR 卡片、只產生 Excel', () => {
    $('#machine-code').value = 'AVZHLM0100';
    $('#points-input').value = [
      'A3-2-PV(S)-L20-f-14-04',
      'A3-2-PV(S)-L20-f-14-05',
      'A3-2-PCW(S)-L55-e-20-08',
      'A3-2-PCW(S)-L55-e-20-09',
      'A3-2-JW(S)-L55-e-15-01',
    ].join('\n');
    clickGenerate();
    expect(excelFiles()).toEqual([
      'AVZHLM0100-PV.xlsx',
      'AVZHLM0100-PCW.xlsx',
      'AVZHLM0100-JW.xlsx',
    ]);

    $('#points-input').value = [
      'A1-2-PV(S)-L40-h-12-02',
      'A2-2-PCW(S)-L55-e-20-08',
    ].join('\n');
    renderStub.mockClear();
    clickGenerate();

    expect($('#error-box').classList.contains('hidden')).toBe(true);
    expect(document.querySelectorAll('#results .qr-card')).toHaveLength(0);
    expect(renderStub).not.toHaveBeenCalled();
    expect(excelFiles()).toEqual([
      'AVZHLM0100-PV.xlsx',
      'AVZHLM0100-PCW.xlsx',
    ]);
  });

  it('按「下載 Excel」：A3 用對應範本並把每張表的 QR 圖一起送出，完成後觸發下載', async () => {
    const clickSpy = vi
      .spyOn(window.HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    $('#machine-code').value = 'AVZHLM0100';
    $('#points-input').value = [
      'A3-2-PCW(S)-L55-e-20-08',
      'A3-2-PCW(S)-L55-e-20-09',
    ].join('\n');
    clickGenerate();
    renderStub.mockClear();

    const button = document.querySelector('#excel-list .btn-excel');
    button.click();

    await vi.waitFor(() => expect(excelBuildStub).toHaveBeenCalledTimes(1));
    const arg = excelBuildStub.mock.calls[0][0];
    expect(arg.JSZipImpl).toBe(window.JSZip);
    expect(arg.sheets.map((s) => s.sheetName)).toEqual([
      'PCW-S',
      'PCW-R',
      'PCW-S(1)',
      'PCW-R(1)',
    ]);
    expect(arg.sheets.map((s) => s.templateKey)).toEqual([
      'pcw',
      'pcw',
      'pcw',
      'pcw',
    ]);
    expect(arg.sheets.map((s) => s.templateSheetName)).toEqual([
      'PCWS',
      'PCWR',
      'PCWS',
      'PCWR',
    ]);
    expect(arg.sheets.map((s) => s.takeoff)).toEqual([
      'A3-2-PCWS(S)-L55-e-20-08',
      'A3-2-PCWR(S)-L55-e-20-08',
      'A3-2-PCWS(S)-L55-e-20-09',
      'A3-2-PCWR(S)-L55-e-20-09',
    ]);
    expect(arg.sheets[0].machineCode).toBe('AVZHLM0100');
    expect(arg.sheets.map((s) => s.qrPngBase64)).toEqual([
      'STUB',
      'STUB',
      'STUB',
      'STUB',
    ]);
    expect(renderStub).toHaveBeenCalledTimes(4);
    renderStub.mock.calls.forEach((call) => {
      expect(call[1]).toBe(16);
      expect(call[2]).toBe(0);
    });

    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(window.URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalled();
    clickSpy.mockRestore();
  });

  it('A1 點位下載 Excel：使用 A1A2 範本、不產生 QR 圖、不呼叫 QR 繪製', async () => {
    const clickSpy = vi
      .spyOn(window.HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    $('#machine-code').value = 'AVZHLM0100';
    $('#points-input').value = 'A1-2-PV(S)-L40-h-12-02';
    clickGenerate();

    document.querySelector('#excel-list .btn-excel').click();
    await vi.waitFor(() => expect(excelBuildStub).toHaveBeenCalledTimes(1));
    const arg = excelBuildStub.mock.calls[0][0];
    expect(arg.sheets).toHaveLength(1);
    expect(arg.sheets[0].templateKey).toBe('a1pv');
    expect(arg.sheets[0].templateSheetName).toBe('PV');
    expect(arg.sheets[0].sheetName).toBe('PV');
    expect(arg.sheets[0].needsQr).toBe(false);
    expect(arg.sheets[0].qrPngBase64).toBeUndefined();
    expect(renderStub).not.toHaveBeenCalled();
    clickSpy.mockRestore();
  });
  it('版面選擇：預設原版、點圖切換版面並控制 QR 選項顯示', () => {
    const buttons = Array.from(
      document.querySelectorAll('#layout-picker .layout-option')
    );
    expect(buttons.map((b) => b.getAttribute('data-layout'))).toEqual([
      'auto',
      'qr',
      'center',
      'glycol',
    ]);
    expect(buttons[0].classList.contains('is-active')).toBe(true);
    expect($('#qr-options').classList.contains('hidden')).toBe(false);
    expect($('#opt-need-qr').checked).toBe(true);
    expect($('#opt-include-fcsi').checked).toBe(true);

    const qrBtn = buttons.find((b) => b.getAttribute('data-layout') === 'qr');
    qrBtn.click();
    expect(qrBtn.classList.contains('is-active')).toBe(true);
    expect($('#qr-options').classList.contains('hidden')).toBe(false);
    expect($('#opt-include-fcsi').checked).toBe(false);

    const centerBtn = buttons.find((b) => b.getAttribute('data-layout') === 'center');
    centerBtn.click();
    expect(centerBtn.classList.contains('is-active')).toBe(true);
    expect($('#qr-options').classList.contains('hidden')).toBe(true);

    const glycolBtn = buttons.find((b) => b.getAttribute('data-layout') === 'glycol');
    glycolBtn.click();
    expect(glycolBtn.classList.contains('is-active')).toBe(true);
    expect($('#qr-options').classList.contains('hidden')).toBe(true);
  });

  it('置中版：只接受 PCW，分頁 PCW-S / PCW-R，無 QR 卡片；下載 Excel 用 center 範本', async () => {
    document.querySelector('#layout-picker [data-layout="center"]').click();
    $('#machine-code').value = 'D14LLJOPMD';
    $('#points-input').value = 'P-PCW(W)-L1-G-22';
    clickGenerate();

    expect($('#error-box').classList.contains('hidden')).toBe(true);
    expect(document.querySelectorAll('#results .qr-card')).toHaveLength(0);
    expect(renderStub).not.toHaveBeenCalled();
    expect(excelFiles()).toEqual(['D14LLJOPMD-PCW.xlsx']);

    const clickSpy = vi
      .spyOn(window.HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    document.querySelector('#excel-list .btn-excel').click();
    await vi.waitFor(() => expect(excelBuildStub).toHaveBeenCalledTimes(1));
    const arg = excelBuildStub.mock.calls[0][0];
    expect(arg.sheets.map((s) => s.templateKey)).toEqual(['center', 'center']);
    expect(arg.sheets.map((s) => s.templateSheetName)).toEqual(['PCW-S', 'PCW-R']);
    expect(arg.sheets.map((s) => s.sheetName)).toEqual(['PCW-S', 'PCW-R']);
    expect(arg.sheets.map((s) => s.takeoff)).toEqual([
      'P-PCW(W)-L1-G-22',
      'P-PCW(W)-L1-G-22',
    ]);
    expect(
      arg.sheets.every((s) => s.needsQr === false && s.qrPngBase64 === undefined)
    ).toBe(true);
    clickSpy.mockRestore();
  });

  it('置中版：混合 PV / PCW / JW 也能用，PCW 走置中版、PV / JW 照原版', async () => {
    document.querySelector('#layout-picker [data-layout="center"]').click();
    $('#machine-code').value = 'AVZHLM0100';
    $('#points-input').value = [
      'A3-1-PV(N)-L40-s-03-04',
      'A3-1-PCW(N)-L40-t-02-06',
      'A3-1-PCW(N)-L40-s-03-04',
      'A3-1-JW(N)-L40-s-03-02',
    ].join('\n');
    clickGenerate();

    expect($('#error-box').classList.contains('hidden')).toBe(true);
    // 置中版全部點位都沒有 QR
    expect(document.querySelectorAll('#results .qr-card')).toHaveLength(0);
    expect(renderStub).not.toHaveBeenCalled();
    expect(excelFiles()).toEqual([
      'AVZHLM0100-PV.xlsx',
      'AVZHLM0100-PCW.xlsx',
      'AVZHLM0100-JW.xlsx',
    ]);

    const clickSpy = vi
      .spyOn(window.HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    const buttons = document.querySelectorAll('#excel-list .btn-excel');
    buttons[1].click();
    await vi.waitFor(() => expect(excelBuildStub).toHaveBeenCalledTimes(1));
    const arg = excelBuildStub.mock.calls[0][0];
    expect(arg.sheets.map((s) => s.sheetName)).toEqual([
      'PCW-S',
      'PCW-R',
      'PCW-S(1)',
      'PCW-R(1)',
    ]);
    expect(arg.sheets.map((s) => s.templateKey)).toEqual([
      'center',
      'center',
      'center',
      'center',
    ]);
    expect(arg.sheets.map((s) => s.takeoff)).toEqual([
      'A3-1-PCW(N)-L40-t-02-06',
      'A3-1-PCW(N)-L40-t-02-06',
      'A3-1-PCW(N)-L40-s-03-04',
      'A3-1-PCW(N)-L40-s-03-04',
    ]);
    expect(
      arg.sheets.every((s) => s.needsQr === false && s.qrPngBase64 === undefined)
    ).toBe(true);
    clickSpy.mockRestore();
  });

  it('Glycol 版：混合輸入可用；GCW 點位走 Glycol-S / Glycol-R，其他照原版', async () => {
    document.querySelector('#layout-picker [data-layout="glycol"]').click();
    $('#machine-code').value = 'AX5613-0833';
    $('#points-input').value = [
      'A3-1-PV(N)-L40-s-03-04',
      'MTB-GCW-L30-10-1-06',
      'A3-1-JW(N)-L40-s-03-02',
    ].join('\n');
    clickGenerate();

    expect($('#error-box').classList.contains('hidden')).toBe(true);
    // Glycol 版全部點位都沒有 QR
    expect(document.querySelectorAll('#results .qr-card')).toHaveLength(0);
    expect(renderStub).not.toHaveBeenCalled();
    expect(excelFiles()).toEqual([
      'Glycol-AX5613-0833-PV.xlsx',
      'AX5613-0833-GCW.xlsx',
      'Glycol-AX5613-0833-JW.xlsx',
    ]);

    const clickSpy = vi
      .spyOn(window.HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    const buttons = document.querySelectorAll('#excel-list .btn-excel');
    buttons[1].click();
    await vi.waitFor(() => expect(excelBuildStub).toHaveBeenCalledTimes(1));
    const arg = excelBuildStub.mock.calls[0][0];
    expect(arg.sheets.map((s) => s.templateKey)).toEqual(['glycol', 'glycol']);
    expect(arg.sheets.map((s) => s.sheetName)).toEqual(['GCW-S', 'GCW-R']);
    expect(arg.sheets.map((s) => s.title)).toEqual(['Glycol-S', 'Glycol-R']);
    expect(arg.sheets.map((s) => s.takeoff)).toEqual([
      'MTB-GCW-L30-10-1-06',
      'MTB-GCW-L30-10-1-06',
    ]);
    clickSpy.mockRestore();
  });

  it('QR 版：非 A3 前綴也用 A3 範本產生 QR；可選是否需要 QR 與是否加 FC / SI', async () => {
    document.querySelector('#layout-picker [data-layout="qr"]').click();
    $('#machine-code').value = 'AVZHLM0100';
    $('#points-input').value = 'R1-PV(N)-L20-j-08-02';
    clickGenerate();

    expect(document.querySelectorAll('#results .qr-card')).toHaveLength(1);
    expect(renderStub).toHaveBeenCalledTimes(1);
    expect(renderStub.mock.calls[0][0]).toBe(
      '機台碼 AVZHLM0100\n系統:PV--\nTake-off: R1-PV(N)-L20-j-08-02'
    );
    expect(document.querySelector('.qr-preview').textContent.split('\n')).toHaveLength(3);

    $('#opt-include-fcsi').checked = true;
    clickGenerate();
    const withFc = renderStub.mock.calls[renderStub.mock.calls.length - 1][0];
    expect(withFc).toContain('FC:張智翔(244881) SI:傅思華(256891)');
    expect(withFc.split('\n')).toHaveLength(4);

    $('#opt-need-qr').checked = false;
    $('#opt-need-qr').dispatchEvent(new window.Event('change', { bubbles: true }));
    expect($('#opt-include-fcsi').disabled).toBe(true);
    renderStub.mockClear();
    clickGenerate();
    expect(document.querySelectorAll('#results .qr-card')).toHaveLength(0);
    expect(renderStub).not.toHaveBeenCalled();

    const clickSpy = vi
      .spyOn(window.HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    document.querySelector('#excel-list .btn-excel').click();
    await vi.waitFor(() => expect(excelBuildStub).toHaveBeenCalledTimes(1));
    const arg = excelBuildStub.mock.calls[0][0];
    expect(arg.sheets[0].templateKey).toBe('pv');
    expect(arg.sheets[0].needsQr).toBe(false);
    expect(arg.sheets[0].qrPngBase64).toBeUndefined();
    clickSpy.mockRestore();
  });

  it('原版：取消「QR 內容加入 FC / SI」→ 預覽與 QR 只剩三行', () => {
    $('#machine-code').value = 'AVZHLM0100';
    $('#points-input').value = 'A3-2-PV(S)-L20-f-14-04';
    $('#opt-include-fcsi').checked = false;
    clickGenerate();
    expect(document.querySelectorAll('#results .qr-card')).toHaveLength(1);
    expect(renderStub.mock.calls[0][0]).toBe(
      '機台碼 AVZHLM0100\n系統:PV--\nTake-off: A3-2-PV(S)-L20-f-14-04'
    );
    expect(document.querySelector('.qr-preview').textContent.split('\n')).toHaveLength(3);
  });

});
