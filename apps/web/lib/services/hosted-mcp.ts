import { env } from '@/lib/env';
import { HttpError } from '@/lib/http';
import { signCreatorToken } from '@/lib/platform-tokens';
import { MAX_ZIP_BYTES, RETIRABLE } from '@/lib/hosted-ui';
import { defaultHost, keepAlive, projectMachine } from '@/lib/hosts';
import type { HostName, Liveness, Machine } from '@/lib/hosts/types';
import { errorText } from '@/lib/hosts/sprite';
import type { Db } from '@/lib/supabase/admin';
import { getEditableTemplate, publishedVersionCount } from './templates';

export const HOSTED_LIMITS = { publishedPerMcp: 3, spritesPerCreator: 20, bundleBytes: MAX_ZIP_BYTES, deployMs: 10 * 60_000 };

export const HOSTED_BUCKET = 'mcp-bundles';
/** Supabase 簽名上傳網址的有效期；超過還沒上傳的版本視為放棄 */
const UPLOAD_TTL_MS = 2 * 3600_000;
/** 失敗的版本保留 Sprite 這麼久，方便創作者查看 */
const KEEP_FAILED_MS = 24 * 3600_000;
const LOG_LINES = 100;
/** 平台注入的變數；AGENTHUB_ 開頭整個保留給平台 */
const isReservedKey = (key: string) => key === 'PORT' || key.startsWith('AGENTHUB_');

export type HostedVersion = {
  id: string; template_id: string; mcp_name: string; version: number; status: string;
  bundle_path: string; sprite_name: string | null; sprite_url: string | null; tools: unknown[]; log_tail: string;
  host: HostName; host_token: string | null;
  deploy_started_at: string | null; created_at: string; published_at: string | null;
};

export type DeployState =
  | { phase: 'installing'; log: string }
  | { phase: 'installed'; start: string; log: string }
  | { phase: 'failed'; error: string; log: string };

/** 代管 MCP 在機器上的操作；依版本的執行環境（Sprite／E2B）實作在 lib/hosted-runtime.ts */
export type HostedOps = {
  /** 以 hostedSpriteName 認領建立機器並開始部署 */
  provision(version: HostedVersion, env: Record<string, string>, bundleUrl: string): Promise<Machine>;
  readState(m: Machine): Promise<DeployState>;
  startService(m: Machine, start: string): Promise<void>;
  listTools(m: Machine, creatorToken: string): Promise<{ name: string; description?: string }[]>;
  /** mcp 服務（創作者程式）最後的輸出 */
  serviceLog(m: Machine): Promise<string>;
  /** 改寫 env.sh；mcp 服務已存在才重啟 */
  applyEnv(m: Machine, env: Record<string, string>): Promise<void>;
  extend(m: Machine, ms: number): Promise<Liveness>;
  status(m: Machine): Promise<Liveness>;
  /** name 是機器名稱或 claim（E2B 依 claim 刪掉同版本的全部沙盒） */
  destroy(host: HostName, name: string): Promise<void>;
};

/** 名稱固定：先寫進資料庫認領，再建立機器，不會重複建立或留下沒有紀錄的機器（E2B 的 claim 在 metadata） */
export function hostedSpriteName(versionId: string): string {
  return `agenthub-mcp-${versionId.replace(/-/g, '').slice(0, 12)}`;
}

/** 套件大小檢查；超過 50 MB 丟 HttpError(400) */
export function checkBundle(size: number | undefined): void {
  if (typeof size !== 'number') throw new HttpError(400, '讀不到套件大小，請重新上傳');
  if (size > HOSTED_LIMITS.bundleBytes) throw new HttpError(400, '套件超過 50 MB');
}

/** 驗證 mcp.json 內容，回傳標準化設定；不合格丟 Error（訊息給創作者看） */
export function parseMcpJson(text: string): { runtime: 'python' | 'node'; start: string; install?: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('mcp.json 不是有效的 JSON');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('mcp.json 必須是物件');
  const { runtime, start, install } = raw as Record<string, unknown>;
  if (runtime !== 'python' && runtime !== 'node') throw new Error('mcp.json 的 runtime 必須是 python 或 node');
  if (typeof start !== 'string' || !start.trim()) throw new Error('mcp.json 需要 start（啟動指令）');
  if (install !== undefined && (typeof install !== 'string' || !install.trim())) throw new Error('mcp.json 的 install 必須是檔名');
  return install === undefined ? { runtime, start } : { runtime, start, install };
}

