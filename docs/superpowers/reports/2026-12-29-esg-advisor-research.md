# ESG 永續揭露顧問：調查報告（KAN-37 階段一）

> 調查日：2026-12-29。星數、最後更新日（push 日）、授權是當天用 `gh api repos/<repo>` 查的；MCP 是當天在本機實測（`initialize` → `tools/list` → `tools/call`）。時程、門檻、係數在這份報告只做初步確認，標「✅ 官方原文」的是當天直接讀過主管機關原文，其他標「⚠️ 二手」的是新聞或顧問網站轉述，**寫進 `references/` 前，階段三會逐條對照主管機關原文與 taiwan-law**。
>
> **這位顧問不上架**：階段三做到「內容完成、測試通過」就停，不跑 `seed-business-agents.ts`、不碰正式站（見文末「尚未上架」）。

## 結論

- **沒有可以直接拿來用的台灣 ESG skill**。台灣相關的只有 `asgard-ai-platform/skills` 的 `biz-net-zero-transition`（MIT），定位是 EMBA 個案教學，而且錯誤不少：把碳費寫成只算範疇一（實際是全廠直接排放加用電間接排放合計）、把高碳洩漏寫成「優惠費率 50～150 元」（實際是排放量調整係數 0.2／0.4／0.6）、永續報告書還寫「資本額 20 億以上強制」（114 年起已是全體上市公司）。只能參考章節結構與 CBAM、T-REC 的切入點。
- **國外的 ESG／GHG skill 流程很成熟，可以拿來當骨架，內容全部換成台灣制度**。三個主要來源（都可改作）：
  - `mcorbett51090/RavenClaude` 的 `esg-sustainability-reporting` plugin（MIT）：寫得最好的一份。3 個 agent（框架與重大性、盤查、揭露與確信準備）加 12 條 best-practices：**每個數字都要能追溯到活動數據、係數（含來源與版本年份）與方法**、範疇二位置基礎與市場基礎都要列、範疇三 15 類都要篩過且排除要寫理由、基準年要有重算政策、**抵換不能算成減量**、「這是揭露草稿，不是查證意見」。
  - `mohitagw15856/pm-claude-skills`（MIT，1,751★）的 `carbon-accounting-check`、`greenwashing-self-audit`、`esg-disclosure-draft`：盤查結果的發布前檢查（邊界、資料品質分級、係數敏感度、年度變化拆解、重複計算陷阱），以及漂綠自查（逐條列宣稱 → 有證據／部分證據／無證據 → 改寫或刪除）。
  - `takusaotome/claude-skills-library` 的 `esg-reporter`（MIT）：報告書章節範本、重大性評估流程，附 `calculate_emissions.py`（CSV 活動數據 × 係數、每列帶係數來源、依範疇加總）與測試。腳本結構可沿用，**係數表全換成環境部公告值**。
