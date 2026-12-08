# 建立專案時推薦顧問 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建立專案時可以描述想處理的問題，由 LLM 從使用者能用的顧問裡推薦 0～4 位並附理由，使用者勾選後一次加入；沒人接的需求摘要存進 `routing_gaps` 180 天。

**Architecture:** 照舊先建專案。表單有填問題時，前端接著呼叫 `POST /api/projects/:id/recommendations`。伺服器組候選清單（公開＋使用者所屬組織的已上架顧問，排除專案已有的），只把 ref／名稱／category／description 交給 `gemini-3.8-flash`，再把模型回的 ref 對回顧問。前端勾選後逐位呼叫現有的 `POST /api/projects/:id/agents`。

**Tech Stack:** Next.js 16 App Router、AI SDK v7（`ai@7.0.126`：`generateText` + `Output.object`）、`@ai-sdk/google-vertex@^5.0.101`（express mode apiKey）、zod 4、Supabase（Postgres＋pgTAP）、Vitest（打雲端 Supabase）。

**Spec:** `docs/superpowers/specs/2026-12-08-advisor-routing-design.md`（第 7～11 節是這份計畫的依據）

## Global Constraints

- UI 文字、錯誤訊息、註解一律繁體中文；錯誤訊息要說清楚發生什麼、怎麼處理。
- 推薦只能用公開欄位：名稱、description、category。送進模型的內容**不得**含 template id、system prompt、skill、MCP 連線設定、組織名稱。
- 問題描述：trim 後 1～500 字。
- 模型：`gemini-3.8-flash`，`thinkingLevel: 'low'`，`temperature: 0`，逾時 25 秒（`25_000` ms），`maxRetries: 0`，不換備援模型。
- 最多回 4 位；可以回 0 位。
- `routing_gaps` 只存 uncovered 摘要與時間，不存使用者、專案、原文；保存 180 天。
- log 不記問題原文。
- 推薦失敗（逾時、HTTP 錯誤、輸出不符 schema）回 503，訊息：`暫時無法推薦顧問，專案已建立，可以直接進入專案，或稍後再試`。
- 排序原則（寫在 `lib/services/recommendations.ts` 開頭註解）：「推薦只依使用者的問題和顧問公開說明的相關程度，不依創作者身分、收費或付費曝光；同一件事只推最對口的一位。」
- 不新增 `apps/web` 以外的依賴；唯一新依賴是 `apps/web` 的 `@ai-sdk/google-vertex`（runtime 已在用，版本照 `packages/runtime/package.json`）。
- 每個 vitest／`pnpm db:test` 前先看 `D:/orca/workspaces/eric-agenthub/.cloud-test-next`，再 `mkdir D:/orca/workspaces/eric-agenthub/.cloud-test-lock`（拿不到就等），寫 owner（`KAN-34`），跑完 `rm -rf` 該目錄。不要開 `pnpm dev`。
- `pnpm db:push`（migration 套到雲端）之前，先把 migration diff 摘要給主工作區看，同意後才套用。**不 push `main`**。
- commit 訊息格式 `<type>: <功能描述>`，不加單號；每個任務只 stage 自己的檔案（指定路徑，不用 `git add .`）。

## Review Focus

1. 模型回傳的 ref 不在清單、重複，或超過 4 個：只保留清單內、去重後的前 4 個（任務 4 有測試）。
2. 使用者是某組織成員，但該組織的顧問還在草稿或待核准：不能出現在候選裡（任務 2 有測試）。
3. 模型回空字串或只有空白的 uncovered：不寫 `routing_gaps`；超過 300 字的截到 300 字再寫（任務 4 有測試）。
4. 勾選的顧問有一位加入失敗：其他已成功的不重送，失敗的留著顯示原因（任務 7 有測試）。
5. 問題描述只有空白：回 400，不建推薦也不呼叫模型（任務 4 有測試）。

---

### Task 1: `routing_gaps` 資料表與 pgTAP

**Files:**
- Create: `supabase/migrations/20261208000001_routing_gaps.sql`
- Create: `supabase/tests/routing_gaps.test.sql`

**Interfaces:**
- Produces: 資料表 `public.routing_gaps (id bigint generated always as identity primary key, summary text not null check (char_length(summary) between 1 and 300), created_at timestamptz not null default now())`；`created_at` 上有索引。RLS 開啟、無 policy，`revoke all ... from anon, authenticated`（照 `20261014000001_remote_mcp.sql` 的寫法）。只有 secret key（service_role）讀寫。

