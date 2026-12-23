const fs = require('fs');
const path = require('path');
const JSZip = require('../vendor/jszip.min.js');
const E = require('../excel-export.js');
const L = require('../logic.js');

const TEMPLATE_DIR = path.join(__dirname, '..', 'templates');
const TINY_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lcaS0wAAAABJRU5ErkJggg==';
const FC = '張先生(888888)';
const SI = '許先生(8888)';

function templateBytes(key) {
  return fs.readFileSync(path.join(TEMPLATE_DIR, key + '.xlsx'));
}

function jobFrom(machineCode, pointsText) {
  return L.buildExcelJobs({ machineCode, pointsText, fc: FC, si: SI });
}

async function buildJob(job) {
  const keys = [];
  job.sheets.forEach((s) => {
    if (!keys.includes(s.templateKey)) keys.push(s.templateKey);
  });
  const templates = {};
  keys.forEach((k) => {
    templates[k] = templateBytes(k);
  });
  return E.buildWorkbookBytes({
    JSZipImpl: JSZip,
    templates,
    sheets: job.sheets.map((s) => {
      const entry = {
        sheetName: s.sheetName,
        templateKey: s.templateKey,
        templateSheetName: s.templateSheetName,
        machineCode: job.machineCode,
        takeoff: s.takeoff,
        needsQr: s.needsQr,
      };
      if (s.title != null) entry.title = s.title;
      if (s.needsQr) entry.qrPngBase64 = TINY_PNG;
      return entry;
    }),
  });
}

async function openZip(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  return {
    zip,
    names: Object.keys(zip.files).filter((n) => !zip.files[n].dir),
    text: (p) => zip.file(p).async('string'),
    has: (p) => Boolean(zip.file(p)),
  };
}

function styleCounts(stylesXml) {
  const fonts = stylesXml.match(/<fonts\b[^>]*count="(\d+)"/);
  const xfs = stylesXml.match(/<cellXfs\b[^>]*count="(\d+)"/);
  return {
    fonts: fonts ? Number(fonts[1]) : 0,
    cellXfs: xfs ? Number(xfs[1]) : 0,
  };
}

function assertStyleRefsValid(sheetXml, stylesXml) {
  const counts = styleCounts(stylesXml);
  expect(counts.cellXfs).toBeGreaterThan(0);
  const bad = [];
  sheetXml.replace(/<c\b[^>]*\bs="(\d+)"/g, (m, n) => {
    if (Number(n) >= counts.cellXfs) bad.push('c:' + n);
    return m;
  });
  sheetXml.replace(/<row\b[^>]*\bs="(\d+)"/g, (m, n) => {
    if (Number(n) >= counts.cellXfs) bad.push('row:' + n);
    return m;
  });
  sheetXml.replace(/<col\b[^>]*\bstyle="(\d+)"/g, (m, n) => {
    if (Number(n) >= counts.cellXfs) bad.push('col:' + n);
    return m;
  });
  expect(bad).toEqual([]);
}

function expectQrSheet(drawing, styleBefore) {
  expect((drawing.match(/<xdr:sp /g) || []).length).toBe(20);
  expect((drawing.match(/<xdr:pic>/g) || []).length).toBe(20);
  expect((drawing.match(/r:embed="rId1"/g) || []).length).toBe(20);
  expect(drawing).not.toContain('w="3175"');
  expect(drawing).toContain('<a:ln><a:noFill/></a:ln>');
  const anchors = drawing.match(
    /<xdr:twoCellAnchor\b[^>]*>[\s\S]*?<\/xdr:twoCellAnchor>/g
  );
  expect(anchors).toHaveLength(40);
  for (let i = 0; i < 20; i++) {
    const boxFrom = anchors[i].match(/<xdr:from>[\s\S]*?<\/xdr:from>/)[0];
    const boxTo = anchors[i].match(/<xdr:to>[\s\S]*?<\/xdr:to>/)[0];
    expect(anchors[i + 20]).toContain(boxFrom);
    expect(anchors[i + 20]).toContain(boxTo);
  }
  if (styleBefore !== undefined) expect(styleBefore).toBe(true);
}

