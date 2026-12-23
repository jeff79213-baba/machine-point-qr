const L = require('../logic.js');

describe('expandPoints', () => {
  it('展開含 PCW 的點位成 PCWS / PCWR，其餘保持原樣', () => {
    const input = [
      'A3-2-PV(S)-L55-f-15-06',
      'A3-2-PCW(S)-L55-e-20-08',
      'A3-2-JW(S)-L55-e-15-01',
    ].join('\n');
    expect(L.expandPoints(input)).toEqual([
      'A3-2-PV(S)-L55-f-15-06',
      'A3-2-PCWS(S)-L55-e-20-08',
      'A3-2-PCWR(S)-L55-e-20-08',
      'A3-2-JW(S)-L55-e-15-01',
    ]);
  });

  it('trim 每行、忽略空行、支援 \\r\\n 換行', () => {
    expect(L.expandPoints('  A3-2-PCW(S)-L55-e-20-08  \r\n\r\n')).toEqual([
      'A3-2-PCWS(S)-L55-e-20-08',
      'A3-2-PCWR(S)-L55-e-20-08',
    ]);
  });

  it('已經是 PCWS / PCWR 的點位不重複展開', () => {
    const input = 'A3-2-PCWS(S)-L55-e-20-08\nA3-2-PCWR(S)-L55-e-20-02';
    expect(L.expandPoints(input)).toEqual([
      'A3-2-PCWS(S)-L55-e-20-08',
      'A3-2-PCWR(S)-L55-e-20-02',
    ]);
  });

  it('空字串與只有空白的輸入回傳空陣列', () => {
    expect(L.expandPoints('')).toEqual([]);
    expect(L.expandPoints('  \r\n  \n')).toEqual([]);
  });
});

describe('findNonA3', () => {
  it('回傳 trim 後非空且不是 A3 開頭的行', () => {
    expect(L.findNonA3('A3-2-PV(S)\nabc\n  \nA3-2-JW(S)')).toEqual(['abc']);
  });

  it('trim 後才判斷，前面有空白但含 PV 也算合格', () => {
    expect(L.findNonA3('  A3-2-PV(S)  \nB3-2-XX(S)')).toEqual(['B3-2-XX(S)']);
  });

  it('全部合格時回傳空陣列', () => {
    expect(L.findNonA3('A3-2-PV(S)\nA3-2-PCW(S)')).toEqual([]);
  });
});

describe('detectSystem', () => {
  it('含 PCW → PCW', () => {
    expect(L.detectSystem('A3-2-PCWS(S)-L55-e-20-08')).toBe('PCW');
    expect(L.detectSystem('A3-2-PCW(S)-L55-e-20-08')).toBe('PCW');
  });

  it('含 JW → JW', () => {
    expect(L.detectSystem('A3-2-JW(S)-L55-e-15-01')).toBe('JW');
  });

  it('其餘 → PV', () => {
    expect(L.detectSystem('A3-2-PV(S)-L55-f-15-06')).toBe('PV');
  });
});

describe('buildQrText', () => {
  it('组成固定四行 QR 文字，結尾不加換行', () => {
    const text = L.buildQrText({
      machineCode: 'ABC12345678',
      takeoff: 'A3-2-PCWS(S)-L55-e-20-08',
      fc: '張先生(888888)',
      si: '許先生(8888)',
    });
    expect(text).toBe(
      '機台碼 ABC12345678\n系統:PCW--\nTake-off: A3-2-PCWS(S)-L55-e-20-08\nFC:張先生(888888) SI:許先生(8888)'
    );
  });
});

describe('sanitizeFilename', () => {
  it('一般點位名稱保持原樣', () => {
    expect(L.sanitizeFilename('A3-2-PCWS(S)-L55-e-20-08')).toBe(
      'A3-2-PCWS(S)-L55-e-20-08'
    );
  });

  it('Windows 不允許的字元換成底線', () => {
    expect(L.sanitizeFilename('a/b:c*d?e"f<g>h|i')).toBe('a_b_c_d_e_f_g_h_i');
  });

  it('反斜線也換成底線', () => {
    expect(L.sanitizeFilename('a\\b')).toBe('a_b');
  });
});

