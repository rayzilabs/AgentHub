# 加到主畫面（PWA 全螢幕）與手機細節 設計

日期：2026-12-14　分支：`feat/pwa`

## 目的

有人會用手機開 AgentHub，也有人會把它加到主畫面。加到主畫面後要有自己的圖示和名稱，點開是像 App 一樣的全螢幕（使用者選定）。

## 現況

- 手機排版已經有了：390px 寬下市集、我的專案、雲端、組織、創作者、登入都沒有超出寬度；專案頁對話、卡片、圖片會縮，輸入框黏在底部且已處理底部安全區域（`components/workspace/chat.tsx`）。
- 沒有主畫面設定：`app/favicon.ico` 是 Next.js 預設圖示；沒有 manifest、沒有 apple-touch-icon。
- `layout.tsx` 的 `themeColor` 固定 `#f5f5f7`，深色模式（`<html data-theme="dark">`，由切換按鈕與 localStorage 控制，不看系統設定）時狀態列仍是淺色。
- 內頁（專案、顧問詳細、創作者編輯、組織）沒有返回上一層的連結；全螢幕模式下 iPhone 沒有上一頁按鈕，會卡住。

## 目標

1. 加到主畫面後顯示 AgentHub 的 hub 圖示與名稱「AgentHub」，點開為全螢幕（`display: standalone`）。
2. 全螢幕下每個內頁都能回到上一層。
3. 狀態列顏色跟著淺／深色模式。
4. 瀏海與底部橫條不擋內容。
5. 顧問回覆裡的外部連結離開 App 開，看完切回來對話還在。
6. 順手修：Windows 上導覽列的橫向捲軸；寬表格可橫滑但沒有提示。

## 不做

- 底部分頁列（方案 B，已列待辦）。
- 離線使用、Service Worker、推播通知。沒網路時顯示系統錯誤頁即可。
- 「安裝 App」提示按鈕。
- 不加新相依套件（和另一個 session 並行，避免同時改 `pnpm-lock.yaml`）。
- 不改 `components/workspace/` 底下的檔案（協調分給另一個 session）。

## 做法比較

- **A. 保留頂部導覽＋內頁「‹ 上一層」返回連結**（使用者選定）：改動小，不跟專案頁底部輸入框搶位置；返回連結在一般瀏覽器開分享連結時也有用。
- **B. 手機改底部分頁列**：最像原生 App，但專案頁要藏分頁列，工作量約兩倍。列為待辦。
- 只在全螢幕模式才顯示返回按鈕：不採用。要在瀏覽器端判斷模式，伺服器端渲染會閃一下；而且一般瀏覽器也用得到。

## 設計

### 圖示與 manifest（我決定）

- 來源：團隊 LOGO 的方形 hub 圖示（`清大創業車庫申請/團隊LOGO/logo.html`，深青綠 `#0a6c66` 底＋白色節點）。用本機 headless Chrome 把 SVG 輸出成 PNG，不加套件。原始 SVG 放進 repo（`apps/web/app/icon.svg` 或 `public/`），之後要改圖可以重產。
- 產出：`favicon.ico`（16／32／48）、`icon.svg`（瀏覽器分頁）、`apple-icon.png` 180×180（iPhone，滿版不透明，iOS 自己切圓角）、manifest 用 192、512，以及 512 maskable（圖案縮在中間安全區域內，Android 切成圓形也不會切到節點）。
- `app/manifest.ts`：`name`／`short_name` 都是「AgentHub」，`start_url: '/'`，`display: 'standalone'`，`background_color` 與 `theme_color` 用淺色底 `#f5f5f7`，`lang: 'zh-Hant-TW'`。
- `layout.tsx` metadata 加 `appleWebApp: { capable: true, title: 'AgentHub', statusBarStyle: 'default' }`。

### 狀態列顏色（我決定）

- `themeColor` 維持淺色預設；`ThemeToggle` 切換時同步改 `<meta name="theme-color">`，layout 的 inline script 在載入時也依 localStorage 設定一次。深色用 `#000000`（`--color-paper` 深色值）。
- 限制：Android 會跟著切換；iOS 全螢幕的狀態列只看 `apple-mobile-web-app-status-bar-style`，選 `default` 時跟手機系統的深淺色走、不跟 App 內切換（改用 `black-translucent` 會讓淺色模式的狀態列白字看不見）。

### 安全區域（我決定）

- `viewport` 加 `viewportFit: 'cover'`。
- 導覽列加上 `padding-top: env(safe-area-inset-top)`，左右用 `max(1rem, env(safe-area-inset-left/right))`。
- 主要內容底部留 `env(safe-area-inset-bottom)`；專案頁輸入框已處理，不動。

### 返回連結

| 頁面 | 返回到 |
| --- | --- |
| `/projects/[id]` | ‹ 我的專案（`/projects`） |
| `/templates/[id]` | ‹ 市集（`/`） |
| `/creator/[id]` | ‹ 我上架的 agent（`/creator`） |
| `/orgs/[id]` | ‹ 組織（`/orgs`） |

- 共用一個小元件 `components/back-link.tsx`，固定連到上一層（不用瀏覽器歷史，從分享連結直接進來也能用）。
- 各頁只在 `page.tsx` 加一行，不改 `components/workspace/`。所有寬度都顯示。

### 外部連結（我決定）

- `components/markdown.tsx` 的 `a`：站外網址加 `target="_blank" rel="noopener noreferrer"`；站內連結不變。

### 順手修（我決定）

- 導覽列的橫向連結列隱藏捲軸（仍可滑）。
- Markdown 表格外框可橫滑時，右側加淡出提示（純 CSS）。

## 驗收

- 單元測試：manifest 內容、外部連結判斷、返回連結渲染。
- 本機 `pnpm build` 通過；Lighthouse／Chrome DevTools 的 Application 面板認得 manifest 與圖示。
- 正式站上線後，在 390px 視窗與 `display-mode: standalone` 模擬下截圖檢查四個內頁、深色模式狀態列。真機（iPhone／Android）加到主畫面請使用者幫忙確認一次。

## 交給實作者

- 返回連結的確切位置與樣式（配合各頁現有 header 留白）。
- 圖示 PNG 輸出腳本放哪（建議 `apps/web/scripts/`）。
