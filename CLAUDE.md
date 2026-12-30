# AgentHub

專業人士把 SKILL / SOP 包裝成可租用的 AI 顧問；使用者一鍵啟用到自己的專案。單一顧問直接對話；兩位以上時自動出現主管，負責派工（`assign_task`）或召開最多 3 輪的討論（`convene_discussion`）。MVP：沒有金流，安全性刻意不處理（規格 §10）。

- 規格：`docs/superpowers/specs/2026-10-02-agenthub-mvp-design.md`（有疑問以規格為準）
- 實作計畫：`docs/superpowers/plans/`；production 驗證紀錄：`docs/superpowers/reports/`
- Production：https://agenthub-kappa-pink.vercel.app

## 開發原則

1.  不要為了向下相容留垃圾： 直接刪掉過時的路徑，不要疊加相容層
2.  選最簡單的實現： 滿足當前需求就好，別過度抽象和預判
3.  分層成長： 先做出最小可用的端到端版本，再一層層往上疊，別用半成品換掉能跑的產品
4.  保持模組化： 組件職責要分離清楚
5.  優先用成熟的輪子： 能降低複雜度的就用現成函式庫，別重造
6.  先用專案已有的依賴： 寫新程式前先查文件，別急著裝新套件
7.  做長期的架構決策： 別接受那種「先暫時這樣，以後再重構」的解法

## 架構

```
瀏覽器 ──▶ Vercel（apps/web：頁面 + /api/*）──▶ Supabase（Postgres、Auth、Storage）
                    └─ 轉送 /chat ──▶ E2B 沙盒或 Fly Sprite（每專案一台，名稱 agenthub-<project id>）
                                        └─ packages/runtime（Hono + Vercel AI SDK v7 + Vertex Gemini）
```