describe('buildItems', () => {
  it('3 行輸入（含一個 PCW）展開成 4 筆，順序與內容正確', () => {
    const machineCode = 'ABC12345678';
    const pointsText = [
      'A3-2-PV(S)-L55-f-15-06',
      'A3-2-PCW(S)-L55-e-20-08',
      'A3-2-JW(S)-L55-e-15-01',
    ].join('\n');
    const fc = '張先生(888888)';
    const si = '許先生(8888)';
    const items = L.buildItems({ machineCode, pointsText, fc, si });

    expect(items.map((i) => i.takeoff)).toEqual([
      'A3-2-PV(S)-L55-f-15-06',
      'A3-2-PCWS(S)-L55-e-20-08',
      'A3-2-PCWR(S)-L55-e-20-08',
      'A3-2-JW(S)-L55-e-15-01',
    ]);
    expect(items.map((i) => i.system)).toEqual(['PV', 'PCW', 'PCW', 'JW']);
    expect(items[1].qrText).toBe(
      '機台碼 ABC12345678\n系統:PCW--\nTake-off: A3-2-PCWS(S)-L55-e-20-08\nFC:張先生(888888) SI:許先生(8888)'
    );
    expect(items[2].qrText).toBe(
      '機台碼 ABC12345678\n系統:PCW--\nTake-off: A3-2-PCWR(S)-L55-e-20-08\nFC:張先生(888888) SI:許先生(8888)'
    );
    expect(items[0].qrText).toBe(
      '機台碼 ABC12345678\n系統:PV--\nTake-off: A3-2-PV(S)-L55-f-15-06\nFC:張先生(888888) SI:許先生(8888)'
    );
    expect(items[3].qrText).toBe(
      '機台碼 ABC12345678\n系統:JW--\nTake-off: A3-2-JW(S)-L55-e-15-01\nFC:張先生(888888) SI:許先生(8888)'
    );
    expect(items.map((i) => i.fileName)).toEqual([
      'ABC12345678-PV.png',
      'ABC12345678-PCW-S.png',
      'ABC12345678-PCW-R.png',
      'ABC12345678-JW.png',
    ]);
  });

  it('檔名：機台碼＋自動判別，重複的加上 (1)、(2)', () => {
    const items = L.buildItems({
      machineCode: 'AVZHLM0100',
      pointsText: [
        'A3-2-PCW(S)-L55-e-20-08',
        'A3-2-PCW(S)-L55-e-20-02',
        'A3-2-PV(S)-L55-f-15-06',
        'A3-2-PV(S)-L55-f-15-07',
        'A3-2-JW(S)-L55-e-15-01',
      ].join('\n'),
      fc: '張先生(888888)',
      si: '許先生(8888)',
    });

    expect(items.map((i) => i.fileName)).toEqual([
      'AVZHLM0100-PCW-S.png',
      'AVZHLM0100-PCW-R.png',
      'AVZHLM0100-PCW-S(1).png',
      'AVZHLM0100-PCW-R(1).png',
      'AVZHLM0100-PV.png',
      'AVZHLM0100-PV(1).png',
      'AVZHLM0100-JW.png',
    ]);
  });

  it('檔名：機台碼含 Windows 不允許字元時換成底線', () => {
    const items = L.buildItems({
      machineCode: 'AV/ZH:LM*0100',
      pointsText: 'A3-2-PCW(S)-L55-e-20-08',
      fc: '張先生(888888)',
      si: '許先生(8888)',
    });
    expect(items.map((i) => i.fileName)).toEqual([
      'AV_ZH_LM_0100-PCW-S.png',
      'AV_ZH_LM_0100-PCW-R.png',
    ]);
  });

  it('空點位輸入回傳空陣列', () => {
    expect(
      L.buildItems({
        machineCode: 'ABC12345678',
        pointsText: '  \n\n',
        fc: '張先生(888888)',
        si: '許先生(8888)',
      })
    ).toEqual([]);
  });
});

describe('DEFAULT_SETTINGS', () => {
  it('等於預設 FC / SI', () => {
    expect(L.DEFAULT_SETTINGS).toEqual({
      fc: '張智翔(244881)',
      si: '傅思華(256891)',
    });
  });
});

