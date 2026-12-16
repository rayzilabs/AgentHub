import { constants } from 'node:fs';
import { chmod, type FileHandle, lstat, mkdir, open, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { type Db, PROJECT_FILES_BUCKET, projectFilePath } from './db';
import { errorText, SyncError } from './errors';
import { runInSandbox, type Sandbox } from './sandbox';
import type { AgentInstance, SkillMeta, ToolboxSkill } from './types';

const SKILLS_MARKER = '.zip-path';

export function agentDir(agentsRoot: string, instanceId: string): string {
  return path.join(agentsRoot, instanceId);
}

/**
 * skills 放在 agents 旁邊的 skills/<id>，不在顧問可寫的工作目錄裡：
 * 顧問只能讀（佈建時設為 sprite:顧問群組 2750），無法在 runtime 解壓時把目錄換成 symlink。
 */
export function skillsDir(agentsRoot: string, instanceId: string): string {
  return path.join(path.dirname(agentsRoot), 'skills', instanceId);
}

export async function syncSkills(
  db: Db,
  agentsRoot: string,
  instance: Pick<AgentInstance, 'id' | 'skills_zip_path'>,
): Promise<void> {
  await mkdir(agentDir(agentsRoot, instance.id), { recursive: true });
  if (!instance.skills_zip_path) return;

  const dir = skillsDir(agentsRoot, instance.id);
  if (await isSynced(dir, instance.skills_zip_path)) return;
  await replaceFromZip(db, instance.skills_zip_path, dir, dir);
}

async function isSynced(dir: string, zipPath: string): Promise<boolean> {
  return (await readFile(path.join(dir, SKILLS_MARKER), 'utf8').catch(() => null)) === zipPath;
}

type Modes = { dir: number; file: number };

/** 建立資料夾；有給 mode 時，這次新建的每一層都明確 chmod（不受 umask 影響） */
async function mkdirWithMode(dir: string, mode?: number): Promise<void> {
  if (mode === undefined) {
    await mkdir(dir, { recursive: true });
    return;
  }
  // 先找出還不存在的各層（mkdir 回傳的路徑在 Windows 帶 \\?\ 前綴，不能拿來比對）
  const missing: string[] = [];
  for (let d = dir; d !== path.dirname(d) && !(await lstat(d).catch(() => null)); d = path.dirname(d)) missing.push(d);
  await mkdir(dir, { recursive: true });
  for (const d of missing) await chmod(d, mode);
}

/**
 * 下載 zip 換掉 dir 的內容，最後寫記號檔。zip 內的路徑以 base 為準解析，只要有一個不在 dir 裡就整包拒絕、什麼都不寫。
 * 保留 dir 本身（顧問 skills 的擁有者、群組與 setgid 由佈建設定），只換掉裡面的內容；modes 有值時目錄與檔案都設成指定權限
 */
async function replaceFromZip(db: Db, zipPath: string, base: string, dir: string, modes?: Modes): Promise<void> {
  const { data, error } = await db.storage.from('skills').download(zipPath);
  if (error || !data) throw new SyncError(`無法下載 skill 檔案 ${zipPath}：${error?.message ?? '空檔案'}`);
  const files = unzipSync(new Uint8Array(await data.arrayBuffer()));

  const entries = Object.entries(files).filter(([name]) => !name.endsWith('/'));
  for (const [name] of entries) {
    const target = path.resolve(base, name);
    if (!target.startsWith(dir + path.sep)) throw new SyncError(`skill zip ${zipPath} 內含不合法的路徑：${name}`);
  }

  await mkdirWithMode(dir, modes?.dir);
  for (const name of await readdir(dir)) await rm(path.join(dir, name), { recursive: true, force: true });
  const write = async (target: string, content: Uint8Array | string) => {
    await writeFile(target, content);
    if (modes) await chmod(target, modes.file);
  };
  for (const [name, content] of entries) {
    const target = path.resolve(base, name);
    await mkdirWithMode(path.dirname(target), modes?.dir);
    await write(target, content);
  }
  await write(path.join(dir, SKILLS_MARKER), zipPath);
}

/**
 * 官方工具箱放在 agents 旁邊的 toolbox/<名稱>，所有顧問共用：runtime 建立並擁有，
 * 目錄 0755、檔案 0644，顧問的沙盒帳號能讀不能寫。正式環境是 /workspace/toolbox
 */
export function toolboxDir(agentsRoot: string): string {
  return path.join(path.dirname(agentsRoot), 'toolbox');
}

const TOOLBOX_MODES: Modes = { dir: 0o755, file: 0o644 };

/**
 * 把工具箱的 skill 解壓到 toolboxDir/<名稱>；記號檔的 zip_path 相同就跳過，同名的只處理一次。
 * zip 裡只能有 <名稱>/ 底下的檔案，其他路徑整包拒絕（SyncError）
 */
export async function syncToolbox(db: Db, agentsRoot: string, skills: ToolboxSkill[]): Promise<void> {
  const root = toolboxDir(agentsRoot);
  await mkdirWithMode(root, TOOLBOX_MODES.dir);
  for (const skill of new Map(skills.map((s) => [s.name, s])).values()) {
    if (!isPlainName(skill.name)) throw new SyncError(`工具箱名稱不合法：${skill.name}`);
    const dir = path.join(root, skill.name);
    // 輪到自己時才檢查記號：前一個對話可能剛同步好同一版
    await inToolboxQueue(dir, async () => {
      if (await isSynced(dir, skill.zip_path)) return;
      await replaceFromZip(db, skill.zip_path, root, dir, TOOLBOX_MODES);
    });
  }
}

/**
 * 同一專案的多個對話在同一個 runtime 程序裡同時同步同一個工具箱項目時，依序進行：
 * 同時清空再寫入會互刪檔案，跨過官方更新時還會新舊版混在一起
 */
const toolboxQueue = new Map<string, Promise<void>>();

function inToolboxQueue(dir: string, fn: () => Promise<void>): Promise<void> {
  const result = (toolboxQueue.get(dir) ?? Promise.resolve()).then(fn);
  const tail = result.catch(() => undefined);
  toolboxQueue.set(dir, tail);
  void tail.then(() => {
    if (toolboxQueue.get(dir) === tail) toolboxQueue.delete(dir);
  });
  return result;
}

/**
 * 顧問這次能用的 skill：自己的在前，範本勾的工具箱在後（帶 root，從 toolbox 資料夾讀）。
 * 不改寫 instance.skills：套件安裝只看顧問自己的 skill（工具箱的套件已預裝在沙盒）
 */
export function mergeSkills(
  instance: Pick<AgentInstance, 'skills' | 'toolbox' | 'toolboxMissing'>,
  agentsRoot: string,
  failed: ReadonlySet<string> = new Set(),
): { skills: SkillMeta[]; warnings: string[] } {
  const root = toolboxDir(agentsRoot);
  const own = new Set(instance.skills.map((s) => s.name));
  // 顧問自己的 skill 一律從自己的 skills 資料夾讀：資料裡就算帶了 root 也不採用
  const skills: SkillMeta[] = instance.skills.map(({ root: _, ...s }) => s);
  const warnings: string[] = [];
  for (const box of instance.toolbox) {
    const clash = box.skills.find((s) => own.has(s.name));
    if (clash) warnings.push(`工具箱的 ${clash.name} 跟顧問自己的 skill 同名，已略過`);
    else if (failed.has(box.name)) warnings.push(`工具箱的 ${box.name} 同步失敗，已略過`);
    else skills.push(...box.skills.map((s) => ({ ...s, root })));
  }
  for (const name of instance.toolboxMissing) warnings.push(`工具箱的 ${name} 已不存在，已略過`);
  return { skills, warnings };
}

/** 路徑的每一段都只能是單純的名稱，且不超過 Linux 單一名稱的 255 bytes（中文一字 3 bytes，資料庫的 100 字可能超過） */
function isPlainName(name: string): boolean {
  return name !== '' && name !== '.' && name !== '..' && !/[/\\\u0000-\u001f\u007f]/.test(name) && Buffer.byteLength(name) <= 255;
}

/** Linux 整條路徑的上限 */
const PATH_MAX_BYTES = 4095;

/** 同步到 sharedRoot 底下的一個雲端檔案；path 以 / 分隔、相對 sharedRoot */
export type SharedFile = { path: string; fileId: string };

/** 讀不到、不是一般檔案或損毀的同步紀錄都當成空的，等於重新下載全部檔案 */
async function readSyncState(statePath: string): Promise<Record<string, string>> {
  try {
    if (!(await lstat(statePath)).isFile()) return {};
    const state: unknown = JSON.parse(await readFile(statePath, 'utf8'));
    if (!state || typeof state !== 'object' || Array.isArray(state)) return {};
    return Object.fromEntries(Object.entries(state).filter(([p, id]) => typeof id === 'string' && p.split('/').every(isPlainName)));
  } catch {
    return {};
  }
}

const PAGE_SIZE = 1000;

async function selectAll<T>(db: Db, table: string, columns: string, projectId: string): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await db.from(table).select(columns).eq('project_id', projectId).order('id').range(from, from + PAGE_SIZE - 1);
    if (error) throw new SyncError(`無法讀取專案檔案清單：${error.message}`);
    rows.push(...(data as T[]));
    if (data.length < PAGE_SIZE) return rows;
  }
}

