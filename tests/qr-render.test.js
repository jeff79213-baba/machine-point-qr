const fs = require('fs');
const path = require('path');
const qrcode = require('../vendor/qrcode.js');
const jsQRModule = require('jsqr');
const jsQR = jsQRModule.default || jsQRModule;

const renderSource = fs.readFileSync(path.join(__dirname, '..', 'qr-render.js'), 'utf8');

function createFakeCanvas() {
  const ops = [];
  const canvas = {
    width: 0,
    height: 0,
    ops,
    getContext() {
      let fillStyle = '';
      return {
        get fillStyle() {
          return fillStyle;
        },
        set fillStyle(value) {
          fillStyle = value;
        },
        fillRect(x, y, w, h) {
          ops.push({ x, y, w, h, fillStyle: String(fillStyle).toLowerCase() });
        },
      };
    },
    toDataURL() {
      return 'data:image/png;base64,FAKE';
    },
  };
  return canvas;
}

function rasterize(canvas) {
  const { width, height, ops } = canvas;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255;
    data[i + 1] = 255;
    data[i + 2] = 255;
    data[i + 3] = 255;
  }
  ops.forEach((op) => {
    const isWhite = op.fillStyle === '#ffffff' || op.fillStyle === '#fff' || op.fillStyle === 'white';
    const value = isWhite ? 255 : 0;
    for (let y = op.y; y < op.y + op.h; y++) {
      for (let x = op.x; x < op.x + op.w; x++) {
        const idx = (y * width + x) * 4;
        data[idx] = value;
        data[idx + 1] = value;
        data[idx + 2] = value;
        data[idx + 3] = 255;
      }
    }
  });
  return { data, width, height };
}

function loadRenderer() {
  let lastCanvas = null;
  const root = {
    qrcode,
    document: {
      createElement() {
        lastCanvas = createFakeCanvas();
        return lastCanvas;
      },
    },
  };
  const api = new Function('globalThis', renderSource + '\nreturn globalThis.MPQQR;')(root);
  return { api, getCanvas: () => lastCanvas };
}

describe('QR 繪製與編碼', () => {
  it('中文四行 QR 內容可被掃描解碼回原字串（UTF-8，順序不變）', () => {
    const { api, getCanvas } = loadRenderer();
    const text = [
      '機台碼 KALNLP9200',
      '系統:PV--',
      'Take-off: A3-2-PV(S)-L20-f-14-04',
      'FC:張先生(244881) SI:許先生(6873)',
    ].join('\n');

    const dataUrl = api.renderDataUrl(text, 8);
    expect(dataUrl).toBe('data:image/png;base64,FAKE');

    const image = rasterize(getCanvas());
    const decoded = jsQR(image.data, image.width, image.height);
    expect(decoded).not.toBeNull();
    expect(decoded.data).toBe(text);
    expect(decoded.data.split('\n')).toEqual([
      '機台碼 KALNLP9200',
      '系統:PV--',
      'Take-off: A3-2-PV(S)-L20-f-14-04',
      'FC:張先生(244881) SI:許先生(6873)',
    ]);
  });

  it('quietZone = 0 時不保留留白邊，圖片尺寸比預設少 8 個模組', () => {
    const first = loadRenderer();
    first.api.renderDataUrl('A3-2-PV(S)-L20-f-14-04', 8);
    const defaultWidth = first.getCanvas().width;

    const second = loadRenderer();
    second.api.renderDataUrl('A3-2-PV(S)-L20-f-14-04', 8, 0);
    const filledWidth = second.getCanvas().width;

    expect(defaultWidth - filledWidth).toBe(8 * 8);
    expect(filledWidth % 8).toBe(0);
  });
});
