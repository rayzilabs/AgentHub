# 會計稅務顧問：調查報告（KAN-23 階段一）

> 調查日：2026-12-02。星數、最後更新日、授權都是當天用 `gh api repos/<repo>` 查的；MCP 是當天實測的結果。稅率、門檻、期限在這份報告只做初步確認，寫進 `references/` 前會在階段三逐條對照官方出處與 taiwan-law 條文。

## 結論

- **沒有可以直接拿來用的台灣會計稅務 skill**。台灣稅務的 skill 只有兩種：一種是 AGPL（openaccountants，不能收），另一種很淺而且有錯（asgard `tw-tax-basics` 把研發抵減寫成「加計 200% 費用」、營所稅半數規定寫成 50 萬以下）。所以做法和人資一樣：**流程骨架**拿 Anthropic 的 Apache-2.0 skill，**台灣實務**拿 MIT 的程式與規則表，內容依官方出處重寫。
- **骨架**：`anthropics/knowledge-work-plugins` 的 `small-business`（tax-prep、tax-season-organizer、month-end-prep、ap-processor、smb-onboard）和 `finance`（journal-entry-prep、close-management、reconciliation）。它們的流程好用（先確認帳結清了再算稅、每個假設都列出來讓會計師調整、整理給會計師的資料包、建帳與付款要分開核准），但內容全是美國制度（1099、W-9、季度預估稅、QuickBooks 連接器），**只留流程**。
- **台灣實務的兩個好來源（都是 MIT）**：
  - `StuartYo/ledger-room`：給台灣記帳業者的憑證檢查程式。`rules.py` 有一套帶條號的規則：營業稅法第 19 條不得扣抵、第 33 條憑證要件、施行細則第 38 條其他憑證（高鐵台鐵票根、海關代徵繳納證）、查核準則第 67 條、重複報帳、跨期申報、固定資產 8 萬元且耐用 2 年以上、統一編號檢查碼（110 年改成 mod 5）。`filing.py` 有 401／403 申報檔的邏輯，作者說已經通過財政部離線檢查程式。
  - `joepspsps2/tw-payroll-rules`：非薪資扣繳與二代健保補充保費的純函式，每個數字附官方出處與資料日期，連「稅款由給付人負擔」的回推都有。
- **驗算題庫**：`amplify-lab/summa-tw-accounting` 的伺服器是閉源第三方，**不採用**；但它 MIT 授權公開的 175 題標準案例（營所稅、營業稅、扣繳與補充保費、交際費、捐贈、折舊財稅差異，部分標「官方」＝來自財政部試算頁或條文例題）和 `DISCREPANCIES.md`（官方試算與條文不一致的地方，例如營所稅元以下官方試算頁無條件捨去）可以拿來當我們 `scripts/` 的測試向量。
- **MCP**：沿用代管的 `taiwan-law`、`taiwan-holidays`。統一編號查詢有一個可以代管的 MIT 專案（`asgard-ai-platform/mcp-tw-company`，直接查經濟部商工登記官方 API），**實測可用**，但要不要做請你決定（見「三、推薦清單」的名額問題）。
- **代管名額吃緊**：Demo 創作者帳號目前佔 5／10 台（法務 taiwan-law；人資 taiwan-payroll、taiwan-holidays、taiwan-law；行銷 tw-marketing）。代管 MCP 綁在範本上，會計顧問用到的每個 MCP 都要再佔一台；KAN-24 政府補助顧問也要分剩下的名額。
- **時效風險**：116 年 1 月要申報 115 年度扣（免）繳憑單、5 月營所稅結算，上架後一個月內就會碰到。2027 年 1 月沒有連續 3 日以上的國定假日，扣繳憑單申報期限是 1/31（星期日）順延到 **2/1**（summa 的行事曆工具與我手算一致，階段三再查官方公告）。

## 一、候選比較

### Skill／agent 來源

