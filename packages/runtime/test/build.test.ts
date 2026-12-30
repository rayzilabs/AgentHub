import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readUIMessageStream } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildConsultant, buildManager, MAX_STEPS } from '../src/agents/build';
import type { Db } from '../src/db';
import { buildConsultantInstructions, buildManagerInstructions, SUMMARY_HEADINGS } from '../src/agents/prompts';
import type { ConsultantRunner } from '../src/consultant';
import { skillsDir } from '../src/sync';
import { textOf } from '../src/ui-stream';
import { createUsageWrites, usageRow } from '../src/usage';
import type { AgentInstance } from '../src/types';
import { seedConsultant, seedManager, seedProject, seedUser, testDb, tmpRoots } from './helpers';
import { mockModel, promptText, textTurn, toolTurn } from './mock-model';

// 包一層 connectMcpServers，記錄 MCP 連線有沒有被關閉
const mcpCloses = vi.hoisted(() => ({ count: 0 }));
vi.mock('../src/mcp', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/mcp')>();
  return {
    ...actual,
    connectMcpServers: async (...args: Parameters<typeof actual.connectMcpServers>) => {
      const handle = await actual.connectMcpServers(...args);
      return { ...handle, close: async () => { mcpCloses.count++; await handle.close(); } };
    },
  };
});

const db = testDb();
const fixture = fileURLToPath(new URL('./fixtures/echo-mcp.mjs', import.meta.url));

function instance(fields: Partial<AgentInstance> = {}): AgentInstance {
  return {
    id: randomUUID(), project_id: randomUUID(), template_id: randomUUID(), creator_id: randomUUID(),
    role: 'consultant', name: '法務顧問', description: '處理法律問題', system_prompt: '你是法務顧問。',
    skills_zip_path: null, skills: [], mcp_servers: [], toolbox: [], toolboxMissing: [], ...fields,
  };
}

describe('buildConsultantInstructions', () => {
  it('包含創作者 prompt、工作目錄、專案檔案、skill 清單、記憶與 MCP 警告', () => {
    const text = buildConsultantInstructions({
      instance: instance({ skills: [{ name: 'contract-review', description: '檢查合約風險', path: 'contract' }] }),
      workDir: '/agents/x',
      sharedRoot: '/shared',
      sharedFiles: [{ path: '資料/財報.pdf', fileId: 'f1' }],
      memories: { rows: [{ id: '1', instance_id: null, name: 'risk', description: '客戶偏好保守', type: 'user', updated_at: '' }], omitted: 0 },
      mcpWarnings: ['MCP「finmind」目前無法使用：timeout'],
      now: new Date(),
    });
    expect(text).toContain('你是法務顧問。');
    expect(text).toContain('/agents/x');
    expect(text).toContain(path.join('/shared', '資料', '財報.pdf'));
    expect(text).toContain('- contract-review：檢查合約風險\n');
    expect(text).toContain('先用 skill 工具載入它');
    expect(text).not.toContain('SKILL.md');
    expect(text).toContain('- [專案/user] risk — 客戶偏好保守');
    expect(text).toContain('user（使用者是誰');
    expect(text).toContain('不要新增重複的');
    expect(text).toContain('相對日期');
    expect(text).toContain('MCP「finmind」目前無法使用');
  });

  it('平台通用規則：回答用到數字或資料時，註明來源與截至日期，工具以外的資料與自己的假設要明講', () => {
    const text = buildConsultantInstructions({
      instance: instance(), workDir: '/w', sharedRoot: '/shared',
      sharedFiles: [], memories: { rows: [], omitted: 0 }, mcpWarnings: [], now: new Date(),
    });
    expect(text).toContain('## 資料說明');
    expect(text).toContain('資料來源');
    expect(text).toContain('截至');
    expect(text).toContain('假設');
  });

  it('平台通用規則：數字只能來自工具結果、程式輸出或使用者提供的資料，沒算的寫「未計算」，不能估計補齊表格', () => {
    // 2026-10-29 run c897a145：工具失敗改自己寫程式回測，程式沒算的 8 個基準指標（Sortino、VaR、Beta、Alpha）被編出來填滿表格
    const text = buildConsultantInstructions({
      instance: instance(), workDir: '/w', sharedRoot: '/shared',
      sharedFiles: [], memories: { rows: [], omitted: 0 }, mcpWarnings: [], now: new Date(),
    });
    expect(text).toContain('程式的輸出');
    expect(text).toContain('未計算');
    expect(text).toContain('補齊');
  });

  it('沒有檔案、skill、記憶時顯示空狀態', () => {
    const text = buildConsultantInstructions({
      instance: instance(), workDir: '/w', sharedRoot: '/shared',
      sharedFiles: [], memories: { rows: [], omitted: 0 }, mcpWarnings: [], now: new Date(),
    });
    expect(text).toContain('（目前沒有專案檔案）');
    expect(text).toContain('（沒有 skill）');
    expect(text).toContain('（目前沒有記憶）');
    expect(text).not.toContain('目前無法使用的工具');
  });
});