describe('Excel 匯出：同系統一個檔、不同點位不同分頁（A3 含 QR）', () => {
  it('PV×2：一個 PV 檔，分頁 PV、PV(1)，各自填入點位與 QR，樣式重新對應後仍有效', async () => {
    const jobs = jobFrom(
      'AVZHLM0100',
      ['A3-2-PV(S)-L20-f-14-04', 'A3-2-PV(S)-L20-f-14-05'].join('\n')
    );
    expect(jobs).toHaveLength(1);
    const job = jobs[0];
    expect(job.fileName).toBe('AVZHLM0100-PV.xlsx');
    const out = await openZip(await buildJob(job));

    const workbook = await out.text('xl/workbook.xml');
    expect(workbook).toContain('<sheet name="PV" sheetId="1" r:id="rId1"/>');
    expect(workbook).toContain('<sheet name="PV(1)" sheetId="2" r:id="rId2"/>');
    expect(workbook).toContain('&apos;PV&apos;!$A$1:$F$70');
    expect(workbook).toContain('&apos;PV(1)&apos;!$A$1:$F$70');
    expect(workbook).toContain('&apos;PV(1)&apos;!$B$2:$E$21');
    expect(workbook).toContain('fullCalcOnLoad="1"');
    expect(out.has('xl/sharedStrings.xml')).toBe(false);
    expect(out.has('xl/calcChain.xml')).toBe(false);

    const styles = await out.text('xl/styles.xml');
    const counts = styleCounts(styles);
    expect(counts.fonts).toBeGreaterThanOrEqual(16);
    expect(counts.cellXfs).toBeGreaterThanOrEqual(20);

    const sheet1 = await out.text('xl/worksheets/sheet1.xml');
    const sheet2 = await out.text('xl/worksheets/sheet2.xml');
    expect(sheet1).toContain('A3-2-PV(S)-L20-f-14-04');
    expect(sheet1).not.toContain('A3-2-PV(S)-L20-f-14-05');
    expect(sheet2).toContain('A3-2-PV(S)-L20-f-14-05');
    expect(sheet1).toContain(
      '<c r="B4" s="10" t="inlineStr"><is><t xml:space="preserve">AVZHLM0100</t></is></c>'
    );
    expect(sheet1).toContain('<f>$B$4</f><v>AVZHLM0100</v>');
    expect(sheet1).toContain('<f>$E$5</f><v>A3-2-PV(S)-L20-f-14-04</v>');
    expect(sheet2).toContain('<f>$B$5</f><v>A3-2-PV(S)-L20-f-14-05</v>');
    expect(sheet1).not.toContain('t="s"');
    expect(sheet2).not.toContain('t="s"');
    expect(sheet1).not.toContain('(機台碼)');
    expect(sheet1).not.toContain('R1-PCW-L20-n.5-01-06');
    expect(sheet1).toContain('施作廠商:富呈科技');
    expect(sheet1).toContain('ht="40.15"');
    assertStyleRefsValid(sheet1, styles);
    assertStyleRefsValid(sheet2, styles);

    // 兩張分頁各自有一份 drawing 與 QR 圖，且都無邊框、填滿方框
    expect(out.has('xl/media/image1.png')).toBe(true);
    expect(out.has('xl/media/image2.png')).toBe(true);
    expectQrSheet(await out.text('xl/drawings/drawing1.xml'));
    expectQrSheet(await out.text('xl/drawings/drawing2.xml'));
    expect(await out.text('xl/drawings/_rels/drawing1.xml.rels')).toContain(
      'Target="../media/image1.png"'
    );
    expect(await out.text('xl/drawings/_rels/drawing2.xml.rels')).toContain(
      'Target="../media/image2.png"'
    );
    const ct = await out.text('[Content_Types].xml');
    expect(ct).toContain('/xl/drawings/drawing1.xml');
    expect(ct).toContain('/xl/drawings/drawing2.xml');
    expect(ct).toContain('Extension="png"');
    expect(await out.text('xl/worksheets/_rels/sheet1.xml.rels')).toContain(
      '../drawings/drawing1.xml'
    );
    expect(await out.text('xl/worksheets/_rels/sheet2.xml.rels')).toContain(
      '../drawings/drawing2.xml'
    );
  });

  it('PCW×2：一個 PCW 檔，分頁依序 S、R、S(1)、R(1)，各自帶自己的 QR', async () => {
    const [job] = jobFrom(
      'AVZHLM0100',
      ['A3-2-PCW(S)-L55-e-20-08', 'A3-2-PCW(S)-L55-e-20-09'].join('\n')
    );
    expect(job.fileName).toBe('AVZHLM0100-PCW.xlsx');
    const out = await openZip(await buildJob(job));
    const workbook = await out.text('xl/workbook.xml');
    ['PCW-S', 'PCW-R', 'PCW-S(1)', 'PCW-R(1)'].forEach((name, idx) => {
      expect(workbook).toContain(
        '<sheet name="' + name + '" sheetId="' + (idx + 1) + '" r:id="rId' + (idx + 1) + '"/>'
      );
    });
    expect(workbook).toContain('&apos;PCW-S(1)&apos;!$A$1:$F$70');
    expect(workbook).toContain('&apos;PCW-R(1)&apos;!$A$1:$F$70');

    const expected = [
      'A3-2-PCWS(S)-L55-e-20-08',
      'A3-2-PCWR(S)-L55-e-20-08',
      'A3-2-PCWS(S)-L55-e-20-09',
      'A3-2-PCWR(S)-L55-e-20-09',
    ];
    for (let i = 0; i < 4; i++) {
      const sheet = await out.text('xl/worksheets/sheet' + (i + 1) + '.xml');
      expect(sheet).toContain(expected[i]);
      expect(sheet).toContain('AVZHLM0100');
      expected.forEach((other, j) => {
        if (j !== i) expect(sheet).not.toContain(other);
      });
      expect(out.has('xl/media/image' + (i + 1) + '.png')).toBe(true);
      expectQrSheet(await out.text('xl/drawings/drawing' + (i + 1) + '.xml'));
      expect(
        await out.text('xl/drawings/_rels/drawing' + (i + 1) + '.xml.rels')
      ).toContain('Target="../media/image' + (i + 1) + '.png"');
    }
  });

  it('JW：分頁名稱直接用 JW（範本原本叫 PV 也沒差）', async () => {
    const [job] = jobFrom('AVZHLM0100', 'A3-2-JW(S)-L55-e-15-01');
    expect(job.fileName).toBe('AVZHLM0100-JW.xlsx');
    const out = await openZip(await buildJob(job));
    const workbook = await out.text('xl/workbook.xml');
    expect(workbook).toContain('<sheet name="JW" sheetId="1" r:id="rId1"/>');
    expect(workbook).not.toContain('name="PV"');
    expect(workbook).toContain('&apos;JW&apos;!$A$1:$F$70');
    const sheet = await out.text('xl/worksheets/sheet1.xml');
    expect(sheet).toContain('A3-2-JW(S)-L55-e-15-01');
    expect(sheet).toContain('AVZHLM0100');
    expect(sheet).not.toContain('t="s"');
    expectQrSheet(await out.text('xl/drawings/drawing1.xml'));
  });

  it('需要 QR 的範本若沒給 QR 圖會拒絕產生', async () => {
    const [job] = jobFrom('AVZHLM0100', 'A3-2-PV(S)-L20-f-14-04');
    await expect(
      E.buildWorkbookBytes({
        JSZipImpl: JSZip,
        templates: { pv: templateBytes('pv') },
        sheets: [
          {
            sheetName: 'PV',
            templateKey: 'pv',
            templateSheetName: 'PV',
            machineCode: 'AVZHLM0100',
            takeoff: 'A3-2-PV(S)-L20-f-14-04',
            needsQr: true,
          },
        ],
      })
    ).rejects.toThrow('缺少 QR 圖');
  });
});

