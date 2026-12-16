import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { createClient } from '@supabase/supabase-js';
import { inject } from 'vitest';
import type { Config } from '../src/config';
import { createUserDb, type Db } from '../src/db';
import type { McpServerConfig, SkillMeta, ToolboxSkill } from '../src/types';

/** 測試直接用金鑰連資料庫；正式 runtime 只用 createUserDb（不持有平台金鑰） */
function createDb(url: string, key: string): Db {
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function testDb(): Db {
  return createDb(inject('supabaseUrl'), inject('supabaseServiceKey'));
}

export async function seedUser(db: Db): Promise<string> {
  const { data, error } = await db.auth.admin.createUser({
    email: `u-${randomUUID()}@test.local`,
    password: 'password123',
    email_confirm: true,
  });
  if (error) throw error;
  return data.user.id;
}

export async function seedTemplate(db: Db, creatorId: string, fields: Record<string, unknown> = {}): Promise<string> {
  const { data, error } = await db
    .from('agent_templates')
    .insert({ creator_id: creatorId, name: '測試範本', status: 'published', ...fields })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}

export async function seedProject(db: Db, ownerId: string): Promise<string> {
  const { data, error } = await db.from('projects').insert({ owner_id: ownerId, name: '測試專案' }).select('id').single();
  if (error) throw error;
  return data.id;
}

export async function seedThread(db: Db, projectId: string): Promise<string> {
  const { data, error } = await db.from('threads').insert({ project_id: projectId }).select('id').single();
  if (error) throw error;
  return data.id;
}

export type ConsultantFields = {
  template_id?: string | null;
  name?: string;
  description?: string;
  system_prompt?: string;
  skills_zip_path?: string | null;
  skills?: SkillMeta[];
  mcp_servers?: McpServerConfig[];
};

export async function seedConsultant(db: Db, projectId: string, fields: ConsultantFields = {}): Promise<string> {
  const { data, error } = await db
    .from('agent_instances')
    .insert({
      project_id: projectId, role: 'consultant', name: '法務顧問', description: '處理法律問題',
      system_prompt: '你是法務顧問。', ...fields,
    })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}

export async function seedManager(db: Db, projectId: string): Promise<string> {
  const { data, error } = await db
    .from('agent_instances')
    .insert({ project_id: projectId, role: 'manager', name: '主管', description: '平台內建主管' })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}

export async function uploadSkillsZip(db: Db, files: Record<string, string>): Promise<string> {
  const zip = zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));
  const sha = createHash('sha256').update(zip).digest('hex');
  const objectPath = `${randomUUID()}/${sha}.zip`;
  const { error } = await db.storage.from('skills').upload(objectPath, zip, { contentType: 'application/zip' });
  if (error) throw error;
  return objectPath;
}

/** 這個測試檔建立的工具箱列與 zip，afterAll 用 removeSeededToolbox 清掉（測試連的是正式資料庫） */
const seededToolbox: { names: string[]; paths: string[] } = { names: [], paths: [] };

/** 上傳工具箱 zip（不給 files 時是一個名為 name 的 skill）並插入 toolbox_skills；名稱一律 test-<uuid> */
export async function seedToolboxSkill(db: Db, files?: (name: string) => Record<string, string>): Promise<ToolboxSkill> {
  const name = `test-${randomUUID()}`;
  const zipPath = await uploadSkillsZip(db, files?.(name) ?? { [`${name}/SKILL.md`]: `---\nname: ${name}\ndescription: 測試\n---\n\n工具箱本文` });
  seededToolbox.names.push(name);
  seededToolbox.paths.push(zipPath);
  const row = { name, skills: [{ name, description: '測試工具箱', path: name }], zip_path: zipPath };
  const { error } = await db.from('toolbox_skills').insert({ ...row, title: '測試', summary: '測試' });
  if (error) throw error;
  return row;
}

