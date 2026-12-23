(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MPQExcel = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var LAYOUTS = {
    pv: {
      qr: true,
      sheets: {
        PV: {
          sheetFile: 'xl/worksheets/sheet1.xml',
          sheetRelsFile: 'xl/worksheets/_rels/sheet1.xml.rels',
          drawingFile: 'xl/drawings/drawing1.xml',
          templateSheetName: 'PV',
        },
      },
    },
    jw: {
      qr: true,
      sheets: {
        JW: {
          sheetFile: 'xl/worksheets/sheet1.xml',
          sheetRelsFile: 'xl/worksheets/_rels/sheet1.xml.rels',
          drawingFile: 'xl/drawings/drawing1.xml',
          templateSheetName: 'PV',
        },
      },
    },
    pcw: {
      qr: true,
      sheets: {
        PCWS: {
          sheetFile: 'xl/worksheets/sheet1.xml',
          sheetRelsFile: 'xl/worksheets/_rels/sheet1.xml.rels',
          drawingFile: 'xl/drawings/drawing1.xml',
          templateSheetName: 'PCWS',
        },
        PCWR: {
          sheetFile: 'xl/worksheets/sheet2.xml',
          sheetRelsFile: 'xl/worksheets/_rels/sheet2.xml.rels',
          drawingFile: 'xl/drawings/drawing2.xml',
          templateSheetName: 'PCWR',
        },
      },
    },
    a1pv: {
      qr: false,
      sheets: {
        PV: {
          sheetFile: 'xl/worksheets/sheet1.xml',
          sheetRelsFile: 'xl/worksheets/_rels/sheet1.xml.rels',
          templateSheetName: 'PV',
        },
      },
    },
    a1jw: {
      qr: false,
      sheets: {
        JW: {
          sheetFile: 'xl/worksheets/sheet1.xml',
          sheetRelsFile: 'xl/worksheets/_rels/sheet1.xml.rels',
          templateSheetName: 'JW',
        },
      },
    },
    a1pcw: {
      qr: false,
      sheets: {
        PCWS: {
          sheetFile: 'xl/worksheets/sheet1.xml',
          sheetRelsFile: 'xl/worksheets/_rels/sheet1.xml.rels',
          templateSheetName: 'PCWS',
        },
        PCWR: {
          sheetFile: 'xl/worksheets/sheet2.xml',
          sheetRelsFile: 'xl/worksheets/_rels/sheet2.xml.rels',
          templateSheetName: 'PCWR',
        },
      },
    },
  };

  var DRAWING_RELS_TYPE =
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
  var RELS_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
  var R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  // QR 圖直接佈滿範本的方框、不保留邊框
  var QR_INSET_EMU = 0;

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
    if (!file) throw new Error('範本缺少檔案：' + path);
    return file.async('string');
  }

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

  function patchFormulaCachedValues(sheetXml, machineCode, takeoff) {
    return sheetXml.replace(/<c\b([^>]*)(?<!\/)>([\s\S]*?)<\/c>/g, function (whole, attrs, body) {
      var formulaMatch = body.match(/<f[^>]*>([\s\S]*?)<\/f>/);
      if (!formulaMatch) return whole;
      var formula = formulaMatch[1].trim();
      var newValue = null;
      if (/\$[BE]\$4$/.test(formula)) newValue = machineCode;
      else if (/\$[BE]\$5$/.test(formula)) newValue = takeoff;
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
    });
  }

  function patchSheetXml(sheetXml, machineCode, takeoff) {
    var xml = replaceCellWithInlineString(sheetXml, 'B4', machineCode);
    xml = replaceCellWithInlineString(xml, 'E4', machineCode);
    xml = replaceCellWithInlineString(xml, 'B5', takeoff);
    xml = replaceCellWithInlineString(xml, 'E5', takeoff);
    return patchFormulaCachedValues(xml, machineCode, takeoff);
  }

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
    var anchors = drawingXml.match(/<xdr:twoCellAnchor\b[^>]*>[\s\S]*?<\/xdr:twoCellAnchor>/g) || [];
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
        var fromXml = adjustAnchorPoint(fromMatch[1], QR_INSET_EMU);
        var toXml = adjustAnchorPoint(toMatch[1], -QR_INSET_EMU);
        var shapeId = 1000 + index;
        var label = 'QR Code ' + (index + 1);
        return (
          '<xdr:twoCellAnchor editAs="oneCell">' +
          '<xdr:from>' + fromXml + '</xdr:from>' +
          '<xdr:to>' + toXml + '</xdr:to>' +
          '<xdr:pic>' +
          '<xdr:nvPicPr>' +
          '<xdr:cNvPr id="' + shapeId + '" name="' + label + '"/>' +
          '<xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr>' +
          '</xdr:nvPicPr>' +
          '<xdr:blipFill>' +
          '<a:blip r:embed="' + relId + '"/>' +
          '<a:stretch><a:fillRect/></a:stretch>' +
          '</xdr:blipFill>' +
          '<xdr:spPr>' +
          '<a:xfrm><a:off x="' + offX + '" y="' + offY + '"/><a:ext cx="' + extCx + '" cy="' + extCy + '"/></a:xfrm>' +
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

  function ensurePngContentType(contentTypesXml) {
    if (/Extension="png"/i.test(contentTypesXml)) return contentTypesXml;
    return contentTypesXml.replace(
      '</Types>',
      '<Default Extension="png" ContentType="image/png"/></Types>'
    );
  }

  function removeCalcChain(contentTypesXml, workbookRelsXml) {
    var ct = contentTypesXml.replace(
      /<Override PartName="\/xl\/calcChain\.xml"[^>]*\/>/g,
      ''
    );
    var rels = workbookRelsXml.replace(
      /<Relationship\b[^>]*Target="calcChain\.xml"[^>]*\/>/g,
      ''
    );
    return { contentTypesXml: ct, workbookRelsXml: rels };
  }

  function removeSheetFromWorkbook(parts, layout, keepName) {
    var sheets = layout.sheets;
    var names = Object.keys(sheets);
    if (names.length < 2) return parts;
    var removedName = names.filter(function (n) {
      return n !== keepName;
    })[0];
    if (!removedName) return parts;
    var removed = sheets[removedName];
    var removedTemplateName = removed.templateSheetName;

    var workbookXml = parts.workbookXml;
    var sheetTagPattern = new RegExp(
      '<sheet\\b[^>]*name="' + removedTemplateName + '"[^>]*\\/>'
    );
    var tagMatch = workbookXml.match(sheetTagPattern);
    var removedRelId = tagMatch ? (tagMatch[0].match(/r:id="([^"]+)"/) || [])[1] : null;
    workbookXml = workbookXml.replace(sheetTagPattern, '');

    var workbookRelsXml = parts.workbookRelsXml;
    if (removedRelId) {
      var relPattern = new RegExp(
        '<Relationship\\b[^>]*Id="' + removedRelId + '"[^>]*\\/>'
      );
      workbookRelsXml = workbookRelsXml.replace(relPattern, '');
    }

    var contentTypesXml = parts.contentTypesXml;
    contentTypesXml = contentTypesXml.replace(
      new RegExp(
        '<Override PartName="/' + removed.sheetFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[^>]*\\/>'
      ),
      ''
    );
    if (removed.drawingFile) {
      contentTypesXml = contentTypesXml.replace(
        new RegExp(
          '<Override PartName="/' + removed.drawingFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[^>]*\\/>'
        ),
        ''
      );
    }

    // definedNames：刪掉指向被移除工作表的項目，並把 localSheetId 重編為 0
    var namesXml = workbookXml;
    var definedPattern = /<definedName\b[^>]*>[^<]*<\/definedName>/g;
    namesXml = namesXml.replace(definedPattern, function (block) {
      var textMatch = block.match(/>([^<]*)<\/definedName>/);
      var content = textMatch ? textMatch[1] : '';
      if (content.indexOf(removedTemplateName + '!') !== -1) return '';
      return block.replace(/localSheetId="\d+"/, 'localSheetId="0"');
    });
    workbookXml = namesXml;

    return {
      workbookXml: workbookXml,
      workbookRelsXml: workbookRelsXml,
      contentTypesXml: contentTypesXml,
      removeFiles: [
        removed.sheetFile,
        removed.sheetRelsFile,
      ].concat(removed.drawingFile ? [removed.drawingFile] : []),
    };
  }

  function renameSheetInWorkbook(parts, oldName, newName) {
    if (oldName === newName) return parts;
    var workbookXml = parts.workbookXml
      .replace(
        new RegExp('<sheet\\b([^>]*)name="' + oldName + '"'),
        '<sheet$1name="' + newName + '"'
      )
      .replace(new RegExp(oldName + '!', 'g'), newName + '!');
    var appXml = parts.appXml;
    if (appXml != null) {
      appXml = appXml
        .replace(
          new RegExp('<vt:lpstr>' + oldName + '</vt:lpstr>', 'g'),
          '<vt:lpstr>' + newName + '</vt:lpstr>'
        )
        .replace(
          new RegExp(oldName + '!Print_Area', 'g'),
          newName + '!Print_Area'
        );
    }
    return {
      workbookXml: workbookXml,
      appXml: appXml,
    };
  }

  function buildWorkbookBytes(opts) {
    opts = opts || {};
    var JSZipImpl = opts.JSZipImpl || (typeof JSZip !== 'undefined' ? JSZip : null);
    if (!JSZipImpl) return Promise.reject(new Error('JSZip 未載入'));
    var templateKey = opts.templateKey;
    var layout = LAYOUTS[templateKey];
    if (!layout) return Promise.reject(new Error('未知的範本：' + templateKey));
    var sheets = opts.sheets || [];
    if (!sheets.length) return Promise.reject(new Error('沒有要產出的工作表'));
    for (var i = 0; i < sheets.length; i++) {
      if (!layout.sheets[sheets[i].sheetName]) {
        return Promise.reject(new Error('範本沒有工作表：' + sheets[i].sheetName));
      }
    }
    if (!opts.templateBytes) return Promise.reject(new Error('缺少範本檔案'));

    return JSZipImpl.loadAsync(opts.templateBytes).then(function (zip) {
      return Promise.all([
        readText(zip, '[Content_Types].xml'),
        readText(zip, 'xl/workbook.xml'),
        readText(zip, 'xl/_rels/workbook.xml.rels'),
        zip.file('docProps/app.xml')
          ? readText(zip, 'docProps/app.xml')
          : Promise.resolve(null),
      ]).then(function (texts) {
        return patchLoadedZip(zip, texts);
      });
    });

    function patchLoadedZip(zip, texts) {
      var contentTypesXml = texts[0];
      var workbookXml = texts[1];
      var workbookRelsXml = texts[2];
      var appXml = texts[3];

      var parts = {
        contentTypesXml: contentTypesXml,
        workbookXml: workbookXml,
        workbookRelsXml: workbookRelsXml,
        appXml: appXml,
      };

      var templateNames = Object.keys(layout.sheets);
      var removeFiles = [];

      if (templateNames.length > sheets.length) {
        var keptName = sheets[0].sheetName;
        var removedResult = removeSheetFromWorkbook(parts, layout, keptName);
        parts.workbookXml = removedResult.workbookXml;
        parts.workbookRelsXml = removedResult.workbookRelsXml;
        parts.contentTypesXml = removedResult.contentTypesXml;
        removeFiles = removeFiles.concat(removedResult.removeFiles || []);
        var noCalcChain = removeCalcChain(parts.contentTypesXml, parts.workbookRelsXml);
        parts.contentTypesXml = noCalcChain.contentTypesXml;
        parts.workbookRelsXml = noCalcChain.workbookRelsXml;
        removeFiles.push('xl/calcChain.xml');
      }

      // 重新命名工作表（依輸入點位／系統命名）
      sheets.forEach(function (sheet) {
        var info = layout.sheets[sheet.sheetName];
        var renamed = renameSheetInWorkbook(parts, info.templateSheetName, sheet.sheetName);
        parts.workbookXml = renamed.workbookXml;
        if (renamed.appXml != null) parts.appXml = renamed.appXml;
      });

      if (layout.qr) {
        parts.contentTypesXml = ensurePngContentType(parts.contentTypesXml);
      }
      parts.workbookXml = parts.workbookXml.replace(
        /<calcPr\b([^>]*)\/>/,
        function (m, attrs) {
          if (/fullCalcOnLoad=/.test(attrs)) return m;
          return '<calcPr' + attrs + ' fullCalcOnLoad="1"/>';
        }
      );

      zip.file('[Content_Types].xml', parts.contentTypesXml);
      zip.file('xl/workbook.xml', parts.workbookXml);
      zip.file('xl/_rels/workbook.xml.rels', parts.workbookRelsXml);
      if (parts.appXml != null) zip.file('docProps/app.xml', parts.appXml);

      removeFiles.forEach(function (filePath) {
        zip.remove(filePath);
      });

      var pending = [];
      sheets.forEach(function (sheet, idx) {
        var info = layout.sheets[sheet.sheetName];
        var machineCode = sheet.machineCode != null ? sheet.machineCode : opts.machineCode || '';
        var takeoff = sheet.takeoff || '';
        var relId = 'rId1';
        var mediaPath = null;

        if (layout.qr) {
          if (!sheet.qrPngBase64) {
            throw new Error('缺少 QR 圖：' + sheet.sheetName);
          }
          var imageIndex = idx + 1;
          mediaPath = 'xl/media/image' + imageIndex + '.png';
          zip.file(mediaPath, sheet.qrPngBase64, { base64: true });
          var drawingRelsPath =
            'xl/drawings/_rels/' + info.drawingFile.split('/').pop() + '.rels';
          var drawingRelsXml =
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
            '<Relationships xmlns="' + RELS_NS + '">' +
            '<Relationship Id="' + relId + '" Type="' + DRAWING_RELS_TYPE + '" Target="../media/image' + imageIndex + '.png"/>' +
            '</Relationships>';
          zip.file(drawingRelsPath, drawingRelsXml);
        }

        var readList = [readText(zip, info.sheetFile)];
        if (layout.qr) readList.push(readText(zip, info.drawingFile));

        pending.push(
          Promise.all(readList).then(function (files) {
            var sheetXml = patchSheetXml(files[0], machineCode, takeoff);
            zip.file(info.sheetFile, sheetXml);
            if (layout.qr) {
              var drawingXml = addQrToDrawing(files[1], relId);
              zip.file(info.drawingFile, drawingXml);
            }
          })
        );
      });

      return Promise.all(pending).then(function () {
        return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
      });
    }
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
    var source = opts.templateBytes
      ? Promise.resolve(opts.templateBytes)
      : loadTemplate(opts.templateKey);
    return source.then(function (bytes) {
      return buildWorkbookBytes({
        JSZipImpl: opts.JSZipImpl,
        templateBytes: bytes,
        templateKey: opts.templateKey,
        sheets: opts.sheets,
      });
    });
  }

  return {
    buildWorkbookBytes: buildWorkbookBytes,
    buildFile: buildFile,
    loadTemplate: loadTemplate,
  };
});
