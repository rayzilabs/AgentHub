# 智財商標顧問：調查報告（KAN-36 階段一）

> 調查日：2026-12-29。星數、最後更新日、授權是當天用 `gh api repos/<repo>` 查的；資料源是當天在本機與一台暫時的 E2B 代管機器（`agenthub-mcp` 範本，出口 IP 34.145.25.202，測完已刪除）實測的結果。法條是當天用本機啟動的 `taiwan-law` 套件（`apps/web/demo/hosted-mcp/taiwan-law/`）從全國法規資料庫查的；寫進 `references/` 前，階段三會再逐條核對。
>
> **這位顧問不上架**：照單上規定，做到「內容完成、測試通過」就停，不跑 `seed-business-agents.ts`、不在正式站驗收（見最後一節）。

## 結論

- **骨架有現成的好來源**：`anthropics/claude-for-legal` 的 `ip-legal` plugin（Apache-2.0，2026-12-28 還在更新）有 11 個 skill，涵蓋商標檢索、FTO（會不會踩到別人專利）、發明揭露初篩、侵權分流、警告函（寄出與收到）、平台下架通知、IP 條款、開源授權、智財清單與期限。企業法務顧問已經用過同一個 repo 的其他 plugin，`NOTICE.md` 寫法可以照抄。它的毛病是**完全美國法**（Lanham Act、DuPont 因素、DMCA §512、§101、TTAB），而且是寫給律師事務所與企業法務長，不是給老闆。所以只拿流程與原則，法條、程序、費用全部換成台灣，口吻改成給老闆。
- **商標檢索的方法**另外參考 `jordanteague/TMrex`（MIT）：一次跑「完全相同、每個字、變體、合成字、相近拼法、外文翻譯、同義詞」一組查詢，數同類裡共用某個字的商標有多少（越多代表那個字越弱），**「能不能註冊」和「會不會被告」分開判斷**。
- **台灣沒有現成的智財 skill 或 MCP**：GitHub、官方 MCP Registry 都沒有不用金鑰、資料來自官方的台灣商標或專利 MCP。唯一一個台灣專利 MCP（`aa0101181514/tw-patent-mcp`）是 Elastic License 2.0（不是開源授權），而且要使用者自己申請 GPSS 驗證碼。
- **智財局資料源，E2B 實測**：

  | 資料 | 官方來源 | E2B | 能不能程式查 |
  |---|---|---|---|
  | 商標申請案、商標權狀態（名稱、類別、商品、權利人、專用期限、異議評定廢止狀態） | 智財局「專利商標開放資料」API `cloud.tipo.gov.tw/S220/opdataapi/api/TmarkAppl`、`TmarkRights` | ✅ 連得到 | ⚠️ **要驗證碼 `tk`**。沒帶就回「驗證碼不通過，僅提供範例資料」（固定回第 1 號「林森」）。驗證碼免費，用申請書 email 到 `ipoid@tipo.gov.tw` 申請，申請書寫明是給「設計開發連結專利商標資料之軟體產品」用的 |
  | 專利狀態、年費繳納、讓與 | 同上 `PatentRights`、`PatentAnnuity`、`PatentAlteration` | ✅ | ⚠️ 同一個驗證碼 |
  | 全部案件整批下載 | 智財局 FTPS `ftps://ftp.tipo.gov.tw/`（匿名、不用帳密） | ❌ 憑證鏈不完整，curl 驗不過（本機 Windows 可以） | 一案一個 XML，商標申請案 344 萬筆、商標權 276 萬筆，整批抓下來建索引不實際 |
  | 商標檢索系統（文字近似、圖形近似、以圖找圖） | `cloud.tipo.gov.tw/S282/S282WV1/` | ✅ 頁面連得到 | ❌ **沒有公開 API**。網頁背後的 `S282BV1/api/search/wordSearch` 要頁面發的 Bearer token，不是給程式用的介面，**不用**（照之前「不繞過」的原則）；附網址請使用者自己查 |
  | 全球專利檢索系統 GPSS | `tiponet.tipo.gov.tw/gpss1/` | ❌ Cloudflare 驗證頁（本機則被擋成 `TTS_AntiProxy`） | 有 API 但要另外申請驗證碼，而且 E2B 連不到，**不做** |
  | 商標法、專利法、著作權法、營業秘密法、公平交易法、商標規費收費標準、專利規費收費辦法 | 全國法規資料庫 | ✅ | ✅ 已有 `taiwan-law`（`search_taiwan_laws`；實測查到商標規費收費標準第 2 條的現行內容，含 114 年新增的第 35 類零售服務計費與加速審查費） |
  | 智慧財產及商業法院裁判 | 司法院裁判書系統 | ✅（KAN-14 已在代管機器上驗過） | ✅ `taiwan-law` 的 `search_taiwan_judgments` 帶 `court: 智慧財產及商業法院`，實測「商標 混淆誤認之虞」「營業秘密 合理保密措施」都回 115 年 12 月的新判決 |
  | 智財局官網（審查基準、規費說明、申請流程） | `www.tipo.gov.tw` | ✅ | 拿來當 `references/` 的出處 |

