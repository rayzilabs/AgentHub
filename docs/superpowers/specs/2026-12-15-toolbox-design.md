# 官方工具箱設計

日期：2026-12-15
狀態：設計中，等待使用者核可

## 起因與目的

2026-12-14 有使用者（CH Sean）反映：他在專案裡請波動風險顧問寫一份深度報告，內容寫得很好，但本文只能在聊天回覆裡看，能下載的只有附圖，而且要一張一張下載。他希望能下載成 Word 檔，自己再修改。

我們在正式站實測過（ui-tester 名下的專案「Word 下載實測（波動顧問）」）：報告寫完後再說「做成 Word 檔給我下載」，顧問會自己 `pip install python-docx`、寫程式、把 docx 用 `deliver_file` 交付，兩張圖也會放進去。但它的指示裡沒有任何 Word 規則，這次是它自己決定這樣做的，不保證每次都會照做；而且排版是即興寫的，第五段還留下了「【偏空警戒】」（skill 明文禁止成品保留【】）。

Claude Code 有 Anthropic 官方的四個文件 skill：docx、pdf、pptx、xlsx，授權都是 Apache 2.0。使用者決定：

- 平台維護一個**官方工具箱**，裡面放平台挑過的 skill，**只由平台維護，不開放創作者上架**（不是第二個市集）。
- 第一批就是這四個文件 skill 的**改版**，四個都要放，不先做一半。
- 改版和 Claude Code 原版的差別，另外寫成一份 md 存在 repo 裡，留給以後看。
- 創作者建顧問或編輯顧問時，可以勾選要帶哪幾個。
- 波動風險顧問引入 docx。

## 目標

- 創作者在顧問編輯頁勾選工具箱 skill 後，顧問執行時就有這些 skill，用法跟創作者自己上傳的 skill 一樣（`load_skill`）。
- 平台改進工具箱的 skill 後，所有勾選它的顧問下一次執行就自動用新版，創作者不用重新上架。
- 四個 skill 需要的工具（LibreOffice、pandoc、Poppler、中文字型、Python 與 npm 套件）在沙盒裡已預先裝好，顧問不用臨時安裝。
- 波動風險顧問被要求 Word 時，穩定地產出 docx：內容與原本的回覆一致、圖放進去、用 `deliver_file` 交付。
- Sean 現有的專案不用重加顧問，也能拿到 docx。

## 不做的事

- 不開放創作者上架自己的 skill 到工具箱，也不做分潤或審核流程。
- 平台不加「把任何一則回覆下載成 Word」的按鈕。那屬於「匯出對話」，使用者 10/30 定過那是另一個功能。
- 不自動替所有顧問勾選工具箱 skill。要不要用由創作者決定；這次只替波動風險顧問勾選 docx。
- 不改變顧問自己 skill 的現行行為（建立專案時複製一份，詳見「背景」）。

## 反面目標（技術上做得到，但不能接受的結果）

- 工具箱 skill 跟創作者自己的 skill 同名，結果顧問載入錯的那個。
- 顧問能改寫工具箱的檔案（例如 A 顧問改壞 docx skill，影響 B 顧問）。
- runtime 因為工具箱而多拿到讀取其他專案資料的權限。
- 裝 LibreOffice 之後，沙盒在一般對話中記憶體不夠、被系統砍掉。
- skill 裡留著 Claude 專屬的指示（例如叫它改用 claude.ai 的線上文件），讓顧問做出平台沒有的動作。

## 背景：現在 skill 怎麼運作