function tail(text: string, lines = LOG_LINES): string {
  return text.split('\n').slice(-lines).join('\n');
}

async function ownHostedMcp(db: Db, userId: string, templateId: string, mcpName: string): Promise<void> {
  const template = await getEditableTemplate(db, userId, templateId);
  const ok = template.mcp_servers.some((s) => s.name === mcpName && s.transport === 'remote' && s.hosted === true);
  if (!ok) throw new HttpError(400, '這個 MCP 不是平台代管');
}

async function loadVersion(db: Db, versionId: string): Promise<HostedVersion> {
  const { data, error } = await db.from('hosted_mcp_versions').select('*').eq('id', versionId).maybeSingle();
  if (error?.code === '22P02' || (!error && !data)) throw new HttpError(404, '找不到這個版本');
  if (error) throw error;
  return data as HostedVersion;
}

async function ownVersion(db: Db, userId: string, versionId: string): Promise<HostedVersion> {
  const version = await loadVersion(db, versionId);
  await getEditableTemplate(db, userId, version.template_id);
  return version;
}

/** 只在狀態仍是 from 時更新，避免兩個請求同時推進同一個版本 */
async function updateVersion(db: Db, id: string, from: string, patch: Partial<HostedVersion>): Promise<HostedVersion> {
  const { data, error } = await db.from('hosted_mcp_versions').update(patch).eq('id', id).eq('status', from).select('*').maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(409, '版本狀態已經改變，請重新整理');
  return data as HostedVersion;
}

/** 不含 AGENTHUB_MCP_URL：各台 Sprite 的網址不同，由呼叫端補上（建立 Sprite 前還不知道網址，由 provision 補） */
export async function hostedEnv(db: Db, templateId: string, mcpName: string): Promise<Record<string, string>> {
  const { data, error } = await db.rpc('get_hosted_mcp_secrets', { p_template_id: templateId, p_mcp_name: mcpName });
  if (error) throw error;
  const out: Record<string, string> = {};
  for (const row of (data ?? []) as { key: string; value: string }[]) out[row.key] = row.value;
  out.PORT = '8080';
  out.AGENTHUB_PLATFORM_URL = env.platformUrl;
  return out;
}

/** 路由用：版本必須屬於網址上的範本與 MCP，且範本是自己的 */
export async function getVersion(db: Db, userId: string, templateId: string, mcpName: string, versionId: string): Promise<HostedVersion> {
  const version = await ownVersion(db, userId, versionId);
  if (version.template_id !== templateId || version.mcp_name !== mcpName) throw new HttpError(404, '找不到這個版本');
  return version;
}

/** 送給瀏覽器的版本：host_token 只在伺服器端使用 */
export type PublicHostedVersion = Omit<HostedVersion, 'host_token'>;

export function publicVersion(v: HostedVersion): PublicHostedVersion {
  const { host_token: _hostToken, ...rest } = v;
  return rest;
}

export type HostedVersionView = PublicHostedVersion & { projects: number };

/** 附上每個版本有幾個專案在用（頁面據此決定能不能下架） */
export async function listVersions(db: Db, userId: string, templateId: string, mcpName: string): Promise<HostedVersionView[]> {
  await ownHostedMcp(db, userId, templateId, mcpName);
  const { data, error } = await db.from('hosted_mcp_versions').select('*')
    .eq('template_id', templateId).eq('mcp_name', mcpName).order('version', { ascending: false });
  if (error) throw error;
  const versions = data as HostedVersion[];
  if (versions.length === 0) return [];
  const { data: targets, error: targetError } = await db.from('remote_mcp_targets').select('hosted_version_id')
    .in('hosted_version_id', versions.map((v) => v.id));
  if (targetError) throw targetError;
  const counts = new Map<string, number>();
  for (const t of targets as { hosted_version_id: string }[]) counts.set(t.hosted_version_id, (counts.get(t.hosted_version_id) ?? 0) + 1);
  return versions.map((v) => ({ ...publicVersion(v), projects: counts.get(v.id) ?? 0 }));
}