describe('findNonA3 改為檢查系統關鍵字（PV / PCW / JW）', () => {
  it('前綴不只 A 開頭也可以：A1 / A2 / A3 / R1 都算合格', () => {
    expect(
      L.findNonA3(
        [
          'A1-2-PV(S)-L40-h-12-02',
          'A2-2-JW(S)-L40-h-12-02',
          'A3-2-PV(S)-L40-h-12-02',
          'R1-PV(N)-L20-j-08-02',
          'R1-PCW-L20-j.5-02-01',
          'A1-JW-L10-s-01-15',
        ].join('\n')
      )
    ).toEqual([]);
  });

  it('沒有 PV / PCW / JW 的行才算違規', () => {
    expect(L.findNonA3('XYZ-123-456\nA4-2-XX(S)')).toEqual([
      'XYZ-123-456',
      'A4-2-XX(S)',
    ]);
  });
});

describe('buildExcelJobs', () => {
  const fc = '張先生(888888)';
  const si = '許先生(8888)';

  it('同機台同系統一個檔：PV×2、PCW×2、JW×1 分成三個檔，不同點位是不同分頁', () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'AVZHLM0100',
      pointsText: [
        'A3-2-PV(S)-L20-f-14-04',
        'A3-2-PV(S)-L20-f-14-05',
        'A3-2-PCW(S)-L55-e-20-08',
        'A3-2-PCW(S)-L55-e-20-09',
        'A3-2-JW(S)-L55-e-15-01',
      ].join('\n'),
      fc,
      si,
    });

    expect(jobs.map((j) => j.fileName)).toEqual([
      'AVZHLM0100-PV.xlsx',
      'AVZHLM0100-PCW.xlsx',
      'AVZHLM0100-JW.xlsx',
    ]);

    const pv = jobs[0];
    expect(pv.sheets.map((s) => s.sheetName)).toEqual(['PV', 'PV(1)']);
    expect(pv.sheets.map((s) => s.takeoff)).toEqual([
      'A3-2-PV(S)-L20-f-14-04',
      'A3-2-PV(S)-L20-f-14-05',
    ]);
    expect(pv.sheets.every((s) => s.templateKey === 'pv' && s.needsQr)).toBe(
      true
    );
    expect(pv.sheets[0].qrText).toBe(
      '機台碼 AVZHLM0100\n系統:PV--\nTake-off: A3-2-PV(S)-L20-f-14-04\nFC:張先生(888888) SI:許先生(8888)'
    );

    const pcw = jobs[1];
    expect(pcw.sheets.map((s) => s.sheetName)).toEqual([
      'PCW-S',
      'PCW-R',
      'PCW-S(1)',
      'PCW-R(1)',
    ]);
    expect(pcw.sheets.map((s) => s.templateSheetName)).toEqual([
      'PCWS',
      'PCWR',
      'PCWS',
      'PCWR',
    ]);
    expect(pcw.sheets.map((s) => s.takeoff)).toEqual([
      'A3-2-PCWS(S)-L55-e-20-08',
      'A3-2-PCWR(S)-L55-e-20-08',
      'A3-2-PCWS(S)-L55-e-20-09',
      'A3-2-PCWR(S)-L55-e-20-09',
    ]);
    expect(pcw.sheets[0].templateKey).toBe('pcw');
    expect(pcw.sheets[0].qrText).toBe(
      '機台碼 AVZHLM0100\n系統:PCW--\nTake-off: A3-2-PCWS(S)-L55-e-20-08\nFC:張先生(888888) SI:許先生(8888)'
    );
    expect(pcw.sheets[1].qrText).toBe(
      '機台碼 AVZHLM0100\n系統:PCW--\nTake-off: A3-2-PCWR(S)-L55-e-20-08\nFC:張先生(888888) SI:許先生(8888)'
    );

    const jw = jobs[2];
    expect(jw.sheets.map((s) => s.sheetName)).toEqual(['JW']);
    expect(jw.sheets[0].templateKey).toBe('jw');
  });

  it('分開輸入 PCWS / PCWR 時分頁依序為 S、R；第二組為 S(1)、R(1)', () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'AVZHLM0100',
      pointsText: ['A3-2-PCWS(S)-L55-e-21-01', 'A3-2-PCWR(S)-L55-e-21-02'].join(
        '\n'
      ),
      fc,
      si,
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0].fileName).toBe('AVZHLM0100-PCW.xlsx');
    expect(jobs[0].sheets.map((s) => s.sheetName)).toEqual(['PCW-S', 'PCW-R']);
    expect(jobs[0].sheets.map((s) => s.templateSheetName)).toEqual([
      'PCWS',
      'PCWR',
    ]);
    expect(jobs[0].sheets.map((s) => s.takeoff)).toEqual([
      'A3-2-PCWS(S)-L55-e-21-01',
      'A3-2-PCWR(S)-L55-e-21-02',
    ]);

    const jobs2 = L.buildExcelJobs({
      machineCode: 'AVZHLM0100',
      pointsText: [
        'A3-2-PCWS(S)-L55-e-21-01',
        'A3-2-PCWR(S)-L55-e-21-02',
        'A3-2-PCWS(S)-L55-e-21-03',
        'A3-2-PCWR(S)-L55-e-21-04',
      ].join('\n'),
      fc,
      si,
    });
    expect(jobs2[0].sheets.map((s) => s.sheetName)).toEqual([
      'PCW-S',
      'PCW-R',
      'PCW-S(1)',
      'PCW-R(1)',
    ]);
  });

  it('A1 / A2 點位：用 A1A2 範本、不需要 QR、分頁規則相同', () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'AVZHLM0100',
      pointsText: [
        'A1-2-PV(S)-L40-h-12-02',
        'A2-2-PCW(S)-L55-e-20-08',
        'A2-2-JW(S)-L40-h-12-02',
      ].join('\n'),
      fc,
      si,
    });
    expect(jobs.map((j) => j.fileName)).toEqual([
      'AVZHLM0100-PV.xlsx',
      'AVZHLM0100-PCW.xlsx',
      'AVZHLM0100-JW.xlsx',
    ]);
    expect(jobs[0].sheets[0].templateKey).toBe('a1pv');
    expect(jobs[1].sheets.map((s) => s.templateKey)).toEqual([
      'a1pcw',
      'a1pcw',
    ]);
    expect(jobs[1].sheets.map((s) => s.sheetName)).toEqual(['PCW-S', 'PCW-R']);
    expect(jobs[2].sheets[0].templateKey).toBe('a1jw');
    jobs.forEach((job) => {
      job.sheets.forEach((sheet) => {
        expect(sheet.needsQr).toBe(false);
        expect(sheet.qrText).toBeNull();
      });
    });
  });

  it('同機台同系統可混 A1 / A2 / A3：分頁照順序編號，A3 分頁需要 QR、A1/A2 不需要', () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'AVZHLM0100',
      pointsText: [
        'A3-2-PV(S)-L20-f-14-04',
        'A1-2-PV(S)-L40-h-12-02',
      ].join('\n'),
      fc,
      si,
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0].fileName).toBe('AVZHLM0100-PV.xlsx');
    expect(jobs[0].sheets.map((s) => s.sheetName)).toEqual(['PV', 'PV(1)']);
    expect(jobs[0].sheets.map((s) => s.templateKey)).toEqual(['pv', 'a1pv']);
    expect(jobs[0].sheets.map((s) => s.needsQr)).toEqual([true, false]);
    expect(jobs[0].sheets[1].qrText).toBeNull();
  });

  it('其他英文前綴（R1、A1…）也能判斷系統並用非 A3 範本（無 QR）', () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'AVZHLM0100',
      pointsText: [
        'R1-PV(N)-L20-j-08-02',
        'R1-PCW-L20-j.5-02-01',
        'A1-JW-L10-s-01-15',
      ].join('\n'),
      fc: '張智翔(244881)',
      si: '傅思華(256891)',
    });
    expect(jobs.map((j) => j.fileName)).toEqual([
      'AVZHLM0100-PV.xlsx',
      'AVZHLM0100-PCW.xlsx',
      'AVZHLM0100-JW.xlsx',
    ]);
    expect(jobs[0].sheets[0].takeoff).toBe('R1-PV(N)-L20-j-08-02');
    expect(jobs[0].sheets[0].templateKey).toBe('a1pv');
    expect(jobs[0].sheets[0].needsQr).toBe(false);
    expect(jobs[1].sheets.map((s) => s.sheetName)).toEqual(['PCW-S', 'PCW-R']);
    expect(jobs[1].sheets.map((s) => s.takeoff)).toEqual([
      'R1-PCWS-L20-j.5-02-01',
      'R1-PCWR-L20-j.5-02-01',
    ]);
    expect(jobs[1].sheets.map((s) => s.templateKey)).toEqual([
      'a1pcw',
      'a1pcw',
    ]);
    expect(jobs[2].sheets[0].takeoff).toBe('A1-JW-L10-s-01-15');
    expect(jobs[2].sheets[0].templateKey).toBe('a1jw');
    jobs.forEach((job) =>
      job.sheets.forEach((sheet) => expect(sheet.qrText).toBeNull())
    );
  });

  it('機台碼含 Windows 不允許字元時檔名換成底線', () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'AV/ZH:LM*0100',
      pointsText: 'A3-2-PV(S)-L20-f-14-04',
      fc,
      si,
    });
    expect(jobs[0].fileName).toBe('AV_ZH_LM_0100-PV.xlsx');
  });
});

