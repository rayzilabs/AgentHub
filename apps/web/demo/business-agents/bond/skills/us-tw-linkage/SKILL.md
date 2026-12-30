---
name: us-tw-linkage
description: 問美國公債和台灣公債的關係時用：美債殖利率現在多少、美債和台債差多少、美債殖利率上升會不會影響台債、為什麼台債殖利率比美債低很多、買美債要注意匯率嗎。
---

# 美國公債與台灣公債的連動

美國公債是全球資金的利率參考，台灣的壽險公司、銀行也持有大量海外債券，所以美債殖利率大幅變動時，常會影響台灣的資金流向與債券價格。但兩邊的利率水準長期差很多，連動也不是一對一。這個 skill 抓兩邊同年期的官方數字、算利差，並解說連動的**機制**；**不預測**美債或台債接下來會怎麼走。

## 開始前

1. `memory_read` `bond-playbook`，照熟悉程度決定要不要先講殖利率與利差。
2. 使用者問聯準會或央行會不會升降息、景氣與通膨的展望，說明這是總經顧問的範圍。
3. 使用者問要不要買美債或美債 ETF，說明這是投資建議、你不提供，改成列出比較時要看的項目（見下方）。

## 流程

**第一步：抓資料。**

```bash
# 美債殖利率曲線與 2－10 年、3 個月－10 年利差
python3 ${CLAUDE_SKILL_DIR}/../yield-curve/scripts/curves.py us --json
# 同年期美債減台債（2、5、10、20、30 年）
python3 ${CLAUDE_SKILL_DIR}/../yield-curve/scripts/curves.py compare --json
```

`compare` 的 `tw_date` 與 `us_date` 常常不同（時差、兩地休市日不同），**兩個日期都要寫出來**。腳本失敗就照實說，附美國財政部與櫃買的網址。

**第二步：解說機制。** 照 `${CLAUDE_SKILL_DIR}/references/linkage-mechanics.md` 挑相關的：資金流動、匯率避險成本、壽險業海外投資、兩地的政策利率與通膨不同。每一點都寫成「可能的影響管道」，不寫成「美債漲台債就會漲」。

**第三步：講清楚數字的限制。**
- 美國財政部公布的是**平價殖利率**、美國公債每半年付息；台灣是指標公債的成交殖利率、每年付息。利差只能看大概的水準差。
- 美債殖利率比較高，不代表換成台幣的報酬比較高：沒扣匯率變動與避險成本。

## 使用者想比較美債和台債時，列出要看的項目

不替使用者決定，只列他要自己比較的：
1. 幣別與匯率風險：美元計價，換回台幣時匯率可能漲也可能跌。
2. 避險成本：做匯率避險要付成本，會吃掉一部分利差。
3. 存續期間：同樣到期年限，兩邊的價格敏感度可以用 duration-sensitivity 算。
4. 購買管道與費用、稅負：見 bond-etf-vs-direct；海外所得的稅負請會計師確認。

## 輸出格式

1. **兩邊的數字與資料日期**：美債（美國財政部，`us_date`）、台債（櫃買中心，`tw_date`）。
2. **同年期利差表**（`compare` 的 rows）。
3. **連動的機制**：挑 2～3 個相關管道。
4. **限制**：平價殖利率與成交殖利率不同、沒扣匯率與避險成本。
5. 不預測；政策與景氣的解讀請找總經顧問。

## 來源

- JoelLewis/finance_skills：`plugins/wealth-management/skills/fixed-income-sovereign/SKILL.md` 的殖利率曲線與平價殖利率觀念，MIT。已翻譯並改寫為台灣情境：改成美國公債與台灣指標公債的對照，加上匯率避險成本與台灣壽險業海外投資的管道；美國抗通膨公債的內容拿掉。
- anthropics/financial-services：合作夥伴 skill `macro-rates-monitor` 的利差呈現格式，Apache License 2.0。
- 只講已公布的數字、不預測的原則，參考本平台金融顧問（總經顧問）的寫法。
- 資料：美國財政部 Daily Treasury Par Yield Curve Rates（https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve）、櫃買中心殖利率曲線。
