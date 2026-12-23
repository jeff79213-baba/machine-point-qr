# 機台點位 QR 產生器 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做出單頁純前端工具：輸入機台碼與點位，每個點位產生一顆純文字 QR Code（PCW 自動展開 S/R、只允許 A3 開頭），可下載 PNG 並部署到 GitHub Pages。

**Architecture:** 純靜態網站。`logic.js` 放純函式（展開點位、判定系統、組 QR 文字、檔名清理），`qr-render.js` 用內嵌的 qrcode-generator 畫到 canvas 輸出 PNG data URL，`app.js` 負責 DOM 事件與 localStorage。`index.html` + `styles.css`（Tailwind Play CDN + DaisyUI CDN）。

**Tech Stack:** HTML / 原生 JS（無 build step）、qrcode-generator 1.4.4、Vitest + jsdom + @testing-library/dom。

**Spec:** `docs/superpowers/specs/2026-12-23-machine-point-qr-design.md`

## Global Constraints

- 無後端、無資料庫、無登入；不儲存 QR 紀錄
- 所有 `localStorage` key 必須用前綴 `mpq-`（本專案只用 `mpq-settings`）
- 點位開頭不是 `A3` → 顯示警告、不產生任何 QR
- QR 文字固定四行，結尾不加換行：
  `機台碼 {machineCode}` / `系統:{system}--` / `Take-off: {takeoff}` / `FC:{fc} SI:{si}`
- 預設 FC `張先生(888888)`、SI `許先生(8888)`
- QR 圖檔一律 PNG；下載檔名 `{takeoff}.png`，非法字元 `\ / : * ? " < > |` 換 `_`
- qrcode-generator 內嵌在 `vendor/qrcode.js`，不依賴 CDN

## Review Focus

- 點位前後有空白、Windows 換行 `\r\n`、整份貼上多個空行 → 應正常展開，不產生空卡片
- 已含 `PCWS` / `PCWR` 的點位不可再展開成 `PCWSS` / `PCWRR`
- 非 A3 開頭的點位（例如 `B3-2-PV...`、空白後接 `A3`）→ 警告且不產生任何 QR
- PCW 展開後兩顆 QR：`系統:` 都是 `PCW--`，Take-off 分別是 `PCWS`、`PCWR`
- localStorage 內是壞掉的 JSON → 不當機，回到預設 FC/SI

---

### Task 1: 核心邏輯與單元測試

**Files:**
- Create: `package.json`
- Create: `vitest.config.js`
- Create: `logic.js`
- Create: `tests/logic.test.js`

**Interfaces:**
- Produces（`logic.js`，UMD：瀏覽器掛 `window.MPQLogic`，Node 用 `module.exports`）:
  - `expandPoints(text: string): string[]`
  - `findNonA3(text: string): string[]`
  - `detectSystem(takeoff: string): 'PCW' | 'JW' | 'PV'`
  - `buildQrText({ machineCode: string, takeoff: string, fc: string, si: string }): string`
  - `sanitizeFilename(name: string): string`
  - `buildItems({ machineCode: string, pointsText: string, fc: string, si: string }): Array<{ takeoff: string, system: string, qrText: string }>`
  - `DEFAULT_SETTINGS: { fc: '張先生(888888)', si: '許先生(8888)' }`

- [ ] **Step 1: 建立 `package.json` 與 `vitest.config.js`**

`package.json`：`"private": true`、scripts `"test": "vitest run"`、devDependencies `vitest`、`jsdom`、`@testing-library/dom`（用 `npm install -D vitest jsdom @testing-library/dom` 安裝）。
`vitest.config.js` 用 `defineConfig` 設 `test.environment: 'node'`（app 測試檔內用 `// @vitest-environment jsdom` 覆寫）。

- [ ] **Step 2: 寫失敗的單元測試 `tests/logic.test.js`**

必測案例（`const L = require('../logic.js')`）：
- `expandPoints('A3-2-PV(S)-L55-f-15-06\nA3-2-PCW(S)-L55-e-20-08\nA3-2-JW(S)-L55-e-15-01')`
  → `['A3-2-PV(S)-L55-f-15-06', 'A3-2-PCWS(S)-L55-e-20-08', 'A3-2-PCWR(S)-L55-e-20-08', 'A3-2-JW(S)-L55-e-15-01']`