describe('usageRow', () => {
  it('把 AI SDK 的 usage 轉成 usage_events 欄位', () => {
    const inst = instance();
    const row = usageRow(
      { db, projectId: 'p', runId: 'r', instance: inst },
      {
        response: { modelId: 'gemini-3.8-flash' },
        usage: {
          inputTokens: 100, outputTokens: 20, totalTokens: 120,
          inputTokenDetails: { noCacheTokens: 70, cacheReadTokens: 30, cacheWriteTokens: 0 },
          outputTokenDetails: { textTokens: 15, reasoningTokens: 5 },
        },
      },
    );
    expect(row).toEqual({
      run_id: 'r', project_id: 'p', instance_id: inst.id, template_id: inst.template_id, creator_id: inst.creator_id,
      model: 'gemini-3.8-flash', prompt_tokens: 100, output_tokens: 20, cached_tokens: 30, thought_tokens: 5,
    });
  });
});

describe('createUsageWrites', () => {
  const step = { response: { modelId: 'm' }, usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } } as never;

  it('每一步的用量寫入不等它完成（不擋 agent 迴圈）；settle 等全部寫完，寫入失敗也不丟錯', async () => {
    const finishers: ((r: { error: { message: string } | null }) => void)[] = [];
    const fake = { from: () => ({ insert: () => new Promise((resolve) => finishers.push(resolve)) }) } as unknown as Db;
    const usage = createUsageWrites();
    const record = usage.recorder({ db: fake, projectId: 'p', runId: 'r', instance: instance() });
    expect(record(step)).toBeUndefined();
    record(step);
    expect(finishers).toHaveLength(2);

    let settled = false;
    const done = usage.settle().then(() => { settled = true; });
    finishers[0]({ error: null });
    await new Promise((r) => setTimeout(r, 10));
    expect(settled).toBe(false);
    finishers[1]({ error: { message: '模擬失敗' } });
    await done;
    expect(settled).toBe(true);
  });
});

