export const SNAPSHOT_INTERVAL_MS = 200;
/** 討論的快照較大（含所有人的發言），節流得更寬 */
export const DISCUSSION_SNAPSHOT_INTERVAL_MS = 1000;

const TICK = Symbol('tick');

/**
 * 間隔內的值先壓著，間隔一到就送出最新的那個，不等來源的下一個值：
 * 來源停住時（例如顧問在等模型），畫面才會是最新狀態，不會停在被壓住之前的那一步（KAN-29）。
 */
export async function* throttle<T>(source: AsyncIterable<T>, intervalMs = SNAPSHOT_INTERVAL_MS): AsyncGenerator<T> {
  const it = source[Symbol.asyncIterator]();
  let lastEmit = 0;
  let pending: { value: T } | undefined;
  // 正在等的下一個值；送出被壓住的值時它可能還沒回來
  let next: Promise<IteratorResult<T>> | undefined;
  try {
    for (;;) {
      next ??= it.next();
      let r: IteratorResult<T> | typeof TICK;
      if (pending) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const tick = new Promise<typeof TICK>((resolve) => { timer = setTimeout(() => resolve(TICK), lastEmit + intervalMs - Date.now()); });
        r = await Promise.race([next, tick]);
        clearTimeout(timer);
      } else {
        r = await next;
      }
      if (r === TICK) {
        lastEmit = Date.now();
        const { value } = pending!;
        pending = undefined;
        yield structuredClone(value);
        continue;
      }
      next = undefined;
      if (r.done) break;
      const now = Date.now();
      if (now - lastEmit >= intervalMs) {
        lastEmit = now;
        pending = undefined;
        yield structuredClone(r.value);
      } else {
        pending = { value: r.value };
      }
    }
    if (pending) yield structuredClone(pending.value);
  } finally {
    // 還有取到一半的值時不等它（來源可能正停在等模型），讓來源在那之後自己收尾
    if (next) void next.then(() => it.return?.(), () => undefined).catch(() => undefined);
    else await it.return?.();
  }
}