- **瀏覽器只打 Vercel `/api/*`**，不直接連 Supabase（唯一例外：檔案上傳用 Storage 簽名網址 PUT）。所有資料表開 RLS 且沒有 policy，只有伺服器端用 secret key（`adminDb()`）存取；權限檢查寫在 `lib/services/*`（`user.id` 比對擁有者）。
- **runtime 跑在「機器」裡**，機器是 E2B 沙盒或 Fly Sprite，由 `projects.host` 記錄、每個專案各自決定（代管 MCP 版本同樣有 `hosted_mcp_versions.host`）；新建的預設由 Vercel 環境變數 `DEFAULT_RUNTIME_HOST` 決定（預設 `e2b`）。Vercel 從 Storage `runtime/main.js` 安裝成服務。runtime 直接讀寫 Supabase（run、訊息、記憶、檔案同步）。
- 執行環境抽象在 `apps/web/lib/hosts/`：`types.ts`（`RuntimeHost` 介面）、`index.ts`（`hostFor`、`defaultHost`）、`sprite.ts`、`e2b.ts`；專案的佈建與轉送在 `apps/web/lib/project-runtime.ts`，代管 MCP 的部署在 `apps/web/lib/hosted-runtime.ts`。兩家的差異（建立、服務管理、邊緣驗證標頭、逾時）都收在 host 實作裡，呼叫端不分家。Sprite 路徑保留作為切換回去的退路，目前只有單元測試涵蓋，這一輪沒有在真的 Fly 上驗證。
- E2B：範本 `agenthub-runtime`（2 vCPU／8 GiB，Node 22、python3／pip／numpy／pandas、go、java、ruby、git、curl）與 `agenthub-mcp`（1 vCPU／2 GiB，Node 22、python3／pip）由 `apps/web/scripts/e2b-templates.ts` 建（Node 壓縮檔驗 sha256）。沙盒用 lifecycle pause＋autoResume、私有流量（`e2b-traffic-access-token` 標頭），逾時 5 分鐘（專案）／15 分鐘（代管，建立時）；服務由 `agenthub-svc` 看守迴圈管理（迴圈以 root 跑、指令以 `user` 執行；同名服務的啟動與停止以 flock 排隊；日誌 `/var/log/agenthub` 只限 root 讀）。每台沙盒在建立時執行 `E2B_LOCKDOWN_SCRIPT` 鎖帳號（root／user 密碼、`/usr/local` 歸 root），因為範本建置時做的鎖定會被 E2B 最後一步還原；範本裡已移除 sshd。每台的流量通行證存在 `projects.host_token`／`hosted_mcp_versions.host_token`，只在伺服器端用，不進 `PROJECT_COLUMNS`、不送瀏覽器，runtime 讀不到。
- E2B 的存活：逾時不看進來的 HTTP 流量。runtime 對話中每 2 分鐘 POST `PLATFORM_URL/api/runtime/keepalive`（帶專案通行證），平台延長 5 分鐘；`forwardToRuntime` 轉送前也會先延長。Hobby 連續執行 1 小時會被強制暫停（是暫停，不是刪除，下一個請求會自動喚醒）。機器確認已不存在時，專案標成 `sprite_status = error`（「agent 環境已不存在，請重新建立」，410），重新佈建按鈕會重建；代管閘道回 503；營運用 `move-host.ts` 重新部署（目標同一家也可以）。
- 換執行環境：`cd apps/web && pnpm exec tsx scripts/move-host.ts --to <sprite|e2b> (--project <id> | --version <id> | --all)`；搬遷不帶顧問寫在自己工作目錄、沒交付到雲端資料夾的檔案。建立與連線會把 E2B 逾時拉到 5～15 分鐘，逐台處理會撞到 Hobby 同時 10 台的上限，所以 move-host（換列前）與 redeploy-runtime（原本暫停的）處理完都用 `sleepSoon`（`lib/hosts/index.ts`）讓沙盒 15 秒後暫停。
- 沙盒：agent 代為執行的一切（bash、read_file／write_file、stdio MCP）都透過 `packages/runtime/src/sandbox.ts` 以沙盒帳號執行（Sprite／E2B 上顧問用 `agent-<顧問 id 前 12 碼>`、主管用 `SANDBOX_USER`＝`agent`；本機不設定 `SANDBOX_USER` 就以目前帳號執行）；顧問帳號由 runtime 每次 run 前以 `agenthub-sandbox-adduser` 確保存在；獨立掛載命名空間、蓋掉 Sprite 內部 API、環境變數只剩白名單；工作區在 `/workspace`（顧問目錄只有 runtime 與該顧問進得去，`/shared` 共用），每個帳號有私人 `/tmp`。佈建腳本在 `apps/web/lib/project-runtime.ts`，改了要用 `apps/web/scripts/probe-sandbox.ts [--host sprite|e2b]`（預設 e2b）在暫時機器上驗收。權限規則見 `docs/security-model.md`。
- 遠端 MCP（`transport: 'remote'`）：runtime 帶 Vercel 轉送對話時附的專案通行證（`x-agenthub-token`，HS256，`RUNTIME_TOKEN_SECRET`）連 `PLATFORM_URL/api/mcp/<顧問id>/<MCP 名稱>`；閘道查 `remote_mcp_targets` 取創作者網址，簽 ES256 創作者通行證（`MCP_SIGNING_KEY`，公鑰 `/.well-known/jwks.json`）轉送，`tools/call` 記進 `mcp_usage`。創作者端說明在 `docs/creator/remote-mcp.md`。
- 官方工具箱（docx／pdf／pptx／xlsx，改編自 Anthropic 的 skill，與 Claude Code 版的差異在 `toolbox/與-Claude-Code-的差異.md`）：內容在 repo 的 `toolbox/`，`scripts/publish-toolbox.ts` 打包上傳到 Storage `skills/toolbox/<名稱>/<sha>.zip` 並寫入 `toolbox_skills`。範本勾選存在 `agent_templates.toolbox`；**runtime 每次 run 即時讀範本的勾選**（不像顧問自己的 skill 在租用時複製），同步到 `/workspace/toolbox/<名稱>`，顧問自己的 skill 同名時優先。需要的系統套件與字型在 `lib/toolbox-deps.ts`（範本內建；既有沙盒用 `scripts/install-toolbox-deps.ts` 補裝）。fontconfig 把微軟正黑體對應到 Noto Sans CJK TC、對 LibreOffice 隱藏 UMing（只給 reportlab 用路徑載入），沒指定中文字型時用 Noto Serif CJK TC。
- 平台代管 MCP（`{ transport: 'remote', hosted: true }`）：每個版本一台機器（E2B 沙盒或 Sprite）`agenthub-mcp-<版本 id 前 12 碼>`；版本與金鑰在 `hosted_mcp_versions`／`hosted_mcp_secrets`（Vault），業務規則在 `apps/web/lib/services/hosted-mcp.ts`，機器上的腳本與沙盒（帳號 `mcp`、`/srv/agenthub-mcp`）在 `apps/web/lib/hosted-runtime.ts`。部署由讀取版本（`GET /api/templates/<id>/hosted/<mcp>/versions/<版本>`）推進；租用鎖定最新已發布版本，下架走 `retire_hosted_mcp_version`。改了沙盒腳本要用 `apps/web/scripts/probe-hosted-mcp.ts [--host sprite|e2b]`（預設 e2b）在真的機器上驗收；營運用 `apps/web/scripts/hosted-mcp.ts`。創作者端說明在 `docs/creator/hosted-mcp.md`。
- runtime 不持有平台金鑰（子專案 1-C）：每個專案有一個 Supabase 系統帳號（`app_metadata.agenthub_runtime_project`），Vercel 轉送對話時用 `apps/web/lib/runtime-session.ts` 取得它的通行證放在 `x-agenthub-db-token`；runtime 以 publishable key + 通行證連資料庫，權限由 RLS 限定在該專案（`runtime_project()`）。模型呼叫走 `/api/runtime/model`（驗證專案通行證後補上 Vertex 金鑰）。runtime 帳號不能當網站使用者（`currentUser` 拒絕）。要讓 runtime 多一項資料庫權限：先改 `docs/security-model.md` 第 4 節，再寫 migration，並在 `supabase/tests/runtime_access.sql` 加斷言。
- 對話串流：runtime 把 UI stream tee 成兩路，一路回瀏覽器、一路寫 DB，所以瀏覽器斷線不影響結果；前端串流中斷時改輪詢 `/api/threads/:id/messages`。
- 主管（或單一顧問）的 `final` 在 run 開始就插入，執行中每 5 秒更新一次、每 20 秒更新 `updated_at` 當心跳（`packages/runtime/src/progress.ts`），所以輪詢時看得到進度；`messages` 裡 `final` 會排在同一個 run 的 `delegation` / `discussion` 之前。`messages.tool_events` 存完整工具紀錄（`toolRecords`，含截短的輸入輸出）；送給瀏覽器的只有 `toolEvents` 摘要。
- 派工 / 討論是 generator tool，用 preliminary output 推送快照（`DelegationOutput` 在 `packages/runtime/src/tools/delegate.ts`、`DiscussionState` 在 `tools/discuss.ts`），前端在 `components/workspace/` 渲染。**web 端在 `apps/web/lib/agent-output.ts` 有一份相同的型別，改形狀時兩邊要一起改。**
- 組織（團隊內部共用顧問）：三張表 `organizations`／`org_members`／`org_invitations`，`agent_templates.org_id` 與 `agent_instances.org_id` 標記顧問屬於哪個組織。組織顧問能不能用，只由資料庫函式 `org_instance_problem()` 決定，它同時餵給 runtime 對 `agent_instances` 的 RLS、MCP 閘道的 `resolveRemoteTarget`、專案頁與對話前的檢查；**改規則時這幾處要一起改、一起看**。組織的權限規則在 `apps/web/lib/services/orgs.ts` 與 `lib/services/templates.ts`。
- 建立專案時的顧問推薦：web 端直接呼叫 Vertex（`apps/web/lib/recommend-model.ts`，模型 ID `gemini-3.8-flash` 在這裡，和 runtime 的 `MODEL_ID` 分開維護）；API `POST /api/projects/:id/recommendations`（`lib/services/recommendations.ts`，只送公開欄位給模型）；`routing_gaps` 只存沒人接需求的摘要，`/api/cron/routing-gaps` 每天清 180 天前的。
- Vercel Hobby：函式最長 300 秒（`maxDuration = 300`），所以長討論會在 production 改成輪詢，這是預期行為。

