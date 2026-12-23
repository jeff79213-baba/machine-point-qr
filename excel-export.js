(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MPQExcel = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // 每個範本裡有哪些工作表、工作表 XML 的位置
  var TEMPLATE_SHEETS = {
    pv: { PV: 'xl/worksheets/sheet1.xml' },
    jw: { JW: 'xl/worksheets/sheet1.xml' },
    pcw: {
      PCWS: 'xl/worksheets/sheet1.xml',
      PCWR: 'xl/worksheets/sheet2.xml',
    },
    a1pv: { PV: 'xl/worksheets/sheet1.xml' },
    a1jw: { JW: 'xl/worksheets/sheet1.xml' },
    a1pcw: {
      PCWS: 'xl/worksheets/sheet1.xml',
      PCWR: 'xl/worksheets/sheet2.xml',
    },
    center: {
      'PCW-S': 'xl/worksheets/sheet1.xml',
      'PCW-R': 'xl/worksheets/sheet2.xml',
    },
    glycol: {
      'GCW-S': 'xl/worksheets/sheet1.xml',
      'GCW-R': 'xl/worksheets/sheet2.xml',
    },
  };

  // 各範本要填入「機台碼、點位」的位置與公式參照
  var PATCH_SPECS = {
    default: {
      codeCells: ['B4', 'E4'],
      pointCells: ['B5', 'E5'],
      codeRefs: ['$B$4', '$E$4'],
      pointRefs: ['$B$5', '$E$5'],
    },
    center: {
      codeCells: ['B2', 'E2'],
      pointCells: ['B5', 'E5'],
      codeRefs: ['$B$2', '$E$2'],
      pointRefs: ['$B$5', '$E$5'],
      titleCells: ['B4', 'E4'],
      titleRefs: ['$B$4', '$E$4'],
    },
    glycol: {
      codeCells: ['B3', 'E3'],
      pointCells: ['B5', 'E5'],
      codeRefs: ['$B$3', '$E$3'],
      pointRefs: ['$B$5', '$E$5'],
      titleCells: ['B2', 'E2'],
      titleRefs: ['$B$2', '$E$2'],
    },
  };

  var RELS_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
  var OFFICE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  var DRAWING_RELS_TYPE = OFFICE_REL + '/image';
  var R_NS = OFFICE_REL;

  function escapeXml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function readText(zip, path) {
    var file = zip.file(path);
    if (!file) throw new Error('缺少檔案：' + path);
    return file.async('string');
  }

  function resolvePath(baseDir, target) {
    if (target.charAt(0) === '/') return target.slice(1);
    var parts = baseDir.split('/').concat(target.split('/'));
    var out = [];
    parts.forEach(function (part) {
      if (!part || part === '.') return;
      if (part === '..') out.pop();
      else out.push(part);
    });
    return out.join('/');
  }

  function parseRels(xml) {
    var rels = [];
    String(xml || '').replace(/<Relationship\b([^>]*?)\/>/g, function (m, attrs) {
      var id = (attrs.match(/\bId="([^"]+)"/) || [])[1];
      var type = (attrs.match(/\bType="([^"]+)"/) || [])[1];
      var target = (attrs.match(/\bTarget="([^"]+)"/) || [])[1];
      if (id && type && target) rels.push({ id: id, type: type, target: target });
      return m;
    });
    return rels;
  }

  // ---- 共用字串 -> inlineStr（合併不同範本的工作表時不需要共用字串表）----

  function parseSharedStrings(xml) {
    var list = [];
    String(xml || '').replace(/<si\b[^>]*>([\s\S]*?)<\/si>/g, function (m, inner) {
      list.push(inner);
      return m;
    });
    return list;
  }

  function convertSharedStringsToInline(sheetXml, sst) {
    return sheetXml.replace(
      /<c\b([^>]*?)(?<!\/)>([\s\S]*?)<\/c>/g,
      function (whole, attrs, body) {
        if (!/\bt="s"/.test(attrs)) return whole;
        var m = body.match(/<v>\s*(\d+)\s*<\/v>/);
        if (!m) return whole;
        var inner = sst[Number(m[1])];
        if (inner == null) return whole;
        var newAttrs = attrs.replace(/\s+t="s"/, ' t="inlineStr"');
        return '<c' + newAttrs + '><is>' + inner + '</is></c>';
      }
    );
  }

  // ---- 樣式合併（各範本的 fonts / cellXfs 取聯集並重新對應索引）----

  function extractSection(xml, tag) {
    var re = new RegExp('<' + tag + '\\b([^>]*?)(?:/>|>([\\s\\S]*?)</' + tag + '>)');
    var m = xml.match(re);
    if (!m) return null;
    return { attrs: m[1] || '', inner: m[2] == null ? '' : m[2], full: m[0] };
  }

  function extractItems(inner, itemTag) {
    if (!inner) return [];
    var re = new RegExp(
      '<' + itemTag + '\\b[^>]*?(?:/>|>[\\s\\S]*?</' + itemTag + '>)',
      'g'
    );
    return inner.match(re) || [];
  }

  function parseStyles(xml) {
    var fontsSec = extractSection(xml, 'fonts');
    var xfsSec = extractSection(xml, 'cellXfs');
    return {
      fonts: fontsSec ? extractItems(fontsSec.inner, 'font') : [],
      cellXfs: xfsSec ? extractItems(xfsSec.inner, 'xf') : [],
    };
  }

  function buildMergedStyles(stylesByKey) {
    var keys = Object.keys(stylesByKey);
    var baseXml = stylesByKey[keys[0]].xml;
    var fontUnion = [];
    var xfUnion = [];
    var xfMaps = {};

    keys.forEach(function (key) {
      var parsed = parseStyles(stylesByKey[key].xml);
      var fontMap = parsed.fonts.map(function (font) {
        var idx = fontUnion.indexOf(font);
        if (idx === -1) {
          fontUnion.push(font);
          idx = fontUnion.length - 1;
        }
        return idx;
      });
      var xfMap = parsed.cellXfs.map(function (xf) {
        var mapped = xf.replace(/fontId="(\d+)"/, function (m, n) {
          var mappedFont = fontMap[Number(n)];
          return 'fontId="' + (mappedFont == null ? Number(n) : mappedFont) + '"';
        });
        var idx = xfUnion.indexOf(mapped);
        if (idx === -1) {
          xfUnion.push(mapped);
          idx = xfUnion.length - 1;
        }
        return idx;
      });
      xfMaps[key] = xfMap;
    });

    var stylesXml = baseXml.replace(
      /<fonts\b([^>]*?)(?:\/>|>[\s\S]*?<\/fonts>)/,
      function (m, attrs) {
        return (
          '<fonts' +
          attrs.replace(/count="\d+"/, 'count="' + fontUnion.length + '"') +
          '>' +
          fontUnion.join('') +
          '</fonts>'
        );
      }
    );
    stylesXml = stylesXml.replace(
      /<cellXfs\b([^>]*?)(?:\/>|>[\s\S]*?<\/cellXfs>)/,
      function (m, attrs) {
        return (
          '<cellXfs' +
          attrs.replace(/count="\d+"/, 'count="' + xfUnion.length + '"') +
          '>' +
          xfUnion.join('') +
          '</cellXfs>'
        );
      }
    );

    return { stylesXml: stylesXml, xfMaps: xfMaps };
  }

  function remapStyleAttr(attrs, attrName, xfMap) {
    var re = new RegExp('(\\b' + attrName + '=")(\\d+)(")');
    return attrs.replace(re, function (m, p1, n, p3) {
      var mapped = xfMap[Number(n)];
      return p1 + (mapped == null ? n : mapped) + p3;
    });
  }

  function remapStylesInSheet(sheetXml, xfMap) {
    var xml = sheetXml.replace(/<c\b([^>]*)>/g, function (m, attrs) {
      return '<c' + remapStyleAttr(attrs, 's', xfMap) + '>';
    });
    xml = xml.replace(/<row\b([^>]*)>/g, function (m, attrs) {
      return '<row' + remapStyleAttr(attrs, 's', xfMap) + '>';
    });
    xml = xml.replace(/<col\b([^>]*)\/>/g, function (m, attrs) {
      return '<col' + remapStyleAttr(attrs, 'style', xfMap) + '/>';
    });
    return xml;
  }

  // ---- 填入機台碼、點位，並更新公式快取值 ----

  function replaceCellWithInlineString(sheetXml, coord, text) {
    var pattern = new RegExp('<c r="' + coord + '"[^>]*?(?:/>|>[\\s\\S]*?</c>)');
    var match = sheetXml.match(pattern);
    if (!match) return sheetXml;
    var styleMatch = match[0].match(/\bs="(\d+)"/);
    var styleAttr = styleMatch ? ' s="' + styleMatch[1] + '"' : '';
    var replacement =
      '<c r="' +
      coord +
      '"' +
      styleAttr +
      ' t="inlineStr"><is><t xml:space="preserve">' +
      escapeXml(text) +
      '</t></is></c>';
    return sheetXml.replace(pattern, function () {
      return replacement;
    });
  }

  function patchFormulaCachedValues(sheetXml, machineCode, takeoff, title, spec) {
    return sheetXml.replace(
      /<c\b([^>]*)(?<!\/)>([\s\S]*?)<\/c>/g,
      function (whole, attrs, body) {
        var formulaMatch = body.match(/<f[^>]*>([\s\S]*?)<\/f>/);
        if (!formulaMatch) return whole;
        var formula = formulaMatch[1].trim().replace(/^=/, '');
        var newValue = null;
        if (spec.codeRefs.indexOf(formula) !== -1) newValue = machineCode;
        else if (spec.pointRefs.indexOf(formula) !== -1) newValue = takeoff;
        else if (
          spec.titleRefs &&
          spec.titleRefs.indexOf(formula) !== -1 &&
          title != null
        )
          newValue = title;
        if (newValue == null) return whole;
        var cleanAttrs = attrs.replace(/\s+t="[^"]*"/g, '');
        return (
          '<c' +
          cleanAttrs +
          ' t="str"><f>' +
          formulaMatch[1] +
          '</f><v>' +
          escapeXml(newValue) +
          '</v></c>'
        );
      }
    );
  }

  function patchSheetContent(sheetXml, machineCode, takeoff, spec, title) {
    var patch = spec || PATCH_SPECS.default;
    var xml = sheetXml;
    patch.codeCells.forEach(function (coord) {
      xml = replaceCellWithInlineString(xml, coord, machineCode);
    });
    patch.pointCells.forEach(function (coord) {
      xml = replaceCellWithInlineString(xml, coord, takeoff);
    });
    if (patch.titleCells && title != null) {
      patch.titleCells.forEach(function (coord) {
        xml = replaceCellWithInlineString(xml, coord, title);
      });
    }
    return patchFormulaCachedValues(xml, machineCode, takeoff, title, patch);
  }

  // ---- 把 QR 圖嵌進每個標籤右上角的方框（無邊框、直接填滿）----

  function adjustAnchorPoint(pointXml, delta) {
    return pointXml
      .replace(/(<xdr:colOff>)(\d+)(<\/xdr:colOff>)/, function (m, p1, num, p3) {
        return p1 + Math.max(0, Number(num) + delta) + p3;
      })
      .replace(/(<xdr:rowOff>)(\d+)(<\/xdr:rowOff>)/, function (m, p1, num, p3) {
        return p1 + Math.max(0, Number(num) + delta) + p3;
      });
  }

  function buildPicAnchors(drawingXml, relId) {
    var anchors =
      drawingXml.match(/<xdr:twoCellAnchor\b[^>]*>[\s\S]*?<\/xdr:twoCellAnchor>/g) || [];
    var pics = anchors
      .map(function (anchor, index) {
        var fromMatch = anchor.match(/<xdr:from>([\s\S]*?)<\/xdr:from>/);
        var toMatch = anchor.match(/<xdr:to>([\s\S]*?)<\/xdr:to>/);
        if (!fromMatch || !toMatch) return '';
        var offMatch = anchor.match(/<a:off x="(\d+)" y="(\d+)"\/>/);
        var extMatch = anchor.match(/<a:ext cx="(\d+)" cy="(\d+)"\/>/);
        var offX = offMatch ? offMatch[1] : '0';
        var offY = offMatch ? offMatch[2] : '0';
        var extCx = extMatch ? extMatch[1] : '0';
        var extCy = extMatch ? extMatch[2] : '0';
        var shapeId = 1000 + index;
        return (
          '<xdr:twoCellAnchor editAs="oneCell">' +
          '<xdr:from>' +
          fromMatch[1] +
          '</xdr:from>' +
          '<xdr:to>' +
          toMatch[1] +
          '</xdr:to>' +
          '<xdr:pic>' +
          '<xdr:nvPicPr>' +
          '<xdr:cNvPr id="' +
          shapeId +
          '" name="QR Code ' +
          (index + 1) +
          '"/>' +
          '<xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr>' +
          '</xdr:nvPicPr>' +
          '<xdr:blipFill>' +
          '<a:blip r:embed="' +
          relId +
          '"/>' +
          '<a:stretch><a:fillRect/></a:stretch>' +
          '</xdr:blipFill>' +
          '<xdr:spPr>' +
          '<a:xfrm><a:off x="' +
          offX +
          '" y="' +
          offY +
          '"/><a:ext cx="' +
          extCx +
          '" cy="' +
          extCy +
          '"/></a:xfrm>' +
          '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>' +
          '</xdr:spPr>' +
          '</xdr:pic>' +
          '<xdr:clientData/>' +
          '</xdr:twoCellAnchor>'
        );
      })
      .filter(Boolean);
    return pics.join('');
  }

  function addQrToDrawing(drawingXml, relId) {
    var xml = drawingXml;
    // 範本方框不畫邊線，QR 圖直接佈滿整個方框
    xml = xml.replace(/<a:ln w="3175"\/>/g, '<a:ln><a:noFill/></a:ln>');
    if (!/xmlns:r=/.test(xml)) {
      xml = xml.replace('<xdr:wsDr ', '<xdr:wsDr xmlns:r="' + R_NS + '" ');
    }
    var pics = buildPicAnchors(xml, relId);
    return xml.replace('</xdr:wsDr>', pics + '</xdr:wsDr>');
  }

  // ---- 合併成單一活頁簿 ----

  async function buildWorkbookBytes(opts) {
    opts = opts || {};
    var JSZipImpl = opts.JSZipImpl || (typeof JSZip !== 'undefined' ? JSZip : null);
    if (!JSZipImpl) throw new Error('JSZip 未載入');
    var templates = opts.templates || {};
    var sheets = opts.sheets || [];
    if (!sheets.length) throw new Error('沒有要產出的工作表');

    var templateKeys = [];
    sheets.forEach(function (sheet) {
      if (!templates[sheet.templateKey]) {
        throw new Error('缺少範本：' + sheet.templateKey);
      }
      if (templateKeys.indexOf(sheet.templateKey) === -1) {
        templateKeys.push(sheet.templateKey);
      }
    });

    var loaded = {};
    for (var t = 0; t < templateKeys.length; t++) {
      var key = templateKeys[t];
      var zip = await JSZipImpl.loadAsync(templates[key]);
      var stylesXml = await readText(zip, 'xl/styles.xml');
      var sstXml = zip.file('xl/sharedStrings.xml')
        ? await readText(zip, 'xl/sharedStrings.xml')
        : '';
      loaded[key] = { zip: zip, stylesXml: stylesXml, sst: parseSharedStrings(sstXml) };
    }

    var stylesByKey = {};
    templateKeys.forEach(function (k) {
      stylesByKey[k] = { xml: loaded[k].stylesXml };
    });
    var merged = buildMergedStyles(stylesByKey);

    var out = new JSZipImpl();
    var baseZip = loaded[templateKeys[0]].zip;
    var staticPaths = ['_rels/.rels', 'docProps/core.xml', 'xl/theme/theme1.xml'];
    for (var p = 0; p < staticPaths.length; p++) {
      if (baseZip.file(staticPaths[p])) {
        out.file(staticPaths[p], await baseZip.file(staticPaths[p]).async('uint8array'));
      }
    }
    out.file('xl/styles.xml', merged.stylesXml);

    var contentOverrides = [
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
      '<Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>',
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
    ];
    var workbookSheets = [];
    var definedNames = [];
    var workbookRels = [];
    var hasPng = false;
    var printerCounter = 0;
    var drawingCounter = 0;
    var imageCounter = 0;

    for (var i = 0; i < sheets.length; i++) {
      var sheet = sheets[i];
      var tpl = loaded[sheet.templateKey];
      var templateMap = TEMPLATE_SHEETS[sheet.templateKey] || {};
      var srcSheetPath = templateMap[sheet.templateSheetName];
      if (!srcSheetPath) {
        throw new Error(
          '範本沒有工作表：' + sheet.templateKey + '/' + sheet.templateSheetName
        );
      }
      var sheetNumber = i + 1;
      var outSheetPath = 'xl/worksheets/sheet' + sheetNumber + '.xml';
      var sheetXml = await readText(tpl.zip, srcSheetPath);
      sheetXml = convertSharedStringsToInline(sheetXml, tpl.sst);

      var machineCode =
        sheet.machineCode != null ? sheet.machineCode : opts.machineCode || '';
      var takeoff = sheet.takeoff || '';
      var patchSpec = PATCH_SPECS[sheet.templateKey] || PATCH_SPECS.default;
      sheetXml = patchSheetContent(
        sheetXml,
        machineCode,
        takeoff,
        patchSpec,
        sheet.title
      );
      sheetXml = remapStylesInSheet(sheetXml, merged.xfMaps[sheet.templateKey]);

      var srcRelsPath =
        'xl/worksheets/_rels/' + srcSheetPath.split('/').pop() + '.rels';
      var srcRels = tpl.zip.file(srcRelsPath)
        ? parseRels(await readText(tpl.zip, srcRelsPath))
        : [];
      var newRels = [];
      var hasSrcDrawing = false;

      for (var r = 0; r < srcRels.length; r++) {
        var rel = srcRels[r];
        if (/\/printerSettings$/.test(rel.type)) {
          printerCounter++;
          var binPath = resolvePath('xl/worksheets', rel.target);
          var bin = await tpl.zip.file(binPath).async('uint8array');
          var outBin = 'xl/printerSettings/printerSettings' + printerCounter + '.bin';
          out.file(outBin, bin);
          newRels.push({
            id: rel.id,
            type: rel.type,
            target: '../printerSettings/printerSettings' + printerCounter + '.bin',
          });
        } else if (/\/drawing$/.test(rel.type)) {
          hasSrcDrawing = true;
          if (sheet.needsQr && !sheet.qrPngBase64) {
            throw new Error('缺少 QR 圖：' + (sheet.sheetName || ''));
          }
          drawingCounter++;
          var drawingPath = 'xl/drawings/drawing' + drawingCounter + '.xml';
          var srcDrawingPath = resolvePath('xl/worksheets', rel.target);
          var drawingXml = await readText(tpl.zip, srcDrawingPath);
          if (sheet.needsQr) {
            imageCounter++;
            out.file(drawingPath, addQrToDrawing(drawingXml, 'rId1'));
            var mediaPath = 'xl/media/image' + imageCounter + '.png';
            out.file(mediaPath, sheet.qrPngBase64, { base64: true });
            out.file(
              'xl/drawings/_rels/drawing' + drawingCounter + '.xml.rels',
              '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
                '<Relationships xmlns="' +
                RELS_NS +
                '"><Relationship Id="rId1" Type="' +
                DRAWING_RELS_TYPE +
                '" Target="../media/image' +
                imageCounter +
                '.png"/></Relationships>'
            );
            hasPng = true;
          } else {
            // 不需要 QR：保留原空白方框
            out.file(drawingPath, drawingXml);
          }
          contentOverrides.push(
            '<Override PartName="/' +
              drawingPath +
              '" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>'
          );
          newRels.push({
            id: rel.id,
            type: rel.type,
            target: '../drawings/drawing' + drawingCounter + '.xml',
          });
        }
      }

      if (sheet.needsQr && !hasSrcDrawing) {
        throw new Error('範本缺少繪圖物件，無法嵌入 QR：' + sheet.templateKey);
      }

      out.file(outSheetPath, sheetXml);
      if (newRels.length) {
        out.file(
          'xl/worksheets/_rels/sheet' + sheetNumber + '.xml.rels',
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
            '<Relationships xmlns="' +
            RELS_NS +
            '">' +
            newRels
              .map(function (nrel) {
                return (
                  '<Relationship Id="' +
                  nrel.id +
                  '" Type="' +
                  nrel.type +
                  '" Target="' +
                  nrel.target +
                  '"/>'
                );
              })
              .join('') +
            '</Relationships>'
        );
      }

      contentOverrides.push(
        '<Override PartName="/' +
          outSheetPath +
          '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      );
      workbookRels.push({
        id: 'rId' + sheetNumber,
        type: OFFICE_REL + '/worksheet',
        target: 'worksheets/sheet' + sheetNumber + '.xml',
      });
      workbookSheets.push(
        '<sheet name="' +
          escapeXml(sheet.sheetName) +
          '" sheetId="' +
          sheetNumber +
          '" r:id="rId' +
          sheetNumber +
          '"/>'
      );
      var quotedSheet = "'" + String(sheet.sheetName).replace(/'/g, "''") + "'";
      definedNames.push(
        '<definedName name="_xlnm.Print_Area" localSheetId="' +
          i +
          '">' +
          escapeXml(quotedSheet) +
          '!$A$1:$F$70</definedName>'
      );
      definedNames.push(
        '<definedName name="_xlnm._FilterDatabase" localSheetId="' +
          i +
          '" hidden="1">' +
          escapeXml(quotedSheet) +
          '!$B$2:$E$21</definedName>'
      );
    }

    workbookRels.push({
      id: 'rId' + (sheets.length + 1),
      type: OFFICE_REL + '/styles',
      target: 'styles.xml',
    });
    workbookRels.push({
      id: 'rId' + (sheets.length + 2),
      type: OFFICE_REL + '/theme',
      target: 'theme/theme1.xml',
    });

    out.file(
      'xl/workbook.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' +
        R_NS +
        '"><workbookPr defaultThemeVersion="124226"/><bookViews><workbookView xWindow="240" yWindow="270" windowWidth="21645" windowHeight="14565"/></bookViews><sheets>' +
        workbookSheets.join('') +
        '</sheets><definedNames>' +
        definedNames.join('') +
        '</definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>'
    );

    out.file(
      'xl/_rels/workbook.xml.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Relationships xmlns="' +
        RELS_NS +
        '">' +
        workbookRels
          .map(function (wrel) {
            return (
              '<Relationship Id="' +
              wrel.id +
              '" Type="' +
              wrel.type +
              '" Target="' +
              wrel.target +
              '"/>'
            );
          })
          .join('') +
        '</Relationships>'
    );

    out.file(
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="bin" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.printerSettings"/>' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        (hasPng
          ? '<Default Extension="png" ContentType="image/png"/>'
          : '') +
        contentOverrides.join('') +
        '</Types>'
    );

    out.file(
      'docProps/app.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>Microsoft Excel</Application><DocSecurity>0</DocSecurity><ScaleCrop>false</ScaleCrop><HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>Worksheets</vt:lpstr></vt:variant><vt:variant><vt:i4>' +
        sheets.length +
        '</vt:i4></vt:variant></vt:vector></HeadingPairs><TitlesOfParts><vt:vector size="' +
        sheets.length +
        '" baseType="lpstr">' +
        sheets
          .map(function (sheet) {
            return '<vt:lpstr>' + escapeXml(sheet.sheetName) + '</vt:lpstr>';
          })
          .join('') +
        '</vt:vector></TitlesOfParts><LinksUpToDate>false</LinksUpToDate><SharedDoc>false</SharedDoc><HyperlinksChanged>false</HyperlinksChanged><AppVersion>16.0300</AppVersion></Properties>'
    );

    return out.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }

  var templateCache = {};

  function loadTemplate(templateKey) {
    if (typeof fetch !== 'function') {
      return Promise.reject(new Error('此環境不支援讀取範本'));
    }
    if (!templateCache[templateKey]) {
      templateCache[templateKey] = fetch('templates/' + templateKey + '.xlsx')
        .then(function (res) {
          if (!res.ok) throw new Error('範本載入失敗：' + templateKey);
          return res.arrayBuffer();
        })
        .catch(function (err) {
          delete templateCache[templateKey];
          throw err;
        });
    }
    return templateCache[templateKey];
  }

  function buildFile(opts) {
    opts = opts || {};
    var sheets = opts.sheets || [];
    var keys = [];
    sheets.forEach(function (sheet) {
      if (keys.indexOf(sheet.templateKey) === -1) keys.push(sheet.templateKey);
    });
    return Promise.all(
      keys.map(function (key) {
        if (opts.templates && opts.templates[key]) {
          return Promise.resolve(opts.templates[key]);
        }
        return loadTemplate(key);
      })
    ).then(function (list) {
      var templates = {};
      keys.forEach(function (key, index) {
        templates[key] = list[index];
      });
      return buildWorkbookBytes({
        JSZipImpl: opts.JSZipImpl,
        templates: templates,
        sheets: sheets,
      });
    });
  }

  return {
    buildWorkbookBytes: buildWorkbookBytes,
    buildFile: buildFile,
    loadTemplate: loadTemplate,
  };
});