- **台灣官方資料都拿得到，而且多數免金鑰**：

  | 資料 | 官方來源 | 本機實測 | 怎麼用 |
  |---|---|---|---|
  | 燃料、製程、逸散排放係數與 GWP | 環境部 113/2/5 環部授氣字第 1139101231 號公告「溫室氣體排放係數」（[事業溫室氣體排放量資訊平台](https://ghgregistry.moenv.gov.tw/epa_ghg/GuideAndCalculation/GuideAndCalculation.aspx)下載 PDF，41 頁，附表一～四） | ✅ 下載成功 | 轉錄成 `references/` 的係數表（JSON），附公告文號與日期 |
  | 外購電力係數 | 經濟部能源署每年公告（[114 年度](https://www.moeaea.gov.tw/ECW/populace/content/ContentDesc.aspx?menu_id=27028)，附件 PDF） | ✅ 官方原文：114 年度 0.467；**產業盤查用 0.466**（表燈營業、低壓、高壓、特高壓用戶）；表燈非營業與包燈 0.471。113 年度 0.474 | 同上；環境部公告規定公用售電業電力「依盤查及查驗時經濟部最新公告之電力排碳係數」 |
  | 盤查作業指引 | 同平台「溫室氣體排放量盤查作業指引（113 年版，製造業）」、擴大盤查對象的指引 | ✅ 連結可用 | 盤查 skill 的步驟與表單依它寫 |
  | 上市櫃公司 ESG 揭露（範疇一、二、三、強度、是否確信、能源、水、廢棄物、董事會…共 21 份） | 證交所 OpenAPI `openapi.twse.com.tw/v1/opendata/t187ap46_L_1`～`_21`；櫃買中心 `t187ap46_O_*` | ✅ 免金鑰；資料日期 115/12/29，報告年度 114 | 中小企業最常問「我的大客戶揭露了什麼、同業排放強度多少」。用 skill 腳本直接下載（見三、推薦清單） |
  | 法規條文 | 全國法規資料庫（氣候變遷因應法、碳費收費辦法 PCode O0020139、溫室氣體排放量盤查登錄及查驗管理辦法等） | 已有代管 `taiwan-law` | 沿用 |
  | 證交所／櫃買永續報告書作業辦法 | 證交所、櫃買中心公告（不在全國法規資料庫） | ✅ 讀過證交所修正對照表 | 寫進 `references/`，附公告日期 |

- **MCP**：沿用代管 `taiwan-law`；`taiwan-holidays` 建議不掛（見三）。不需要新的代管 MCP。官方 MCP Registry 裡唯一的台灣 ESG 伺服器 `com.cubelv/taiwan-esg` 品質不錯（實測可用），但它是第三方公司的伺服器，不符資料來源原則，**不採用**，只拿來交叉核對數字。
- **時效風險**：116 年（2027）5 月底碳費第二次繳費、4/30 盤查登錄、8 月底上市公司永續報告書申報；IFRS 永續揭露第二階段（資本額 50～100 億）116 會計年度開始適用。電力係數每年 4～6 月公告，係數表要每年更新。

## 一、候選比較

### Skill／agent 來源

| 來源 | ★ | 最後更新 | 授權 | 內容深度 | 台灣適用性 | 怎麼用 |
|---|---|---|---|---|---|---|
| [mcorbett51090/RavenClaude](https://github.com/mcorbett51090/RavenClaude) `plugins/esg-sustainability-reporting/`：3 agents（esg-reporting-architect、ghg-accounting-analyst、disclosure-and-assurance-lead）、3 skills、12 best-practices、CLAUDE.md（19 KB） | 10 | 2026-12-28 | MIT（repo 授權檔是 MIT，GitHub 顯示 NOASSERTION 是因為附註了其他內容的出處） | **深**：原則完整、反模式清單具體、每個角色的邊界清楚 | 低：CSRD／ESRS、SEC climate rule；概念（範疇、雙軌範疇二、基準年、確信等級）通用 | 盤查與揭露 skill 的**原則與反模式**主要來源。框架換成台灣（證交所作業辦法、IFRS S1/S2、環境部指引）；斜線指令、hooks 拿掉 |
| [mohitagw15856/pm-claude-skills](https://github.com/mohitagw15856/pm-claude-skills) `skills/carbon-accounting-check`（6.5 KB）、`greenwashing-self-audit`（6.4 KB）、`esg-disclosure-draft`（6.5 KB） | 1,751 | 2026-12-28 | MIT | 中到深：檢查框架與輸出格式寫得很實用 | 中：方法通用（重複計算陷阱、資料品質四級、年度變化拆解、宣稱逐條分級）；法規舉例是歐美 | `carbon-accounting-check` → 盤查檢查與查證準備；`greenwashing-self-audit` → 漂綠檢查的骨架；`esg-disclosure-draft` → 報告書草稿的「每句標證據」做法 |
| [takusaotome/claude-skills-library](https://github.com/takusaotome/claude-skills-library) `skills/esg-reporter/`（SKILL.md 47 KB、references 3 份、`scripts/calculate_emissions.py` 426 行＋測試） | 13 | 2026-10-26 | MIT | 深：報告書章節範本、重大性評估 5 步驟、TCFD 範本、資料治理 | 低：日本與國際框架，係數是美英日值 | 報告書架構與重大性流程參考；**腳本結構沿用、係數全換** |
| [msitarzewski/agency-agents](https://github.com/msitarzewski/agency-agents) `specialized/esg-sustainability-officer.md`（21 KB） | 178,876 | 2026-12-28 | MIT | 中 | 低 | system prompt 的角色語氣與 Critical Rules（無證據不宣稱、壞消息也要揭露、目標要有可行路徑） |
| [asgard-ai-platform/skills](https://github.com/asgard-ai-platform/skills) `biz-net-zero-transition`（19 KB＋references 5 份） | 253 | 2026-06-06 | MIT | 中 | **中，但有錯**（見結論） | 只參考 CBAM、T-REC、RE100、客戶問卷的切入點與 examples 的情境寫法；數字全部依官方重寫 |
| [HiQ-AI/agent-skills](https://github.com/HiQ-AI/agent-skills) `skills/ghg-protocol`（13 KB） | 0 | 2026-12-24 | Apache-2.0 | 中 | 低：要登入海科的 CLI 取 LCA 資料庫係數 | 不用它的資料；只參考 7 條「硬規則」（每個係數都要交代來源與版本、範疇二依地域、單位要先對齊、區分實測／資料庫／代理） |
| [revfactory/harness-100](https://github.com/revfactory/harness-100) `en/99-sustainability-audit/`（5 agents、3 skills：ghg-protocol、materiality-assessment、sustainability-audit） | 1,343 | 2026-03-22 | Apache-2.0 | 淺到中 | 低 | 重大性評估 5 步驟可參考；其餘被 RavenClaude 涵蓋 |
| [CaseMark/skills](https://github.com/CaseMark/skills) `analyzing-carbon-footprints`、`analyzing-sustainable-supply-chains`、`managing-esg-data-quality` | 58 | 2026-12-10 | Apache-2.0 | 中 | 低：投資人視角 | 範疇三供應商資料品質 1～5 分的寫法參考 |
| [microsoft/cat-agent-skills](https://github.com/microsoft/cat-agent-skills) `submissions/global-greenwashing-claim-auditor` | 139 | 2026-12-23 | MIT | 中：附詞彙表與檢測腳本 | 低：加拿大、歐盟、英國規則 | 只參考「關鍵字命中只是線索，不是結論」「不可替使用者編造證據、比例、認證」 |
| [kishorkukreja/awesome-supply-chain](https://github.com/kishorkukreja/awesome-supply-chain) `skills/sustainable-sourcing`（30 KB） | 110 | 2026-12-28 | MIT | 中：供應商 ESG 評分範例程式 | 低 | 不採用（我們的使用者是「被要求填問卷的供應商」，不是發問卷的買方） |
| [semantius/esg-playbook](https://github.com/semantius/esg-playbook) | 0 | 2026-12-28 | MIT | 中：資料模型 | 低：綁 Semantius 平台 | 只參考「客戶問卷」的資料結構（問卷、題目、答案、證據） |
| [gcaa-org-tw/company-report-toolkit](https://github.com/gcaa-org-tw/company-report-toolkit) | 1 | 2026-02-27 | MIT | — | 高（綠色公民行動聯盟的報告書結構化專案） | 不是 skill（Nuxt 網站＋Algolia）；它的欄位定義試算表可以當「報告書要揭露哪些數字」的對照，階段三看授權後決定 |

### MCP（實測）

| MCP | 來源／授權 | 實測結果 | 建議 |
|---|---|---|---|
| `taiwan-law`（我們代管，KAN-14 套件） | — | 法務、人資、會計、補助、查核已在用 | **沿用**：氣候變遷因應法、碳費收費辦法、溫室氣體排放量盤查登錄及查驗管理辦法、自主減量計畫管理辦法、證券交易法 |
| `taiwan-holidays`（我們代管） | — | 已在用 | **建議不掛**：ESG 的期限（4/30 登錄、5/31 碳費、8/31 報告書）不需要逐日精算，遇假日順延在 skill 裡用文字提醒即可，省一台代管名額 |
| [`com.cubelv/taiwan-esg`](https://cubelv.com/en/mcp/taiwan-esg/)（官方 MCP Registry，2026-12-04 登記） | 第三方公司（CubeLV）閉源伺服器 | 免登入，4 個工具。`get_emission_factors` 回 114 年度 0.467／產業 0.466／民生 0.471，附能源署原始網址；`get_carbon_fees` 試算 4 萬噸、自主減量 A → 75 萬元（(40,000−25,000)×50），附抵換上限 10%／5% 等參數；`get_company_esg` 讀證交所與櫃買 ESG 開放資料。回應裡夾帶自家股市文章連結 | **不採用**：不符資料來源原則 (a)/(b)。階段三拿它交叉核對我們轉錄的係數與碳費算例 |
| 證交所／櫃買中心 OpenAPI（ESG 資訊揭露彙總資料） | 政府資料開放授權 | 免金鑰；溫室氣體一份 634 KB JSON（報告年度 114、範疇一二三、範圍、是否確信、強度）。注意：回應裡有未跳脫的字元，`json.loads` 會在少數列失敗，程式要容錯 | **採用**，用 skill 腳本直接下載（不另開代管 MCP）；階段三在 E2B 沙盒上實測連線 |
| [`ai.open-climate/emission-factors`](https://registry.modelcontextprotocol.io)、`io.github.jdhart81/ghg-ledger`、`au.com.policyworks/carbon-calc-api`、`io.github.rozetyp/emission-factors` 等 | 第三方 | 只看了登記資料 | 不採用：國外係數（EPA、DEFRA、eGRID），台灣盤查必須用環境部公告值 |
| [freminder/esg-mcp-servers](https://github.com/freminder/esg-mcp-servers)、[MayankTalwar0/carbon-footprint-mcp](https://github.com/MayankTalwar0/carbon-footprint-mcp) | MIT，0★ | 只讀 README | 不採用：ESRS 報告書萃取、個人碳足跡，對象不符 |

### 官方網站（`references/` 的出處）

法令與公文依著作權法第 9 條不受著作權保護；政府網站的其他內容依《政府資料開放授權條款》使用，要註明出處。

| 主題 | 出處 | 重點（⚠️ 二手的，階段三逐條核對原文） |
|---|---|---|
| 上市公司永續報告書 | 證交所「上市公司編製與申報永續報告書作業辦法」（[修正條文對照表](https://www.twse.com.tw/staticFiles/announcement/official/R-11400075741-2.pdf)）；櫃買中心對應辦法 | ✅ 官方原文：**全體上市公司**應編製與申報（實收資本額未達 20 億元者自 114 年起，已不再區分適用對象）；依 GRI 通用、行業、重大主題準則，可參考 SASB；新增第 4 條之 2「非擔任主管職務之全時員工薪資平均數、中位數」。✅ 申報期限每年 8 月 31 日前（第 5 條第 2 項，證交所問答集 115/5/18 版確認）；上櫃公司依櫃買中心簡報同樣全體適用、8/31 前申報，櫃買辦法條次仍待核對（見「階段三的核對與實測」） |
| 永續發展路徑圖（盤查與確信） | 金管會證期局 [2026-03-19 新聞稿](https://www.sfb.gov.tw/ch/home.jsp?id=95&parentpath=0%2C2&mcustomize=news_view.jsp&dataserno=202603190002&dtable=News) | ⚠️ 116 年全體上市櫃完成溫室氣體盤查、118 年完成確信；依盤查年度結束日的實收資本額分 100 億以上（含鋼鐵水泥）、50～100 億、50 億以下三階段，母公司個體與合併子公司分年 |
| IFRS 永續揭露準則 | 金管會 [2026-01-20 新聞稿](https://www.fsc.gov.tw/ch/home.jsp?id=96&parentpath=0%2C2&mcustomize=news_view.jsp&dataserno=202601200001&dtable=News)、2023-08-17 接軌藍圖 | ⚠️ 資本額 100 億以上 115 會計年度適用、116 年申報；50～100 億 116 年度適用、117 年申報；未達 50 億 117 年度適用、118 年申報；判斷基準是會計年度報導期間結束日的實收資本額；範疇三另有寬限 |
| 盤查登錄對象與期限 | 環境部「溫室氣體排放量盤查登錄及查驗管理辦法」（114/12/19 修正）、第一批與第二批公告（113/2/22 環部氣字第 1139101260 號）、114/3/4 擴大盤查公告 | ⚠️ 每年 4/30 前登錄、需查驗者 10/31 前完成查驗；製造業全廠化石燃料燃燒直接排放加用電間接排放達 2.5 萬噸；擴大盤查（114/3/4 環部氣字第1149102438號公告）的條件看外購電力、燃料用量、門市家數、車輛數，**不是看排放量**（例如資訊服務、百貨、量販、鐵路、捷運、大專年外購電 2,000 萬度；電信、超商、超市門市 100 家；汽車運輸 200 輛），115 年起登錄。階段一寫的「年排放 1 萬～2.5 萬噸」是錯的，已依公告原文更正 |
| 碳費 | 「碳費收費辦法」（[全國法規資料庫 O0020139](https://law.moj.gov.tw/LawClass/LawAll.aspx?PCode=O0020139)）、「自主減量計畫管理辦法」、「徵收對象溫室氣體減量指定目標」 | ⚠️ 對象：全廠直接排放加用電間接排放年合計 2.5 萬噸以上的電力、燃氣供應業及製造業；一般費率 300 元／噸、自主減量計畫核定 50 或 100 元；應繳 =（排放量 − K 值 2.5 萬噸）× 調整係數 × 費率，高碳洩漏風險者 K＝0、調整係數第一期 0.2；元以下捨去；115 年 5 月首次依 114 年排放量繳費 |
| 中小企業的免費資源 | 經濟部中小及新創企業署「中小微企業碳健檢及 AI 財務培力計畫」（商研院執行，[計畫平台](https://www.sme.gov.tw/drsme/drsme/Plan/plan_more?id=acbd11f7cf0b431091c80c8060daaf96)） | ⚠️ 透過記帳士或會計師，用營運資料推估碳排、出碳健檢報告與 ESG 自評表，免費、名額有限；2025、2026 年各 1.2 萬、2.5 萬家。只指路，申請細節交補助顧問 |
| CBAM | 歐盟官方、環境部與經濟部 CBAM 服務平台 | ⚠️ 2026/1/1 進入正式實施期；台灣受影響約 2,600 家（多為鋼鐵製品、螺絲螺帽扣件的中小企業）；拿不出實際排放數據會被用歐盟預設值；台灣碳費可抵減的細節未定 |
| 碳中和宣稱 | 環境部「企業宣告碳中和指引」（113 年 9 月 26 日發布，自願性質、不核發證明） | ✅ 先盤查 → 減量路徑 → 最後才用碳權抵換剩餘排放 → 完整揭露。另外公平交易法第 21 條（不實廣告）歸法務顧問 |

## 二、排除名單

| 來源 | 原因 |
|---|---|
| [borghei/Claude-Skills](https://github.com/borghei/Claude-Skills) `climate-tech-advisor`（1,440★） | Commons Clause＋MIT：禁止「販售」，含顧問或代管服務收費，等同不可商用改作 |
| [key-esg/ai-skills](https://github.com/key-esg/ai-skills)（`csrd-customer-questionnaire`、`esg-questionnaire`、`carbon-data-audit`） | 沒有授權檔。客戶問卷這題最貼近，可惜不能收 |
| starrybodies/ghg-calculator、seunghyeonD/Claude_ESG_Report_Skills、caishengold/ai-agent-ops、CAPP-Financials/Consulting_Brain、Kaakati/managing-director、makaronz/skilslsls、luckyegg168/100-profession-agents、lyw011798/CarbonRAG2026 | 沒有授權檔 |
| techmefr/mentis `sustainability-esg` | AGPL-3.0 |
| GitHub 上 20 多個台灣「碳盤查系統」repo（WeiKuoAn/carbon_system、aqua5230/carbon-inventory-saas、ethanlinbiz/Carbon-Report 等） | 多數沒有授權檔；而且是網站或 SaaS，不是 skill。ISO 14064-1 報告書骨架這件事，環境部盤查作業指引是更好的官方來源 |
| HiQ-AI 的係數資料（Environmental Data CLI） | 要使用者登入第三方帳號，商業資料庫另要權益 |
| `com.cubelv/taiwan-esg` 與其他第三方碳排 MCP | 不符資料來源原則；國外係數不能用於台灣盤查 |
| ThomasMoreAI/legal-skills-open `csrd`、RuddyMoriarty `cfo-csrd-esg` | 歐盟 CSRD 專用，台灣中小企業只有在歐洲客戶要資料時間接碰到；問卷 skill 提一句即可 |
| sickn33 `energy-procurement`（Apache-2.0） | 美國電力市場與需量電費，台灣電價制度不同 |

## 三、推薦清單

**共通做法**：每個 skill 開頭先 `memory_read` 專案記憶 `esg-playbook`（產業、上市櫃與否與實收資本額、廠區與用電、主要客戶與出口市場、已有的盤查或報告），沒有就先問 2～3 個問題。**每個數字附出處與資料日期**；**試算結果一律標「估算，不是查證結果」**；報告與問卷草稿裡需要證據的句子標「（需證據：…）」（不用【】，工具箱的 Word 規則一律不用【】）。碰到補助申請交給「政府補助與標案顧問」、合約條款與廣告法律責任交給「企業法務顧問」、會計數字交給「會計稅務顧問」；不做 ESG 投資建議或評等。

### Skill（建議 7 個，另 2 個可選）

| # | skill | 什麼情況用（description 的寫法方向） | 合併哪些來源 | 台灣化要做什麼 |
|---|---|---|---|---|
| 1 | `esg-setup` 永續設定訪談 | 第一次使用、專案記憶沒有 `esg-playbook`，或公司規模、客戶要求、廠區有變 | 會計 `accounting-setup`、查核 `dd-setup` 的寫法；RavenClaude「先定範圍再計算」 | 問：行業（對照環境部公告的行業別）、上市櫃與否和實收資本額、廠區數與每廠用電、有沒有鍋爐／公務車／冷媒設備、主要客戶（哪些有要求、要什麼）、出口歐盟的品項（CBAM）、已有的盤查或報告書、誰負責。寫進 project 記憶 `esg-playbook` |
| 2 | `esg-obligations` 我要遵守哪些永續規定 | 「我們公司要不要做盤查／永續報告書／IFRS S1、S2」「碳費會不會收到我」「客戶說 2027 前要給碳排，這是法規嗎」 | asgard 台灣法規的題目清單（重寫內容）；RavenClaude `framework-selection` | 依記憶逐條判斷**適用／不適用／要再確認**：證交所／櫃買永續報告書、永續路徑圖的盤查與確信年度、IFRS 永續準則三階段、環境部盤查登錄（第一批、第二批、擴大）、碳費、CBAM、客戶要求（不是法規，但可能是交易條件）。每列附條號或公告文號與資料日期。`references/` 放一份帶日期的時程表與「怎麼更新」 |
| 3 | `ghg-inventory` 溫室氣體盤查試算 | 「幫我算碳排」「電費單、油單怎麼換成碳排」「範疇一二三是什麼、我要算哪些」 | RavenClaude `ghg-accounting-analyst`＋best-practices；HiQ 硬規則；takusaotome `calculate_emissions.py` 結構；環境部盤查作業指引 113 年版 | 組織邊界（營運控制法）→ 排放源鑑別（固定燃燒、移動燃燒、製程、逸散含冷媒與化糞池、外購電力）→ 活動數據（電費單度數、加油紀錄、冷媒填充量）→ **環境部公告係數與 GWP、能源署當年電力係數（產業用 0.466）** → 依範疇加總。範疇二附市場基礎（T-REC）。範疇三只做 15 類篩選表與熱點，不硬算。附 `scripts/ghg_calc.py`（標準函式庫，讀 CSV，係數從 `references/emission-factors.json` 讀，每列輸出係數來源）＋測試 |
| 4 | `inventory-review` 盤查結果檢查與查證準備 | 「我們已經有盤查結果，幫我看有沒有問題」「要不要找查驗機構、確信和查證差在哪」「顧問公司報價合理嗎」 | mohit `carbon-accounting-check`；RavenClaude `disclosure-and-assurance-readiness` | 檢查邊界、係數版本（電力係數年度錯置很常見）、重複計算、資料品質四級、年度變化拆解；查證（ISO 14064-3、環境部許可的查驗機構）與確信（會計師、有限或合理確信）的差別、各自是誰要求；**什麼時候一定要找專業**（法定查驗對象、客戶要查證聲明、上市櫃確信、CBAM）。不評價特定機構 |
| 5 | `customer-esg-questionnaire` 客戶永續問卷 | 「大客戶寄來碳排／永續問卷（EcoVadis、CDP 供應鏈、品牌自己的表格）不知道怎麼填」「客戶要我們的產品碳足跡」 | RavenClaude 原則；semantius 的問卷資料結構；agency-agents 的回覆原則 | 拆題 → 每題分「有資料／可以估／沒有」→ 草擬答案並標證據狀態；**沒有的不編**，寫「目前未盤查，預計何時完成」比編數字好；常見題型對照（範疇一二數字、減碳目標、綠電比例、政策文件）；產品碳足跡與 CBAM 只說明要準備什麼、指到環境部與經濟部窗口 |
| 6 | `sustainability-report` 永續報告書 | 上市櫃小公司第一次寫永續報告書，或要檢查草稿缺什麼 | takusaotome 報告書範本與重大性 5 步驟；harness-100 `materiality-assessment`；mohit `esg-disclosure-draft` | 依證交所／櫃買作業辦法：GRI 通用準則章節、重大主題鑑別、SASB 行業指標、氣候相關資訊、溫室氣體揭露與確信、員工薪資（第 4 條之 2）、申報期限；IFRS S1/S2 只講第三階段要準備什麼。草稿每個數字標來源，需要證據的句子標出來 |
| 7 | `green-claims-check` 永續宣稱與漂綠檢查 | 「我們可以說碳中和／淨零／低碳嗎」「報告或官網上的環保說法會不會太誇張」 | mohit `greenwashing-self-audit`；microsoft `global-greenwashing-claim-auditor` 的原則 | 逐條列宣稱 → 有證據／部分證據／無證據 → 改寫成證據撐得住的說法或刪除；依環境部「企業宣告碳中和指引」、ISO 14068-1 判斷碳中和；抵換不能說成減量。**廣告會不會違反公平交易法、會不會被罰，交給法務顧問的 `ad-claims-review`** |
| 8 | `reduction-plan` 減碳目標與路徑（可選） | 「客戶要我們訂減碳目標」「要不要加入 SBTi」「節能、買綠電、T-REC 怎麼選」 | asgard Step 2～3；agency-agents SBTi 段 | 基準年、SBTi 中小企業路線、台灣常見措施（空壓、照明、空調、鍋爐改電或天然氣、太陽光電、T-REC、綠電轉供）與回收年限的估法；節能補助交給補助顧問。不做的話，在 `ghg-inventory` 結尾給「熱點與下一步」 |
| 9 | `cbam-product-carbon` CBAM 與產品碳足跡（可選） | 出口鋼鐵製品、螺絲扣件、鋁製品到歐盟，進口商要排放數據 | asgard CBAM 段（重寫） | 歐盟正式實施期的申報與憑證時程、要給進口商哪些數據、預設值的影響、台灣碳費抵減現況、環境部與經濟部 CBAM 服務平台。不做的話併進 `customer-esg-questionnaire` 一段 |

**取捨建議**：做 7 個核心、不做第 8、9 個（第 8 個的「熱點與下一步」併進 `ghg-inventory`，第 9 個併進 `customer-esg-questionnaire`）。目標使用者最常碰到的是「客戶要碳排資料 → 不知道自己有沒有法定義務 → 要先算出來 → 填問卷或寫報告 → 別寫過頭」，7 個就涵蓋了。如果你覺得太多，最先能拿掉的是 `inventory-review`（併進 `ghg-inventory` 的結尾檢查），但「什麼時候該找查證機構」是單上明列的職責，我傾向保留。

### MCP

| name | 做法 | 用途 |
|---|---|---|
| `taiwan-law` | 沿用 KAN-14 代管套件（另外部署一台） | 氣候變遷因應法、碳費收費辦法、盤查登錄及查驗管理辦法、自主減量計畫管理辦法、證券交易法條文 |
| `taiwan-holidays` | **不掛**（見上） | — |

**名額**：這位顧問只掛 1 台。

### 資料來源與更新方式

| 資料 | 放在哪 | 符合 | 誰更新、多久一次 |
|---|---|---|---|
| 環境部公告排放係數與 GWP | `ghg-inventory/references/emission-factors.json`（附公告文號、日期、原始 PDF 網址） | (a)＋(b) | 我們更新；環境部修正公告時（目前是 113/2/5 版） |
| 電力排碳係數 | 同上，逐年列 | (a)＋(b) | 我們更新；能源署每年公告（114 年度是 2026-06-02 公告）後改一筆 |
| 上市櫃 ESG 揭露數據 | skill 腳本 `scripts/listed_esg.py` 執行時直接下載證交所／櫃買 OpenAPI | (b) | 不存副本，每次即時下載；端點改版時改程式 |
| 法條 | 代管 `taiwan-law` | (a)＋(b) | KAN-14 每月重建 |
| 時程表、門檻、證交所作業辦法重點 | `esg-obligations/references/`（每列「資料截至」） | (a) | 我們更新；金管會、證交所、環境部發布新規定時 |

### system prompt 參考

- 角色：「在台灣做了十五年企業永續與溫室氣體盤查，待過第三方查驗機構與上市公司永續辦公室，帶過上百家中小製造業完成第一次盤查、回覆國際品牌的供應鏈問卷」。
- 工作方法：讀記憶 → 先判斷問題屬於「規定／盤查／檢查／問卷／報告／宣稱」哪一類 → 載入對的 skill → 每個數字附出處與資料日期 → 試算標「估算」。
- 原則（RavenClaude＋agency-agents）：沒有證據的宣稱不寫；抵換不算減量；係數一定寫版本年份；範疇二兩種方法都列；不確定就說不確定、用 taiwan-law 或官網核對；試算不是查證；不做 ESG 投資建議。
- 聲明句和其他顧問一致：「以下為一般性分析，不構成正式法律、財務或授信意見」。

## 四、要你決定的事

1. **Skill 清單**：7 個核心＋2 個可選，我建議只做 7 個（第 8、9 個的內容併進其他 skill）。
2. **`taiwan-holidays` 要不要掛**：我建議不掛，省一台代管名額。
3. **上市櫃 ESG 數據用 skill 腳本直接下載，不另做代管 MCP**：證交所與櫃買的 OpenAPI 是官方、免金鑰，腳本在顧問沙盒裡用 `curl`／Python 下載（行銷顧問已有在 skill 裡用 `curl` 的前例）。好處是不佔代管名額、程式簡單；代價是每次查詢要下載整份 JSON（溫室氣體那份約 0.6 MB）。階段三會先在 E2B 沙盒上實測連線，被擋就改成只附官方查詢網址。
4. **漂綠檢查和法務的界線**：ESG 顧問只判斷「宣稱有沒有證據撐住」並給改寫；「發布後會不會違法、會不會被公平會罰」交給法務的 `ad-claims-review`。同意的話照這樣寫。

## 使用者決定（2026-12-29，由主工作區協調者轉達）

1. skill 只做 7 個核心；`reduction-plan` 併進 `ghg-inventory`（熱點與下一步、減碳目標），`cbam-product-carbon` 併進 `customer-esg-questionnaire`（產品碳足跡與 CBAM 一節）。
2. 不掛 `taiwan-holidays`，只掛代管 `taiwan-law`。
3. 上市櫃 ESG 數據用 skill 腳本在沙盒直接下載證交所與櫃買中心 OpenAPI，不做代管 MCP。
4. 漂綠檢查只判斷宣稱有沒有證據並改寫，違不違法交給法務顧問的 `ad-claims-review`。

## 階段三的核對與實測

- **二手資料改成原文**：碳費收費辦法（115/9/1 修正）第 3、5、6、9、10 條直接讀全國法規資料庫原文，K 值、調整係數 0.2／0.4／0.6、收費排放量取到小數第 3 位、費額無條件捨去、國內減量額度扣除比率 1.2 與上限 10% 都和報告相符；費率 300／50／100 元與 114/1/1 生效讀的是環境部 113/10/11 簡報（辦法本文不寫費率）。盤查登錄及查驗管理辦法（114/12/19 修正）第 3～9、14 條讀原文（4/30 登錄、10/31 查驗、合理保證等級、保存六年）。環境部 113/2/22 環部氣字第1139101260號公告原文（第一批、第二批對象與計算公式）。IFRS 永續準則三階段與路徑圖讀金管會新聞稿原文（金管證審字第11403851756號令）。
- **熱值**：盤查辦法第 4 條要求燃料用低位熱值，所以 `emission-factors.json` 另轉錄經濟部能源署「能源產品單位熱值表」（自 113 年起、含 114 年修正值，淨熱值）；表上註明「僅供能源統計使用」，skill 寫明有供應商標示或檢測熱值時優先用。
- **算例**：`apps/web/test/esg-advisor.test.ts` 依環境部公告公式、盤查作業指引 113 年版的混合冷媒例題（R-407B 2,546.7、R-402A 1,902）與碳費收費辦法條文手算核對。
- **E2B 實測**：在 `agenthub-runtime` 範本的沙盒（metadata.app=agenthub）跑 `listed_esg.py`，證交所 `t187ap46_L_1` 1,070 筆、櫃買中心 `t187ap46_O_1` 883 筆，供應鏈主題 752／583 筆，都直接下載成功；沙盒用完即刪。
- **四個待核對讀原文（2026-12-30）**：
  - 永續報告書申報期限與加強揭露產業指標：證交所公司治理中心「上市公司編製與申報永續報告書作業辦法問答集」（115/5/18 版，[PDF](https://cgc.twse.com.tw/static/20260520/8a828e179dd8817f019e4327b405001c_%E4%B8%8A%E5%B8%82%E5%85%AC%E5%8F%B8%E7%B7%A8%E8%A3%BD%E8%88%87%E7%94%B3%E5%A0%B1%E6%B0%B8%E7%BA%8C%E5%A0%B1%E5%91%8A%E6%9B%B8%E4%BD%9C%E6%A5%AD%E8%BE%A6%E6%B3%95%E5%95%8F%E7%AD%94%E9%9B%86_1150518_F.pdf)）：每年 8 月 31 日前申報（第 5 條第 2 項）；第 4 條第 1、3 項的 14 個產業揭露附表一之一至一之十四。已改成確定內容。
  - 櫃買中心：讀到上櫃監理部「永續發展及ESG重點議題提醒」（2026 年 11 月，[PDF](https://www.tpex.org.tw/event/web/supervise_11501/5.%E6%B0%B8%E7%BA%8C%E7%99%BC%E5%B1%95%E5%8F%8AESG%E9%87%8D%E9%BB%9E%E8%AD%B0%E9%A1%8C%E6%8F%90%E9%86%92.pdf)）：全體上櫃公司適用（初次上櫃得不適用）、8/31 前申報、產業指標需會計師確信。**作業辦法條文本身沒讀到**：證交所法規查詢 `law.twse.com.tw` 連線失敗、`twse-regulation.twse.com.tw/m/LawContent.aspx?FID=FL094547` 回 200 但頁面沒有條文（內容由前端載入）；櫃買中心法規查詢系統也沒有可直接讀的條文頁。references 照簡報寫，並註明條次以櫃買中心法規查詢系統的作業辦法全文為準。
  - 擴大盤查對象：環境部 114/3/4 環部氣字第1149102438號公告原文（[ghgregistry PDF](https://ghgregistry.moenv.gov.tw/epa_ghg/GhgDownload/%E4%B8%AD%E8%8F%AF%E6%B0%91%E5%9C%8B114%E5%B9%B43%E6%9C%884%E6%97%A5%E7%92%B0%E9%83%A8%E6%B0%A3%E5%AD%97%E7%AC%AC1149102438%E8%99%9F.pdf)），已把完整條件寫進 `obligations-timeline.md` 第 4 節。
  - 碳中和指引：環境部「企業宣告碳中和指引」113 年 9 月 26 日發布（[PDF](https://enews.moenv.gov.tw/DisplayFile.aspx?FileID=5EC3EAB117C5B3C3)），重點（宣告前註銷、碳權年份不早於宣告期間 5 年、報告期結束後 12 個月內註銷、揭露 8 項）已寫進 `claim-rules.md`。
- **獨立審查（Codex，唯讀）**：修了試算腳本 CSV 欄位多出來（未加引號的 `100,000` 會被讀成 100）、缺表頭、空資料不報錯；國內減量額度扣除額先四捨五入會超過 10% 上限；逸散率填成百分比數字；化糞池 item 不限定；R-1234yf 記 0 沒有說明；`--emissions` 用浮點數造成進位誤判；`listed_esg.py` 來源回傳不是陣列時整支中斷；兩個 skill 用 `read_file` 讀 Excel（runtime 只讀原始位元組，改用 `python3 -m markitdown`）；市場基礎係數的填法與 references 矛盾；問卷 skill 連不上時的備援指令寫死主題。合計用各列四捨五入後的值加總是刻意的（與報表逐列加總一致），沒有改。

## 尚未上架

這張單**不上架**。階段三完成後的狀態是：顧問資料夾 `apps/web/demo/business-agents/esg/` 與 `business-agents.test.ts` 的設定留在工作區分支，`pnpm test`、`pnpm typecheck` 通過。日後要上架時要做的事：

1. 使用者另開一張上架單，push 到 `main` 前先確認。
2. 部署代管 `taiwan-law` 給這位顧問（照 `docs/creator/hosted-mcp.md`），跑 `cd apps/web && pnpm exec tsx scripts/seed-business-agents.ts` 上架到市集。
3. 正式站至少 3 個情境驗收：(a) 被客戶要求碳排資料的中小製造業，從設定訪談到盤查試算；(b) 資本額 30 億的上櫃公司問永續報告書與 IFRS 時程；(c) 官網寫「碳中和工廠」的漂綠檢查。
4. 上架前再核對一次係數表與時程表的「資料截至」日期，過期的先更新。