## 專案結構

```
apps/web/                Next.js 16（App Router），部署到 Vercel，root directory = apps/web
  app/api/**/route.ts    API：一律用 route() 包裝、requireUser(req)、readJson(req, schema)；runtime 呼叫的路由用 requireProjectToken
  app/**/page.tsx        頁面：要登入用 requirePageUser(next)、service 的 404 用 orNotFound()（lib/page-guards.ts）
  lib/services/run-control.ts  forwardToRuntime：轉送一輪對話給 runtime（附專案與資料庫通行證）的唯一入口
  lib/services/          商業邏輯（templates / projects / threads / files），第一個參數是 db
  lib/hosts/             執行環境抽象（RuntimeHost）：types、index（hostFor／defaultHost）、sprite、e2b
  lib/project-runtime.ts 建立專案的機器、安裝 runtime、轉送對話
  lib/hosted-runtime.ts  平台代管 MCP 的部署與沙盒腳本
  lib/schemas.ts         zod 表單 / API 驗證（template、MCP 設定）
  components/workspace/  對話、派工卡片、討論畫面
  demo/agents/           Demo 三位金融顧問（agent.json + skills/）
  demo/business-agents/  只上架到市集、不租進 Demo 專案的顧問（大多是企業營運，也有債券這類金融顧問）
  demo/hosted-mcp/       上架腳本部署的平台代管 MCP 套件（依 MCP 名稱，可多位顧問共用）
  scripts/               seed-demo、seed-business-agents、taiwan-law-data、smoke、redeploy-runtime、move-host、e2b-templates、probe-*
packages/runtime/        agent runtime，esbuild 打包成單一 dist/main.js
  src/agents/            主管 / 顧問的 prompt 與組裝
  src/tools/             bash、files、skill（載入 skill）、memory（記憶索引與讀寫刪）、delegate（派工）、discuss（討論）
supabase/migrations/     schema、RPC（hire_agent、get_project_secrets）、buckets
supabase/tests/          pgTAP
```