/** 只回傳名稱：值寫入後不再顯示 */
export async function listHostedSecretKeys(db: Db, userId: string, templateId: string, mcpName: string): Promise<string[]> {
  await ownHostedMcp(db, userId, templateId, mcpName);
  const { data, error } = await db.from('hosted_mcp_secrets').select('key')
    .eq('template_id', templateId).eq('mcp_name', mcpName).order('key');
  if (error) throw error;
  return (data as { key: string }[]).map((r) => r.key);
}

/** 不再有人讀取的部署不會自己逾時；建立新版本前先把過期的等上傳與逾時的部署標成失敗，免得永遠擋住 */
async function expireStale(db: Db, templateId: string, mcpName: string, now = Date.now()): Promise<void> {
  const stale = db.from('hosted_mcp_versions').update({ status: 'failed', log_tail: '等待上傳逾時' })
    .eq('template_id', templateId).eq('mcp_name', mcpName).eq('status', 'pending')
    .lt('created_at', new Date(now - UPLOAD_TTL_MS).toISOString());
  const timedOut = db.from('hosted_mcp_versions').update({ status: 'failed', log_tail: '部署逾時（超過 10 分鐘）' })
    .eq('template_id', templateId).eq('mcp_name', mcpName).eq('status', 'deploying')
    .lt('deploy_started_at', new Date(now - HOSTED_LIMITS.deployMs).toISOString());
  for (const { error } of await Promise.all([stale, timedOut])) if (error) throw error;
}

export async function createVersion(
  db: Db, userId: string, templateId: string, mcpName: string,
): Promise<{ version: HostedVersion; signedUrl: string }> {
  await ownHostedMcp(db, userId, templateId, mcpName);
  await expireStale(db, templateId, mcpName);
  const { data: rows, error } = await db.from('hosted_mcp_versions').select('version, status')
    .eq('template_id', templateId).eq('mcp_name', mcpName);
  if (error) throw error;
  if (rows.some((r) => r.status === 'pending' || r.status === 'deploying')) throw new HttpError(409, '已有版本正在部署');
  const published = rows.filter((r) => r.status === 'published').length;
  if (published >= HOSTED_LIMITS.publishedPerMcp) {
    throw new HttpError(409, `已發布 ${published} 個版本，請先下架沒有專案使用的舊版本`);
  }
  // 等上傳與部署中的版本馬上會有 Sprite，也算進上限
  const { count, error: countError } = await db.from('hosted_mcp_versions')
    .select('id, agent_templates!inner(creator_id)', { count: 'exact', head: true })
    .eq('agent_templates.creator_id', userId)
    .or('status.in.(pending,deploying),and(sprite_name.not.is.null,status.neq.retired)');
  if (countError) throw countError;
  if ((count ?? 0) >= HOSTED_LIMITS.spritesPerCreator) {
    throw new HttpError(409, `代管機器已達 ${HOSTED_LIMITS.spritesPerCreator} 台上限`);
  }

  const version = Math.max(0, ...rows.map((r) => r.version as number)) + 1;
  const bundlePath = `${templateId}/${mcpName}/${version}.zip`;
  const { data, error: insertError } = await db.from('hosted_mcp_versions')
    .insert({ template_id: templateId, mcp_name: mcpName, version, status: 'pending', bundle_path: bundlePath, host: defaultHost() })
    .select('*').single();
  if (insertError?.code === '23505') throw new HttpError(409, '已有版本正在部署');
  if (insertError) throw insertError;
  const { data: upload, error: uploadError } = await db.storage.from(HOSTED_BUCKET).createSignedUploadUrl(bundlePath, { upsert: true });
  if (uploadError) throw uploadError;
  return { version: data as HostedVersion, signedUrl: upload.signedUrl };
}

