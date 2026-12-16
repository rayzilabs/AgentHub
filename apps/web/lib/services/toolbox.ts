import type { Db } from '@/lib/supabase/admin';

export type ToolboxSummary = { name: string; title: string; summary: string };

/** 官方工具箱的全部 skill（只有名稱、標題與簡介，不含 zip 路徑與 skill 內容）。 */
export async function listToolbox(db: Db): Promise<ToolboxSummary[]> {
  const { data, error } = await db.from('toolbox_skills').select('name, title, summary').order('name');
  if (error) throw error;
  return data as ToolboxSummary[];
}

/** 依名稱取得工具箱的摘要，順序與傳入的一致；已不存在的名稱略過。一次查詢。 */
export async function getToolboxSummaries(db: Db, names: string[]): Promise<Map<string, ToolboxSummary>> {
  const unique = [...new Set(names)];
  if (!unique.length) return new Map();
  const { data, error } = await db.from('toolbox_skills').select('name, title, summary').in('name', unique);
  if (error) throw error;
  return new Map((data as ToolboxSummary[]).map((r) => [r.name, r]));
}

/** 勾選的工具箱 skill 必須存在，回傳每個工具箱裡的 skill 名稱（給同名檢查用）。 */
export async function toolboxSkillNames(db: Db, names: string[]): Promise<Map<string, string[]>> {
  const unique = [...new Set(names)];
  const result = new Map<string, string[]>();
  if (!unique.length) return result;
  const { data, error } = await db.from('toolbox_skills').select('name, skills').in('name', unique);
  if (error) throw error;
  for (const r of data as { name: string; skills: { name: string }[] }[]) result.set(r.name, r.skills.map((s) => s.name));
  return result;
}
