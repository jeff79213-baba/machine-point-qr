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

async function buildJob(job) {
  return E.buildWorkbookBytes({
    JSZipImpl: JSZip,
    templateBytes: templateBytes(job.templateKey),
    templateKey: job.templateKey,
    machineCode: job.machineCode,
    sheets: job.sheets.map((s) => {
      const sheet = {
        sheetName: s.sheetName,
        machineCode: job.machineCode,
        takeoff: s.takeoff,
      };
      if (job.needsQr) sheet.qrPngBase64 = TINY_PNG;
      return sheet;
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

async function templateFileNames(key) {
  const zip = await JSZip.loadAsync(templateBytes(key));
  return Object.keys(zip.files).filter((n) => !zip.files[n].dir);
}

function jobFrom(machineCode, pointsText) {
  return L.buildExcelJobs({ machineCode, pointsText, fc: FC, si: SI });
}

describe('Excel 匯出：A3（含 QR）', () => {
  it('PV：填入機台碼與點位、公式快取值更新、原設定保留、20 格都嵌入 QR', async () => {
    const [job] = jobFrom('AVZHLM0100', 'A3-2-PV(S)-L20-f-14-04');
    const bytes = await buildJob(job);
    const out = await openZip(bytes);
    const sheet = await out.text('xl/worksheets/sheet1.xml');

    expect(sheet).toContain(
      '<c r="B4" s="10" t="inlineStr"><is><t xml:space="preserve">AVZHLM0100</t></is></c>'
    );
    expect(sheet).toContain(
      '<c r="E4" s="10" t="inlineStr"><is><t xml:space="preserve">AVZHLM0100</t></is></c>'
    );
    expect(sheet).toContain(
      '<c r="B5" s="11" t="inlineStr"><is><t xml:space="preserve">A3-2-PV(S)-L20-f-14-04</t></is></c>'
    );
    expect(sheet).toContain(
      '<c r="E5" s="11" t="inlineStr"><is><t xml:space="preserve">A3-2-PV(S)-L20-f-14-04</t></is></c>'
    );
    expect(sheet).not.toContain('(機台碼)');
    expect(sheet).not.toContain('R1-PCW-L20-n.5-01-06');
    expect(sheet).toContain('<f>$B$4</f><v>AVZHLM0100</v>');
    expect(sheet).toContain('<f>$E$4</f><v>AVZHLM0100</v>');
    expect(sheet).toContain('<f>$B$5</f><v>A3-2-PV(S)-L20-f-14-04</v>');
    expect(sheet).toContain('<f>$E$5</f><v>A3-2-PV(S)-L20-f-14-04</v>');
    // 原範本列高與樣式設定不動
    expect(sheet).toContain('ht="40.15"');
    expect(await out.text('xl/sharedStrings.xml')).toContain('施作廠商:富呈科技');

    // 公式數量與範本相同（沒有改壞公式）
    const tplZip = await JSZip.loadAsync(templateBytes('pv'));
    const tplSheet = await tplZip.file('xl/worksheets/sheet1.xml').async('string');
    expect((sheet.match(/<f>/g) || []).length).toBe(
      (tplSheet.match(/<f>/g) || []).length
    );

    // 20 個原方框 + 20 張 QR 圖，框仍在、圖嵌在框內
    const drawing = await out.text('xl/drawings/drawing1.xml');
    expect((drawing.match(/<xdr:sp /g) || []).length).toBe(20);
    expect((drawing.match(/<xdr:pic>/g) || []).length).toBe(20);
    expect((drawing.match(/<xdr:twoCellAnchor/g) || []).length).toBe(40);
    expect((drawing.match(/r:embed="rId1"/g) || []).length).toBe(20);
    expect(drawing).toContain('xmlns:r=');
    // 不畫方框邊線、QR 圖錨點與原方框完全相同（不留邊、直接佈滿）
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
    expect(out.has('xl/media/image1.png')).toBe(true);
    const rels = await out.text('xl/drawings/_rels/drawing1.xml.rels');
    expect(rels).toContain('Target="../media/image1.png"');
    const contentTypes = await out.text('[Content_Types].xml');
    expect(contentTypes).toContain('Extension="png"');
  });

  it('JW：工作表名稱依點位改為 JW，定義名稱與文件名稱同步更新', async () => {
    const [job] = jobFrom('AVZHLM0100', 'A3-2-JW(S)-L55-e-15-01');
    const bytes = await buildJob(job);
    const out = await openZip(bytes);
    const workbook = await out.text('xl/workbook.xml');
    expect(workbook).toContain('<sheet name="JW"');
    expect(workbook).not.toContain('<sheet name="PV"');
    expect(workbook).toContain('>JW!$B$2:$E$21</definedName>');
    expect(workbook).toContain('>JW!$A$1:$F$70</definedName>');
    const app = await out.text('docProps/app.xml');
    expect(app).toContain('<vt:lpstr>JW</vt:lpstr>');
    expect(app).toContain('<vt:lpstr>JW!Print_Area</vt:lpstr>');
    const sheet = await out.text('xl/worksheets/sheet1.xml');
    expect(sheet).toContain('A3-2-JW(S)-L55-e-15-01');
    expect(sheet).toContain('AVZHLM0100');
  });

  it('裸 PCW：一個檔含 PCWS、PCWR 兩張工作表，各自填入 S / R 點位與自己的 QR', async () => {
    const [job] = jobFrom('AVZHLM0100', 'A3-2-PCW(S)-L55-e-20-08');
    const bytes = await buildJob(job);
    const out = await openZip(bytes);
    const workbook = await out.text('xl/workbook.xml');
    expect(workbook).toContain('<sheet name="PCWS"');
    expect(workbook).toContain('<sheet name="PCWR"');

    const sheet1 = await out.text('xl/worksheets/sheet1.xml');
    const sheet2 = await out.text('xl/worksheets/sheet2.xml');
    expect(sheet1).toContain('A3-2-PCWS(S)-L55-e-20-08');
    expect(sheet2).toContain('A3-2-PCWR(S)-L55-e-20-08');
    expect(sheet1).not.toContain('A3-2-PCWR');
    expect(sheet2).not.toContain('A3-2-PCWS');

    expect(out.has('xl/media/image1.png')).toBe(true);
    expect(out.has('xl/media/image2.png')).toBe(true);
    const drawing1 = await out.text('xl/drawings/drawing1.xml');
    const drawing2 = await out.text('xl/drawings/drawing2.xml');
    expect((drawing1.match(/<xdr:pic>/g) || []).length).toBe(20);
    expect((drawing2.match(/<xdr:pic>/g) || []).length).toBe(20);
    expect((await out.text('xl/drawings/_rels/drawing2.xml.rels')).length).toBeGreaterThan(0);
  });

  it('PCWS 單獨一行：只留 PCWS 工作表的單一檔案（PCW-S）', async () => {
    const [job] = jobFrom('AVZHLM0100', 'A3-2-PCWS(S)-L55-e-21-01');
    expect(job.fileName).toBe('AVZHLM0100-PCW-S.xlsx');
    const bytes = await buildJob(job);
    const out = await openZip(bytes);
    const workbook = await out.text('xl/workbook.xml');
    expect(workbook).toContain('<sheet name="PCWS"');
    expect(workbook).not.toContain('PCWR');
    expect(out.has('xl/worksheets/sheet1.xml')).toBe(true);
    expect(out.has('xl/worksheets/sheet2.xml')).toBe(false);
    expect(out.has('xl/drawings/drawing1.xml')).toBe(true);
    expect(out.has('xl/drawings/drawing2.xml')).toBe(false);
    expect(out.has('xl/calcChain.xml')).toBe(false);
    expect(await out.text('xl/_rels/workbook.xml.rels')).not.toContain('sheet2.xml');
    expect(await out.text('[Content_Types].xml')).not.toContain('/xl/worksheets/sheet2.xml');
    expect(out.has('xl/media/image1.png')).toBe(true);
    expect(out.has('xl/media/image2.png')).toBe(false);
    const sheet1 = await out.text('xl/worksheets/sheet1.xml');
    expect(sheet1).toContain('A3-2-PCWS(S)-L55-e-21-01');
  });

  it('PCWR 單獨一行：只留 PCWR 工作表的單一檔案（PCW-R），定義名稱重新編號', async () => {
    const [job] = jobFrom('AVZHLM0100', 'A3-2-PCWR(S)-L55-e-21-02');
    expect(job.fileName).toBe('AVZHLM0100-PCW-R.xlsx');
    const bytes = await buildJob(job);
    const out = await openZip(bytes);
    const workbook = await out.text('xl/workbook.xml');
    expect(workbook).toContain('<sheet name="PCWR"');
    expect(workbook).not.toContain('PCWS');
    expect(workbook).not.toContain('localSheetId="1"');
    expect(workbook).toContain('localSheetId="0"');
    expect(out.has('xl/worksheets/sheet1.xml')).toBe(false);
    expect(out.has('xl/worksheets/sheet2.xml')).toBe(true);
    expect(out.has('xl/drawings/drawing1.xml')).toBe(false);
    expect(out.has('xl/drawings/drawing2.xml')).toBe(true);
    expect(out.has('xl/drawings/_rels/drawing1.xml.rels')).toBe(false);
    expect(out.has('xl/drawings/_rels/drawing2.xml.rels')).toBe(true);
    expect(out.has('xl/media/image1.png')).toBe(true);
    expect(await out.text('[Content_Types].xml')).not.toContain('/xl/worksheets/sheet1.xml');
    expect(await out.text('[Content_Types].xml')).not.toContain('/xl/drawings/drawing1.xml');
    const sheet2 = await out.text('xl/worksheets/sheet2.xml');
    expect(sheet2).toContain('A3-2-PCWR(S)-L55-e-21-02');
    expect(sheet2).not.toContain('<f>$B$4</f><v>1</v>');
    expect(sheet2).not.toContain('<f>$E$4</f><v>6</v>');
  });

  it('需要 QR 的範本若沒給 QR 圖會拒絕產生', async () => {
    const [job] = jobFrom('AVZHLM0100', 'A3-2-PV(S)-L20-f-14-04');
    await expect(
      E.buildWorkbookBytes({
        JSZipImpl: JSZip,
        templateBytes: templateBytes('pv'),
        templateKey: 'pv',
        machineCode: job.machineCode,
        sheets: [{ sheetName: 'PV', takeoff: job.sheets[0].takeoff }],
      })
    ).rejects.toThrow('缺少 QR 圖');
  });
});

describe('Excel 匯出：A1 / A2（無 QR、無 FC / SI）', () => {
  it('PV：用 A1A2 範本，只填機台碼與點位，不加入任何圖片', async () => {
    const [job] = jobFrom('AVZHLM0100', 'A1-2-PV(S)-L40-h-12-02');
    expect(job.templateKey).toBe('a1pv');
    expect(job.needsQr).toBe(false);
    const bytes = await buildJob(job);
    const out = await openZip(bytes);
    const sheet = await out.text('xl/worksheets/sheet1.xml');

    expect(sheet).toContain('AVZHLM0100');
    expect(sheet).toContain('A1-2-PV(S)-L40-h-12-02');
    expect(sheet).not.toContain('<f>$B$4</f><v>1</v>');
    expect(sheet).toContain('<f>$B$4</f><v>AVZHLM0100</v>');
    expect(out.names.some((n) => n.includes('media'))).toBe(false);
    expect(out.names.some((n) => n.includes('drawings'))).toBe(false);
    expect(out.names.sort()).toEqual((await templateFileNames('a1pv')).sort());
  });

  it('PCW：A2 裸 PCW 用 A1A2 PCW 範本，兩張工作表分別填入 PCWS / PCWR，無 QR 圖', async () => {
    const [job] = jobFrom('AVZHLM0100', 'A2-2-PCW(S)-L55-e-20-08');
    expect(job.templateKey).toBe('a1pcw');
    const bytes = await buildJob(job);
    const out = await openZip(bytes);
    const workbook = await out.text('xl/workbook.xml');
    expect(workbook).toContain('<sheet name="PCWS"');
    expect(workbook).toContain('<sheet name="PCWR"');
    expect(await out.text('xl/worksheets/sheet1.xml')).toContain(
      'A2-2-PCWS(S)-L55-e-20-08'
    );
    expect(await out.text('xl/worksheets/sheet2.xml')).toContain(
      'A2-2-PCWR(S)-L55-e-20-08'
    );
    expect(out.names.some((n) => n.includes('media'))).toBe(false);
  });

  it('A1 PCWR 單獨一行：A1A2 PCW 範本也只留 PCWR 工作表', async () => {
    const [job] = jobFrom('AVZHLM0100', 'A1-2-PCWR(S)-L55-e-21-02');
    expect(job.templateKey).toBe('a1pcw');
    const bytes = await buildJob(job);
    const out = await openZip(bytes);
    const workbook = await out.text('xl/workbook.xml');
    expect(workbook).toContain('<sheet name="PCWR"');
    expect(workbook).not.toContain('PCWS');
    expect(out.has('xl/worksheets/sheet1.xml')).toBe(false);
    expect(out.has('xl/worksheets/sheet2.xml')).toBe(true);
    expect(out.names.some((n) => n.includes('media'))).toBe(false);
    expect(await out.text('xl/worksheets/sheet2.xml')).toContain(
      'A1-2-PCWR(S)-L55-e-21-02'
    );
  });
});