/** pending → deploying（檢查已上傳、大小）；實際部署由 syncVersion 推進 */
export async function startDeploy(db: Db, userId: string, versionId: string): Promise<HostedVersion> {
  const version = await ownVersion(db, userId, versionId);
  if (version.status !== 'pending') throw new HttpError(409, '這個版本已經開始部署');
  const file = `${version.version}.zip`;
  const { data: files, error } = await db.storage.from(HOSTED_BUCKET).list(`${version.template_id}/${version.mcp_name}`, { search: file });
  if (error) throw error;
  const uploaded = files?.find((f) => f.name === file);
  if (!uploaded) throw new HttpError(400, '還沒有上傳套件');
  checkBundle(uploaded.metadata?.size as number | undefined);
  return updateVersion(db, version.id, 'pending', { status: 'deploying', deploy_started_at: new Date().toISOString() });
}

/** 部署完成後以這張創作者通行證呼叫 tools/list，確認程式能回應 */
export function deployCheckToken(templateId: string, m: Machine): string {
  return signCreatorToken(
    { iss: env.platformUrl, aud: `${m.url}/mcp`, sub: 'deploy-check', project_id: 'deploy-check', template_id: templateId },
    env.mcpSigningKey,
  );
}

export async function syncVersion(db: Db, versionId: string, ops: HostedOps, now = Date.now()): Promise<HostedVersion> {
  let version = await loadVersion(db, versionId);
  if (version.status !== 'deploying') return version;
  const fail = (reason: string, log: string) =>
    updateVersion(db, version.id, 'deploying', { status: 'failed', log_tail: tail(log ? `${reason}\n${tail(log, LOG_LINES - 1)}` : reason) });

  const started = version.deploy_started_at ? Date.parse(version.deploy_started_at) : 0;
  // 部署只靠讀取推進：創作者離開頁面再回來時可能已過 10 分鐘，但 Sprite 早就裝好；先看狀態再決定是否逾時
  const timedOut = now - started > HOSTED_LIMITS.deployMs;
  const TIMEOUT = '部署逾時（超過 10 分鐘）';
  if (timedOut && !version.sprite_url) return fail(TIMEOUT, version.log_tail);

  if (!version.sprite_name) {
    // 先認領：只有把 sprite_name 從 null 寫進去的那個請求負責建立
    const { data: claimed, error: claimError } = await db.from('hosted_mcp_versions')
      .update({ sprite_name: hostedSpriteName(version.id) })
      .eq('id', version.id).eq('status', 'deploying').is('sprite_name', null).select('*').maybeSingle();
    if (claimError) throw claimError;
    if (!claimed) return loadVersion(db, version.id);
    version = claimed as HostedVersion;
    try {
      const { data: signed, error } = await db.storage.from(HOSTED_BUCKET).createSignedUrl(version.bundle_path, 900);
      if (error) throw error;
      const vars = await hostedEnv(db, version.template_id, version.mcp_name);
      const m = await ops.provision(version, vars, signed.signedUrl);
      // Sprite 的名稱就是 claim；E2B 換成 sandboxId
      version = await updateVersion(db, version.id, 'deploying', { sprite_name: m.name, sprite_url: m.url, host_token: m.token });
    } catch (e) {
      // sprite_name 留著 claim：機器可能已建立一半，清理時依它找得到（E2B 依 metadata 的 claim）
      return fail(`建立代管環境失敗：${errorText(e)}`, '');
    }
  }
  const m = projectMachine(version);
  // 另一個請求正在建立
  if (!m) return version;
  // 部署由讀取推進，每次讀取都延長，避免安裝做到一半被暫停
  if ((await keepAlive(ops, m, 'mcp')) === 'gone') return fail('代管環境已不存在，請重新部署', version.log_tail);
  const state = await ops.readState(m);
  if (state.phase === 'failed') return fail(state.error, state.log);
  if (state.phase === 'installing') {
    return timedOut ? fail(TIMEOUT, state.log) : updateVersion(db, version.id, 'deploying', { log_tail: tail(state.log) });
  }

  await ops.startService(m, state.start);
  let tools: { name: string; description?: string }[];
  try {
    tools = await ops.listTools(m, deployCheckToken(version.template_id, m));
  } catch (e) {
    // 程式可能還在啟動；下次讀取再試，超過 10 分鐘會標成逾時
    const reason = errorText(e);
    const program = await ops.serviceLog(m).catch(() => '');
    const log = `${state.log}\n== 程式輸出\n${program}\n等待程式回應：${reason}`;
    return timedOut ? fail(TIMEOUT, log) : updateVersion(db, version.id, 'deploying', { log_tail: tail(log) });
  }
  if (tools.length === 0) return fail('沒有任何工具', state.log);
  return updateVersion(db, version.id, 'deploying', { status: 'ready', tools, log_tail: tail(state.log) });
}