- 創作者在編輯頁（`components/template-editor.tsx`）上傳 skill zip。`lib/services/templates.ts` 的 `processSkillsUpload` 用 `parseSkillsZip` 解析出 `skills`（每個是 `SkillMeta`：`name`、`description`、`path`），檢查 `requirements.txt`，把 zip 存到 Storage `skills/<範本 id>/<sha256>.zip`，然後寫進 `agent_templates.skills_zip_path`、`skills`。
- 顧問加進專案時，`hire_agent` 把範本的 `system_prompt`、`skills_zip_path`、`skills`、`mcp_servers` **複製**到 `agent_instances`。之後創作者重新上架，只會更新範本，**已經在用的專案不會跟著變**（`agent_instances` 沒有任何地方會被更新）。
- runtime 每次 run 前用 `project-store.ts` 的 `loadInstances` 讀 `agent_instances`（另外 join `agent_templates(creator_id)`），`sync.ts` 的 `syncSkills` 依 `skills_zip_path` 下載 zip，解壓到 `skillsDir`（`<AGENTS_ROOT 的上一層>/skills/<實例 id>`，顧問只能讀）。zip 路徑沒變就跳過（`.zip-path` 記號檔）。
- 顧問用 `tools/skill.ts` 的 `load_skill` 依名稱找 `SkillMeta`，讀 `path.join(skillsDir, skill.path, 'SKILL.md')`，替換 `${CLAUDE_SKILL_DIR}`，並告訴模型「這個 skill 的資料夾：…（SKILL.md 裡的相對路徑都以這裡為準）」。
- runtime 的資料庫權限（`docs/security-model.md` 第 4 節）：`agent_templates` 只能讀 `creator_id`，而且只限自己專案租用的範本；Storage 的 `skills` bucket 只能讀自己專案顧問的 `skills_zip_path`（policy `runtime_read_skills`）。
- 每個專案一台 E2B 沙盒，會一直保留（暫停後再喚醒）。範本 `agenthub-runtime` 由 `apps/web/scripts/e2b-templates.ts` 建，目前預裝 Node 22、python3／pip／numpy／pandas、go、java、ruby；**既有沙盒不會自動換成新範本**。runtime 更新用 `scripts/redeploy-runtime.ts` 逐台處理。
- 金融顧問由金融 repo 的 `scripts/publish_agents.py` 上架：讀 `agents/<顧問>/agent.json` 的 `FIELDS`（`name`、`category`、`domain`、`description`、`system_prompt`、`mcp_servers`），呼叫平台的範本 API。

## 做法

考慮過三種「工具箱 skill 放在哪、怎麼送進沙盒」：

1. **跟顧問自己的 skill 走同一條路（採用）**：四個改版的原稿放在 repo 的 `toolbox/`，用腳本打包上傳到 Storage；runtime 照現在下載 skill zip 的方式，把勾選的工具箱 skill 一起下載。改 skill 內容只要重新上傳，下次 run 自動生效，不用動沙盒，也不用重新部署 runtime；下載、解壓、防路徑穿越都是現成的。代價是要多一張表記「現在的版本在 Storage 哪裡」。
2. 跟 runtime 一起部署進沙盒：不碰資料庫，但 skill 改一個字也要對所有沙盒重新部署 runtime（之前踩過撞到 10 台上限），docx 的格式驗證檔（XSD）一大包也會讓每次部署變重。
3. 上架時直接複製進顧問的 zip：平台幾乎不用改，但平台修好的 skill，已上架的顧問拿不到，違背「工具箱由平台維護」的用意。

使用者 2026-12-15 選了第 1 種。

## 設計

### 1. repo 裡的工具箱原稿

```text
toolbox/
  toolbox.json                 # 工具箱清單：名稱、中文標題、中文簡介（給編輯頁與介紹頁）
  與-Claude-Code-的差異.md      # 改版說明，留給以後看（不打包進 zip）
  docx/  pdf/  pptx/  xlsx/    # 每個資料夾就是一個 skill：SKILL.md、LICENSE.txt、scripts/…
```

- 來源：本機 Claude Code 同步下來的 Anthropic skill（`~/.claude/skills/synced/…/{docx,pdf,pptx,xlsx}`；manifest 的 `updatedAt`：docx、pptx、xlsx 2026-12-05，pdf 2026-12-01）。差異 md 要記下來源與這個日期，以後要對照上游新版時才知道從哪一版改的。
- 授權：2026-12-15 已逐一確認 docx、pdf、pptx、xlsx 四個資料夾附的 `LICENSE.txt` 都是 Apache 2.0，可以改作與散布，條件是下面兩點。每個資料夾保留原本的 `LICENSE.txt`（打包進 zip、隨 skill 進沙盒）；**改過的檔案開頭要加一行註明「本檔由 AgentHub 修改，原始版本來自 Anthropic」**（Apache 2.0 第 4(b) 條要求）。`toolbox.json` 與差異 md 是我們自己寫的。
- `toolbox.json` 範例：

  ```json
  [
    { "name": "docx", "title": "Word 文件", "summary": "產生、編輯、讀取 Word（.docx）檔，可放圖片、表格、追蹤修訂。" },
    { "name": "pdf",  "title": "PDF",      "summary": "…" },
    { "name": "pptx", "title": "PowerPoint 簡報", "summary": "…" },
    { "name": "xlsx", "title": "Excel 試算表",    "summary": "…" }
  ]
  ```

