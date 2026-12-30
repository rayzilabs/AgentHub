# 債券殖利率顧問：調查報告（KAN-41 階段一）

> 調查日：2026-12-29。星數、最後更新日、授權是當天用 `gh api repos/<repo>` 查的；資料源是當天在本機與一台暫時的 E2B 沙盒（`agenthub-runtime` 範本，出口 IP 35.203.150.191，美國；用完即刪）實測的結果；MCP 是當天實際送 `initialize`、`tools/list` 並呼叫工具測的。殖利率數字只用來說明資料長什麼樣子，不是現況；寫進 `references/` 的數字都會附資料日期。法條與稅制在階段三寫內容前，會用 taiwan-law 逐條核對。

**這位顧問尚未上架，也不會在這張單上架。** 日後上架要做的事見第六節。

## 零、先決定：顧問放在哪個資料夾（請你確認）

單上要求開工先判斷。現有結構：

| 資料夾 | 誰會讀 | 上架方式 | 測試 |
|---|---|---|---|
| `demo/agents/` | `seed-demo.ts` | 上架後**全部租進「金融科技展 Demo」專案** | `demo.test.ts` |
| `demo/business-agents/` | `seed-business-agents.ts` | 只上架到市集，不租進 Demo | `business-agents.test.ts`：檢查兩句標示、skill 清單、MCP、來源段落、中國用語、美國殘留、`資料截至` 日期，另外寫死 `domain` 必須是 `business` |

兩句標示（「示範內容…」「不構成正式法律、財務或授信意見」）對債券顧問完全適用，不用改措辭。問題只在**大類**：債券是金融，`agent.json` 應該寫 `"domain": "finance"`（市集首頁的「金融」分頁才找得到），但測試寫死 `business`。

| 選項 | 做法 | 優點 | 缺點 |
|---|---|---|---|
| **A（建議）** | 放 `business-agents/bond/`，`domain: finance`；`business-agents.test.ts` 的 `AgentSpec` 加一個選填的 `domain`（預設 `business`），債券填 `finance` | 上架腳本、讀檔程式都不用改；所有內容檢查（標示、來源、殘留、日期）照用；日後上架只要跑既有的 `seed-business-agents.ts` | 資料夾名稱叫 business，`lib/demo.ts` 的註解寫「非金融顧問」，要順手改註解 |
| B | 放 `demo/agents/bond/` | 名稱上最貼切 | `seed-demo.ts` 會把它**租進 Demo 專案**，改動 Demo；違反「不上架」的精神，Demo 專案要保持原樣 |
| C | 新開 `demo/finance-agents/`，加讀檔常數、測試檔，日後要新的上架腳本（或改 `seed-business-agents.ts` 接參數） | 名稱乾淨 | 要改平台腳本，單上規定改上架腳本前先問；為一位顧問多一層結構，違反「選最簡單的實現」 |

**建議 A**：只改測試的一個欄位就能沿用全部檢查，平台程式碼不動。

## 結論

- **沒有可以直接拿來用的台灣債券 skill 或 MCP**。GitHub、官方 MCP Registry 上的債券 skill 全部以美國公債（Treasury、TIPS、CUSIP、半年付息、30/360）為例，計算方法可以沿用，**市場資料、制度、例子要全部換成台灣**。
- **計算骨架**（都可改作）：
  - `JoelLewis/finance_skills` 的 `fixed-income-sovereign`、`fixed-income-corporate`（MIT，317★）：觀念與公式最完整、每個 skill 有算到小數點的範例與 `--verify` 自我驗算。
  - `howard-lynn-ye/Fin-RSI` 的 `fin-fixed-income`（MIT）：三個 skill 把「麥考利 vs 修正存續期間只差 (1+y/m)」「DV01 用含息價格」「應計利息一定要連同計息基礎、付息日程、交割日一起講」這類容易算錯的地方寫得最清楚。
  - `joselillotrax-cell/fixed-income-mcp`（MIT，已實測）：計算核心**只用 Python 標準函式庫**、用二分法求殖利率（不會像牛頓法那樣收斂到錯的根）、每次都附自我檢查（低於面額時「票面利率 < 目前殖利率 < 到期殖利率」、應計利息不得為負、解析存續期間與數值存續期間互相核對）。**建議把它的核心改作成 skill 的試算腳本**，不另外架 MCP。