describe('Excel 匯出：A1 / A2（無 QR）與混合分頁', () => {
  it('A1 PV：用 A1A2 範本，不加入任何圖片或 drawing', async () => {
    const [job] = jobFrom('AVZHLM0100', 'A1-2-PV(S)-L40-h-12-02');
    expect(job.sheets[0].templateKey).toBe('a1pv');
    const out = await openZip(await buildJob(job));
    const sheet = await out.text('xl/worksheets/sheet1.xml');
    expect(sheet).toContain('AVZHLM0100');
    expect(sheet).toContain('A1-2-PV(S)-L40-h-12-02');
    expect(sheet).not.toContain('<f>$B$4</f><v>1</v>');
    expect(sheet).toContain('<f>$B$4</f><v>AVZHLM0100</v>');
    expect(sheet).not.toContain('t="s"');
    expect(out.names.some((n) => n.includes('media'))).toBe(false);
    expect(out.names.some((n) => n.includes('drawings'))).toBe(false);
    expect(await out.text('[Content_Types].xml')).not.toContain('Extension="png"');
    const styles = await out.text('xl/styles.xml');
    assertStyleRefsValid(sheet, styles);
  });

  it('A2 PCW×2：一個檔分頁 S、R、S(1)、R(1)，用 A1A2 範本、無 QR', async () => {
    const [job] = jobFrom(
      'AVZHLM0100',
      ['A2-2-PCW(S)-L55-e-20-08', 'A2-2-PCW(S)-L55-e-20-09'].join('\n')
    );
    const out = await openZip(await buildJob(job));
    const workbook = await out.text('xl/workbook.xml');
    expect(workbook).toContain('<sheet name="PCW-S"');
    expect(workbook).toContain('<sheet name="PCW-R(1)"');
    expect(await out.text('xl/worksheets/sheet1.xml')).toContain(
      'A2-2-PCWS(S)-L55-e-20-08'
    );
    expect(await out.text('xl/worksheets/sheet2.xml')).toContain(
      'A2-2-PCWR(S)-L55-e-20-08'
    );
    expect(await out.text('xl/worksheets/sheet4.xml')).toContain(
      'A2-2-PCWR(S)-L55-e-20-09'
    );
    expect(out.names.some((n) => n.includes('media'))).toBe(false);
    expect(out.names.some((n) => n.includes('drawings'))).toBe(false);
  });

  it('同一個 PV 檔混合 A3 與 A1 分頁：A3 分頁有 QR、A1 分頁沒有，樣式合併仍正確', async () => {
    const [job] = jobFrom(
      'AVZHLM0100',
      ['A3-2-PV(S)-L20-f-14-04', 'A1-2-PV(S)-L40-h-12-02'].join('\n')
    );
    expect(job.sheets.map((s) => s.sheetName)).toEqual(['PV', 'PV(1)']);
    expect(job.sheets.map((s) => s.templateKey)).toEqual(['pv', 'a1pv']);
    const out = await openZip(await buildJob(job));

    expect(out.has('xl/media/image1.png')).toBe(true);
    expect(out.has('xl/media/image2.png')).toBe(false);
    expect(out.has('xl/drawings/drawing1.xml')).toBe(true);
    expect(out.has('xl/drawings/drawing2.xml')).toBe(false);
    expect(await out.text('xl/worksheets/_rels/sheet1.xml.rels')).toContain(
      '../drawings/drawing1.xml'
    );
    expect(await out.text('xl/worksheets/_rels/sheet2.xml.rels')).not.toContain(
      'drawing'
    );
    expectQrSheet(await out.text('xl/drawings/drawing1.xml'));

    const styles = await out.text('xl/styles.xml');
    const sheet1 = await out.text('xl/worksheets/sheet1.xml');
    const sheet2 = await out.text('xl/worksheets/sheet2.xml');
    expect(sheet1).toContain('A3-2-PV(S)-L20-f-14-04');
    expect(sheet2).toContain('A1-2-PV(S)-L40-h-12-02');
    assertStyleRefsValid(sheet1, styles);
    assertStyleRefsValid(sheet2, styles);
    const counts = styleCounts(styles);
    expect(counts.fonts).toBe(16);
    expect(counts.cellXfs).toBe(20);
  });

  it('同一個 PCW 檔混合 A3 與 A2 分頁：A3 的 S/R 有 QR，A2 的 S(1)/R(1) 沒有，字型合併正確', async () => {
    const [job] = jobFrom(
      'AVZHLM0100',
      ['A3-2-PCW(S)-L55-e-20-08', 'A2-2-PCW(S)-L55-e-20-09'].join('\n')
    );
    expect(job.sheets.map((s) => s.sheetName)).toEqual([
      'PCW-S',
      'PCW-R',
      'PCW-S(1)',
      'PCW-R(1)',
    ]);
    const out = await openZip(await buildJob(job));
    expect(out.has('xl/media/image1.png')).toBe(true);
    expect(out.has('xl/media/image2.png')).toBe(true);
    expect(out.has('xl/media/image3.png')).toBe(false);
    expect(out.has('xl/drawings/drawing3.xml')).toBe(false);
    expect(await out.text('xl/worksheets/_rels/sheet3.xml.rels')).not.toContain(
      'drawing'
    );

    const styles = await out.text('xl/styles.xml');
    const counts = styleCounts(styles);
    expect(counts.fonts).toBeGreaterThanOrEqual(17);
    expect(counts.cellXfs).toBeGreaterThanOrEqual(28);
    for (let i = 1; i <= 4; i++) {
      const sheet = await out.text('xl/worksheets/sheet' + i + '.xml');
      expect(sheet).not.toContain('t="s"');
      assertStyleRefsValid(sheet, styles);
    }
    expect(await out.text('xl/worksheets/sheet3.xml')).toContain(
      'A2-2-PCWS(S)-L55-e-20-09'
    );
    expect(await out.text('xl/worksheets/sheet4.xml')).toContain(
      'A2-2-PCWR(S)-L55-e-20-09'
    );
  });
});

