// 推薦只依使用者的問題和顧問公開說明的相關程度，不依創作者身分、收費或付費曝光；同一件事只推最對口的一位。
import { HttpError } from '@/lib/http';
import type { AskRecommender } from '@/lib/recommend-model';
import { neededSecrets, type NeededSecret } from '@/lib/secrets';
import { getOwnProject } from '@/lib/services/projects';
import { listRecommendableTemplates } from '@/lib/services/templates';
import type { Db } from '@/lib/supabase/admin';

export type RecommendedAdvisor = {
  id: string; name: string; description: string; category: string;
  org_name: string | null;
  required_secrets: NeededSecret[];
  reason: string;
};
export type Recommendation = { picks: RecommendedAdvisor[]; uncovered: string };

export const RECOMMEND_FAILED = '暫時無法推薦顧問，專案已建立，可以直接進入專案，或稍後再試';

const MAX_PICKS = 4;
const MAX_GAP_LENGTH = 300;
const GAP_RETENTION_DAYS = 180;

export async function recommendAdvisors(
  db: Db, userId: string, projectId: string, problem: string, ask: AskRecommender,
): Promise<Recommendation> {
  const started = Date.now();
  const [project, hired] = await Promise.all([
    getOwnProject(db, userId, projectId),
    db.from('agent_instances').select('template_id').eq('project_id', projectId).not('template_id', 'is', null),
  ]);
  if (hired.error) throw hired.error;
  const candidates = await listRecommendableTemplates(db, userId, hired.data.map((r) => r.template_id as string));
  const log = (fields: { picks?: number; uncovered?: boolean; error?: string }) => console.log(JSON.stringify({
    event: 'recommend', project_id: projectId, candidates: candidates.length, ...fields, ms: Date.now() - started,
  }));
  if (candidates.length === 0) {
    log({ picks: 0, uncovered: false });
    return { picks: [], uncovered: '' };
  }

  const byRef = new Map(candidates.map((c, i) => [`a${i + 1}`, c]));
  const catalog = [...byRef].map(([ref, c]) => ({ ref, name: c.name, category: c.category, description: c.description }));

  let result;
  try {
    result = await ask({ projectName: project.name, problem, catalog });
  } catch (e) {
    log({ error: e instanceof Error ? e.message : String(e) });
    throw new HttpError(503, RECOMMEND_FAILED);
  }

  const picks: RecommendedAdvisor[] = [];
  for (const p of result.picks) {
    const c = byRef.get(p.ref);
    if (!c) continue;
    byRef.delete(p.ref); // 同一位只取一次
    picks.push({
      id: c.id, name: c.name, description: c.description, category: c.category, org_name: c.org_name,
      required_secrets: neededSecrets(c.mcp_servers), reason: p.reason,
    });
    if (picks.length === MAX_PICKS) break;
  }

  const uncovered = result.uncovered.trim();
  if (uncovered) {
    const { error: gapError } = await db.from('routing_gaps').insert({ summary: Array.from(uncovered).slice(0, MAX_GAP_LENGTH).join('') });
    if (gapError) console.error('記錄 routing_gaps 失敗', gapError.message);
  }

  log({ picks: picks.length, uncovered: uncovered !== '' });
  return { picks, uncovered };
}

/** 刪掉超過 180 天的沒人接需求紀錄，回刪除筆數 */
export async function purgeRoutingGaps(db: Db, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - GAP_RETENTION_DAYS * 86_400_000).toISOString();
  const { count, error } = await db.from('routing_gaps').delete({ count: 'exact' }).lt('created_at', cutoff);
  if (error) throw error;
  return count ?? 0;
}
