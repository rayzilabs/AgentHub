import { APICallError, streamText } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUSY_ERROR, modelErrorText } from '../src/errors';
import { withFallbacks } from '../src/model-fallback';
import { errorAfterTextTurn, hangAfterStartTurn, hangingModel, quotaError as busy, textTurn } from './mock-model';

const invalid = () => new APICallError({
  message: 'Invalid argument', url: 'https://platform/api/runtime/model', requestBodyValues: {}, statusCode: 400, isRetryable: false,
});

function model(modelId: string, answer: string | Error | ReturnType<typeof textTurn>) {
  return new MockLanguageModelV4({
    modelId,
    doStream: async () => {
      if (answer instanceof Error) throw answer;
      return typeof answer === 'string' ? textTurn(answer) : answer;
    },
  });
}

async function run(
  primary: MockLanguageModelV4, fallbacks: MockLanguageModelV4[], maxRetries = 0, opts?: Parameters<typeof withFallbacks>[2],
) {
  let error: unknown;
  const modelIds: string[] = [];
  const result = streamText({
    model: withFallbacks(primary, fallbacks, opts),
    prompt: '你好',
    maxRetries,
    onError: ({ error: e }) => { error = e; },
    onStepFinish: (step) => { modelIds.push(step.response.modelId); },
  });
  const text = await Promise.resolve(result.text).catch(() => '');
  return { text, error, modelIds };
}