type FolderRow = { id: string; parent_id: string | null; name: string };
type FileRow = { id: string; folder_id: string; name: string };

/** 雲端資料夾裡的所有檔案，依路徑排序；名稱不合法或與別的路徑衝突的略過 */
async function listSharedFiles(db: Db, projectId: string): Promise<SharedFile[]> {
  const [folders, files] = await Promise.all([
    selectAll<FolderRow>(db, 'project_folders', 'id, parent_id, name', projectId),
    selectAll<FileRow>(db, 'project_files', 'id, folder_id, name', projectId),
  ]);
  const byId = new Map(folders.map((f) => [f.id, f]));
  const folderPath = (id: string): string[] | null => {
    const segs: string[] = [];
    const seen = new Set<string>();
    for (let f = byId.get(id); f && !seen.has(f.id); f = f.parent_id ? byId.get(f.parent_id) : undefined) {
      seen.add(f.id);
      segs.unshift(f.name);
      if (!f.parent_id) return segs;
    }
    return null;
  };

  const listed: SharedFile[] = [];
  for (const file of files) {
    const dirs = folderPath(file.folder_id);
    const segs = dirs ? [...dirs, file.name] : [];
    // 每一段各自檢查（先接起來再拆會放過含 / 的名稱）
    if (segs.length < 2 || !segs.every(isPlainName)) {
      console.warn(`[sync] 略過名稱不合法的專案檔案 ${file.id}`);
      continue;
    }
    listed.push({ path: segs.join('/'), fileId: file.id });
  }
  // 同一層有同名的檔案與資料夾時，本機只能放一個：保留資料夾，否則每次同步都會互相蓋掉
  const dirPaths = new Set(listed.flatMap((f) => ancestors(f.path)));
  return listed
    .filter((f) => {
      if (!dirPaths.has(f.path)) return true;
      console.warn(`[sync] 略過與資料夾同名的專案檔案 ${f.path}`);
      return false;
    })
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** 'a/b/c.txt' → ['a', 'a/b'] */
function ancestors(p: string): string[] {
  const segs = p.split('/');
  return segs.slice(1).map((_, i) => segs.slice(0, i + 1).join('/'));
}

/** 從 root 往下逐層確認都是真的資料夾（lstat：symlink 不算）；只讀不改 */
async function isRealDirChain(root: string, p: string): Promise<boolean> {
  for (const dir of ancestors(p)) {
    if (!(await lstat(path.join(root, ...dir.split('/'))).catch(() => null))?.isDirectory()) return false;
  }
  return true;
}

// /shared 裡的建立、寫入、刪除一律以沙盒帳號執行（runtime 自己只做 lstat 這類唯讀檢查）：
// 共用資料夾所有顧問都能寫，顧問可以把資料夾換成 symlink；以沙盒帳號執行時，跟著 symlink 走到的地方也只是顧問本來就碰得到的。
// 路徑一律以參數傳入（相對 sharedRoot、已檢查過每一段），不接進腳本；檔案內容從 stdin 傳入。

// $1 是檔案（一定在某個資料夾裡），其後是由上往下的每一層資料夾：被換成 symlink 或不是資料夾就刪掉重建。
// 內容先寫進同一層新建的暫存檔再改名蓋過去：mktemp 一定建立新檔，不會開到顧問換上的 FIFO 而卡住；
// 改名是原子的，顧問不會讀到寫一半的檔案，原本的是唯讀檔或 symlink 也一併換掉。
// 被砍掉時可能留下 .agenthub-sync.* 暫存檔，它不在同步紀錄裡，之後的同步不會碰它。
const WRITE_SCRIPT = [
  'f=$1; shift',
  'for d in "$@"; do',
  '  if [ -L "$d" ] || { [ -e "$d" ] && [ ! -d "$d" ]; }; then rm -f -- "$d" || exit 1; fi',
  '  [ -d "$d" ] || mkdir -- "$d" || exit 1',
  'done',
  't=$(mktemp -- "${f%/*}/.agenthub-sync.XXXXXXXXXX") || exit 1',
  'trap \'rm -f -- "$t"; exit 1\' TERM',
  // mktemp 建立的是 600；改成跟直接建立檔案一樣（沙盒的 umask 002 → 664），其他顧問才讀得到。
  // chmod 會跟著 symlink 走，先確認暫存檔沒被換掉（縮小顧問搶時間的空檔）
  '[ -f "$t" ] && [ ! -L "$t" ] && chmod -- "$(printf %o $((0666 & ~$(umask))))" "$t" && cat > "$t" && mv -fT -- "$t" "$f" || { rm -f -- "$t"; exit 1; }',
].join('\n');

// $1 是檔案，其後是由下往上的每一層資料夾：變空的就刪，遇到非空（顧問自己放的東西）就停。
// 原位置變成真的資料夾（顧問自己放的）就不刪，當成已處理；其他刪不掉的情況回報失敗，下次再試
const DELETE_SCRIPT = [
  'if ! rm -f -- "$1"; then [ -d "$1" ] && [ ! -L "$1" ] || exit 1; fi',
  'shift',
  'for d in "$@"; do rmdir -- "$d" 2>/dev/null || exit 0; done',
].join('\n');

/** 單一指令的時間上限（秒）：顧問能讓寫入卡住（例如換上 FIFO） */
const SHARED_TIMEOUT_SECONDS = 120;
/** 一次同步的總時間上限：用完就略過剩下要寫入或刪除的檔案（留在紀錄裡下次再試），準備階段不會拖過這麼久 */
export const SYNC_BUDGET_MS = 5 * 60_000;

async function inShared(sandbox: Sandbox, sharedRoot: string, script: string, args: string[], deadline: number, input?: Uint8Array): Promise<void> {
  const left = Math.ceil((deadline - Date.now()) / 1000);
  if (left <= 0) throw new Error('同步超過總時間上限，下次再試');
  const seconds = Math.min(SHARED_TIMEOUT_SECONDS, left);
  // timeout 在沙盒帳號裡執行，砍得掉自己的子行程；-k：送 TERM 後 5 秒還沒結束就 KILL
  const argv = ['timeout', '-k', '5', String(seconds), 'bash', '-c', script, 'sync', ...args];
  const r = await runInSandbox(sandbox, argv, { cwd: sharedRoot, input });
  if (r.code === 124 || r.code === 137) throw new Error(`超過 ${seconds} 秒`);
  if (r.code !== 0) throw new Error(r.stderr.trim() || `結束碼 ${r.code}`);
}

/** 舊制的同步紀錄 { [檔名]: updated_at }，舊 runtime 寫在 /shared 第一層 */
const LEGACY_STATE = '.sync.json';
const LEGACY_STATE_MAX_BYTES = 1024 * 1024;

/**
 * 讀舊制同步紀錄裡的檔名；沒有紀錄（或不是一般檔案）回傳 null，讀不到或損毀當成沒有檔名。
 * 共用資料夾所有顧問都能改：O_NOFOLLOW 不跟 symlink、O_NONBLOCK 讓換上的 FIFO 不會卡住，再以 fstat 確認是一般檔案
 */
async function readLegacyNames(file: string): Promise<string[] | null> {
  if (!(await lstat(file).catch(() => null))?.isFile()) return null;
  let fh: FileHandle | undefined;
  try {
    fh = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    if (!(await fh.stat()).isFile()) return [];
    const buf = Buffer.alloc(LEGACY_STATE_MAX_BYTES + 1);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    if (bytesRead > LEGACY_STATE_MAX_BYTES) return [];
    const state: unknown = JSON.parse(buf.subarray(0, bytesRead).toString('utf8'));
    if (!state || typeof state !== 'object' || Array.isArray(state)) return [];
    return Object.keys(state).filter((name) => isPlainName(name) && name !== LEGACY_STATE);
  } catch {
    return [];
  } finally {
    await fh?.close().catch(() => undefined);
  }
}

/**
 * 舊制檔案搬進雲端資料夾後，清掉舊 runtime 留在 /shared 第一層的副本與舊同步紀錄（只做一次：紀錄刪掉後就不會再進來）。
 * 只刪紀錄裡列出、且現在是一般檔案的第一層項目；symlink 與資料夾不碰。刪除一樣以沙盒帳號執行
 * （/shared 是 2770、沒有 sticky bit，任何顧問本來就能刪第一層的項目）。有刪不掉的就保留紀錄，下次再試
 */
async function cleanLegacyShared(sandbox: Sandbox, sharedRoot: string, deadline: number): Promise<void> {
  const names = await readLegacyNames(path.join(sharedRoot, LEGACY_STATE));
  if (names === null) return;
  let ok = true;
  for (const name of names) {
    if (!(await lstat(path.join(sharedRoot, name)).catch(() => null))?.isFile()) continue;
    await inShared(sandbox, sharedRoot, DELETE_SCRIPT, [name], deadline).catch((e) => {
      ok = false;
      console.warn(`[sync] 無法刪除舊制檔案 ${name}：${errorText(e)}`);
    });
  }
  if (!ok) return;
  await inShared(sandbox, sharedRoot, DELETE_SCRIPT, [LEGACY_STATE], deadline)
    .catch((e) => console.warn(`[sync] 無法刪除舊制同步紀錄：${errorText(e)}`));
}

export type SharedSyncIo = {
  /** 寫入與刪除用的沙盒帳號（Sprite 上是 config.SANDBOX_USER） */
  sandbox: Sandbox;
  /** 同步紀錄 { [path]: fileId }，放在顧問改不到的地方（config.SYNC_STATE_PATH） */
  statePath: string;
  /** 總時間上限，預設 SYNC_BUDGET_MS（測試用來縮短） */
  budgetMs?: number;
};

/**
 * 把雲端資料夾整棵同步到 sharedRoot（storage 物件在 <專案>/files/<檔案id>），回傳同步好的檔案。
 * 讀不到清單才算同步失敗；單一檔案下載或寫入失敗只略過那一個，不讓整個 run 失敗。
 */
export async function syncSharedFiles(db: Db, projectId: string, sharedRoot: string, io: SharedSyncIo): Promise<SharedFile[]> {
  await mkdir(sharedRoot, { recursive: true });
  const bucket = db.storage.from(PROJECT_FILES_BUCKET);
  const files = await listSharedFiles(db, projectId);
  const wanted = new Set(files.map((f) => f.path));
  const previous = await readSyncState(io.statePath);
  const deadline = Date.now() + (io.budgetMs ?? SYNC_BUDGET_MS);
  await cleanLegacyShared(io.sandbox, sharedRoot, deadline);

  // 沒處理好的路徑留在紀錄裡，下次再試：刪不掉的保留原本的 fileId；寫不進去的記成 ''
  // （'' 不會等於任何 fileId，下次一定重寫；之後雲端刪掉它，本機留著的舊副本也會被清掉）
  const next: Record<string, string> = {};
  const synced: SharedFile[] = [];

  // 先刪掉不在清單裡的，資料夾與檔案互換名稱時才不會卡住
  for (const p of Object.keys(previous)) {
    if (wanted.has(p)) continue;
    // 上層被換成 symlink 就不碰
    if (!(await isRealDirChain(sharedRoot, p))) continue;
    await inShared(io.sandbox, sharedRoot, DELETE_SCRIPT, [p, ...ancestors(p).reverse()], deadline).catch((e) => {
      next[p] = previous[p];
      console.warn(`[sync] 無法刪除 ${p}：${errorText(e)}`);
    });
  }

  for (const f of files) {
    try {
      const local = path.join(sharedRoot, ...f.path.split('/'));
      if (Buffer.byteLength(local) > PATH_MAX_BYTES) throw new SyncError('路徑太長');
      const unchanged = previous[f.path] === f.fileId
        && (await isRealDirChain(sharedRoot, f.path))
        && (await lstat(local).catch(() => null))?.isFile();
      if (!unchanged) {
        const { data: blob, error } = await bucket.download(projectFilePath(projectId, f.fileId));
        if (error || !blob) throw new SyncError(`無法下載：${error?.message ?? '空檔案'}`);
        await inShared(io.sandbox, sharedRoot, WRITE_SCRIPT, [f.path, ...ancestors(f.path)], deadline, new Uint8Array(await blob.arrayBuffer()));
      }
      next[f.path] = f.fileId;
      synced.push(f);
    } catch (e) {
      next[f.path] = '';
      console.warn(`[sync] 略過專案檔案 ${f.path}：${errorText(e)}`);
    }
  }
  await mkdir(path.dirname(io.statePath), { recursive: true, mode: 0o700 });
  await writeFile(io.statePath, JSON.stringify(next));
  return synced;
}
