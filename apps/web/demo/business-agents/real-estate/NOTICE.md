# 不動產顧問：來源與授權

這位顧問的 skill 改寫自下列開放授權的專案，已翻譯並改寫為台灣情境（台灣法規、新臺幣、台灣用語與官方出處）。每個 SKILL.md 結尾的「來源」段落列出該 skill 用到的檔案。沒有使用 Apache License 2.0 的來源。

## MIT License

授權全文：https://opensource.org/license/mit

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [soreavis/property-deep-dive](https://github.com/soreavis/property-deep-dive) | `skills/property-deep-dive/countries/tw/playbook.md`、`shared/scams.md`、`shared/latent-defect.md`、`shared/comparable-transactions.md` | 只取台灣的稅費、租賃、預售屋與風險段落，依法務部全國法規資料庫現行條文逐條重新核對並改寫成繁體中文；拿掉外國買方視角、豪宅區行情、租金報酬率與投資建議 |
| [tahodev/baodao-skill](https://github.com/tahodev/baodao-skill) | `taiwan-real-estate/SKILL.md` | 下載網址與檔案格式改寫成 `price-lookup/scripts/lvr.py`；更正門牌去識別化的錯誤 |
| [wenchiehlee/skills](https://github.com/wenchiehlee/skills) | `common/skill-tw-land-realty-comps/` | 參考路名、門牌篩選與分位數統計；更正預售屋與租賃的檔案代號；不採用加權估值與需要改瀏覽器標頭的價格指數抓取 |
| [jackychenlu/tw-life-api-toolbox](https://github.com/jackychenlu/tw-life-api-toolbox) | `src/modules/realestate.ts` | 只參考季資料與每旬資料的取用方式、中位數只算有建物的交易；不使用它的伺服器 |
| [clawic/skills](https://github.com/clawic/skills) | `skills/home-buying/` 的 `SKILL.md`、`setup.md`、`memory-template.md`、`references/budget-guardrails.md` 等 | 工作順序與「瑕疵轉成三種處理」改寫成台灣的買賣流程（要約書或斡旋、簽約、用印、完稅、交屋、過戶、履約保證、地政士） |
| [zubair-trabzada/ai-realestate-claude](https://github.com/zubair-trabzada/ai-realestate-claude) | `realestate-mortgage` | 攤還公式與月付表格改寫成 `mortgage-budget/scripts/mortgage.py`，拿掉美國的房貸保險、地產稅與社區管理費；不使用投資分析類 skill |
| [pchuri/korean-capital-gains-tax-mcp](https://github.com/pchuri/korean-capital-gains-tax-mcp) | 稅額計算回傳每一步算式的設計 | 只參考做法，台灣的稅制與程式碼全部自寫 |

## CC0 1.0 Universal

授權全文：https://creativecommons.org/publicdomain/zero/1.0/

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [hermes-hq/hodios-dist](https://github.com/hermes-hq/hodios-dist) | `skills/review-lease/SKILL.md` | 承租前的檢查面向與輸出格式改寫成台灣的租賃條例、民法與住宅租賃定型化契約 |

## 政府資料

- 法規條文：法務部全國法規資料庫（https://law.moj.gov.tw/）。法令依著作權法第 9 條不受著作權保護。
- 成屋、預售屋、住宅租賃定型化契約應記載及不得記載事項：內政部主管法規共用系統（https://glrs.moi.gov.tw/），行政規則依著作權法第 9 條不受著作權保護。
- 實價登錄開放資料：內政部不動產交易實價查詢服務網（https://plvr.land.moi.gov.tw/DownloadOpenData），依《政府資料開放授權條款－第 1 版》（https://data.gov.tw/license）使用，使用時註明出處。
- 各縣市房屋稅單一自住門檻與差別稅率、租金補貼公告：各縣市政府、財政部稅務入口網與內政部國土管理署的公告與新聞稿，依《政府資料開放授權條款－第 1 版》使用，各處都註明出處。

## 平台代管的 MCP

`taiwan-law` 由平台代管，程式與授權見 `apps/web/demo/hosted-mcp/taiwan-law/` 的 `LICENSE` 與 `README.md`。