describe('buildQrText / buildItems 可選擇是否含 FC / SI', () => {
  it('includeFcSi: false → 三行（機台碼 / 系統 / Take-off），沒有 FC / SI', () => {
    expect(
      L.buildQrText({
        machineCode: 'AVZHLM0100',
        takeoff: 'A3-2-PV(S)-L20-f-14-04',
        fc: '張先生(888888)',
        si: '許先生(8888)',
        includeFcSi: false,
      })
    ).toBe('機台碼 AVZHLM0100\n系統:PV--\nTake-off: A3-2-PV(S)-L20-f-14-04');
    expect(
      L.buildItems({
        machineCode: 'AVZHLM0100',
        pointsText: 'A3-2-PV(S)-L20-f-14-04',
        fc: '張先生(888888)',
        si: '許先生(8888)',
        includeFcSi: false,
      })[0].qrText
    ).not.toContain('FC:');
  });
});

describe('detectSystem / findInvalidPoints 新關鍵字', () => {
  it('GCW → GCW 系統', () => {
    expect(L.detectSystem('MTB-GCW-L30-10-1-06')).toBe('GCW');
  });

  it('各版面都接受 PV / PCW / GCW / JW 混合輸入，只有完全看不懂的行才違規', () => {
    const mixed = [
      'A3-1-PV(N)-L40-s-03-04',
      'A3-1-PCW(N)-L40-t-02-06',
      'A3-1-JW(N)-L40-s-03-02',
      'MTB-GCW-L30-10-1-06',
    ].join('\n');
    ['auto', 'qr', 'center', 'glycol'].forEach((layout) => {
      expect(L.findInvalidPoints(mixed, layout)).toEqual([]);
    });
    expect(L.findInvalidPoints('XYZ-123\nhello', 'center')).toEqual([
      'XYZ-123',
      'hello',
    ]);
    expect(
      L.findInvalidPoints(
        'N1-PCWR-LB1-N-20.5-06\nA3-2-PCWS(S)-L55-e-21-01\nR1-PCW-L20-j.5-02-01',
        'auto'
      )
    ).toEqual([]);
  });
});

