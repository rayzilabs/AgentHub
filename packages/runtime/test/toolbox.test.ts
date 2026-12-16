import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { mergeSkills, skillsDir, toolboxDir } from '../src/sync';
import type { AgentInstance, ToolboxSkill } from '../src/types';

function instance(fields: Partial<AgentInstance> = {}): AgentInstance {
  return {
    id: 'a1', project_id: 'p', template_id: 't', creator_id: 'c', role: 'consultant', name: '法務顧問',
    description: '', system_prompt: '', skills_zip_path: null, skills: [], mcp_servers: [], toolbox: [], toolboxMissing: [],
    ...fields,
  };
}

const box = (name: string): ToolboxSkill => ({
  name, skills: [{ name, description: `${name} 的說明`, path: name }], zip_path: `toolbox/${name}/abc.zip`,
});

describe('toolboxDir', () => {
  it('與 agents、skills 同一層（正式環境 /workspace/toolbox），不在任何顧問的目錄裡', () => {
    expect(toolboxDir('/workspace/agents')).toBe(path.join('/workspace', 'toolbox'));
    expect(toolboxDir('/workspace/agents').startsWith(skillsDir('/workspace/agents', 'a1'))).toBe(false);
  });
});

describe('mergeSkills', () => {
  const agentsRoot = '/workspace/agents';

  it('顧問自己的在前，工具箱的在後並帶 root；沒有警告', () => {
    const own = { name: 'contract', description: '審合約', path: 'contract' };
    const r = mergeSkills(instance({ skills: [own], toolbox: [box('docx'), box('pdf')] }), agentsRoot);
    expect(r.skills).toEqual([
      own,
      { name: 'docx', description: 'docx 的說明', path: 'docx', root: toolboxDir(agentsRoot) },
      { name: 'pdf', description: 'pdf 的說明', path: 'pdf', root: toolboxDir(agentsRoot) },
    ]);
    expect(r.warnings).toEqual([]);
  });

  it('跟顧問自己的 skill 同名：保留自己的、略過工具箱的，警告一次', () => {
    const own = { name: 'docx', description: '顧問自己的 docx', path: 'my-docx' };
    const inst = instance({ skills: [own], toolbox: [box('docx'), box('pdf')] });
    const r = mergeSkills(inst, agentsRoot);
    expect(r.skills.filter((s) => s.name === 'docx')).toEqual([own]);
    expect(r.skills.map((s) => s.name)).toEqual(['docx', 'pdf']);
    expect(r.warnings).toEqual(['工具箱的 docx 跟顧問自己的 skill 同名，已略過']);
    // 不改寫顧問自己的清單（套件安裝只看顧問自己的 skill）
    expect(inst.skills).toEqual([own]);
  });

  it('範本勾了但工具箱已經沒有的：每個警告一次', () => {
    const r = mergeSkills(instance({ toolbox: [box('pdf')], toolboxMissing: ['gone', 'old'] }), agentsRoot);
    expect(r.skills.map((s) => s.name)).toEqual(['pdf']);
    expect(r.warnings).toEqual(['工具箱的 gone 已不存在，已略過', '工具箱的 old 已不存在，已略過']);
  });

  it('同步失敗的工具箱 skill 略過並警告', () => {
    const r = mergeSkills(instance({ toolbox: [box('docx'), box('pdf')] }), agentsRoot, new Set(['docx']));
    expect(r.skills.map((s) => s.name)).toEqual(['pdf']);
    expect(r.warnings).toEqual(['工具箱的 docx 同步失敗，已略過']);
  });

  it('顧問自己的 skill 資料裡帶 root 也不採用，一律從自己的 skills 資料夾讀', () => {
    const r = mergeSkills(instance({ skills: [{ name: 'a', description: '', path: 'a', root: '/workspace/skills/other' }] }), agentsRoot);
    expect(r.skills).toEqual([{ name: 'a', description: '', path: 'a' }]);
  });
});
