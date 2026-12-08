import { describe, expect, it } from 'vitest';
import { createTemplate, listRecommendableTemplates, publishTemplate } from '@/lib/services/templates';
import { seedUser, testDb } from './helpers';

const db = testDb();

async function template(creatorId: string, fields: Record<string, unknown> = {}, publish = true) {
  const t = await createTemplate(db, creatorId, {
    name: '財務顧問', description: '財報分析', category: '財務', system_prompt: '你是會計師', mcp_servers: [], ...fields,
  });
  if (publish) await publishTemplate(db, creatorId, t.id);
  return t.id;
}

async function org(userId: string, email: string, name: string, member: boolean) {
  const { data, error } = await db.from('organizations').insert({ name, created_by: userId }).select('id').single();
  if (error) throw error;
  if (member) await db.from('org_members').insert({ org_id: data.id, user_id: userId, role: 'admin', email });
  return data.id as string;
}

describe('listRecommendableTemplates', () => {
  it('包含公開與自己組織的已上架顧問，不含別的組織', async () => {
    const user = await seedUser(db);
    const other = await seedUser(db);
    const mine = await org(user.id, user.email, '我的實驗室', true);
    const theirs = await org(other.id, other.email, '別人的實驗室', true);
    const a = await template(user.id);
    const b = await template(user.id);
    await db.from('agent_templates').update({ org_id: mine }).eq('id', b);
    const c = await template(other.id);
    await db.from('agent_templates').update({ org_id: theirs }).eq('id', c);

    const list = await listRecommendableTemplates(db, user.id, []);
    const ids = list.map((t) => t.id);
    expect(ids).toContain(a);
    expect(ids).toContain(b);
    expect(ids).not.toContain(c);
    expect(list.find((t) => t.id === b)?.org_name).toBe('我的實驗室');
    expect(list.find((t) => t.id === a)?.org_name).toBeNull();
  });

  it('不含草稿與待核准', async () => {
    const user = await seedUser(db);
    const mine = await org(user.id, user.email, '我的實驗室', true);
    const d = await template(user.id, {}, false);
    await db.from('agent_templates').update({ org_id: mine }).eq('id', d);
    const e = await template(user.id);
    await db.from('agent_templates').update({ org_id: mine, status: 'pending' }).eq('id', e);

    const ids = (await listRecommendableTemplates(db, user.id, [])).map((t) => t.id);
    expect(ids).not.toContain(d);
    expect(ids).not.toContain(e);
  });

  it('排除 excludeIds', async () => {
    const user = await seedUser(db);
    const a = await template(user.id);
    const ids = (await listRecommendableTemplates(db, user.id, [a])).map((t) => t.id);
    expect(ids).not.toContain(a);
  });

  it('沒有組織時只看得到公開的', async () => {
    const user = await seedUser(db);
    const other = await seedUser(db);
    const theirs = await org(other.id, other.email, '別人的實驗室', true);
    const a = await template(user.id);
    const c = await template(other.id);
    await db.from('agent_templates').update({ org_id: theirs }).eq('id', c);

    const ids = (await listRecommendableTemplates(db, user.id, [])).map((t) => t.id);
    expect(ids).toContain(a);
    expect(ids).not.toContain(c);
  });

  it('攤平需要的金鑰、不帶不公開欄位', async () => {
    const user = await seedUser(db);
    const a = await template(user.id, {
      mcp_servers: [{ name: 'crm', transport: 'http', url: 'https://x', required_secrets: [{ key: 'TOKEN', description: 'CRM 金鑰' }] }],
    });

    const hit = (await listRecommendableTemplates(db, user.id, [])).find((t) => t.id === a)!;
    expect(hit.required_secrets).toEqual([{ server: 'crm', key: 'TOKEN', description: 'CRM 金鑰' }]);
    expect(hit).not.toHaveProperty('system_prompt');
    expect(hit).not.toHaveProperty('mcp_servers');
  });
});
