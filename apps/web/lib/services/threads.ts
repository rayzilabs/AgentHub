import type { UIMessage } from 'ai';
import { projectMachine } from '@/lib/hosts';
import type { Machine } from '@/lib/hosts/types';
import { HttpError } from '@/lib/http';
import { defaultRunCheck, INTERRUPTED_ERROR, markRunInterrupted, type RunCheck } from '@/lib/run-liveness';
import type { Db } from '@/lib/supabase/admin';
import { getOwnProject, PROJECT_COLUMNS, type ProjectRow, THREAD_COLUMNS, type ThreadRow, withCheck } from './projects';

export type QueuedView = { id: string; text: string };

export type RunStatus = 'running' | 'succeeded' | 'failed' | 'cancelled';

export type ThreadMessages = {
  messages: UIMessage[];
  /** 還沒被 agent 讀到的排隊訊息，由舊到新 */
  queued: QueuedView[];
  running: boolean;
  /** 最新一次 run 的結果，還沒有 run 時是 null */
  runStatus: RunStatus | null;
  error: string | null;
  /** 最新一次 run 的開始時間 */
  startedAt: string | null;
  /** 最新一次 run 的訊息最後更新時間（含 runtime 每 20 秒的心跳） */
  updatedAt: string | null;
};

export type MemoryView = {
  id: string; instance_id: string | null; agent_name: string | null;
  name: string; description: string; type: string; content: string; updated_at: string;
};

export const STALE_RUN_MS = 20 * 60_000;

export async function listThreads(db: Db, userId: string, projectId: string): Promise<ThreadRow[]> {
  const [, { data, error }] = await withCheck(
    getOwnProject(db, userId, projectId),
    db.from('threads').select(THREAD_COLUMNS).eq('project_id', projectId).order('created_at', { ascending: false }),
  );
  if (error) throw error;
  return data as ThreadRow[];
}

export async function createThread(db: Db, userId: string, projectId: string, title?: string): Promise<ThreadRow> {
  await getOwnProject(db, userId, projectId);
  const { data, error } = await db
    .from('threads')
    .insert({ project_id: projectId, ...(title ? { title } : {}) })
    .select(THREAD_COLUMNS)
    .single();
  if (error) throw error;
  return data as ThreadRow;
}

export async function getOwnThread(
  db: Db, userId: string, threadId: string,
): Promise<{ thread: ThreadRow; project: ProjectRow; machine: Machine | null }> {
  // 一次查完對話、專案與機器；不是擁有者和不存在一樣說成找不到對話。
  // 機器的通行證只在伺服器端用：不放進 project（會送到瀏覽器），另外回傳
  const { data, error } = await db.from('threads')
    .select(`${THREAD_COLUMNS}, project:projects!inner(${PROJECT_COLUMNS}, host_token)`)
    .eq('id', threadId).eq('project.owner_id', userId).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, '找不到這串對話');
  const { project: row, ...thread } = data;
  const { host_token, ...project } = row as unknown as ProjectRow & { host_token: string | null };
  const machine = projectMachine({ host: project.host, sprite_name: project.machine_name, sprite_url: project.machine_url, host_token });
  return { thread: thread as ThreadRow, project, machine };
}

export async function getThreadMessages(db: Db, userId: string, threadId: string, checkRun: RunCheck = defaultRunCheck(db)): Promise<ThreadMessages> {
  const [{ project, machine }, [messagesResult, runResult, queuedResult]] = await withCheck(getOwnThread(db, userId, threadId), Promise.all([
    db.from('messages').select('ui_message, run_id, updated_at').eq('thread_id', threadId).in('kind', ['user', 'final']).order('created_at'),
    db.from('runs').select('id, status, error, started_at').eq('thread_id', threadId).order('started_at', { ascending: false }).limit(1).maybeSingle(),
    db.from('queued_messages').select('id, text').eq('thread_id', threadId).order('created_at'),
  ]));
  if (messagesResult.error) throw messagesResult.error;
  if (runResult.error) throw runResult.error;
  if (queuedResult.error) throw queuedResult.error;

  const rows = messagesResult.data;
  const messages = rows.map((m) => m.ui_message as UIMessage | null).filter((m): m is UIMessage => !!m);
  const queued = queuedResult.data;
  const run = runResult.data;
  if (!run) return { messages, queued, running: false, runStatus: null, error: null, startedAt: null, updatedAt: null };

  const updatedAt = rows
    .filter((m) => m.run_id === run.id)
    .reduce<string | null>((max, m) => (max === null || Date.parse(m.updated_at) > Date.parse(max) ? m.updated_at : max), null);
  const base = { messages, queued, startedAt: run.started_at as string, updatedAt };
  if (run.status === 'running') {
    // 直接問 runtime：程序被砍或重啟時，它會明確說不知道這個 run，不必等到 20 分鐘。
    if (machine && (await checkRun(machine, run.id, project.id)) === 'gone') {
      if (await markRunInterrupted(db, run.id)) return { ...base, running: false, runStatus: 'failed', error: INTERRUPTED_ERROR };
      // 沒改到：問的空檔裡 runtime 剛好寫完結果才回答「不在」，照實際結果回答
      const { data: latest, error } = await db.from('runs').select('status, error').eq('id', run.id).single();
      if (error) throw error;
      return { ...base, running: false, runStatus: latest.status, error: latest.status === 'failed' ? latest.error : null };
    }
    const stale = Date.now() - new Date(run.started_at).getTime() > STALE_RUN_MS;
    return { ...base, running: !stale, runStatus: stale ? 'failed' : 'running', error: stale ? '這次回覆超過 20 分鐘沒有完成' : null };
  }
  return { ...base, running: false, runStatus: run.status, error: run.status === 'failed' ? run.error : null };
}

export async function listMemories(db: Db, userId: string, projectId: string): Promise<MemoryView[]> {
  const [, { data, error }] = await withCheck(getOwnProject(db, userId, projectId), db
    .from('memories')
    .select('id, instance_id, name, description, type, content, updated_at, agent:agent_instances!memories_instance_id_fkey(name)')
    .eq('project_id', projectId)
    .order('updated_at', { ascending: false }));
  if (error) throw error;
  return data.map(({ agent, ...m }) => ({ ...m, agent_name: (agent as unknown as { name: string } | null)?.name ?? null }) as MemoryView);
}

export async function updateMemory(
  db: Db, userId: string, projectId: string, memoryId: string, patch: { content?: string; description?: string },
): Promise<void> {
  await getOwnProject(db, userId, projectId);
  const { error } = await db
    .from('memories')
    .update(patch)
    .eq('id', memoryId)
    .eq('project_id', projectId);
  if (error) throw error;
}

export async function deleteMemory(db: Db, userId: string, projectId: string, memoryId: string): Promise<void> {
  await getOwnProject(db, userId, projectId);
  const { error } = await db.from('memories').delete().eq('id', memoryId).eq('project_id', projectId);
  if (error) throw error;
}
