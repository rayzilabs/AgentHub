---
name: duration-sensitivity
description: 問利率變動對債券價格的影響時用：利率漲 1 碼或 1% 我的債券會跌多少、存續期間是什麼、修正存續期間和麥考利存續期間差在哪、凸性、DV01、長債為什麼跌比較多、情境試算。
---

# 存續期間與利率情境

利率上升時債券價格會跌，跌多少看**存續期間**：大致上，存續期間 9 年的債券，殖利率上升 1%（100bp），價格約跌 9%。到期越久、票面利率越低，存續期間越長，價格對利率越敏感。這個 skill 用腳本算存續期間、凸性、DV01，並用幾個固定情境讓使用者看到估計與完整重算的差距。**情境是假設，不是預測**。

## 開始前

1. `memory_read` `bond-playbook`。有「要試算的部位」就用那幾檔；熟悉程度低就先講第一段的直覺，再給數字。
2. 債券只有代號：先用 bond-types 查票面利率與到期日。分次還本、畸零年期、浮動利率不能用這個腳本（見 yield-price-calc 的限制）。
3. 殖利率要有出處：使用者沒給，就用 yield-curve 抓同年期指標公債殖利率當例子，寫出資料日期。

## 流程

**第一步：用腳本算。**

```bash
python3 ${CLAUDE_SKILL_DIR}/../yield-price-calc/scripts/bond_calc.py risk \
  --coupon 2 --maturity 2036-10-27 --settle 2026-12-31 --yield 1.919 --json
```

預設情境 −200、−100、−50、−25、+25、+50、+100、+200bp；要別的情境加 `--shocks 12.5,-12.5`（1 碼 = 0.25% = 25bp）。輸出：
- `macaulay_duration`（年）、`modified_duration`、`effective_duration`（數值存續期間，用來核對）、`dv01_per_100`、`convexity`。
- `scenarios`：每個情境的「只用存續期間」「加凸性」「完整重算」三個百元價，以及完整重算的漲跌幅。
- `checks_passed` 不是 `true` 就不要給數字。

**第二步：解說。** 照 `${CLAUDE_SKILL_DIR}/references/duration-notes.md` 挑相關的觀念：
- 麥考利存續期間是「平均幾年拿回現金」；修正存續期間是「殖利率變 1%，價格約變幾 %」。年付息時，麥考利 = 修正 ×（1 + 殖利率）。
- DV01：殖利率變 1bp，每百元價格變多少；乘上面額 ÷ 100 就是金額。
- 凸性：利率變動越大，只用存續期間估計的誤差越大；凸性讓下跌時跌得比估計少、上漲時漲得比估計多。用情境表的三個數字讓使用者看差距。

## 輸出格式

1. **一句話結論**：例如「這檔殖利率每上升 1%，價格約下跌 ○%（完整重算）」。
2. **輸入與資料日期**：票面利率、到期日、交割日、起始殖利率與出處。
3. **指標表**：麥考利、修正存續期間、DV01（每百元與依面額換算的金額）、凸性。
4. **情境表**：情境、新殖利率、只用存續期間、加凸性、完整重算。
5. **提醒**：情境是假設，不代表利率會這樣變；持有到期且發行人不違約時，到期仍拿回面額，中途賣出才會實現價差。

## 來源

- joselillotrax-cell/fixed-income-mcp：`src/bondmath/analytics.py`（麥考利、修正、數值存續期間互相核對，情境同時列一階、二階估計與完整重算），MIT。已改寫為台灣情境：改用櫃買中心換算公式的現金流量與實際天數，數值存續期間改用 1bp 的中央差分（原本 100bp 在長天期債券會和解析值差 0.01 年以上），預設情境改成 ±25、±50、±100、±200bp，寫進 `yield-price-calc/scripts/bond_calc.py` 的 `risk` 子指令。
- howard-lynn-ye/Fin-RSI：`plugins/fin-fixed-income/skills/duration-convexity-and-dv01/SKILL.md` 的易錯點（麥考利與修正只差 1 + 殖利率／付息次數、DV01 用含息價、大幅變動要加凸性），MIT。已翻譯並改寫為台灣情境。
- JoelLewis/finance_skills：`plugins/wealth-management/skills/fixed-income-sovereign/SKILL.md` 的存續期間與凸性說明，MIT。
- anthropics/financial-services：合作夥伴 skill `fixed-income-portfolio` 的情境呈現格式，Apache License 2.0；付費資料服務的工具名稱拿掉。