describe('buildConsultant', () => {
  it('組出可串流的 agent，帶齊內建工具與 MCP 工具；沒有 skill 時不提供 skill 工具', async () => {
    const projectId = await seedProject(db, await seedUser(db));
    const id = await seedConsultant(db, projectId);
    const roots = await tmpRoots();
    const model = mockModel(textTurn('收到'));
    const built = await buildConsultant({
      db, model,
      config: { PROJECT_ID: projectId, AGENTS_ROOT: roots.agentsRoot, SHARED_ROOT: roots.sharedRoot },
      instance: instance({ id, project_id: projectId, mcp_servers: [{ name: 'echo', transport: 'stdio', command: process.execPath, args: [fixture] }] }),
      sharedFiles: [],
      secrets: {},
    });
    try {
      let last;
      for await (const m of readUIMessageStream({ stream: await built.streamUI({ messages: [{ role: 'user', content: '你好' }] }) })) {
        last = m;
      }
      expect(last?.parts.some((p) => p.type === 'text' && p.text === '收到')).toBe(true);
      const toolNames = model.doStreamCalls[0].tools?.map((t) => t.name).sort();
      expect(toolNames).toEqual(['bash', 'echo__echo', 'memory_delete', 'memory_read', 'memory_write', 'read_file', 'write_file']);
      expect(promptText(model)).toContain('你是法務顧問。');
    } finally {
      await built.close();
    }
  });

  it('有 skill 的顧問提供 skill 工具，載入的本文交回模型', async () => {
    const projectId = await seedProject(db, await seedUser(db));
    const id = await seedConsultant(db, projectId);
    const roots = await tmpRoots();
    const dir = path.join(skillsDir(roots.agentsRoot, id), 'contract');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'SKILL.md'), '---\nname: contract-review\ndescription: 檢查合約風險\n---\n\n逐條檢查違約條款');
    const model = mockModel(toolTurn('skill', { name: 'contract-review' }), textTurn('完成'));
    const built = await buildConsultant({
      db, model,
      config: { PROJECT_ID: projectId, AGENTS_ROOT: roots.agentsRoot, SHARED_ROOT: roots.sharedRoot },
      instance: instance({ id, project_id: projectId, skills: [{ name: 'contract-review', description: '檢查合約風險', path: 'contract' }] }),
      sharedFiles: [],
      secrets: {},
    });
    try {
      for await (const _ of readUIMessageStream({ stream: await built.streamUI({ messages: [{ role: 'user', content: '看合約' }] }) })) { /* drain */ }
    } finally {
      await built.close();
    }
    expect(model.doStreamCalls[0].tools?.map((t) => t.name)).toContain('skill');
    expect(JSON.stringify(model.doStreamCalls[1].prompt)).toContain('逐條檢查違約條款');
  });

  it('過了收尾時間：不准再用工具，指示帶收尾說明；還沒到則照常', async () => {
    const projectId = await seedProject(db, await seedUser(db));
    const id = await seedConsultant(db, projectId);
    const roots = await tmpRoots();
    const config = { PROJECT_ID: projectId, AGENTS_ROOT: roots.agentsRoot, SHARED_ROOT: roots.sharedRoot };
    for (const [wrapUpAt, expectNone] of [[Date.now() - 1, true], [Date.now() + 60_000, false]] as const) {
      const model = mockModel(textTurn('結論'));
      const built = await buildConsultant({ db, model, config, instance: instance({ id, project_id: projectId }), sharedFiles: [], secrets: {}, wrapUpAt });
      try {
        for await (const _ of readUIMessageStream({ stream: await built.streamUI({ messages: [{ role: 'user', content: '你好' }] }) })) { /* drain */ }
      } finally {
        await built.close();
      }
      expect(model.doStreamCalls[0].toolChoice?.type === 'none').toBe(expectNone);
      expect(promptText(model).includes('時間已到，不能再使用工具')).toBe(expectNone);
    }
  });

  it('最後一步不准用工具，指示帶收尾說明，一定會寫出回覆', async () => {
    const projectId = await seedProject(db, await seedUser(db));
    const id = await seedConsultant(db, projectId);
    const roots = await tmpRoots();
    const config = { PROJECT_ID: projectId, AGENTS_ROOT: roots.agentsRoot, SHARED_ROOT: roots.sharedRoot };
    const toolTurns = Array.from({ length: MAX_STEPS - 1 }, (_, i) => toolTurn('read_file', { path: 'nope.txt' }, `call-${i}`));
    const model = mockModel(...toolTurns, textTurn('整理目前結果'));
    const built = await buildConsultant({ db, model, config, instance: instance({ id, project_id: projectId }), sharedFiles: [], secrets: {} });
    let last;
    try {
      for await (const m of readUIMessageStream({ stream: await built.streamUI({ messages: [{ role: 'user', content: '你好' }] }) })) last = m;
    } finally {
      await built.close();
    }
    expect(model.doStreamCalls).toHaveLength(MAX_STEPS);
    expect(model.doStreamCalls[MAX_STEPS - 2].toolChoice?.type).not.toBe('none');
    expect(model.doStreamCalls[MAX_STEPS - 1].toolChoice).toEqual({ type: 'none' });
    expect(promptText(model, MAX_STEPS - 1)).toContain('工具使用次數已達上限');
    expect(textOf(last)).toBe('整理目前結果');
  });

  it('依 config 的 SANDBOX_USER 建立沙盒：bash 以該帳號執行', async () => {
    const projectId = await seedProject(db, await seedUser(db));
    const id = await seedConsultant(db, projectId);
    const roots = await tmpRoots();
    const model = mockModel(toolTurn('bash', { command: 'echo hi' }), textTurn('好'));
    const built = await buildConsultant({
      db, model,
      config: { PROJECT_ID: projectId, AGENTS_ROOT: roots.agentsRoot, SHARED_ROOT: roots.sharedRoot, SANDBOX_USER: 'agenthub-no-such-user' },
      instance: instance({ id, project_id: projectId }), sharedFiles: [], secrets: {},
    });
    let last;
    try {
      for await (const m of readUIMessageStream({ stream: await built.streamUI({ messages: [{ role: 'user', content: '跑一下' }] }) })) last = m;
    } finally {
      await built.close();
    }
    // 帳號不存在 → sudo 失敗；證明 bash 真的透過指定帳號執行，而不是直接以 runtime 帳號跑
    const bash = last!.parts.find((p) => p.type === 'tool-bash') as { output?: { output: string; exitCode: number | null } };
    expect(bash.output?.exitCode).not.toBe(0);
    expect(bash.output?.output).not.toContain('hi');
  });

  it('套件安裝失敗：指示加一段說明、對使用者發出警告；安裝成功則不提', async () => {
    const projectId = await seedProject(db, await seedUser(db));
    const id = await seedConsultant(db, projectId);
    const roots = await tmpRoots();
    const config = { PROJECT_ID: projectId, AGENTS_ROOT: roots.agentsRoot, SHARED_ROOT: roots.sharedRoot };
    const failed = await buildConsultant({
      db, model: mockModel(textTurn('好')), config, instance: instance({ id, project_id: projectId, name: '量化顧問' }), sharedFiles: [], secrets: {},
      env: { failure: 'ERROR: No matching distribution found for nope', packages: ['nope', 'six==1.16.0'] },
    });
    await failed.close();
    expect(failed.instructions).toContain('## 套件安裝失敗');
    expect(failed.instructions).toContain('nope、six==1.16.0');
    expect(failed.instructions).toContain('No matching distribution found for nope');
    expect(failed.warnings).toContain('顧問 量化顧問 的套件安裝失敗');

    const ok = await buildConsultant({
      db, model: mockModel(textTurn('好')), config, instance: instance({ id, project_id: projectId }), sharedFiles: [], secrets: {},
      env: { bin: path.join(roots.agentsRoot, id, '.agenthub-venv', 'bin') },
    });
    await ok.close();
    expect(ok.instructions).not.toContain('套件安裝失敗');
    expect(ok.warnings).toEqual([]);
  });

  it('MCP 連上之後組裝失敗：先關掉 MCP 連線再丟出錯誤', async () => {
    const roots = await tmpRoots();
    const brokenDb = { from: () => { throw new Error('資料庫掛了'); } } as unknown as Db;
    const before = mcpCloses.count;
    await expect(buildConsultant({
      db: brokenDb, model: mockModel(),
      config: { PROJECT_ID: randomUUID(), AGENTS_ROOT: roots.agentsRoot, SHARED_ROOT: roots.sharedRoot },
      instance: instance({ mcp_servers: [{ name: 'echo', transport: 'stdio', command: process.execPath, args: [fixture] }] }),
      sharedFiles: [],
      secrets: {},
    })).rejects.toThrow('資料庫掛了');
    expect(mcpCloses.count).toBe(before + 1);
  });
});

