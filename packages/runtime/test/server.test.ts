import { randomUUID } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { activeRuns } from '../src/active-runs';
import { createApp } from '../src/server';
import { skillsDir, toolboxDir } from '../src/sync';
import type { Db } from '../src/db';
import {
  removeSeededToolbox, seedConsultant, seedManager, seedProject, seedTemplate, seedThread, seedToolboxSkill, seedUser, testConfig, testDb,
  tmpRoots, uploadSkillsZip, waitFor, type ConsultantFields,
} from './helpers';
import {
  emptyTurn, errorAfterTextTurn, failingModel, hangAfterTextTurn, hangingModel, mockModel, promptText, steppedModel, textTurn, toolTurn,
} from './mock-model';
import type { LanguageModel } from 'ai';

const db = testDb();

afterAll(() => removeSeededToolbox(db));

async function seedEnv(fields: ConsultantFields = {}) {
  const creatorId = await seedUser(db);
  const ownerId = await seedUser(db);
  const templateId = await seedTemplate(db, creatorId);
  const projectId = await seedProject(db, ownerId);
  const threadId = await seedThread(db, projectId);
  const consultantId = await seedConsultant(db, projectId, { template_id: templateId, ...fields });
  const roots = await tmpRoots();
  return { creatorId, templateId, projectId, threadId, consultantId, roots, config: testConfig(projectId, roots) };
}

function post(app: ReturnType<typeof createApp>, body: unknown, headers: Record<string, string> = {}) {
  return app.request('/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-agenthub-db-token': 'test', 'x-agenthub-token': 'pt', ...headers },
    body: JSON.stringify(body),
  });
}

async function waitForRunDone(db: Db, threadId: string) {
  return waitFor(async () => {
    const { data } = await db.from('runs').select('*').eq('thread_id', threadId).neq('status', 'running')
      .order('started_at', { ascending: false }).limit(1);
    return data?.[0];
  });
}

async function messagesOf(threadId: string) {
  const { data } = await db.from('messages').select('*').eq('thread_id', threadId).order('created_at');
  return data!;
}

function app(env: Awaited<ReturnType<typeof seedEnv>>, model: LanguageModel, runTimeoutMs?: number, progressIntervalMs?: number) {
  return createApp({ openDb: () => db, modelFor: () => model, config: env.config, runTimeoutMs, progressIntervalMs });
}

describe('GET /health', () => {
  it('回傳專案 id', async () => {
    const env = await seedEnv();
    const res = await app(env, mockModel()).request('/health');
    expect(await res.json()).toEqual({ ok: true, project_id: env.projectId });
  });
});

describe('GET /runs/:id', () => {
  it('在跑時 active=true，結束後 active=false', async () => {
    const env = await seedEnv();
    const a = app(env, hangingModel(), 1_000);
    const res = await post(a, { thread_id: env.threadId, text: '問題' });
    const run = await waitFor(async () => (await db.from('runs').select('id').eq('thread_id', env.threadId).maybeSingle()).data ?? undefined);
    const ask = () => a.request(`/runs/${run.id}`, { headers: { 'x-agenthub-db-token': 'db-token' } });
    expect(await (await ask()).json()).toEqual({ active: true });
    await res.text();
    await waitForRunDone(db, env.threadId);
    expect(await (await ask()).json()).toEqual({ active: false });
  });

  it('沒有通行證或查不到這個 run 回 401', async () => {
    const env = await seedEnv();
    const a = app(env, mockModel(textTurn('好')));
    expect((await a.request(`/runs/${randomUUID()}`)).status).toBe(401);
    expect((await a.request(`/runs/${randomUUID()}`, { headers: { 'x-agenthub-db-token': 't' } })).status).toBe(401);
  });
});

const stopRun = (a: ReturnType<typeof createApp>, runId: string, headers: Record<string, string> = { 'x-agenthub-db-token': 'db-token' }) =>
  a.request(`/runs/${runId}/stop`, { method: 'POST', headers });

const runIdOf = (threadId: string) =>
  waitFor(async () => (await db.from('runs').select('id').eq('thread_id', threadId).maybeSingle()).data?.id as string | undefined);

const queueMessage = (threadId: string, text: string) => db.from('queued_messages').insert({ thread_id: threadId, text }).throwOnError();

describe('排隊訊息進入步驟', () => {
  const NOTE = '使用者在你工作途中補充：\\n也看第 7 條';

  it('第二步之前排隊的訊息，出現在第二步與第三步的 prompt', async () => {
    const env = await seedEnv();
    const model = steppedModel(
      [toolTurn('write_file', { path: 'a.md', content: 'a' }, 'call-1'), toolTurn('write_file', { path: 'b.md', content: 'b' }, 'call-2'), textTurn('完成')],
      { 0: () => queueMessage(env.threadId, '也看第 7 條') },
    );
    const res = await post(app(env, model), { thread_id: env.threadId, text: '問題' });
    await res.text();
    expect(await waitForRunDone(db, env.threadId)).toMatchObject({ status: 'succeeded' });

    expect(promptText(model, 0)).not.toContain('第 7 條');
    expect(promptText(model, 1)).toContain(NOTE);
    expect(promptText(model, 2).split(NOTE)).toHaveLength(2);
    expect((await db.from('queued_messages').select('id').eq('thread_id', env.threadId)).data).toEqual([]);
  });

  it('final 的 ui_message 有 data-interjection，位置在第一步工具之後；interjection 列存原文', async () => {
    const env = await seedEnv();
    const model = steppedModel(
      [toolTurn('write_file', { path: 'a.md', content: 'a' }, 'call-1'), textTurn('完成')],
      { 0: () => queueMessage(env.threadId, '也看第 7 條') },
    );
    const res = await post(app(env, model), { thread_id: env.threadId, text: '問題' });
    await res.text();
    await waitForRunDone(db, env.threadId);

    const msgs = await messagesOf(env.threadId);
    const types: string[] = msgs.find((m) => m.kind === 'final').ui_message.parts.map((p: { type: string }) => p.type);
    expect(types.indexOf('tool-write_file')).toBeLessThan(types.indexOf('data-interjection'));
    expect(types.indexOf('data-interjection')).toBeLessThan(types.indexOf('text'));
    expect(msgs.find((m) => m.kind === 'interjection')).toMatchObject({ content: '也看第 7 條' });
  });

  it('第一步模型就失敗：已取走的排隊訊息留在 final，不會從畫面消失', async () => {
    const env = await seedEnv();
    await queueMessage(env.threadId, '也看第 7 條');
    const res = await post(app(env, failingModel('配額用完')), { thread_id: env.threadId, text: '問題' });
    await res.text();
    expect(await waitForRunDone(db, env.threadId)).toMatchObject({ status: 'failed' });

    const final = (await messagesOf(env.threadId)).find((m) => m.kind === 'final');
    expect(final.ui_message.parts).toMatchObject([{ type: 'data-interjection', data: { text: '也看第 7 條' } }]);
  });

  it('多顧問：顧問看不到排隊訊息，主管下一步才看到', async () => {
    const env = await seedEnv({ name: '法務顧問' });
    await seedConsultant(db, env.projectId, { name: '工程顧問' });
    await seedManager(db, env.projectId);
    const model = steppedModel(
      [
        toolTurn('assign_task', { consultant_id: env.consultantId, task: '審查' }),
        toolTurn('write_file', { path: 'a.md', content: 'a' }, 'call-c1'),
        textTurn('法務意見'),
        textTurn('總結'),
      ],
      { 1: () => queueMessage(env.threadId, '也看第 7 條') },
    );
    const res = await post(app(env, model), { thread_id: env.threadId, text: '問題' });
    await res.text();
    await waitForRunDone(db, env.threadId);

    expect(promptText(model, 2)).not.toContain('第 7 條');
    expect(promptText(model, 3)).toContain(NOTE);
  });
});

