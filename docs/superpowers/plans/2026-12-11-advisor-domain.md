# 顧問大類（金融／企業營運）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 顧問多一個固定清單的「大類」欄位，市集首頁依大類篩選並顯示每類人數。

**Architecture:** `agent_templates` 加 `domain` 欄位（代號，check 限定），migration 依 id 回填現有顧問。代號與中文名稱、篩選與計數邏輯集中在新檔 `lib/domains.ts`（純函式、可單元測試），首頁用網址參數 `?domain=` 在伺服器端篩選。兩個 repo 的 agent.json 補上 `domain`，之後重新上架會帶同樣的值。

**Tech Stack:** Next.js 16（App Router，`searchParams` 是 Promise）、TypeScript、zod、Supabase、Vitest（測試連雲端 Supabase）；金融 repo 是 Python＋pytest。

**Spec:** `docs/superpowers/specs/2026-12-09-advisor-domain-design.md`

## Global Constraints

- 大類代號與名稱只有兩個：`finance`＝「金融」、`business`＝「企業營運」；空字串＝未選。
- 資料庫欄位：`domain text not null default ''`，check 只允許 `''`、`finance`、`business`。
- 細分類 `category` 一律不動：卡片照舊顯示，欄位、驗證都不改。
- 篩選用網址參數 `/?domain=finance`、`/?domain=business`、`/?domain=other`（未選大類者），伺服器端渲染，不靠 JavaScript。
- 首頁篩選按鈕文字格式：`全部 16`、`金融 10`、`企業營運 6`、`其他 N`（N＝0 時不顯示「其他」）。
- 只動公開市集的名冊；組織頁、推薦顧問不改。
- 測試連的是正式站的 Supabase：**Task 1 的 migration 必須先套用**，Task 2 之後的測試才會過。
- 不 commit 到 main 以外的地方前先問使用者；金融顧問重新上架前要先問使用者。

## Review Focus

1. `?domain=` 帶不認得的值（`Finance`、`金融`、陣列 `?domain=a&domain=b`）→ 當「全部」顯示，不報錯。→ Task 2 `parseDomainParam` 測試。
2. `?domain=other` 但沒有未分類顧問 → 名冊顯示「這一類還沒有顧問」，不是空白。→ Task 3 Step 3。
3. 創作者用 API 送 `domain: "金融"`（中文名稱而非代號）→ 400，錯誤訊息是「大類只能選金融或企業營運」。→ Task 2 schema 測試。
4. 既有呼叫端不帶 `domain`（舊版 publish_agents.py、舊的 agent.json）→ 建立時預設空字串、PATCH 時不覆蓋原值。→ Task 2 templates 測試。
5. 計數只算畫面上列出的公開已上架顧問，草稿與組織專用不算。→ Task 2 `domainTabs` 用的是 `listPublishedTemplates` 的結果；Task 6 正式站驗收 16／10／6。

---

### Task 1: migration 與回填

**Files:**
- Create: `supabase/migrations/20261211000001_template_domain.sql`

- [ ] **Step 1: 寫 migration**

```sql
-- 顧問大類：固定清單（finance＝金融、business＝企業營運），空字串＝未選；中文名稱在 apps/web/lib/domains.ts
alter table public.agent_templates
  add column domain text not null default ''
  check (domain in ('', 'finance', 'business'));

update public.agent_templates set domain = 'finance' where id in (
  '118095e9-b7ca-4028-8db2-9b2190ad0928', 'a62f32e1-a19f-46df-b556-4c9eb394ddae', 'cecabaf8-9fcc-4f36-b5c1-56714254bdf2',
  '60551e1e-198d-4132-a084-90a844f32433', '2d03f4f8-0270-420f-98f4-c2f54b7c9b85', '4fc48a68-8e96-4c91-8c0c-37851f545d4f',
  'cb6fcb60-8bd2-404c-9949-2b8d479dac59', 'c11ac871-48c7-46b5-941c-d3ec939d3857', '9bf604a5-0051-4aa3-952a-1aa3571de1d5',
  'f479454c-9d34-4cc5-9ea4-b6151f57b28e',
  -- 已下架的三位示範顧問（金融法規／金融授信／財務分析），之後重新上架時不用再補
  'cf7a58a9-689a-4f76-8e32-b4e2a1ae8ed3', '0402d638-5938-4fd8-9873-c44e67877318', 'b2b556a4-6a25-48ff-a790-61fd19376172'
);

update public.agent_templates set domain = 'business' where id in (
  'e92235ab-fd0c-431e-9e02-c8af9720f73b', '59bef85f-d2cb-4b5d-bd16-3c242a08fdf9', '0cb6b401-ebc2-48fc-a954-86c9c122b492',
  'fc0854e1-e651-4424-980f-9fef11e28377', 'ea2ca119-8397-4e81-98c6-2698978553bc', '90a2627a-2306-44bc-a069-90d746e2b923'
);
```

