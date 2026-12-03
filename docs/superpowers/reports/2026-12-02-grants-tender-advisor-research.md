# 政府補助與標案顧問：調查報告（KAN-24）

> 調查日：2026-12-02（民國 115 年 12 月 2 日）。星數、最後更新日、授權是當天用 `gh api repos/<repo>` 查的；MCP 與網站連線是當天實測的結果。「E2B」指在暫時的 E2B 沙盒（`agenthub-runtime` 範本，出口 IP 在美國奧勒岡）裡用 curl 測，代表顧問執行環境與代管 MCP 實際連得到什麼。

目標使用者：想申請補助、政策性貸款，或第一次投政府標案的中小企業老闆與新創團隊。職責分兩塊：**補助與融資**（找方案、比對資格、計畫書、核定後執行）與**政府標案**（找案、投標評估、讀懂招標文件、押標金與保證金、得標後履約）。界線：補助款入帳與報稅歸會計稅務顧問（KAN-23）；採購契約條款的法律風險歸法務顧問；計畫書裡的市場分析可請行銷顧問協作。

## 結論

- **流程骨架**用 `anthropics/knowledge-work-plugins/small-business/skills/grant-rfp-writer`（Apache-2.0）：先建公司檔案 → 找機會並硬篩 → **寫之前先做 go/no-go** → 先列合規對照表（compliance matrix）再寫內容 → 只用真實資料寫、缺的標出來問 → 送件前檢查、由老闆決定送出 → 追蹤核定後的義務。這套流程完全適用台灣，但內容是美國的（SAM.gov、Grants.gov、False Claims Act、8(a)），**流程留下、制度與來源全部換成台灣的**。
- **台灣採購法的內容**主要來自 `Openclaw-Metis/rfp-architect`（MIT）的 `references/taiwan-procurement.md`：招標方式、決標方式（最低標、評分及格最低標、最有利標）、評選辦法、評選委員會、招標期限，條號都有、還附「查核日 2026-10-31」。它是站在**機關**的角度寫招標文件，正好拿來教廠商讀懂招標文件、寫出對得上評選項目的服務建議書。
- **台灣補助沒有任何可用的現成 skill**：搜得到的台灣補助、標案小專案（sbir-writer、butzwang、gov-grants-radar 等）全部沒有授權檔。補助內容要從官方網站自己整理，每筆附官方網址與資料日期，放進 `references/`。
- **MCP**：沒有任何符合資料來源原則、可直接用的台灣標案或補助 MCP（現成的都是第三方伺服器，見第二節）。原本建議自建代管的 `tw-procurement` 即時查政府電子採購網，但實作時發現官網會擋 User-Agent 含「Agent」與程式化的請求，**使用者決定不做**（見第四節）。最後只掛代管的 `taiwan-law`、`taiwan-holidays`；標案改由使用者自己在官網查、把公告貼上或上傳後由顧問分析。
- **連線限制**（E2B 實測）：政府電子採購網、SBIR、全國法規資料庫、勞動部、勞動力發展署連得到；**中小及新創企業署（www.sme.gov.tw）、新創圓夢網（青創貸款）、SIIR 網站（gcis.nat.gov.tw）回 403，信保基金、國發會、工程會官網被 Cloudflare 擋**。這些來源只能由我們在 `references/` 整理重點並附網址，顧問在對話中查不到最新公告，要請使用者點官網確認。
- **時效風險很高**：現在正是 116 年度方案陸續公告的時候。例如 116 年度「企業跨域研發補助」已公告、115/12/7 17:30 截止；115 年度 SIIR 是 114/12/23 開始受理，116 年度還沒公告。skill 一律要寫「資料截至哪天」，查不到當年度須知就明講，不能拿 115 年度的數字當 116 年度的規定。

## 一、候選比較

### Skill／agent 來源