- `expandPoints('  A3-2-PCW(S)-L55-e-20-08  \r\n\r\n')` → `['A3-2-PCWS(S)-L55-e-20-08', 'A3-2-PCWR(S)-L55-e-20-08']`
- `expandPoints('A3-2-PCWS(S)-L55-e-20-08\nA3-2-PCWR(S)-L55-e-20-02')` → 原樣兩筆（不重複展開）
- `findNonA3('A3-2-PV(S)\nabc\n  \nA3-2-JW(S)')` → `['abc']`
- `detectSystem('A3-2-PCWS(S)-L55-e-20-08')` → `'PCW'`；`'A3-2-JW(S)-L55-e-15-01'` → `'JW'`；`'A3-2-PV(S)-L55-f-15-06'` → `'PV'`
- `buildQrText({ machineCode: 'ABC12345678', takeoff: 'A3-2-PCWS(S)-L55-e-20-08', fc: '張先生(888888)', si: '許先生(8888)' })`
  → `'機台碼 ABC12345678\n系統:PCW--\nTake-off: A3-2-PCWS(S)-L55-e-20-08\nFC:張先生(888888) SI:許先生(8888)'`
- `sanitizeFilename('A3-2-PCWS(S)-L55-e-20-08')` → 原樣；`sanitizeFilename('a/b:c*d?e"f<g>h|i')` → `'a_b_c_d_e_f_g_h_i'`
- `buildItems(...)`：3 行輸入（含一個 PCW）→ 4 筆，順序與展開一致，每筆含正確 `takeoff` / `system` / `qrText`
- `DEFAULT_SETTINGS` 等於預設值

- [ ] **Step 3: 執行測試確認失敗**

Run: `npx vitest run tests/logic.test.js`
Expected: FAIL（找不到 `../logic.js`）

- [ ] **Step 4: 實作 `logic.js`**

展開規則：每行 trim、去空行；用 `/PCW(?![SR])/` 判斷是否展開，展開時 `line.replaceAll('PCW', 'PCWS')` 與 `'PCWR'`。
`detectSystem`：`includes('PCW')` → PCW、`includes('JW')` → JW、其餘 PV。
`buildQrText` 依上方固定格式。
`sanitizeFilename` 用 `/[\\/:*?"<>|]/g` 換 `_`。

- [ ] **Step 5: 執行測試確認通過**

Run: `npx vitest run tests/logic.test.js`
Expected: 全部 PASS

- [ ] **Step 6: Commit**

```bash
git init -b main
git add package.json package-lock.json vitest.config.js logic.js tests/logic.test.js docs
git commit -m "feat: add core QR point logic with unit tests"
```
（先建 `.gitignore`：`node_modules/`）

---

### Task 2: 頁面 UI、QR 繪製與元件測試

**Files:**
- Create: `index.html`、`styles.css`、`qr-render.js`、`app.js`、`vendor/qrcode.js`、`.gitignore`
- Create: `tests/app.test.js`

**Interfaces:**
- Consumes: `window.MPQLogic`（Task 1 的 `buildItems`、`findNonA3`、`sanitizeFilename`、`DEFAULT_SETTINGS`）
- Produces:
  - `qr-render.js`：`window.MPQQR = { renderDataUrl(text: string, cellSize = 8): string }`（用 `window.qrcode`）
  - `app.js`：綁定 DOM、讀寫 `localStorage['mpq-settings']`

DOM id 契約（`index.html`）：
`#fc-input`、`#si-input`、`#machine-code`、`#points-input`、`#generate-btn`、`#error-box`、`#results`
卡片：`<article class="qr-card" data-takeoff="...">` 內含 `.qr-system`（文字如 `PCW`）、`.qr-takeoff`、`img.qr-img`、`a.qr-download[download]`。錯誤時 `#error-box` 移除 `hidden` 並填入訊息，`#results` 清空。

- [ ] **Step 1: 下載 qrcode-generator 到 `vendor/qrcode.js`**

`curl.exe -L -o vendor/qrcode.js https://unpkg.com/qrcode-generator@1.4.4/qrcode.js`
確認檔案內有 `var qrcode = function` 且檔頭為 MIT license。

- [ ] **Step 2: 寫失敗的元件測試 `tests/app.test.js`**