### 2. 改版要改什麼（每一處都記進差異 md）

- **刪掉 Claude 專屬的段落**：例如 docx 開頭「這個 session 有 Claude 自己的 Docs 時改用它」、pptx 的「有 slide-deck artifact 時改用它」。AgentHub 沒有這些東西。
- **交付方式**：成品寫在顧問自己的工作目錄，完成後一定用 `deliver_file` 交付（使用者才看得到下載按鈕），並說明 `folder` 的用法。原版沒有這一步。
- **路徑**：skill 資料夾是唯讀的。所有會寫檔的腳本（例如 LibreOffice 的設定檔、轉檔輸出、暫存檔）要寫到工作目錄或 `/tmp`，不能寫進 skill 資料夾。`scripts/office/soffice.py` 的沙盒設定要實測過能在顧問帳號下跑。
- **預裝說明對齊我們的沙盒**：原版寫「`docx` 已預裝，require 失敗才 `npm install`」，我們會真的預裝，這句保留；沒預裝的東西（例如 `pdftk`）就刪掉或註明「沒有」。
- **把已有的回覆轉成檔案**（docx 為主，pdf、pptx 同理）：加一段通用規則。使用者要把前面的回覆做成檔案時，內容照原文，不重寫、不增刪數字；回覆裡提到的已交付圖片要放進去；成品不留模板符號（例如【】）。這段放在工具箱裡，所以既有專案也會立刻拿到（見第 8 節的說明）。（我決定）
- **中文字型**（我決定）：Word、PowerPoint、Excel 檔裡寫的東亞字型名稱用「微軟正黑體」（`Microsoft JhengHei`），使用者在 Windows 或 Mac 的 Office 打開時看到的就是它。沙盒裡沒有這個字型，用 fontconfig 把它對應到 Noto Sans CJK TC，LibreOffice 轉檔檢查時才不會變方塊。PDF 是直接畫出來的，reportlab 要先註冊 Noto Sans CJK TC 並把字型嵌進檔案。
- **description（給模型看的觸發說明）**：保留原文的觸發條件，加上中文的觸發詞（例如「Word 檔」「簡報」「試算表」「PDF」），讓中文提問也會觸發。
- 其他原文內容（API 的坑、驗證流程、版面原則）保留，不翻譯。

### 3. 資料庫

新 migration：

- `public.toolbox_skills`：`name text primary key`、`title text`、`summary text`、`skills jsonb`（這個 skill zip 解析出的 `SkillMeta`，跟範本的 `skills` 同格式，只會有一筆）、`zip_path text not null`、`updated_at timestamptz`。RLS 開、沒有 policy（照全站慣例，web 用 `adminDb()` 讀）。
- `agent_templates.toolbox text[] not null default '{}'`：勾選的工具箱 skill 名稱。
- runtime 的權限（先改 `docs/security-model.md` 第 4 節，再寫 migration，並在 `supabase/tests/runtime_access.sql` 加斷言）：
  - `agent_templates` 多讀 `toolbox` 欄位（仍只限自己專案租用的範本）。
  - `toolbox_skills` 可讀 `name`、`skills`、`zip_path`。內容是平台公開的官方 skill，不含任何使用者資料。
  - Storage `skills` bucket 多一條 policy：可讀 `name in (select zip_path from toolbox_skills)`。

**工具箱的勾選不複製進 `agent_instances`**，runtime 每次 run 透過 `template_id` 讀範本的 `toolbox`。理由：工具箱的目的就是「平台改了、大家立刻用新版」；而且這樣 Sean 現有的專案在波動顧問勾選 docx 後就會生效，不用重加顧問。這跟顧問自己的 skill（建立時複製）行為不同，是刻意的，要寫進 security-model 與 CLAUDE.md 的說明。

