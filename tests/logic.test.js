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

  it('trim 後才判斷開頭，前面有空白但以 A3 開頭算合格', () => {
    expect(L.findNonA3('  A3-2-PV(S)  \nB3-2-PV(S)')).toEqual(['B3-2-PV(S)']);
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
      fc: '張先生(888888)',
      si: '許先生(8888)',
    });
  });
});

describe('findNonA3 允許 A1 / A2 / A3', () => {
  it('A1、A2 開頭的點位不算違規', () => {
    expect(
      L.findNonA3(
        'A1-2-PV(S)-L40-h-12-02\nA2-2-JW(S)-L40-h-12-02\nA3-2-PV(S)-L40-h-12-02'
      )
    ).toEqual([]);
  });

  it('不是 A1 / A2 / A3 開頭才算違規', () => {
    expect(L.findNonA3('B1-2-PV(S)\nA4-2-PV(S)')).toEqual([
      'B1-2-PV(S)',
      'A4-2-PV(S)',
    ]);
  });
});

describe('buildExcelJobs', () => {
  const fc = '張先生(888888)';
  const si = '許先生(8888)';

  it('A3 點位：PV / PCW（裸 PCW 合併一檔兩工作表）/ JW，檔名與 QR 內容正確', () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'AVZHLM0100',
      pointsText: [
        'A3-2-PV(S)-L20-f-14-04',
        'A3-2-PCW(S)-L55-e-20-08',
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
    expect(jobs.map((j) => j.templateKey)).toEqual(['pv', 'pcw', 'jw']);
    expect(jobs.every((j) => j.needsQr === true)).toBe(true);

    const pcw = jobs[1];
    expect(pcw.sheets.map((s) => s.sheetName)).toEqual(['PCWS', 'PCWR']);
    expect(pcw.sheets.map((s) => s.takeoff)).toEqual([
      'A3-2-PCWS(S)-L55-e-20-08',
      'A3-2-PCWR(S)-L55-e-20-08',
    ]);
    expect(pcw.sheets[0].qrText).toBe(
      '機台碼 AVZHLM0100\n系統:PCW--\nTake-off: A3-2-PCWS(S)-L55-e-20-08\nFC:張先生(888888) SI:許先生(8888)'
    );
    expect(pcw.sheets[1].qrText).toBe(
      '機台碼 AVZHLM0100\n系統:PCW--\nTake-off: A3-2-PCWR(S)-L55-e-20-08\nFC:張先生(888888) SI:許先生(8888)'
    );
  });

  it('分開輸入 PCWS / PCWR 時各自一檔（PCW-S / PCW-R）', () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'AVZHLM0100',
      pointsText: ['A3-2-PCWS(S)-L55-e-21-01', 'A3-2-PCWR(S)-L55-e-21-02'].join(
        '\n'
      ),
      fc,
      si,
    });
    expect(jobs.map((j) => j.fileName)).toEqual([
      'AVZHLM0100-PCW-S.xlsx',
      'AVZHLM0100-PCW-R.xlsx',
    ]);
    expect(jobs[0].templateKey).toBe('pcw');
    expect(jobs[0].sheets.map((s) => s.sheetName)).toEqual(['PCWS']);
    expect(jobs[1].sheets.map((s) => s.sheetName)).toEqual(['PCWR']);
  });

  it('同系統多點位時檔名加編號 (1)、(2)', () => {
    const jobs = L.buildExcelJobs({
      machineCode: 'AVZHLM0100',
      pointsText: [
        'A3-2-PV(S)-L20-f-14-04',
        'A3-2-PV(S)-L20-f-14-05',
        'A3-2-PV(S)-L20-f-14-06',
      ].join('\n'),
      fc,
      si,
    });
    expect(jobs.map((j) => j.fileName)).toEqual([
      'AVZHLM0100-PV.xlsx',
      'AVZHLM0100-PV(1).xlsx',
      'AVZHLM0100-PV(2).xlsx',
    ]);
  });

  it('A1 / A2 點位：用 A1A2 範本、不需要 QR、沒有 FC / SI 文字', () => {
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
    expect(jobs.map((j) => j.templateKey)).toEqual(['a1pv', 'a1pcw', 'a1jw']);
    expect(jobs.every((j) => j.needsQr === false)).toBe(true);
    jobs.forEach((job) => {
      job.sheets.forEach((sheet) => {
        expect(sheet.qrText).toBeNull();
      });
    });
    expect(jobs[0].sheets[0].takeoff).toBe('A1-2-PV(S)-L40-h-12-02');
    expect(jobs[1].sheets.map((s) => s.sheetName)).toEqual(['PCWS', 'PCWR']);
  });
});
