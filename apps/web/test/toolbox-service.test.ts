import { randomUUID } from 'node:crypto';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpError } from '@/lib/http';
import { TemplateInputSchema, TemplatePatchSchema } from '@/lib/schemas';
import {
  createSkillsUploadUrl, createTemplate, getTemplate, listPublishedTemplates, publishTemplate, updateTemplate,
} from '@/lib/services/templates';
import { listToolbox } from '@/lib/services/toolbox';
import { seedUser, testDb } from './helpers';

const db = testDb();
const nameA = `test-${randomUUID()}`;
const nameB = `test-${randomUUID()}`;
const entry = (name: string, title: string) => ({
  name, title, summary: `${title}的簡介`, zip_path: `toolbox/${name}/x.zip`,
  skills: [{ name, description: title, path: name }],
});

async function expectStatus(p: Promise<unknown>, status: number, message?: string) {
  const e = await p.then(() => { throw new Error('應該失敗'); }, (err) => err);
  expect(e).toBeInstanceOf(HttpError);
  expect((e as HttpError).status).toBe(status);
  if (message) expect((e as HttpError).message).toBe(message);
}

const base = { description: '', category: '', domain: '' as const, system_prompt: 'p', mcp_servers: [], toolbox: [] as string[] };

beforeAll(async () => {
  const { error } = await db.from('toolbox_skills').insert([entry(nameA, '工具 A'), entry(nameB, '工具 B')]);
  if (error) throw error;
});

afterAll(async () => {
  await db.from('toolbox_skills').delete().in('name', [nameA, nameB]);
});

