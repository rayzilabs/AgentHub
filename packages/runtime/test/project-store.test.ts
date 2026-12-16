import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { groupSecrets, loadInstances, loadSecrets } from '../src/project-store';
import {
  removeSeededToolbox, runtimeDb, runtimeToken, seedManager, seedProject, seedTemplate, seedToolboxSkill, seedUser, testDb,
} from './helpers';

const db = testDb();

afterAll(() => removeSeededToolbox(db));

describe('project-store', () => {
  it('loadInstances 帶出範本創作者；loadSecrets 讀回 Vault 金鑰', async () => {
    const creatorId = await seedUser(db);
    const renterId = await seedUser(db);
    const templateId = await seedTemplate(db, creatorId, {
      name: '財務顧問',
      description: '估值專家',
      skills: [{ name: 'dcf', description: '估值', path: 'dcf' }],
      mcp_servers: [{ name: 'finmind', transport: 'stdio', command: 'npx', args: ['finmind-mcp'], required_secrets: [{ key: 'TOKEN' }] }],
    });
    const projectId = await seedProject(db, renterId);
    const { data: instanceId, error } = await db.rpc('hire_agent', {
      p_project_id: projectId,
      p_template_id: templateId,
      p_secrets: { finmind: { TOKEN: 't-1' } },
    });
    expect(error).toBeNull();

    const instances = await loadInstances(db, projectId);
    expect(instances).toHaveLength(1);
    expect(instances[0]).toMatchObject({
      id: instanceId,
      role: 'consultant',
      name: '財務顧問',
      description: '估值專家',
      template_id: templateId,
      creator_id: creatorId,
      skills: [{ name: 'dcf', description: '估值', path: 'dcf' }],
    });

    const secrets = await loadSecrets(db, projectId);
    expect(secrets).toEqual([{ instance_id: instanceId, mcp_name: 'finmind', key: 'TOKEN', value: 't-1' }]);
  });

  it('loadInstances 以 runtime 帳號即時讀範本勾選的工具箱；表裡沒有的名稱放進 toolboxMissing', async () => {
    const creatorId = await seedUser(db);
    const projectId = await seedProject(db, await seedUser(db));
    const box = await seedToolboxSkill(db);
    const other = await seedToolboxSkill(db);
    const missing = `test-${randomUUID()}`;
    const templateId = await seedTemplate(db, creatorId, { toolbox: [box.name, missing] });
    const { error } = await db.rpc('hire_agent', { p_project_id: projectId, p_template_id: templateId, p_secrets: {} });
    expect(error).toBeNull();
    await seedManager(db, projectId);
    const rdb = runtimeDb(await runtimeToken(db, projectId));

    const [consultant, manager] = await loadInstances(rdb, projectId);
    expect(consultant.toolbox).toEqual([box]);
    expect(consultant.toolboxMissing).toEqual([missing]);
    expect(manager).toMatchObject({ role: 'manager', toolbox: [], toolboxMissing: [] });

    // 租用之後才改範本的勾選，下一次讀就反映（沒有複製進 agent_instances）
    await db.from('agent_templates').update({ toolbox: [other.name] }).eq('id', templateId).throwOnError();
    const [after] = await loadInstances(rdb, projectId);
    expect(after.toolbox).toEqual([other]);
    expect(after.toolboxMissing).toEqual([]);
  });

  it('groupSecrets 只取指定 agent 的金鑰，依 MCP 名稱分組', () => {
    const rows = [
      { instance_id: 'a', mcp_name: 'm1', key: 'K1', value: 'v1' },
      { instance_id: 'a', mcp_name: 'm1', key: 'K2', value: 'v2' },
      { instance_id: 'a', mcp_name: 'm2', key: 'K3', value: 'v3' },
      { instance_id: 'b', mcp_name: 'm1', key: 'K1', value: 'other' },
    ];
    expect(groupSecrets(rows, 'a')).toEqual({ m1: { K1: 'v1', K2: 'v2' }, m2: { K3: 'v3' } });
  });
});
