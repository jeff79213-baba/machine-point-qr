# 機台點位 QR 產生器 — 設計文件

日期：2026-12-23
專案資料夾：`D:\Documents\firebase雲端資料夾\機台點位QR產生器`
Repo：`machine-point-qr`（public）

## 目的

現場人員輸入機台碼與多個點位，每個點位產生一顆 QR Code（內容為純文字），
可下載 PNG，並透過 Line 分享工具網址給同事使用。

## 非目標

- 無後端、無資料庫、無登入
- 不儲存產生過的 QR 紀錄
- 一次只處理一組機台碼

## 使用流程

1. 開啟網頁（GitHub Pages，手機優先）
2. 設定區可改 FC、SI（預設 `張先生(888888)`、`許先生(8888)`），
   自動存 localStorage（key：`mpq-settings`），下次打開還在
3. 輸入機台碼（例：`ABC12345678`）
4. 貼上點位（一行一個）
5. 按「產生 QR Code」
6. 每個展開後的點位顯示一張卡片：系統標籤、點位名稱、QR 圖、下載 PNG 按鈕

## 規則

- 點位展開
  - 以換行分割、trim、忽略空行
  - 若該行含 `PCW` 且 PCW 後面緊接的字元不是 `S` 也不是 `R`（例如 `A3-2-PCW(S)-...`）
    → 展開成兩筆：`PCW` 換成 `PCWS`、`PCW` 換成 `PCWR`
  - 否則照原樣一筆（已是 `PCWS` / `PCWR` 就一筆）
- **A3 限制**：點位開頭不是 `A3` → 顯示警告，列出不合格的行，且不產生任何 QR，
  直到使用者修正為止（QR 只限 A3 使用）
- 系統判定（展開後的 takeoff）：含 `PCW` → `PCW`、含 `JW` → `JW`、其餘 → `PV`
- QR 文字（四行、`\n` 分隔、結尾不加換行）：

  ```
  機台碼 {machineCode}
  系統:{system}--
  Take-off: {takeoff}
  FC:{fc} SI:{si}
  ```

- 驗證：機台碼空白 → 提示；無有效點位 → 提示；FC/SI 空白時退回預設值
- 下載檔名：`{takeoff}.png`，Windows 不允許的字元（`\ / : * ? " < > |`）換成 `_`

## 技術

- 純靜態檔：`index.html`、`logic.js`、`qr-render.js`、`app.js`、`styles.css`、
  `vendor/qrcode.js`（qrcode-generator 1.4.4，MIT，內嵌不靠 CDN）
- UI：Tailwind Play CDN + DaisyUI CDN，卡片式、行動優先
- QR：用 qrcode-generator 產生矩陣，自繪到 canvas 後 `toDataURL('image/png')`
- 顯示與下載共用同一份 PNG data URL
- 測試：Vitest + jsdom + @testing-library/dom
  - 單元：`tests/logic.test.js`
  - 元件：`tests/app.test.js`

## 部署

- GitHub repo `machine-point-qr`（public），main 分支根目錄開啟 GitHub Pages
- 網址：https://jeff79213-baba.github.io/machine-point-qr/
- 專案根目錄寫 `網址.txt`
