import { describe, expect, it } from 'vitest';
import type { Machine } from '@/lib/hosts/types';
import { HttpError } from '@/lib/http';
import { createProject, getProjectDetail } from '@/lib/services/projects';
import { getProjectTree } from '@/lib/services/files';
import { acceptInvitation, countMyInvitations, createOrg, invite, listMyInvitations } from '@/lib/services/orgs';
import { createTemplate, getTemplate, listMyOrgTemplates, publishTemplate } from '@/lib/services/templates';
import { createThread, getOwnThread, getThreadMessages, listMemories, listThreads } from '@/lib/services/threads';
import { probedDb, seedUser, testDb } from './helpers';

const db = testDb();
type U = { id: string; email: string };

/** 只算 fn 本身送出的請求 */
async function measure<T>(fn: (probed: ReturnType<typeof probedDb>['db']) => Promise<T>) {
  const probe = probedDb();
  const result = await fn(probe.db);
  return { result, rounds: probe.rounds(), requests: probe.requests() };
}

async function expect404(p: Promise<unknown>) {
  const e = await p.then(() => null, (err) => err);
  expect(e).toBeInstanceOf(HttpError);
  expect((e as HttpError).status).toBe(404);
}

async function ownedThread() {
  const owner = await seedUser(db);
  const project = await createProject(db, owner.id, 'p');
  const thread = await createThread(db, owner.id, project.id);
  return { owner, project, thread };
}

describe('擁有權檢查與資料查詢同時送出（一次來回）', () => {
  it('getProjectDetail', async () => {
    const { owner, project } = await ownedThread();
    const { result, rounds } = await measure((p) => getProjectDetail(p, owner.id, project.id));
    expect(result.threads).toHaveLength(1);
    expect(rounds).toBe(1);
    await expect404(getProjectDetail(db, (await seedUser(db)).id, project.id));
  });

  it('getProjectTree', async () => {
    const { owner, project } = await ownedThread();
    const { rounds } = await measure((p) => getProjectTree(p, owner.id, project.id));
    expect(rounds).toBe(1);
    await expect404(getProjectTree(db, (await seedUser(db)).id, project.id));
  });

  it('listThreads', async () => {
    const { owner, project, thread } = await ownedThread();
    const { result, rounds } = await measure((p) => listThreads(p, owner.id, project.id));
    expect(result.map((t) => t.id)).toEqual([thread.id]);
    expect(rounds).toBe(1);
    await expect404(listThreads(db, (await seedUser(db)).id, project.id));
  });

  it('listMemories', async () => {
    const { owner, project } = await ownedThread();
    const { result, rounds } = await measure((p) => listMemories(p, owner.id, project.id));
    expect(result).toEqual([]);
    expect(rounds).toBe(1);
    await expect404(listMemories(db, (await seedUser(db)).id, project.id));
  });

  it('getThreadMessages（沒有執行中的 run）', async () => {
    const { owner, thread } = await ownedThread();
    const { result, rounds } = await measure((p) => getThreadMessages(p, owner.id, thread.id));
    expect(result).toMatchObject({ messages: [], running: false });
    expect(rounds).toBe(1);
    await expect404(getThreadMessages(db, (await seedUser(db)).id, thread.id));
  });

  it('getThreadMessages（執行中，輪詢時）：機器資料跟訊息同一波查，不等訊息查完才查；通行證不進回應', async () => {
    const { owner, project, thread } = await ownedThread();
    await db.from('projects').update({
      host: 'e2b', sprite_status: 'ready', sprite_name: 'sbx-poll', sprite_url: 'https://8080-sbx-poll.e2b.app', host_token: 'tok-secret-poll',
    }).eq('id', project.id);
    await db.from('runs').insert({ thread_id: thread.id });
    const asked: Machine[] = [];
    const { result, rounds } = await measure((p) => getThreadMessages(p, owner.id, thread.id, async (m) => { asked.push(m); return 'active'; }));
    expect(result).toMatchObject({ running: true });
    expect(asked).toEqual([{ host: 'e2b', name: 'sbx-poll', url: 'https://8080-sbx-poll.e2b.app', token: 'tok-secret-poll' }]);
    expect(JSON.stringify(result)).not.toContain('tok-secret-poll');
    expect(rounds).toBe(1);
    const { project: own } = await getOwnThread(db, owner.id, thread.id);
    expect(own).not.toHaveProperty('host_token');
  });
});