describe('buildExcelJobs 版面與 QR 選項', () => {
  it('needQr: false → A3 點位不嵌 QR（needsQr false、qrText null）', () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'AVZHLM0100',
      pointsText: 'A3-2-PV(S)-L20-f-14-04',
      fc: '張智翔(244881)',
      si: '傅思華(256891)',
      needQr: false,
    });
    expect(jobs[0].sheets[0].needsQr).toBe(false);
    expect(jobs[0].sheets[0].qrText).toBeNull();
  });

  it('QR 版：任何前綴都用 A3 範本並可產生 QR；includeFcSi 可關閉', () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'AVZHLM0100',
      pointsText: 'R1-PV(N)-L20-j-08-02',
      fc: '張先生(888888)',
      si: '許先生(8888)',
      layout: 'qr',
      needQr: true,
      includeFcSi: false,
    });
    expect(jobs[0].fileName).toBe('AVZHLM0100-PV.xlsx');
    expect(jobs[0].sheets[0].templateKey).toBe('pv');
    expect(jobs[0].sheets[0].needsQr).toBe(true);
    expect(jobs[0].sheets[0].qrText).toBe(
      '機台碼 AVZHLM0100\n系統:PV--\nTake-off: R1-PV(N)-L20-j-08-02'
    );
  });

  it('置中版：PCW 點位文字不變，PCW-S / PCW-R 兩張分頁，第二組加 (1)', () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'D14LLJOPMD',
      pointsText: ['P-PCW(W)-L1-G-22', 'P-PCW(W)-L1-G-23'].join('\n'),
      layout: 'center',
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0].fileName).toBe('D14LLJOPMD-PCW.xlsx');
    expect(jobs[0].sheets.map((s) => s.sheetName)).toEqual([
      'PCW-S',
      'PCW-R',
      'PCW-S(1)',
      'PCW-R(1)',
    ]);
    expect(jobs[0].sheets.map((s) => s.templateKey)).toEqual([
      'center',
      'center',
      'center',
      'center',
    ]);
    expect(jobs[0].sheets.map((s) => s.templateSheetName)).toEqual([
      'PCW-S',
      'PCW-R',
      'PCW-S',
      'PCW-R',
    ]);
    expect(jobs[0].sheets.map((s) => s.takeoff)).toEqual([
      'P-PCW(W)-L1-G-22',
      'P-PCW(W)-L1-G-22',
      'P-PCW(W)-L1-G-23',
      'P-PCW(W)-L1-G-23',
    ]);
    expect(
      jobs[0].sheets.every((s) => s.needsQr === false && s.qrText === null)
    ).toBe(true);
  });

  it('Glycol 版：GCW 點位文字不變，GCW-S / GCW-R 兩張分頁，檔名 -GCW.xlsx', () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'AX5613-0833',
      pointsText: ['MTB-GCW-L30-10-1-06', 'MTB-GCW-L30-10-1-05'].join('\n'),
      layout: 'glycol',
    });
    expect(jobs[0].fileName).toBe('AX5613-0833-GCW.xlsx');
    expect(jobs[0].sheets.map((s) => s.sheetName)).toEqual([
      'GCW-S',
      'GCW-R',
      'GCW-S(1)',
      'GCW-R(1)',
    ]);
    expect(jobs[0].sheets.map((s) => s.takeoff)).toEqual([
      'MTB-GCW-L30-10-1-06',
      'MTB-GCW-L30-10-1-06',
      'MTB-GCW-L30-10-1-05',
      'MTB-GCW-L30-10-1-05',
    ]);
    expect(
      jobs[0].sheets.every((s) => s.templateKey === 'glycol' && !s.needsQr)
    ).toBe(true);
  });
});