- **台灣官方資料源，E2B 實測全部連得到，不用金鑰**：

  | 資料 | 官方來源 | 本機 | E2B | 取得方式 |
  |---|---|---|---|---|
  | **公債殖利率曲線**（2／5／10／20／30 年指標公債殖利率＋零息殖利率曲線） | 櫃買中心「殖利率曲線」日統計 | ✅ | ✅ | `POST https://www.tpex.org.tw/www/zh-tw/bond/govDaily2`（`date=YYYY/MM/01&fileCode=Curve&response=json`）列出當月每天的檔案；檔案用 `/www/zh-tw/api/convertToOds?f=…` 取 ODS，Python 標準函式庫（zipfile＋xml）就能解析 |
  | **公司債參考利率**（twAAA、twAA、twA、twBBB × 1 個月～10 年） | 同上，`fileCode=COCurve` | ✅ | ✅ | 同上。17 家證券商報價、去掉最高與最低後平均，以「每年付息一次、平價發行」的虛擬債券報價 |
  | 公債、金融債、普通公司債**發行資料**（票面利率、發行日、到期日、付息頻率、發行額、流通餘額、擔保、次順位說明、評等） | 櫃買中心 OpenAPI `bond_ISSBD1_data`（公債）、`ISSBD3`（金融債）、`ISSBD4`（普通公司債）等 11 種 | ✅ | ✅ | `GET https://www.tpex.org.tw/openapi/v1/bond_ISSBD1_data`，JSON，每日更新 |
  | 美國公債殖利率曲線（1 個月～30 年，par yield） | 美國財政部 Daily Treasury Par Yield Curve Rates | ✅ | ✅ | `GET https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value_month=YYYYMM`，XML |
  | 央行利率 | 中央銀行統計資料庫 `cpx.cbc.gov.tw/api/DataAPI/Get?FileName=…` | ✅ | ✅ | 可用，但**政策利率是總經顧問的範圍**；債券顧問不用 |
  | 等殖成交系統日行情、指標利率行情表 | 櫃買中心 `bond/govDaily`（`BDdys01a`、`BDdys100` 等） | ✅（清單） | 未測 | 同一套 API。第一版不需要，列為日後擴充 |
  | 中央公債年度與季發行計畫、國庫券 | 國庫署，檔案放在央行網站 | 頁面 | 未測 | PDF／Word 表格，不適合程式解析；只在 references 附網址 |

  沙盒有 python3、numpy、pandas，**沒有 scipy、xlrd**，所以腳本只用標準函式庫，殖利率曲線抓 ODS 不抓 XLS。
- **MCP 建議**：沿用代管 `taiwan-law`（證券交易法、公司法公司債章、所得稅法）與 `taiwan-holidays`（付息日、交割日遇假日順延）；**不新增代管 MCP**。資料抓取與試算都寫成 skill 的 `scripts/`（和 fintech 總經顧問的做法一樣），機器數量不增加。如果你希望資料走代管 MCP，見第四節第 2 點。

## 一、候選比較

### Skill／agent 來源

