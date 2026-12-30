# 債券殖利率顧問：來源與授權

這位顧問的 skill 與腳本改寫自下列開放授權的專案，已翻譯並改寫為台灣情境（櫃買中心的殖利率曲線、公司債參考利率、債券發行資料與換算公式，台灣的評等等級、稅制與法規）。每個 SKILL.md 結尾的「來源」段落列出該 skill 用到的檔案。原專案的美國公債制度（抗通膨公債、美國券號、半年付息與 30/360 計息慣例）、美國地方政府債、信用違約交換、付費資料服務的工具，以及配置、擇時與推薦個別商品的內容都沒有採用。

## MIT License

授權全文：https://opensource.org/license/mit

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [joselillotrax-cell/fixed-income-mcp](https://github.com/joselillotrax-cell/fixed-income-mcp)（Copyright (c) 2026 José Navarro） | `src/bondmath/pricing.py`、`bond.py`、`analytics.py`、`checks.py`、`schedule.py` | 改作成 `yield-price-calc/scripts/bond_calc.py`：保留二分法求殖利率、存續期間與凸性、情境的一階二階估計與完整重算、自我檢查（教科書的價格與殖利率順序檢查在櫃買公式下會誤判，改成用算出的百元價反算殖利率）；計息改用櫃買中心換算公式（實際天數、應計利息與除息價格各自四捨五入到元、百元價到小數第 4 位），只支援年付息與半年付息，數值存續期間改用 1bp 差分，訊息改成繁體中文。不架成 MCP |
| [JoelLewis/finance_skills](https://github.com/JoelLewis/finance_skills) | `plugins/wealth-management/skills/fixed-income-sovereign/SKILL.md`、`fixed-income-corporate/SKILL.md`、`fund-vehicles/SKILL.md` | 殖利率曲線、到期殖利率、存續期間與凸性、信用利差與評等級距、基金與 ETF 比較的觀念，例子全部換成台灣的指標公債、公司債參考利率與債券 ETF |
| [howard-lynn-ye/Fin-RSI](https://github.com/howard-lynn-ye/Fin-RSI) | `plugins/fin-fixed-income/skills/bond-conventions-and-accrued/SKILL.md`、`duration-convexity-and-dv01/SKILL.md`、`yield-measures-and-bill-quotes/SKILL.md` | 只取易錯點（麥考利與修正存續期間的關係、DV01 用含息價、應計利息要連同付息日程與交割日、報價是除息價），英美債券的慣例與程式庫說明拿掉 |
| [HKUDS/Vibe-Trading](https://github.com/HKUDS/Vibe-Trading) | `agent/src/skills/credit-analysis/SKILL.md` | 只取信用利差的構成與主體評等、債項評等的差別；評分卡與違約模型等信用評分方法不採用 |

## Apache License 2.0

授權全文：https://www.apache.org/licenses/LICENSE-2.0

| 專案 | 用到的檔案 | 修改 |
|---|---|---|
| [TauricResearch/Trading-R1](https://github.com/TauricResearch/Trading-R1) | `trading_r1/skills/bond-analysis/SKILL.md` | 「算出來的和查到的分開標示」寫進 system prompt；平價殖利率不等於即期殖利率寫進 yield-curve |
| [anthropics/financial-services](https://github.com/anthropics/financial-services) | `plugins/partner-built/lseg/skills/macro-rates-monitor/SKILL.md`、`fixed-income-portfolio/SKILL.md` | 只取曲線形狀分類、利差與利率情境的呈現格式；付費資料服務的工具名稱全部拿掉 |

## 政府與公開資料

- 櫃買中心：殖利率曲線、公司債參考利率、等殖成交系統行情表（https://www.tpex.org.tw/zh-tw/bond/info/statistics-daily/gov-daily.html）、OpenAPI 債券發行資料（https://www.tpex.org.tw/openapi/）、《櫃檯買賣債券殖利率與百元參考價格換算公式》。各處都註明出處。
- 美國財政部 Daily Treasury Par Yield Curve Rates（https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve）：美國聯邦政府的公開資料。
- 法規條文：法務部全國法規資料庫（https://law.moj.gov.tw/）。法令依著作權法第 9 條不受著作權保護。

## 平台代管的 MCP

`taiwan-law` 由平台代管，程式、資料來源與授權見 `apps/web/demo/hosted-mcp/taiwan-law/` 的 `README.md` 與 `LICENSE`。