describe('排隊訊息接續下一輪', () => {
  const queuedTexts = async (threadId: string) =>
    (await db.from('queued_messages').select('text').eq('thread_id', threadId).order('created_at')).data!.map((r) => r.text);
  const queueApp = (env: Awaited<ReturnType<typeof seedEnv>>, model: LanguageModel, fetchImpl: typeof fetch, stopGraceMs?: number) =>
    createApp({ openDb: () => db, modelFor: () => model, config: env.config, fetchImpl, stopGraceMs });
  const fakeFetch = () => vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }));

  it('沒有 text：取走全部排隊訊息，以空行合併成這輪的使用者訊息', async () => {
    const env = await seedEnv();
    await db.from('queued_messages').insert([
      { thread_id: env.threadId, text: '第一則', created_at: '2026-11-05T10:00:00Z' },
      { thread_id: env.threadId, text: '第二則', created_at: '2026-11-05T10:00:01Z' },
    ]).throwOnError();
    const model = mockModel(textTurn('收到'));
    const res = await post(app(env, model), { thread_id: env.threadId });
    expect(res.status).toBe(200);
    await res.text();
    await waitForRunDone(db, env.threadId);

    const msgs = await messagesOf(env.threadId);
    expect(msgs.map((m) => m.kind)).toEqual(['user', 'final']);
    expect(msgs[0].content).toBe('第一則\n\n第二則');
    expect(msgs[0].ui_message.parts).toEqual([{ type: 'text', text: '第一則\n\n第二則' }]);
    expect(promptText(model, 0)).toContain('第一則\\n\\n第二則');
    expect(await queuedTexts(env.threadId)).toEqual([]);
  });

  it('沒有 text 也沒有排隊：回 204，run 為 succeeded，不插入訊息', async () => {
    const env = await seedEnv();
    const model = mockModel(textTurn('不該出現'));
    const res = await post(app(env, model), { thread_id: env.threadId });

    expect(res.status).toBe(204);
    expect(await waitForRunDone(db, env.threadId)).toMatchObject({ status: 'succeeded', error: null });
    expect(await messagesOf(env.threadId)).toEqual([]);
    expect(model.doStreamCalls).toHaveLength(0);
  });

  it('已有 run 在跑：回 409，排隊訊息保留', async () => {
    const env = await seedEnv();
    const model = hangingModel();
    const a = app(env, model, 1_000);
    const first = await post(a, { thread_id: env.threadId, text: '問題' });
    await waitFor(async () => (model.doStreamCalls.length > 0 ? true : undefined));
    await queueMessage(env.threadId, '補充');

    const second = await post(a, { thread_id: env.threadId });
    expect(second.status).toBe(409);
    expect(await queuedTexts(env.threadId)).toEqual(['補充']);
    await first.text();
    await waitForRunDone(db, env.threadId);
  });

  it('正常結束且有排隊：呼叫 continue，帶專案通行證', async () => {
    const env = await seedEnv();
    const fetchImpl = fakeFetch();
    const model = steppedModel([textTurn('完成')], { 0: () => queueMessage(env.threadId, '來不及讀到') });
    const res = await post(queueApp(env, model, fetchImpl), { thread_id: env.threadId, text: '問題' });
    await res.text();

    expect(await waitForRunDone(db, env.threadId)).toMatchObject({ status: 'succeeded' });
    await waitFor(async () => (fetchImpl.mock.calls.length > 0 ? true : undefined));
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`${env.config.PLATFORM_URL}/api/runtime/threads/${env.threadId}/continue`);
    expect(init).toMatchObject({ method: 'POST', headers: { authorization: 'Bearer pt' } });
    expect(await queuedTexts(env.threadId)).toEqual(['來不及讀到']);
  });

  it('E2B：run 開始就請平台延長沙盒（POST keepalive，帶專案通行證），不找 Sprite 的 Tasks API', async () => {
    const env = await seedEnv();
    const fetchImpl = fakeFetch();
    const a = createApp({ openDb: () => db, modelFor: () => mockModel(textTurn('好')), config: { ...env.config, RUNTIME_HOST: 'e2b' }, fetchImpl });
    await (await post(a, { thread_id: env.threadId, text: '問題' })).text();
    await waitForRunDone(db, env.threadId);

    const keepalive = fetchImpl.mock.calls.filter(([url]) => String(url).endsWith('/api/runtime/keepalive'));
    expect(keepalive.length).toBeGreaterThan(0);
    expect(keepalive[0][0]).toBe(`${env.config.PLATFORM_URL}/api/runtime/keepalive`);
    expect(keepalive[0][1]).toMatchObject({ method: 'POST', headers: { authorization: 'Bearer pt' } });
  });

  it('continue 在取消 keepalive 登記之前送出：取消登記後 Sprite 會休眠，請求就送不出去', async () => {
    const env = await seedEnv();
    const events: string[] = [];
    const sock = process.platform === 'win32'
      ? `\\\\.\\pipe\\ka-${randomUUID()}`
      : path.join(env.roots.agentsRoot, '..', `ka-${randomUUID()}.sock`);
    const tasks = createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        if (req.method === 'DELETE') events.push('keepalive-released');
        res.statusCode = req.method === 'DELETE' ? 204 : 200;
        res.end();
      });
    });
    await new Promise<void>((resolve) => tasks.listen(sock, resolve));
    try {
      const fetchImpl = vi.fn<typeof fetch>(async () => {
        events.push('continue');
        return new Response(null, { status: 200 });
      });
      const model = steppedModel([textTurn('完成')], { 0: () => queueMessage(env.threadId, '補充') });
      const a = createApp({ openDb: () => db, modelFor: () => model, config: { ...env.config, SPRITE_API_SOCK: sock }, fetchImpl });
      await (await post(a, { thread_id: env.threadId, text: '問題' })).text();

      await waitFor(async () => (events.includes('keepalive-released') ? true : undefined));
      expect(events).toEqual(['continue', 'keepalive-released']);
    } finally {
      tasks.closeAllConnections();
      await new Promise<void>((resolve) => tasks.close(() => resolve()));
    }
  });

  it('keepalive 登記與載入對話同時進行：登記還沒回應，使用者訊息就已寫入', async () => {
    const env = await seedEnv();
    const sock = process.platform === 'win32'
      ? `\\\\.\\pipe\\ka-${randomUUID()}`
      : path.join(env.roots.agentsRoot, '..', `ka-${randomUUID()}.sock`);
    let seenWhileRegistering = false;
    const tasks = createServer((req, res) => {
      req.resume();
      req.on('end', async () => {
        if (req.method === 'PUT' && !seenWhileRegistering) {
          // 登記先不回應（比登記的逾時短），看這段時間裡使用者訊息有沒有寫進去
          const deadline = Date.now() + 3_000;
          while (Date.now() < deadline) {
            if ((await messagesOf(env.threadId)).some((m) => m.kind === 'user')) {
              seenWhileRegistering = true;
              break;
            }
            await new Promise((r) => setTimeout(r, 100));
          }
        }
        res.statusCode = req.method === 'DELETE' ? 204 : 200;
        res.end();
      });
    });
    await new Promise<void>((resolve) => tasks.listen(sock, resolve));
    try {
      const a = createApp({ openDb: () => db, modelFor: () => mockModel(textTurn('完成')), config: { ...env.config, SPRITE_API_SOCK: sock } });
      await (await post(a, { thread_id: env.threadId, text: '問題' })).text();
      expect(await waitForRunDone(db, env.threadId)).toMatchObject({ status: 'succeeded' });
      expect(seenWhileRegistering).toBe(true);
    } finally {
      tasks.closeAllConnections();
      await new Promise<void>((resolve) => tasks.close(() => resolve()));
    }
  });

  it('正常結束且沒有排隊：不呼叫 continue', async () => {
    const env = await seedEnv();
    const fetchImpl = fakeFetch();
    const a = queueApp(env, mockModel(textTurn('完成')), fetchImpl);
    await (await post(a, { thread_id: env.threadId, text: '問題' })).text();
    await waitForRunDone(db, env.threadId);
    await waitFor(async () => (activeRuns.size === 0 ? true : undefined));
    await new Promise((r) => setTimeout(r, 300));
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('使用者停止：不呼叫 continue，排隊訊息保留', async () => {
    const env = await seedEnv();
    const fetchImpl = fakeFetch();
    const model = hangingModel();
    const a = queueApp(env, model, fetchImpl, 50);
    const res = await post(a, { thread_id: env.threadId, text: '問題' });
    const runId = await runIdOf(env.threadId);
    await waitFor(async () => (model.doStreamCalls.length > 0 ? true : undefined));
    await queueMessage(env.threadId, '補充');
    await stopRun(a, runId);
    await res.text();

    expect(await waitForRunDone(db, env.threadId)).toMatchObject({ status: 'cancelled' });
    await new Promise((r) => setTimeout(r, 300));
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await queuedTexts(env.threadId)).toEqual(['補充']);
  });

  it('收尾時才按停止：這輪仍算完成，但不接續排隊訊息', async () => {
    const env = await seedEnv();
    const fetchImpl = fakeFetch();
    let armed = false;
    // finishRun 是模型呼叫之後第一次碰 runs：這時按停止，串流已經結束，只剩收尾
    const stoppingDb = new Proxy(db, {
      get(target, key) {
        if (key !== 'from') return Reflect.get(target, key);
        return (table: string) => {
          if (armed && table === 'runs') for (const stop of activeRuns.values()) stop();
          return target.from(table);
        };
      },
    });
    const model = steppedModel([textTurn('完成')], {
      0: async () => {
        await queueMessage(env.threadId, '補充');
        armed = true;
      },
    });
    const a = createApp({ openDb: () => stoppingDb, modelFor: () => model, config: env.config, fetchImpl });
    await (await post(a, { thread_id: env.threadId, text: '問題' })).text();

    expect(await waitForRunDone(db, env.threadId)).toMatchObject({ status: 'succeeded' });
    await new Promise((r) => setTimeout(r, 300));
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await queuedTexts(env.threadId)).toEqual(['補充']);
  });

  it('失敗結束：不呼叫 continue，排隊訊息保留', async () => {
    const env = await seedEnv();
    const fetchImpl = fakeFetch();
    const model = steppedModel([], {
      0: async () => {
        await queueMessage(env.threadId, '補充');
        throw new Error('模型掛了');
      },
    });
    await (await post(queueApp(env, model, fetchImpl), { thread_id: env.threadId, text: '問題' })).text();

    expect(await waitForRunDone(db, env.threadId)).toMatchObject({ status: 'failed' });
    await new Promise((r) => setTimeout(r, 300));
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await queuedTexts(env.threadId)).toEqual(['補充']);
  });

  it('continue 呼叫失敗只記 log，run 仍是 succeeded', async () => {
    const env = await seedEnv();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchImpl = vi.fn<typeof fetch>(async () => { throw new Error('連不上平台'); });
    const model = steppedModel([textTurn('完成')], { 0: () => queueMessage(env.threadId, '補充') });
    await (await post(queueApp(env, model, fetchImpl), { thread_id: env.threadId, text: '問題' })).text();

    expect(await waitForRunDone(db, env.threadId)).toMatchObject({ status: 'succeeded' });
    await waitFor(async () => (log.mock.calls.some((c) => String(c[0]).includes('無法接續')) ? true : undefined));
    log.mockRestore();
  });
});

