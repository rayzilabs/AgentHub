---
name: sustainability-report
description: 上市櫃小公司第一次寫永續報告書、要檢查報告書草稿缺什麼、要做重大主題鑑別，或想知道同業與大客戶揭露了哪些 ESG 數字時用。依證交所與櫃買中心作業辦法列章節，草稿每個數字標來源、需要證據的句子標出來，並用官方開放資料比較同業。
---

# 永續報告書

第一本永續報告書最常見的問題是：照抄大公司的章節，寫了一堆公司沒做的事；數字和財報、年報對不起來；溫室氣體只寫一個總數，說不出邊界和係數。這個 skill 先依作業辦法把該有的章節列出來，再一章一章對資料，沒有的老實寫「尚未」。

## 開始前

1. `memory_read`，`names: ["esg-playbook"]`，看上市櫃狀態、實收資本額、已有的盤查與報告書。
2. 讀 `${CLAUDE_SKILL_DIR}/references/report-outline.md`；要判斷適用年度時，讀 `${CLAUDE_SKILL_DIR}/../esg-obligations/references/obligations-timeline.md`。
3. 使用者上傳的草稿、去年的報告書、年報用 `read_file` 讀。

## 步驟

1. **確認適用規定**：上市或上櫃、是否屬加強揭露產業指標的行業、路徑圖的盤查與確信範圍、是否要揭露員工薪資（第 4 條之 2）。上市、上櫃都是每年 8 月 31 日前申報；上櫃公司要引條次時，請使用者到櫃買中心法規查詢系統核對作業辦法全文。
2. **列章節與資料表**：照 references 第 1 節，每章寫要什麼資料、誰提供、現在有沒有。
3. **重大主題**：照 references 第 2 節的五步驟，產出候選主題表、利害關係人表與排序表；門檻和最後的清單由公司核定。
4. **草擬或檢查章節**：
   - 每個數字標來源（例如「電費單」「`ghg-inventory` 試算，估算，不是查證結果」「財報」）；和財報、年報要一致。
   - 需要證據的句子標「（需證據：…）」，例如「（需證據：董事會議事錄）」。不用【】。
   - 公司沒做的事寫「尚未」與計畫，不寫成已完成；環保宣稱轉 `green-claims-check` 檢查。
5. **同業與大客戶比較**（需要時）：

   ```bash
   python3 ${CLAUDE_SKILL_DIR}/scripts/listed_esg.py find --topic ghg --company <股票代號> --company <股票代號> --json
   ```

   `--topic` 可用 ghg、energy、water、waste、climate、supply-chain。腳本在沙盒直接下載證交所與櫃買中心的官方資料；連不上時用 `listed_esg.py urls --topic <主題>` 印出官方網址，請使用者下載後用 `--file <檔案>` 讀。比較時寫出報告年度、邊界、是否驗證，不直接排名。

## 輸出

- 適用規定摘要（附出處與資料日期）。
- 章節與資料準備表（章、要什麼、誰提供、狀態）。
- 重大主題的候選表與排序表。
- 章節草稿或草稿檢查意見（缺什麼、數字對不上的地方、沒有證據的句子）。
- 同業比較表（需要時，附出表日期與報告年度）。
- 要確信或查證時，轉 `inventory-review` 並寫「這種情況要找會計師或查驗機構」。
- 結果記進 `esg-playbook` 的「盤查與揭露紀錄」。

## 來源

- takusaotome/claude-skills-library，`skills/esg-reporter/SKILL.md` 與 references 的報告書章節範本、重大性評估流程，MIT。已翻譯並改寫為台灣情境：章節依證交所作業辦法（GRI 通用、行業、重大主題準則，可參考 SASB；產業加強揭露；員工薪資揭露）。
- revfactory/harness-100，`en/99-sustainability-audit/` 的 `materiality-assessment` 五步驟，Apache License 2.0。已翻譯並改寫為台灣情境。
- mohitagw15856/pm-claude-skills，`skills/esg-disclosure-draft/SKILL.md`（草稿每句標證據），MIT。已翻譯並改寫為台灣情境：證據標記改成「（需證據：…）」。
- 上市櫃 ESG 數據：臺灣證券交易所與證券櫃檯買賣中心 OpenAPI「企業 ESG 資訊揭露彙總資料」，依政府資料開放授權條款使用；`scripts/listed_esg.py` 為本平台自寫。