describe('toolbox service', () => {
  it('listToolbox 依名稱排序、只有名稱標題簡介', async () => {
    const list = await listToolbox(db);
    const mine = list.filter((t) => t.name === nameA || t.name === nameB);
    expect(mine).toEqual([...mine].sort((a, b) => a.name.localeCompare(b.name)));
    expect(mine.find((t) => t.name === nameA)).toEqual({ name: nameA, title: '工具 A', summary: '工具 A的簡介' });
  });

  it('勾選後 getTemplate 帶出 toolbox 與 toolbox_skills', async () => {
    const creator = await seedUser(db);
    const t = await createTemplate(db, creator.id, { ...base, name: 'x' });
    await updateTemplate(db, creator.id, t.id, { toolbox: [nameA] });
    const got = await getTemplate(db, t.id, creator.id);
    expect(got.toolbox).toEqual([nameA]);
    expect(got.toolbox_skills[0].title).toBe('工具 A');
  });

  it('勾選不存在的名稱：400', async () => {
    const creator = await seedUser(db);
    const t = await createTemplate(db, creator.id, { ...base, name: 'x' });
    await expectStatus(updateTemplate(db, creator.id, t.id, { toolbox: ['nope-xyz'] }), 400, '找不到工具箱 skill「nope-xyz」');
    await expectStatus(createTemplate(db, creator.id, { ...base, name: 'y', toolbox: ['nope-xyz'] }), 400, '找不到工具箱 skill「nope-xyz」');
  });

  it('跟自己上傳的 skill 同名：先上傳再勾選、先勾選再上傳都是 400', async () => {
    const dupName = `test-${randomUUID()}`;
    const { error } = await db.from('toolbox_skills').insert(entry(dupName, '同名'));
    if (error) throw error;
    try {
      const msg = `工具箱的「${dupName}」跟你上傳的 skill 同名，請改掉自己 skill 的名稱，或取消勾選工具箱的 ${dupName}`;
      const zip = zipSync({ [`${dupName}/SKILL.md`]: strToU8(`---\nname: ${dupName}\ndescription: 自己的\n---\n`) });
      const upload = async (id: string, userId: string) => {
        const { signedUrl } = await createSkillsUploadUrl(db, userId, id);
        const res = await fetch(signedUrl, { method: 'PUT', body: new Blob([zip as BlobPart]), headers: { 'content-type': 'application/zip', 'x-upsert': 'true' } });
        expect(res.ok).toBe(true);
      };
      const creator = await seedUser(db);

      const t1 = await createTemplate(db, creator.id, { ...base, name: 'a' });
      await upload(t1.id, creator.id);
      await updateTemplate(db, creator.id, t1.id, { process_upload: true });
      await expectStatus(updateTemplate(db, creator.id, t1.id, { toolbox: [dupName] }), 400, msg);

      const t2 = await createTemplate(db, creator.id, { ...base, name: 'b' });
      await updateTemplate(db, creator.id, t2.id, { toolbox: [dupName] });
      await upload(t2.id, creator.id);
      await expectStatus(updateTemplate(db, creator.id, t2.id, { process_upload: true }), 400, msg);
    } finally {
      await db.from('toolbox_skills').delete().eq('name', dupName);
    }
  });

  it('重複或超過 4 個：schema 擋下', () => {
    expect(TemplatePatchSchema.safeParse({ toolbox: ['a', 'a'] }).success).toBe(false);
    expect(TemplatePatchSchema.safeParse({ toolbox: ['a', 'b', 'c', 'd', 'e'] }).success).toBe(false);
    expect(TemplatePatchSchema.safeParse({ toolbox: ['a', 'b', 'c', 'd'] }).success).toBe(true);
    expect(TemplateInputSchema.parse({ name: 'x' }).toolbox).toEqual([]);
  });

  it('公開檢視看得到 toolbox_skills（只有名稱標題簡介），看不到 system_prompt 與 skills_zip_path', async () => {
    const creator = await seedUser(db);
    const other = await seedUser(db);
    const t = await createTemplate(db, creator.id, { ...base, name: 'pub', toolbox: [nameA, nameB] });
    await publishTemplate(db, creator.id, t.id);
    const listed = (await listPublishedTemplates(db)).find((x) => x.id === t.id)!;
    for (const view of [listed, await getTemplate(db, t.id, other.id), await getTemplate(db, t.id, null)]) {
      expect(view).not.toHaveProperty('system_prompt');
      expect(view).not.toHaveProperty('skills_zip_path');
      expect(view.toolbox).toEqual([nameA, nameB]);
      expect(view.toolbox_skills).toEqual([
        { name: nameA, title: '工具 A', summary: '工具 A的簡介' },
        { name: nameB, title: '工具 B', summary: '工具 B的簡介' },
      ]);
    }
  });

  it('工具箱 skill 之後被移除：讀取時略過、不報錯', async () => {
    const goneName = `test-${randomUUID()}`;
    await db.from('toolbox_skills').insert(entry(goneName, '會消失'));
    const creator = await seedUser(db);
    const t = await createTemplate(db, creator.id, { ...base, name: 'g', toolbox: [goneName] });
    await db.from('toolbox_skills').delete().eq('name', goneName);
    const got = await getTemplate(db, t.id, creator.id);
    expect(got.toolbox).toEqual([goneName]);
    expect(got.toolbox_skills).toEqual([]);
  });

  it('工具箱項目被移除後，範本其他欄位與重新上傳 skill 仍可存檔', async () => {
    const goneName = `test-${randomUUID()}`;
    await db.from('toolbox_skills').insert(entry(goneName, '會消失'));
    const creator = await seedUser(db);
    const t = await createTemplate(db, creator.id, { ...base, name: 'g', toolbox: [goneName] });
    await db.from('toolbox_skills').delete().eq('name', goneName);
    expect((await updateTemplate(db, creator.id, t.id, { name: '改名' })).name).toBe('改名');

    const zip = zipSync({ 'review/SKILL.md': strToU8('---\nname: review\ndescription: 審\n---\n') });
    const { signedUrl } = await createSkillsUploadUrl(db, creator.id, t.id);
    const res = await fetch(signedUrl, { method: 'PUT', body: new Blob([zip as BlobPart]), headers: { 'content-type': 'application/zip', 'x-upsert': 'true' } });
    expect(res.ok).toBe(true);
    expect((await updateTemplate(db, creator.id, t.id, { process_upload: true })).skills[0].name).toBe('review');
    await expectStatus(updateTemplate(db, creator.id, t.id, { toolbox: [goneName] }), 400, `找不到工具箱 skill「${goneName}」`);
  });
});