describe('Excel 匯出：置中版、Glycol 版、不嵌 QR', () => {
  it('置中版：PCW-S / PCW-R 分頁，機台碼置中在最上、PCW-S/R 固定在中間列、點位置中，無 QR', async () => {
    const centerJobs = L.buildExcelJobs({
      machineCode: 'D14LLJOPMD',
      pointsText: 'P-PCW(W)-L1-G-22',
      layout: 'center',
    });
    const out = await openZip(await buildJob(centerJobs[0]));
    const workbook = await out.text('xl/workbook.xml');
    expect(workbook).toContain('<sheet name="PCW-S"');
    expect(workbook).toContain('<sheet name="PCW-R"');
    expect(workbook).toContain('&apos;PCW-S&apos;!$A$1:$F$70');
    expect(workbook).toContain('&apos;PCW-R&apos;!$A$1:$F$70');

    const styles = await out.text('xl/styles.xml');
    const sheet1 = await out.text('xl/worksheets/sheet1.xml');
    const sheet2 = await out.text('xl/worksheets/sheet2.xml');
    expect(sheet1).toMatch(
      /<c r="B2"[^>]*t="inlineStr"[^>]*><is><t[^>]*>D14LLJOPMD<\/t><\/is><\/c>/
    );
    expect(sheet1).toMatch(
      /<c r="E2"[^>]*t="inlineStr"[^>]*><is><t[^>]*>D14LLJOPMD<\/t><\/is><\/c>/
    );
    expect(sheet1).toContain('>PCW-S<');
    expect(sheet1).not.toContain('>PCWS<');
    expect(sheet1).toContain('P-PCW(W)-L1-G-22');
    expect(sheet1).toContain('<f>$B$2</f><v>D14LLJOPMD</v>');
    expect(sheet1).toContain('<f>$E$2</f><v>D14LLJOPMD</v>');
    expect(sheet1).toContain('<f>$B$5</f><v>P-PCW(W)-L1-G-22</v>');
    expect(sheet2).toContain('>PCW-R<');
    expect(sheet2).toContain('<f>$B$2</f><v>D14LLJOPMD</v>');
    expect(sheet2).not.toContain('>PCW-S<');
    expect(sheet2).toContain('<f>$B$5</f><v>P-PCW(W)-L1-G-22</v>');
    assertStyleRefsValid(sheet1, styles);
    assertStyleRefsValid(sheet2, styles);
    expect(out.names.some((n) => n.includes('media'))).toBe(false);
    expect(out.names.some((n) => n.includes('drawings'))).toBe(false);
    expect(await out.text('[Content_Types].xml')).not.toContain('Extension="png"');
  });

  it('Glycol 版：GCW-S / GCW-R 分頁，Glycol-S/R 標題在最上、機台碼置中第二行、點位不變，無 QR', async () => {
    const glycolJobs = L.buildExcelJobs({
      machineCode: 'AX5613-0833',
      pointsText: 'MTB-GCW-L30-10-1-06',
      layout: 'glycol',
    });
    const out = await openZip(await buildJob(glycolJobs[0]));
    const workbook = await out.text('xl/workbook.xml');
    expect(workbook).toContain('<sheet name="GCW-S"');
    expect(workbook).toContain('<sheet name="GCW-R"');
    expect(workbook).toContain('&apos;GCW-S&apos;!$A$1:$F$70');

    const styles = await out.text('xl/styles.xml');
    const sheet1 = await out.text('xl/worksheets/sheet1.xml');
    const sheet2 = await out.text('xl/worksheets/sheet2.xml');
    expect(sheet1).toContain('Glycol-S');
    expect(sheet1).not.toContain('Glycol-R');
    expect(sheet2).toContain('Glycol-R');
    expect(sheet1).toMatch(
      /<c r="B3"[^>]*t="inlineStr"[^>]*><is><t[^>]*>AX5613-0833<\/t><\/is><\/c>/
    );
    expect(sheet1).toMatch(
      /<c r="E3"[^>]*t="inlineStr"[^>]*><is><t[^>]*>AX5613-0833<\/t><\/is><\/c>/
    );
    expect(sheet1).toContain('MTB-GCW-L30-10-1-06');
    expect(sheet1).toContain('<f>$B$3</f><v>AX5613-0833</v>');
    expect(sheet1).toContain('<f>$E$3</f><v>AX5613-0833</v>');
    expect(sheet1).toContain('<f>$B$5</f><v>MTB-GCW-L30-10-1-06</v>');
    expect(sheet2).toContain('<f>$B$3</f><v>AX5613-0833</v>');
    expect(sheet2).toContain('<f>$B$5</f><v>MTB-GCW-L30-10-1-06</v>');
    expect(sheet1).not.toContain('t="s"');
    assertStyleRefsValid(sheet1, styles);
    assertStyleRefsValid(sheet2, styles);
    expect(out.names.some((n) => n.includes('media'))).toBe(false);
    expect(out.names.some((n) => n.includes('drawings'))).toBe(false);
  });

  it('不嵌 QR：A3 PV 範本保留原空白方框，但不加入 QR 圖', async () => {
    const bytes = await E.buildWorkbookBytes({
      JSZipImpl: JSZip,
      templates: { pv: templateBytes('pv') },
      sheets: [
        {
          sheetName: 'PV',
          templateKey: 'pv',
          templateSheetName: 'PV',
          machineCode: 'AVZHLM0100',
          takeoff: 'A3-2-PV(S)-L20-f-14-04',
          needsQr: false,
        },
      ],
    });
    const out = await openZip(bytes);
    const sheet = await out.text('xl/worksheets/sheet1.xml');
    expect(sheet).toContain('AVZHLM0100');
    expect(sheet).toContain('A3-2-PV(S)-L20-f-14-04');
    expect(out.has('xl/drawings/drawing1.xml')).toBe(true);
    expect(out.has('xl/media/image1.png')).toBe(false);
    expect(out.has('xl/drawings/_rels/drawing1.xml.rels')).toBe(false);
    const drawing = await out.text('xl/drawings/drawing1.xml');
    expect((drawing.match(/<xdr:sp /g) || []).length).toBe(20);
    expect(drawing).not.toContain('<xdr:pic>');
    expect(await out.text('[Content_Types].xml')).toContain(
      '/xl/drawings/drawing1.xml'
    );
    expect(await out.text('[Content_Types].xml')).not.toContain('Extension="png"');
    expect(await out.text('xl/worksheets/_rels/sheet1.xml.rels')).toContain(
      '../drawings/drawing1.xml'
    );
  });
});

