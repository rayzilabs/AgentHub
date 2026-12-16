// 用法：cd apps/web && pnpm exec tsx scripts/install-toolbox-deps.ts
// 既有 E2B 沙盒補裝官方工具箱需要的套件（新建的機器由範本預裝）。逐台處理，不重建機器；Sprite 專案略過。
import { fileURLToPath } from 'node:url';

process.loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url)));

const { adminDb } = await import('@/lib/supabase/admin');
const { hostFor, projectMachine } = await import('@/lib/hosts');
const { installToolboxDeps } = await import('@/lib/toolbox-deps');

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
    await installToolboxDeps(hostFor(m.host), m);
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
