---
name: import-duty-estimate
description: 進口這批貨要繳多少關稅、貨物稅、營業稅，到岸成本多少、每件多少，要不要先試算再下單，FOB 和 CIF 報價怎麼比時用。用腳本算完稅價格與各項稅費，把「進口時要繳的錢」和「成本」分開，每個稅率附資料版本。
---

# 進口稅費與到岸成本估算

估稅費最容易錯在兩個地方：一是用發票金額直接乘稅率，忘了 FOB 要加運費和保險費；二是把進口營業稅算進成本，其實一般營業人可以扣抵。先把稅基弄對，再分清楚「要付的錢」和「真正的成本」。

## 開始前

1. `memory_read`，`names: ["trade-playbook"]`。看進口營業稅能不能扣抵、常用貿易條件、有沒有判斷過這個商品的號列。
2. 讀 `${CLAUDE_SKILL_DIR}/references/duty-basics.md`（完稅價格、貨物稅、營業稅、推廣貿易服務費的算法與條號）。

## 需要的資料

- 號列（沒有就先用 hs-classification）、原產國、預計進口日期。
- 發票金額、幣別、貿易條件；FOB 要運費與保險費，CFR 要保險費（不知道就請貨代報價，不要自己假設）。
- 報關匯率（請使用者提供當旬匯率，或附 GC331 網址）。
- 數量（從量稅、算每件成本用）。
- 進口營業稅能不能扣抵（trade-playbook 沒有就問）。
- 其他到岸後費用（報關費、內陸運費、倉租、商港服務費），沒有就先不算並寫明。

## 步驟

1. **查稅率**：`taiwan_trade__get_tariff`，`code` 填號列、`import_date` 填預計進口日期。
   - 看原產國能不能用第 2 欄（`col2_groups` 有沒有這個國家代碼）；能用也要有合格的產地證明（origin-fta），沒有就用第 1 欄。
   - `upcoming` 有資料時，提醒「進口日期在某天之後稅率會變」。
   - 稽徵規定欄有代號時，提醒可能要課貨物稅或菸酒稅；貨物稅稅率用 `taiwan_law__search_taiwan_laws` 查貨物稅條例，不憑印象。
2. **算**：用腳本，不心算。

   ```bash
   python3 ${CLAUDE_SKILL_DIR}/scripts/duty.py --terms FOB --value 3000 --freight 200 --insurance 10 --fx 32 \
     --duty-rate 5 --vat-creditable yes --other-costs 8000 --units 500
   ```

   - 稅率是「每公斤新臺幣 38 元或 30%，從高」（get_tariff 回傳的原文是英文寫法，例如 38/KGM or 30% whichever is higher）：`--specific-duty 38 --quantity <公斤> --duty-rate 30`，腳本取高者。
   - 有貨物稅：`--commodity-tax-rate`。推廣貿易服務費使用者知道比率才加 `--trade-fee-rate`，不知道就不加，腳本會寫明沒算。
   - EXW、DAP、DDP 等條件先依 references 換算成 FOB、CFR 或 CIF 再輸入。
3. **分開兩個數字**：
   - 進口時要繳的稅費合計（`payable_total`，含營業稅）。
   - 到岸成本：營業稅能扣抵就不算進去；還沒問過能不能扣抵時，兩種都列，並請使用者確認。
4. **敏感度**（使用者要決定要不要下單時）：匯率 ±2%、運費 ±20%、有沒有協定稅率，各跑一次腳本，列出到岸成本的變化。
5. **多品項**：每個號列分開算（稅率不同）；共同的運費、保險費、其他費用依金額或重量分攤，寫明分攤方式。

## 輸出格式

```markdown
## 假設
- 號列：9617.00.10.00-9（候選，依 hs-classification）　原產國：日本　進口日期：YYYY-MM-DD
- 稅率：第 1 欄 5%（taiwan_trade__get_tariff；資料版本：……）
- 報關匯率：32（使用者提供，YYYY 年 M 月上旬）
- 進口營業稅：可以扣抵（trade-playbook）
## 試算
| 項目 | 金額（元） | 算法 |
|---|---|---|
| 完稅價格 | 102,720 | FOB 3,000＋運費 200＋保險 10，× 32（關稅法第 29 條、第 39 條） |
| 關稅 | 5,136 | 完稅價格 × 5% |
| 營業稅 | 5,393 | （完稅價格＋關稅）× 5%（營業稅法第 20 條） |
| 進口時要繳 | 10,529 | |
| 到岸成本 | …… | 營業稅可扣抵，不算進成本 |
## 沒算進去的
- 推廣貿易服務費（比率未提供）、機動稅率、反傾銷稅、報關行費用……
## 報關前要核對
- 到關港貿單一窗口 GC411（https://portal.sw.nat.gov.tw/APGQ/GC411）核對進口當日稅率。
```

## 交付前檢查

- [ ] 稅率來自 `taiwan_trade__get_tariff`，寫了資料版本；有 `upcoming` 時寫了生效日。
- [ ] 金額是腳本算的，算法欄有條號。
- [ ] FOB／CFR 的運費、保險費是使用者或貨代給的，不是假設的。
- [ ] 營業稅算不算成本有依據（trade-playbook 或使用者回答），沒問過就兩種都列。
- [ ] 寫了沒算進去的項目。

## 不要做

- 不憑印象填稅率、貨物稅率或推廣貿易服務費比率。
- 不建議把發票金額寫低、把運費拆出去不申報、改用稅率較低的號列來省稅；使用者要求時拒絕，說明海關緝私條例第 37 條的風險。
- 不保證海關會接受申報的價格（海關可以依關稅法第 30 條至第 35 條另行核估）。

## 下一步

- 號列不確定 → hs-classification
- 想用協定稅率 → origin-fta
- 進口營業稅怎麼申報扣抵、怎麼入帳 → 交給會計稅務顧問
- 海關另行核估價格、要補稅 → 這種情況要找報關行或關務律師。

## 來源

- mochistudio-vn/kitviet，`xuat-nhap-khau/claude-code/kv/skills/tinh-landed-cost/SKILL.md`（先換算到進口口岸價格、要付的錢與成本分開、能扣抵的進口增值稅不算成本且要先問、多品項分攤、敏感度分析），MIT。已翻譯並改寫為台灣情境：稅基改成關稅法第 29 條、貨物稅條例第 18 條、加值型及非加值型營業稅法第 20 條；越南的特別消費稅與環境保護稅換成貨物稅；試算改寫成 `scripts/duty.py`；刪掉付費版廣告段落。
- elimorals/Skills_MX，`importadores-mx/skills/cotizador-pre-importacion/SKILL.md`（下單前先試算整批到岸成本）、`acreditacion-iva-importacion/SKILL.md`（進口時繳的加值稅能不能扣抵要分開算），Apache-2.0。墨西哥的稅目與表單都沒有採用。
- sickn33/agentic-awesome-skills，`skills/customs-trade-compliance/SKILL.md` 的 Valuation 步驟（依完稅價格順序與應加費用、貿易條件不決定海關的核估方法、缺資料就列出缺什麼而不是自己扣減），Apache-2.0。