- [ ] **Step 1: 寫 pgTAP 測試** `supabase/tests/routing_gaps.test.sql`，開頭照 `remote_mcp.test.sql`：`begin; create extension if not exists pgtap with schema extensions; set local role postgres; set local search_path to public, extensions;`。斷言：
  - `has_table('public','routing_gaps')`
  - `relrowsecurity` 為 true
  - `pg_policies` 裡 `routing_gaps` 的 policy 數為 0
  - `anon`、`authenticated` 都沒有 `select`／`insert`／`delete` 權限（`has_table_privilege`）
  - 以 postgres 插入 `summary = ''` 失敗（`throws_ok`，check 違反 `23514`），插入 301 字失敗，插入 `'升學輔導'` 成功
  - 結尾 `select * from finish(); rollback;`
- [ ] **Step 2: 寫 migration**（上面 Produces 的內容，加一行註解說明用途與 180 天保存）。
- [ ] **Step 3: 停下來請主工作區同意套用**：把 migration 全文與「新增一張表、無 policy、不動既有表」的摘要用 `orca orchestration reply --id msg_b06e0d73f3f8` 回給主工作區，等同意。
- [ ] **Step 4: 套用並跑 pgTAP**：同意後拿測試鎖，`pnpm db:push`，再 `pnpm db:test`。Expected：全部 PASS（含既有測試）。
- [ ] **Step 5: Commit**：`git add supabase/migrations/20261208000001_routing_gaps.sql supabase/tests/routing_gaps.test.sql` → `feat: 新增記錄沒人接需求的 routing_gaps 表`

（Step 3 等待期間可以先做任務 2、3、6、7；任務 4、5 的測試要等表在雲端存在。）

### Task 2: 候選清單 `listRecommendableTemplates`

**Files:**
- Modify: `apps/web/lib/services/templates.ts`（在 `listPublishedTemplates` 後面新增）
- Test: `apps/web/test/recommendations.test.ts`（新檔，任務 4 會繼續加）

**Interfaces:**
- Produces:
```ts
export type RecommendCandidate = {
  id: string; name: string; description: string; category: string;
  org_name: string | null;
  required_secrets: { server: string; key: string; description?: string }[];
};
export async function listRecommendableTemplates(db: Db, userId: string, excludeIds: string[]): Promise<RecommendCandidate[]>
```
  `status = 'published'` 且（`org_id is null` 或 `org_id` 在使用者的 `org_members`）；排除 `excludeIds`；依 `created_at` 升冪（固定順序，結果可重現）。`required_secrets` 由 `mcp_servers` 攤平（`server` = MCP 名稱）。select 只取 `id, name, description, category, org_id, mcp_servers, created_at` 和 `org:organizations(name)`，不取 `system_prompt`、`skills_zip_path`。

- [ ] **Step 1: 寫失敗測試**（`describe('listRecommendableTemplates')`），用 `seedUser`、`createTemplate`＋`publishTemplate`，組織照 `chat-route.test.ts` 直接 insert `organizations`／`org_members`：
  - `包含公開與自己組織的已上架顧問，不含別的組織`：建公開 A、自己組織的 B（已上架）、別的組織的 C（已上架）→ 結果 id 含 A、B，不含 C；B 的 `org_name` 是組織名稱、A 是 `null`。
  - `不含草稿與待核准`：自己組織的 D 只 `createTemplate` 沒上架；把 E 的 status 改成 `pending` → 都不在結果裡。
  - `排除 excludeIds`：把 A 放進 excludeIds → 不在結果裡。
  - `攤平需要的金鑰、不帶不公開欄位`：A 的 `mcp_servers` 為 `[{ name: 'crm', transport: 'http', url: 'https://x', required_secrets: [{ key: 'TOKEN', description: 'CRM 金鑰' }] }]` → `required_secrets` 等於 `[{ server: 'crm', key: 'TOKEN', description: 'CRM 金鑰' }]`；物件沒有 `system_prompt`、`mcp_servers` 這兩個 key。
  - 雲端有真的上架顧問，斷言只檢查自己建的 id，不檢查總數。
- [ ] **Step 2: 拿鎖跑** `pnpm -F @agenthub/web test test/recommendations.test.ts`，Expected：FAIL（`listRecommendableTemplates` 不存在）。
- [ ] **Step 3: 實作**（組織篩選先查 `org_members` 取 org id 清單，再用 `.or('org_id.is.null,org_id.in.(...)')`；沒有組織時只用 `.is('org_id', null)`）。
- [ ] **Step 4: 跑測試**，Expected：PASS。
- [ ] **Step 5: Commit**：`feat: 列出使用者能被推薦的顧問`