describe('buildExcelJobs 版面對所有點位全域套用', () => {
  const points = [
    'A3-1-PV(N)-L40-s-03-04',
    'A3-1-PCW(N)-L40-t-02-06',
    'A3-1-PCW(N)-L40-s-03-04',
    'A3-1-JW(N)-L40-s-03-02',
  ].join('\n');

  it('置中版：PV / PCW / JW 全部走置中版（PV、JW 不拆；PCW 拆 PCW-S/R），全部無 QR', () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'AVZHLM0100',
      pointsText: points,
      layout: 'center',
      needQr: true,
    });
    expect(jobs.map((j) => j.fileName)).toEqual([
      'AVZHLM0100-PV.xlsx',
      'AVZHLM0100-PCW.xlsx',
      'AVZHLM0100-JW.xlsx',
    ]);
    expect(jobs[0].sheets).toHaveLength(1);
    expect(jobs[0].sheets[0]).toMatchObject({
      sheetName: 'PV',
      templateKey: 'center',
      templateSheetName: 'PCW-S',
      takeoff: 'A3-1-PV(N)-L40-s-03-04',
      title: 'PV',
      needsQr: false,
      qrText: null,
    });
    expect(jobs[1].sheets.map((s) => s.sheetName)).toEqual([
      'PCW-S',
      'PCW-R',
      'PCW-S(1)',
      'PCW-R(1)',
    ]);
    expect(jobs[1].sheets.map((s) => s.templateKey)).toEqual([
      'center',
      'center',
      'center',
      'center',
    ]);
    expect(jobs[1].sheets.map((s) => s.title)).toEqual([
      'PCW-S',
      'PCW-R',
      'PCW-S',
      'PCW-R',
    ]);
    expect(jobs[1].sheets.map((s) => s.takeoff)).toEqual([
      'A3-1-PCW(N)-L40-t-02-06',
      'A3-1-PCW(N)-L40-t-02-06',
      'A3-1-PCW(N)-L40-s-03-04',
      'A3-1-PCW(N)-L40-s-03-04',
    ]);
    expect(jobs[2].sheets[0]).toMatchObject({
      sheetName: 'JW',
      templateKey: 'center',
      templateSheetName: 'PCW-S',
      takeoff: 'A3-1-JW(N)-L40-s-03-02',
      title: 'JW',
      needsQr: false,
      qrText: null,
    });
    expect(
      jobs.every((j) => j.sheets.every((s) => s.needsQr === false && s.qrText === null))
    ).toBe(true);
  });

  it('Glycol 版：PV / JW 單張（上方 Glycol、檔名前加 Glycol-）；PCW / GCW 拆 Glycol-S/R', () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'AVZHLM0100',
      pointsText: points,
      layout: 'glycol',
      needQr: true,
    });
    expect(jobs.map((j) => j.fileName)).toEqual([
      'Glycol-AVZHLM0100-PV.xlsx',
      'Glycol-AVZHLM0100-PCW.xlsx',
      'Glycol-AVZHLM0100-JW.xlsx',
    ]);
    expect(jobs[0].sheets[0]).toMatchObject({
      sheetName: 'PV',
      templateKey: 'glycol',
      templateSheetName: 'GCW-S',
      takeoff: 'A3-1-PV(N)-L40-s-03-04',
      title: 'Glycol',
      needsQr: false,
      qrText: null,
    });
    expect(jobs[1].sheets.map((s) => s.sheetName)).toEqual([
      'PCW-S',
      'PCW-R',
      'PCW-S(1)',
      'PCW-R(1)',
    ]);
    expect(jobs[1].sheets.map((s) => s.templateKey)).toEqual([
      'glycol',
      'glycol',
      'glycol',
      'glycol',
    ]);
    expect(jobs[1].sheets.map((s) => s.title)).toEqual([
      'Glycol-S',
      'Glycol-R',
      'Glycol-S',
      'Glycol-R',
    ]);
    expect(jobs[1].sheets.map((s) => s.takeoff)).toEqual([
      'A3-1-PCW(N)-L40-t-02-06',
      'A3-1-PCW(N)-L40-t-02-06',
      'A3-1-PCW(N)-L40-s-03-04',
      'A3-1-PCW(N)-L40-s-03-04',
    ]);
    expect(jobs[2].sheets[0]).toMatchObject({
      sheetName: 'JW',
      templateKey: 'glycol',
      templateSheetName: 'GCW-S',
      takeoff: 'A3-1-JW(N)-L40-s-03-02',
      title: 'Glycol',
      needsQr: false,
      qrText: null,
    });

    const mixed = L.buildExcelJobs({
      machineCode: 'AX5613-0833',
      pointsText: ['A3-1-PV(N)-L40-s-03-04', 'MTB-GCW-L30-10-1-06'].join('\n'),
      layout: 'glycol',
      needQr: true,
    });
    expect(mixed.map((j) => j.fileName)).toEqual([
      'Glycol-AX5613-0833-PV.xlsx',
      'AX5613-0833-GCW.xlsx',
    ]);
    expect(mixed[1].sheets.map((s) => s.sheetName)).toEqual(['GCW-S', 'GCW-R']);
    expect(mixed[1].sheets.map((s) => s.title)).toEqual(['Glycol-S', 'Glycol-R']);
    expect(mixed[1].sheets.map((s) => s.takeoff)).toEqual([
      'MTB-GCW-L30-10-1-06',
      'MTB-GCW-L30-10-1-06',
    ]);
    expect(mixed.every((j) => j.sheets.every((s) => s.needsQr === false))).toBe(
      true
    );
  });
});