### 4. 上傳工具箱：`apps/web/scripts/publish-toolbox.ts`

- 讀 `toolbox/toolbox.json`，對每個 skill：把 `toolbox/<name>/` 打包成 zip（不含差異 md），用現有的 `parseSkillsZip` 解析並驗證（必須剛好解析出一個 skill，名稱等於資料夾名稱），算 sha256，上傳到 Storage `skills/toolbox/<name>/<sha256>.zip`，再 upsert `toolbox_skills`。
- 內容沒變（sha 相同）就跳過。舊版 zip 先保留（正在跑的 run 可能還在下載），清理方式交給實作決定。
- 營運指令寫進 CLAUDE.md 的部署表：「改了 `toolbox/` → `pnpm exec tsx scripts/publish-toolbox.ts`」。

### 5. web

- `lib/schemas.ts`：範本建立與更新接受 `toolbox: string[]`（去重、最多 4 個）。
- `lib/services/templates.ts`：
  - 存檔時檢查每個名稱都在 `toolbox_skills` 裡。
  - 檢查**同名衝突**：勾選的工具箱 skill 不能跟這位顧問自己上傳的 skill 同名；上傳新的 skill zip 時也要反過來檢查。衝突就回 400，訊息說明是哪個名稱、怎麼處理（改自己 skill 的名稱或取消勾選）。
  - 公開的範本資料（介紹頁）把工具箱 skill 接在 `skills` 後面，用 `toolbox.json` 的中文標題與簡介，讓「這位顧問會的事」直接列出來，**不必改 `app/templates/[id]/page.tsx`**（那個檔目前歸 PWA 那邊的 session）。要不要在畫面上標「官方工具箱」等 PWA 合併後再說。
- `components/template-editor.tsx`：skill 上傳區旁邊加一個「官方工具箱」勾選區，列出 `toolbox_skills` 的中文標題與簡介，勾了就存進 `toolbox`。

### 6. runtime

- `project-store.ts`：`loadInstances` 的 join 多讀 `template:agent_templates(creator_id, toolbox)`；再讀一次 `toolbox_skills`（只讀用得到的名稱）。
- 每個實例的 skill 清單 = 顧問自己的 `skills` ＋ 勾選的工具箱 skill。工具箱 skill 要標記來源，讓 `load_skill` 去工具箱的資料夾讀，而不是 `skillsDir`。
- **同名時以顧問自己的 skill 為準**（我決定）：存檔時會擋同名，但既有實例的 `skills` 是加進專案當時的副本，可能跟後來勾選的工具箱 skill 同名。這時略過那個工具箱 skill，並用 `data-warning` 在對話裡提醒一次「工具箱的 X 跟顧問自己的 skill 同名，已略過」。上線前先查正式站有沒有範本或實例已經有 `docx`、`pdf`、`pptx`、`xlsx` 這四個名稱的 skill。
- `sync.ts`：新增工具箱同步，把用得到的工具箱 zip 解壓到**每台沙盒共用的一個唯讀資料夾**（例如 `<AGENTS_ROOT 的上一層>/toolbox/<name>`），用跟 `syncSkills` 一樣的記號檔判斷要不要重新下載、一樣的防路徑穿越檢查。權限設定跟 `skills/` 一樣：所有顧問帳號都能讀，誰都不能寫。
- `requirements.ts` 不處理工具箱 skill（相依套件已經裝在沙盒裡）。
- 改完要發布 runtime 並跑 `redeploy-runtime.ts`。

### 7. 沙盒裡的相依套件

在 `e2b-templates.ts` 的 `agenthub-runtime` 範本加上：

- apt（`--no-install-recommends`）：LibreOffice（writer、calc、impress）、pandoc、poppler-utils、qpdf、fonts-noto-cjk。
- pip（全域，跟現在的 numpy、pandas 一樣）：python-docx、python-pptx、openpyxl、pypdf、pdfplumber、pypdfium2、reportlab、pdf2image、markitdown、Pillow、defusedxml、lxml。
- npm（全域，所有帳號 `require` 得到）：docx、pptxgenjs、react、react-dom、react-icons、sharp。
- 不裝 OCR（tesseract）：檔案很大，目前沒有需求。pdf skill 裡的 OCR 段落要註明「沙盒沒有 OCR」。

