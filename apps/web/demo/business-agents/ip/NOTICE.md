# 智財商標顧問：來源與授權

這位顧問的 skill 改寫自下列開放授權的專案，已翻譯並改寫為台灣情境（台灣的商標法、專利法、著作權法、營業秘密法、公平交易委員會的警告函處理原則，以及經濟部智慧財產局的審查基準、規費標準與檢索系統）。每個 SKILL.md 結尾的「來源」段落列出該 skill 用到的檔案。原專案的美國法（聯邦商標法、美國著作權法、通知下架制度、美國專利商標局的程序與判例）、律師事務所的案件工作區與特權標記、外部連接器與斜線指令都沒有採用。

## Apache License 2.0

授權全文：https://www.apache.org/licenses/LICENSE-2.0

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [anthropics/claude-for-legal](https://github.com/anthropics/claude-for-legal) | `ip-legal/CLAUDE.md`、`ip-legal/skills/cold-start-interview/SKILL.md`、`clearance/SKILL.md`、`portfolio/SKILL.md`、`invention-intake/SKILL.md`、`fto-triage/SKILL.md`、`ip-clause-review/SKILL.md`、`infringement-triage/SKILL.md`、`cease-desist/SKILL.md`、`takedown/SKILL.md`、`agents/ip-renewal-watcher.md` | 主骨架：初篩不是意見、不下「不近似」「不侵權」的結論、相鄰字族一定要掃、讓與缺口最優先、收到警告函先拆解再列選項、寄出前一定要確認權利有效與要求合乎比例、期限清單與到期前提醒。法條、程序、規費全部換成台灣；混淆判斷改用智財局〈混淆誤認之虞審查基準〉的參酌因素；通知下架制度改成台灣電商平台的檢舉流程；FTO 只留「什麼時候該做、怎麼找專利師」，不做請求項比對；口吻改成給中小企業老闆 |

## MIT License

授權全文：https://opensource.org/license/mit

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [jordanteague/TMrex](https://github.com/jordanteague/TMrex) | `skill/SKILL.md` | 商標檢索方法：一次跑完全相同、每個字、變體、合成字、相近拼法、外文翻譯一組查詢；數同類裡共用某個字的商標有多少（越多代表那個字越弱）；「能不能註冊」和「會不會被告」分開判斷；高中低的定義。資料庫換成請使用者到智財局商標檢索系統查（加上中文、注音、台語讀音與類似組群碼）；不得註冊事由換成商標法第 29、30 條 |

## 政府資料

- 法規條文：法務部全國法規資料庫（https://law.moj.gov.tw/）。法令依著作權法第 9 條不受著作權保護。
- 公平交易委員會〈對於事業發侵害著作權、商標權或專利權警告函案件之處理原則〉（https://www.ftc.gov.tw/）：行政規則，依著作權法第 9 條不受著作權保護，各處都註明出處。
- 經濟部智慧財產局的審查基準、商標檢索系統與統計（https://www.tipo.gov.tw/）、司法院裁判書：依《政府資料開放授權條款－第 1 版》（https://data.gov.tw/license）使用，各處都註明出處。

## 平台代管的 MCP

`taiwan-law` 由平台代管，程式、資料來源與授權見 `apps/web/demo/hosted-mcp/taiwan-law/` 的 `NOTICE.md` 與 `LICENSE`。
