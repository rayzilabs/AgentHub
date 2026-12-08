# 交易對象查核顧問 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 上架第 6 位非金融顧問「交易對象查核顧問」：6 個台灣化 skill、擴充代管 `taiwan-company`、新建代管 `taiwan-counterparty`。

**Architecture:** 顧問內容放 `apps/web/demo/business-agents/counterparty/`，由既有的 `loadDemoAgents`／`seed-business-agents.ts` 上架（腳本不改）。MCP 都是 Python 標準函式庫＋`mcp==2.3.0` 的平台代管套件，照 `taiwan-company` 的寫法（`server.py` 只放工具與平台通行證驗證，資料來源各一個模組，網路呼叫可替換以便離線測試）。

**Tech Stack:** Python 3.11（代管機器）、mcp 2.3.0、pyjwt；Vitest（TS 測試）；Markdown skill。

**Spec:** `docs/superpowers/reports/2026-12-08-counterparty-dd-advisor-research.md`（第三節推薦清單、第四節使用者決定）與 Jira KAN-33。

## Global Constraints

- 不改 `apps/web/scripts/seed-business-agents.ts`、`lib/demo.ts`；不改平台功能。
- `description` 結尾「（示範內容，正式版本將由執業專業人士提供）」；`system_prompt` 含「以下為一般性分析，不構成正式法律、財務或授信意見」。
- 每個 SKILL.md 開頭讀專案記憶 `dd-playbook`、結尾有「## 來源」並寫「已翻譯並改寫為台灣情境」；references 都有「資料截至 2026-12-08」。
- 資料來源只用政府官方 API／開放資料或我們代管的 MCP；擋程式的網站（工程會、財政部欠稅、findbiz、勞動部查詢網站、環境部查詢平台）不繞過，只附網址。不改 User-Agent 規避限制；代管 MCP 的 UA 一律含 `agenthub`。
- 不對自然人做身家調查：不用人名當查詢條件（不用經濟部「公司負責人資料查詢」、不用代表人姓名查判決）；負責人姓名只用來比對是不是同一家公司。
- 不做信用評分；報告只寫證據狀態，不寫「可以往來」。
- 環境部金鑰放代管金鑰 `MOENV_API_KEY`；沒設定時只有 `check_environmental_penalties` 回「尚未設定環境部金鑰」＋官方查詢網址。
- 介面字串、錯誤訊息、註解用繁體中文。
- 跑 vitest 前拿 `D:/orca/workspaces/eric-agenthub/.cloud-test-lock`（先看 `.cloud-test-next`）；E2B 同時只開一台、metadata `app=agenthub`、用完刪；不開 `pnpm dev`。

## Review Focus

1. 勞動部名單同名：查「大同」會命中上百家 → 工具要回比對依據（完全同名／包含）與負責人是否和商工登記代表人相符，筆數上限並註明總筆數。測試：`test_labor_match_basis`、`test_labor_limit_reports_total`。
2. 勞動部檔案下載失敗或下載到一半：不能留下壞快取，舊快取要繼續用並註明資料日期。測試：`test_failed_refresh_keeps_old_cache`。
3. 稅籍 404 被誤讀成「已歇業」→ 回 `found: false` 加說明「不在財政部營業中稅籍資料」。測試：`test_tax_404_is_not_closed`。
4. 會計顧問依賴的 `lookup_ubn`、`search_companies(keyword)` 行為不能變：預設仍只找核准設立。測試：`test_search_default_only_active`、`test_lookup_ubn_output_unchanged`。
5. 環境部金鑰沒設定、金鑰錯誤（API 回「api_key 不存在」）、API 維護（503）都要回可讀訊息與官方網址，不影響同一台 MCP 的其他工具。測試：`test_env_without_key`、`test_env_bad_key`、`test_env_maintenance`。

---

### Task 1: 擴充 `taiwan-company`（董監事、稅籍、含已解散公司）

**Files:**
- Modify: `apps/web/demo/hosted-mcp/taiwan-company/gcis.py`、`server.py`、`README.md`
- Create: `apps/web/demo/hosted-mcp/taiwan-company/fia.py`
- Test: `apps/web/demo/hosted-mcp/taiwan-company/tests/test_gcis.py`、`tests/test_fia.py`、`tests/test_server.py`

