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
    return /(?:^|[^A-Z])(?:PCW|JW|PV)(?![A-Z])/.test(line);
  }

  // 點位前綴不限（A1 / A2 / A3 / R1…都可以），只要格式裡有 PV / PCW / JW 就套用
  function findNonA3(text) {
    return normalizeLines(text).filter(function (line) {
      return !hasSystemKeyword(line);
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

  function buildExcelJobs(options) {
    var opts = options || {};
    var machineCode = opts.machineCode == null ? '' : String(opts.machineCode);
    var fc = opts.fc == null ? '' : String(opts.fc);
    var si = opts.si == null ? '' : String(opts.si);
    var safeMachine = sanitizeFilename(machineCode);

    var groupOrder = [];
    var groups = {};
    var counters = { PV: 0, JW: 0, S: 0, R: 0 };

    function getGroup(kind) {
      if (!groups[kind]) {
        groups[kind] = {
          kind: kind,
          machineCode: machineCode,
          fileName: safeMachine + '-' + kind + '.xlsx',
          sheets: [],
        };
        groupOrder.push(kind);
      }
      return groups[kind];
    }

    function addSheet(group, baseName, templateKey, templateSheetName, takeoff, withQr) {
      var count = counters[baseName] || 0;
      counters[baseName] = count + 1;
      group.sheets.push({
        sheetName: baseName + (count > 0 ? '(' + count + ')' : ''),
        templateKey: templateKey,
        templateSheetName: templateSheetName,
        takeoff: takeoff,
        system: detectSystem(takeoff),
        needsQr: withQr,
        qrText: withQr
          ? buildQrText({ machineCode: machineCode, takeoff: takeoff, fc: fc, si: si })
          : null,
      });
    }

    normalizeLines(opts.pointsText).forEach(function (line) {
      var isA3 = line.indexOf('A3') === 0;
      var prefix = isA3 ? '' : 'a1';

      if (/PCW(?![SR])/.test(line)) {
        var pcwGroup = getGroup('PCW');
        addSheet(
          pcwGroup,
          'S',
          prefix + 'pcw',
          'PCWS',
          line.replace(/PCW(?![SR])/g, 'PCWS'),
          isA3
        );
        addSheet(
          pcwGroup,
          'R',
          prefix + 'pcw',
          'PCWR',
          line.replace(/PCW(?![SR])/g, 'PCWR'),
          isA3
        );
      } else if (line.indexOf('PCWS') !== -1) {
        addSheet(getGroup('PCW'), 'S', prefix + 'pcw', 'PCWS', line, isA3);
      } else if (line.indexOf('PCWR') !== -1) {
        addSheet(getGroup('PCW'), 'R', prefix + 'pcw', 'PCWR', line, isA3);
      } else if (line.indexOf('JW') !== -1) {
        addSheet(getGroup('JW'), 'JW', prefix + 'jw', 'JW', line, isA3);
      } else {
        addSheet(getGroup('PV'), 'PV', prefix + 'pv', 'PV', line, isA3);
      }
    });

    return groupOrder.map(function (kind) {
      return groups[kind];
    });
  }

  return {
    expandPoints: expandPoints,
    findNonA3: findNonA3,
    detectSystem: detectSystem,
    buildQrText: buildQrText,
    sanitizeFilename: sanitizeFilename,
    buildItems: buildItems,
    buildExcelJobs: buildExcelJobs,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
  };
});