- [ ] **Step 2: 請使用者在 Supabase Dashboard 的 SQL Editor 套用**（使用者的 CLI 帳號沒有這個專案的權限）。欄位是新增且有預設值，現行正式站程式明列欄位查詢，不受影響。

- [ ] **Step 3: 驗證回填**

Run（eric-agenthub 根目錄，Git Bash）：
```bash
set -a; . ./.env; set +a
curl -s "$SUPABASE_URL/rest/v1/agent_templates?select=domain&status=eq.published&org_id=is.null" -H "apikey: $SUPABASE_SECRET_KEY" -H "Authorization: Bearer $SUPABASE_SECRET_KEY"
```
Expected：16 筆，10 筆 `finance`、6 筆 `business`，沒有空字串。

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20261211000001_template_domain.sql
git commit -m "feat: 顧問範本加上大類欄位並回填現有顧問"
```

---

### Task 2: 大類清單、驗證與資料層

**Files:**
- Create: `apps/web/lib/domains.ts`
- Create: `apps/web/test/domains.test.ts`
- Modify: `apps/web/lib/schemas.ts`（`TemplateFields` 與兩個 schema）
- Modify: `apps/web/lib/services/templates.ts`（`TemplateRow`、`COLUMNS`、`PUBLIC_COLUMNS`、`toPublic`）
- Test: `apps/web/test/schemas.test.ts`、`apps/web/test/templates.test.ts`

**Interfaces:**
- Produces（`lib/domains.ts`）：
  - `DOMAINS: readonly [{ id: 'finance'; label: '金融' }, { id: 'business'; label: '企業營運' }]`
  - `type DomainId = 'finance' | 'business'`
  - `type DomainFilter = DomainId | 'other' | null`（null＝全部）
  - `domainLabel(id: string): string | null`（不認得或空字串回 null）
  - `parseDomainParam(v: string | string[] | undefined): DomainFilter`
  - `filterByDomain<T extends { domain: string }>(list: T[], f: DomainFilter): T[]`
  - `domainTabs(list: { domain: string }[]): { filter: DomainFilter; label: string; count: number }[]`：順序是全部、金融、企業營運、其他；其他 count 為 0 時不列；金融與企業營運就算 0 也列。
- Produces：`TemplateRow.domain: string`、`PublicTemplate.domain: string`；`TemplateInputSchema.domain` 預設 `''`；`TemplatePatchSchema.domain` optional。

- [ ] **Step 1: 寫失敗的測試**

`test/domains.test.ts`（純函式，不連資料庫）：
```ts
const list = [{ domain: 'finance' }, { domain: 'finance' }, { domain: 'business' }, { domain: '' }];
it('parseDomainParam 只認代號與 other，其他都當全部', () => {
  expect(parseDomainParam('finance')).toBe('finance');
  expect(parseDomainParam('other')).toBe('other');
  for (const v of [undefined, '', 'Finance', '金融', ['finance', 'business']]) expect(parseDomainParam(v)).toBeNull();
});
it('filterByDomain', () => {
  expect(filterByDomain(list, null)).toHaveLength(4);
  expect(filterByDomain(list, 'finance')).toHaveLength(2);
  expect(filterByDomain(list, 'other')).toEqual([{ domain: '' }]);
});
it('domainTabs 列出全部與各類人數，沒有未分類就不列其他', () => {
  expect(domainTabs(list)).toEqual([
    { filter: null, label: '全部', count: 4 }, { filter: 'finance', label: '金融', count: 2 },
    { filter: 'business', label: '企業營運', count: 1 }, { filter: 'other', label: '其他', count: 1 },
  ]);
  expect(domainTabs([{ domain: 'finance' }]).map((t) => t.label)).toEqual(['全部', '金融', '企業營運']);
});
it('domainLabel', () => {
  expect(domainLabel('business')).toBe('企業營運');
  expect(domainLabel('')).toBeNull();
});
```

`test/schemas.test.ts` 加：
```ts
it('大類只接受代號或空字串，預設空字串', () => {
  const base = { name: 'x' };
  expect(TemplateInputSchema.parse(base).domain).toBe('');
  expect(TemplateInputSchema.parse({ ...base, domain: 'finance' }).domain).toBe('finance');
  const bad = TemplateInputSchema.safeParse({ ...base, domain: '金融' });
  expect(bad.success).toBe(false);
  expect(bad.error!.issues[0].message).toBe('大類只能選金融或企業營運');
  expect(TemplatePatchSchema.parse({}).domain).toBeUndefined();
});
```

`test/templates.test.ts` 加：
```ts
it('大類存進資料庫、出現在市集；PATCH 不帶大類時保留原值', async () => {
  const creator = await seedUser(db);
  const t = await createTemplate(db, creator.id, { name: 'x', description: '', category: 'ETF', domain: 'finance', system_prompt: 'p', mcp_servers: [] });
  await publishTemplate(db, creator.id, t.id);
  expect((await listPublishedTemplates(db)).find((x) => x.id === t.id)?.domain).toBe('finance');
  await updateTemplate(db, creator.id, t.id, { name: 'y' });
  expect((await getTemplate(db, t.id, creator.id)).domain).toBe('finance');
  await updateTemplate(db, creator.id, t.id, { domain: 'business' });
  expect((await getTemplate(db, t.id, creator.id)).domain).toBe('business');
});
```
其餘既有測試呼叫 `createTemplate` 時沒帶 `domain`：`TemplateInput` 型別裡 `domain` 是 zod `.default('')` 的輸出型別（必填），所以要嘛在 `createTemplate` 的參數型別用 `z.input`，要嘛在這些呼叫補 `domain: ''`。**選補 `domain: ''`**，和這些呼叫已經明寫 `category: ''` 的寫法一致。

- [ ] **Step 2: 跑測試確認失敗**

Run：`cd apps/web && pnpm exec vitest run test/domains.test.ts test/schemas.test.ts test/templates.test.ts`
Expected：domains 找不到模組；schemas 大類測試失敗；templates 新測試失敗。

- [ ] **Step 3: 實作**
  - `lib/domains.ts`：照 Interfaces。
  - `lib/schemas.ts`：`TemplateFields.domain = z.enum(['', 'finance', 'business'], '大類只能選金融或企業營運')`（代號從 `DOMAINS` 組出來，不要手寫兩份）；`TemplateInputSchema` 用 `.default('')`，`TemplatePatchSchema` 用 `.optional()`。
  - `lib/services/templates.ts`：`TemplateRow` 加 `domain: string`；`COLUMNS`、`PUBLIC_COLUMNS` 在 `category` 後面加 `domain`；`toPublic` 帶出 `domain`。`createTemplate`／`updateTemplate` 已經把 input 整包寫進資料庫，不用另外處理。

- [ ] **Step 4: 跑測試確認通過，並跑型別檢查**

Run：`cd apps/web && pnpm exec vitest run test/domains.test.ts test/schemas.test.ts test/templates.test.ts && pnpm exec tsc --noEmit`
Expected：全部 PASS；tsc 沒有錯誤（若別的測試檔呼叫 `createTemplate` 少了 `domain`，照 Step 1 的選擇補 `domain: ''`）。

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/domains.ts apps/web/lib/schemas.ts apps/web/lib/services/templates.ts apps/web/test/domains.test.ts apps/web/test/schemas.test.ts apps/web/test/templates.test.ts <其他補了 domain 的測試檔>
git commit -m "feat: 顧問大類的固定清單、驗證與資料欄位"
```