**Interfaces:**
- Produces（MCP 工具，給顧問用；runtime 名稱 `taiwan_company__<工具>`）：
  - `lookup_ubn(ubn)`：不變。
  - `search_companies(keyword, include_inactive=False)`：`include_inactive=True` 時不帶狀態條件（API 允許只用 `Company_Name like`；若 API 要求狀態，改為逐一查 01～06 合併），每筆附 `status`。
  - `get_directors(ubn) -> {"ubn","found","directors":[{"title","name","juristic_person","shares"}],"source_url","legal_basis":"公司法第 393 條第 2 項","note"}`：董監事資料集 `4E5F7653-1B91-4DDC-99D5-468530FAE396`，`$filter=Business_Accounting_NO eq <ubn>`。
  - `lookup_tax_registration(ubn) -> {"ubn","found",…,"uses_invoice": bool|None,"source_url","note"}`：`https://eip.fia.gov.tw/OAI/api/businessRegistration/<ubn>`；200 時回 `name`、`address`、`organization`、`setup_date`（西元）、`capital`、`industry`（代碼＋名稱，最多 4 個）、`uses_invoice`、`headquarters_ubn`；404 時 `found: False` 與 note「不在財政部營業中稅籍資料（可能停業、歇業、非營業中或從未設籍），不代表已歇業」。
  - `fia.fetch(ubn) -> dict | None`（404 回 None，其他錯誤丟 `fia.FiaError`）。

- [ ] **Step 1: 寫失敗的測試**：`test_fia.py` 的 `test_tax_found_maps_fields`（用 22099131 實測回應當假資料，`uses_invoice is True`、`setup_date == "1987-03-21"`）、`test_tax_404_is_not_closed`、`test_tax_bad_checksum_skips_api`；`test_gcis.py` 的 `test_directors_maps_fields`、`test_search_default_only_active`（filter 含 `Company_Status eq 01`）、`test_search_include_inactive`、`test_lookup_ubn_output_unchanged`（現有假資料的完整輸出 dict 不變）；`test_server.py` 的工具清單改為 4 個、新工具 API 失敗是可讀 `ToolError`。
- [ ] **Step 2: 跑測試確認失敗**：`~/.venvs/taiwan-company/Scripts/python -m unittest discover -s tests`（在套件目錄），新測試 FAIL。
- [ ] **Step 3: 實作** `fia.py`（同 `gcis.py` 的 SSL 與錯誤處理）、`gcis.get_directors`、`gcis.search_companies(keyword, api=fetch, include_inactive=False)`，`server.py` 加兩個工具；docstring 寫使用時機。README 工具表、資料來源與「會計顧問的版本」段落更新。
- [ ] **Step 4: 跑測試確認通過**（同 Step 2 指令，全部 PASS）。
- [ ] **Step 5: Commit** `feat: 統編查詢 MCP 加上董監事、財政部稅籍與已解散公司搜尋`

### Task 2: 新建 `taiwan-counterparty`（勞動部、環境部、金管會）

**Files:**
- Create: `apps/web/demo/hosted-mcp/taiwan-counterparty/{mcp.json,requirements.txt,LICENSE,README.md,server.py,mol.py,moenv.py,fsc.py,http.py}`
- Test: `apps/web/demo/hosted-mcp/taiwan-counterparty/tests/{test_mol.py,test_moenv.py,test_fsc.py,test_server.py}`