describe('POST /runs/:id/stop', () => {
  const finalOf = async (threadId: string) => (await messagesOf(threadId)).find((m) => m.kind === 'final');
  const graceApp = (env: Awaited<ReturnType<typeof seedEnv>>, model: LanguageModel, stopGraceMs: number) =>
    createApp({ openDb: () => db, modelFor: () => model, config: env.config, stopGraceMs, progressIntervalMs: 10 });
  const INTERRUPTED = { type: 'data-interrupted', data: {} };

  it('停止執行中的 run：status=cancelled、error 為 null、保留已產生文字、有 data-interrupted', async () => {
    const env = await seedEnv();
    const a = app(env, mockModel(textTurn('一段要講很久的回答'.repeat(20), 100)), undefined, 10);
    const res = await post(a, { thread_id: env.threadId, text: '問題' });
    const runId = await runIdOf(env.threadId);
    await waitFor(async () => ((await finalOf(env.threadId))?.content ? true : undefined));

    expect(await (await stopRun(a, runId)).json()).toEqual({ stopped: true });
    await res.text();

    expect(await waitForRunDone(db, env.threadId)).toMatchObject({ status: 'cancelled', error: null });
    const final = (await finalOf(env.threadId))!;
    expect(final.content).toMatch(/^一段/);
    expect(final.ui_message.parts.at(-1)).toEqual(INTERRUPTED);
  });

  it('工具做完後停止：final 內容帶已完成步驟的描述，下一輪看得到做到哪', async () => {
    const env = await seedEnv();
    const model = steppedModel(
      [toolTurn('write_file', { path: 'a.md', content: 'a', description: '寫草稿' }), textTurn('不該出現')],
      { 1: () => new Promise(() => {}) },
    );
    const a = graceApp(env, model, 50);
    const res = await post(a, { thread_id: env.threadId, text: '問題' });
    const runId = await runIdOf(env.threadId);
    await waitFor(async () => (model.doStreamCalls.length > 0 ? true : undefined));
    await waitFor(async () => {
      const final = await finalOf(env.threadId);
      return JSON.stringify(final?.ui_message ?? {}).includes('output-available') ? true : undefined;
    });
    await stopRun(a, runId);
    await res.text();

    expect(await waitForRunDone(db, env.threadId)).toMatchObject({ status: 'cancelled', error: null });
    expect((await finalOf(env.threadId))!.content).toContain('已完成的步驟：');
  });

  it('沒有任何內容時也留下 final 與中斷標記', async () => {
    const env = await seedEnv();
    const a = graceApp(env, hangingModel(), 50);
    const res = await post(a, { thread_id: env.threadId, text: '問題' });
    await stopRun(a, await runIdOf(env.threadId));
    await res.text();

    expect(await waitForRunDone(db, env.threadId)).toMatchObject({ status: 'cancelled', error: null });
    const final = (await finalOf(env.threadId))!;
    expect(final.content).toBe('');
    expect(final.ui_message.role).toBe('assistant');
    expect(final.ui_message.parts).toEqual([INTERRUPTED]);
  });

  it('模型不理會中止：寬限時間後強制收尾，保留已串出的文字', async () => {
    const env = await seedEnv();
    const a = graceApp(env, mockModel(hangAfterTextTurn('已經寫出來的內容')), 50);
    const res = await post(a, { thread_id: env.threadId, text: '問題' });
    const runId = await runIdOf(env.threadId);
    await waitFor(async () => ((await finalOf(env.threadId))?.content ? true : undefined));
    const start = Date.now();
    await stopRun(a, runId);
    await res.text();

    expect(await waitForRunDone(db, env.threadId)).toMatchObject({ status: 'cancelled', error: null });
    expect(Date.now() - start).toBeLessThan(10_000);
    const final = (await finalOf(env.threadId))!;
    expect(final.content).toBe('已經寫出來的內容');
    expect(final.ui_message.parts.at(-1)).toEqual(INTERRUPTED);
  });

  it('重複停止回 stopped=true，run 結束後回 stopped=false，都不報錯', async () => {
    const env = await seedEnv();
    const a = graceApp(env, hangingModel(), 200);
    const res = await post(a, { thread_id: env.threadId, text: '問題' });
    const runId = await runIdOf(env.threadId);

    expect(await (await stopRun(a, runId)).json()).toEqual({ stopped: true });
    expect(await (await stopRun(a, runId)).json()).toEqual({ stopped: true });
    await res.text();
    await waitForRunDone(db, env.threadId);
    await waitFor(async () => (activeRuns.has(runId) ? undefined : true));

    const again = await stopRun(a, runId);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ stopped: false });
  });

  it('準備階段就停止：不呼叫模型，run 為 cancelled，有中斷標記', async () => {
    const env = await seedEnv();
    // 準備階段第一件事是讀顧問，在這時按停止才保證落在串流開始之前
    const stoppingDb = new Proxy(db, {
      get(target, key) {
        if (key !== 'from') return Reflect.get(target, key);
        return (table: string) => {
          if (table === 'agent_instances') for (const stop of activeRuns.values()) stop();
          return target.from(table);
        };
      },
    });
    const model = mockModel(textTurn('不該出現'));
    const a = createApp({ openDb: () => stoppingDb, modelFor: () => model, config: env.config });
    const res = await post(a, { thread_id: env.threadId, text: '問題' });
    await res.text();

    expect(await waitForRunDone(db, env.threadId)).toMatchObject({ status: 'cancelled', error: null });
    expect(model.doStreamCalls).toHaveLength(0);
    expect((await finalOf(env.threadId))!.ui_message.parts).toEqual([INTERRUPTED]);
  });

  it('沒有通行證回 401', async () => {
    const env = await seedEnv();
    const res = await stopRun(app(env, mockModel()), randomUUID(), {});
    expect(res.status).toBe(401);
  });

  it('查不到這個 run 回 401', async () => {
    const env = await seedEnv();
    const res = await stopRun(app(env, mockModel()), randomUUID());
    expect(res.status).toBe(401);
  });
});

