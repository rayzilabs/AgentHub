import type { Db } from './db';
import type { AgentInstance, SecretRow, ToolboxSkill } from './types';

type TemplateRef = { creator_id: string; toolbox: string[] } | null;

export async function loadInstances(db: Db, projectId: string): Promise<AgentInstance[]> {
  const { data, error } = await db
    .from('agent_instances')
    .select('id, project_id, template_id, role, name, description, system_prompt, skills_zip_path, skills, mcp_servers, template:agent_templates(creator_id, toolbox)')
    .eq('project_id', projectId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  const rows = data.map(({ template, ...row }) => ({ row, template: template as unknown as TemplateRef }));

  // 工具箱的勾選即時從範本讀，所有顧問用到的名稱一次查完
  const names = [...new Set(rows.flatMap((r) => r.template?.toolbox ?? []))];
  const found = new Map<string, ToolboxSkill>();
  if (names.length) {
    const { data: boxes, error: boxError } = await db.from('toolbox_skills').select('name, skills, zip_path').in('name', names);
    if (boxError) throw boxError;
    for (const b of boxes as ToolboxSkill[]) found.set(b.name, b);
  }

  return rows.map(({ row, template }) => {
    const selected = [...new Set(template?.toolbox ?? [])];
    return {
      ...row,
      creator_id: template?.creator_id ?? null,
      toolbox: selected.flatMap((n) => found.get(n) ?? []),
      toolboxMissing: selected.filter((n) => !found.has(n)),
    };
  }) as AgentInstance[];
}

export async function loadSecrets(db: Db, projectId: string): Promise<SecretRow[]> {
  const { data, error } = await db.rpc('get_project_secrets', { p_project_id: projectId });
  if (error) throw error;
  return data as SecretRow[];
}

export function groupSecrets(rows: SecretRow[], instanceId: string): Record<string, Record<string, string>> {
  const grouped: Record<string, Record<string, string>> = {};
  for (const row of rows) {
    if (row.instance_id !== instanceId) continue;
    grouped[row.mcp_name] ??= {};
    grouped[row.mcp_name][row.key] = row.value;
  }
  return grouped;
}
