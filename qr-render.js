(function (root) {
  'use strict';

  var QUIET_ZONE_MODULES = 4;

  function renderDataUrl(text, cellSize) {
    var cell = cellSize == null ? 8 : Number(cellSize);
    if (!isFinite(cell) || cell <= 0) cell = 8;

    var qr = root.qrcode(0, 'M');
    qr.addData(String(text == null ? '' : text));
    qr.make();

    var count = qr.getModuleCount();
    var totalModules = count + QUIET_ZONE_MODULES * 2;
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
            (col + QUIET_ZONE_MODULES) * cell,
            (row + QUIET_ZONE_MODULES) * cell,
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