describe('組織', () => {
  async function orgWithMember(): Promise<{ admin: U; member: U; orgId: string }> {
    const [admin, member] = await Promise.all([seedUser(db), seedUser(db)]);
    const orgId = (await createOrg(db, admin, { name: '測試組織' })).id;
    await invite(db, admin.id, orgId, member.email);
    const inv = (await listMyInvitations(db, member.email)).find((i) => i.org_id === orgId)!;
    await acceptInvitation(db, member, inv.id);
    return { admin, member, orgId };
  }

  async function publishedOrgTemplate(orgId: string, creatorId: string, name = '組織顧問', toolbox: string[] = []) {
    const t = await createTemplate(db, creatorId, {
      name, description: '內部', category: '金融', domain: '', system_prompt: '內部方法', mcp_servers: [], org_id: orgId, toolbox,
    });
    return publishTemplate(db, creatorId, t.id);
  }

  it('導覽列的待處理邀請數只送一個請求，不載入邀請清單', async () => {
    const [a, b, invitee] = await Promise.all([seedUser(db), seedUser(db), seedUser(db)]);
    for (const admin of [a, b]) {
      const orgId = (await createOrg(db, admin, { name: '邀請測試' })).id;
      await invite(db, admin.id, orgId, invitee.email);
    }
    const { result, requests } = await measure((p) => countMyInvitations(p, invitee.email));
    expect(result).toBe(2);
    expect(requests).toBe(1);
    expect(await countMyInvitations(db, (await seedUser(db)).email)).toBe(0);
  });

  it('組織範本：讀範本後，工具箱與成員身分同時查', async () => {
    const { admin, member, orgId } = await orgWithMember();
    // 有勾工具箱才會查工具箱（官方工具箱 docx 在正式資料庫裡）
    const t = await publishedOrgTemplate(orgId, admin.id, '組織顧問', ['docx']);
    const { result, rounds } = await measure((p) => getTemplate(p, t.id, member.id));
    expect(result.toolbox_skills.map((s) => s.name)).toEqual(['docx']);
    expect(rounds).toBe(2);
    await expect404(getTemplate(db, t.id, (await seedUser(db)).id));
  });

  it('市集的組織區塊：來回次數不隨組織數增加，只列已上架的、沒有範本的組織不列', async () => {
    const { admin, member, orgId } = await orgWithMember();
    const second = (await createOrg(db, admin, { name: '第二組織' })).id;
    await invite(db, admin.id, second, member.email);
    await acceptInvitation(db, member, (await listMyInvitations(db, member.email)).find((i) => i.org_id === second)!.id);
    const empty = (await createOrg(db, member, { name: '空組織' })).id;
    const t1 = await publishedOrgTemplate(orgId, admin.id, '一號');
    const t2 = await publishedOrgTemplate(second, admin.id, '二號');
    await createTemplate(db, admin.id, {
      name: '草稿', description: '', category: '', domain: '', system_prompt: 'p', mcp_servers: [], org_id: orgId,
    });

    const { result, requests } = await measure((p) => listMyOrgTemplates(p, member.id));
    expect(result.map((g) => [g.org.id, g.templates.map((t) => t.id)])).toEqual([[orgId, [t1.id]], [second, [t2.id]]]);
    expect(result.some((g) => g.org.id === empty)).toBe(false);
    // 我的組織一次、所有組織的範本一次（沒勾工具箱，不查工具箱）；逐組織查會是 1 + 3 × 2
    expect(requests).toBe(2);
  });
});