檔頭 `// @vitest-environment jsdom`。載入真實 `index.html` 的 body 到 `document.body`，用 `window.eval` 或 `require` 載入 `logic.js`、`app.js`，並把 `window.MPQQR` 設成 stub `{ renderDataUrl: (t) => 'data:image/png;base64,STUB' }`（避免 jsdom 沒有 canvas `toDataURL`）。
必測：
1. 初始：`#fc-input` = `張先生(888888)`、`#si-input` = `許先生(8888)`
2. 改 FC/SI 並觸發 input 事件 → `localStorage['mpq-settings']` 存了新值；重新載入頁面後欄位回復新值
3. 機台碼空白按產生 → `#error-box` 可見且 `#results` 沒有卡片
4. 點位含非 A3（例 `B3-2-PV(S)`）→ `#error-box` 可見且訊息含該行、`#results` 沒有卡片
5. 輸入機台碼 `ABC12345678`、點位 3 行（含 `A3-2-PCW(S)-L55-e-20-08`）→ 產生 4 張 `.qr-card`；PCW 那兩張 system 為 `PCW`、takeoff 為 `A3-2-PCWS(S)-...` 與 `A3-2-PCWR(S)-...`；每張 `img.qr-img` src 為 stub、下載連結 `download` 為 `{takeoff}.png`
6. localStorage 存壞掉的 JSON → 載入不當機，FC/SI 回到預設

- [ ] **Step 3: 執行測試確認失敗**

Run: `npx vitest run tests/app.test.js`
Expected: FAIL

- [ ] **Step 4: 實作 `qr-render.js`、`index.html`、`styles.css`、`app.js`**

- `qr-render.js`：`qrcode(0, 'M')` → `addData(text)` → `make()`；canvas 尺寸 `(count + 8) * cellSize`，白底、黑模組、留白 4 模組，回傳 `canvas.toDataURL('image/png')`
- `index.html`：`<meta name="viewport" content="width=device-width, initial-scale=1">`；引入 DaisyUI CSS CDN（`https://cdn.jsdelivr.net/npm/daisyui@4.12.24/dist/full.min.css`）與 Tailwind Play CDN（`https://cdn.tailwindcss.com`），再依序引入 `styles.css`、`vendor/qrcode.js`、`logic.js`、`qr-render.js`、`app.js`
- 版面：行動優先、單欄；桌機結果卡片多欄 grid。標題「機台點位 QR 產生器」。設定區（FC/SI）可收合或獨立卡片。輸入卡片：機台碼、點位 textarea（placeholder 顯示範例四行）、主按鈕「產生 QR Code」。警告/錯誤框 amber 色。結果卡片：系統 badge、takeoff monospace、白底 QR 圖（尺寸約 220–260px、置中）、「下載 PNG」按鈕。不要 AI 味漸層/置中萬物
- `app.js`：載入時讀 `mpq-settings`（try/catch，失敗用 `DEFAULT_SETTINGS`）填入欄位；`input` 事件即存檔；點 `#generate-btn`：
  - 機台碼 trim 為空 → 錯誤「請輸入機台碼」
  - `findNonA3(pointsText)` 非空 → 錯誤「以下點位不是 A3 開頭，無法產生 QR Code：」＋列出各違規行
  - `expandPoints` 為空 → 錯誤「請輸入至少一個點位」
  - FC/SI 空白 → 用 `DEFAULT_SETTINGS` 的值
  - 成功 → 清空 `#error-box`、隱藏、渲染卡片（`textContent` 寫入，不拼 innerHTML 使用者資料）
- `#error-box` 初始有 `hidden` class

- [ ] **Step 5: 執行測試確認通過**

Run: `npx vitest run`
Expected: `logic.test.js` 與 `app.test.js` 全部 PASS

- [ ] **Step 6: Commit**

```bash
git add index.html styles.css qr-render.js app.js vendor/qrcode.js tests/app.test.js .gitignore
git commit -m "feat: add QR generator UI, renderer, and DOM tests"
```

---

### Task 3: 部署到 GitHub Pages

**Files:**
- Create: `網址.txt`

- [ ] **Step 1: 建 repo 並 push**

`gh repo create machine-point-qr --public --source . --remote origin --push`

- [ ] **Step 2: 開啟 GitHub Pages**

用 `gh api -X POST repos/jeff79213-baba/machine-point-qr/pages -f 'source[branch]=main' -f 'source[path]=/'`，再 `gh api repos/jeff79213-baba/machine-point-qr/pages` 確認 `status` 為 `built`（或輪詢到 `html_url` 可 200 回應）。

- [ ] **Step 3: 寫 `網址.txt` 並 commit push**

內容含 GitHub repo URL、GitHub Pages URL、本機路徑。

- [ ] **Step 4: 驗證線上頁面**

`curl -s -o /dev/null -w "%{http_code}" https://jeff79213-baba.github.io/machine-point-qr/` → `200`。