既有沙盒不會換範本，所以另外寫一支 `apps/web/scripts/install-toolbox-deps.ts`：仿照 `redeploy-runtime.ts`，逐台用 root 安裝同一份清單（兩邊共用同一份安裝指令，不要寫兩份），處理完一樣用 `sleepSoon` 讓沙盒暫停，避免撞到同時 10 台的上限。

`probe-sandbox.ts` 加檢查：以顧問帳號執行 `soffice --headless --convert-to pdf`、`python -c "import docx, pptx, openpyxl, pypdf, pdfplumber, reportlab"`、`node -e "require('docx'); require('pptxgenjs')"`，並量 LibreOffice 轉檔時的記憶體用量。

### 7.5 「金融科技展 Demo」專案

Demo 專案的機器要保持運作（CLAUDE.md「不要碰」）。`install-toolbox-deps.ts` 處理它時只裝套件、不重建機器；跑完要確認 Demo 還能正常對話。

### 8. 波動風險顧問（金融 repo）

- `scripts/publish_agents.py` 的 `FIELDS` 加 `toolbox`；`agents/volatility/agent.json` 加 `"toolbox": ["docx"]`。
- `agents/volatility/skills/vix-commentary/SKILL.md` 加一段「使用者要 Word 時」：載入 `docx` skill；內容**照原本的回覆**，不要重寫或增刪數字；圖用 `vix__chart` 重新取得後放進去；一樣不保留【】；用 `deliver_file` 交付到同一個 `波動率/<日期>` 資料夾。
- 重新上架波動風險顧問。
- **既有專案的限制**：`vix-commentary/SKILL.md` 與 `system_prompt` 在顧問加進專案時就複製了，重新上架不會更新既有專案（包括 Sean 的專案與 ba67f33c）。所以既有專案拿得到工具箱的 docx（即時讀取），但拿不到這段波動顧問專屬的規則；它們靠第 2 節放在 docx 裡的通用規則（照原文、放圖、不留【】）。「重新上架不會更新既有專案」本身是另一個問題，不在這次範圍。

## 驗收

- 單元測試：templates service（存檔、驗證、同名衝突、公開資料合併）、runtime（實例 skill 清單合併、工具箱同步、`load_skill` 讀到工具箱資料夾、路徑穿越）、publish-toolbox 的打包與驗證。
- pgTAP：runtime 讀得到自己專案範本的 `toolbox`、讀得到 `toolbox_skills`、讀得到工具箱 zip；讀不到別人專案的範本、讀不到別人的 skill zip。
- `probe-sandbox.ts` 在暫時機器上通過第 7 節的檢查。
- 正式站：
  1. 用 ui-tester 開新專案，加波動風險顧問，請它寫深度報告，再請它做成 Word。檢查 docx 內容與回覆逐字對得上、有兩張圖、沒有【】、有下載按鈕。
  2. 在既有的測試專案「Word 下載實測（波動顧問）」（ba67f33c）不重加顧問，重做一次第 1 點，確認既有專案也拿得到 docx，而且靠 docx 的通用規則做到同樣的檢查項目。
  3. 四個 skill 各用一位勾選了它的測試顧問做一次最小的產出（Word、PDF、簡報、試算表各一份，含中文），確認在沙盒裡跑得完、中文不是方塊、`deliver_file` 交付成功。
- 驗收紀錄寫在 `docs/superpowers/reports/`。

## 留給實作決定

- `SkillMeta` 怎麼標記「工具箱來源」（加欄位，或另外傳一份清單給 `load_skill`）。
- 工具箱共用資料夾的實際路徑與權限設定方式（要跟 `skills/` 的佈建方式一致）。
- 舊版工具箱 zip 的清理時機。
- 四個 skill 的具體改寫內容（照第 2 節的原則，逐項記進差異 md）。
- 編輯頁勾選區的版面。
