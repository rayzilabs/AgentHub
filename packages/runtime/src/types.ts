/** root 有值時 skill 資料夾是 root/<path>（官方工具箱），否則是顧問自己的 skills 資料夾/<path> */
export type SkillMeta = { name: string; description: string; path: string; root?: string };

/** 官方工具箱的一個項目（toolbox_skills 的一列）；zip 裡只有一個名為 name 的資料夾 */
export type ToolboxSkill = { name: string; skills: SkillMeta[]; zip_path: string };

export type McpServerConfig = {
  name: string;
  transport: 'stdio' | 'http' | 'remote';
  command?: string;
  args?: string[];
  url?: string;
  headers?: Record<string, string>;
  required_secrets?: { key: string; description?: string }[];
};

export type AgentInstance = {
  id: string;
  project_id: string;
  template_id: string | null;
  creator_id: string | null;
  role: 'consultant' | 'manager';
  name: string;
  description: string;
  system_prompt: string;
  skills_zip_path: string | null;
  skills: SkillMeta[];
  mcp_servers: McpServerConfig[];
  /** 範本勾選的官方工具箱，每次即時從範本讀（不複製進 agent_instances） */
  toolbox: ToolboxSkill[];
  /** 範本勾了、但工具箱已經沒有的名稱 */
  toolboxMissing: string[];
};

export type SecretRow = { instance_id: string; mcp_name: string; key: string; value: string };

export type MessageKind = 'user' | 'final' | 'delegation' | 'discussion' | 'interjection';
