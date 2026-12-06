import { wrapLanguageModel, type LanguageModelMiddleware } from 'ai';
import { deadline, DeadlineError } from './deadline';
import { errorText, isQuotaError } from './errors';

type WrapStream = NonNullable<LanguageModelMiddleware['wrapStream']>;
type Model = Parameters<WrapStream>[0]['model'];
type Params = Parameters<WrapStream>[0]['params'];
type StreamResult = Awaited<ReturnType<WrapStream>>;
type Part = StreamResult['stream'] extends ReadableStream<infer P> ? P : never;

/** 等第一段內容的上限：Vertex 實測最慢約 47 秒（KAN-29），超過就當作卡住，改用下一個模型 */
const FIRST_RESPONSE_MS = 90_000;
/** 第一段內容超過這麼久才來，寫進日誌，事後查得到上游變慢 */
const SLOW_RESPONSE_MS = 30_000;

const seconds = (ms: number) => (ms / 1000).toFixed(1);

/**
 * 呼叫一次模型，等到第一段內容（stream-start 不算）才回傳；時限內沒等到就中止這次請求並丟出 DeadlineError。
 * 時限只管第一段內容：之後串流多久都不受限制，長回答不會被切斷。
 */
async function firstResponse(model: Model, params: Params, limitMs: number): Promise<{ result: StreamResult; first: Part[] }> {
  const d = deadline(limitMs, `模型 ${model.modelId}`, params.abortSignal);
  try {
    const result = await Promise.race([model.doStream({ ...params, abortSignal: d.signal }), d.expired]);
    const reader = result.stream.getReader();
    const first: Part[] = [];
    for (;;) {
      const r = await Promise.race([reader.read(), d.expired]).catch((e: unknown) => {
        reader.cancel(e).catch(() => undefined);
        throw e;
      });
      if (r.done) break;
      first.push(r.value);
      if (r.value.type !== 'stream-start') break;
    }
    reader.releaseLock();
    return { result, first };
  } finally {
    d.clear();
  }
}

/**
 * 把已經讀出來的第一段放回串流開頭，並補上實際回答的模型（Gemini 的 response-metadata 不帶 modelId，step.response.modelId 才記得到）。
 * 補的 response-metadata 排在 stream-start 之後：AI SDK 看到第一個非 stream-start 的部分就送出 start-step，warnings 要先到。
 */
function replay(result: StreamResult, first: Part[], modelId: string): StreamResult {
  const at = first[0]?.type === 'stream-start' ? 1 : 0;
  const head = [...first.slice(0, at), { type: 'response-metadata', modelId } as Part, ...first.slice(at)];
  const stream = result.stream.pipeThrough(new TransformStream<Part, Part>({
    start(c) {
      for (const p of head) c.enqueue(p);
    },
  }));
  return { ...result, stream };
}

/**
 * 模型忙線（429／RESOURCE_EXHAUSTED，Google 共用容量塞車）或超過首回應時限時，依序改用備援模型。
 * 只在還沒開始串流前換；串流中途的錯誤和其他錯誤照原樣丟出（先寫日誌）。全部忙線時丟出最後一個錯誤，
 * 讓 AI SDK 的 maxRetries 退避後再從主模型試；只要有模型逾時就丟出一般錯誤，不再重試（最壞是每個模型各等一次）。
 * 跨模型接手含 thoughtSignature 的歷史已用真的 Vertex 驗證可行。只包串流：runtime 的 agent 都用串流呼叫模型。
 * firstResponseMs、slowMs 只給測試替換。
 */
export function withFallbacks(primary: Model, fallbacks: Model[], opts: { firstResponseMs?: number; slowMs?: number } = {}): Model {
  const models = [primary, ...fallbacks];
  const limitMs = opts.firstResponseMs ?? FIRST_RESPONSE_MS;
  const slowMs = opts.slowMs ?? SLOW_RESPONSE_MS;
  return wrapLanguageModel({
    model: primary,
    middleware: {
      wrapStream: async ({ params }) => {
        let timeout: DeadlineError | undefined;
        for (let i = 0; ; i++) {
          const model = models[i];
          const started = Date.now();
          try {
            const { result, first } = await firstResponse(model, params, limitMs);
            const took = Date.now() - started;
            if (took >= slowMs) console.warn(`[model] ${model.modelId} 第一個回應花了 ${seconds(took)} 秒`);
            return replay(result, first, model.modelId);
          } catch (e) {
            if (params.abortSignal?.aborted) throw e;
            if (e instanceof DeadlineError) timeout = e;
            const next = models[i + 1];
            if (next && (e === timeout || isQuotaError(e))) {
              console.warn(`[model] ${model.modelId} → ${next.modelId}：${errorText(e)}`);
              continue;
            }
            if (!isQuotaError(e)) {
              console.warn(`[model] ${model.modelId} 失敗（${seconds(Date.now() - started)} 秒）：${errorText(e)}`);
            }
            // 這次呼叫有模型逾時過就不交給 AI SDK 重試：重試會從主模型開始，再各等一輪時限
            throw timeout ? new Error(`${errorText(timeout)}，請稍後再試`, { cause: e }) : e;
          }
        }
      },
    },
  });
}