---

### Task 3: 市集首頁篩選與詳細頁顯示大類

**Files:**
- Modify: `apps/web/app/page.tsx`（`Marketplace`、「顧問名冊」區塊）
- Modify: `apps/web/app/templates/[id]/page.tsx:23`

**Interfaces:**
- Consumes：Task 2 的 `parseDomainParam`、`filterByDomain`、`domainTabs`、`domainLabel`、`PublicTemplate.domain`。

- [ ] **Step 1: 首頁讀參數**：`export default async function Marketplace({ searchParams }: { searchParams: Promise<{ domain?: string | string[] }> })`，`const filter = parseDomainParam((await searchParams).domain)`。`tabs = domainTabs(templates)`、`shown = filterByDomain(templates, filter)`。

- [ ] **Step 2: 篩選按鈕**：放在「顧問名冊」標題列，取代原本的「共 N 位」。每顆是 `<Link>`，`href` 是 `/`（全部）或 `/?domain=<filter>`，加 `scroll={false}`；文字 `{label} {count}`；目前這顆加 `aria-current="page"` 並用 `chip-sage`（其餘用 `chip`）。外層用 `<nav aria-label="依大類篩選">`。

- [ ] **Step 3: 名冊**：列 `shown`。`templates.length === 0` 時維持原本「還沒有人上架顧問」區塊；`templates` 有但 `shown` 是空的（例如 `?domain=other` 而沒有未分類）時顯示 `<p className="text-muted">這一類還沒有顧問。</p>`。