## 常用指令

```bash
pnpm install
pnpm test                                  # 全部單元測試（Vitest）
pnpm typecheck
pnpm -F @agenthub/web test test/projects.test.ts    # 跑單一檔案
pnpm -F @agenthub/web dev                  # http://localhost:3000，連雲端 Supabase、建立真的機器（預設 E2B 沙盒）
pnpm db:push                               # 套用 migration 到雲端 Supabase
pnpm db:test                               # pgTAP（對雲端 DB，需要 Docker/OrbStack 跑 pg_prove）
cd apps/web && pnpm exec tsx scripts/smoke.ts       # 冒煙測試，BASE_URL 預設 localhost:3000
```

- 沒有本機 Supabase；**測試直接打雲端 Supabase**（ref `xrcyllzqionkwareukif`）。測試帳號用 `@test.local` 結尾，global setup 結束時會清掉。
- 所有腳本與 Next 都從 repo 根目錄 `.env` 讀環境變數：`SUPABASE_URL`、`SUPABASE_PUBLISHABLE_KEY`、`SUPABASE_SECRET_KEY`、`FLY_SPRITES_TOKEN`、`E2B_API_KEY`、`VERTEX_API_EXPRESS_MODE_KEY`；Vercel 另有 `DEFAULT_RUNTIME_HOST`（`sprite`／`e2b`，預設 `e2b`）。`E2B_API_KEY` 在 Vercel 與本機 `.env`（營運腳本用），runtime 的 `.env` 只多一個 `RUNTIME_HOST`，沒有任何新金鑰。
- pgTAP 測試開頭要加 `set local role postgres; set local search_path to public, extensions;`，否則會缺 `extensions` schema 權限。

## 部署

改了哪一層就部署哪一層：

| 改動 | 部署方式 |
|---|---|
| `apps/web` | push 到 `main`（Vercel 自動部署） |
| `packages/runtime` | `pnpm -F @agenthub/runtime publish-runtime` → `cd apps/web && pnpm exec tsx scripts/redeploy-runtime.ts`（依專案的 `host` 分別更新） |
| E2B 範本（`scripts/e2b-templates.ts`、`lib/hosts/e2b.ts` 的鎖定腳本） | `cd apps/web && pnpm exec tsx scripts/e2b-templates.ts` 重建 `agenthub-runtime`／`agenthub-mcp`，再跑 `probe-sandbox.ts`、`probe-hosted-mcp.ts`；既有沙盒不會自動換範本 |
| `toolbox/`（官方工具箱的 skill） | `cd apps/web && pnpm exec tsx scripts/publish-toolbox.ts`（只上傳有變的；既有專案下次 run 自動同步） |
| `lib/toolbox-deps.ts`（工具箱的套件與字型） | 重建 E2B 範本（上一列），再 `cd apps/web && pnpm exec tsx scripts/install-toolbox-deps.ts` 補裝既有沙盒 |
| `supabase/migrations` | `pnpm db:push`，再 `pnpm db:test` |

