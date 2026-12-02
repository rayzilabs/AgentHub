# 政府補助與標案顧問：來源與授權

這位顧問的 skill 改寫自下列開放授權的專案，已翻譯並改寫為台灣情境（台灣補助方案與政府採購法規、新臺幣、台灣用語與官方出處）。每個 SKILL.md 結尾的「來源」段落列出該 skill 用到的檔案。

## Apache License 2.0

授權全文：https://www.apache.org/licenses/LICENSE-2.0

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [anthropics/knowledge-work-plugins](https://github.com/anthropics/knowledge-work-plugins) | `small-business/skills/grant-rfp-writer/` 的 `SKILL.md` 與 `reference/` 下的 `org_profile.md`、`opportunity_sources.md`、`go_no_go.md`、`drafting.md`、`gotchas.md` | 翻譯成繁體中文；美國的補助與採購來源（Grants.gov、SAM.gov 等）、登記與認證、法律責任全部換成台灣的方案、法規與官方出處；組織檔案改存成專案記憶；拿掉雲端硬碟、電子簽章、行事曆、看板等連接器的段落 |
| [ConquestCapital/bid-manager-rfp-skills](https://github.com/ConquestCapital/bid-manager-rfp-skills) | `skills/` 的 `ai-go-no-go`、`competitor-intelligence`、`compliance-matrix-builder`、`rfp-contradiction-checker`、`win-theme-generator` | 改寫為台灣政府採購的投標評估、決標行情、合規對照表、疑義異議與服務建議書 |

## MIT License

授權全文：https://opensource.org/license/mit

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [Openclaw-Metis/rfp-architect](https://github.com/Openclaw-Metis/rfp-architect) | `skill/rfp-architect/references/taiwan-procurement.md`、`review-rubric.md`、`clause-library.md`（H、I、L 節） | 原文是機關撰寫招標文件的角度，改寫為廠商讀招標文件、準備投標、履約的角度；條文逐條以法務部全國法規資料庫核對 |
| [x0c/tech-proposal-writing-skill](https://github.com/x0c/tech-proposal-writing-skill) | `references/antipatterns.md` | 原文為簡體中文與中國語境，改寫為台灣用語，配合補助計畫書與服務建議書 |
| [serzh261/proposal-writing-skill](https://github.com/serzh261/proposal-writing-skill) | `reviews.md`、`color-team-checklists.md` | 美國政府提案的分輪審查改寫為計畫書三輪自我審查 |
| [greenQQQ/bidding-radar-concept](https://github.com/greenQQQ/bidding-radar-concept) | `README.md`、`實作指南.md` | 參考補助配對的兩段式、標案適合度分析附原文依據、決標行情指標與各部會補助官方入口 |
| [msitarzewski/agency-agents](https://github.com/msitarzewski/agency-agents) | `specialized/grant-writer.md`、`specialized/loan-officer-assistant.md` | 參考核定後報告框架與申貸文件、還款能力檢查思路，內容全部改為台灣補助與政策性貸款 |

## 政府資料

- 法規條文：法務部全國法規資料庫（https://law.moj.gov.tw/）。法律、命令與公文依著作權法第 9 條不得為著作權標的。
- 經濟部中小及新創企業署（SBIR 官網、新創圓夢網）、經濟部商業發展署（SIIR）、勞動部勞動力發展署、各縣市政府、行政院公共工程委員會（政府電子採購網）的須知、說明與範本：依《政府資料開放授權條款－第 1 版》（https://data.gov.tw/license）或合理使用引用，各處都註明出處與資料日期。

## 平台代管的 MCP

法規查詢 taiwan-law 與辦公日曆 taiwan-holidays 由平台代管，程式與授權見 `apps/web/demo/hosted-mcp/<名稱>/` 的 `LICENSE`、`NOTICE.md` 與 `README.md`。
