(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MPQLogic = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULT_SETTINGS = {
    fc: '張智翔(244881)',
    si: '傅思華(256891)',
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

  function hasSystemKeyword(line) {
    return /(?:^|[^A-Z])(?:PCWS|PCWR|PCW|JW|PV)(?![A-Z])/.test(line);
  }

  function hasGcwKeyword(line) {
    return /(?:^|[^A-Z])(?:GCWS|GCWR|GCW)(?![A-Z])/.test(line);
  }

  function hasAnyKeyword(line) {
    return hasSystemKeyword(line) || hasGcwKeyword(line);
  }

  // 前綴不限，只要格式裡看得到 PV / PCW / GCW / JW 就處理
  function findInvalidPoints(text, layout) {
    return normalizeLines(text).filter(function (line) {
      return !hasAnyKeyword(line);
    });
  }

  function findNonA3(text) {
    return findInvalidPoints(text, 'auto');
  }

  function detectSystem(takeoff) {
    var value = String(takeoff == null ? '' : takeoff);
    if (value.indexOf('PCW') !== -1) return 'PCW';
    if (value.indexOf('JW') !== -1) return 'JW';
    if (value.indexOf('GCW') !== -1) return 'GCW';
    return 'PV';
  }

  function buildQrText(options) {
    var opts = options || {};
    var machineCode = opts.machineCode == null ? '' : String(opts.machineCode);
    var takeoff = opts.takeoff == null ? '' : String(opts.takeoff);
    var fc = opts.fc == null ? '' : String(opts.fc);
    var si = opts.si == null ? '' : String(opts.si);
    var includeFcSi = opts.includeFcSi !== false;
    var system = detectSystem(takeoff);
    var text =
      '機台碼 ' + machineCode + '\n' +
      '系統:' + system + '--\n' +
      'Take-off: ' + takeoff;
    if (includeFcSi) text += '\nFC:' + fc + ' SI:' + si;
    return text;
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
    var includeFcSi = opts.includeFcSi !== false;
    var usedCounts = {};
    return expandPoints(opts.pointsText).map(function (takeoff) {
      var system = detectSystem(takeoff);
      return {
        takeoff: takeoff,
        system: system,
        qrText: buildQrText({
          machineCode: machineCode,
          takeoff: takeoff,
          fc: fc,
          si: si,
          includeFcSi: includeFcSi,
        }),
        fileName: buildFileName(machineCode, takeoff, system, usedCounts),
      };
    });
  }

  function buildExcelJobs(options) {
    var opts = options || {};
    var machineCode = opts.machineCode == null ? '' : String(opts.machineCode);
    var fc = opts.fc == null ? '' : String(opts.fc);
    var si = opts.si == null ? '' : String(opts.si);
    var layout = opts.layout || 'auto';
    var needQr = opts.needQr !== false;
    var includeFcSi = opts.includeFcSi !== false;
    var safeMachine = sanitizeFilename(machineCode);

    var groupOrder = [];
    var groups = {};
    var counters = {};

    function getGroup(kind) {
      if (!groups[kind]) {
        var filePrefix =
          layout === 'glycol' && (kind === 'PV' || kind === 'JW')
            ? 'Glycol-'
            : '';
        groups[kind] = {
          kind: kind,
          machineCode: machineCode,
          fileName: filePrefix + safeMachine + '-' + kind + '.xlsx',
          sheets: [],
        };
        groupOrder.push(kind);
      }
      return groups[kind];
    }

    function addSheet(group, baseName, templateKey, templateSheetName, takeoff, withQr, title) {
      var count = counters[baseName] || 0;
      counters[baseName] = count + 1;
      var sheet = {
        sheetName: baseName + (count > 0 ? '(' + count + ')' : ''),
        templateKey: templateKey,
        templateSheetName: templateSheetName,
        takeoff: takeoff,
        system: detectSystem(takeoff),
        needsQr: Boolean(withQr),
        qrText: withQr
          ? buildQrText({
              machineCode: machineCode,
              takeoff: takeoff,
              fc: fc,
              si: si,
              includeFcSi: includeFcSi,
            })
          : null,
      };
      if (title != null) sheet.title = title;
      group.sheets.push(sheet);
    }

    function isPcw(line) {
      return /PCW/.test(line);
    }
    function isGcw(line) {
      return hasGcwKeyword(line);
    }
    function isJw(line) {
      return line.indexOf('JW') !== -1;
    }

    normalizeLines(opts.pointsText).forEach(function (line) {
      // ---- 置中版：所有系統都用置中版版面（只有 PCW 有 S / R 變異）----
      if (layout === 'center') {
        if (isPcw(line)) {
          var cg = getGroup('PCW');
          if (line.indexOf('PCWS') !== -1) {
            addSheet(cg, 'PCW-S', 'center', 'PCW-S', line, false, 'PCW-S');
          } else if (line.indexOf('PCWR') !== -1) {
            addSheet(cg, 'PCW-R', 'center', 'PCW-R', line, false, 'PCW-R');
          } else {
            addSheet(cg, 'PCW-S', 'center', 'PCW-S', line, false, 'PCW-S');
            addSheet(cg, 'PCW-R', 'center', 'PCW-R', line, false, 'PCW-R');
          }
        } else if (isGcw(line)) {
          addSheet(getGroup('GCW'), 'GCW', 'center', 'PCW-S', line, false, 'GCW');
        } else if (isJw(line)) {
          addSheet(getGroup('JW'), 'JW', 'center', 'PCW-S', line, false, 'JW');
        } else {
          addSheet(getGroup('PV'), 'PV', 'center', 'PCW-S', line, false, 'PV');
        }
        return;
      }

      // ---- Glycol 版：所有系統都用 Glycol 版面；PCW / GCW 有 S / R 變異 ----
      if (layout === 'glycol') {
        if (isPcw(line)) {
          var pg = getGroup('PCW');
          if (line.indexOf('PCWS') !== -1) {
            addSheet(pg, 'PCW-S', 'glycol', 'GCW-S', line, false, 'Glycol-S');
          } else if (line.indexOf('PCWR') !== -1) {
            addSheet(pg, 'PCW-R', 'glycol', 'GCW-R', line, false, 'Glycol-R');
          } else {
            addSheet(pg, 'PCW-S', 'glycol', 'GCW-S', line, false, 'Glycol-S');
            addSheet(pg, 'PCW-R', 'glycol', 'GCW-R', line, false, 'Glycol-R');
          }
        } else if (isGcw(line)) {
          var gg = getGroup('GCW');
          if (/GCWS(?![A-Z])/.test(line)) {
            addSheet(gg, 'GCW-S', 'glycol', 'GCW-S', line, false, 'Glycol-S');
          } else if (/GCWR(?![A-Z])/.test(line)) {
            addSheet(gg, 'GCW-R', 'glycol', 'GCW-R', line, false, 'Glycol-R');
          } else {
            addSheet(gg, 'GCW-S', 'glycol', 'GCW-S', line, false, 'Glycol-S');
            addSheet(gg, 'GCW-R', 'glycol', 'GCW-R', line, false, 'Glycol-R');
          }
        } else if (isJw(line)) {
          addSheet(getGroup('JW'), 'JW', 'glycol', 'GCW-S', line, false, 'Glycol');
        } else {
          addSheet(getGroup('PV'), 'PV', 'glycol', 'GCW-S', line, false, 'Glycol');
        }
        return;
      }

      // ---- 原版 / QR 版 ----
      if (isGcw(line)) {
        var ag = getGroup('GCW');
        addSheet(ag, 'GCW-S', 'glycol', 'GCW-S', line, false);
        addSheet(ag, 'GCW-R', 'glycol', 'GCW-R', line, false);
        return;
      }

      var isA3 = line.indexOf('A3') === 0;
      var useA3Template = layout === 'qr' || isA3;
      var prefix = useA3Template ? '' : 'a1';
      var withQr = needQr && (layout === 'qr' || isA3);

      if (/PCW(?![SR])/.test(line)) {
        var pcwGroup = getGroup('PCW');
        addSheet(
          pcwGroup,
          'PCW-S',
          prefix + 'pcw',
          'PCWS',
          line.replace(/PCW(?![SR])/g, 'PCWS'),
          withQr
        );
        addSheet(
          pcwGroup,
          'PCW-R',
          prefix + 'pcw',
          'PCWR',
          line.replace(/PCW(?![SR])/g, 'PCWR'),
          withQr
        );
      } else if (line.indexOf('PCWS') !== -1) {
        addSheet(getGroup('PCW'), 'PCW-S', prefix + 'pcw', 'PCWS', line, withQr);
      } else if (line.indexOf('PCWR') !== -1) {
        addSheet(getGroup('PCW'), 'PCW-R', prefix + 'pcw', 'PCWR', line, withQr);
      } else if (line.indexOf('JW') !== -1) {
        addSheet(getGroup('JW'), 'JW', prefix + 'jw', 'JW', line, withQr);
      } else {
        addSheet(getGroup('PV'), 'PV', prefix + 'pv', 'PV', line, withQr);
      }
    });

    return groupOrder.map(function (kind) {
      return groups[kind];
    });
  }

  return {
    expandPoints: expandPoints,
    findNonA3: findNonA3,
    findInvalidPoints: findInvalidPoints,
    detectSystem: detectSystem,
    buildQrText: buildQrText,
    sanitizeFilename: sanitizeFilename,
    buildItems: buildItems,
    buildExcelJobs: buildExcelJobs,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
  };
});