### Task 3: 模型呼叫 `askRecommender`

**Files:**
- Modify: `apps/web/package.json`（加 `"@ai-sdk/google-vertex": "^5.0.101"`），`pnpm install` 更新 `pnpm-lock.yaml`
- Create: `apps/web/lib/recommend-model.ts`
- Test: `apps/web/test/recommend-model.test.ts`

**Interfaces:**
- Produces:
```ts
export const RECOMMEND_MODEL = 'gemini-3.8-flash';
export const RECOMMEND_TIMEOUT_MS = 25_000;
export type CatalogEntry = { ref: string; name: string; category: string; description: string };
export type ModelPicks = { picks: { ref: string; reason: string }[]; uncovered: string };
export type AskRecommender = (input: { projectName: string; problem: string; catalog: CatalogEntry[] }) => Promise<ModelPicks>;
export function createRecommender(opts?: { fetch?: typeof fetch; timeoutMs?: number }): AskRecommender;
```
  失敗（逾時、HTTP 錯誤、輸出不符 schema）一律丟錯，不在這裡轉成 HttpError。

- [ ] **Step 1: 寫失敗測試**，用假的 `fetch`（記下 request body，回 Vertex 格式 `{ candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(...) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } }`），測試裡 `vi.stubEnv('VERTEX_API_EXPRESS_MODE_KEY', 'k')`：
  - `回傳模型挑的 ref 與理由`：假回應 `{ picks: [{ ref: 'a1', reason: '審合約' }], uncovered: '' }` → 結果相同。
  - `送出的請求`：URL 含 `models/gemini-3.8-flash:generateContent`；body 的 `generationConfig.temperature` 是 0、`generationConfig.thinkingConfig.thinkingLevel` 是 `'low'`（大小寫以實際送出為準，斷言用 `toMatch(/low/i)`）、有 `responseSchema`（或 `responseJsonSchema`）；`systemInstruction` 含「分流助理」與「不寫人名、公司名、金額」；user 內容含 `專案名稱：`、`顧問清單：`、`使用者描述的問題：` 與 problem 原文；**不含** catalog 以外的欄位（catalog 只有 ref／name／category／description）。
  - `輸出不符 schema 時丟錯`：假回應 text 為 `'{"picks":"x"}'` → `rejects.toThrow()`。
  - `HTTP 錯誤時丟錯且不重試`：假 fetch 回 429，呼叫次數為 1。
  - `逾時丟錯`：`createRecommender({ fetch: 等到 signal abort 才 reject 的假 fetch, timeoutMs: 50 })` → `rejects.toThrow()`，且在 1 秒內結束。
- [ ] **Step 2: 跑** `pnpm -F @agenthub/web test test/recommend-model.test.ts`（這個檔不碰資料庫，但 global setup 會清測試帳號，一樣要拿鎖），Expected：FAIL。
- [ ] **Step 3: 實作**：`createVertex({ apiKey: env.vertexKey, baseURL: env.vertexBaseUrl, fetch })`；`generateText({ model: vertex(RECOMMEND_MODEL), system: SYSTEM_PROMPT, prompt, output: Output.object({ schema }), temperature: 0, maxRetries: 0, timeout: timeoutMs, providerOptions: { vertex: { thinkingConfig: { thinkingLevel: 'low' } } } })`，回 `result.output`。providerOptions 的 key 以 `@ai-sdk/google-vertex` 實際讀的名稱為準（讀 `node_modules/@ai-sdk/google-vertex/dist/index.d.ts`），測試會驗證 thinkingLevel 真的有送出。`SYSTEM_PROMPT` 一字不差照 spec 第 8 節（含 uncovered 那條「只寫需求的類型，不寫人名、公司名、金額或其他能認出使用者的細節」）。zod schema：`{ picks: z.array(z.object({ ref: z.string(), reason: z.string() })), uncovered: z.string() }`。prompt：`專案名稱：${projectName}\n顧問清單：${JSON.stringify(catalog)}\n\n使用者描述的問題：\n${problem}`。
- [ ] **Step 4: 跑測試**，Expected：PASS；`pnpm -F @agenthub/web typecheck`（或根目錄 `pnpm typecheck`）通過。
- [ ] **Step 5: Commit**：`git add apps/web/package.json pnpm-lock.yaml apps/web/lib/recommend-model.ts apps/web/test/recommend-model.test.ts` → `feat: 推薦顧問的模型呼叫`

