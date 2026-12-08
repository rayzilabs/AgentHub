export type HireOutcome = { ok: true } | { ok: false; error: string };

/**
 * 依序加入顧問。開始前先讀專案目前的顧問：上一輪的回應可能遺失但其實已經加入，
 * 已在專案裡的直接算成功、不再呼叫 hire，避免重送時重複加入。
 */
export async function hireInOrder(
  templateIds: string[],
  hire: (templateId: string) => Promise<void>,
  hired: () => Promise<ReadonlySet<string>>,
): Promise<Map<string, HireOutcome>> {
  const already = await hired();
  const results = new Map<string, HireOutcome>();
  for (const id of templateIds) {
    if (already.has(id)) {
      results.set(id, { ok: true });
      continue;
    }
    try {
      await hire(id);
      results.set(id, { ok: true });
    } catch (err) {
      results.set(id, { ok: false, error: (err as Error).message });
    }
  }
  return results;
}
