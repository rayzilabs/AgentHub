---
name: tax-calendar
description: 問到報稅期限時用：這個月或下個月要報什麼稅、今年完整的報稅行事曆、某個申報的最後一天是哪天（遇到假日有沒有順延）、扣繳憑單 1 月什麼時候截止、要一份可以匯入 Google 或 Apple 行事曆的 .ics 檔。
---

# 全年申報期限行事曆

中小企業最怕的不是算錯，是忘記報。這個 skill 依公司的型態與營業稅身分，排出一整年的國稅期限，並處理遇到假日的順延，必要時產生 .ics 檔讓使用者匯入行事曆。

## 開始前

1. `memory_read` `accounting-playbook`。要知道：公司或行號、營業稅是 401 每兩月、按月（零稅率）還是小規模營業人、有沒有扣繳義務（付租金、執行業務報酬、薪資）。
2. 沒有設定：問「你們是公司還是行號？有開統一發票嗎？有沒有付房租或外包費給個人？」。
3. 只問「這個月要報什麼」時，只處理接下來 1～2 個月，不用排全年。

## 流程

**第一步：產生法定日期。**

```bash
python3 ${CLAUDE_SKILL_DIR}/scripts/deadlines.py --year 2027 --entity company --vat regular --json
```

- `--entity`：`company`（公司）或 `sole`（獨資、合夥）。
- `--vat`：`regular`（每兩月 401／403）、`monthly`（零稅率按月）、`small`（小規模營業人，國稅局查定）。
- `--no-withholding`：完全沒有扣繳義務時加上。
- `--january-long-holiday`：當年 1 月有連續 3 日以上國定假日時加上（扣繳憑單延到 2/5 申報、2/15 填發，所得稅法第 92 條）。判斷方法：用 `taiwan_holidays__count_workdays` 查 1 月，或看人事行政總處公布的辦公日曆；只算國定假日，週末不算。拿不準時說明兩種日期，請使用者以國稅局公告為準。

**第二步：處理假日順延。** 腳本的每筆期限都有 `check_from`（期限前一天）。對要回答的每一筆呼叫 `taiwan_holidays__add_workdays`，`from` 填 `check_from`、`workdays` 填 1，得到的日期就是實際的最後一天（末日遇星期日、國定假日或其他休息日順延到次日，行政程序法第 48 條第 4 項）。排全年時，可以只查落在週末或國定假日附近的期限，其他期限直接用原日期，但要說明你查了哪些。

**第三步：加上地方稅與其他提醒（不在腳本裡）。** 依 `accounting-playbook` 有沒有不動產、車輛，提醒使用者地方稅（房屋稅、地價稅、使用牌照稅）的開徵期間以地方稅務局寄發的稅單為準；小規模營業人照國稅局寄的繳款書期限繳。

**第四步：需要時產生 .ics。** 加 `--ics /workspace/報稅行事曆-2027.ics`，再用 `deliver_file` 交給使用者，並說明 .ics 裡的日期是法定日期，順延後的日期以你在對話中列的為準（或你可以先把順延後的日期告訴使用者，請他在行事曆裡調整）。

## 輸出格式

| 日期（已順延） | 要做的事 | 誰做 | 依據 |
|---|---|---|---|
| 2027-01-11（一）（1/10 是星期日） | 繳納 12 月扣繳稅款 | 會計或記帳士 | 所得稅法第 92 條 |

表格之後列：
- 依設定不需要做的申報（例如「行號不用暫繳」），避免使用者以為漏了。
- 下一個最近的期限要準備什麼（連到對應的 skill：營業稅用 business-tax，扣繳憑單用 withholding，結算用 corporate-income-tax）。
- 資料截至日期，以及「國稅局如另有公告延長，以公告為準」。

## 來源

- anthropics/knowledge-work-plugins：`small-business/skills/close-month/SKILL.md`、`small-business/skills/tax-prep/SKILL.md`（依期限提醒並把每個期限連到要準備的工作），Apache License 2.0。已翻譯並改寫為台灣情境：美國的季度預估稅期限全部換成台灣國稅的申報與繳納期限，並用 taiwan-holidays 處理假日順延；拿掉排程與連接器。
- amplify-lab/summa-tw-accounting 的申報行事曆（MIT 文件）只用於驗收時交叉核對日期，不搬入內容。
- 條文依法務部全國法規資料庫現行條文（資料截至 2026-12-03），規則整理見 `${CLAUDE_SKILL_DIR}/references/deadline-rules.md`。
