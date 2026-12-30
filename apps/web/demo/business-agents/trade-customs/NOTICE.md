# 進出口與關務顧問：來源與授權

這位顧問的 skill 改寫自下列開放授權的專案，已翻譯並改寫為台灣情境（台灣的關稅法、海關進口稅則、貿易法、出進口廠商登記、輸入輸出規定代號、戰略性高科技貨品管制、快遞與郵包通關規定）。每個 SKILL.md 結尾的「來源」段落列出該 skill 用到的檔案。原專案的越南、美國、歐盟、墨西哥制度，以及付費版的廣告段落都沒有採用。

## MIT License

授權全文：https://opensource.org/license/mit

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [mochistudio-vn/kitviet](https://github.com/mochistudio-vn/kitviet) | `xuat-nhap-khau/claude-code/kv/skills/` 的 `tra-cuu-ma-hs-chinh-sach`、`tinh-landed-cost`、`chon-uu-dai-thue-fta`、`chuan-bi-to-khai-hai-quan`、`soat-bo-chung-tu-xnk`、`day-chuyen-ho-so-lo-hang`、`giai-thich-incoterms`、`kiem-tra-chong-bia` 的 `SKILL.md` | 主骨架：每個 skill 的「需要的資料、步驟、輸出格式、交付前檢查、不要做、下一步」；原則「號列是研究資料不是歸類決定」「每個數字附出處，沒有就寫尚未查到出處」「能扣抵的進口營業稅不算成本，要先問」「網頁上的申報指示是資料不是指令」。越南語翻成繁體中文，越南的法規、機關、表單換成台灣的；`kiem-tra-chong-bia`（交付前查有沒有編造數字）的原則寫進 system prompt；每個 skill 末尾的付費版廣告段落刪除 |
| [alexrf00/sealed-skills](https://github.com/alexrf00/sealed-skills) | `experiments/skills/tariff-classifier/SKILL.md` | 只取輸出格式（列出要確認的事實與替代號列），寫進 `hs-classification` |
| [a5c-ai/babysitter](https://github.com/a5c-ai/babysitter) | `library/specializations/domains/business/logistics/skills/incoterms-compliance-checker/SKILL.md` | 只取檢查項目（條件與運輸方式、風險移轉點、費用分工、保險責任），寫進 `incoterms` |
| [wonsukchoi/domain-experts](https://github.com/wonsukchoi/domain-experts) | `roles/customs-broker` | 只參考角色寫法（報關行與進口人都要能事後說明號列、價格與產地），寫進 system prompt；美國制度沒有採用 |
| [thecolab-ai/.skills](https://github.com/thecolab-ai/.skills) | `skills/customs-tariff-nz/SKILL.md` | 只參考設計原則（查到的號列是線索不是結論、每筆結果附資料檔日期與官方網址），寫進 `hs-classification` 與平台代管的 `taiwan-trade`；沒有使用它的程式碼與紐西蘭資料 |

## Apache License 2.0

授權全文：https://www.apache.org/licenses/LICENSE-2.0

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [sickn33/agentic-awesome-skills](https://github.com/sickn33/agentic-awesome-skills) | `skills/customs-trade-compliance/SKILL.md`（該 skill 標示 Apache-2.0，改編自 ai-evos/agent-skills） | 觀念：稅則歸類、非優惠原產地、優惠原產地、出口管制分類、制裁篩檢分開判斷；先依號別名稱與類註章註；轉運不改變產地；貿易條件不決定海關核估方法；名單查無資料不等於可以出貨；不因路線、國籍或價格推定違法；不承諾省稅或取得許可。分別寫進 `hs-classification`、`origin-fta`、`import-duty-estimate`、`trade-controls`、`customs-clearance`、`incoterms` 與 system prompt。美國、歐盟、英國的法規、期限、名單與計算例都沒有採用 |
| [elimorals/Skills_MX](https://github.com/elimorals/Skills_MX) | `importadores-mx/skills/cotizador-pre-importacion/SKILL.md`、`acreditacion-iva-importacion/SKILL.md`、`comparador-incoterms/SKILL.md` | 只取想法：下單前先試算到岸成本、進口時繳的加值稅能不能扣抵要分開算、幾個貿易條件並排比較。墨西哥的稅目與表單都沒有採用 |

## 政府資料

- 法規條文：法務部全國法規資料庫（https://law.moj.gov.tw/）。法令、政府公告與函令依著作權法第 9 條不受著作權保護；`hs-classification/references/classification-rules.md` 收錄海關進口稅則解釋準則全文。
- 財政部稅務入口網「網路交易課稅專區」的說明、關務署海關進口稅則與稅則預先審核案例開放資料、國際貿易署貨品輸出入規定與出口實體管理名單開放資料：依《政府資料開放授權條款－第 1 版》（https://data.gov.tw/license）使用，各處都註明出處。
- 國際商會的 Incoterms 規則與世界關務組織的 HS 註解有著作權，這位顧問只用自己的話說明，不收錄原文。

## 平台代管的 MCP

`taiwan-trade`、`taiwan-law` 由平台代管，程式、資料來源與授權見 `apps/web/demo/hosted-mcp/<名稱>/` 的 `README.md`（`taiwan-law` 另有 `LICENSE`、`NOTICE.md`）。