| 來源 | ★ | 最後更新 | 授權 | 內容深度 | 台灣適用性 | 怎麼用 |
|---|---|---|---|---|---|---|
| [anthropics/knowledge-work-plugins](https://github.com/anthropics/knowledge-work-plugins) `small-business/`：tax-prep（85 行）、tax-season-organizer（210）、month-end-prep（331）、ap-processor（158）、cash-flow-snapshot（251）、smb-onboard（82）、close-month、pay-the-bills | 37,518 | 2026-12-02 | Apache-2.0 | 中到深，流程完整、有核准關卡 | 低：美國聯邦稅（1099-NEC、W-9、季度預估稅、自雇稅）、QuickBooks／Xero 連接器。tax-season-organizer 自己寫「非美國的公司只給結帳資料包」 | 留流程：①先結帳對帳再談稅（hard gate）②每個假設都列在輸出裡③做成給會計師的資料包、不替使用者申報④建帳和付款分兩次核准。內容全部換成台灣制度；連接器拿掉，改成使用者上傳 CSV 或照片 |
| 同上 `finance/`：journal-entry-prep（186 行）、close-management（221）、reconciliation（175）、journal-entry、financial-statements | 同上 | 同上 | Apache-2.0 | 中：分錄範例、月結 5 日行事曆、對帳範本 | 中：會計原理通用，但 SOX、大公司審核層級不適用 | 分錄、對帳範本、月結清單當結構；審核矩陣改成老闆＋記帳士兩層 |
| [StuartYo/ledger-room](https://github.com/StuartYo/ledger-room) `ledger_room/rules.py`（60 KB）、`filing.py`、`period_check.py`、`ubn.py`、`einvoice_platform.py` | 0 | 2026-11-21 | MIT | **深**：每條規則附條號與全國法規資料庫網址，附測試；401 申報檔通過財政部離線檢查 | **高**：就是台灣記帳業的實務（進項扣抵、§19 不得扣抵、二聯式收銀機發票要有買方統編才能扣抵、交通票根 5%÷1.05、海關代徵、跨期最長 10 年、統編檢查碼） | 規則改寫成 `references/` 的「憑證能不能入帳、能不能扣抵」對照表；`ubn.py` 改寫成 skill 的統編檢查腳本。作者只有一人、黑客松作品，條號要用 taiwan-law 抽查 |
| [joepspsps2/tw-payroll-rules](https://github.com/joepspsps2/tw-payroll-rules) `src/withholding.ts`、`src/data/years.json` | 0 | 2026-11-25 | MIT | 中：扣繳＋補充保費純函式，有測試；年度表每格附官方網址與資料日期（2026-11-24） | **高**：居住者 10%、每次稅額 2,000 元以下免扣（扣繳率標準第 13 條）、補充保費 2 萬門檻與 1,000 萬上限、非居住者 20%、給付人負擔稅款的回推 | 改寫成 `scripts/withholding.py`（標準函式庫）。薪資部分不搬（歸人資） |
| [amplify-lab/summa-tw-accounting](https://github.com/amplify-lab/summa-tw-accounting) `examples/standard_cases.json`、`DISCREPANCIES.md` | 1 | 2026-11-12 | MIT（只涵蓋 repo 裡的文件與範例；伺服器程式不公開） | 175 題標準案例，分「官方」與「自行設計」 | 高 | **只拿來當測試向量**，在 NOTICE 列出。伺服器本身不採用（見排除名單） |
| [asgard-ai-platform/skills](https://github.com/asgard-ai-platform/skills) `tw-tax-basics`（5 KB）、`tw-einvoice-guide`（6 KB）、`biz-management-accounting` | 250 | 2026-06-06 | MIT | 淺 | 中：方向對，但有錯（研發抵減、營所稅半數規定上限；「外國 SaaS 一律扣 20%」沒區分境外勞務與營業稅反向課稅） | 只參考 `tw-einvoice-guide` 的 B2B／B2C 對照與載具表的排版；內容依財政部電子發票整合服務平台重寫 |
| [kaikhq/invoice-helper](https://github.com/kaikhq/invoice-helper) | 96 | 2026-10-29 | MIT | 淺：手開發票的含稅／未稅拆算 | 高 | 參考含稅拆稅額的進位方式，寫進發票 skill 的算例 |
| [msitarzewski/agency-agents](https://github.com/msitarzewski/agency-agents) `finance/finance-bookkeeper-controller.md`（260 行）、`finance-tax-strategist.md`（239 行） | 172,695 | 2026-11-09 | MIT | 中 | 低：美國流程 | system prompt 的角色與「每日／每月／每年工作」段落結構參考 |
| [anthropics/financial-services-plugins](https://github.com/anthropics/financial-services-plugins) `month-end-closer`、`gl-reconciler` | 41,644 | 2026-11-30 | Apache-2.0 | 深 | 低：基金與金融機構 | 不用，對象不符 |

### MCP（實測）

實測方法：送 `initialize`、`tools/list`，再實際呼叫工具。

| MCP | ★／授權 | 網址或執行方式 | 實測結果 | 建議 |
|---|---|---|---|---|
| `taiwan-law`（我們代管，KAN-14 套件） | — | 代管 | 人資、法務已在用；會計要查營業稅法、所得稅法、稅捐稽徵法、統一發票使用辦法、各類所得扣繳率標準、營利事業所得稅查核準則 | **沿用**，另外部署一台 |
| `taiwan-holidays`（我們代管，KAN-15 套件） | — | 代管 | 人資已在用 | **沿用**：申報期限遇假日順延（行政程序法第 48 條第 4 項），另外部署一台 |
| `taiwan-payroll`（我們代管） | — | 代管 | 有 `calculate_supplementary_premium`（含執行業務、利息、租金、股利）與 `calculate_income_tax_withholding`（薪資） | **不建議掛**：非薪資扣繳與補充保費用 skill 的腳本算就夠了，薪資計算歸人資，省一台名額 |
| [asgard-ai-platform/mcp-tw-company](https://github.com/asgard-ai-platform/mcp-tw-company) | 2／MIT | stdio（Python，FastMCP） | 9 個工具。`get_company_registration_master_by_number` 22099131 → 台積電、核准設立、資本額與負責人；`get_registry_entity_type_by_number` → 公司 Y／分公司 N／商業 N；名稱關鍵字搜尋要帶 `company_status`。資料直接來自經濟部商工登記 API（`data.gcis.nat.gov.tw`，本機實測 0.9 秒）。**注意**：套件標 Python ≥ 3.14 而且不相容 `mcp` 2.x，要固定 `mcp<2` 才跑得起來（我用 3.12 實測可跑） | **可選**：開發票、付款扣繳前核對統編、名稱、是不是公司或行號、有沒有停業解散。要改成 HTTP＋平台通行證，並在 E2B 上測經濟部 API 會不會擋海外 IP |
| 財政部財政資訊中心 營業（稅籍）登記 API（`eip.fia.gov.tw/OAI`）與資料集 9400 | 政府資料 | 官方 | 本機 TLS 握手成功但伺服器不回應（curl、PowerShell、openssl 都一樣），無法實測 | 這份資料有「是否使用統一發票」欄位，對判斷小規模營業人很有用。如果你要做統編查詢，階段三在 E2B 上再測一次，通的話併進同一個代管 MCP |
| [amplify-lab/summa-tw-accounting](https://github.com/amplify-lab/summa-tw-accounting) | 1／MIT（伺服器閉源） | `https://mcp.summa.com.tw/mcp` | v0.6.0，25 個工具。`filing_calendar` 2027 → 扣繳每月 1/11（1/10 星期日順延）、營業稅 1/15、股利憑單 2/1（附「1 月沒有連續 3 日國定假日，暫判不延長」）；`calc_business_income_tax` 18 萬 → 30,000（附法源與官方試算頁捨去規則）。品質很高。帶 `Authorization` 標頭正常；Python 預設 User-Agent 會被 Cloudflare 擋（403） | **不採用**：第三方公司（牧本科技）的閉源伺服器，不符合資料來源原則 (a)/(b)。驗收時拿來交叉核對 |

### 官方網站（`references/` 的出處）

法令與公文依著作權法第 9 條不受著作權保護；政府網站的其他內容依《政府資料開放授權條款》使用，要註明出處。

| 主題 | 出處 | 重點（階段三逐條再核對） |
|---|---|---|
| 申報期限總覽 | 財政部稅務入口網 [etax.nat.gov.tw](https://www.etax.nat.gov.tw/) 稅務行事曆 | 扣繳稅款次月 10 日前（所得稅法第 92 條）；營業稅單月 15 日前申報上兩個月（營業稅法第 35 條）；扣（免）繳憑單 1 月底前申報、2 月 10 日前填發，1 月有連續 3 日以上國定假日時延到 2/5、2/15；營所稅結算 5 月（114 年度因 5/31 星期日順延到 115/6/1）、暫繳 9 月（115 年度已過，10/31 前補報加計利息） |
| 營所稅 | 所得稅法第 5 條第 5 項；財政部營利事業所得稅試算頁 | 稅率 20%；課稅所得 12 萬以下免徵；超過 12 萬的應納稅額不超過超過部分的半數（實際影響到 20 萬為止）；元以下官方試算無條件捨去 |
| 擴大書審 | 〈一百十四年度營利事業所得稅結算申報案件擴大書面審核實施要點〉台財稅字第 11400693420 號（115/1/30） | 全年營業收入淨額加非營業收入 3,000 萬元以下；各業純益率標準；自有不動產交易不適用（要點第 9 點） |
| 小規模營業人 | 財政部澄清新聞（2026/3）、〈查定課徵營業人使用行動支付及多媒體資訊服務機適用租稅優惠作業規範〉 | 每月銷售額未達 20 萬元免用統一發票、按 1% 查定課徵（營業稅法第 13 條）；行動支付優惠延長到 117/12/31，不受 20 萬限制但有停止適用條件；大眾化飲食店緩衝期 115/1/1～117/12/31 |
| 電子發票 | 財政部〈電子發票實施作業要點〉（115/4/22 台財資字第 1150000163 號令修正）、[電子發票整合服務平台](https://www.einvoice.nat.gov.tw/) | 這次修正 13 點、刪第 30 點，內容階段三要讀全文 |
| 扣繳率 | 〈各類所得扣繳率標準〉（最後修正 110/6/30） | 居住者租賃、執行業務、利息、權利金、佣金 10%；每次應扣稅額 2,000 元以下免扣（第 13 條）；非居住者 20% |
| 二代健保補充保費 | 全民健康保險法第 31 條、健保署補充保費說明 | 2.11%；執行業務、利息、租金、股利單次 2 萬元以上；單次上限 1,000 萬；次月底前繳納 |
| 憑證與帳簿 | 商業會計法、〈營利事業所得稅查核準則〉、營業稅法第 19、33 條與施行細則第 29、38 條 | 憑證與帳簿保存年限、費用憑證要件、進項扣抵要件與期限 |

## 二、排除名單

| 來源 | 原因 |
|---|---|
| openaccountants/openaccountants（`taiwan-vat`、`tw-corporate-income-tax`、`tw-income-tax` 等，★527） | AGPL-3.0 |
| MackinHung/taiwan-mcp-platform | AGPL-3.0 |
| kaiwutech-TW/e-ternal-public（中小企業 ERP，含營業稅、電子發票） | LGPL-3.0，不在可收的授權裡 |
| maotai11/tw-corporate-income-tax、tw-tax-withholding-calc、tw-tax-penalty-calc；bello820309-alt／yuki13161011-hash 的 taiwan-tax-calendar；anzuanzu/tw-tax-planner-data；luckyegg168/100-profession-agents（tax-consultant）；samChang72/rd-tax-credit；thekdesign/tax-clinic；ToFu817、nbfin、kitterwyfa-cloud 的試算器；yung13yubabie/taxops-control-desk；thejclan/accounting-llm-qa-system | 沒有授權檔 |
| amplify-lab/summa-tw-accounting 的 MCP 伺服器 | 第三方閉源伺服器，不符合資料來源原則；只收它 MIT 的公開題庫 |
| kewelin/taiwan-data-mcp | 公司查詢轉打第三方網站 inc.com.tw，不是官方 API |
| pipeworx-io/mcp-taiwan-companies | 遠端走 pipeworx 閘道；要代管的話 asgard 的工具比較完整 |
| ezPay、汎宇（Universal EC）、junter1989k-ai/taiwan-payments-mcp 等開立發票的 MCP；mdata-group/invoice-mcp | 要商家金鑰或發票存摺帳號；而且開立、作廢發票是實際交易動作，不是顧問該做的事 |
| ycsmiley/formosa-mcp 的發票對獎 | 和會計稅務無關 |
| knowledge-work-plugins `finance` 的 sox-testing、audit-support、variance-analysis；small-business 的 invoice-chase、cash-flow-snapshot、report-pack | SOX 與大公司內控不適用；催收、現金流預測屬於財務分析顧問的範圍（單上的界線） |
| alirezarezvani/claude-skills cfo-advisor | 大公司 CFO 視角 |

## 三、推薦清單

**共通做法**：每個 skill 開頭先 `memory_read` 專案記憶 `accounting-playbook`，沒有就先問 2～3 個關鍵問題（最重要的是：公司還是行號、是不是小規模營業人）。稅額、扣繳、期限一律用 `scripts/` 或 MCP 算，不心算；條文用 taiwan-law 核對。碰到薪資計算就說「這部分請人資顧問算」；碰到經營分析、估值就說「請財務分析顧問」。

### Skill（建議 8 個，其中 1 個可選）

| # | skill | 什麼情況用 | 合併哪些來源 | 台灣化要做什麼 |
|---|---|---|---|---|
| 1 | `accounting-setup` 公司帳務稅務設定訪談 | 第一次使用，或公司型態、營業規模、記帳方式有變 | small-business `smb-onboard` 的訪談流程；人資 `hr-setup` 的寫法 | 問會改變稅務義務的事：公司或行號（獨資、合夥）、是否小規模營業人（查定課徵、免用統一發票）、營業稅申報書（401 一般、403 兼營免稅、查定）、有沒有零稅率外銷、會計年度（曆年或非曆年）、電子發票怎麼開（自建、加值中心、POS）、記帳方式（自己記、委外記帳士、會計師簽證）、營所稅申報方式（查帳、書審、擴大書審、會計師簽證）、有沒有給付租金或執行業務報酬。問完寫進 project 記憶 `accounting-playbook` |
| 2 | `bookkeeping-vouchers` 記帳與憑證 | 這張單據能不能入帳、要怎麼記、要留多久；進項稅額能不能扣抵；固定資產還是費用 | finance `journal-entry-prep` 的分錄結構；small-business `ap-processor` 的「先讀單據、說出看不清楚的欄位、分類、再請老闆核准」；ledger-room `rules.py`、`ubn.py`；agency-agents bookkeeper-controller | 原始憑證要件（查核準則）、帳簿與憑證保存年限（商業會計法）、營業稅法第 19 條不得扣抵（交際、員工福利、自用乘人小汽車）、第 33 條憑證要件、二聯式收銀機發票要有買方統編、高鐵台鐵票根以 5%÷1.05 計進項、跨期扣抵最長 10 年（施行細則第 29 條）、固定資產門檻（8 萬元且耐用 2 年以上）。附 `scripts/ubn_check.py`（110 年新檢查碼） |
| 3 | `invoices` 統一發票與電子發票 | 什麼時候要開發票、開哪一種、作廢與折讓、客戶要打統編、小規模營業人要不要開 | asgard `tw-einvoice-guide` 的對照表排版；kaikhq/invoice-helper 的含稅拆算；small-business `invoice-chase` 只參考發票資訊欄位 | 統一發票使用辦法的開立時限（依業別）、二聯式、三聯式、電子發票與載具、B2B 存證、作廢與銷貨退回折讓證明單、跨期折讓；小規模營業人 20 萬門檻與行動支付優惠（到 117/12/31）；115/4/22 電子發票實施作業要點修正；含稅與未稅換算的進位 |
| 4 | `business-tax` 營業稅申報 | 每兩個月一期的 401／403 申報、算應納或留抵稅額、零稅率外銷、跟國外買勞務或軟體、小規模營業人的查定稅額 | small-business `tax-prep` 的「先結帳再申報」關卡；ledger-room `filing.py`、`period_check.py`（申報前檢查）；summa 的營業稅標準案例當測試 | 5% 與零稅率、銷項減進項與上期留抵、403 兼營比例扣抵、固定資產與零稅率的退稅、跨境購買勞務的反向課稅（營業稅法第 36 條）、查定課徵 1% 每季發單、申報前與電子發票平台資料對帳。附 `scripts/vat.py` |
| 5 | `corporate-income-tax` 營利事業所得稅 | 9 月暫繳、5 月結算申報、未分配盈餘加徵、書審或擴大書審、交際費與捐贈限額、公司和行號的差異 | small-business `tax-season-organizer` 的「整理給會計師的資料包、列出全部假設」；asgard `tw-tax-basics`（改正錯誤後只留表格排版）；summa 的營所稅、交際費、捐贈、折舊標準案例當測試 | 20% 與 12 萬起徵、半數規定；暫繳兩種算法；未分配盈餘 5%；擴大書審 114 年度要點（3,000 萬以下、純益率）；交際費限額（所得稅法第 37 條）；獨資合夥組織的盈餘併入資本主綜所稅（所得稅法第 71 條，階段三查證條項）；研發投資抵減只提醒、細節找會計師。附 `scripts/cit.py` |
| 6 | `withholding` 非薪資扣繳與二代健保補充保費 | 付房租、付講師或設計師報酬、付利息或權利金給個人或國外公司，要扣多少、何時繳、1 月怎麼申報扣繳憑單 | joepspsps2 `withholding.ts`、`years.json`；summa 的扣繳標準案例當測試 | 各類所得扣繳率標準（居住者 10%、非居住者 20%、每次稅額 2,000 元以下免扣）；補充保費 2.11%、單次 2 萬元門檻、上限 1,000 萬；次月 10 日繳稅、補充保費次月底繳；扣（免）繳憑單 1 月申報、2 月 10 日填發；稅款由公司負擔時要回推給付總額；所得類別代號（51、9A、9B、92）；薪資扣繳轉給人資。附 `scripts/withholding.py` |
| 7 | `tax-calendar` 全年申報期限行事曆 | 「這個月要報什麼稅」「幫我排明年的報稅行事曆」 | small-business `close-month` 的「行事曆＋提醒」概念；taiwan-holidays；summa 行事曆只用來驗收交叉核對 | 依 `accounting-playbook` 產生：每月 10 日扣繳、單月 15 日營業稅（或小規模每季繳款）、1 月扣繳與股利憑單、5 月結算、9 月暫繳、補充保費次月底；末日遇假日依行政程序法第 48 條第 4 項順延，用 `taiwan_holidays__` 工具判斷。可輸出成 .ics 用 `deliver_file` 交付 |
| 8 | `month-end-close` 月結、年結與給會計師的資料包（可選） | 每月或年底結帳、要交資料給記帳士或會計師、申報前檢查帳有沒有問題 | small-business `month-end-prep`；finance `close-management`、`reconciliation`；agency-agents bookkeeper 的月結清單 | 銀行對帳、進銷項和電子發票平台下載資料比對、應收應付與預付、存貨盤點、折舊與財稅差異、年底估列；給記帳士的檢查清單（憑證齊不齊、重複報帳、跨期）。不做經營分析（歸財務分析顧問） |

**取捨建議**：
- 第 8 個可選。不做的話，申報前檢查併進 `business-tax`，年底資料包併進 `corporate-income-tax`。我傾向**做**：中小企業最常見的問題其實是平常帳沒整理好，到申報才發現。
- 「什麼時候要找會計師」不做成獨立 skill，寫進 system prompt 和每個 skill 的結尾（例如：會計師簽證、稅務查核、補稅與罰鍰、跨國交易、研發抵減、公司重組）。

### MCP（請你決定）

| name | 做法 | 說明 |
|---|---|---|
| `taiwan-law` | `{ transport: 'remote', hosted: true }`，共用 KAN-14 套件 | **建議掛**。條文查證 |
| `taiwan-holidays` | `{ transport: 'remote', hosted: true }`，共用 KAN-15 套件 | **建議掛**。申報期限順延 |
| `taiwan-company`（新） | `{ transport: 'remote', hosted: true }`，從 asgard `mcp-tw-company`（MIT）改寫：固定 `mcp<2`、包成 `0.0.0.0:8080/mcp`＋平台通行證，套件放 `demo/hosted-mcp/taiwan-company/` | **可選**。用統編核對公司名稱、型態、營業狀態。要先在 E2B 上測經濟部 API 會不會擋海外 IP；財政部稅籍 API 通的話一起加「是否使用統一發票」 |
| `taiwan-payroll` | 不掛 | 非薪資扣繳與補充保費改用 skill 的腳本 |

**名額**：目前 5／10。只掛前兩個 → 7 台；加 `taiwan-company` → 8 台。KAN-24 政府補助顧問也要用名額（至少 taiwan-law 一台），掛三個的話 KAN-24 只剩 2 台。

### 資料來源與更新方式

依你定的原則：(a) 我們 repo 或我們代管的 MCP，並寫明怎麼更新；(b) 政府機關官方 API 或網站。

| 資料 | 放在哪 | 符合 | 誰更新、多久一次、從哪取得 |
|---|---|---|---|
| 稅率、門檻、扣繳率、補充保費、擴大書審純益率、小規模營業人規定 | skill 的 `references/`（每份標「資料截至」日期） | (a) | 我們更新。每年 1 月核對扣繳率標準與健保署補充保費；每年 1～2 月財政部公告當年度擴大書審要點後更新；法規修正時跟著改。出處：財政部稅務入口網、賦稅署法規系統、健保署 |
| 試算程式（營業稅、營所稅、扣繳與補充保費、統編檢查碼） | skill 的 `scripts/` | (a) | 我們更新，參數和 `references/` 同步。測試向量用官方試算頁算例與 summa 標「官方」的題目 |
| 法規條文 | 代管 `taiwan-law`（法務部 API） | (a)＋(b) | 沿用 KAN-14 的每月重建 |
| 國定假日與補班 | 代管 `taiwan-holidays` | (a) | 沿用 KAN-15：每年約 6 月人事行政總處公布後更新 |
| 公司登記（若採用） | 代管 `taiwan-company`，即時查經濟部商工登記 API | (b) | 即時查詢不存副本；程式由我們維護 |
| 申報期限的年度公告（例如扣繳憑單延長） | skill 寫規則並附稅務入口網網址 | (b) | 直接連官方；每年 12 月核對下一年度 |

### `scripts/`

- `bookkeeping-vouchers/scripts/ubn_check.py`：改寫自 ledger-room `ubn.py`（MIT）。
- `business-tax/scripts/vat.py`：銷項、進項、留抵、403 比例扣抵、含稅拆算。依營業稅法與施行細則自寫，用 summa 的營業稅標準案例驗算。
- `corporate-income-tax/scripts/cit.py`：結算應納稅額（起徵額、半數、元以下捨去）、暫繳兩種算法、未分配盈餘加徵、交際費限額。用財政部試算頁算例與 summa 標準案例驗算。
- `withholding/scripts/withholding.py`：改寫自 tw-payroll-rules `withholding.ts`（MIT），含給付人負擔回推。

都只用標準函式庫，沙盒的 python3 可以直接跑；另外在 `apps/web/test/` 加單元測試跑這些向量（做法照人資的 `hr-advisor.test.ts`）。

### system prompt 參考

- 角色：「在台灣記帳士事務所與會計師事務所做了十五年，幫上百家中小企業和行號記帳、申報營業稅與營所稅、處理國稅局查核」。寫法參考 agency-agents `finance-bookkeeper-controller.md` 的每日／每月／每年工作分段。
- 原則沿用 small-business `tax-season-organizer`：「這是給會計師的準備資料，不是替你申報」，每個假設都列出來。
- 聲明句和其他顧問一致：「以下為一般性分析，不構成正式法律、財務或授信意見」。
- 要求：稅額與期限一律用腳本或 MCP 算、附條號與「資料截至哪天」；遇到國稅局查核或補稅通知、會計師簽證、跨國交易、移轉訂價、研發抵減、公司重組或解散清算，明講「這種情況要找會計師」，並整理一份可以帶去諮詢的重點。

### 使用者決定（2026-12-02，經主工作區轉達）

- 8 個 skill 全做（含 `month-end-close`）。
- MCP 掛 `taiwan-law`、`taiwan-holidays`，以及新的代管 `taiwan-company`（從 asgard `mcp-tw-company` 改寫，即時查經濟部商工登記，符合 (b)）。
- 代管機器上限由每位創作者 10 台調高到 20 台，已先單獨合併上線（main `5f80134`）。

### 實作時的補充發現（2026-12-02～03）

- **經濟部 API 有些要授權 IP**：商業（行號）名稱搜尋、用分公司統編查分公司，都回「非授權介接之IP」。`taiwan-company` 只用不限 IP 的 API：統編判斷公司／分公司／商業、公司基本資料與營業項目、商業基本資料（含獨資或合夥）、公司名稱搜尋。在 E2B 代管機器（美國 IP、Python 3.11）實測可連。
- **財政部稅籍 API 在 E2B 也連不上**（伺服器不回應），「是否使用統一發票」這個欄位這次不做。
- **116 年 2 月 10 日是春節補假**：扣繳憑單填發與 1 月扣繳稅款的期限順延到 2/11；1/31 是星期日，扣繳憑單申報順延到 2/1。`tax-calendar` 的 references 已列出。
- 試算腳本的測試向量：summa 標「官方」的營所稅（財政部試算頁，元以下捨去）、營業稅、健保署補充保費算例；自行設計的案例都依條文手算核對。

## 驗收

### 測試與審查

- `apps/web/test/business-agents.test.ts`（非金融顧問共用規則，這次把 description 格式、禁用詞、SKILL.md 引用的檔案存在三項搬進來，人資與會計都套用）、`accounting-advisor.test.ts`（交接界線與 5 支試算腳本）、`taiwan-company/tests`（統編檢查碼、經濟部 API 回應解析與錯誤、平台通行證，25 項）。
- Codex 審查（2026-12-03）提出 9 項必修、2 項建議，逐條對全國法規資料庫與財政部、國稅局頁面核對後全部成立並修正：扣繳稅款角以下免收（稅款解繳作業辦法第 5 條）、回推給付總額跨補充保費上限、補充保費看健保投保資格而非稅法居住者、非居住者扣繳期限代扣當天算第 1 天並處理連假延長、未分配盈餘在結算申報的次年申報（第 102-2 條）、小規模獨資合夥免辦結算申報（第 71 條第 2 項但書）、擴大書審含非營業收入並從高申報、暫繳 2,000 元以下免辦、114 年起扣繳義務人是事業本身、自用小客車使用費用不一律剔除、統編查詢檢查 API 回應格式。
- 2026-12-03 15:21 拿雲端測試鎖跑完整 `pnpm test`：web 47 檔 686 項通過；runtime 29 檔 331 項通過、5 項原本就略過。`pnpm typecheck` 通過。

### 正式站驗收

做法：`@test.local` 測試帳號在正式站建專案、租用會計稅務顧問，透過 API 對話，從 `messages.tool_events` 讀工具紀錄、`mcp_usage` 讀 MCP 呼叫；結束後刪除專案、E2B 機器與測試帳號（都已確認）。

**第 1 輪（2026-12-03 15:45–15:51，main c8f1705）**：

| 情境 | 問題 | 載入的 skill／呼叫的工具 | 結果 |
|---|---|---|---|
| 設定（寫記憶） | 豆行咖啡有限公司、401 每兩月、個人房東月租 3 萬、114 年度營所稅 3,800 元、一般申報 | `accounting-setup`、`memory_read`、`memory_write` | 寫入 project 範圍記憶 `accounting-playbook`；直接判斷 9 月免辦暫繳（1,900 ≤ 2,000） |
| 用記憶 | 新對話只問「下個月付房租要扣多少、哪天要繳」 | `memory_read`、`withholding`、`withholding.py`、`taiwan_holidays__add_workdays`／`count_workdays` | 從記憶取得 3 萬租金；稅 3,000、補充保費 633、實付 26,367；扣繳 2/10 春節順延 2/11、補充保費 2/28 順延 3/2 |
| MCP | 查統編 22099131 的登記狀態，以及今年 9 月暫繳 | `taiwan_company__lookup_ubn`、`corporate-income-tax`、`cit.py provisional`（`exempt: true`）、`taiwan_law__search_taiwan_laws`（所得稅法第 69 條） | 台積電核准設立、資本額與設立日期來自經濟部 API；暫繳免辦 |
| 行事曆 | 2027 年 1～3 月的期限，遇假日用順延後日期 | `tax-calendar`、`deadlines.py`、逐筆 `taiwan_holidays__add_workdays` | 1/10→1/11、1/31→2/1、2/10→2/11、2/28→3/2，其他不順延 |

四段都沒有美國稅制殘留，金額與日期都來自腳本或 MCP。**問題**：條號、函號、表單代號有幾處憑印象寫：補充保費期限引成辦法「第 9 條」（應為第 4 條第 1 項）、沒查證的財政部函號、「15B 繳款書」、健保法施行細則條號。→ system prompt 改成稅率、門檻、金額、期限、條號都要有出處（SKILL.md／references、腳本輸出或這次查到的），查不到的條號只寫法規名稱，沒看到的函釋字號、表單代號、電話、網址一律不寫；`withholding` 補上補充保費期限的條號。

**第 2 輪（2026-12-03 20:57–21:03，main 6943cdd）**：上架前完整 `pnpm test` web 688 項、runtime 331 項通過，`pnpm typecheck` 通過。同樣四個情境：

| 情境 | 載入的 skill／呼叫的工具 | 結果 |
|---|---|---|
| 設定（寫記憶） | `accounting-setup`、`memory_read`、`memory_write` | 寫入 `accounting-playbook`，列出年度義務表 |
| 用記憶 | `memory_read`、`withholding`、`withholding.py`、`taiwan_holidays__add_workdays`／`count_workdays`、`taiwan_law__search_taiwan_laws`（所得稅法第 92 條、補充保費辦法第 4 條） | 稅 3,000、補充保費 633、實付 26,367；扣繳 2/10→2/11、補充保費 2/28→3/2；期限條號查過才寫 |
| MCP | `taiwan_company__lookup_ubn`、`corporate-income-tax`、`cit.py provisional`、`taiwan_law__search_taiwan_laws`（所得稅法第 69 條） | 台積電核准設立；暫繳 1,900 元免辦 |
| 行事曆 | `tax-calendar`、`deadlines.py`、逐筆 `taiwan_holidays__add_workdays` | 1/10→1/11、1/31→2/1、2/10→2/11、2/28→3/2 |

和第 1 輪比，期限條號會先查法規，數字都來自腳本或 MCP。逐條對全國法規資料庫後，扣繳率標準第 2 條第 1 項第 5 款、所得稅法第 94-1 條是對的，但仍有 4 處資料與查詢結果裡都沒有：「15B 繳款書」與所得類別「51」、健保法第 31 條「第 1 項第 5 款」（租金是第 6 款；資料只寫到第 1 項，顧問自己補款）、設定情境用所得稅法第 69 條「第 2 款」當暫繳免辦依據（第 2 款是境外營利事業；設定 skill 的義務表沒寫 2,000 元免辦）、補充保費辦法「第 9 條」（講通知與溢扣，和扣費依據無關）。→ system prompt 加上條號只寫到資料或查詢寫到的層級、不自己補項款，繳款書與所得類別代號也不寫；`withholding` 的補充保費扣取範圍逐款標註；`accounting-setup` 的義務表寫明 2,000 元免辦並改成第 69 條第 3 款、第 71 條第 2 項。

**第 3 輪（2026-12-03 22:51–22:58，main 2eaf7ac）**：上架前完整 `pnpm test` web 689 項、runtime 331 項通過，`pnpm typecheck` 通過。同樣四個情境，skill、記憶、統編 MCP、腳本、假日工具都照常使用，金額與日期和前兩輪一致。設定、暫繳、行事曆三段的條號都只寫到資料寫到的層級（第 69 條、健保法第 31 條不再自己補款），暫繳 2,000 元免辦寫「依財政部規定」、沒有補函號；行事曆另引的所得稅法第 94-1 條（網路申報得免填發）查證正確。

**已知問題**（不再追第 4 輪）：租金扣繳那段仍寫了所得類別「51」與「繳款書（15H）」（上一輪是 15B，代號不穩定，可見是憑印象），並引補充保費辦法「第 3 條第 1 項第 5 款」（租金是第 6 款）。system prompt 已明文禁止，這是模型對項款與代號的記憶偏誤；正式版本由執業專業人士提供內容時，可考慮在 `withholding` 寫出繳款書正式名稱與補充保費辦法第 3 條的逐款對照，讓模型有資料可引。
