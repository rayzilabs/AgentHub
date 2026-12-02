# 會計稅務顧問：來源與授權

這位顧問的 skill 改寫自下列開放授權的專案，已翻譯並改寫為台灣情境（台灣稅法、新臺幣、台灣用語與官方出處）。每個 SKILL.md 結尾的「來源」段落列出該 skill 用到的檔案。

## Apache License 2.0

授權全文：https://www.apache.org/licenses/LICENSE-2.0

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [anthropics/knowledge-work-plugins](https://github.com/anthropics/knowledge-work-plugins) | `small-business/skills/` 的 `smb-onboard`、`ap-processor`、`tax-prep`、`tax-season-organizer`、`month-end-prep`、`close-month`；`finance/skills/` 的 `journal-entry-prep`、`close-management`、`reconciliation` | 翻譯成繁體中文；美國聯邦稅制（季度預估稅、承包商年度申報、自雇稅）全部換成台灣的營業稅、營所稅、扣繳與二代健保補充保費；設定改存成專案記憶；拿掉美國記帳軟體與金流服務的連接器、排程與斜線指令，改成使用者上傳檔案 |

## MIT License

授權全文：https://opensource.org/license/mit

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [StuartYo/ledger-room](https://github.com/StuartYo/ledger-room) | `ledger_room/rules.py`、`ubn.py`、`filing.py`、`period_check.py`、`einvoice_platform.py` | 憑證與進項扣抵規則改寫成 Markdown 對照表，依法務部全國法規資料庫現行條文重新核對並補充；統編檢查碼改寫成 `bookkeeping-vouchers/scripts/ubn_check.py`；申報前與期別檢查改寫成檢查清單 |
| [joepspsps2/tw-payroll-rules](https://github.com/joepspsps2/tw-payroll-rules) | `src/withholding.ts`、`src/data/years.json` | 改寫成 `withholding/scripts/withholding.py`：只保留非薪資所得，加上股利、權利金、佣金、競賽獎金、其他所得、繳納期限與命令列介面 |
| [amplify-lab/summa-tw-accounting](https://github.com/amplify-lab/summa-tw-accounting)（Copyright (c) 2026 牧本科技股份有限公司） | `examples/standard_cases.json`、`examples/standard_cases.md` | 只用其中營所稅、營業稅、交際費、扣繳與補充保費的案例當 `apps/web/test/accounting-advisor.test.ts` 的測試向量，並依條文核對；不使用它的伺服器 |
| [asgard-ai-platform/skills](https://github.com/asgard-ai-platform/skills) | `tw-tax-basics`、`tw-einvoice-guide` | 只參考表格排版，內容依現行法規重寫並更正錯誤 |
| [asgard-ai-platform/mcp-tw-company](https://github.com/asgard-ai-platform/mcp-tw-company) | 經濟部商工登記 API 的代號與查詢條件 | 改寫成平台代管的 `taiwan-company` MCP，見 `apps/web/demo/hosted-mcp/taiwan-company/README.md` |
| [kaikhq/invoice-helper](https://github.com/kaikhq/invoice-helper) | 含稅金額拆算稅額的做法 | 改寫進 `business-tax/scripts/vat.py split`，依營業稅法施行細則第 38 條公式四捨五入 |
| [msitarzewski/agency-agents](https://github.com/msitarzewski/agency-agents) | `finance/finance-bookkeeper-controller.md` | 參考角色寫法與月結清單的結構 |

## 政府資料

- 法規條文：法務部全國法規資料庫（https://law.moj.gov.tw/）。法令依著作權法第 9 條不受著作權保護。
- 財政部、各區國稅局、健保署的公告、要點與說明（例如〈一百十四年度營利事業所得稅結算申報案件擴大書面審核實施要點〉、〈電子發票實施作業要點〉）：依《政府資料開放授權條款－第 1 版》（https://data.gov.tw/license）使用，各處都註明出處。

## 平台代管的 MCP

`taiwan-law`、`taiwan-holidays`、`taiwan-company` 由平台代管，程式與授權見 `apps/web/demo/hosted-mcp/<名稱>/` 的 `LICENSE` 與 `README.md`。