describe('POST /chat', () => {
  it('單一顧問：串流回覆，寫入 user、final、run、usage', async () => {
    const env = await seedEnv();
    const res = await post(app(env, mockModel(textTurn('你好，我是法務顧問'))), { thread_id: env.threadId, text: '請問合約風險' });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('你好，我是法務顧問');

    const run = await waitForRunDone(db, env.threadId);
    expect(run.status).toBe('succeeded');
    const msgs = await messagesOf(env.threadId);
    expect(msgs.map((m) => m.kind)).toEqual(['user', 'final']);
    expect(msgs[0]).toMatchObject({ content: '請問合約風險', speaker_instance_id: null });
    expect(msgs[1]).toMatchObject({ content: '你好，我是法務顧問', speaker_instance_id: env.consultantId });
    expect(msgs[1].ui_message.role).toBe('assistant');

    const usageRows = await waitFor(async () => {
      const { data } = await db.from('usage_events').select('*').eq('run_id', run.id);
      return data?.length ? data : undefined;
    });
    expect(usageRows[0]).toMatchObject({
      project_id: env.projectId, instance_id: env.consultantId, template_id: env.templateId, creator_id: env.creatorId,
      prompt_tokens: 10, output_tokens: 5, cached_tokens: 2, thought_tokens: 1,
    });
  });

  it('執行工具：寫檔成功，final 的 tool_events 有紀錄', async () => {
    const env = await seedEnv();
    const model = mockModel(toolTurn('write_file', { path: 'memo.md', content: '重點' }), textTurn('寫好了'));
    await (await post(app(env, model), { thread_id: env.threadId, text: '幫我記重點' })).text();
    await waitForRunDone(db, env.threadId);
    await expect(stat(path.join(env.roots.agentsRoot, env.consultantId, 'memo.md'))).resolves.toBeTruthy();
    const final = (await messagesOf(env.threadId)).find((m) => m.kind === 'final');
    expect(final.content).toBe('寫好了');
    expect(final.tool_events).toMatchObject([{ tool: 'write_file', state: 'output-available', tool_call_id: 'call-1' }]);
    expect(final.tool_events[0].input).toContain('memo.md');
    expect(final.ui_message.metadata.tool_times['call-1'].ended_at).toBeTruthy();
    expect(final.tool_events[0].started_at).toBeTruthy();
  });

  it('第二次對話帶入之前的問答', async () => {
    const env = await seedEnv();
    const model = mockModel(textTurn('第一個回答'), textTurn('第二個回答'));
    const a = app(env, model);
    await (await post(a, { thread_id: env.threadId, text: '第一個問題' })).text();
    await waitForRunDone(db, env.threadId);
    await (await post(a, { thread_id: env.threadId, text: '第二個問題' })).text();
    await waitFor(async () => ((await messagesOf(env.threadId)).length === 4 ? true : undefined));
    await waitFor(async () => {
      const { data } = await db.from('runs').select('id').eq('thread_id', env.threadId).eq('status', 'running');
      return data?.length === 0 ? true : undefined;
    });
    const prompt = promptText(model, 1);
    expect(prompt).toContain('第一個問題');
    expect(prompt).toContain('第一個回答');
    expect(prompt).toContain('第二個問題');
  });

  it('skills 會同步到 skills 資料夾，prompt 列出 skill 名稱與說明', async () => {
    const zipPath = await uploadSkillsZip(db, { 'contract/SKILL.md': '# 審合約' });
    const env = await seedEnv({ skills_zip_path: zipPath, skills: [{ name: 'contract-review', description: '檢查風險', path: 'contract' }] });
    const model = mockModel(textTurn('好'));
    await (await post(app(env, model), { thread_id: env.threadId, text: '看合約' })).text();
    await waitForRunDone(db, env.threadId);
    const skillFile = path.join(skillsDir(env.roots.agentsRoot, env.consultantId), 'contract', 'SKILL.md');
    await expect(stat(skillFile)).resolves.toBeTruthy();
    expect(promptText(model)).toContain('- contract-review：檢查風險');
  });

  it('工具箱：範本勾的 skill 同步到 toolbox 資料夾並列進 prompt；同名、已不存在、同步失敗的略過並各警告一次，run 照常', async () => {
    const box = await seedToolboxSkill(db);
    const clash = await seedToolboxSkill(db);
    const broken = await seedToolboxSkill(db, (name) => ({ [`${name}/SKILL.md`]: 'x', [`${name}/../../evil.txt`]: 'x' }));
    const missing = `test-${randomUUID()}`;
    const zipPath = await uploadSkillsZip(db, { 'mine/SKILL.md': '# 顧問自己的本文' });
    const env = await seedEnv({ skills_zip_path: zipPath, skills: [{ name: clash.name, description: '顧問自己的', path: 'mine' }] });
    await db.from('agent_templates').update({ toolbox: [box.name, clash.name, broken.name, missing] }).eq('id', env.templateId).throwOnError();
    const model = mockModel(toolTurn('skill', { name: clash.name }), toolTurn('skill', { name: box.name }, 'call-2'), textTurn('好'));
    const body = await (await post(app(env, model), { thread_id: env.threadId, text: '做文件' })).text();
    expect((await waitForRunDone(db, env.threadId)).status).toBe('succeeded');

    await expect(stat(path.join(toolboxDir(env.roots.agentsRoot), box.name, 'SKILL.md'))).resolves.toBeTruthy();
    const prompt = promptText(model);
    expect(prompt).toContain(`- ${clash.name}：顧問自己的`);
    expect(prompt).toContain(`- ${box.name}：測試工具箱`);
    expect(prompt).not.toContain(`- ${clash.name}：測試工具箱`);
    expect(prompt).not.toContain(broken.name);
    // 同名時 load_skill 讀的是顧問自己的；工具箱的從 toolbox 資料夾讀
    expect(promptText(model, 1)).toContain('顧問自己的本文');
    expect(promptText(model, 2)).toContain('工具箱本文');

    const once = (text: string) => expect(body.split(text)).toHaveLength(2);
    once(`工具箱的 ${clash.name} 跟顧問自己的 skill 同名，已略過`);
    once(`工具箱的 ${missing} 已不存在，已略過`);
    once(`工具箱的 ${broken.name} 同步失敗，已略過`);
  });

  it('瀏覽器中途斷線，run 仍會跑完並寫入 final', async () => {
    const env = await seedEnv();
    const res = await post(app(env, mockModel(textTurn('這是一段比較長的回答', 30))), { thread_id: env.threadId, text: '問題' });
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();
    const run = await waitForRunDone(db, env.threadId);
    expect(run.status).toBe('succeeded');
    const final = (await messagesOf(env.threadId)).find((m) => m.kind === 'final');
    expect(final.content).toBe('這是一段比較長的回答');
  });

  it('執行中定期把進度存進 final，結束時寫入完整回覆', async () => {
    const env = await seedEnv();
    const text = '這是一段會慢慢串出來的回答'.repeat(2);
    const res = await post(app(env, mockModel(textTurn(text, 100)), undefined, 200), { thread_id: env.threadId, text: '問題' });
    const partial = await waitFor(async () => {
      const { data } = await db.from('messages').select('content').eq('thread_id', env.threadId).eq('kind', 'final').maybeSingle();
      return data && data.content.length > 0 && data.content.length < text.length ? data.content : undefined;
    });
    expect(text.startsWith(partial)).toBe(true);
    await res.text();
    expect((await waitForRunDone(db, env.threadId)).status).toBe('succeeded');
    const finals = (await messagesOf(env.threadId)).filter((m) => m.kind === 'final');
    expect(finals).toHaveLength(1);
    expect(finals[0].content).toBe(text);
  });

  it('模型出錯：run 標成 failed 並保留錯誤訊息', async () => {
    const env = await seedEnv();
    const res = await post(app(env, failingModel('模型掛了')), { thread_id: env.threadId, text: '問題' });
    expect(res.status).toBe(200);
    await res.text();
    const run = await waitForRunDone(db, env.threadId);
    expect(run.status).toBe('failed');
    expect(run.error).toContain('模型掛了');
  });

  it('模型串流中途出錯：run 標成 failed，已產生的內容仍存成 final', async () => {
    const env = await seedEnv();
    const res = await post(app(env, mockModel(errorAfterTextTurn('已經寫了一半', '中途壞掉'))), { thread_id: env.threadId, text: '問題' });
    await res.text();
    const run = await waitForRunDone(db, env.threadId);
    expect(run.status).toBe('failed');
    expect(run.error).toContain('中途壞掉');
    const final = (await messagesOf(env.threadId)).find((m) => m.kind === 'final');
    expect(final.content).toBe('已經寫了一半');
  });

  it('模型沒有產生任何內容：run 標成 failed，不寫 final', async () => {
    const env = await seedEnv();
    await (await post(app(env, mockModel(emptyTurn())), { thread_id: env.threadId, text: '問題' })).text();
    const run = await waitForRunDone(db, env.threadId);
    expect(run).toMatchObject({ status: 'failed', error: '模型沒有產生回覆' });
    expect((await messagesOf(env.threadId)).map((m) => m.kind)).toEqual(['user']);
  });

  it('只有工具呼叫、沒有文字回覆：run 標成 failed，工具紀錄仍存成 final', async () => {
    const env = await seedEnv();
    const model = mockModel(toolTurn('read_file', { path: 'nope.txt' }), emptyTurn());
    await (await post(app(env, model), { thread_id: env.threadId, text: '問題' })).text();
    const run = await waitForRunDone(db, env.threadId);
    expect(run).toMatchObject({ status: 'failed', error: '模型沒有產生回覆' });
    const final = (await messagesOf(env.threadId)).find((m) => m.kind === 'final');
    expect(final.content).toBe('');
    expect(final.tool_events.map((e: { tool: string }) => e.tool)).toEqual(['read_file']);
  });

  it('模型卡住不回應：超過時間上限後 run 標成 failed，回應串流也會結束', async () => {
    const env = await seedEnv();
    const start = Date.now();
    const res = await post(app(env, hangingModel(), 300), { thread_id: env.threadId, text: '問題' });
    await res.text();
    const run = await waitForRunDone(db, env.threadId);
    expect(run).toMatchObject({ status: 'failed', error: 'run 超過 15 分鐘' });
    expect(Date.now() - start).toBeLessThan(10_000);
    expect((await messagesOf(env.threadId)).map((m) => m.kind)).toEqual(['user']);
  });

  it('超過時間上限而中止：錯誤訊息是逾時，不是一般中止', async () => {
    const env = await seedEnv();
    const res = await post(app(env, mockModel(textTurn('一段要講很久很久很久的回答'.repeat(3), 100)), 300), { thread_id: env.threadId, text: '問題' });
    await res.text();
    const run = await waitForRunDone(db, env.threadId);
    expect(run).toMatchObject({ status: 'failed', error: 'run 超過 15 分鐘' });
  });

  it('MCP 啟動失敗不影響 run，prompt 告知 agent，前端收到警告', async () => {
    const env = await seedEnv({ mcp_servers: [{ name: 'broken', transport: 'stdio', command: '/nonexistent/cmd' }] });
    const model = mockModel(textTurn('照常回答'));
    const body = await (await post(app(env, model), { thread_id: env.threadId, text: '問題' })).text();
    expect(body).toContain('"type":"data-warning"');
    expect(body).toContain('MCP「broken」目前無法使用');
    expect((await waitForRunDone(db, env.threadId)).status).toBe('succeeded');
    expect(promptText(model)).toContain('目前無法使用');

    const final = (await messagesOf(env.threadId)).find((m) => m.kind === 'final');
    expect(final.content).toBe('照常回答');
    expect(final.ui_message.role).toBe('assistant');
    const warning = final.ui_message.parts.find((p: { type: string }) => p.type === 'data-warning');
    expect(warning.data.text).toContain('MCP「broken」目前無法使用');
  });

  it('remote 型 MCP 帶著專案通行證連平台閘道；沒有通行證時列為無法使用', async () => {
    const seen: { url?: string; headers: IncomingHttpHeaders }[] = [];
    const gateway = createServer((req, res) => {
      seen.push({ url: req.url, headers: req.headers });
      res.statusCode = 503;
      res.end();
    });
    await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    try {
      const env = await seedEnv({ mcp_servers: [{ name: 'fin', transport: 'remote' }] });
      const config = { ...env.config, PLATFORM_URL: `http://127.0.0.1:${(gateway.address() as AddressInfo).port}` };
      const withGateway = createApp({ openDb: () => db, modelFor: () => mockModel(textTurn('好')), config });
      await (await post(withGateway, { thread_id: env.threadId, text: '問題' }, { 'x-agenthub-token': 'pt-1' })).text();
      await waitForRunDone(db, env.threadId);
      expect(seen[0].url).toBe(`/api/mcp/${env.consultantId}/fin`);
      expect(seen[0].headers.authorization).toBe('Bearer pt-1');

      // 沒有專案通行證就不能呼叫模型（經平台代理），runtime 直接拒絕
      const res = await post(withGateway, { thread_id: env.threadId, text: '再問' }, { 'x-agenthub-token': '' });
      expect(res.status).toBe(401);
    } finally {
      await new Promise((resolve) => gateway.close(resolve));
    }
  });

  it('只有 MCP 警告、模型沒有產生內容：仍標成失敗', async () => {
    const env = await seedEnv({ mcp_servers: [{ name: 'broken', transport: 'stdio', command: '/nonexistent/cmd' }] });
    await (await post(app(env, mockModel(emptyTurn())), { thread_id: env.threadId, text: '問題' })).text();
    expect(await waitForRunDone(db, env.threadId)).toMatchObject({ status: 'failed', error: '模型沒有產生回覆' });
  });

  it('同一串對話已有 run 在跑：回 409', async () => {
    // 同一個程序裡的第二個請求；資料庫裡別的程序留下的 running run 會在第一次對話前被清掉（見下方）
    const env = await seedEnv();
    const a = app(env, hangingModel(), 1_000);
    const first = await post(a, { thread_id: env.threadId, text: '問題' });
    expect(first.status).toBe(200);
    const res = await post(a, { thread_id: env.threadId, text: '再問' });
    expect(res.status).toBe(409);
    await first.text();
    await waitForRunDone(db, env.threadId);
  });

  it('對話不屬於這個專案：回 404', async () => {
    const env = await seedEnv();
    const other = await seedEnv();
    const res = await post(app(env, mockModel(textTurn('x'))), { thread_id: other.threadId, text: '問題' });
    expect(res.status).toBe(404);
  });

  it('body 格式錯誤：回 400', async () => {
    const env = await seedEnv();
    const res = await post(app(env, mockModel()), { thread_id: 'not-a-uuid' });
    expect(res.status).toBe(400);
  });

  it('專案沒有顧問：回 500，run 標成 failed', async () => {
    const env = await seedEnv();
    await db.from('agent_instances').delete().eq('project_id', env.projectId);
    const res = await post(app(env, mockModel()), { thread_id: env.threadId, text: '問題' });
    expect(res.status).toBe(500);
    const run = await waitForRunDone(db, env.threadId);
    expect(run).toMatchObject({ status: 'failed', error: '專案裡還沒有任何顧問' });
  });
});

