import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRecommender, type CatalogEntry } from '@/lib/recommend-model';

const catalog: CatalogEntry[] = [
  { ref: 'a1', name: '合約顧問', category: '法務', description: '審閱合約條款' },
];
const input = { projectName: '新供應商', problem: '要跟新供應商簽約', catalog };

const vertexReply = (payload: unknown) =>
  new Response(JSON.stringify({
    candidates: [{ content: { role: 'model', parts: [{ text: typeof payload === 'string' ? payload : JSON.stringify(payload) }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
  }), { status: 200, headers: { 'content-type': 'application/json' } });

describe('推薦顧問的模型呼叫', () => {
  beforeEach(() => { vi.stubEnv('VERTEX_API_EXPRESS_MODE_KEY', 'k'); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('回傳模型挑的 ref 與理由', async () => {
    const out = { picks: [{ ref: 'a1', reason: '審合約' }], uncovered: '' };
    const ask = createRecommender({ fetch: (async () => vertexReply(out)) as typeof fetch });
    expect(await ask(input)).toEqual(out);
  });

  it('送出的請求', async () => {
    const calls: { url: string; body: any }[] = [];
    const fake = (async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return vertexReply({ picks: [], uncovered: '' });
    }) as typeof fetch;
    await createRecommender({ fetch: fake })(input);

    expect(calls).toHaveLength(1);
    const { url, body } = calls[0];
    expect(url).toContain('models/gemini-3.8-flash:generateContent');
    expect(body.generationConfig.temperature).toBe(0);
    expect(JSON.stringify(body.generationConfig.thinkingConfig)).toMatch(/low/i);
    expect(body.generationConfig.responseSchema ?? body.generationConfig.responseJsonSchema).toBeTruthy();
    const system = JSON.stringify(body.systemInstruction);
    expect(system).toContain('分流助理');
    expect(system).toContain('不寫人名、公司名、金額');
    const user = JSON.stringify(body.contents);
    for (const s of ['專案名稱：', '顧問清單：', '使用者描述的問題：', '要跟新供應商簽約']) expect(user).toContain(s);
    expect(user).toContain('審閱合約條款');
    const text: string = body.contents[0].parts[0].text;
    const sent = JSON.parse(text.split('顧問清單：')[1].split('\n\n使用者描述的問題')[0]);
    expect(Object.keys(sent[0]).sort()).toEqual(['category', 'description', 'name', 'ref']);
  });

  it('輸出不符 schema 時丟錯', async () => {
    const ask = createRecommender({ fetch: (async () => vertexReply('{"picks":"x"}')) as typeof fetch });
    await expect(ask(input)).rejects.toThrow();
  });

  it('HTTP 錯誤時丟錯且不重試', async () => {
    const fake = vi.fn(async () => new Response(JSON.stringify({ error: { code: 429, message: 'quota', status: 'RESOURCE_EXHAUSTED' } }), { status: 429, headers: { 'content-type': 'application/json' } }));
    await expect(createRecommender({ fetch: fake as unknown as typeof fetch })(input)).rejects.toThrow();
    expect(fake).toHaveBeenCalledTimes(1);
  });

  it('逾時丟錯', async () => {
    const hang = ((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal!.reason ?? new Error('aborted')));
    })) as typeof fetch;
    const start = Date.now();
    await expect(createRecommender({ fetch: hang, timeoutMs: 50 })(input)).rejects.toThrow();
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