**Interfaces:**
- Consumes：平台注入 `AGENTHUB_MCP_URL`、`AGENTHUB_PLATFORM_URL`、選配 `MOENV_API_KEY`；`server.py` 的 `PlatformAuth`／`verify` 照抄 `taiwan-company`。
- Produces（runtime 名稱 `taiwan_counterparty__<工具>`）：
  - `check_labor_violations(name, representative="", limit=30)`：7 份勞動部 CSV（代號：勞基法 `A17000000J-030225-svj`、性平法 `030226-sop`、勞退 `030227-POn`、就服法 `030228-p2G`、職災保險 `030471-WCv`、中高齡 `030472-56W`（Big5）、工會法 `030542-tEK`；網址 `https://apiservice.mol.gov.tw/OdService/download/<代號>`）。回 `{"name","total","returned","records":[{"law","authority","announce_date","decision_date","doc_no","unit","unit_name","unit_representative","article","content","amount","note","match":"完全同名"|"名稱包含","representative_match":True|False|None}],"data_as_of":{法名: ISO 時間},"queried_at","sources","coverage","failed_sources"}`。名稱至少 2 字；先排完全同名再排包含，日期新到舊。
  - `mol.LaborStore(cache_dir, fetch, now)`：檔案快取在 `cache_dir/<代號>.csv`，超過 24 小時才重新下載；下載先寫 `.part` 再 `os.replace`；下載失敗保留舊檔並列入 `failed_sources`，沒有舊檔的那份列入 `failed_sources` 而其他照查。查詢逐行掃描檔案（不整份載入記憶體）。
  - `check_environmental_penalties(ubn, limit=30)`：`https://data.moenv.gov.tw/api/v2/ems_p_46?api_key=<金鑰>&format=JSON&limit=<n>&filters=ban,EQ,<ubn>&sort=penalty_date desc`。沒金鑰回 `{"available": False,"note":"尚未設定環境部金鑰（MOENV_API_KEY）…","verify_url":"https://prtr.moenv.gov.tw/"}`（不是錯誤）；回應的 records 對應中文欄位（裁處書字號、違反法令、裁處金額、裁處日期、是否訴願、罰鍰是否繳清、情節重大、改善完妥與否、違反事實）。金鑰錯誤（回 `api_key 不存在`）、維護（503）、連不上 → `ToolError` 可讀訊息＋官方網址。實際回應格式以金鑰設定後的實測為準，先依 data.gov.tw 34101 欄位說明寫解析並在 README 註明。
  - `check_fsc_penalties(keyword)`：上市 `https://mopsfin.twse.com.tw/opendata/t187ap22_L.csv`、上櫃 `..._O.csv`，用股票代號或公司簡稱比對，回 `{"records":[{"market","date","stock_code","company","reason","law","penalty"}],"coverage":"只涵蓋上市櫃公司近期由證期局裁罰的案件","sources"}`。
  - `http.get(url, timeout) -> bytes`：UA `agenthub-taiwan-counterparty/1.0`，同 `taiwan-company` 的 SSL 設定，錯誤丟 `http.SourceError`。

- [ ] **Step 1: 寫失敗的測試**：`test_mol.py` 的 `test_parse_unit_and_representative`（`臺豪鋼鐵股份有限公司(Chen Hao)` → 名稱、負責人；`陳詩茹即泰子企業行` 不拆）、`test_labor_match_basis`、`test_labor_limit_reports_total`、`test_cache_reused_within_24h`、`test_failed_refresh_keeps_old_cache`、`test_missing_source_listed_others_searched`、`test_big5_file`、`test_name_too_short`；`test_moenv.py` 的 `test_env_without_key`、`test_env_bad_key`、`test_env_maintenance`、`test_env_maps_records`、`test_env_bad_ubn`；`test_fsc.py` 的 `test_fsc_match_by_code_and_name`；`test_server.py` 的工具清單 3 個、沒金鑰時其他工具照常、平台通行證 401。
- [ ] **Step 2: 跑測試確認失敗**（`python -m unittest discover -s tests`）。
- [ ] **Step 3: 實作**各模組與 `server.py`（`instructions` 寫明每份資料的涵蓋期間與「0 筆只代表本次未查到」），README 寫資料來源、涵蓋期間、維護方式與**環境部金鑰設定步驟**（給使用者，不在對話貼金鑰）。
- [ ] **Step 4: 跑測試確認通過**。
- [ ] **Step 5: 本機實際連線冒煙**：寫一次性腳本呼叫 `mol`、`fsc` 真的下載與查詢「臺豪鋼鐵」「惠特」，確認有結果（不 commit 腳本）。
- [ ] **Step 6: Commit** `feat: 交易對象公布名單代管 MCP（勞動部違法公布、環境部裁處、金管會裁罰）`

