// @vitest-environment jsdom
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
const appSource = fs.readFileSync(path.join(rootDir, 'app.js'), 'utf8');
const logic = require('../logic.js');

const STUB_DATA_URL = 'data:image/png;base64,STUB';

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
    mountBody();
    renderStub = bootApp();
  });

  it('1. 初始載入時 FC / SI 欄位為預設值', () => {
    expect($('#fc-input').value).toBe('張先生(888888)');
    expect($('#si-input').value).toBe('許先生(8888)');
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

  it('4. 點位含非 A3 開頭：顯示警告並列出違規行，不產生任何卡片', () => {
    $('#machine-code').value = 'ABC12345678';
    $('#points-input').value = [
      'A3-2-PV(S)-L55-f-15-06',
      'B3-2-PV(S)-L55-f-15-06',
      'C3-2-JW(S)-L55-e-15-01',
    ].join('\n');
    clickGenerate();

    const errorBox = $('#error-box');
    expect(errorBox.classList.contains('hidden')).toBe(false);
    expect(errorBox.textContent).toContain('A3');
    expect(errorBox.textContent).toContain('B3-2-PV(S)-L55-f-15-06');
    expect(errorBox.textContent).toContain('C3-2-JW(S)-L55-e-15-01');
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
      '機台碼 ABC12345678\n系統:PCW--\nTake-off: A3-2-PCWS(S)-L55-e-20-08\nFC:張先生(888888) SI:許先生(8888)'
    );
    expect(renderedTexts).toContain(
      '機台碼 ABC12345678\n系統:PCW--\nTake-off: A3-2-PCWR(S)-L55-e-20-08\nFC:張先生(888888) SI:許先生(8888)'
    );
    expect(renderedTexts).toContain(
      '機台碼 ABC12345678\n系統:JW--\nTake-off: A3-2-JW(S)-L55-e-15-01\nFC:張先生(888888) SI:許先生(8888)'
    );
    expect(renderedTexts).toContain(
      '機台碼 ABC12345678\n系統:PV--\nTake-off: A3-2-PV(S)-L55-f-15-06\nFC:張先生(888888) SI:許先生(8888)'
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
      expect(lines[3]).toBe('FC:張先生(888888) SI:許先生(8888)');

      const img = card.querySelector('img.qr-img');
      expect(card.querySelector('.qr-preview-wrap').contains(img)).toBe(false);
    });
  });

  it('6. localStorage 存了壞掉的 JSON：載入不當機，FC / SI 回到預設值', () => {
    window.localStorage.setItem('mpq-settings', '{broken-json');
    mountBody();

    expect(() => bootApp()).not.toThrow();
    expect($('#fc-input').value).toBe('張先生(888888)');
    expect($('#si-input').value).toBe('許先生(8888)');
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
    ['styles.css', 'vendor/qrcode.js', 'logic.js', 'qr-render.js', 'app.js'].forEach(
      (asset) => {
        const escaped = asset.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        expect(indexHtml).toMatch(new RegExp(escaped + '\\?v='));
      }
    );
    expect(indexHtml).toContain('版本 20261223c');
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
      '機台碼 ABC12345678\n系統:PV--\nTake-off: A3-2-PV(S)-L55-f-15-06\nFC:張先生(888888) SI:許先生(8888)'
    );
  });
});