- **MCP 建議**：沿用代管 `taiwan-law`（法條、規費、判決）與 `taiwan-holidays`（期限遇假日順延）。**即時商標查詢要不要做，請你決定**（第四節第 1 點）：要做就新建代管 `taiwan-ip`，由平台申請智財局驗證碼。
- **Skill 建議 7 個**（第三節），另 2 個可選。

## 一、候選比較

### Skill／agent 來源

| 來源 | ★ | 最後更新 | 授權 | 內容深度 | 台灣適用性 | 怎麼用 |
|---|---|---|---|---|---|---|
| [anthropics/claude-for-legal](https://github.com/anthropics/claude-for-legal) `ip-legal/`（11 個 skill，共約 4,800 行；`CLAUDE.md` 395 行、`agents/ip-renewal-watcher.md`） | 10,360 | 2026-12-28 | Apache-2.0 | 很深：每個 skill 都有「這是初篩，不是意見」的閘門、引用來源標示、送出前的確認、決策樹收尾 | 流程高、內容低：全是美國法與律師事務所流程（matter workspace、特權標記、approval matrix） | **主骨架**。`clearance`、`infringement-triage`、`cease-desist`（收到與寄出兩種模式）、`invention-intake`、`fto-triage`、`portfolio`、`cold-start-interview` 的流程與原則；拿掉連接器（Solve Intelligence、CourtListener、Descrybe、Slack、Drive）、斜線指令、hooks、matter workspace、特權標記 |
| [uk-agents/uk-legal-plugins](https://github.com/uk-agents/uk-legal-plugins) `ip-legal-uk/` | 20 | 2026-12-14 | Apache-2.0 | 深：同一份 ip-legal 改成英國法 | 低（英國） | 只拿來對照「美國版改成別國」時哪些段落要整段重寫（例如英國沒有 DMCA，`takedown` 改成平台檢舉與電子商務規則）。不複製內容 |
| [jordanteague/TMrex](https://github.com/jordanteague/TMrex) `skill/SKILL.md`（約 11 KB） | 14 | 2026-10-21 | MIT | 深：檢索組合、相關類別對照、擁擠程度、說明性證據、註冊與使用風險分開、高中低評等的定義、報告骨架 | 方法高、資料低（USPTO 本機資料庫、Section 2 條款） | `trademark-clearance` 的檢索方法與評等定義。USPTO 工具換成智財局商標檢索系統的查法（請使用者查、貼回結果）或 `taiwan-ip`（看你決定）；Section 2 換成商標法第 29、30 條 |
| [anthropics/knowledge-work-plugins](https://github.com/anthropics/knowledge-work-plugins) `legal/skills/` | 37,712 | 2026-12 | Apache-2.0 | — | — | 查過，**沒有智財 skill**（只有合約、NDA、法遵、供應商查核等，法務顧問已用） |
| [zhjnerv/cn-patent-agent-skills](https://github.com/zhjnerv/cn-patent-agent-skills) | 3 | 2026-12-27 | MIT | 深：中國專利說明書與請求項撰寫 | 低：中國專利法、撰寫專利說明書 | 不用。寫請求項是專利師的專業，`ip-legal` 也刻意不做；這位顧問只做「要不要申請、申請前要準備什麼」 |
| [orionoxe/patent-agent-skills](https://github.com/orionoxe/patent-agent-skills) | 1 | 2026-07-18 | Apache-2.0 | 中：專利翻譯品質檢查、審查意見答辯 | 低 | 不用（給專利事務所） |
| [chrisryugj/korean-patent-mcp](https://github.com/chrisryugj/korean-patent-mcp) | 71 | 2026-12-24 | MIT | MCP：韓國 KIPRIS 專利、商標、設計 7 個工具 | 低（韓國，要金鑰） | 只參考工具設計：`taiwan-ip` 若要做，照它把「關鍵字查」「案號查詳細」分成不同工具 |
| [riemannzeta/patent_mcp_server](https://github.com/riemannzeta/patent_mcp_server) | 91 | 2026-12-28 | MIT | MCP：USPTO 專利與商標 | 低（美國） | 不用 |

### MCP（實測）

實測方法：智財局 API 與網站直接在本機和 E2B 打；`taiwan-law` 在本機用 `start.mjs` 同樣的方式啟動（只把通行證檢查換成直接放行），送 `initialize`、`tools/list`，再呼叫 `search_taiwan_judgments` 與 `search_taiwan_laws`。現成 MCP 看了官方 MCP Registry（搜 trademark、patent、taiwan、tipo）、GitHub 與網頁搜尋帶到的 Smithery、mcp.so 列表。

| MCP／資料 | 實測結果 | 建議 |
|---|---|---|
| 代管 `taiwan-law`（KAN-14 套件） | 14 個工具。`search_taiwan_judgments` 帶法院名稱篩選智慧財產及商業法院可用；`search_taiwan_laws` 查「商標規費收費標準」回全部條文與官方網址；查「專利法 十二個月內 申請」回第 22 條（優惠期 12 個月）與第 28 條（優先權 12 個月）；查「商標法 延展」回第 33、34、47 條 | **沿用** |
| 代管 `taiwan-holidays`（KAN-15 套件） | 補助、會計顧問都在用 | **沿用**：審定書送達後的期限（例如異議期間、補繳年費）遇假日順延時用 |
| 智財局開放資料 API（Swagger 2.0 規格 `cloud.tipo.gov.tw/S220/opdata/api/file/oas`，15 支：`TmarkAppl`、`TmarkRights`、`TmarkChange`、`TmarkDivide`、`TmarkPriority`、`TmarkPics`、`PatentPub`、`PatentAppl`、`PatentRights`、`PatentAnnuity`、`PatentAlteration`…） | 本機與 E2B 都回 HTTP 200（E2B 3.1 秒）。參數有 `tmarkname`（商標名稱）、`goodclasscode`（類別）、`applnamec`（申請人）、`examno`（註冊號）、`deadlinebdate`（專用期限起）等；**`tk` 是必填**，沒帶只回範例資料。`tmarkname` 是部分比對還是完全比對，要拿到驗證碼才能驗 | 第四節第 1 點 |
| 智財局 FTPS | 本機匿名連得上，資料夾有每個資料集的 `Index.xml`（只有案號）與一案一個 XML（有名稱、商品、**類似組群碼**、權利人）；E2B 上 curl 驗不過憑證 | 不做（整批抓 300 多萬個小檔不實際） |
| 智財局商標檢索系統背後的 API | 有 `wordSearch`（文字近似）、`picPathSearch`（圖形路徑）、`similarImg`（以圖找圖）；不帶頁面的 token 回 400 | **不用**：不是公開介面，要模擬網頁的 token |
| GPSS API | E2B 回 Cloudflare 驗證頁 | 不做 |
| `aa0101181514/tw-patent-mcp` | 沒實際跑（授權不符就排除） | 排除：Elastic License 2.0，要使用者自己的 GPSS 與 EPO 金鑰 |
| MarkMesh、Antevo、GoalieIP、Clarivate CompuMark、Apify `ip-patent-trademark-mcp` | 沒實際跑 | 排除：第三方服務，多數要帳號或付費；MarkMesh、Antevo 說涵蓋 30～50 個國家的商標資料庫，但資料經第三方，不符合資料來源原則 |

### 官方網站（`references/` 的出處）

法令與公文依著作權法第 9 條不受著作權保護；智財局網站的說明與開放資料依《政府資料開放授權條款－第 1 版》使用，要註明出處。

| 主題 | 出處 | 重點（階段三逐條核對） |
|---|---|---|
| 商標要件與不得註冊 | 商標法第 18、29、30 條 | 識別性（說明性、通用名稱、沒有識別性）；不得註冊事由（第 30 條第 1 項第 10 款：和他人同一或類似商品的註冊商標相同或近似，有致相關消費者混淆誤認之虞） |
| 混淆誤認的判斷 | 智財局〈混淆誤認之虞審查基準〉（110 年 10 月 27 日修正生效，階段三確認是不是現行版） | 8 個參酌因素：識別性強弱、商標近似（外觀、觀念、讀音）、商品服務類似、先權利人多角化經營、實際混淆情事、相關消費者熟悉程度、申請人是否善意、其他。**這是判斷因素，不是公式**，skill 只能列因素，不能給答案 |
| 識別性 | 智財局〈商標識別性審查基準〉 | 獨創、任意、暗示、描述、通用的光譜與台灣例子 |
| 商品服務分類 | 智財局〈商品及服務分類暨相互檢索參考資料〉、商品服務名稱自動推薦（`cloud.tipo.gov.tw/S282/S282WV1/#/classification-inquiry/goodname-classification`） | 尼斯分類 45 類；**類似組群碼**是台灣判斷「商品服務類似」的主要依據（同一組群推定類似） |
| 商標權期間與維護 | 商標法第 33、34、47、63 條 | 10 年、每次延展 10 年；屆滿前 6 個月內申請延展，屆滿後 6 個月內要繳 2 倍延展註冊費；無正當事由繼續 3 年不使用可被廢止 |
| 異議、評定、廢止 | 商標法第 48、57、58、63 條 | 註冊公告日後 3 個月內異議；評定的 5 年除斥期間 |
| 商標規費 | 商標規費收費標準（全國法規資料庫 `J0070005`） | 第 1～34 類每類 3,000 元（商品 20 個以下）、第 35 類零售或批發服務 5 個以下且其他服務 20 個以下 3,000 元、電子申請減收、加速審查每類加收 6,000 元、註冊費每類 2,500 元 |
| 專利要件 | 專利法第 21～24、104、121 條 | 發明、新型、設計的定義；新穎性、進步性、產業利用性；**公開後 12 個月內申請不喪失新穎性**（第 22 條第 3 項，設計另有規定，階段三核對） |
| 專利期間與費用 | 專利法第 52、114、135 條；專利規費收費辦法 | 發明 20 年、新型 10 年、設計 15 年；申請費、實體審查費、年費、自然人與中小企業的年費減收 |
| 先前技術檢索 | 智財局 GPSS 操作說明 | 只給檢索思路與網址，請使用者自己查 |
| 著作權 | 著作權法第 10、11、12、37、65 條 | 創作完成就有著作權、不用登記；職務著作（受雇人）與出資聘人（委外）的歸屬差別；授權與讓與；合理使用的 4 個判斷基準 |
| 營業秘密 | 營業秘密法第 2、10、12、13-1 條 | 秘密性、經濟價值、**合理保密措施**三要件；民事賠償與刑事責任 |
| 收到或寄出警告函 | 公平交易委員會〈對於事業發侵害著作權、商標權或專利權警告函案件之處理原則〉（階段三核對名稱與條次） | 寄警告函前要先取得法院判決、鑑定報告，或通知可能侵權的製造商等前置程序；**寄錯了是寄件人違反公平交易法**。所以收到警告函時，先看對方有沒有照這個原則做 |
| 侵權的刑事責任 | 商標法第 95～97 條、著作權法第 91～100 條 | 哪些是告訴乃論（告訴期間 6 個月）；販賣仿冒品 |
| 邊境保護 | 商標法第 72～78 條、海關查扣規定 | 權利人可以申請海關查扣 |
| 電商平台 | 蝦皮、momo 等平台的智財權檢舉頁面 | 只附流程概要與網址，資料日期標清楚（平台會改版） |
| 商標檢索 | [商標檢索系統](https://cloud.tipo.gov.tw/S282/S282WV1/) | 使用者自己查用（文字近似、圖形近似、以圖找圖） |
| 專利檢索 | [全球專利檢索系統 GPSS](https://tiponet.tipo.gov.tw/gpss1/) | 使用者自己查用 |

## 二、排除名單

| 來源 | 原因 |
|---|---|
| `aa0101181514/tw-patent-mcp` | Elastic License 2.0（不是開源授權）；要使用者的 GPSS 與 EPO 金鑰 |
| `finrodchen/taiwan-patent-invention-skill`、`inkyle/trade-secrets-skill`、`handaas/trademark-mcp-server`、`handaas/patent-mcp-server` | 沒有授權檔（後兩個是中國資料） |
| MarkMesh（`team-markmesh/skills`，skill 本身 MIT）、Antevo、GoalieIP、Gleanmark、Clarivate CompuMark、Apify 系列 | 第三方服務或付費；資料不是來自官方 |
| `riemannzeta/patent_mcp_server`、`pipeworx-io/mcp-trademarks`、`jordanburke/trademark-mcp-server`、`chrisryugj/korean-patent-mcp` | 美國或韓國資料，部分要金鑰；只參考工具設計 |
| `zhjnerv/cn-patent-agent-skills`、`orionoxe/patent-agent-skills` | 撰寫專利說明書、審查意見答辯，是專利師的工作，不在這位顧問的範圍 |
| 智財局商標檢索系統背後的 API、GPSS 網站 | 不是公開 API（要模擬頁面 token）或被 Cloudflare 擋；不繞過 |
| 智財局 FTPS 整批下載 | 300 多萬個一案一檔的 XML，E2B 憑證驗不過；整批建索引不實際 |
| `ip-legal` 的 `oss-review`、`matter-workspace`、`customize` | 開源授權檢查只對軟體公司有用（見可選第 9 項）；matter workspace 是律師事務所多客戶隔離；customize 是改 plugin 設定 |
| `ip-legal` 的 `takedown`（DMCA §512） | 台灣沒有 DMCA 那種通知與反通知制度；平台檢舉的部分併進 `ip-dispute-response` |
| `ip-legal` 的 `fto-triage` 的請求項比對（claim chart） | 逐項比對請求項要專利師；只留「上市前要不要做 FTO、怎麼找專利師」 |

## 三、推薦清單

**共通做法**：每個 skill 開頭先 `memory_read` 專案記憶 `ip-playbook`（公司產業、品牌與商標清單、專利與設計、委外與員工創作的情況、有沒有合作的商標代理人或專利師），沒有就先問 2～3 個問題。條號一律用 `taiwan-law` 查證、附官方網址；規費、期間、審查時間都附出處與「資料截至」。**不下侵權結論**：只寫「風險高／中／低」與依據，最後一段一律寫「什麼情況要找商標代理人、專利師或律師」。碰到合約條款的文字就說「合約條款請法務顧問看」；員工的保密、競業條款與離職說「請人資顧問」；品牌名字好不好聽、好不好記說「請行銷顧問」。

### Skill（建議 7 個，另 2 個可選）

| # | skill | 什麼情況用 | 合併哪些來源 | 台灣化要做什麼 |
|---|---|---|---|---|
| 1 | `ip-setup` 智財設定訪談 | 第一次使用、公司有新品牌或新產品，或其他 skill 發現沒有 `ip-playbook` | `ip-legal` 的 `cold-start-interview`（Part 1 智財種類、Part 4 執法態度、Part 5 什麼時候升級）；法務 `legal-setup` 的寫法 | 問：產業與主要商品；已有的商標（註冊號、類別、專用期限）、專利或設計（證書號、年費繳到哪年）；有沒有委外設計、程式、文案；員工會不會接觸配方、客戶名單、原始碼；碰到仿冒想多積極處理（先溝通／寄警告函／提告）；有沒有合作代理人或專利師、預算。寫進 project 記憶 `ip-playbook`，期限一起記，之後由 `trademark-filing` 提醒 |
| 2 | `trademark-clearance` 取名前檢索與可註冊性 | 要取品牌名、產品名、店名，想知道「能不能註冊、會不會撞到別人」 | `ip-legal` 的 `clearance`（初篩不是意見、相鄰類別一定要掃、因素清單）；TMrex（檢索組合、擁擠程度、說明性證據、註冊與使用風險分開、高中低定義） | 識別性光譜用商標識別性審查基準的台灣例子；不得註冊事由換成商標法第 30 條；近似判斷用混淆誤認之虞審查基準的 8 個因素（外觀、讀音、觀念，中文、英文、台語讀音、注音與拼音的差異）；**商品類似用類似組群碼**；檢索組合寫成「請你到商標檢索系統依序查這幾組，把結果貼回來」（有 `taiwan-ip` 時自己查）；公司名稱、網域名稱、社群帳號的使用情況另外查（公司名稱可借用 `taiwan-company`，但它是交易對象查核顧問的 MCP，要不要掛請你決定，見第四節第 4 點） |
| 3 | `trademark-filing` 商標申請、維護與期限 | 決定申請了，要知道類別怎麼選、費用、流程、多久下來；或收到核駁先行通知、要延展、被異議、擔心被廢止 | `ip-legal` 的 `portfolio`（期限計算、清單、到期前提醒）與 `ip-renewal-watcher` 的 90 天提醒 | 申請流程（電子申請、審查期間、核駁先行通知與答辯期限、核准審定後 2 個月內繳註冊費）；規費照商標規費收費標準算（附 `scripts/` 試算：類別數 × 商品數）；10 年延展與 2 倍延展費；3 年不使用廢止（留使用證據）；異議 3 個月；期限用 `taiwan-holidays` 順延；到期日寫回 `ip-playbook` |
| 4 | `patent-strategy` 專利要不要申請、申請哪一種 | 開發了新產品或新做法，想知道該不該申請專利、發明／新型／設計差在哪、先公開會不會出問題、上市前會不會踩到別人專利 | `ip-legal` 的 `invention-intake`（揭露初篩：新穎性、進步性、時限、能不能被發現、策略價值）與 `fto-triage`（只留「什麼時候該做 FTO」與檢索思路） | 三種專利的保護對象、審查方式（新型是形式審查，警告別人前要先提示新型專利技術報告，第 116 條）、期間、費用與年費減收；**優惠期**（專利法第 22 條第 3 項 12 個月，設計另計）與優先權 12 個月；「先展覽、先募資、先上架再申請」的風險；營業秘密和專利二選一的取捨；GPSS 的檢索思路（關鍵字、IPC 分類號、競爭對手名稱）與網址；**不寫請求項** |
| 5 | `copyright-ownership` 著作權歸屬與素材使用 | 委外做 Logo、網站、影片、程式，或員工做的東西，想知道著作權是誰的；要用網路上的圖片、字型、音樂、AI 生成內容 | `ip-legal` 的 `ip-clause-review`（Step 2「讓與缺口」是最優先的檢查）、`infringement-triage` 的著作權模式 | 著作權法第 11 條（職務著作）與第 12 條（出資聘人）的差別、「有約定才歸公司」；讓與和授權的差別；著作人格權不能讓與（約定不行使）；圖庫、字型、音樂授權範圍；AI 生成內容的著作權（智財局函釋，階段三查）；合理使用 4 個基準。**合約條款的寫法交給法務顧問**，這裡只說「應該約定什麼、沒約定會怎樣」 |
| 6 | `trade-secrets` 營業秘密保護 | 公司有配方、製程、客戶名單、報價、原始碼，想知道怎麼保護；懷疑員工或合作廠商帶走資料 | `ip-legal` 的 `infringement-triage` 營業秘密模式（是不是秘密、合理保密措施）；`cease-desist` 的保全證據 | 營業秘密法第 2 條三要件；**合理保密措施**的清單（分級標示、存取權限、保密協議、離職交接、log）並用智慧財產及商業法院判決說明法院怎麼看（`search_taiwan_judgments`）；懷疑外洩時先保全證據、不要自己翻員工信箱（個資與妨害秘密）；刑事（第 13-1 條）與民事。**員工的保密、競業條款與離職手續交給人資顧問**（勞基法第 9-1 條競業禁止的要件歸人資） |
| 7 | `ip-dispute-response` 收到或要寄出侵權警告函 | 收到警告函、律師函、存證信函、電商平台下架通知；或發現別人仿冒自己的商標、盜用自己的圖片 | `ip-legal` 的 `cease-desist`（收到模式 Step 1～6 的拆解與選項 A～F、寄出模式的「寄出前一定要確認」）、`infringement-triage`（忽略／溫和溝通／警告函／提告四級）、`takedown` 的平台檢舉部分 | 收到時：先查對方權利是不是真的有效（商標註冊號、專用期限、指定商品；專利證書號、年費有沒有繳）、對方有沒有照**公平會警告函處理原則**做、期限怎麼算；選項（立即停止並回函、協商授權或共存、回函否認、不回但保全、反過來提異議評定或舉發）；刑事告訴的可能。寄出時：先確認自己的權利、照公平會處理原則的前置程序；平台檢舉流程概要。**一律不下侵權結論**；回函或存證信函的正式寫法交給法務顧問的 `legal-letter` |
| 8 | `ip-portfolio` 智財清單與期限總表（可選） | 公司商標、專利多，要一次看哪些快到期、哪些沒在用 | `ip-legal` 的 `portfolio` Mode 1～5、`ip-renewal-watcher` | 不做的話：清單存在 `ip-playbook`，期限提醒併進 `trademark-filing`（專利年費併進 `patent-strategy`） |
| 9 | `oss-license-check` 開源授權檢查（可選） | 軟體公司的產品用了開源套件，想知道要不要公開原始碼、怎麼標示 | `ip-legal` 的 `oss-review` | 授權條款本身是國際通用的（GPL、MIT、Apache），台灣化主要是著作權法上的授權解釋。目標使用者多半不是軟體公司，**我建議不做** |

**取捨建議**：做 1～7，第 8 個併進 `ip-setup` 與 `trademark-filing`，第 9 個不做。中小企業最常問的是「這個名字能不能用」「要不要申請專利」「委外做的 Logo 是誰的」「收到警告函怎麼辦」，7 個就涵蓋了。

### MCP

| name | 做法 | 用在 |
|---|---|---|
| `taiwan-law` | 沿用 KAN-14 代管套件 | 商標法、專利法、著作權法、營業秘密法、公平交易法、規費標準的條文；智慧財產及商業法院判決 |
| `taiwan-holidays` | 沿用 KAN-15 代管套件 | 期限遇假日順延 |
| `taiwan-ip`（新，看你決定） | 新代管套件 `apps/web/demo/hosted-mcp/taiwan-ip/`，Python 標準函式庫，照 `taiwan-counterparty` 的金鑰寫法（`hosted_mcp_secrets` 存 `TIPO_API_TOKEN`） | `search_trademarks`（名稱、類別、申請人，查申請案與註冊案）、`get_trademark`（案號或註冊號：狀態、指定商品與類似組群、專用期限、異議評定廢止狀態）、`get_patent_status`（證書號：權利狀態、年費繳到哪年）。每個工具回資料來源網址、資料日期、查詢時間；**沒有驗證碼時回「尚未設定智財局驗證碼」並附商標檢索系統網址**，不影響其他工具 |

**名額**：每位顧問的每個代管 MCP 各占一台機器。只掛 `taiwan-law`、`taiwan-holidays` 是 2 台，加 `taiwan-ip` 是 3 台。這一輪 KAN-37～41 也在開新顧問，上架那張單要先確認 Demo 創作者的 20 台上限夠不夠（這張單不上架，不受影響）。

### 資料來源與更新方式

| 資料 | 放在哪 | 符合 | 誰更新、多久一次 |
|---|---|---|---|
| 法條、規費標準、判決 | 代管 `taiwan-law` | (a)＋(b) | KAN-14 每月重建法規；判決即時查 |
| 商標、專利案件資料 | 代管 `taiwan-ip` 即時查智財局 API（看你決定） | (b) | 即時查不存副本；驗證碼效期到了要換（申請書沒寫效期，拿到時確認） |
| 審查基準重點、流程、期限、費用說明、查詢網址 | skill 的 `references/`（每份標「資料截至」） | (a) | 我們更新；法規修正或智財局改版時改 |

### system prompt 參考

- 角色：「在台灣做了十五年商標與專利實務，待過專利商標事務所與科技公司法務智財組，常幫中小企業取名、申請商標、處理仿冒與警告函」。
- 工作方法：讀記憶 → 釐清是商標、專利、著作權還是營業秘密，以及使用者是權利人還是被指控的一方 → 挑 skill → 條號用 `taiwan-law` 查 → 輸出（結論與風險高中低、依據、下一步、什麼時候要找專業人士）。
- 原則：**不下侵權或近似的確定結論**，只列判斷因素與風險；規費、期限、審查時間附出處與資料日期；查不到就說查不到；不寫專利請求項；合約條款交法務、員工條款交人資、品牌好不好聽交行銷。
- 參考寫法：`ip-legal/CLAUDE.md` 的「每個產出都是給專業人士看的草稿」「送出前要確認」；法務、交易對象查核顧問的 system prompt 結構。
- 聲明句和其他顧問一致：「以下為一般性分析，不構成正式法律、財務或授信意見」。

## 四、要你決定的事

1. **即時商標查詢**：智財局開放資料 API 能查商標名稱、類別、權利人、專用期限，但要驗證碼；驗證碼免費，用申請書 email 給智財局，申請書寫明是給「連結專利商標資料之軟體產品」用的。和交易對象查核顧問的環境部金鑰同一種情況（由平台申請、存在代管機器，租用者不用做事）。
   - **A**：平台申請驗證碼，新建代管 `taiwan-ip`。驗證碼還沒拿到前，工具回「尚未設定」並附商標檢索系統網址，顧問改成請使用者自己查、貼回結果。
   - **B**：不做即時查詢，`trademark-clearance` 只給檢索組合與網址，請使用者自己查完貼回來（近似判斷仍由顧問做）。
   - 我建議 **A**，但需要你（或公司）填申請書寄給智財局。**要注意**：這個 API 只能用欄位篩選，沒有「文字近似」功能，近似還是靠顧問產生多組查詢再判斷；`tmarkname` 是部分比對還是完全比對，要拿到驗證碼才能驗，萬一只能完全比對，查詢的價值會打折。智財局網站的「文字近似、圖形近似」只能請使用者自己用。
   - 選 A 的話，這張單先做到「沒有驗證碼也能完整運作」，拿到驗證碼後再實測回應格式（和環境部那次一樣）。
2. **Skill 數量**：建議做 7 個核心（`ip-setup`、`trademark-clearance`、`trademark-filing`、`patent-strategy`、`copyright-ownership`、`trade-secrets`、`ip-dispute-response`），第 8 個併進 1、3，第 9 個不做。
3. **警告函的界線**：`ip-dispute-response` 負責判斷（對方權利有效嗎、有沒有照公平會原則、選哪個應對方式）與回函重點；正式的回函或存證信函格式交給法務顧問的 `legal-letter`。如果你希望智財顧問自己就能寫完整回函，請告訴我。
4. **要不要掛 `taiwan-company`**：取名時順便查有沒有同名公司（公司名稱和商標是兩套制度，但同名公司常是商標爭議的起點）。掛了多 1 台機器；不掛就附商工登記查詢網址。我建議**不掛**，附網址就好。

## 五、尚未上架與日後上架要做的事

這張單做到「內容完成、測試通過」就停。之後由你另開單決定是否上架，上架時要做：

1. 確認 Demo 創作者的代管機器名額（加這位 2～3 台）。
2. 選了 `taiwan-ip` 的話：先拿到智財局驗證碼，用 Demo 創作者帳號在創作者頁面的 `taiwan-ip` 金鑰欄填 `TIPO_API_TOKEN`，實測回應格式。
3. 從 main 跑 `cd apps/web && pnpm exec tsx scripts/seed-business-agents.ts`。
4. 正式站至少 3 個情境驗收：設定訪談寫記憶、取名檢索（用記憶＋MCP）、收到商標警告函的分流（不下侵權結論、有看公平會原則、交接給法務）。
