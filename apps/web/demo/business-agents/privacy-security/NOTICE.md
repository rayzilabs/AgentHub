# 個資與資安合規顧問：來源與授權

這位顧問的 skill 改寫自下列開放授權的專案，已翻譯並改寫為台灣情境（個人資料保護法與施行細則、各行業個人資料檔案安全維護辦法、資通安全管理法與子法、資通安全署〈中小企業基本資安防護指引〉）。每個 SKILL.md 結尾的「來源」段落列出該 skill 用到的檔案。原專案的歐盟、美國、巴西、越南法規，第三方連線服務與帳號制工具都沒有採用。

## Apache License 2.0

授權全文：https://www.apache.org/licenses/LICENSE-2.0

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [anthropics/claude-for-legal](https://github.com/anthropics/claude-for-legal) | `privacy-legal/skills/cold-start-interview/SKILL.md`、`privacy-legal/skills/reg-gap-analysis/SKILL.md`、`privacy-legal/skills/dsar-response/SKILL.md`、`privacy-legal/skills/pia-generation/SKILL.md` | 取流程與輸出格式（第一次使用先訪談、法規拆成義務逐項比對、當事人請求的分類／身分確認／逐系統查找／受理與處理結果兩封信、資料流盤點）。法源全部換成台灣法規；設定改存專案記憶；外國法規的適用判斷、律師審閱關卡、matter workspace 與連接器設定拿掉 |
| [anthropics/knowledge-work-plugins](https://github.com/anthropics/knowledge-work-plugins) | `engineering/skills/incident-response/SKILL.md`、`operations/skills/vendor-review/SKILL.md` | 事件時間軸與事後檢討格式；從客戶角度看供應商的風險項目。成本分析不採用 |
| [google/vsaq](https://github.com/google/vsaq) | `questionnaires/security_privacy_programs.json`、`questionnaires/webapp.json`、`questionnaires/infrastructure.json`、`questionnaires/physical_and_datacenter.json` | 只參考題庫的主題分類，寫進 `security-questionnaire` 的拆題分類；題目文字沒有採用 |

## MIT License

授權全文：https://opensource.org/license/mit

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [better-isms/grcskills](https://github.com/better-isms/grcskills) | `skills/tristan-roth/customer-security-questionnaire-answers/SKILL.md`、`skills/tristan-roth/first-gap-assessment/SKILL.md`、`skills/tristan-roth/incident-severity-triage/SKILL.md`、`skills/tristan-roth/incident-response-plan-drafting/SKILL.md`、`skills/tristan-roth/data-subject-request-procedure/SKILL.md`、`skills/tristan-roth/dpia-screening/SKILL.md` | 取原則與流程（答案附出處與信心等級、沒證據就留白、承諾要對照實際能力、依證據分級、先記知悉時間、先保全證據、任何管道收到請求都算、不預設要身分證件）。評估項目與時鐘換成台灣法規與資安署自檢表；內建的第三方連線服務拿掉 |
| [goul4rt/lgpd-skills](https://github.com/goul4rt/lgpd-skills) | `skills/data-mapping/SKILL.md`、`skills/retention-erasure/SKILL.md`、`skills/incident-response/SKILL.md` | 盤點表欄位、保存期限要寫依據、刪除要涵蓋備份與委外廠商、通知當事人信的段落結構。巴西法規、主管機關與通報期限全部拿掉 |
| [mhfed/vn-law-check](https://github.com/mhfed/vn-law-check) | `SKILL.md` | 網站檢查的流程與原則（先分級再決定查哪些、看實際原始碼、四種評等標記、罰則只能查表、不下違法結論）。越南法規全部拿掉 |
| [kgelster/ecom-cookie-audit](https://github.com/kgelster/ecom-cookie-audit) | `skills/cookie-audit/SKILL.md` | 只陳述看得到的事實、追蹤碼依已知特徵辨識。美國州法的訴訟分析與自動擷取工具不採用 |
| [Sushegaad/Claude-Skills-Governance-Risk-and-Compliance](https://github.com/Sushegaad/Claude-Skills-Governance-Risk-and-Compliance) | `ISO 27001 - Claude Skill/iso27001.skill` | 只參考 ISO/IEC 27001 的章節編排；說明文字是本顧問自己寫的，標準原文沒有採用 |

## 政府資料

- 法規條文：法務部全國法規資料庫（https://law.moj.gov.tw/）；〈個人資料保護法之特定目的及個人資料之類別〉取自個人資料保護委員會籌備處主管法規共用系統（https://law.pdpc.gov.tw/）。法令依著作權法第 9 條不受著作權保護。
- 數位發展部資通安全署〈中小企業基本資安防護指引〉（115 年 3 月）、個人資料保護委員會籌備處〈個人資料保護法修法問答集〉（115 年 11 月）、數位發展部〈有關電商業者落實數位經濟相關產業個人資料檔案安全維護管理辦法參考指引〉、TWCERT/CC 公開資料：依《政府資料開放授權條款－第 1 版》（https://data.gov.tw/license）使用，各處都註明出處。

## 標準

ISO/IEC 27001 是有著作權的國際標準。本顧問只引用章節編排與控制措施的分類數量，說明文字是自己寫的，沒有抄錄標準原文。

## 平台代管的 MCP

`taiwan-law` 由平台代管，程式、資料來源與授權見 `apps/web/demo/hosted-mcp/taiwan-law/` 的 `NOTICE.md` 與 `LICENSE`。