describe('POST /chat：多顧問', () => {
  async function seedTeam() {
    const env = await seedEnv({ name: '法務顧問', description: '契約' });
    const engId = await seedConsultant(db, env.projectId, { name: '工程顧問', description: '系統架構' });
    const managerId = await seedManager(db, env.projectId);
    return { ...env, legalId: env.consultantId, engId, managerId };
  }

  it('派工：顧問發言即時串流、寫入 delegation，主管拿到結果後回覆', async () => {
    const env = await seedTeam();
    const model = mockModel(
      toolTurn('assign_task', { consultant_id: env.legalId, task: '審查合約第 5 條' }),
      toolTurn('write_file', { path: 'review.md', content: '第 5 條草稿' }, 'call-c1'),
      textTurn('法務意見：第 5 條有違約金風險'),
      textTurn('總結：第 5 條要修改'),
    );
    const res = await post(app(env, model), { thread_id: env.threadId, text: '幫我看合約' });
    expect(await res.text()).toContain('法務意見：第 5 條有違約金風險');

    const run = await waitForRunDone(db, env.threadId);
    expect(run.status).toBe('succeeded');
    const msgs = await messagesOf(env.threadId);
    expect(msgs.map((m) => m.kind)).toEqual(['user', 'final', 'delegation']);
    const delegation = msgs.find((m) => m.kind === 'delegation');
    const managerFinal = msgs.find((m) => m.kind === 'final');
    expect(delegation).toMatchObject({ speaker_instance_id: env.legalId, content: '法務意見：第 5 條有違約金風險', round: null });
    expect(managerFinal).toMatchObject({ speaker_instance_id: env.managerId, content: '總結：第 5 條要修改' });
    expect(delegation.tool_events).toMatchObject([{ tool: 'write_file', state: 'output-available', tool_call_id: 'call-c1' }]);
    expect(promptText(model, 3)).toContain('法務意見：第 5 條有違約金風險');

    // 存下來的 ui_message 只帶顧問的文字與工具摘要，不帶顧問的工具呼叫本體
    const final = managerFinal.ui_message;
    expect(JSON.stringify(final)).not.toContain('tool-write_file');
    const assign = final.parts.find((p: { type: string }) => p.type === 'tool-assign_task');
    expect(assign.output).toMatchObject({
      status: 'done',
      message: { parts: [{ type: 'text', text: '法務意見：第 5 條有違約金風險' }] },
      tools: [{ tool: 'write_file', state: 'output-available' }],
    });

    const usageRows = await waitFor(async () => {
      const { data } = await db.from('usage_events').select('instance_id').eq('run_id', run.id);
      return data && data.length >= 4 ? data : undefined;
    });
    expect(new Set(usageRows.map((r) => r.instance_id))).toEqual(new Set([env.managerId, env.legalId]));
  });

  it('主管等顧問時停止：delegation 列留下進度，下一輪 prompt 看得到', async () => {
    const env = await seedTeam();
    const model = mockModel(
      toolTurn('assign_task', { consultant_id: env.legalId, task: '審查合約第 5 條' }),
      toolTurn('write_file', { path: 'review.md', content: '第 5 條草稿' }, 'call-c1'),
      textTurn('法務寫到一半的意見'.repeat(30), 100),
      textTurn('接手的回覆'),
    );
    const a = app(env, model);
    const res = await post(a, { thread_id: env.threadId, text: '幫我看合約' });
    const runId = await runIdOf(env.threadId);
    await waitFor(async () => (model.doStreamCalls.length === 3 ? true : undefined));
    await new Promise((r) => setTimeout(r, 300));

    expect(await (await stopRun(a, runId)).json()).toEqual({ stopped: true });
    await res.text();
    expect(await waitForRunDone(db, env.threadId)).toMatchObject({ status: 'cancelled', error: null });

    const msgs = await messagesOf(env.threadId);
    const delegation = msgs.find((m) => m.kind === 'delegation');
    expect(delegation.speaker_instance_id).toBe(env.legalId);
    expect(delegation.content).toContain('法務顧問 被使用者中斷，只完成部分工作。已完成的步驟：write_file。已寫出的內容：法務');
    expect(delegation.tool_events).toMatchObject([{ tool: 'write_file', tool_call_id: 'call-c1' }]);
    expect(model.doStreamCalls).toHaveLength(3);

    const next = await post(a, { thread_id: env.threadId, text: '繼續' });
    expect(await next.text()).toContain('接手的回覆');
    const prompt = promptText(model, 3);
    expect(prompt).toContain('這一輪被使用者中斷');
    expect(prompt).toContain('【法務顧問】');
    expect(prompt).toContain('已完成的步驟：write_file');
    expect(prompt).not.toContain('第 5 條草稿');
  });

  it('時間預算：顧問逾時被停下，主管不能再用工具、改用已有結果彙整，run 成功', async () => {
    const env = await seedTeam();
    const model = mockModel(
      toolTurn('assign_task', { consultant_id: env.legalId, task: '審查合約' }),
      textTurn('法務意見：這份合約有很多條款需要逐條檢查'.repeat(14), 100),
      textTurn('總結：法務顧問逾時，只拿到部分意見'),
    );
    // runTimeoutMs 22500：顧問 16500ms 收尾、19500ms 強制停止，主管有 3 秒收尾（中間要寫雲端 DB；1 秒在整組測試同時跑時不夠）；
    // 顧問那段文字要 28 秒才講完，一定會被強制停止
    await (await post(app(env, model, 22_500), { thread_id: env.threadId, text: '幫我看合約' })).text();
    const run = await waitForRunDone(db, env.threadId);
    expect(run.status).toBe('succeeded');

    const msgs = await messagesOf(env.threadId);
    const delegation = msgs.find((m) => m.kind === 'delegation');
    const final = msgs.find((m) => m.kind === 'final');
    expect(delegation.content.startsWith('法務意見')).toBe(true);
    expect(final.content).toBe('總結：法務顧問逾時，只拿到部分意見');
    expect(model.doStreamCalls[2].toolChoice).toEqual({ type: 'none' });
    expect(promptText(model, 2)).toContain('逾時，只完成部分工作');
    const assign = final.ui_message.parts.find((p: { type: string }) => p.type === 'tool-assign_task');
    expect(assign.output).toMatchObject({ status: 'failed', cutoff: 'stopped' });
  }, 60_000);

  it('討論：第 1 輪平行、第 2 輪全部同意後結束，主管拿到完整紀錄', async () => {
    const env = await seedTeam();
    const model = mockModel(
      toolTurn('convene_discussion', { topic: '要不要本週上線', participant_ids: [env.legalId, env.engId], max_rounds: 3 }),
      textTurn('第一輪意見'),
      textTurn('第一輪意見'),
      textTurn('法務：可以上線\n立場：同意'),
      textTurn('工程：可以上線\n立場：同意'),
      textTurn('## 各面向建議\n...\n## 共識方案\n本週上線\n## 仍有分歧\n無'),
    );
    const res = await post(app(env, model), { thread_id: env.threadId, text: '要不要本週上線？' });
    expect(await res.text()).toContain('工程：可以上線');

    const run = await waitForRunDone(db, env.threadId);
    expect(run.status).toBe('succeeded');
    const msgs = await messagesOf(env.threadId);
    const discussion = msgs.filter((m) => m.kind === 'discussion');
    expect(discussion.map((m) => m.round).sort()).toEqual([1, 1, 2, 2]);
    expect(discussion.filter((m) => m.round === 2).map((m) => m.speaker_instance_id)).toEqual([env.legalId, env.engId]);
    expect(msgs.find((m) => m.kind === 'final')).toMatchObject({ kind: 'final', speaker_instance_id: env.managerId });
    expect(msgs.find((m) => m.kind === 'final').content).toContain('## 仍有分歧');
    const managerSecondPrompt = promptText(model, 5);
    expect(managerSecondPrompt).toContain('法務：可以上線');
    expect(managerSecondPrompt).toContain('【第 2 輪｜工程顧問】');

    const convene = msgs.find((m) => m.kind === 'final').ui_message.parts.find((p: { type: string }) => p.type === 'tool-convene_discussion');
    expect(convene.output.speeches).toHaveLength(4);
    for (const speech of convene.output.speeches) {
      expect(speech).not.toHaveProperty('message');
      expect(speech.tools).toEqual([]);
    }
  });

  it('派工時顧問失敗：仍寫入 delegation，帶完整工具紀錄', async () => {
    const env = await seedTeam();
    const model = mockModel(
      toolTurn('assign_task', { consultant_id: env.legalId, task: '審查合約' }),
      toolTurn('write_file', { path: 'notes.md', content: '查到的條款', description: '記下查到的條款' }, 'call-c1'),
      errorAfterTextTurn('查到一半', '模型壞掉'),
      textTurn('總結：法務顧問沒有完成'),
    );
    await (await post(app(env, model), { thread_id: env.threadId, text: '幫我看合約' })).text();
    await waitForRunDone(db, env.threadId);
    const delegation = (await messagesOf(env.threadId)).find((m) => m.kind === 'delegation');
    expect(delegation).toMatchObject({ speaker_instance_id: env.legalId, content: '查到一半' });
    expect(delegation.tool_events[0]).toMatchObject({ tool: 'write_file', description: '記下查到的條款', tool_call_id: 'call-c1' });
    expect(delegation.tool_events[0].input).toContain('notes.md');
    expect(delegation.tool_events[0].output).toContain('notes.md');
    expect(delegation.tool_events[0].started_at).toBeTruthy();
  });

  it('2 位顧問但沒有主管資料列：回 500「找不到主管」', async () => {
    const env = await seedEnv();
    await seedConsultant(db, env.projectId, { name: '第二位' });
    const res = await post(app(env, mockModel()), { thread_id: env.threadId, text: '問題' });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: '找不到主管' });
  });
});