describe('Excel 匯出：置中版 / Glycol 版 標題覆寫（PV、JW 單張；PCW 拆 S/R）', () => {
  const points = [
    'A3-1-PV(N)-L40-s-03-04',
    'A3-1-PCW(N)-L40-t-02-06',
    'A3-1-JW(N)-L40-s-03-02',
  ].join('\n');

  it('置中版 PV / JW：中間標題改成 PV / JW（含公式快取值），機台碼在最上、點位不變、無 QR', async () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'AVZHLM0100',
      pointsText: points,
      layout: 'center',
    });
    expect(jobs.map((j) => j.fileName)).toEqual([
      'AVZHLM0100-PV.xlsx',
      'AVZHLM0100-PCW.xlsx',
      'AVZHLM0100-JW.xlsx',
    ]);

    const pvOut = await openZip(await buildJob(jobs[0]));
    const pvSheet = await pvOut.text('xl/worksheets/sheet1.xml');
    const pvWb = await pvOut.text('xl/workbook.xml');
    expect(pvWb).toContain('<sheet name="PV"');
    expect(pvSheet).toMatch(
      /<c r="B2"[^>]*t="inlineStr"[^>]*><is><t[^>]*>AVZHLM0100<\/t><\/is><\/c>/
    );
    expect(pvSheet).toMatch(
      /<c r="B4"[^>]*t="inlineStr"[^>]*><is><t[^>]*>PV<\/t><\/is><\/c>/
    );
    expect(pvSheet).toMatch(
      /<c r="B5"[^>]*t="inlineStr"[^>]*><is><t[^>]*>A3-1-PV\(N\)-L40-s-03-04<\/t><\/is><\/c>/
    );
    expect(pvSheet).toContain('<f>$B$4</f><v>PV</v>');
    expect(pvSheet).toContain('<f>$E$4</f><v>PV</v>');
    expect(pvSheet).toContain('<f>$B$2</f><v>AVZHLM0100</v>');

    const jwOut = await openZip(await buildJob(jobs[2]));
    const jwSheet = await jwOut.text('xl/worksheets/sheet1.xml');
    expect(jwSheet).toMatch(
      /<c r="B4"[^>]*t="inlineStr"[^>]*><is><t[^>]*>JW<\/t><\/is><\/c>/
    );
    expect(jwSheet).toContain('<f>$B$4</f><v>JW</v>');
    expect(jwSheet).toContain('A3-1-JW(N)-L40-s-03-02');
    expect(
      [pvOut, jwOut].every(
        (o) =>
          !o.names.some((n) => n.includes('media') || n.includes('drawings'))
      )
    ).toBe(true);
  });

  it('Glycol 版 PV / JW：最上方改成 Glycol；PCW 分頁標題 Glycol-S / Glycol-R 且點位不變', async () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'AVZHLM0100',
      pointsText: points,
      layout: 'glycol',
    });
    expect(jobs.map((j) => j.fileName)).toEqual([
      'Glycol-AVZHLM0100-PV.xlsx',
      'Glycol-AVZHLM0100-PCW.xlsx',
      'Glycol-AVZHLM0100-JW.xlsx',
    ]);

    const pvOut = await openZip(await buildJob(jobs[0]));
    const pvSheet = await pvOut.text('xl/worksheets/sheet1.xml');
    expect(await pvOut.text('xl/workbook.xml')).toContain('<sheet name="PV"');
    expect(pvSheet).toMatch(
      /<c r="B2"[^>]*t="inlineStr"[^>]*><is><t[^>]*>Glycol<\/t><\/is><\/c>/
    );
    expect(pvSheet).toMatch(
      /<c r="E2"[^>]*t="inlineStr"[^>]*><is><t[^>]*>Glycol<\/t><\/is><\/c>/
    );
    expect(pvSheet).toContain('<f>$B$2</f><v>Glycol</v>');
    expect(pvSheet).toContain('<f>$E$2</f><v>Glycol</v>');
    expect(pvSheet).toContain('AVZHLM0100');
    expect(pvSheet).toContain('A3-1-PV(N)-L40-s-03-04');

    const jwOut = await openZip(await buildJob(jobs[2]));
    const jwSheet = await jwOut.text('xl/worksheets/sheet1.xml');
    expect(jwSheet).toMatch(
      /<c r="B2"[^>]*t="inlineStr"[^>]*><is><t[^>]*>Glycol<\/t><\/is><\/c>/
    );
    expect(jwSheet).toContain('<f>$B$2</f><v>Glycol</v>');
    expect(jwSheet).toContain('A3-1-JW(N)-L40-s-03-02');

    const pcwOut = await openZip(await buildJob(jobs[1]));
    const pcwWb = await pcwOut.text('xl/workbook.xml');
    expect(pcwWb).toContain('<sheet name="PCW-S"');
    expect(pcwWb).toContain('<sheet name="PCW-R"');
    const s1 = await pcwOut.text('xl/worksheets/sheet1.xml');
    const s2 = await pcwOut.text('xl/worksheets/sheet2.xml');
    expect(s1).toMatch(
      /<c r="B2"[^>]*t="inlineStr"[^>]*><is><t[^>]*>Glycol-S<\/t><\/is><\/c>/
    );
    expect(s2).toMatch(
      /<c r="B2"[^>]*t="inlineStr"[^>]*><is><t[^>]*>Glycol-R<\/t><\/is><\/c>/
    );
    expect(s1).toContain('<f>$B$2</f><v>Glycol-S</v>');
    expect(s2).toContain('<f>$B$2</f><v>Glycol-R</v>');
    expect(s1).toContain('A3-1-PCW(N)-L40-t-02-06');
    expect(s1).not.toContain('PCWS');
    expect(s2).not.toContain('PCWR');
    expect(
      [pvOut, jwOut, pcwOut].every(
        (o) =>
          !o.names.some((n) => n.includes('media') || n.includes('drawings'))
      )
    ).toBe(true);
  });
});
