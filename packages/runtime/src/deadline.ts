/**
 * 一段工作的時限：signal 交給底層請求（逾時或上層中止時都會中止），expired 在逾時時以 label 的錯誤 reject。
 * 用 race(工作, expired) 判定逾時，不依賴底層理會中止訊號；做完一定要呼叫 clear。
 */
export function deadline(ms: number, label: string, parent?: AbortSignal) {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const e = new DeadlineError(`${label} 超過 ${ms / 1000} 秒沒有回應`);
      // 先 reject 再中止：中止會讓底層請求同步以「已中止」失敗，race 要先拿到逾時的錯誤
      reject(e);
      abort.abort(e);
    }, ms);
  });
  expired.catch(() => undefined);
  return {
    signal: parent ? AbortSignal.any([parent, abort.signal]) : abort.signal,
    expired,
    clear: () => clearTimeout(timer),
  };
}

export class DeadlineError extends Error {}

/** promise 在 ms 內沒完成就以「label 超過 N 秒沒有回應」reject */
export async function withTimeout<T>(promise: PromiseLike<T>, ms: number, label: string): Promise<T> {
  const d = deadline(ms, label);
  try {
    return await Promise.race([promise, d.expired]);
  } finally {
    d.clear();
  }
}