### Task 4: 推薦服務與 API

**Files:**
- Create: `apps/web/lib/services/recommendations.ts`
- Create: `apps/web/app/api/projects/[id]/recommendations/route.ts`
- Test: `apps/web/test/recommendations.test.ts`（接任務 2）

**Interfaces:**
- Consumes: `listRecommendableTemplates`（任務 2）、`AskRecommender`／`CatalogEntry`（任務 3）、`getOwnProject`（`lib/services/projects.ts`）
- Produces:
```ts
export type RecommendedAdvisor = RecommendCandidate & { reason: string };
export type Recommendation = { picks: RecommendedAdvisor[]; uncovered: string };
export const RECOMMEND_FAILED = '暫時無法推薦顧問，專案已建立，可以直接進入專案，或稍後再試';
export async function recommendAdvisors(db: Db, userId: string, projectId: string, problem: string, ask: AskRecommender): Promise<Recommendation>
```
  API：`POST /api/projects/:id/recommendations`，body `{ problem: string }`（zod：`z.string().trim().min(1, '請描述想處理的問題').max(500, '問題描述最多 500 字')`），回 `Recommendation`。route 用 `route()`、`requireUser(req)`、`readJson`，`ask` 傳 `createRecommender()`；`export const maxDuration = 60`。

- [ ] **Step 1: 寫失敗測試**（service 層，`ask` 用假的函式記下收到的 catalog）：
  - `非擁有者回 404`：別人的專案 → HttpError 404 `找不到這個專案`。
  - `送給模型的只有公開欄位`：catalog 每一項的 key 恰為 `['category','description','name','ref']`，ref 形如 `a1`、`a2`…，序列化後不含任何 template id 與測試範本的 system prompt 字串。
  - `把 ref 對回顧問`：假 ask 回 `[{ref: <A 的 ref>, reason: 'r'}]` → `picks[0].id` 是 A、`reason` 是 `'r'`，且帶 `required_secrets`、`org_name`。
  - `不認得的 ref、重複的 ref、超過 4 位`：假 ask 回 `['zz', A, A, B, C, D, E]` 的 ref → 結果是 A、B、C、D（4 位、去重、丟掉 zz）。
  - `排除專案已有的顧問`：先 `hireAgent` A，再推薦 → catalog 不含 A。
  - `沒有候選時不呼叫模型`：用 `vi.spyOn` 讓 `listRecommendableTemplates` 回 `[]`（或 mock 模組）→ ask 沒被呼叫，回 `{ picks: [], uncovered: '' }`。
  - `模型失敗回 503`：ask reject → HttpError 503，message 等於 `RECOMMEND_FAILED`。
  - `uncovered 寫進 routing_gaps`：假 ask 回 uncovered `'測試缺口-<uuid>'` → `routing_gaps` 查得到這筆 summary，且該列只有 `id, summary, created_at` 三欄；結束時刪掉這列。
  - `uncovered 空白不寫`：回 `'  '` → 回傳的 uncovered 是 `''`，`routing_gaps` 沒新增。
  - `uncovered 超過 300 字截斷`：回 350 字 → 寫入 300 字，回傳給使用者的仍是完整的。
  - route 層一則：`problem` 只有空白 → 400 `請描述想處理的問題`（照 `chat-route.test.ts` 用 access token 呼叫 `POST`，`vi.mock('@/lib/recommend-model')` 讓 `createRecommender` 回一個會失敗的假函式以確保沒被呼叫）。
- [ ] **Step 2: 拿鎖跑**，Expected：新測試 FAIL。
- [ ] **Step 3: 實作** `recommendAdvisors`：`getOwnProject` → 查專案現有 `agent_instances.template_id`（非 null）當 excludeIds → `listRecommendableTemplates` → 空的就直接回 → 建 catalog（`a${i+1}`）→ `ask`（失敗時 `console.log` 結構化錯誤後丟 `HttpError(503, RECOMMEND_FAILED)`）→ ref 對回、去重、取前 4 → uncovered `trim()`，非空就 insert `routing_gaps`（`slice(0, 300)`；insert 失敗只 `console.error`，不丟）→ `console.log(JSON.stringify({ event: 'recommend', project_id, candidates, picks, uncovered: boolean, ms }))`（不含問題原文）。檔案開頭寫 Global Constraints 的排序原則註解。
- [ ] **Step 4: 跑測試**，Expected：PASS。
- [ ] **Step 5: Commit**：`feat: 建立專案時推薦顧問的 API`

