export type HireOutcome = { ok: true } | { ok: false; error: string };

export async function hireInOrder(
  templateIds: string[],
  hire: (templateId: string) => Promise<void>,
  done: ReadonlySet<string>,
): Promise<Map<string, HireOutcome>> {
  const results = new Map<string, HireOutcome>();
  for (const id of templateIds) {
    if (done.has(id)) continue;
    try {
      await hire(id);
      results.set(id, { ok: true });
    } catch (err) {
      results.set(id, { ok: false, error: (err as Error).message });
    }
  }
  return results;
}