| 來源 | ★ | 最後更新 | 授權 | 內容深度 | 台灣適用性 | 怎麼用 |
|---|---|---|---|---|---|---|
| [anthropics/knowledge-work-plugins](https://github.com/anthropics/knowledge-work-plugins) `small-business/skills/grant-rfp-writer/` | 35,525（KAN-15 時） | 2026-12 | Apache-2.0 | 深：SKILL 162 行＋`org_profile` 81、`opportunity_sources` 90、`go_no_go` 125、`drafting` 129、`gotchas` 180 行（每個陷阱都有壞例子與好例子） | 流程高、內容低：SAM.gov、UEI、NAICS、8(a)、False Claims Act | **主骨架**。公司檔案改成專案記憶；機會來源改成台灣官方入口；go/no-go 的五關（資格→必要條件→合規機制→產能→勝算）照用，項目換成台灣的（公司登記、實收資本額、員工數、押標金、履約保證金、等標期）；「別捏造實績」的法律後果改成刑法偽造文書、補助追繳、採購法第 101 條停權 |
| 同上 `small-business/skills/proposal-builder/` | 同上 | 同上 | Apache-2.0 | 中：SKILL＋5 份 reference（訪談萃取、定價方法、提案結構） | 中：商業提案 | 只參考「先萃取需求再寫」與報價說明的結構，用在最有利標的服務建議書與價格 |
| [Openclaw-Metis/rfp-architect](https://github.com/Openclaw-Metis/rfp-architect) | 1 | 2026-10-31 | MIT | 深：SKILL 32 KB；`taiwan-procurement.md` 177 行、`clause-library.md` 21 KB、`review-rubric.md` 10 KB、`info-service-article5-map.md`，附評測與每版的查核紀錄 | **高**：台灣政府採購法、最有利標評選辦法、資訊服務評選及計費辦法、評選委員會組織準則，條號與版本日期齊全 | 站在機關寫 RFP。改寫成廠商的視角：讀招標文件時要找哪些條款、評選項目怎麼對應到服務建議書、哪些條款可以提疑義。法條逐條用 taiwan-law 核對 |
| [ConquestCapital/bid-manager-rfp-skills](https://github.com/ConquestCapital/bid-manager-rfp-skills) | 0 | 2026-04-07 | Apache-2.0 | 中：7 個 skill 各 7–8 KB（`ai-go-no-go` 附七類加權評分框架、`compliance-matrix-builder`、`rfp-contradiction-checker`、`win-theme-generator`、`executive-summary-generator`） | 低：英國／歐洲用語，通用 | 借 go/no-go 的加權評分表、「招標文件前後矛盾檢查」（台灣可對應到提疑義）、合規對照表欄位 |
| [serzh261/proposal-writing-skill](https://github.com/serzh261/proposal-writing-skill) | 1 | 2026-05-19 | MIT | 深：SKILL 107 行＋22 份模組（triage、discovery、color team 審查、compliance matrix） | 低：美國聯邦、州政府、8(a) | 只借「送件前分三輪審查」（粉紅隊看架構、紅隊看評分、金隊看合規）的做法，用在計畫書與服務建議書的自我檢查 |
| [x0c/tech-proposal-writing-skill](https://github.com/x0c/tech-proposal-writing-skill) | 2 | 2026-10-20 | MIT | 深：8 步工作流＋`antipatterns.md` 20 KB（寫給評審看的文件常見毛病）＋紅隊測試 | 中：簡體中文、中國語境，但「寫給外部評審的技術材料」跟 SBIR／SIIR 計畫書很像 | 借反面模式清單（空話、數字沒口徑、術語不一致、圖文不符），改寫成台灣用語，放進計畫書 skill 的自我檢查 |
| [msitarzewski/agency-agents](https://github.com/msitarzewski/agency-agents) `specialized/grant-writer.md`、`sales/sales-proposal-strategist.md` | 167,852（KAN-15 時） | 2026-11 | MIT | 中：grant-writer 511 行 | 低：美國基金會與聯邦補助 | system prompt 的角色寫法、「預算說明」與「核定後報告」的框架參考 |
| 同上 `specialized/government-digital-presales-consultant.md` | 同上 | 同上 | MIT | 中：363 行 | 低：中國政府採購（信創、等保） | 不用 |
| [greenQQQ/bidding-radar-concept](https://github.com/greenQQQ/bidding-radar-concept) | 21 | 2026-06-17 | MIT | 淺：只有設計文件（不含程式碼） | **高**：台灣標案＋補助雷達的設計、各部會補助官方入口清單、「每個判斷都要附公告原文」的防幻覺 prompt、補助配對分「符合／可能符合／不符合」兩段式 | 借補助配對的兩段式（先用規則刷掉明顯不符，再逐條比對）與官方入口清單；它建議的資料來源 g0v API 不採用（見第二節） |
| [eseckel/ai-for-grant-writing](https://github.com/eseckel/ai-for-grant-writing) | 4,202 | 2026-06-06 | CC-BY-4.0 | 清單（連結合集） | 低：美國學術補助 | 不引用內容 |
| [alirezarezvani/claude-skills](https://github.com/alirezarezvani/claude-skills) `commercial/skills/rfp-responder`、`research/grants` | 29,685（KAN-15 時） | 2026-11 | MIT | 中：Shipley 方法、RFP 反面模式 | 低 | 不另外引用，內容已被上面的來源涵蓋 |

### MCP（實測）

實測方法同 KAN-15：送 `initialize`、`tools/list`，再實際呼叫工具，並帶 `Authorization: Bearer …` 標頭。

| MCP | 授權／提供者 | 網址 | 實測結果 | 建議 |
|---|---|---|---|---|
| [com.ayskilllab/twgrants](https://twgrants.ayskilllab.com)（官方 MCP Registry） | 未公開原始碼／個人或小公司（`ayskilllab`，收款走 polar.sh） | `https://twgrants.ayskilllab.com/mcp` | 5 個工具（`search_open_grants`、`get_grant`、`upcoming_deadlines`、`screen_grants`、`next_round_forecasts`），帶 Authorization 正常，要帶 `MCP-Protocol-Version` 標頭。`search_open_grants("SBIR")` 找到 116 年度企業跨域研發補助（上限 900 萬、12/7 截止，和官方一致），但「經濟部小型企業創新研發計畫(SBIR)」寫成**補助 1,000 萬～3,000 萬元**（官方 115 年度上限是先期研究 150 萬、研究開發 1,200 萬） | **不採用**：第三方伺服器（違反資料來源原則）；資料有明顯錯誤；每個 IP 一天 300 筆，所有租用者共用平台出口 IP 會很快用完。它的「依公司條件篩選」欄位（組織型態、縣市、成立年、資本額、員工數）當作設定訪談的參考 |
| [pipeworx-io/mcp-taiwan-procurement](https://github.com/pipeworx-io/mcp-taiwan-procurement) | MIT／公司 | 套件只是轉送到 `gateway.pipeworx.io` | 程式碼裡沒有查採購網的邏輯，全部轉送到它的閘道，並引導到 `pipeworx.io/signup` | **排除**：第三方閘道、要註冊 |
| [h30190/SearchProcurementTenders](https://github.com/h30190/SearchProcurementTenders)（「查標案的 MCP」） | MIT／個人，21 ★ | 只有本機 stdio | 程式呼叫 `pcc-api.openfun.app`（g0v／OpenFun 的標案 API） | **排除**：資料來源是第三方民間服務 |
| g0v 標案 API `pcc-api.openfun.app`（[openfunltd/pcc.g0v.ronny.tw](https://github.com/openfunltd/pcc.g0v.ronny.tw)） | **沒有授權檔**／民間 | `https://pcc-api.openfun.app/api/searchbytitle?query=` | E2B 連得到，資料完整（招標、決標、更正都有） | **排除**：第三方民間服務（曾因 AI 爬蟲過載上 Cloudflare）；程式沒有授權，不能拿來改 |
| **自建 `tw-procurement`**（平台代管，見第三節） | 我們的 repo | 直接查 `web.pcc.gov.tw` | E2B 實測：招標查詢 `readTenderBasic` 200（85 KB、2.4 秒）；明細頁 303 轉址到 `searchTenderDetail`（要跟著轉址）。本機實測明細頁**不用登入**就有：預算金額、採購金額級距、招標方式、決標方式、是否訂底價、是否須繳押標金與履約保證金、廠商資格摘要、截止投標與開標時間、疑義異議申訴受理單位。決標查詢 `readTenderAgent` 可依標案名稱、機關、**得標廠商**、金額級距查 | **不採用**：官網擋程式化存取，使用者決定不做（第四節） |
| 代管 `taiwan-law`（KAN-14） | 我們的 repo | — | 已上線（法務 v5、人資 v3） | **推薦**沿用：政府採購法與子法、中小企業發展條例、產業創新條例、經濟部協助產業創新活動補助獎勵及輔導辦法都在全國法規資料庫 |
| 代管 `taiwan-holidays`（KAN-15） | 我們的 repo | — | 已上線（人資） | **可選**：工程履約期限常用「工作天」；截止投標日遇停止上班時改次一辦公日 |

### 官方網站與開放資料（`references/` 的出處）

法律、命令、公文（含招標公告、決標公告）依著作權法第 9 條不得為著作權標的，可自由利用；政府網站的其他內容依《政府資料開放授權條款》或合理使用引用，要註明出處。政府電子採購網的[著作權聲明](https://web.pcc.gov.tw/pis/prac/declarationClient/right)（105/02/19）也寫明「不得為著作權標的者，任何人均得自由利用」；該站沒有 robots.txt，也沒有禁止程式查詢的條款。

| 主題 | 出處 | E2B 連得到？ | 重點（階段三逐條以官方原文核對） |
|---|---|---|---|
| 政府標案查詢 | [政府電子採購網](https://web.pcc.gov.tw/prkms/tender/common/basic/indexTenderBasic)（工程會） | ✅ | 招標公告、公開閱覽、政府採購預告、決標公告、無法決標都查得到；另有[第 101 條停權案例](https://web.pcc.gov.tw/piat/dispute/oneOOne/indexSearch) |
| 採購開放資料 | [採購網資料集下載](https://web.pcc.gov.tw/tps/tp/OpenData/showList)；data.gov.tw [優先採購招標公告](https://data.gov.tw/dataset/6573)、[超底價決標統計](https://data.gov.tw/dataset/18348) | ✅ | 半月一份 XML，只有日期、機關、案號、名稱、招標方式、採購性質，**沒有金額與截止日**，最新一份是 2026/10/16–10/31（延遲約一個月）。不夠用，所以當時規劃 MCP 改查即時頁面（後來不做，見第四節） |
| 採購法規 | 全國法規資料庫：政府採購法、施行細則、押標金保證金暨其他擔保作業辦法、招標期限標準、投標廠商資格與特殊或巨額採購認定標準、中央機關未達公告金額採購招標辦法、最有利標評選辦法、採購契約要項 | ✅（也可用 taiwan-law） | 押標金以不逾預算金額 5% 為原則、上限 5,000 萬元（擔保辦法第 9 條）；履約保證金以不逾契約金額 10% 為原則（第 15 條）。廠商投標時最常因押標金與資格文件被判不合格 |
| 招標文件與契約範本 | 工程會[招標文件範本](https://www.pcc.gov.tw/content/list?eid=9807&lang=1)（投標須知、各類採購契約範本） | ❌（Cloudflare） | 本機讀得到。重點整理進 references；契約條款的法律風險交給法務 |
| SBIR（中央） | [SBIR 官網](https://sbir.sme.gov.tw/)（中小及新創企業署，執行單位中衛中心） | ✅（要帶完整的瀏覽器 User-Agent，簡短的會被 WAF 擋） | 115 年度起上限調高：先期研究 150 萬、研究開發 1,200 萬、加值應用 600 萬，新增專利申請費補助，先期研究改簡報審查（經濟部 2025/12 公告，待核對須知原文） |
| 企業跨域研發補助（116 年度） | [SBIR 公告 id=12468](https://sbir.sme.gov.tw/news/main_content?id=12468&page=1) | ✅ | 2 家以上中小企業組聯盟；每案上限 900 萬、補助款不超過總經費 50%；**補助款 ≦ 自籌款 ≦ 實收資本額**；受理至 115/12/7 17:30；執行到 116/10/15 |
| 地方型 SBIR | 各縣市經發局（例：[臺中市 115 年度申請須知](https://www.economic.taichung.gov.tw/media/1411952/01-115年度-申請須知.docx)、高雄市） | 依縣市 | 各縣市自訂；高雄 115 年度個別申請上限 100 萬、聯合 200 萬（新聞，待核對） |
| SIIR 服務業創新研發 | [SIIR 網站](https://gcis.nat.gov.tw/neo-s/)（商業發展署，執行單位中國生產力中心）、[115 年度申請說明簡報](https://gcis.nat.gov.tw/neo-s/Web/Download/115SIIR計畫申請說明_廣宣說明會簡報_FL.pdf)、[計畫書填寫技巧](https://gcis.nat.gov.tw/neo-s/Web/Download/115-1_SIIR計畫書填寫技巧_v5_FL.pdf) | ❌ 403 | 115 年度 114/12/23–115/1/30 受理；智慧化與低碳化雙主軸；低碳化主題人事費上限提高到補助款 40%、低碳化與國際化推廣宣傳費上限 60%（一般為 30%、45%，見 `grant-proposal/references/budget-rules.md`）；國際化進階創新上限 1,200 萬。116 年度尚未公告 |
| 智慧化／數位轉型 | 中小及新創企業署「提升中小企業智慧化經營效能計畫」（115 年度受理至 115/3/10）、「30 人以下數位轉型培力補助」（每人上限 1 萬、每家 10 萬，課程最晚 115/3/31） | ❌ 403 | 116 年度尚未公告 |
| 青年創業貸款 | [新創圓夢網](https://startup.sme.gov.tw/)；青年創業貸款要點 | ❌ 403 | 114/7/1 起改名並改制（取消準備金、要上創業課程［更正：20 小時或 2 學分，見第四節］、不得為其他公司負責人）；115/7/1 起 9.5 成保證的歸戶上限由 100 萬提高到 150 萬、可用申請表取代計畫書；利率為郵局二年期定儲機動利率加 0.575%（多數為新聞與學校轉載，待核對要點原文） |
| 微型創業鳳凰貸款 | [勞動力發展署微型創業鳳凰網](https://emps.wda.gov.tw/) | 待測（勞發署主站 ✅） | 女性、中高齡、離島居民；最高 200 萬；95% 信用保證；利息補貼年數各來源不一，要核對 |
| 信用保證 | [中小企業信用保證基金](https://www.smeg.org.tw/) | ❌（Cloudflare） | 各類專案保證成數 |
| 人才與訓練補助 | 勞動力發展署：企業人力資源提升計畫、小型企業人力提升計畫（[要點](https://laws.mol.gov.tw/FLAW/FLAWDAT0202.aspx?id=FL072135)，113/11 修正）、各分署 | ✅ | 115 年度訓練計畫 114/12/1 起受理；經費用完即停止受理 |
| 天使投資 | [國發基金創業天使投資方案](https://www.angelinvestment.org.tw/) | 待測 | 投資不是補助，放在融資 skill 做補充 |
| 其他部會 | 文化部獎補助資訊網、客委會、原民會、農業部等 | 依網站 | 只列入口，不做細節 |
| 歷年 SBIR 核定名單 | data.gov.tw [資料集 26131](https://data.gov.tw/dataset/26131)（檔案放在 sme.gov.tw） | ❌（檔案在 sme.gov.tw） | 可做成 references 的「同業過去拿過什麼題目」，非必要 |

## 二、排除名單

| 來源 | 原因 |
|---|---|
| com.ayskilllab/twgrants | 第三方伺服器；SBIR 補助金額寫錯；每 IP 每日 300 筆共用額度 |
| pipeworx-io/mcp-taiwan-procurement | 只是轉送到第三方閘道，要註冊 |
| h30190/SearchProcurementTenders、g0v `pcc-api.openfun.app`／`pcc.g0v.ronny.tw` | 資料來自第三方民間服務；g0v API 的程式沒有授權檔 |
| Mark-Tzeng/sbir-writer、tommyliu2009/butzwang、gaskhuang/gov-grants-radar、NitaWu1009/ai-subsidies、mannowork/subsidy-application-dashboard、mlwmlw/pcc、ct19051915/taiwan-grant-watch、各種採購網爬蟲（wstone302、muyi-chen、RaptorChin…） | 沒有授權檔 |
| ganlin770/nsfc-nssfc-grant-writing | 沒有授權檔；內容是中國國家自然科學基金 |
| UABGH-Emerging-Technologies/Grant_Guide_Publication | GPL-3.0（要相同授權），內容是 NIH |
| agency-agents `government-digital-presales-consultant`、`loan-officer-assistant` | 中國政府採購（信創、等保）；美國房貸 |
| 政府電子採購網 OpenData XML | 欄位太少、延遲一個月，不夠做「現在能投的案子」 |
| 國外採購／補助 MCP（TED、SAM.gov、Grants.gov、日本 jGrants、加拿大 grantcompass…） | 不是台灣制度 |

## 三、推薦清單

**共通做法**：每個 skill 開頭先 `memory_read` 專案記憶 `grants-playbook`；沒有的話先問 3–5 個會改變答案的問題（產業、實收資本額、員工投保人數、設立日期、所在縣市）。法條用 taiwan-law 核對條號；方案額度、比例、期限一律附**官方網址與資料日期**，`references/` 裡每個方案都有「資料截至」欄。查不到當年度須知時明講「116 年度須知尚未公告，以下是 115 年度的規定，僅供準備方向參考」。

### Skill（建議 8 個，其中 1 個可選）

| # | skill | 什麼情況用 | 合併哪些來源 | 台灣化要做什麼 |
|---|---|---|---|---|
| 1 | `grants-setup` 公司設定訪談 | 第一次使用，或公司資本額、人數、營業項目有變 | grant-rfp-writer `org_profile.md`；KAN-15 `hr-setup` 的格式；twgrants 的篩選欄位 | 問會決定資格的事：組織型態（公司／商業登記／有限合夥）、統編與設立日期、**實收資本額**、員工投保人數（中小企業認定標準）、營業額、所在縣市、產業與營業項目代碼、研發題目與成熟度、過去拿過哪些補助（同一題目不得重複補助）、有沒有欠稅或違反勞動法令紀錄、能拿出多少自籌款；標案面：有沒有工商憑證、採購網廠商帳號、過去得標紀錄、承攬能力（技師、專任工程人員、營造業登記）。問完寫進 project 記憶 `grants-playbook` |
| 2 | `grant-matching` 找補助與資格比對 | 「我可以申請什麼補助」「這個補助我符合嗎」 | grant-rfp-writer Step 2–3 與 `go_no_go.md`（第 1、2 關）、`opportunity_sources.md` 的結構；greenQQQ 的兩段式配對與官方入口清單 | `references/programs.md`：中央與地方方案目錄（SBIR、地方型 SBIR、企業跨域研發、SIIR、智慧化經營、勞動部訓練補助、各部會），每筆寫主管機關、對象、補助上限與比例、自籌款規則、常見排除條件、受理期間、官方網址、資料截至。輸出分「符合／可能符合（缺什麼資料）／不符合（哪一條）」，每一條附須知原文依據 |
| 3 | `grant-proposal` 計畫書撰寫與自我審查 | 寫 SBIR／SIIR／地方型 SBIR 計畫書或簡報、改計畫書、預算怎麼編 | grant-rfp-writer `drafting.md`（先合規對照再寫、照評分權重分配篇幅、缺資料標出來）與 `gotchas.md`；x0c 的反面模式清單；serzh261 的三輪審查 | 依各方案的計畫書格式與審查重點排大綱；經費科目規則（人事費、材料費、委託研究、設備使用費的上限與認列方式）；**補助款 ≦ 自籌款**、配合款比例；SBIR 先期研究改簡報的準備；常見退件與低分原因（創新性講不清、市場數字沒來源、經費比例不合、文件缺漏）；市場分析段落可請行銷顧問協作 |
| 4 | `grant-execution` 核定後執行與結案 | 拿到補助後簽約、請款、變更、期中期末報告、查核、被追繳 | grant-rfp-writer Step 7（核定後義務比得標更常出事）；agency-agents grant-writer 的核定後報告框架 | 簽約期限、撥款分期與保證（本票或履約保證）、經費要專款專用、憑證規定、計畫變更要事先申請、期中期末審查、成果追蹤（營收、就業）；違約時的追繳與停權。入帳與報稅明講交給會計稅務顧問 |
| 5 | `policy-loans` 政策性貸款與信保 | 「創業要借錢」「青創貸款怎麼申請」「要不要找信保」 | 無現成來源，依官方要點自寫；grant-rfp-writer 的資格硬篩邏輯 | 青年創業貸款（114/7 新制、115/7 修正）、微型創業鳳凰貸款、中小企業信保與各專案貸款、國發基金天使投資（投資不是補助）。每項列資格、額度、保證成數、利率算法、要準備的文件；利息用 python 算並附利率資料日期；銀行審核實務（負責人信用、營運實績）與「這種情況要找會計師或銀行」 |
| 6 | `tender-search` 找標案與投標評估 | 「有什麼標案適合我們」「這個案子要不要投」「這類案子通常多少錢得標、誰得標」 | grant-rfp-writer `go_no_go.md`；ConquestCapital `ai-go-no-go` 的加權評分；greenQQQ 的「每個判斷附公告原文」 | （定案）顧問組好官網查詢網址，使用者自己查後貼上或上傳公告明細與決標公告，顧問再分析；go/no-go 看：廠商資格（基本、特定資格）、押標金與履約保證金金額、等標期夠不夠準備、決標方式（最低標或最有利標）、是否訂底價、履約期限與地點、是否須技師簽證；結論寫「投／有條件投／不投」與理由 |
| 7 | `tender-bid` 讀懂招標文件與準備投標 | 讀投標須知、準備資格文件與押標金、寫服務建議書、評選簡報、對條款提疑義 | rfp-architect `taiwan-procurement.md`、`review-rubric.md`、`clause-library.md`（改成廠商視角）；ConquestCapital `compliance-matrix-builder`、`rfp-contradiction-checker`；grant-rfp-writer 的合規對照表；工程會投標須知範本 | 合規對照表（投標須知每一項 → 要附的文件）；押標金繳納方式與不發還情形（採購法第 31 條）；最有利標的評選項目與配分 → 服務建議書章節；常見不合格原因（文件過期、押標金不足、標價清單錯、未簽章）；等標期與疑義、異議、申訴的期限（採購法第 41、75、76 條）；採購契約範本重點（付款、逾期違約金、驗收、保固），法律風險交給法務 |
| 8 | `tender-performance` 得標後履約與停權風險（可選） | 得標後簽約、履約保證、驗收、計價、逾期、被機關通知要刊登政府採購公報 | 自寫，依採購法與採購契約要項 | 履約保證金與保固保證金退還、分批驗收與估驗計價、逾期違約金上限、契約變更、**採購法第 101 條停權**（刊登公報、停權期間）與第 102 條異議申訴；這是第一次得標的小公司最容易出事的地方 |

**取捨建議**：
- 第 8 個可選。不做的話，第 101 條停權風險與履約重點縮成一段併進 `tender-bid` 的「得標後要注意」。我傾向**做**：停權期間不能投任何政府標案（更正：履約類停權是 3 個月到 1 年，借牌、不實文件才是 3 年，見第四節），小公司最常是在履約階段踩到。
- 補助的 `grant-execution` 和 `policy-loans` 也可以考慮合併，但兩者流程差很多（一個是計畫管理、一個是銀行授信），分開 description 比較好挑。

### MCP（以下是階段一的建議；定案見第四節：不做 `tw-procurement`）

| name | 做法 | 說明 |
|---|---|---|
| `tw-procurement`（新） | `{ transport: 'remote', hosted: true }`，套件放 `apps/web/demo/hosted-mcp/tw-procurement/`，Python 只用標準函式庫（同 tw-marketing） | 工具：`search_tenders`（關鍵字、機關、招標方式、公告類型、日期）、`get_tender`（明細頁解析成欄位，含押標金、資格摘要、截止與開標時間）、`search_awards`（決標公告，可依得標廠商查）；可再加 `check_debarred`（第 101 條停權查詢，可選）。每次查詢即時打官網、不存副本、限速（每秒 1 次）、回傳官方網址與查詢時間。測試用本機錄下的官方頁面當 fixture |
| `taiwan-law` | 沿用 KAN-14 的代管套件（`seed-business-agents.ts` 依名稱找套件，會為這位顧問另外部署一台） | 政府採購法及子法、中小企業發展條例、產業創新條例、補助辦法、青年創業貸款要點（若收錄於全國法規資料庫） |
| `taiwan-holidays`（可選） | 沿用 KAN-15 的代管套件 | 工程履約期限的「工作天」、截止日遇停止上班改次一辦公日。不掛的話，顧問用曆日計算並提醒「工作天要扣國定假日」 |

**代管名額**：調查時 Demo 創作者已用 5 台（人資 3、法務 1、行銷 1），上限 10 台。定案後這位顧問掛 2 台（`taiwan-law`、`taiwan-holidays`）；上限已由 KAN-23 調高到每位創作者 20 台（main 5f80134）。

### 資料來源與更新方式

依使用者定的原則：每個資料來源要嘛是 **(a)** 我們自己能更新（我們的 repo 或我們代管的 MCP，並寫明怎麼更新），要嘛是 **(b)** 直接來自政府機關的官方 API 或官方網站；不能依賴第三方個人或民間架的伺服器。

| 資料 | 放在哪 | 符合 | 誰更新、多久一次 |
|---|---|---|---|
| 招標、決標、標案明細 | 使用者自己在政府電子採購網查詢後貼上或上傳；`tender-search` 的 `references/search-guide.md` 提供組查詢網址的方法 | (b) | 官網即時資料，不經我們的程式；官網改版時更新查詢網址的參數 |
| 採購法規、補助辦法 | 代管 `taiwan-law` | (a)＋(b) | 依 KAN-14 每月重建 |
| 補助方案目錄（額度、比例、期限、官方網址） | skill 的 `references/`（我們的 repo） | (a) | 我們更新。每年 12 月到隔年 3 月新年度須知陸續公告時逐一更新；每筆有「資料截至」 |
| 貸款與信保規定 | skill 的 `references/` | (a) | 要點修正時更新（青創貸款近兩年改了兩次） |
| 招標文件與契約範本重點 | skill 的 `references/` | (a) | 工程會修正範本時更新 |
| 計畫書格式、審查重點、常見退件原因 | skill 的 `references/`，引用官方說明會簡報與填寫技巧 | (a) | 每年度新須知公告時核對 |

### 階段一時列出的資料來源疑慮（已由使用者決定，見第四節）

`tw-procurement` 是**用程式即時查官網的查詢頁與明細頁**（不是官方 API）。依據：公告屬公文、著作權法第 9 條可自由利用；採購網沒有 robots.txt、著作權聲明沒有禁止程式查詢；我們只在使用者問的時候查、限速、不存副本、附官方網址。風險是官網改版會讓解析失效。官方 OpenData 只有半月一份、欄位太少，替代不了。

### system prompt 參考

- 角色：在台灣做了十五年以上政府補助輔導與標案投標管理，輔導過 SBIR、SIIR、地方型 SBIR 申請與結案，也幫中小企業從第一次投標做到穩定得標。
- 工作方法沿用 grant-rfp-writer：先讀記憶 → 寫之前先判斷要不要做（go/no-go）→ 先列合規對照表 → 只用真實資料寫、缺的標出來問 → 送出由老闆決定。
- 原則：方案資訊一律附官方網址與資料日期；查不到當年度須知就明講；不幫忙捏造實績、營收、人員資歷（偽造文書、補助追繳、採購法第 101 條停權）；「這種情況要找輔導顧問、會計師或律師」的情境要寫清楚（大額補助的財務規劃、被追繳、異議申訴、停權）。
- 聲明句和其他顧問一致：「以下為一般性分析，不構成正式法律、財務或授信意見」。

## 四、使用者決定與實作結果（2026-12-02）

### 使用者的決定

- **Skill**：8 個全做：`grants-setup`、`grant-matching`、`grant-proposal`、`grant-execution`、`policy-loans`、`tender-search`、`tender-bid`、`tender-performance`。
- **MCP**：只掛平台代管的 `taiwan-law`、`taiwan-holidays`（2 台）。**不做 `tw-procurement`**（做法 A）：顧問不即時查政府電子採購網；`tender-search` 組好官網查詢網址，使用者查後把公告明細或決標公告貼上或上傳，顧問再分析；決標行情也由使用者查或提供。

### 為什麼不做 tw-procurement：實測結果

實作 `tw-procurement`（Python、只用標準函式庫，解析招標查詢、決標查詢與明細頁，35 項單元測試通過）後，用不同 User-Agent 打官網招標查詢頁（同一個網址）：

| User-Agent | 結果 |
|---|---|
| `Mozilla/5.0`、`Mozilla/5.0 (X11; Linux x86_64)`、`Mozilla/5.0 tw-procurement`、一般瀏覽器 UA、Googlebot 的 UA | 200 |
| `Mozilla/5.0 AgentHub`、`Mozilla/5.0 Agent`、`Mozilla/5.0 (compatible; AgentHub-tw-procurement/1.0)`、`curl/8.0`、`Python-urllib/3.12` | **HTTP 500** |

robots.txt 與著作權聲明沒有寫，但伺服器端看起來刻意擋 AI 代理與程式化存取。改用瀏覽器 UA 或刻意避開「Agent」字樣都等於繞過網站管理者的限制，主工作區與使用者同意不這樣做。套件與測試沒有合併進 main。

**日後取得工程會同意時怎麼接回**：
1. 先取得行政院公共工程委員會（政府電子採購網客服 0800-080-512）書面同意程式化查詢，或改用工程會提供的官方 API。
2. 套件放 `apps/web/demo/hosted-mcp/tw-procurement/`，照 `tw-marketing` 的 Python 範本（mcp 2.3.0 `MCPServer` + 平台通行證驗證）。設計：`search_tenders` 組 `/prkms/tender/common/basic/readTenderBasic` 查詢（`tenderName`、`orgName`、`tenderType`、`tenderWay`、`dateType=isNow` 或 `isDate`＋西元日期、分頁參數 `d-49738-p`）；`search_awards` 組 `/prkms/tender/common/agent/readTenderAgent`（`tenderStatus=TENDER_STATUS_1`、`awardAnnounceStartDate`／`EndDate` 西元 `YYYY/MM/DD`、未登入一次最多 186 天、`gottenVendorName` 查得標廠商、分頁 `d-16396-p`）；`get_tender` 只接受 `web.pcc.gov.tw` 的 `tpam`、`atm`、`searchTenderDetail`、`QueryAtmAwardDetail` 網址，明細頁以「標籤格（`tbg_*`）＋值格（`tbg_2`、`tbg_4R`）」成對解析，決標明細另外依「廠商代碼」分段取出每家投標廠商。每次請求間隔至少 1 秒、不存副本、回傳官方網址與查詢時間，官網改版時回清楚的錯誤。
3. User-Agent 要能表明身分，不可偽裝成瀏覽器。
4. agent.json 加上 MCP、`tender-search` 改成先查再請使用者確認，`business-agents.test.ts` 加工具名稱。

### 寫內容時核對後的更正

- 停權期間：第 101 條第 1 項第 7～12 款（不訂約、驗收不合格、不保固、延誤履約、轉包、解除契約）依第 103 條是 **3 個月、6 個月或 1 年**（看 5 年內被刊登次數），不是本報告第三節寫的「一到三年」；借牌、不實文件等才是 3 年。
- 青年創業貸款的創業課程要求是 **20 小時或 2 學分**（新創圓夢網官方頁 2026-06-26 更新），網路上二手資料常寫 18 小時（那是微型創業鳳凰貸款）。
- SBIR 115 年度上限依申請須知原文確認：Phase 1 每案 150 萬元、Phase 2 個別每年 600 萬元（2 年 1,200 萬元）、Phase 2+ 個別 600 萬元；twgrants 寫的 1,000 萬～3,000 萬是聯盟上限混在一起的錯誤。
- 逾期違約金上限 20% 是工程會契約範本與採購契約要項的寫法，不是採購法條文，skill 裡寫成「以本案契約為準」。
- 微型創業鳳凰貸款、企業小頭家貸款、中小企業創新發展專案貸款、國發基金天使投資的條件，改用新創圓夢網官方頁原文，不用二手理財網站。

## 驗收

### 測試

- `apps/web/test/business-agents.test.ts`（共用規則，grants 一筆）與 `grants-advisor.test.ts`（description、跨 skill 引用路徑、`pcc_url.py` 日期驗證、不憑印象補數字的規定）。
- 2026-12-03 拿雲端測試鎖跑完整 `pnpm test`：web 46 檔 604 項通過；runtime 29 檔 331 項通過、5 項原本就略過。`pnpm typecheck` 通過。
- Codex 唯讀審查：8 項 P2、1 項 P3 全部成立並修正（main 61e4562）：SBIR 自籌款超過實收資本額的例外、聯盟期程與 Phase 2+ 月數遞減、中小企業員工數以 12 個月平均投保人數為準、期限算法（招標期限標準第 11 條、行政程序法第 48 條）、價格配分 20%～50%、公告金額邊界、「得」字解讀、查詢網址腳本的日期驗證、NOTICE 測試。
- Codex 複查 61e4562：8 項確認修好；自籌款例外還有 1 處殘留（`grants-setup` 叫其他 skill 直接套「補助款 ≦ 自籌款 ≦ 實收資本額」，會把 SBIR 可附財務規劃證明的情況錯限在資本額），改成依方案查 `eligibility.md` 第四節，並加測試（先 RED 再 GREEN）。

### 正式站驗收（2026-12-03，main 61e4562）

做法：`@test.local` 測試帳號在正式站建專案、租用顧問（掛代管 taiwan-law、taiwan-holidays），透過 API 對話，再從 `messages.tool_events`（欄位 `kind`）讀出工具紀錄；結束後刪除專案、E2B 機器與測試帳號（都已確認刪除）。第一次執行時腳本把欄位寫成 `role`，沒讀到內容，修正後重跑，以下是重跑的結果。

| 情境 | 問題 | 載入的 skill／呼叫的工具 | 結果 |
|---|---|---|---|
| 設定（記憶） | 台中、2023/5 設立、資本額 300 萬、12 個月平均投保 7 人、AI 排班客服有雛型、代表人 34 歲… | `memory_read`、`grants-setup`、`memory_write` | 寫入 project 記憶 `grants-playbook`，12 個月平均與最近一期人數分開記，中小企業認定引第 2、5 條。**問題**：「建議方向」憑印象寫了 SBIR Phase 1「上限通常 100 萬」、Phase 2「500 萬」、臺中地方型 SBIR「100 萬」，並用舊名「青年創業及啟動金貸款」 |
| 用記憶比對補助 | 可以申請哪些補助？SBIR 最多多少、自籌款要準備多少？ | `memory_read`、`grant-matching`、`read_file`（programs.md、eligibility.md）、`bash`（試算） | 沒有重問公司條件；SBIR Phase 1 150 萬、Phase 2 每年 600 萬／2 年 1,200 萬、月數遞減、自籌款超過資本額要附財務規劃證明都正確；列出 116 年度新創賦能（116/1/12 截止）與企業跨域研發補助（115/12/7 截止）。**問題**：臺中市地方型 SBIR 寫「約 100 萬元」與經發局電話，參考資料沒有 |
| MCP：法規與期限 | 115/12/2 公告、116/1/11 下午 5 點截止，異議最晚哪天？押標金上限條號？ | `memory_read`、`tender-bid`、`taiwan_law__search_taiwan_laws`（採購法第 75、30 條，施行細則）、`taiwan_law__search_taiwan_regulations`（押標金保證金暨其他擔保作業辦法）、`bash` | 等標期 41 日、異議期間 11 日、末日 12/13 星期日順延到 12/14；押標金第 9 條 5%、5,000 萬上限，附全國法規資料庫網址 |
| MCP：工作天 | 60 個工作天、116/1/18 開工當天算第一天，最晚哪天完工？ | `tender-performance`、`memory_read`、`taiwan_holidays__add_workdays`、`taiwan_holidays__count_workdays`（逐月交叉驗算） | 116/4/21（星期三），含春節、228、清明連假。**小問題**：提到「每日千分之一至三的逾期違約金」沒有出處 |
| 政策性貸款 | 300 萬週轉金可以申請青創嗎？2.3%、6 年含寬限 2 年每月繳多少？ | `memory_read`、`policy-loans`、`read_file`（loans.md）、`bash` | 資格逐項比對（未滿 8 年、18～45 歲、20 小時課程、出資 20%）；寬限期每月 5,750 元、之後每月 65,479 元；超過 150 萬要寫計畫書、保證人 1 人為原則 |

五段都載入了對的 skill、都用了記憶、沒有外國制度殘留；兩個 MCP 都被呼叫且結果正確。

### 「數字有出處」的後續修正與重跑（2026-12-03）

每一輪都是修正後拿鎖跑 `business-agents`、`grants-advisor` 兩個測試檔與 typecheck、合併、重新上架，再在正式站重跑設定與補助比對（補助比對要讀設定寫的記憶），跑完刪除專案、E2B 機器與測試帳號。

| 輪次 | 修正（main commit） | 重跑結果 |
|---|---|---|
| 2 | system prompt 規定金額、額度、比例、期限、電話只能來自參考資料、MCP 或使用者文件，查不到寫「依當年度公告」；`grants-setup` 的建議方向只寫方案名稱與理由、不寫額度；`programs.md` 註明沒列額度的縣市不寫金額與電話；`grants-setup` 改成依方案查 `eligibility.md` 第四節算自籌款上限（d8661a6） | 設定訪談不再寫額度；SBIR 額度與自籌款例外正確；電話只剩參考資料裡的 0800 專線。**仍有**：臺中地方型 SBIR 寫「通常每案約 50～100 萬元」「通常於每年 3～5 月受理」；設定訪談仍用舊名「青年創業及啟動金貸款」 |
| 3 | system prompt 加「也不能用『通常』『約』『一般』補估計值」；`grants-setup` 註明 114 年 7 月起是「青年創業貸款」（4af25df） | 貸款改用新名稱。**仍有**：臺中地方型 SBIR 額度欄寫「依臺中市當年度公告為準（通常個別申請約 100 萬元上下）」——光靠 prompt 規則擋不住，模型是在填比對表時看到那列空著就自己補 |
| 4 | 改結構、不再加規則：`programs.md` 地方型 SBIR 那列直接寫「額度與受理期間：依各縣市當年度須知（本表不列）」，拿掉臺中的例子與網址，刪掉沒有出處的「多數每年上半年受理、額度比中央小」；`grant-matching` 規定比對表的「最多可申請」「受理期間」只能抄 `programs.md` 該列原文或寫「依當年度公告」（76a910a） | 地方型 SBIR 額度欄只寫「依該縣市當年度須知」，不再補金額；SBIR、新創賦能、跨域、SIIR、小型企業人力提升計畫的額度與期限都對得到參考資料 |

另外 b88e6ae 把 grants 的 15 個 skill 檔案換行從 CRLF 改回 LF（只改換行）。最後一輪的測試：兩個測試檔 65 項通過、typecheck 通過。

### 已知問題（第 4 輪正式站，決定不再追下一輪）

1. 臺中市地方型 SBIR 的受理期間欄在括號裡補了「通常於每年第 1～2 季公告」，參考資料沒有。
2. 補助比對寫了「過件率相對穩定」，沒有出處。
3. 設定訪談寫青年創業貸款「設立未滿 5 年」，`loans.md` 是「設立登記未滿 8 年」（設定訪談不讀 `loans.md`）。
