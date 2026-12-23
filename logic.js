(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MPQLogic = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULT_SETTINGS = {
    fc: '張先生(888888)',
    si: '許先生(8888)',
  };

  function normalizeLines(text) {
    return String(text == null ? '' : text)
      .split(/\r?\n/)
      .map(function (line) {
        return line.trim();
      })
      .filter(function (line) {
        return line.length > 0;
      });
  }

  function expandPoints(text) {
    var result = [];
    normalizeLines(text).forEach(function (line) {
      if (/PCW(?![SR])/.test(line)) {
        result.push(line.replace(/PCW(?![SR])/g, 'PCWS'));
        result.push(line.replace(/PCW(?![SR])/g, 'PCWR'));
      } else {
        result.push(line);
      }
    });
    return result;
  }

  function findNonA3(text) {
    return normalizeLines(text).filter(function (line) {
      return line.indexOf('A3') !== 0;
    });
  }

  function detectSystem(takeoff) {
    var value = String(takeoff == null ? '' : takeoff);
    if (value.indexOf('PCW') !== -1) return 'PCW';
    if (value.indexOf('JW') !== -1) return 'JW';
    return 'PV';
  }

  function buildQrText(options) {
    var opts = options || {};
    var machineCode = opts.machineCode == null ? '' : String(opts.machineCode);
    var takeoff = opts.takeoff == null ? '' : String(opts.takeoff);
    var fc = opts.fc == null ? '' : String(opts.fc);
    var si = opts.si == null ? '' : String(opts.si);
    var system = detectSystem(takeoff);
    return (
      '機台碼 ' + machineCode + '\n' +
      '系統:' + system + '--\n' +
      'Take-off: ' + takeoff + '\n' +
      'FC:' + fc + ' SI:' + si
    );
  }

  function sanitizeFilename(name) {
    return String(name == null ? '' : name).replace(/[\\/:*?"<>|]/g, '_');
  }

  function buildFileSuffix(takeoff, system) {
    if (system === 'PCW') {
      if (/PCWR(?![A-Z])/.test(takeoff)) return 'PCW-R';
      if (/PCWS(?![A-Z])/.test(takeoff)) return 'PCW-S';
      return 'PCW';
    }
    return system;
  }

  function buildFileName(machineCode, takeoff, system, usedCounts) {
    var safeMachine = sanitizeFilename(String(machineCode == null ? '' : machineCode));
    var base = safeMachine + '-' + buildFileSuffix(takeoff, system);
    var count = (usedCounts && usedCounts[base]) || 0;
    if (usedCounts) usedCounts[base] = count + 1;
    return base + (count > 0 ? '(' + count + ')' : '') + '.png';
  }

  function buildItems(options) {
    var opts = options || {};
    var machineCode = opts.machineCode == null ? '' : String(opts.machineCode);
    var fc = opts.fc == null ? '' : String(opts.fc);
    var si = opts.si == null ? '' : String(opts.si);
    var usedCounts = {};
    return expandPoints(opts.pointsText).map(function (takeoff) {
      var system = detectSystem(takeoff);
      return {
        takeoff: takeoff,
        system: system,
        qrText: buildQrText({ machineCode: machineCode, takeoff: takeoff, fc: fc, si: si }),
        fileName: buildFileName(machineCode, takeoff, system, usedCounts),
      };
    });
  }

  return {
    expandPoints: expandPoints,
    findNonA3: findNonA3,
    detectSystem: detectSystem,
    buildQrText: buildQrText,
    sanitizeFilename: sanitizeFilename,
    buildItems: buildItems,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
  };
});