describe('資料庫通行證與遺留 run', () => {
  it('沒有資料庫通行證回 401', async () => {
    const env = await seedEnv();
    const res = await app(env, mockModel(textTurn('好'))).request('/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ thread_id: env.threadId, text: '問題' }),
    });
    expect(res.status).toBe(401);
  });

  it('用標頭裡的資料庫通行證開連線，模型用專案通行證', async () => {
    const env = await seedEnv();
    const dbTokens: string[] = [];
    const platformTokens: (string | undefined)[] = [];
    const a = createApp({
      openDb: (t) => { dbTokens.push(t); return db; },
      modelFor: (t) => { platformTokens.push(t); return mockModel(textTurn('好')); },
      config: env.config,
    });
    await (await post(a, { thread_id: env.threadId, text: '問題' }, { 'x-agenthub-db-token': 'db-1', 'x-agenthub-token': 'pt-1' })).text();
    await waitForRunDone(db, env.threadId);
    expect(dbTokens).toEqual(['db-1']);
    expect(platformTokens).toEqual(['pt-1']);
  });

  it('第一次對話前清掉上一個程序遺留的 running run（含同一串對話）', async () => {
    const env = await seedEnv();
    const otherThread = await seedThread(db, env.projectId);
    const { data: orphanOther } = await db.from('runs').insert({ thread_id: otherThread }).select('id').single();
    const { data: orphanSame } = await db.from('runs').insert({ thread_id: env.threadId }).select('id').single();
    const res = await post(app(env, mockModel(textTurn('好'))), { thread_id: env.threadId, text: '問題' });
    expect(res.status).toBe(200);
    await res.text();
    await waitForRunDone(db, env.threadId);
    const { data } = await db.from('runs').select('id, status, error').in('id', [orphanOther!.id, orphanSame!.id]);
    expect(data!.map((r) => [r.status, r.error])).toEqual([['failed', 'runtime 重啟'], ['failed', 'runtime 重啟']]);
  });
});

describe('專案通行證', () => {
  it('沒有專案通行證回 401（模型經平台代理，需要它驗證）', async () => {
    const env = await seedEnv();
    const res = await post(app(env, mockModel(textTurn('好'))), { thread_id: env.threadId, text: '問題' }, { 'x-agenthub-token': '' });
    expect(res.status).toBe(401);
  });
});