describe('buildManagerInstructions', () => {
  it('列出顧問名稱、id、介紹，說明分工方式與總結格式', () => {
    const text = buildManagerInstructions({
      consultants: [
        instance({ id: 'c-1', name: '法務顧問', description: '契約與法遵' }),
        instance({ id: 'c-2', name: '工程顧問', description: '' }),
      ],
      memories: { rows: [], omitted: 0 },
      sharedRoot: '/shared',
      sharedFiles: [{ path: '資料/規格/需求.md', fileId: 'f2' }],
      now: new Date(),
    });
    expect(text).toContain('- 法務顧問（id: c-1）：契約與法遵');
    expect(text).toContain('- 工程顧問（id: c-2）：（沒有介紹）');
    expect(text).toContain('assign_task');
    expect(text).toContain('convene_discussion');
    for (const h of SUMMARY_HEADINGS) expect(text).toContain(h);
    expect(text).toContain(path.join('/shared', '資料', '規格', '需求.md'));
    expect(text).toContain('（目前沒有記憶）');
  });

  it('彙整時保留顧問的資料說明（來源、截至日期、假設、限制與免責），可以精簡但不能刪掉', () => {
    // 2026-10-30 回覆品質抽查：多顧問時主管的最終回覆 48 則裡 0 則保留顧問寫的揭露與免責
    const text = buildManagerInstructions({ consultants: [instance({ id: 'c-1' })], memories: { rows: [], omitted: 0 }, sharedRoot: '/shared', sharedFiles: [], now: new Date() });
    expect(text).toContain('資料來源');
    expect(text).toContain('截至');
    expect(text).toContain('免責');
    expect(text).toContain('不能刪掉');
  });
});