/** 換掉工具箱的 zip（模擬官方更新），回傳新的 zip_path */
export async function replaceToolboxZip(db: Db, name: string, files: Record<string, string>): Promise<string> {
  const zipPath = await uploadSkillsZip(db, files);
  seededToolbox.paths.push(zipPath);
  const { error } = await db.from('toolbox_skills').update({ zip_path: zipPath }).eq('name', name);
  if (error) throw error;
  return zipPath;
}

export async function removeSeededToolbox(db: Db): Promise<void> {
  if (seededToolbox.names.length) await db.from('toolbox_skills').delete().in('name', seededToolbox.names).throwOnError();
  if (seededToolbox.paths.length) await db.storage.from('skills').remove(seededToolbox.paths);
}

export type Roots = { agentsRoot: string; sharedRoot: string; sock: string; syncState: string };

export async function tmpRoots(): Promise<Roots> {
  const base = await mkdtemp(path.join(os.tmpdir(), 'agenthub-'));
  return {
    agentsRoot: path.join(base, 'agents'),
    sharedRoot: path.join(base, 'shared'),
    sock: path.join(base, 'missing.sock'),
    syncState: path.join(base, 'runtime', 'shared-sync.json'),
  };
}

export function testConfig(projectId: string, roots: Roots): Config {
  return {
    PROJECT_ID: projectId,
    SUPABASE_URL: inject('supabaseUrl'),
    SUPABASE_PUBLISHABLE_KEY: 'test',
    PLATFORM_URL: 'https://p.test',
    AGENTS_ROOT: roots.agentsRoot,
    SHARED_ROOT: roots.sharedRoot,
    RUNTIME_HOST: 'sprite',
    SPRITE_API_SOCK: roots.sock,
    SYNC_STATE_PATH: roots.syncState,
    MODEL_ID: 'mock',
    MODEL_FALLBACKS: [],
    PORT: 0,
  };
}

export async function waitFor<T>(fn: () => Promise<T | undefined>, timeoutMs = 10_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = await fn();
    if (value !== undefined) return value;
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout');
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** 測試用：建立專案的 runtime 帳號並登入，回傳通行證（正式環境由 Vercel 的 lib/runtime-session 處理） */
export async function runtimeToken(db: Db, projectId: string): Promise<string> {
  const email = `runtime-${projectId}@runtime.agenthub.internal`;
  const password = randomUUID();
  const { error } = await db.auth.admin.createUser({
    email, password, email_confirm: true, app_metadata: { agenthub_runtime_project: projectId },
  });
  if (error) throw error;
  const auth = createDb(inject('supabaseUrl'), inject('supabasePublishableKey'));
  const { data, error: signInError } = await auth.auth.signInWithPassword({ email, password });
  if (signInError) throw signInError;
  return data.session!.access_token;
}

/** 以 runtime 帳號通行證連線（與 Sprite 上的 runtime 相同） */
export function runtimeDb(token: string): Db {
  return createUserDb(inject('supabaseUrl'), inject('supabasePublishableKey'), token);
}

/** 測試用：建好路徑上的資料夾、上傳 <專案>/files/<id>、登記成使用者上傳的檔案。filePath 以 / 分隔，最後一段是檔名；回傳檔案 id */
export async function seedSharedFile(db: Db, projectId: string, filePath: string, content: string | Uint8Array): Promise<string> {
  const segs = filePath.split('/');
  let folderId: string | null = null;
  for (const name of segs.slice(0, -1)) {
    const { data, error } = await db.rpc('ensure_folder', { p_project_id: projectId, p_parent_id: folderId, p_name: name });
    if (error) throw error;
    folderId = data as string;
  }
  if (!folderId) throw new Error('檔案必須放在資料夾裡');
  const id = randomUUID();
  const bytes = Buffer.from(content);
  const contentType = 'application/octet-stream';
  const { error: uploadError } = await db.storage.from('project-files').upload(`${projectId}/files/${id}`, bytes, { contentType });
  if (uploadError) throw uploadError;
  const { error } = await db.from('project_files').insert({
    id, project_id: projectId, folder_id: folderId, name: segs.at(-1), size: bytes.length, content_type: contentType, source: 'user',
  });
  if (error) throw error;
  return id;
}
