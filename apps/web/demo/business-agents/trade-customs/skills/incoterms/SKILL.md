---
name: incoterms
description: 報價或下單要用 FOB、CIF、EXW 還是 DDP，誰付運費保險、誰辦報關、風險什麼時候移轉，貿易條件怎麼影響台灣的進口完稅價格，外國賣家說要 DDP 寄到台灣要注意什麼時用。用自己的話比較各條件的責任與風險，換算成台灣的完稅價格。
---

# 國際貿易條件

貿易條件是買賣雙方的分工表：誰付運費、誰買保險、誰辦出口和進口報關、貨在哪個點出事算誰的。它不是法律，也不決定海關怎麼算稅；台灣海關一律用到岸價格算完稅價格。

## 開始前

1. `memory_read`，`names: ["trade-playbook"]`。看常用貿易條件、運輸方式（海運整櫃、併櫃、空運、快遞）、進口還是出口。
2. 讀 `${CLAUDE_SKILL_DIR}/references/incoterms-table.md`。

## 步驟

1. **確認情境**：買方還是賣方、運輸方式、裝貨地與目的地、誰比較有能力安排運輸與報關（有沒有配合的貨代或報關行）。
2. **比較條件**：依 references 的對照表，挑 2～3 個合適的條件並排比較：風險移轉點、誰付主運費、誰買保險、出口與進口報關誰辦。
   - 貨櫃或空運：提醒 FCA、CPT、CIP 比 FOB、CFR、CIF 貼近實際。
   - 買方對運輸不熟：C 組或 D 組讓賣方安排，但要知道 C 組風險仍在出發地移轉。
3. **檢查契約或報價上的寫法**：
   - 有沒有寫版本（Incoterms 2020）。
   - 指定地點是不是寫到港口、倉庫或地址。
   - 運費「預付／到付」的寫法和條件相符（例如 FOB 卻寫運費預付，要問清楚）。
   - CIF、CIP 的保險：承保範圍與金額要寫，誰是受益人。
4. **換算完稅價格**：依 references 的換算表說明要加或扣哪些費用；要算稅費時接 import-duty-estimate。
5. **DDP 進口到台灣**：提醒要先講好外國賣方用誰的名義報關、納稅義務人是誰、進口營業稅繳納證開給誰；開給賣方的話，台灣買方不能拿來扣抵。

## 輸出格式

```markdown
## 情境
- 我方：買方　運輸：海運整櫃　從：越南胡志明市　到：台灣基隆港
## 比較
| 條件 | 風險移轉 | 主運費 | 保險 | 出口報關 | 進口報關與稅 | 適合嗎 |
|---|---|---|---|---|---|---|
## 契約寫法建議
- 「FCA ○○ Container Yard, Ho Chi Minh City, Incoterms 2020」
## 對台灣完稅價格的影響
- FCA 要加運至基隆的運費與保險費（關稅法第 29 條）
```

## 交付前檢查

- [ ] 說明是用自己的話整理的，沒有抄規則原文。
- [ ] 寫了版本與指定地點。
- [ ] 換算完稅價格有條號。

## 不要做

- 不抄國際商會的 Incoterms 規則原文；用自己的話說明差異。
- 不改寫契約條款、不審付款條件或信用狀；合約條款交給法務顧問。
- 不做出口報價與定價（不在這位顧問的範圍）。
- 不建議用貿易條件把運費從發票拆出去少報完稅價格；運費依實際情況申報。

## 下一步

- 算進口稅費 → import-duty-estimate
- 契約條款、違約責任、付款條件、信用狀 → 交給法務顧問
- 運送中貨損理賠爭議 → 交給法務顧問，必要時請律師。

## 來源

- mochistudio-vn/kitviet，`xuat-nhap-khau/claude-code/kv/skills/giai-thich-incoterms/SKILL.md`（11 種條件的費用與風險分工、指定地點要寫清楚、貨櫃改用 FCA 類條件），MIT。已翻譯並改寫為台灣情境：加上對台灣完稅價格的換算與 DDP 進口到台灣的納稅義務人、進口營業稅扣抵問題；刪掉付費版廣告段落。
- elimorals/Skills_MX，`importadores-mx/skills/comparador-incoterms/SKILL.md`（幾個條件並排比較到岸成本），Apache-2.0。墨西哥的稅目沒有採用。
- a5c-ai/babysitter，`library/specializations/domains/business/logistics/skills/incoterms-compliance-checker/SKILL.md` 的檢查項目（條件與運輸方式是否相符、風險移轉點、費用分工、保險責任），MIT。
- sickn33/agentic-awesome-skills，`skills/customs-trade-compliance/SKILL.md` 的「貿易條件分配契約義務，不決定海關的核估方法」，Apache-2.0。
