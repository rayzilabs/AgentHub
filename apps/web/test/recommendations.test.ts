import { createClient } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as cronGET } from '@/app/api/cron/routing-gaps/route';
import { POST } from '@/app/api/projects/[id]/recommendations/route';
import type { AskRecommender, ModelPicks } from '@/lib/recommend-model';
import { createProject, hireAgent } from '@/lib/services/projects';
import { RECOMMEND_FAILED, purgeRoutingGaps, recommendAdvisors } from '@/lib/services/recommendations';
import { createTemplate, listRecommendableTemplates, publishTemplate } from '@/lib/services/templates';
import { seedUser, testDb } from './helpers';

const control = vi.hoisted(() => ({ forceEmpty: false }));

vi.mock('@/lib/services/templates', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/services/templates')>();
  return { ...real, listRecommendableTemplates: (...args: Parameters<typeof real.listRecommendableTemplates>) => (control.forceEmpty ? Promise.resolve([]) : real.listRecommendableTemplates(...args)) };
});

vi.mock('@/lib/recommend-model', () => ({
  createRecommender: () => async () => { throw new Error('不該呼叫模型'); },
}));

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

describe('recommendAdvisors', () => {
  const created: string[] = [];
  afterEach(async () => {
    control.forceEmpty = false;
    if (created.length) await db.from('routing_gaps').delete().in('summary', created.splice(0));
  });

  function fakeAsk(make: (catalog: { ref: string; name: string; category: string; description: string }[]) => ModelPicks) {
    const calls: Parameters<AskRecommender>[0][] = [];
    const ask: AskRecommender = async (input) => { calls.push(input); return make(input.catalog); };
    return { ask, calls };
  }

  async function setup(n = 1) {
    const user = await seedUser(db);
    const project = await createProject(db, user.id, 'p');
    const tag = crypto.randomUUID();
    const ids: string[] = [];
    for (let i = 0; i < n; i++) ids.push(await template(user.id, { name: `顧問-${tag}-${i}`, description: `說明-${tag}-${i}`, system_prompt: `SECRET-${tag}-${i}` }));
    return { user, project, ids, tag };
  }

  it('非擁有者回 404', async () => {
    const owner = await seedUser(db);
    const other = await seedUser(db);
    const project = await createProject(db, owner.id, 'p');
    const { ask } = fakeAsk(() => ({ picks: [], uncovered: '' }));
    await expect(recommendAdvisors(db, other.id, project.id, '問題', ask)).rejects.toMatchObject({ status: 404, message: '找不到這個專案' });
  });

  it('送給模型的只有公開欄位', async () => {
    const { user, project, ids, tag } = await setup(2);
    const { ask, calls } = fakeAsk(() => ({ picks: [], uncovered: '' }));
    await recommendAdvisors(db, user.id, project.id, '問題', ask);
    const { catalog } = calls[0];
    for (const c of catalog) expect(Object.keys(c).sort()).toEqual(['category', 'description', 'name', 'ref']);
    expect(catalog.map((c) => c.ref).slice(0, 2)).toEqual(['a1', 'a2']);
    const json = JSON.stringify(catalog);
    expect(json).not.toContain(ids[0]);
    expect(json).not.toContain(`SECRET-${tag}`);
  });

  it('把 ref 對回顧問', async () => {
    const user = await seedUser(db);
    const project = await createProject(db, user.id, 'p');
    const a = await template(user.id, { name: '對回測試', mcp_servers: [{ name: 'crm', transport: 'http', url: 'https://x', required_secrets: [{ key: 'TOKEN' }] }] });
    const { ask } = fakeAsk((cat) => ({ picks: [{ ref: cat.find((c) => c.name === '對回測試')!.ref, reason: 'r' }], uncovered: '' }));
    const out = await recommendAdvisors(db, user.id, project.id, '問題', ask);
    const hit = out.picks.find((p) => p.id === a)!;
    expect(hit.reason).toBe('r');
    expect(hit.required_secrets).toEqual([{ server: 'crm', key: 'TOKEN' }]);
    expect(hit).toHaveProperty('org_name');
  });

  it('不認得的 ref、重複的 ref、超過 4 位', async () => {
    const { user, project, ids, tag } = await setup(5);
    const ref = (catalog: { ref: string; name: string }[], i: number) => catalog.find((c) => c.name === `顧問-${tag}-${i}`)!.ref;
    const { ask } = fakeAsk((cat) => {
      const [A, B, C, D, E] = [0, 1, 2, 3, 4].map((i) => ref(cat, i));
      return { picks: ['zz', A, A, B, C, D, E].map((r) => ({ ref: r, reason: 'x' })), uncovered: '' };
    });
    const out = await recommendAdvisors(db, user.id, project.id, '問題', ask);
    expect(out.picks.map((p) => p.id)).toEqual([ids[0], ids[1], ids[2], ids[3]]);
  });

  it('排除專案已有的顧問', async () => {
    const { user, project, ids, tag } = await setup(2);
    await hireAgent(db, user.id, project.id, ids[0], {});
    const { ask, calls } = fakeAsk(() => ({ picks: [], uncovered: '' }));
    await recommendAdvisors(db, user.id, project.id, '問題', ask);
    const names = calls[0].catalog.map((c) => c.name);
    expect(names).not.toContain(`顧問-${tag}-0`);
    expect(names).toContain(`顧問-${tag}-1`);
  });

  it('沒有候選時不呼叫模型', async () => {
    const user = await seedUser(db);
    const project = await createProject(db, user.id, 'p');
    control.forceEmpty = true;
    const { ask, calls } = fakeAsk(() => ({ picks: [], uncovered: '' }));
    expect(await recommendAdvisors(db, user.id, project.id, '問題', ask)).toEqual({ picks: [], uncovered: '' });
    expect(calls).toHaveLength(0);
  });

  it('模型失敗回 503', async () => {
    const { user, project } = await setup();
    const ask: AskRecommender = async () => { throw new Error('boom'); };
    await expect(recommendAdvisors(db, user.id, project.id, '問題', ask)).rejects.toMatchObject({ status: 503, message: RECOMMEND_FAILED });
  });

  it('uncovered 寫進 routing_gaps', async () => {
    const { user, project } = await setup();
    const summary = `測試缺口-${crypto.randomUUID()}`;
    created.push(summary);
    const { ask } = fakeAsk(() => ({ picks: [], uncovered: summary }));
    const out = await recommendAdvisors(db, user.id, project.id, '問題', ask);
    expect(out.uncovered).toBe(summary);
    const { data } = await db.from('routing_gaps').select('*').eq('summary', summary);
    expect(data).toHaveLength(1);
    expect(Object.keys(data![0]).sort()).toEqual(['created_at', 'id', 'summary']);
  });

  it('uncovered 空白不寫', async () => {
    const { user, project } = await setup();
    const before = (await db.from('routing_gaps').select('id', { count: 'exact', head: true })).count;
    const { ask } = fakeAsk(() => ({ picks: [], uncovered: '  ' }));
    const out = await recommendAdvisors(db, user.id, project.id, '問題', ask);
    expect(out.uncovered).toBe('');
    const after = (await db.from('routing_gaps').select('id', { count: 'exact', head: true })).count;
    expect(after).toBe(before);
  });

  it('uncovered 超過 300 字截斷', async () => {
    const { user, project } = await setup();
    const long = `${crypto.randomUUID()}${'缺'.repeat(350)}`.slice(0, 350);
    created.push(long.slice(0, 300));
    const { ask } = fakeAsk(() => ({ picks: [], uncovered: long }));
    const out = await recommendAdvisors(db, user.id, project.id, '問題', ask);
    expect(out.uncovered).toBe(long);
    const { data } = await db.from('routing_gaps').select('summary').eq('summary', long.slice(0, 300));
    expect(data).toHaveLength(1);
  });
});