**push 到 `main` 會自動部署 production**（Vercel 連 GitHub `rayzilabs/AgentHub`，root directory `apps/web`，區域 `sin1`）。部署狀態用 `vercel ls agenthub` 或 GitHub commit 的 status 查看。

- Vercel 的環境變數已在專案設定好，`.env` 不進 git。
- `publish-runtime` 會上傳 `runtime/main.js` 與 `runtime/main-<commit>.js`；新專案自動用最新版，既有專案要跑 `redeploy-runtime.ts`。
- 部署後跑 `BASE_URL=https://agenthub-kappa-pink.vercel.app pnpm exec tsx scripts/smoke.ts` 驗證（約 3 分鐘，會建立並刪除一台機器）。

## Git

- 直接在 `main` 開發、commit、push 到 `origin main`；push 前先跑 `pnpm test` 與 `pnpm typecheck`，因為 push 就會上 production。
- 不要 commit `.env`、`.superpowers/`（SDD 工作區與 demo 密碼都在裡面）。

## 慣例

- UI 文字、錯誤訊息、註解都用繁體中文；錯誤訊息要說清楚發生什麼、怎麼處理。
- 設計 token 在 `apps/web/app/globals.css` 的 `@theme`（paper / surface / sunken / ink / muted / line / brand（填色）/ link（文字色）/ seal / ochre / sage、字級 14/16/20/28/40），深色模式在同檔 `:root[data-theme="dark"]` 重新定義同一組 token。預設淺色、不跟系統設定，只有導覽列的切換按鈕（`components/theme-toggle.tsx`，選擇存在 localStorage `theme`）會把 `<html>` 設成 `data-theme="dark"`；`layout.tsx` 的 inline script 在畫面出來前套用，避免閃白。要針對深色寫樣式用 Tailwind 的 `dark:`（已綁到 `data-theme`），不要用 `prefers-color-scheme`。標題用霞鶩文楷 TC，內文優先系統字（PingFang TC）、退回 Noto Sans TC。不要另外寫死色碼。
- 視覺與動態依 Apple 設計原則（`docs/superpowers/plans/2026-10-03-apple-redesign.md`）：淺灰底上的白色群組（`.panel`、`.group-title`）、浮在內容上的用半透明材質（`.material`）、按下即回饋（`:active` 縮放）、會動的東西用 `motion/react` 的彈簧（預設臨界阻尼，`components/providers.tsx`），並尊重減少動態 / 透明度 / 高對比設定。
- Next.js 16：用 `proxy.ts`（不是 middleware）、route params 是 Promise、背景工作用 `after()`。
- AI SDK v7、`@fly/sprites`、`e2b`、Next 16 的 API 和舊版差很多，寫之前先用 context7 查文件。
- 公開的 template API 不能回傳 `system_prompt`、`skills_zip_path`、MCP 連線設定。

## 不要碰

- 其他 Supabase 專案（`agenthub-fintech`、Tryzeon App、RiluTrip）。
- Fly 上不是 `agenthub-` 開頭的 Sprite（例如 `qm-*`）。
- E2B 上 `metadata.app` 不是 `agenthub` 的沙盒：刪除、暫停、更新前都要確認這個 metadata（`lib/hosts/e2b.ts` 已強制）。範本 `agenthub-runtime`／`agenthub-mcp` 只能用 `scripts/e2b-templates.ts` 重建，不要在 E2B 後台或臨時指令改。
- Demo 專案「金融科技展 Demo」的機器要保持運作；Demo 資料用 `DEMO_PASSWORD=… pnpm exec tsx scripts/seed-demo.ts` 重建（密碼在 `.superpowers/demo-password`，不要貼出或 commit）。
