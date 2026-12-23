(function (root) {
  'use strict';

  var QUIET_ZONE_MODULES = 4;

  // qrcode-generator 預設的 stringToBytes 只取 charCode 低 8 位元，中文會變亂碼；
  // 改成 UTF-8 位元組，掃描器才能解出正確的中文。
  if (
    root.qrcode &&
    root.qrcode.stringToBytesFuncs &&
    root.qrcode.stringToBytesFuncs['UTF-8']
  ) {
    root.qrcode.stringToBytes = root.qrcode.stringToBytesFuncs['UTF-8'];
  }

  function renderDataUrl(text, cellSize, quietZoneModules) {
    var cell = cellSize == null ? 8 : Number(cellSize);
    if (!isFinite(cell) || cell <= 0) cell = 8;
    var quiet =
      quietZoneModules == null ? QUIET_ZONE_MODULES : Number(quietZoneModules);
    if (!isFinite(quiet) || quiet < 0) quiet = QUIET_ZONE_MODULES;
    quiet = Math.floor(quiet);

    var qr = root.qrcode(0, 'M');
    qr.addData(String(text == null ? '' : text));
    qr.make();

    var count = qr.getModuleCount();
    var totalModules = count + quiet * 2;
    var size = totalModules * cell;

    var canvas = root.document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d');

    if (!ctx) {
      throw new Error('Canvas 2D context is not available');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = '#000000';
    for (var row = 0; row < count; row++) {
      for (var col = 0; col < count; col++) {
        if (qr.isDark(row, col)) {
          ctx.fillRect(
            (col + quiet) * cell,
            (row + quiet) * cell,
            cell,
            cell
          );
        }
      }
    }

    return canvas.toDataURL('image/png');
  }

  var api = { renderDataUrl: renderDataUrl };

  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
  root.MPQQR = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
