import { defaultHost } from '@/lib/hosts';
import type { HostName, Machine } from '@/lib/hosts/types';
import { HttpError } from '@/lib/http';
import type { SkillMeta } from '@/lib/skills-zip';
import type { Db } from '@/lib/supabase/admin';

export type ProjectRow = {
  id: string;
  owner_id: string;
  name: string;
  machine_name: string | null;
  machine_url: string | null;
  machine_status: 'provisioning' | 'ready' | 'error';
  machine_error: string | null;
  host: HostName;
  created_at: string;
};

export type AgentSummary = {
  id: string;
  name: string;
  description: string;
  role: 'consultant' | 'manager';
  template_id: string | null;
  skills: SkillMeta[];
  mcp_names: string[];
  /** 組織顧問因成員離開或下架而不能用時的原因；其餘為 null */
  unavailable: string | null;
};

export type ThreadRow = { id: string; project_id: string; title: string; created_at: string };

export type ProjectDetail = { project: ProjectRow; agents: AgentSummary[]; threads: ThreadRow[] };

// 資料表欄位沿用最早的 sprite_* 命名（不限 Sprite，E2B 也用）；ProjectRow 改叫 machine_*，頁面與 API 只看這組名稱
// （連機器用的 loadProjectMachine 等另外直接查資料表）
export const PROJECT_COLUMNS = 'id, owner_id, name, machine_name:sprite_name, machine_url:sprite_url, machine_status:sprite_status, machine_error:sprite_error, host, created_at';
export const THREAD_COLUMNS = 'id, project_id, title, created_at';

export async function listProjects(db: Db, userId: string): Promise<ProjectRow[]> {
  const { data, error } = await db.from('projects').select(PROJECT_COLUMNS).eq('owner_id', userId).order('created_at', { ascending: false });
  if (error) throw error;
  return data as ProjectRow[];
}

export async function createProject(db: Db, userId: string, name: string): Promise<ProjectRow> {
  const { data, error } = await db.from('projects').insert({ owner_id: userId, name, host: defaultHost() }).select(PROJECT_COLUMNS).single();
  if (error) throw error;
  return data as ProjectRow;
}

/** notFound：不是擁有者或不存在時的 404 訊息；資料庫錯誤照實丟出 */
export async function getOwnProject(db: Db, userId: string, id: string, notFound = '找不到這個專案'): Promise<ProjectRow> {
  const { data, error } = await db.from('projects').select(PROJECT_COLUMNS).eq('id', id).eq('owner_id', userId).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, notFound);
  return data as ProjectRow;
}

/**
 * 權限檢查與資料查詢同時送出，省一次來回。回來後先看檢查：沒有權限一律丟檢查的錯誤（404），
 * 不會先露出查詢的結果或錯誤。查詢只能是唯讀的（不是擁有者也會執行）。
 */
export async function withCheck<C, T>(check: Promise<C>, query: PromiseLike<T>): Promise<[C, T]> {
  const [checked, queried] = await Promise.allSettled([check, query]);
  if (checked.status === 'rejected') throw checked.reason;
  if (queried.status === 'rejected') throw queried.reason;
  return [checked.value, queried.value];
}

const PROBLEM_TEXT = {
  not_member: (org: string) => `你已不是「${org}」的成員`,
  unpublished: (org: string) => `這位顧問已從「${org}」下架`,
} as const;

/** 專案裡無法使用的組織顧問：instance id → 顯示給使用者的原因 */
async function instanceProblems(db: Db, projectId: string): Promise<Map<string, string>> {
  const { data, error } = await db.rpc('project_instance_problems', { p_project_id: projectId });
  if (error) throw error;
  const rows = (data ?? []) as { instance_id: string; org_name: string; problem: keyof typeof PROBLEM_TEXT }[];
  return new Map(rows.map((r) => [r.instance_id, PROBLEM_TEXT[r.problem](r.org_name)]));
}

async function consultantIds(db: Db, projectId: string): Promise<string[]> {
  const { data, error } = await db.from('agent_instances').select('id').eq('project_id', projectId).eq('role', 'consultant');
  if (error) throw error;
  return data.map((r) => r.id as string);
}

/** 有顧問、但全都無法使用時拒絕；沒有顧問的專案維持原行為 */
export async function assertConsultantsUsable(db: Db, projectId: string): Promise<void> {
  const [ids, problems] = await Promise.all([consultantIds(db, projectId), instanceProblems(db, projectId)]);
  if (ids.length > 0 && ids.every((id) => problems.has(id))) throw new HttpError(409, '專案裡的顧問都已無法使用');
}

export async function getProjectDetail(db: Db, userId: string, id: string): Promise<ProjectDetail> {
  const [project, [agentsResult, threadsResult, problems]] = await withCheck(getOwnProject(db, userId, id), Promise.all([
    db.from('agent_instances').select('id, name, description, role, template_id, skills, mcp_servers').eq('project_id', id).order('created_at'),
    db.from('threads').select(THREAD_COLUMNS).eq('project_id', id).order('created_at', { ascending: false }),
    instanceProblems(db, id),
  ]));
  if (agentsResult.error) throw agentsResult.error;
  if (threadsResult.error) throw threadsResult.error;
  const agents = agentsResult.data
    .map(({ mcp_servers, ...a }) => ({
      ...a,
      mcp_names: (mcp_servers as { name: string }[]).map((s) => s.name),
      unavailable: problems.get(a.id) ?? null,
    }) as AgentSummary)
    .sort((a, b) => Number(a.role === 'manager') - Number(b.role === 'manager'));
  return { project, agents, threads: threadsResult.data as ThreadRow[] };
}

/** 機器的 token（流量通行證）只寫不讀：ProjectRow 不含它，不會送到瀏覽器 */
export type MachineState = Partial<Pick<Machine, 'name' | 'url' | 'token'>> & {
  status?: ProjectRow['machine_status'];
  error?: string | null;
};

export async function setMachineState(db: Db, id: string, state: MachineState): Promise<void> {
  // 沒給的欄位是 undefined，送出時會被略過
  const { error } = await db.from('projects').update({
    sprite_status: state.status, sprite_error: state.error, sprite_name: state.name, sprite_url: state.url, host_token: state.token,
  }).eq('id', id);
  if (error) throw error;
}

export async function deleteOwnProject(db: Db, userId: string, id: string): Promise<ProjectRow> {
  const project = await getOwnProject(db, userId, id);
  const { error } = await db.from('projects').delete().eq('id', id);
  if (error) throw error;
  return project;
}

export async function hireAgent(
  db: Db,
  userId: string,
  projectId: string,
  templateId: string,
  secrets: Record<string, Record<string, string>>,
): Promise<string> {
  await getOwnProject(db, userId, projectId);
  const { data, error } = await db.rpc('hire_agent', { p_project_id: projectId, p_template_id: templateId, p_secrets: secrets });
  if (error) {
    if (error.code === '22023') throw new HttpError(400, `請填寫金鑰：${error.message.replace('missing secret ', '')}`);
    if (error.code === '42501') throw new HttpError(403, '你不是這個組織的成員');
    if (error.code === 'P0002') throw new HttpError(404, '這個 agent 尚未上架');
    if (error.message.startsWith('hosted mcp ')) throw new HttpError(409, '這位顧問的工具服務尚未發布');
    throw error;
  }
  return data as string;
}