export async function publishVersion(db: Db, userId: string, versionId: string): Promise<HostedVersion> {
  const version = await ownVersion(db, userId, versionId);
  if (version.status !== 'ready') throw new HttpError(409, '只有部署成功的版本可以發布');
  const count = await publishedVersionCount(db, version.template_id, version.mcp_name);
  if (count >= HOSTED_LIMITS.publishedPerMcp) {
    throw new HttpError(409, `已發布 ${count} 個版本，請先下架沒有專案使用的舊版本`);
  }
  return updateVersion(db, version.id, 'ready', { status: 'published', published_at: new Date().toISOString() });
}

export async function retireVersion(db: Db, userId: string, versionId: string, ops: HostedOps): Promise<HostedVersion> {
  const version = await ownVersion(db, userId, versionId);
  if (!RETIRABLE.includes(version.status)) throw new HttpError(409, '這個版本不能下架');
  if (version.status === 'published') await assertNotLastPublished(db, version);
  // 在資料庫裡鎖住版本、檢查有沒有專案在用、標 retired，與租用互斥
  const { error } = await db.rpc('retire_hosted_mcp_version', { p_version_id: version.id, p_allowed: RETIRABLE });
  if (error?.message === 'hosted version in use') throw new HttpError(409, '還有專案在使用這個版本');
  if (error?.code === '55000') throw new HttpError(409, '版本狀態已經改變，請重新整理');
  if (error) throw error;
  let retired = await loadVersion(db, version.id);
  if (version.sprite_name) {
    await ops.destroy(version.host, version.sprite_name);
    retired = await updateVersion(db, version.id, 'retired', { sprite_name: null });
  }
  return retired;
}

async function assertNotLastPublished(db: Db, version: HostedVersion): Promise<void> {
  const { data: template, error } = await db.from('agent_templates').select('status').eq('id', version.template_id).single();
  if (error) throw error;
  if (template.status !== 'published') return;
  if ((await publishedVersionCount(db, version.template_id, version.mcp_name)) <= 1) throw new HttpError(409, '這是已上架範本唯一的已發布版本，請先發布新版本');
}

export async function setHostedSecrets(
  db: Db, userId: string, templateId: string, mcpName: string, secrets: Record<string, string>, ops: HostedOps,
): Promise<void> {
  await ownHostedMcp(db, userId, templateId, mcpName);
  for (const key of Object.keys(secrets)) {
    if (isReservedKey(key)) throw new HttpError(400, `「${key}」是平台保留的名稱`);
    if (!/^[A-Z][A-Z0-9_]*$/.test(key)) throw new HttpError(400, `金鑰名稱「${key}」只能用大寫英文、數字和底線，且以英文開頭`);
  }
  await settleAll(Object.entries(secrets).map(async ([key, value]) => {
    const { error } = await db.rpc('set_hosted_mcp_secret', { p_template_id: templateId, p_mcp_name: mcpName, p_key: key, p_value: value });
    if (error) throw error;
  }));
  // 部署中的也要：程式啟動時才拿得到新金鑰（applyEnv 只在服務已存在時重啟）
  const { data: running, error } = await db.from('hosted_mcp_versions').select('host, sprite_name, sprite_url, host_token')
    .eq('template_id', templateId).eq('mcp_name', mcpName).in('status', ['deploying', 'ready', 'published'])
    .not('sprite_name', 'is', null).not('sprite_url', 'is', null);
  if (error) throw error;
  const machines = running.map(projectMachine).filter((m) => m !== null);
  if (machines.length === 0) return;
  const vars = await hostedEnv(db, templateId, mcpName);
  await settleAll(machines.map((m) => ops.applyEnv(m, { ...vars, AGENTHUB_MCP_URL: `${m.url}/mcp` })));
}