### Task 3: 顧問內容（agent.json、6 個 skill、NOTICE）與測試

**Files:**
- Create: `apps/web/demo/business-agents/counterparty/agent.json`、`NOTICE.md`
- Create: `skills/dd-setup/SKILL.md`
- Create: `skills/entity-verification/SKILL.md`、`references/registry-fields.md`
- Create: `skills/public-records-check/SKILL.md`、`references/public-lists.md`（每份名單：主管機關、法源、涵蓋期間、比對方式、官方查詢網址；含拒絕往來與重大欠稅、公平會的「請使用者自查」做法與依產業加查清單）
- Create: `skills/litigation-check/SKILL.md`、`references/case-reading.md`
- Create: `skills/counterparty-documents/SKILL.md`、`references/document-checks.md`、`scripts/ratios.py`
- Create: `skills/dd-report/SKILL.md`、`references/report-template.md`、`references/privacy-boundary.md`
- Modify: `apps/web/test/business-agents.test.ts`（加 `counterparty` 設定）
- Create: `apps/web/test/counterparty-advisor.test.ts`

**Interfaces:**
- Consumes：Task 1、2 的工具名稱；`taiwan_law__search_taiwan_judgments`、`taiwan_law__get_taiwan_judgment`、`taiwan_law__search_taiwan_laws`。
- `agent.json`：`name` 交易對象查核顧問、`category` 企業查核、`mcp_servers` = taiwan-company、taiwan-counterparty、taiwan-law（皆 `{ transport: 'remote', hosted: true }`）。
- `scripts/ratios.py`：`python3 ratios.py --current-assets N --current-liabilities N [--inventory N] [--total-liabilities N --total-assets N] [--revenue N --annual-spend N] --json` → `{"current_ratio","quick_ratio","debt_ratio","dependency"}`（兩位小數；分母 0 回 null 並附 note）。

- [ ] **Step 1: 寫失敗的測試**：`business-agents.test.ts` 加 `counterparty`（skills 6 個、mcpServers 3 個、toolNames 含 `taiwan_company__lookup_ubn`、`taiwan_company__get_directors`、`taiwan_company__lookup_tax_registration`、`taiwan_counterparty__check_labor_violations`、`taiwan_counterparty__check_environmental_penalties`、`taiwan_law__search_taiwan_judgments`；playbook `dd-playbook`；descriptionPattern `/時用|用：/`；noticeMentions；bannedPattern `/OFAC|\bPEP\b|\bUBO\b|Companies House|USCC|失信被执行|统一社会信用代码|\bSEC\b/`）。`counterparty-advisor.test.ts`：交接（法務顧問、會計稅務顧問、政府補助與標案顧問）、「不做信用評分」、個資界線句、拒絕往來與重大欠稅附官方網址、`ratios.py` 三組算例（流動 1,200,000／1,000,000 → 1.2；速動扣存貨 300,000 → 0.9；分母 0 → null）。
- [ ] **Step 2: 拿測試鎖跑兩個檔，確認失敗**：`pnpm -F @agenthub/web test test/business-agents.test.ts test/counterparty-advisor.test.ts`。
- [ ] **Step 3: 寫內容**（依報告第三節表格的「台灣化要做什麼」；條號用 taiwan-law／全國法規資料庫核對；system prompt 依報告「system prompt 參考」）。
- [ ] **Step 4: 拿測試鎖跑兩個檔確認通過**。
- [ ] **Step 5: Commit** `feat: 交易對象查核顧問（主體核實、公布名單、裁判書、對方資料核對、查核報告）`

### Task 4: 全面驗證與報告

- [ ] **Step 1:** 拿測試鎖跑 `pnpm test`、`pnpm typecheck`，兩個代管套件的 Python 測試都過。
- [ ] **Step 2:** 調查報告補「實作時的補充發現」與「測試與審查」段落。Commit `docs: …`。
- [ ] **Step 3:** 上架、部署代管 MCP、正式站驗收、push main 之前：把 diff 摘要交給主工作區，等回覆（含 seed 會一併為會計顧問部署 `taiwan-company` 新版本這件事）。