describe('withFallbacks', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('主模型忙線（429）：改用第一個備援，回答備援的內容並記下實際回答的模型', async () => {
    const fallback = model('gemini-3.8-flash', '備援回答');
    const { text, modelIds } = await run(model('gemini-3.7-flash', busy()), [fallback, model('gemini-3.5-flash', '不該用到')]);
    expect(text).toBe('備援回答');
    expect(modelIds).toEqual(['gemini-3.8-flash']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('gemini-3.7-flash → gemini-3.8-flash'));
  });

  it('主模型與第一個備援都忙線：改用第二個備援', async () => {
    const { text, modelIds } = await run(model('a', busy()), [model('b', busy()), model('c', '第二備援')]);
    expect(text).toBe('第二備援');
    expect(modelIds).toEqual(['c']);
  });

  it('全部忙線：丟出最後一個模型的錯誤，交給使用者時換成稍後再試', async () => {
    const last = busy();
    const { error } = await run(model('a', busy()), [model('b', busy()), model('c', last)]);
    expect(error).toBe(last);
    expect(modelErrorText(error)).toBe(BUSY_ERROR);
  });

  it('全部忙線後，AI SDK 退避重試時重新從主模型開始', async () => {
    const calls: string[] = [];
    const queued = (modelId: string, ...answers: (string | Error)[]) => new MockLanguageModelV4({
      modelId,
      doStream: async () => {
        calls.push(modelId);
        const answer = answers.shift()!;
        if (answer instanceof Error) throw answer;
        return textTurn(answer);
      },
    });
    const { text, modelIds } = await run(
      queued('a', busy(true), '主模型恢復'), [queued('b', busy(true)), queued('c', busy(true))], 1,
    );
    expect(calls).toEqual(['a', 'b', 'c', 'a']);
    expect(text).toBe('主模型恢復');
    expect(modelIds).toEqual(['a']);
  });

  it('不是忙線的錯誤（例如 400）：不換模型，記下模型與錯誤後原樣丟出', async () => {
    const bad = invalid();
    const fallback = model('b', '不該用到');
    const { error } = await run(model('a', bad), [fallback]);
    expect(error).toBe(bad);
    expect(fallback.doStreamCalls).toHaveLength(0);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/\[model\] a .*Invalid argument/));
  });

  it('主模型超過首回應時限沒有回應：改用備援，並記下警告', async () => {
    const { text, modelIds } = await run(hangingModel('a'), [model('b', '備援回答')], 0, { firstResponseMs: 50 });
    expect(text).toBe('備援回答');
    expect(modelIds).toEqual(['b']);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/a → b.*沒有回應/));
  });

  it('已回應但第一段內容一直沒來，也算首回應逾時', async () => {
    const { text } = await run(model('a', hangAfterStartTurn()), [model('b', '備援回答')], 0, { firstResponseMs: 50 });
    expect(text).toBe('備援回答');
  });

  it('第一段內容來了之後，串流再久都不受首回應時限影響（長回答不會被誤殺）', async () => {
    const fallback = model('b', '不該用到');
    const long = '這是一段要慢慢串流的長回答';
    // 每個字隔 20 毫秒，整段遠超過 50 毫秒的首回應時限
    const primary = model('a', textTurn(long, 20));
    const { text, error } = await run(primary, [fallback], 0, { firstResponseMs: 50 });
    expect(error).toBeUndefined();
    expect(text).toBe(long);
    expect(fallback.doStreamCalls).toHaveLength(0);
    // mock 不理會中止，所以還要確認時限沒有在串流途中中止請求（真的 Vertex 會被切斷）
    expect(primary.doStreamCalls[0].abortSignal?.aborted).toBe(false);
  });

  it('全部超過首回應時限：丟出說明哪個模型多久沒有回應的錯誤，AI SDK 不再重試', async () => {
    const a = hangingModel('a');
    const b = model('b', hangAfterStartTurn());
    const { error } = await run(a, [b], 2, { firstResponseMs: 50 });
    expect(modelErrorText(error)).toBe('模型 b 超過 0.05 秒沒有回應，請稍後再試');
    expect(a.doStreamCalls).toHaveLength(1);
    expect(b.doStreamCalls).toHaveLength(1);
  });

  it('有模型逾時、最後一個忙線：AI SDK 也不再重試（重試會從主模型再等一輪時限）', async () => {
    const a = hangingModel('a');
    const b = model('b', busy(true));
    const { error } = await run(a, [b], 2, { firstResponseMs: 50 });
    expect(modelErrorText(error)).toBe('模型 a 超過 0.05 秒沒有回應，請稍後再試');
    expect(a.doStreamCalls).toHaveLength(1);
    expect(b.doStreamCalls).toHaveLength(1);
  });

  it('使用者停止：不換備援，也不記成模型失敗', async () => {
    const primary = new MockLanguageModelV4({
      modelId: 'a',
      doStream: ({ abortSignal }) => new Promise((_, reject) => {
        abortSignal?.addEventListener('abort', () => reject(new Error('Request was aborted')));
      }),
    });
    const fallback = model('b', '不該用到');
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 10);
    const result = streamText({
      model: withFallbacks(primary, [fallback], { firstResponseMs: 1000 }),
      prompt: '你好', maxRetries: 0, abortSignal: stop.signal,
    });
    await Promise.resolve(result.text).catch(() => '');
    expect(fallback.doStreamCalls).toHaveLength(0);
    expect(warn).not.toHaveBeenCalledWith(expect.stringMatching(/→|失敗/));
  });

  it('stream-start 的 warnings 帶到 start-step（補上的 response-metadata 排在它後面）', async () => {
    const warnings = [{ type: 'other', message: '不支援的參數' }];
    const withWarnings = { stream: textTurn('好').stream.pipeThrough(new TransformStream({
      start(c) { c.enqueue({ type: 'stream-start', warnings }); },
    })) };
    const result = streamText({ model: withFallbacks(model('a', withWarnings), []), prompt: '你好', maxRetries: 0 });
    const parts: any[] = [];
    for await (const p of result.fullStream) parts.push(p);
    expect(parts.find((p) => p.type === 'start-step')?.warnings).toEqual(warnings);
  });

  it('首回應超過慢請求門檻：照常回答，並記下花了多久', async () => {
    const slow = new MockLanguageModelV4({
      modelId: 'a',
      doStream: async () => {
        await new Promise((r) => setTimeout(r, 60));
        return textTurn('慢慢來');
      },
    });
    const { text } = await run(slow, [], 0, { slowMs: 20 });
    expect(text).toBe('慢慢來');
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/\[model\] a 第一個回應花了 \d+(\.\d+)? 秒/));
  });

  it('串流已經開始輸出後才出錯：不換模型', async () => {
    const fallback = model('b', '不該用到');
    const { error } = await run(model('a', errorAfterTextTurn('一半', 'RESOURCE_EXHAUSTED')), [fallback]);
    expect(String(error)).toContain('RESOURCE_EXHAUSTED');
    expect(fallback.doStreamCalls).toHaveLength(0);
  });

  it('主模型正常：記下主模型的 id', async () => {
    const { text, modelIds } = await run(model('gemini-3.7-flash', '主模型回答'), [model('b', '不該用到')]);
    expect(text).toBe('主模型回答');
    expect(modelIds).toEqual(['gemini-3.7-flash']);
  });
});