- [ ] **Step 4: 詳細頁**：第 23 行在細分類前面加大類：`domainLabel(template.domain)` 有值時顯示「金融 · 」再接原本的細分類；沒有值時維持原樣。

- [ ] **Step 5: 本機驗證**

Run：`cd apps/web && pnpm exec tsc --noEmit && pnpm dev`（另開終端）後：
```bash
curl -s "http://localhost:3000/" | grep -oE "(全部|金融|企業營運|其他)(<!-- -->)? ?(<!-- -->)?[0-9]+" 
curl -s "http://localhost:3000/?domain=finance" | grep -c 'href="/templates/'
curl -s "http://localhost:3000/?domain=Finance" | grep -c 'href="/templates/'
curl -s "http://localhost:3000/?domain=other" | grep -c "這一類還沒有顧問"
```
Expected：按鈕是全部 16、金融 10、企業營運 6、沒有「其他」；`finance` 列 10 張卡；`Finance` 列 16 張；`other` 出現提示 1 次。本機連的是正式站 Supabase，所以數字和正式站一樣。驗完用 `taskkill /T /F /PID <pid>` 停掉 dev server 並確認 3000 埠已空（`pnpm dev` 用 TaskStop 停不掉）。

- [ ] **Step 6: Commit**

```bash
git add apps/web/app/page.tsx "apps/web/app/templates/[id]/page.tsx"
git commit -m "feat: 市集首頁依大類篩選顧問，詳細頁顯示大類"
```

---

### Task 4: 創作者編輯頁的大類下拉選單

**Files:**
- Modify: `apps/web/components/template-editor.tsx`（第 47 行存檔欄位、第 101～105 行分類欄位）

**Interfaces:**
- Consumes：Task 2 的 `DOMAINS`、`TemplateRow.domain`、`TemplatePatchSchema.domain`。

- [ ] **Step 1: 存檔欄位**：第 47 行送出的物件加 `domain: t.domain`。

- [ ] **Step 2: 下拉選單**：在「分類」欄位前面加 `<label>`：標題「大類」，`<select className="field">`，選項「未選」（值 `''`）加上 `DOMAINS` 各項；hint「決定顧問出現在市集首頁的哪一類。沒選的會歸在「其他」。」

- [ ] **Step 3: 改名**：原本的「分類」標題改成「細分類」，hint 改成「例如：ETF 資金流、人力資源。會顯示在市集卡片上。」

- [ ] **Step 4: 驗證**：`cd apps/web && pnpm exec tsc --noEmit && pnpm exec vitest run test/schemas.test.ts test/templates.test.ts`，Expected：通過。（API 端的存檔行為已由 Task 2 的 templates 測試涵蓋；畫面在 Task 6 正式站目視。）

- [ ] **Step 5: Commit**

```bash
git add apps/web/components/template-editor.tsx
git commit -m "feat: 創作者編輯頁可以選顧問大類"
```

---