### Task 5: 清理 180 天前的 `routing_gaps`

**Files:**
- Modify: `apps/web/lib/services/recommendations.ts`（新增 `purgeRoutingGaps`）
- Create: `apps/web/app/api/cron/routing-gaps/route.ts`
- Modify: `apps/web/vercel.json`（`crons` 加 `{ "path": "/api/cron/routing-gaps", "schedule": "30 19 * * *" }`）
- Test: `apps/web/test/recommendations.test.ts`

**Interfaces:**
- Produces: `export async function purgeRoutingGaps(db: Db, now = new Date()): Promise<number>`（刪 `created_at < now - 180 天` 的列，回刪除筆數）。cron route 的密鑰檢查照 `app/api/cron/hosted-cleanup/route.ts`（沒設定 `CRON_SECRET` 回 503、不符回 401、印出拒絕原因不印密鑰），成功時 `console.log('[cron] routing-gaps 完成：刪除 N 筆')`，回 `{ deleted: N }`。

- [ ] **Step 1: 寫失敗測試**：插入一列 `created_at = now - 181 天`、一列 `now - 179 天`（summary 帶唯一 uuid）→ `purgeRoutingGaps(db)` 後前者不在、後者還在；route 不帶 authorization → 401；`vi.stubEnv('CRON_SECRET','')` → 503。結束時刪掉自己插的列。
- [ ] **Step 2: 拿鎖跑**，Expected：FAIL。
- [ ] **Step 3: 實作**。
- [ ] **Step 4: 跑測試**，Expected：PASS。
- [ ] **Step 5: Commit**：`feat: 每天清掉超過 180 天的沒人接需求紀錄`

### Task 6: 金鑰欄位抽成共用元件

**Files:**
- Create: `apps/web/components/secret-fields.tsx`
- Modify: `apps/web/components/hire-form.tsx`（改用 `SecretFields`，畫面與行為不變）

**Interfaces:**
- Produces:
```ts
export type NeededSecret = { server: string; key: string; description?: string };
export type SecretValues = Record<string, Record<string, string>>;
export function neededSecrets(servers: Pick<McpServer, 'name' | 'required_secrets'>[]): NeededSecret[];
export function SecretFields(props: { needed: NeededSecret[]; values: SecretValues; onChange: (v: SecretValues) => void }): JSX.Element | null;
```
  `SecretFields` 就是現在 `hire-form.tsx` 裡 `<fieldset>` 那一整塊（標題「這位顧問的工具需要你的金鑰」、提示「只會存在你的專案裡，創作者看不到。」、每格 `required`、`type="password"`）；`needed` 為空時回 `null`。

- [ ] **Step 1: 搬移**：把 `hire-form.tsx` 的 `needed` 計算改成 `neededSecrets(mcpServers)`、fieldset 改成 `<SecretFields needed={needed} values={secrets} onChange={setSecrets} />`。
- [ ] **Step 2: 驗證**：`pnpm typecheck` 通過；`git diff` 確認 hire-form 的 JSX 輸出與原本一致（同樣的 class、文字、屬性）。
- [ ] **Step 3: Commit**：`refactor: 顧問金鑰欄位抽成共用元件`

### Task 7: 逐位加入的邏輯

**Files:**
- Create: `apps/web/lib/hire-in-order.ts`
- Test: `apps/web/test/hire-in-order.test.ts`

**Interfaces:**
- Produces:
```ts
export type HireOutcome = { ok: true } | { ok: false; error: string };
export async function hireInOrder(
  templateIds: string[],
  hire: (templateId: string) => Promise<void>,
  done: ReadonlySet<string>,
): Promise<Map<string, HireOutcome>>;
```
  依序（不並行）呼叫 `hire`；`done` 裡的跳過不呼叫、也不放進結果；某位失敗不中斷，記下 `error`（`(err as Error).message`）後繼續下一位。

- [ ] **Step 1: 寫失敗測試**（純函式，不碰資料庫；照規則仍拿鎖）：
  - `依序呼叫`：記錄呼叫順序與同時進行的數量，順序等於輸入、最大並行數為 1。
  - `失敗不中斷`：第二位丟 `new Error('請填寫金鑰：crm.TOKEN')` → 結果第一、三位 `{ ok: true }`，第二位 `{ ok: false, error: '請填寫金鑰：crm.TOKEN' }`。
  - `跳過已加入的`：`done` 含第一位 → `hire` 沒以它呼叫，結果沒有它。
