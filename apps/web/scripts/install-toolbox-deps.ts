// 用法：cd apps/web && pnpm exec tsx scripts/install-toolbox-deps.ts
// 既有 E2B 沙盒補裝官方工具箱需要的套件（新建的機器由範本預裝）。逐台處理，不重建機器；Sprite 專案略過。
import { fileURLToPath } from 'node:url';

process.loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url)));

const { adminDb } = await import('@/lib/supabase/admin');
const { hostFor, projectMachine, sleepSoon } = await import('@/lib/hosts');
const { shellQuote } = await import('@/lib/project-runtime');
const { TOOLBOX_DEPS_SCRIPT } = await import('@/lib/toolbox-deps');

const db = adminDb();
const { data: projects, error } = await db.from('projects').select('id, host, sprite_name, sprite_url, host_token').eq('sprite_status', 'ready');
if (error) throw error;

const failed: string[] = [];
for (const p of projects) {
  if (p.host !== 'e2b') {
    console.log(`略過 ${p.id}（${p.host}）`);
    continue;
  }
  try {
    const m = projectMachine(p);
    if (!m) throw new Error('專案沒有機器名稱或網址');
    const host = hostFor(m.host);
    const wasPaused = (await host.status(m)) === 'paused';
    await host.exec(m, `sudo -n bash -c ${shellQuote(TOOLBOX_DEPS_SCRIPT)}`, { timeoutMs: 900_000 });
    // 原本暫停的（沒人在用）裝好就讓它很快再睡，免得同時醒著的台數撞到 E2B 的上限；醒著的不動
    if (wasPaused) await sleepSoon(host, m);
    console.log(`已補裝 ${p.id}`);
  } catch (e) {
    failed.push(p.id);
    console.error(`補裝失敗 ${p.id}：`, e instanceof Error ? e.message : e);
  }
}

if (failed.length > 0) {
  console.error(`${failed.length} 個專案補裝失敗：${failed.join(', ')}`);
  process.exit(1);
}