### Task 5: 上架設定檔補上大類（兩個 repo）

**Files（eric-agenthub）:**
- Modify: `apps/web/demo/business-agents/{accounting,counterparty,grants,hr,legal,marketing}/agent.json`（`category` 後面加 `"domain": "business"`）
- Test: `apps/web/test/business-agents.test.ts`

**Files（`D:\AgentHub\agenthub-fintech-agents`，另一個 repo，動手前先 `git status`、`git log`，常有別的對話同時在改）:**
- Modify: `agents/*/agent.json` 全部 10 位（`category` 後面加 `"domain": "finance"`）
- Modify: `scripts/publish_agents.py:19`（`FIELDS` 在 `"category"` 後加 `"domain"`）
- Test: `tests/test_publish_agents.py`

- [ ] **Step 1: 寫失敗的測試**
  - `business-agents.test.ts`：在讀取所有企業營運顧問的那段（第 158 行附近）加一個 `it('企業營運顧問的大類都是 business', …)`，對每位 `expect(agent.input.domain).toBe('business')`。
  - `test_publish_agents.py`：`test_template_fields_come_from_agent_json` 的 agent.json 範例與期望字典加 `"domain": "finance"`；新增
    ```python
    def test_every_agent_is_finance_domain():
        for d in sorted((ROOT / "agents").iterdir()):
            assert json.loads((d / "agent.json").read_text(encoding="utf-8"))["domain"] == "finance", d.name
    ```
    （`ROOT` 若測試檔還沒有，用 `Path(__file__).resolve().parent.parent`。）

- [ ] **Step 2: 跑測試確認失敗**
  - `cd apps/web && pnpm exec vitest run test/business-agents.test.ts` → FAIL
  - 金融 repo：`.venv/Scripts/python -m pytest tests/test_publish_agents.py -q` → FAIL

- [ ] **Step 3: 改 agent.json 與 `FIELDS`**。注意：這台機器用 venv python 以文字模式改檔會產生 `\r\r\n`，repo 是 LF，用 Edit 工具改。

- [ ] **Step 4: 跑測試確認通過**：同 Step 2 的兩個指令，Expected PASS；金融 repo 再跑一次完整 `pytest -q` 確認沒有其他測試讀 agent.json 欄位而壞掉。

- [ ] **Step 5: 兩個 repo 各自 commit**

```bash
# eric-agenthub
git add apps/web/demo/business-agents/*/agent.json apps/web/test/business-agents.test.ts
git commit -m "feat: 企業營運顧問的上架設定帶上大類"
# agenthub-fintech-agents
git add agents/*/agent.json scripts/publish_agents.py tests/test_publish_agents.py
git commit -m "feat: 金融顧問的上架設定帶上大類"
```
金融 repo 的重新上架**不在這個 task 做**：migration 已回填同樣的值，重新上架要先問使用者。

---

### Task 6: 整合驗收與上線

- [ ] **Step 1: 完整測試**：`cd apps/web && pnpm test`（runtime 測試要從 Git Bash 跑）。Expected：全部通過。
- [ ] **Step 2: 走 superpowers:finishing-a-development-branch**（使用者規則：push 前必須先過這一步並讓使用者四選一）。合併到 main 並 push 後，Vercel 自動部署正式站；金融 repo 的 commit 一起 push 到它的 main。
- [ ] **Step 3: 正式站驗收**：
```bash
curl -s https://agenthub-kappa-pink.vercel.app/ | grep -oE "(全部|金融|企業營運|其他)(<!-- -->)? ?(<!-- -->)?[0-9]+"
curl -s "https://agenthub-kappa-pink.vercel.app/?domain=finance" | grep -c 'href="/templates/'
curl -s https://agenthub-kappa-pink.vercel.app/templates/118095e9-b7ca-4028-8db2-9b2190ad0928 | grep -c "金融"
```
Expected：全部 16、金融 10、企業營運 6；金融頁 10 張卡；ETF 資金流顧問詳細頁顯示「金融 · ETF 資金流」。
- [ ] **Step 4: 截圖給使用者目視**：首頁（全部、金融兩個狀態）與創作者編輯頁的大類下拉選單，用 Playwright 開正式站（編輯頁要登入有顧問的帳號，沒有就只截首頁並說明）。