- [ ] **Step 2: 跑**，Expected：FAIL。
- [ ] **Step 3: 實作**。
- [ ] **Step 4: 跑**，Expected：PASS。
- [ ] **Step 5: Commit**：`feat: 依序加入勾選的顧問`

### Task 8: 建立專案表單與推薦清單畫面

**Files:**
- Modify: `apps/web/components/new-project-form.tsx`
- Create: `apps/web/components/advisor-picks.tsx`
- Modify: `apps/web/app/projects/page.tsx`（空狀態文案改成「取個名字建立第一個；描述想處理的問題，會推薦適合的顧問。建立時會替專案準備一台 agent 的工作電腦，約需一分鐘。」）

**Interfaces:**
- Consumes: `Recommendation`／`RecommendedAdvisor`（任務 4，型別 import）、`SecretFields`／`SecretValues`（任務 6）、`hireInOrder`（任務 7）、`api`（`lib/client-api.ts`）
- Produces: `export function AdvisorPicks(props: { project: { id: string; name: string }; problem: string }): JSX.Element`

畫面照 spec 第 7 節的兩張草圖：

- [ ] **Step 1: `NewProjectForm`**：多一個 `<textarea>`（label「想處理什麼問題？（選填，填了會推薦顧問）」、placeholder「例如：要跟新供應商簽一年的合約，想確認條款和稅務」、`maxLength={500}`、右下角 `N/500` 字數）。按鈕：問題空白時「建立專案」（行為照舊：建完 `router.push`），有填時「建立並推薦顧問」。有填時建完專案不跳頁，改成在同位置渲染 `<AdvisorPicks project={...} problem={problem.trim()} />`。
- [ ] **Step 2: `AdvisorPicks`**：掛載時呼叫推薦 API，狀態：
  - 載入中：「專案「<名稱>」已建立，正在準備工作電腦。」＋「正在找適合的顧問…（通常幾秒，最久約半分鐘）」＋「略過，進入專案」連結（`/projects/:id`）。
  - 失敗：`notice-error` 顯示 API 的錯誤訊息＋「再試一次」按鈕（重新呼叫）＋「進入專案」。
  - 0 位：顯示 uncovered（有的話「這部分目前沒有顧問處理：…」，沒有的話「目前市集裡沒有適合這個問題的顧問」）＋「到市集看看」（`/`）＋「進入專案」。
  - 有推薦：每位一張可勾選的卡片（名稱連到 `/templates/:id`，`target="_blank"`；category chip；有 `org_name` 加組織 chip；有 `required_secrets` 加「需要你的金鑰」chip；下一行是 reason）。預設勾選沒有金鑰需求的，需要金鑰的預設不勾；勾了就在卡片下展開 `<SecretFields>`。uncovered 非空時在清單下方顯示「這部分目前沒有顧問處理：…」。底部「略過，進入專案」與「加入 N 位並進入」（N＝勾選數；0 時按鈕 disabled）。
  - 送出：用 `hireInOrder(勾選的 id, (id) => api(`/api/projects/${project.id}/agents`, { method: 'POST', json: { template_id: id, secrets: 該位的金鑰值 } }), 已加入的集合)`；成功的卡片標「已加入」並鎖定；失敗的卡片下方顯示錯誤訊息、保持勾選。全部成功才 `router.push(`/projects/${project.id}`)`。
  - 樣式用既有的 `.panel`、`chip`、`notice`、`btn`、`field`、`hint`、設計 token，不寫死色碼。
- [ ] **Step 3: 驗證**：`pnpm typecheck` 通過，`pnpm -F @agenthub/web build` 成功（記憶體緊，build 前確認沒有其他 build／test 在跑）。
- [ ] **Step 4: Commit**：`git add apps/web/components/new-project-form.tsx apps/web/components/advisor-picks.tsx apps/web/app/projects/page.tsx` → `feat: 建立專案時描述問題並勾選推薦的顧問`

### 收尾（不屬於任何任務，由主控在全部任務後做）

- 全部 `pnpm test`（拿鎖）與 `pnpm typecheck`。
- 正式站驗收依 spec 第 11 節，要等 PR 合併、部署之後；push `main` 前一定先問主工作區。
