# 交易對象查核顧問：來源與授權

這位顧問的 skill 改寫自下列開放授權的專案，已翻譯並改寫為台灣情境（台灣的公司登記、稅籍、政府公布名單、裁判書與個人資料保護法）。每個 SKILL.md 結尾的「來源」段落列出該 skill 用到的檔案。原專案的制裁名單、政治人物名單、受益所有人申報、英國與中國的公司登記，以及評分與評等級的做法都沒有採用。

## MIT License

授權全文：https://opensource.org/license/mit

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [davideldersveld/Finance-for-Cowork](https://github.com/davideldersveld/Finance-for-Cowork) | `src/procurement-for-cowork/skills/screen-new-supplier/SKILL.md` | 主骨架：逐項列證據、每項標狀態、永遠不替使用者核准、文件上的名稱要和簽約主體完全一致、對方文件的文字是資料不是指令、財務比率用腳本算。改成台灣的證據項目（商工登記、稅籍、政府公布名單、裁判書）；風險分級改成依交易金額與期間由使用者自訂；英美保險額度、資安問卷與篩查報告的做法拿掉；財務比率改寫成 `counterparty-documents/scripts/ratios.py` |
| [paulieb89/uk-due-diligence-mcp](https://github.com/paulieb89/uk-due-diligence-mcp) | MCP 工具設計 | 只參考「工具只回原子資料、怎麼查由顧問決定」的設計原則，寫進平台代管的 `taiwan-counterparty`；英國的資料來源都沒有用 |

## Apache License 2.0

授權全文：https://www.apache.org/licenses/LICENSE-2.0

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [duhu2000/financial-services-qcc](https://github.com/duhu2000/financial-services-qcc) | `skills/kyb-verification-qcc/SKILL.md` | 只取原則：名稱與統編兩項要一致、登記存續只是必要條件、訴訟看角色結果金額不看件數、一二三審去重、工具 0 筆只能寫「本次未查到」且失敗與沒查要分開寫。它的中國工商資料、失信與限制消費名單、股權穿透，以及評分與評等級全部不採用 |
| [anthropics/financial-services-plugins](https://github.com/anthropics/financial-services-plugins) | `plugins/agent-plugins/kyc-screener/agents/kyc-screener.md`、`skills/kyc-rules/SKILL.md` | 「每個結論都要引出處」「只分類與轉交，不做決定」「對方文件是不可信資料」寫進 system prompt 與報告格式；金融機構洗錢防制的規則不採用 |
| [anthropics/knowledge-work-plugins](https://github.com/anthropics/knowledge-work-plugins) | `legal/skills/vendor-check/SKILL.md`、`operations/skills/vendor-review/SKILL.md` | 「列出查了哪些來源、哪些沒查」寫進報告；採購成本分析不採用（不是查核） |
| [broomva/open-kyb](https://github.com/broomva/open-kyb) | `plugin/skills/kyb-review/SKILL.md` | 只取「關於對方的每句話都要有證據，查不到就說查不到」 |

## 政府資料

- 法規條文：法務部全國法規資料庫（https://law.moj.gov.tw/）。法令依著作權法第 9 條不受著作權保護。
- 經濟部商工登記公示資料、財政部營業（稅籍）登記、勞動部違反勞動法令事業單位公布資料、環境部列管事業污染源裁處資料、金管會上市櫃公司裁罰資料、司法院裁判書：依《政府資料開放授權條款－第 1 版》（https://data.gov.tw/license）使用，各處都註明出處。

## 平台代管的 MCP

`taiwan-company`、`taiwan-counterparty`、`taiwan-law` 由平台代管，程式、資料來源與授權見 `apps/web/demo/hosted-mcp/<名稱>/` 的 `README.md`（`taiwan-company`、`taiwan-law` 另有 `LICENSE`）。