describe('POST /api/projects/:id/recommendations', () => {
  async function post(body: unknown) {
    const user = await seedUser(db);
    const project = await createProject(db, user.id, 'p');
    const auth = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    const { data } = await auth.auth.signInWithPassword({ email: user.email, password: user.password });
    return POST(
      new Request(`https://p.test/api/projects/${project.id}/recommendations`, {
        method: 'POST',
        headers: { authorization: `Bearer ${data.session!.access_token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: project.id }) },
    );
  }

  it('problem 只有空白回 400', async () => {
    const res = await post({ problem: '   ' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('請描述想處理的問題');
  });

  it('problem 超過 500 字回 400', async () => {
    const res = await post({ problem: 'a'.repeat(501) });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('問題描述最多 500 字');
  });

  it('problem 不是字串回 400', async () => {
    const res = await post({ problem: 123 });
    expect(res.status).toBe(400);
  });
});

describe('purgeRoutingGaps', () => {
  it('只刪 180 天前的列', async () => {
    const day = 86_400_000;
    const tag = crypto.randomUUID();
    const old = `舊-${tag}`;
    const fresh = `新-${tag}`;
    await db.from('routing_gaps').insert([
      { summary: old, created_at: new Date(Date.now() - 181 * day).toISOString() },
      { summary: fresh, created_at: new Date(Date.now() - 179 * day).toISOString() },
    ]);
    try {
      expect(await purgeRoutingGaps(db)).toBeGreaterThanOrEqual(1);
      const { data } = await db.from('routing_gaps').select('summary').in('summary', [old, fresh]);
      expect(data?.map((r) => r.summary)).toEqual([fresh]);
    } finally {
      await db.from('routing_gaps').delete().in('summary', [old, fresh]);
    }
  });
});

describe('GET /api/cron/routing-gaps', () => {
  afterEach(() => vi.unstubAllEnvs());
  const call = (auth?: string) => cronGET(new Request('https://p.test/api/cron/routing-gaps', { headers: auth ? { authorization: auth } : {} }), {});

  it('沒帶密鑰回 401', async () => {
    vi.stubEnv('CRON_SECRET', 'secret');
    expect((await call()).status).toBe(401);
  });

  it('密鑰不符回 401', async () => {
    vi.stubEnv('CRON_SECRET', 'secret');
    expect((await call('Bearer wrong')).status).toBe(401);
  });

  it('沒設定 CRON_SECRET 回 503', async () => {
    vi.stubEnv('CRON_SECRET', '');
    expect((await call('Bearer x')).status).toBe(503);
  });

  it('密鑰正確回 200 與刪除筆數', async () => {
    vi.stubEnv('CRON_SECRET', 'secret');
    const res = await call('Bearer secret');
    expect(res.status).toBe(200);
    expect(typeof (await res.json()).deleted).toBe('number');
  });
});
