---
name: yield-price-calc
description: 要換算殖利率與價格時用：給殖利率算百元價、給百元價算到期殖利率、目前殖利率、應計利息（前手息）、除息價和含息價差在哪、買一筆債券交割要付多少錢。
---

# 殖利率與百元價格換算

台灣的債券用**殖利率**報價、用**百元價**（面額每 100 元值多少）成交。殖利率越高，價格越低：同一張債券未來的利息與本金固定，要求的報酬越高，現在願意付的錢就越少。這個 skill 照櫃買中心的換算公式，把殖利率和百元價互相換算，並算出交割時要付的金額。

## 開始前

1. `memory_read` `bond-playbook`。有「要試算的部位」就用那幾檔；試算完在「試算紀錄」加一列。
2. 要算的債券只有代號：先用 bond-types 的腳本查票面利率、發行日、到期日。

## 先確認能不能用一般公式

腳本只適用**固定利率、到期一次還本、每年付息 1 次或 2 次**的債券。下列情況不要硬算，請使用者用櫃買中心官方試算或問證券商：
- 分次還本（bond-types 的 `warnings` 會標出）。
- 畸零年期（發行期間不是整數年，例如 3 年 6 個月；給 `--issue` 時腳本會擋下來）。
- 浮動利率、零息、可轉換公司債、附買回或賣回條件的債券。
- 付息次數代碼不是 1，且公開說明書還沒確認付息方式。

## 流程

**第一步：確認交割日。** 櫃買等殖成交系統的公債交割日是**成交日後第 2 個營業日**（例如 12 月 29 日成交、12 月 31 日交割）。遇到國定假日與颱風停市要順延，請使用者對照櫃買中心開休市日期表（https://www.tpex.org.tw/zh-tw/announce/market/holiday.html）；證券商營業處所議價的交割日以成交單為準。

**第二步：用腳本算。**

```bash
# 殖利率 → 百元價（加 --face 成交面額，算交割金額）
python3 ${CLAUDE_SKILL_DIR}/scripts/bond_calc.py price --coupon 2 --maturity 2036-10-27 --settle 2026-12-31 --yield 1.919 --face 5000000 --json
# 百元價 → 殖利率
python3 ${CLAUDE_SKILL_DIR}/scripts/bond_calc.py yield --coupon 1.875 --maturity 2056-05-29 --settle 2026-12-31 --price 91.9791 --json
```

每年付息 2 次的債券加 `--frequency 2`；知道發行日就加 `--issue`，腳本會檢查是不是畸零年期。輸出：
- `clean_price`：除息百元價（報價），四捨五入到小數第 4 位。
- `accrued_per_100`：每百元應計利息（前手息）；`dirty_price`：含息價 = 除息價 + 應計利息。
- `current_yield_pct`：目前殖利率 = 票面利率 ÷ 除息百元價。
- 給 `--face` 時：`clean_amount`、`accrued_amount`（各自四捨五入到元）與 `settlement_amount`（交割金額）。
- `days`、`previous_coupon`、`next_coupon`：算應計利息用的天數與付息日。
- `checks`：自我檢查（用算出的百元價反算殖利率、應計利息不為負、價格不超過未折現現金流量）。`checks_passed` 不是 `true` 時，不要給數字，先回頭檢查輸入。

**第三步：說明結果。** 公式、四捨五入規則、易錯點都在 `${CLAUDE_SKILL_DIR}/references/tw-conventions.md`。

## 易錯點

- **報價是除息價，交割付含息價**。前手息是賣方持有期間的利息，買方先墊給賣方，下次付息日再整筆領回來。
- **到期殖利率不等於報酬率**：它假設持有到期、每次利息都用同一個殖利率再投資；中途賣出的報酬看賣出時的價格。
- **目前殖利率只看今年的利息**，沒算到到期時價格回到 100 的差額，所以低於面額的債券，目前殖利率會低於到期殖利率。
- 計算結果是參考值；實際成交價以證券商報價、成交單為準。

## 輸出格式

1. **結論**：百元價（或殖利率）、交割金額。
2. **輸入與假設**：票面利率、到期日、交割日、付息次數、成交面額。
3. **算式**：腳本的 `formula`、應計天數。
4. **自我檢查**：全部通過才寫數字。
5. **提醒**：這是用櫃買公式算的參考值，不代表現在買得到這個價格。

## 來源

- joselillotrax-cell/fixed-income-mcp：`src/bondmath/pricing.py`（二分法求殖利率）、`src/bondmath/checks.py`（自我檢查的做法；順序檢查在櫃買公式下會誤判，改成反算殖利率）、`src/bondmath/bond.py`，MIT。已改寫為台灣情境：計息改用櫃買中心換算公式（實際天數 D'／D、應計利息與除息價格各自四捨五入到元、百元價四捨五入到小數第 4 位），只保留年付息與半年付息，改寫成 `scripts/bond_calc.py`；驗算用櫃買中心 2026-12-29 等殖成交系統行情表的 10 檔公債，百元價到小數第 4 位全部一致。
- howard-lynn-ye/Fin-RSI：`plugins/fin-fixed-income/skills/bond-conventions-and-accrued/SKILL.md`、`yield-measures-and-bill-quotes/SKILL.md` 的易錯點（應計利息要連同付息日程與交割日一起講、報價是除息價），MIT。已翻譯並改寫為台灣情境，英美債券的計息慣例拿掉。
- JoelLewis/finance_skills：`plugins/wealth-management/skills/fixed-income-sovereign/SKILL.md` 的到期殖利率與目前殖利率說明，MIT。
- 公式：櫃買中心《櫃檯買賣債券殖利率與百元參考價格換算公式》。
