import { wrapLanguageModel, type LanguageModelMiddleware } from 'ai';
import { errorText, isQuotaError } from './errors';

type WrapStream = NonNullable<LanguageModelMiddleware['wrapStream']>;
type Model = Parameters<WrapStream>[0]['model'];
type Params = Parameters<WrapStream>[0]['params'];
type StreamResult = Awaited<ReturnType<WrapStream>>;
type Part = StreamResult['stream'] extends ReadableStream<infer P> ? P : never;

/** 等第一段內容的上限：Vertex 實測最慢約 47 秒（KAN-29），超過就當作卡住，改用下一個模型 */
export const FIRST_RESPONSE_MS = 90_000;
/** 第一段內容超過這麼久才來，寫進日誌，事後查得到上游變慢 */
export const SLOW_RESPONSE_MS = 30_000;

/** 首回應逾時：視同忙線，換下一個模型；全部逾時時這個訊息會交給使用者與主管 */
class FirstResponseTimeout extends Error {
  constructor(modelId: string, ms: number) {
    super(`模型 ${modelId} 超過 ${ms / 1000} 秒沒有回應，請稍後再試`);
  }
}

const seconds = (ms: number) => (ms / 1000).toFixed(1);

/**
 * 呼叫一次模型，等到第一段內容（stream-start 不算）才回傳；時限內沒等到就中止這次請求並丟出 FirstResponseTimeout。
 * 時限只管第一段內容：之後串流多久都不受限制，長回答不會被切斷。
 * 以 race 判定逾時，不依賴模型理會中止訊號。
 */
async function firstResponse(model: Model, params: Params, limitMs: number): Promise<{ result: StreamResult; first: Part[] }> {
  const abort = new AbortController();
  const signal = params.abortSignal ? AbortSignal.any([params.abortSignal, abort.signal]) : abort.signal;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const e = new FirstResponseTimeout(model.modelId, limitMs);
      abort.abort(e);
      reject(e);
    }, limitMs);
  });
  try {
    const result = await Promise.race([model.doStream({ ...params, abortSignal: signal }), timeout]);
    const reader = result.stream.getReader();
    const first: Part[] = [];
    for (;;) {
      const r = await Promise.race([reader.read(), timeout]).catch((e: unknown) => {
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
    clearTimeout(timer);
  }
}

/** 把已經讀出來的第一段放回串流開頭，並補上實際回答的模型（Gemini 的 response-metadata 不帶 modelId，step.response.modelId 才記得到） */
function replay(result: StreamResult, first: Part[], modelId: string): StreamResult {
  const stream = result.stream.pipeThrough(new TransformStream<Part, Part>({
    start(c) {
      c.enqueue({ type: 'response-metadata', modelId } as Part);
      for (const p of first) c.enqueue(p);
    },
  }));
  return { ...result, stream };
}

export type FallbackOptions = { firstResponseMs?: number; slowMs?: number };

/**
 * 模型忙線（429／RESOURCE_EXHAUSTED，Google 共用容量塞車）或超過首回應時限時，依序改用備援模型。
 * 只在還沒開始串流前換；串流中途的錯誤和其他錯誤照原樣丟出（先寫日誌）。全部忙線時丟出最後一個錯誤，
 * 讓 AI SDK 的 maxRetries 退避後再從主模型試；全部逾時則丟出一般錯誤，不再重試（最壞是每個模型各等一次）。
 * 跨模型接手含 thoughtSignature 的歷史已用真的 Vertex 驗證可行。只包串流：runtime 的 agent 都用串流呼叫模型。
 */
export function withFallbacks(primary: Model, fallbacks: Model[], opts: FallbackOptions = {}): Model {
  const models = [primary, ...fallbacks];
  const limitMs = opts.firstResponseMs ?? FIRST_RESPONSE_MS;
  const slowMs = opts.slowMs ?? SLOW_RESPONSE_MS;
  return wrapLanguageModel({
    model: primary,
    middleware: {
      wrapStream: async ({ params }) => {
        for (let i = 0; ; i++) {
          const model = models[i];
          const started = Date.now();
          try {
            const { result, first } = await firstResponse(model, params, limitMs);
            const took = Date.now() - started;
            if (took >= slowMs) console.warn(`[model] ${model.modelId} 第一個回應花了 ${seconds(took)} 秒`);
            return replay(result, first, model.modelId);
          } catch (e) {
            const next = models[i + 1];
            const switchable = e instanceof FirstResponseTimeout || isQuotaError(e);
            if (next && switchable) {
              console.warn(`[model] ${model.modelId} → ${next.modelId}：${errorText(e)}`);
              continue;
            }
            if (!isQuotaError(e) && !params.abortSignal?.aborted) console.warn(`[model] ${model.modelId} 失敗（${seconds(Date.now() - started)} 秒）：${errorText(e)}`);
            throw e;
          }
        }
      },
    },
  });
}