/** 全部做完才回報第一個錯誤：不留還在跑的寫入，免得晚到的舊值蓋掉使用者重試寫進去的新值 */
async function settleAll(tasks: Promise<unknown>[]): Promise<void> {
  const failed = (await Promise.allSettled(tasks)).find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
}

export type CleanupFailure = { id: string; host: HostName; name: string; error: string };

/**
 * 逐台刪除；刪不掉的（例如 Fly 回 403）印出並記在 failed，不擋後面的，sprite_name 留著下次再試。
 * opts.templateId 只給測試用：測試打正式資料庫，不能碰到真實版本
 */
export async function cleanupFailed(
  db: Db, ops: HostedOps, opts: { templateId?: string; now?: number } = {},
): Promise<{ destroyed: string[]; failed: CleanupFailure[] }> {
  const cutoff = new Date((opts.now ?? Date.now()) - KEEP_FAILED_MS).toISOString();
  let query = db.from('hosted_mcp_versions').select('id, host, sprite_name')
    .not('sprite_name', 'is', null)
    .or(`status.eq.retired,and(status.eq.failed,deploy_started_at.lt.${cutoff})`);
  if (opts.templateId) query = query.eq('template_id', opts.templateId);
  const { data, error } = await query;
  if (error) throw error;
  const destroyed: string[] = [];
  const failed: CleanupFailure[] = [];
  // 有限並行：排程單次最多 300 秒，逐台等刪除會撐不過積很多台的時候
  await forEachLimit(data as { id: string; host: HostName; sprite_name: string }[], CLEANUP_CONCURRENCY, async (v) => {
    try {
      await ops.destroy(v.host, v.sprite_name);
      const { error: updateError } = await db.from('hosted_mcp_versions').update({ sprite_name: null }).eq('id', v.id);
      if (updateError) throw updateError;
      destroyed.push(v.sprite_name);
    } catch (e) {
      const failure = { id: v.id, host: v.host, name: v.sprite_name, error: errorText(e) };
      console.error(`[hosted-cleanup] 刪不掉代管版本 ${failure.id} 的機器 ${failure.host} ${failure.name}：${failure.error}`);
      failed.push(failure);
    }
  });
  return { destroyed, failed };
}

const CLEANUP_CONCURRENCY = 4;

/** 最多 limit 個同時執行；fn 要自己處理錯誤 */
async function forEachLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]);
  }));
}

/** 範本刪除時版本會跟著刪，但 Storage 裡的套件不會；刪掉範本已不存在的套件 */
export async function removeOrphanBundles(db: Db): Promise<string[]> {
  const bucket = db.storage.from(HOSTED_BUCKET);
  const { data: top, error } = await bucket.list('', { limit: 1000 });
  if (error) throw error;
  const folders = (top ?? []).map((f) => f.name).filter((n) => /^[0-9a-f-]{36}$/i.test(n));
  if (folders.length === 0) return [];
  const { data: templates, error: templateError } = await db.from('agent_templates').select('id').in('id', folders);
  if (templateError) throw templateError;
  const alive = new Set((templates ?? []).map((t) => t.id as string));
  const paths: string[] = [];
  for (const folder of folders.filter((f) => !alive.has(f))) {
    const { data: mcps } = await bucket.list(folder, { limit: 1000 });
    for (const m of mcps ?? []) {
      const { data: files } = await bucket.list(`${folder}/${m.name}`, { limit: 1000 });
      for (const f of files ?? []) paths.push(`${folder}/${m.name}/${f.name}`);
    }
  }
  if (paths.length) {
    const { error: removeError } = await bucket.remove(paths);
    if (removeError) throw removeError;
  }
  return paths;
}