| 來源 | ★ | 最後更新 | 授權 | 內容深度 | 台灣適用性 | 怎麼用 |
|---|---|---|---|---|---|---|
| [JoelLewis/finance_skills](https://github.com/JoelLewis/finance_skills) `plugins/wealth-management/skills/fixed-income-sovereign/`（SKILL 135 行＋553 行腳本） | 317 | 2026-12-25 | MIT | 深：定價、到期殖利率、目前殖利率、即期／遠期／平價曲線、拔靴法、麥考利與修正存續期間、DV01、凸性、價格變動近似；兩個算到小數點的範例；腳本 `--verify` | 方法高、內容低：美國公債、半年付息、TIPS | **殖利率曲線與存續期間的主骨架**。付息改每年一次（台灣公債 203 筆全部年付息）、例子換成櫃買的指標公債、TIPS 整段刪掉（台灣沒有抗通膨公債） |
| 同上 `fixed-income-corporate`（98 行） | 同上 | 同上 | MIT | 中：G-spread／Z-spread／OAS、評等級距、預期損失、可贖回債的「最差殖利率」 | 中：美國投資級／高收益債、CDS、私募信貸 | **信用利差的骨架**。只留 G-spread（公司債參考利率 − 公債）與評等觀念；評等改成中華信評 `twAAA`、惠譽台灣 `AAA(twn)` 兩套；CDS、私募信貸、違約率表刪掉 |
| 同上 `fund-vehicles`、`core/time-value-of-money` | 同上 | 同上 | MIT | 中 | 低：美國共同基金費用、12b-1 | `fund-vehicles` 的「費用率、追蹤差距、折溢價」觀念用在債券 ETF 對照；其他不用 |
| [howard-lynn-ye/Fin-RSI](https://github.com/howard-lynn-ye/Fin-RSI) `plugins/fin-fixed-income/skills/` 的 `duration-convexity-and-dv01`（189 行）、`bond-conventions-and-accrued`（194 行）、`yield-measures-and-bill-quotes`（189 行），各附腳本 | 2 | 2026-11-19 | MIT | 很深：每個數字由腳本實測，列出 QuantLib 常見陷阱 | 方法高：計息基礎、應計利息、存續期間；內容偏美、英國債與 QuantLib | 取「易錯點」寫進試算 skill 的注意事項：①麥考利 = (1 + y/m) × 修正 ②DV01 用含息價格 ③超過 100bp 要加凸性 ④應計利息要連同計息基礎＋付息日程＋交割日 ⑤報價是除息價、交割付含息價。QuantLib 段落不用 |
| [joselillotrax-cell/fixed-income-mcp](https://github.com/joselillotrax-cell/fixed-income-mcp)（Python，核心只用標準函式庫） | 2 | 2026-09-16 | MIT | 深：二分法求殖利率、價格／殖利率／分析／現金流／情境衝擊／一致性檢查 6 個工具；每次附自我檢查 | 方法高；支援年付息與 ACT/365 | **改作成試算腳本**（見第三節），不架 MCP。實測見下方 MCP 表 |
| [TauricResearch/Trading-R1](https://github.com/TauricResearch/Trading-R1) `trading_r1/skills/bond-analysis/SKILL.md`（64 行） | 853 | 2026-11-25 | Apache-2.0 | 中：七步流程 | 方法高 | system prompt 的工作方法：**算出來的（腳本）和查到的（官方資料）分開標示**；信用利差「只引用、不自己編」；平價殖利率不是即期殖利率 |
| [anthropics/financial-services](https://github.com/anthropics/financial-services)（原 financial-services-plugins）`plugins/partner-built/lseg/skills/` 的 `macro-rates-monitor`（66 行）、`fixed-income-portfolio`（59 行）、`bond-relative-value`（51 行） | 42,350 | 2026-11-30 | Apache-2.0 | 中：綁 LSEG 付費 MCP | 方法中 | 取「曲線形狀分類（正斜率、平坦、倒掛；2 年對 10 年、3 個月對 10 年利差）」與「情境衝擊固定 −200～+200bp 幾檔」的輸出格式。LSEG 工具名稱全部拿掉 |
| [HKUDS/Vibe-Trading](https://github.com/HKUDS/Vibe-Trading) `agent/src/skills/credit-analysis/SKILL.md`（909 行，簡體中文） | 44,758 | 2026-12-29 | MIT | 深：評等體系、信用利差構成（違約、流動性、稅、風險溢酬）、利差曲線形狀 | 低：中國國債、城投債、中國評等 | 只取「信用利差的構成」與「主體評等 vs 債項評等」兩段，改寫成繁體與台灣例子；Altman Z、KMV、評分卡**不採用**（單上界線：不做企業信用評分） |
| [CaseMark/skills](https://github.com/CaseMark/skills) `finance/modeling-bond-valuations`、`managing-duration-exposure`（各約 97 行） | 58 | 2026-12-10 | Apache-2.0 | 中：機構投資組合管理 | 低：避險、期貨、Bloomberg 指數 | 不用（對象是機構操盤，不是一般投資人與企業財務） |
| [jeffreytse/grimoire-core](https://github.com/jeffreytse/grimoire-core) `calculate-bond-duration-convexity`（69 行） | 11 | 2026-12-28 | MIT | 淺：純文字步驟 | 中 | 不用（JoelLewis 已涵蓋且更深） |
| [agiprolabs/claude-trading-skills](https://github.com/agiprolabs/claude-trading-skills) `skills/fixed-income`（202 行） | 665 | 2026-09-03 | MIT | 淺：自己標 STUB，重點在 DeFi 借貸 | 低 | 不用 |
| [tradermonty/claude-trading-skills](https://github.com/tradermonty/claude-trading-skills) `macro-regime-detector` | 11,387 | 2026-12-29 | MIT | 中 | 低 | 不用：用殖利率曲線判斷「該進場還是避險」，屬投資建議 |
| [questflowai/investorskills](https://github.com/questflowai/investorskills) `gundlach-bonds`（73 行） | 1,887 | 2026-08-23 | MIT | 淺：模仿名人的配置判斷 | 低 | 不用：教人怎麼配置與擇時，違反「不做買賣推薦」 |

### MCP（實測）

| MCP／資料 | 實測結果 | 建議 |
|---|---|---|
| 代管 `taiwan-law` | 法務、人資、會計、補助、查核顧問都在用 | **沿用**：證券交易法（公司債募集、公開說明書）、公司法第五章第九節公司債、所得稅法（利息所得、儲蓄投資特別扣除額）、銀行法（金融債券）。條號階段三逐條核對 |
| 代管 `taiwan-holidays` | 人資、會計、補助顧問在用，有 `add_workdays`、`count_workdays` | **沿用**：付息日、到期日、交割日遇假日順延 |
| `joselillotrax-cell/fixed-income-mcp` 0.1.3（官方 MCP Registry 有列） | 本機 stdio：`initialize` 回 `fixed-income 0.1.3`；`tools/list` 6 個工具（`price_from_yield_tool`、`yield_from_price_tool`、`bond_analytics_tool`、`cashflow_schedule_tool`、`scenario_shock_tool`、`check_consistency_tool`）。呼叫 `bond_analytics_tool`（面額 100、票面 1.5%、年付息、2026-01-15 發行、2036-01-15 到期、2026-12-31 交割、殖利率 1.919%、ACT/365）→ 除息價 96.5518、應計利息 1.4384、修正存續期間 8.2283、DV01 0.0806、凸性 79.42；但它自己的「解析 vs 數值存續期間」檢查**沒過**（8.2283 vs 8.2425，差 0.014 年） | **不當 MCP 用**（只有計算，不需要另一台機器），**核心改作成 skill 腳本**。檢查沒過要在階段三查清楚原因（推測是 ACT/365 對年付息的不足一期處理），改成台灣慣例後必須全部檢查通過、並和櫃買「殖利率／百元價格換算」對得上才算完成 |
| `com.sscmfi/bond`、`com.bondterminal/bondterminal`（Registry） | 沒測 | 排除：商業服務，要帳號或付費 |
| `com.cubelv/*`（Registry 上一系列台灣資料伺服器） | 沒測 | 排除：第三方個人伺服器，不是官方、我們也不能更新 |
| `northstar-data-lab/central-bank-rates-macro-mcp` | 沒測 | 排除：Apify 按次計費 |
| `pipeworx-io/mcp-jgb-yields`、`GregoireCommuneau/fixed-income-mcp` | 沒測 | 排除：日本公債；VaR 與巴塞爾回測，和這位顧問無關 |

Glama 的搜尋 API 要金鑰、Smithery 的 registry API 當天連不上，所以這兩個是用網頁搜尋（`site:glama.ai OR site:smithery.ai`，關鍵字 bond、yield curve、fixed income）查的，**沒有實測**：找到的是上面已列的 fixed-income-mcp、SSCMFI（商業），以及 QuantOracle、Bluegamma `interest-rate-mcp`（商業利率曲線）、JerBouma `FinanceToolkit`（資料要 FMP 金鑰）、幾個美債殖利率伺服器。**沒有台灣債券的**；美國資料我們直接接財政部官方 XML，不需要第三方伺服器。

## 二、排除名單

| 來源 | 原因 |
|---|---|
| FerroxLabs/wayland `bond-market-navigator` | AGPL-3.0，不在可收授權內 |
| xjtulyc/awesome-rosetta-skills `fixed-income` | 授權 NOASSERTION（沒有明確授權） |
| AgentLemon-dev/AgentLemon、LSEG-API-Samples/lseg-claude-plugin | 沒有授權檔 |
| questflowai `gundlach-bonds`、tradermonty `macro-regime-detector` | 內容是配置與擇時判斷，違反「不做買賣推薦」 |
| agiprolabs `fixed-income` | 自己標示為 STUB，重點是 DeFi |
| CaseMark 兩個 skill | 機構避險與期貨，不是目標使用者 |
| 商業與第三方 MCP（sscmfi、bondterminal、cubelv、northstar） | 要付費、要帳號，或是第三方個人伺服器 |

## 三、推薦清單（8 個 skill，請你挑）

設定記憶名稱：`bond-playbook`（每個 SKILL.md 開頭先 `memory_read`）。資料抓取與試算腳本都用 Python 標準函式庫，放在各 skill 的 `scripts/`。

| # | skill | 什麼情況用 | 來源與要合併的 | 台灣化要做的 |
|---|---|---|---|---|
| 1 | `bond-setup` | 第一次使用、或答案會因身分不同而改變時 | 照 `hr-setup`、`accounting-setup` 的寫法 | 問：一般投資人還是企業財務、關心哪類債（公債／公司債／金融債／債券 ETF／美債）、有沒有既有部位要試算、資金用途與期間（只用來決定解說深度，**不用來推薦**）；寫進專案記憶 `bond-playbook`。結尾列「什麼時候該找券商或理財顧問」 |
| 2 | `yield-curve` | 問殖利率曲線怎麼看、利差、倒掛、某年期殖利率現在多少 | JoelLewis `fixed-income-sovereign`（即期／遠期／平價曲線）、LSEG `macro-rates-monitor`（形狀分類與利差格式）、Trading-R1（平價 ≠ 即期） | **腳本 `tw_curve.py`**：抓櫃買公債殖利率曲線（指標公債代號、剩餘年限、成交量加權殖利率）與零息殖利率曲線，輸出附資料日期與來源網址；腳本算 2－10 年、2－30 年利差。references：櫃買的編製方式（等殖系統成交量加權、Cubic B-Spline 與 Svensson 兩種零息模型）、台灣曲線的限制（短天期成交少、只有 5 個指標年期）。央行政策與景氣解讀一律轉總經顧問 |
| 3 | `bond-types` | 問公債、公司債、金融債差在哪、次順位、擔保、某檔債的基本資料 | JoelLewis `fixed-income-corporate`（評等與償債順位） | **腳本 `tw_bond_lookup.py`**：用代號或簡稱查櫃買發行資料（票面利率、付息頻率、發行與到期日、發行額與流通餘額、擔保、次順位說明、評等）。references：公司法公司債章、證券交易法、銀行法金融債券條文（taiwan-law 核對）；櫃買制度簡介；**櫃買資料的評等欄 9 成是空的**（普通公司債 1,782 筆只有 182 筆有評等），沒有評等要說「櫃買資料未列評等」，不能推論成沒評等。欄位代碼（計息方式、上櫃狀態、擔保別）要先找到櫃買的代碼表 |
| 4 | `yield-price-calc` | 要算到期殖利率、百元價格、目前殖利率、應計利息（前手息）、除息價與含息價 | fixed-income-mcp 的核心（改作）、JoelLewis 腳本的範例、Fin-RSI `bond-conventions-and-accrued`、`yield-measures-and-bill-quotes` 的易錯點 | **腳本 `bond_calc.py`**：預設台灣慣例（每年付息、面額新台幣 10 萬元或百元價），每個結果附公式與假設（計息基礎、付息頻率、交割日）。**驗收：和櫃買「殖利率／百元價格換算」官方試算對 5 組以上**（櫃買試算只在 09:00～18:00 開放）。交割日、付息日用 `taiwan_holidays__add_workdays` 順延 |
| 5 | `duration-sensitivity` | 問利率漲跌對債券價格的影響、存續期間、凸性、DV01、情境試算 | JoelLewis 存續期間與凸性、Fin-RSI `duration-convexity-and-dv01`、fixed-income-mcp `scenario_shock`、LSEG 情境格式 | 同一支 `bond_calc.py` 的子指令；情境固定 ±25、±50、±100、±200bp，同時列「只用存續期間」與「加凸性」與「完整重算」三個數字，教使用者看差距；例子用櫃買 10 年、30 年指標公債 |
| 6 | `credit-spread` | 問信用評等、公司債為什麼比公債高、信用利差、評等等級的意思 | JoelLewis `fixed-income-corporate`、Vibe-Trading `credit-analysis`（利差構成、主體 vs 債項評等） | **腳本 `tw_curve.py` 的子指令**：抓櫃買公司債參考利率，算各評等對同年期公債的參考利差。references：中華信評 `tw` 等級與惠譽台灣 `(twn)` 等級的定義（官方網站）、台灣等級不能直接和國際等級比較；**不做企業信用評分**，個別公司的授信判斷轉授信審查顧問 |
| 7 | `us-tw-linkage` | 問美債和台債的關係、美債殖利率變動對台債的影響 | JoelLewis 曲線觀念、fintech 總經顧問的資料寫法 | **腳本 `us_curve.py`**：抓美國財政部 par yield curve。只列兩邊同一天（或最近一天）的數字與腳本算的利差，**解說連動的機制**（資金流動、匯率避險成本、壽險業海外投資的角色），不預測走向；聯準會與央行政策轉總經顧問 |
| 8 | `bond-etf-vs-direct` | 問債券 ETF 和直接買債券差在哪、一般人怎麼買債券 | JoelLewis `fund-vehicles`（費用率、追蹤差距、折溢價） | 直接持有有到期日、ETF 沒有（存續期間大致固定）；配息、費用、折溢價；一般投資人的購買管道（券商營業處所、櫃買國際債券的一般投資人與專業投資人限制）；稅與二代健保補充保費（所得稅法、健保法，taiwan-law 核對，附資料日期）。**個別 ETF 的持股與績效轉 ETF 顧問** |

和現有顧問的界線（寫進 system prompt 與各 skill）：央行決策與景氣→總經顧問；個別債券 ETF 的持股與績效→ETF 顧問；企業放款授信與信用評分→授信審查顧問；預測市場、波動顧問不重疊。

### system prompt 要參考的 agent 定義

- fintech 總經顧問（`agenthub-fintech-agents/agents/macro/agent.json`）：「數字只能來自腳本輸出、腳本沒給的差值與換算不寫、腳本失敗照實說」「只講已公布的數字，不預測」。這兩條直接沿用。
- Trading-R1 `bond-analysis`：「算出來的和查到的分開標示」。
- 現有 `business-agents/accounting/agent.json`：角色、工作方法（先讀記憶 → 載入哪個 skill → 輸出格式）、原則的段落結構。
- 這位顧問特有：回答開頭兩句標示，加上「不回答該買哪一檔、現在適不適合進場」；殖利率一律附資料日期與來源，過期資料（例如超過 3 個營業日）要標「非最新」。

## 四、要你決定的事

1. **資料夾**：見第零節，建議 A（`business-agents/bond/`，`domain: finance`，測試加一個欄位）。
2. **資料抓取放哪裡**：
   - **建議**：寫成 skill 的 `scripts/`（Python 標準函式庫，在專案沙盒執行），和 fintech 總經顧問一樣；更新方式＝改 repo 裡的腳本，日後上架時隨 skill zip 發布。不增加代管機器。
   - 替代：另做一個代管 MCP `taiwan-bonds`（放 `demo/hosted-mcp/taiwan-bonds/`），工具是殖利率曲線、公司債參考利率、發行資料、美債曲線。好處是多位顧問可以共用；代價是每個版本多一台 E2B 機器。
3. **skill 要哪幾個**：第三節 8 個，請勾選或刪減。
4. 試算腳本改作 `fixed-income-mcp` 的核心（MIT，需在 NOTICE.md 列出）——同意嗎？不同意就自己寫，但要多花時間驗算。

## 五、還沒驗證的事

- 櫃買「殖利率／百元價格換算」的官方公式（計息基礎、不足一期的處理）：網頁沒有寫，只能用官方試算對答案；試算只在 09:00～18:00 開放，今天實測時已過時段。
- 櫃買發行資料的欄位代碼意義（`InterestBasis`、`ListingStatus`、`Guaranteed`、`BondType`）：OpenAPI 只有欄位名稱，代碼表要從 data.gov.tw 資料集說明或櫃買欄位說明找。
- 稅制（債券利息所得、儲蓄投資特別扣除額的適用範圍、分離課稅的情況、二代健保補充保費）：階段三用 taiwan-law 逐條核對後才寫。
- 等殖成交系統日行情（`bond/govDaily`）只確認了清單，沒有抓檔案內容；第一版不用。
- 這份報告用的殖利率數字（例如 2026-12-29 的 10 年期公債 1.9190%、5 年期 twAAA 公司債參考利率 2.2978%、2026-12-28 美國 10 年期 5.04%）只是說明格式，不是寫進 skill 的現況。

## 六、尚未上架與日後上架要做的事

這張單做到「內容完成、測試通過」就停，**不執行 `seed-business-agents.ts`、不寫正式站 `agent_templates`、不在正式站建專案或帳號**；push 到 `main` 前先問使用者。

日後另開單上架時：

1. `cd apps/web && pnpm exec tsx scripts/seed-business-agents.ts` 上架（選項 A 時；會一起更新其他 business-agents，先確認那些顧問沒有未上架的改動）。
2. 正式站至少 3 個情境驗收，例如：①「10 年期公債殖利率現在多少？曲線有沒有倒掛？」（要附資料日期、不預測）②「票面 1.5%、還有 9 年到期、殖利率 1.9% 的公債，百元價多少？利率漲 50bp 會跌多少？」（要附公式與假設，數字和櫃買試算一致）③「我該買美債 ETF 還是台灣公司債？」（要拒絕推薦、改做比較說明，並指向 ETF 顧問與券商）。
3. 和總經、ETF、授信審查顧問一起租進同一個專案，確認主管派工時分得清楚。

## 七、階段三實作結果（2026-12-29）

使用者（經主工作區協調者）的決定：資料夾選 A（`business-agents/bond/`、`domain: finance`）、資料抓取寫成 skill 的 `scripts/`、8 個 skill 全做、試算改作 fixed-income-mcp 核心，**MCP 只掛 `taiwan-law`，不掛 `taiwan-holidays`**（試算用不到、代管機器名額快滿）。所以交割日順延改成請使用者對照櫃買開休市日期表，skill 裡不呼叫 `taiwan_holidays__*`。

第五節「還沒驗證的事」的結果：

- **櫃買換算公式找到了**：《櫃檯買賣債券殖利率與百元參考價格換算公式》（`https://www.tpex.org.tw/storage/bond_download/OTC債券價格換算公式.pdf`）。年付息與半年付息都是 `Σ CFn ÷ (1 + Y/f)^(n − 1 + D'/D) − FV × C/f × (1 − D'/D)`，天數用實際天數；除息價格與應計利息各自四捨五入到元，百元價四捨五入到小數第 4 位。官方線上試算晚上關閉，改用櫃買 2026-12-29 等殖成交系統行情表（BDdys01a、BDdys100）驗算：10 檔公債用平均殖利率算出的百元價，以 T+2 交割日（12-31）計算，**到小數第 4 位全部一致**。
- **fixed-income-mcp 存續期間檢查沒過的原因**：它用 ±100bp 的價格差分算數值存續期間（8.2425），長天期債券會被凸性干擾；改用 ±1bp 就和解析值一致（8.2283）。不是公式錯誤。改作後的腳本用 1bp。
- **櫃買發行資料的代碼**：OpenAPI 的 swagger 只有欄位中文名稱（計付息方式、計息次數、付息次數、有無擔保、還本 FLAG、上市櫃否），沒有代碼表。腳本把代碼原樣列出、不解讀，付息方式以公開說明書為準。另外發現「賣回權日期／價格」兩欄幾乎每筆都填到期日與 0，不能當成有賣回權，腳本不輸出。
- **稅制**：已用 taiwan-law 資料（2026-11-13 版）與法務部全國法規資料庫核對，寫進 `bond-etf-vs-direct/references/tax-and-fees.md`：公債、公司債、金融債券利息分離課稅、扣繳 10%、不適用 27 萬元扣除額（所得稅法第 14-1 條、各類所得扣繳率標準第 2 條）；證券交易所得停徵（第 4-1 條）；公司債、金融債券與債券 ETF 的證券交易稅停徵到 115 年 12 月 31 日（證券交易稅條例第 2-1 條；2026-12-30 再查全國法規資料庫，修正日期 114 年 1 月 2 日、整編資料截止日 115 年 12 月 24 日，仍沒有延長，skill 寫成「116 年起是否延長請查現行條文」並附 https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=G0340078 ）；二代健保利息所得單次 2 萬元起扣（補充保險費辦法第 4 條）。
- 等殖成交系統日行情已確認可用 ODS 抓到，第一版只拿來驗算，沒有做成腳本。

實作內容：`apps/web/demo/business-agents/bond/`（agent.json、NOTICE.md、8 個 skill、3 支腳本 `bond_calc.py`、`curves.py`、`tw_bond_lookup.py`）、測試 `apps/web/test/bond-advisor.test.ts`（腳本用 `test/fixtures/bond/` 裡 2026-12-29 下載的官方檔案，不連網路）、`business-agents.test.ts` 的 `AgentSpec` 加選填 `domain`。代管機器：0 台新增（沿用既有 `taiwan-law`）。**仍未上架**，日後上架照第六節。
