# ESG 永續揭露顧問：來源與授權

這位顧問的 skill 改寫自下列開放授權的專案，已翻譯並改寫為台灣情境（台灣法規與主管機關公告、環境部公告係數、能源署熱值與電力排碳係數、台灣用語與官方出處）。每個 SKILL.md 結尾的「來源」段落列出該 skill 用到的檔案。這位顧問尚未上架。

## MIT License

授權全文：https://opensource.org/license/mit

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [mcorbett51090/RavenClaude](https://github.com/mcorbett51090/RavenClaude) | `plugins/esg-sustainability-reporting/` 的 `agents/esg-reporting-architect.md`、`agents/ghg-accounting-analyst.md`、`skills/disclosure-and-assurance-readiness`、`framework-selection` 概念與 best-practices | 翻譯成繁體中文；外國揭露框架換成證交所與櫃買中心作業辦法、金管會路徑圖與 IFRS 永續準則、環境部盤查登錄與碳費；斜線指令與 hooks 拿掉 |
| [mohitagw15856/pm-claude-skills](https://github.com/mohitagw15856/pm-claude-skills) | `skills/carbon-accounting-check`、`skills/greenwashing-self-audit`、`skills/esg-disclosure-draft` | 翻譯並改寫：檢查項目改成台灣常見錯誤，法規舉例換成台灣，法律判斷交給本平台企業法務顧問 |
| [takusaotome/claude-skills-library](https://github.com/takusaotome/claude-skills-library) | `skills/esg-reporter/SKILL.md`、references、`scripts/calculate_emissions.py` | 報告書章節依證交所作業辦法改寫；腳本結構改寫成 `ghg-inventory/scripts/ghg_calc.py`，係數全部換成台灣官方值，加上冷媒、化糞池、範疇二市場基礎與碳費試算 |
| [msitarzewski/agency-agents](https://github.com/msitarzewski/agency-agents) | `specialized/esg-sustainability-officer.md` | 參考角色寫法與 Critical Rules（無證據不宣稱、壞消息也要揭露） |
| [microsoft/cat-agent-skills](https://github.com/microsoft/cat-agent-skills) | `submissions/global-greenwashing-claim-auditor` | 只參考原則（關鍵字命中只是線索、不編造證據），不使用外國法規詞彙表 |
| [asgard-ai-platform/skills](https://github.com/asgard-ai-platform/skills) | `biz-net-zero-transition` | 只參考題目與 CBAM、減碳措施的切入點；內容依主管機關原文重寫並更正錯誤 |
| [semantius/esg-playbook](https://github.com/semantius/esg-playbook) | 問卷資料結構（問卷、題目、答案、證據） | 只參考結構，改寫成逐題答案表 |

## Apache License 2.0

授權全文：https://www.apache.org/licenses/LICENSE-2.0

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [HiQ-AI/agent-skills](https://github.com/HiQ-AI/agent-skills) | `skills/ghg-protocol` 的硬規則 | 只參考原則（係數交代來源與版本、單位先對齊、區分實測與預設值），翻譯並改寫為台灣情境；不使用它的係數資料 |
| [revfactory/harness-100](https://github.com/revfactory/harness-100) | `en/99-sustainability-audit/` 的 `materiality-assessment` | 重大主題五步驟翻譯並改寫為台灣情境 |

## 政府資料

- 法規條文：法務部全國法規資料庫（https://law.moj.gov.tw/），包括氣候變遷因應法、碳費收費辦法、溫室氣體排放量盤查登錄及查驗管理辦法。法令與公告依著作權法第 9 條不受著作權保護。
- 環境部公告「溫室氣體排放係數」（113 年 2 月 5 日環部授氣字第 1139101231 號）、「事業應盤查登錄及查驗溫室氣體排放量之排放源」（113 年 2 月 22 日環部氣字第1139101260號）、「溫室氣體排放量盤查作業指引」113 年版、碳費制度簡報（113 年 10 月 11 日）。
- 經濟部能源署：電力排碳係數（114 年度）、能源產品單位熱值表。
- 金管會新聞稿與令（IFRS 永續揭露準則時程、上市櫃公司永續發展路徑圖）；臺灣證券交易所「上市公司編製與申報永續報告書作業辦法」修正條文對照表。
- 臺灣證券交易所與證券櫃檯買賣中心 OpenAPI「企業 ESG 資訊揭露彙總資料」：`sustainability-report/scripts/listed_esg.py` 執行時即時下載，不存副本。
- 以上政府網站內容依《政府資料開放授權條款－第 1 版》（https://data.gov.tw/license）使用，各處都註明出處。

## 平台代管的 MCP

`taiwan-law` 由平台代管，程式與授權見 `apps/web/demo/hosted-mcp/taiwan-law/` 的 `LICENSE` 與 `NOTICE.md`。