describe('今天的日期由每次組裝時的現在時間帶入', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('主管與顧問的指示都用組裝當下的台灣日期', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-03-01T04:00:00Z'));
    // 組裝只會讀記憶索引，查不到的 id 回空索引，不需要先建資料
    const projectId = randomUUID();
    const roots = await tmpRoots();
    const [manager, consultant] = await Promise.all([
      buildManager({
        db, model: mockModel(),
        config: { PROJECT_ID: projectId, SHARED_ROOT: roots.sharedRoot },
        manager: instance({ project_id: projectId, role: 'manager', name: '主管' }),
        consultants: [instance({ name: 'A' })],
        sharedFiles: [], runner: async function* () {}, record: async () => {},
      }),
      buildConsultant({
        db, model: mockModel(),
        config: { PROJECT_ID: projectId, AGENTS_ROOT: roots.agentsRoot, SHARED_ROOT: roots.sharedRoot },
        instance: instance({ project_id: projectId }), sharedFiles: [], secrets: {},
      }),
    ]);
    await consultant.close();
    expect(manager.instructions).toContain('今天是 2027-03-01（星期一），台灣時間。');
    expect(consultant.instructions).toContain('今天是 2027-03-01（星期一），台灣時間。');
  });
});

describe('buildManager', () => {
  it('主管只有 read_file、記憶工具、assign_task、convene_discussion', async () => {
    const projectId = await seedProject(db, await seedUser(db));
    const managerId = await seedManager(db, projectId);
    const roots = await tmpRoots();
    const model = mockModel(textTurn('好的'));
    const runner: ConsultantRunner = async function* () {};
    const built = await buildManager({
      db, model,
      config: { PROJECT_ID: projectId, SHARED_ROOT: roots.sharedRoot },
      manager: instance({ id: managerId, project_id: projectId, role: 'manager', name: '主管' }),
      consultants: [instance({ id: 'c-1', name: 'A' }), instance({ id: 'c-2', name: 'B' })],
      sharedFiles: [],
      runner,
      record: async () => {},
    });
    for await (const _ of readUIMessageStream({ stream: await built.streamUI({ messages: [{ role: 'user', content: '嗨' }] }) })) { /* drain */ }
    expect(model.doStreamCalls[0].tools?.map((t) => t.name).sort()).toEqual([
      'assign_task', 'convene_discussion', 'memory_delete', 'memory_read', 'memory_write', 'read_file',
    ]);
    expect(promptText(model)).toContain('（id: c-1）');
  });

  it('過了 consultantStopAt：主管不准再用工具，要彙整已有結果', async () => {
    const projectId = await seedProject(db, await seedUser(db));
    const managerId = await seedManager(db, projectId);
    const roots = await tmpRoots();
    const model = mockModel(textTurn('總結'));
    const built = await buildManager({
      db, model,
      config: { PROJECT_ID: projectId, SHARED_ROOT: roots.sharedRoot },
      manager: instance({ id: managerId, project_id: projectId, role: 'manager', name: '主管' }),
      consultants: [instance({ id: 'c-1', name: 'A' }), instance({ id: 'c-2', name: 'B' })],
      sharedFiles: [],
      runner: async function* () {},
      record: async () => {},
      clock: { consultantWrapUpAt: Date.now() - 2, consultantStopAt: Date.now() - 1 },
    });
    for await (const _ of readUIMessageStream({ stream: await built.streamUI({ messages: [{ role: 'user', content: '嗨' }] }) })) { /* drain */ }
    expect(model.doStreamCalls[0].toolChoice).toEqual({ type: 'none' });
    expect(promptText(model)).toContain('彙整各顧問已交回的內容');
  });

  it('最後一步：主管不准再用工具，要彙整已有結果', async () => {
    const projectId = await seedProject(db, await seedUser(db));
    const managerId = await seedManager(db, projectId);
    const roots = await tmpRoots();
    const toolTurns = Array.from({ length: MAX_STEPS - 1 }, (_, i) => toolTurn('read_file', { path: 'nope.txt' }, `call-${i}`));
    const model = mockModel(...toolTurns, textTurn('總結'));
    const built = await buildManager({
      db, model,
      config: { PROJECT_ID: projectId, SHARED_ROOT: roots.sharedRoot },
      manager: instance({ id: managerId, project_id: projectId, role: 'manager', name: '主管' }),
      consultants: [instance({ id: 'c-1', name: 'A' }), instance({ id: 'c-2', name: 'B' })],
      sharedFiles: [],
      runner: async function* () {},
      record: async () => {},
    });
    for await (const _ of readUIMessageStream({ stream: await built.streamUI({ messages: [{ role: 'user', content: '嗨' }] }) })) { /* drain */ }
    expect(model.doStreamCalls[MAX_STEPS - 1].toolChoice).toEqual({ type: 'none' });
    expect(promptText(model, MAX_STEPS - 1)).toContain('工具使用次數已達上限');
    expect(promptText(model, MAX_STEPS - 1)).toContain('彙整各顧問已交回的內容');
  });
});
