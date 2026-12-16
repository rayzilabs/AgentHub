import { fileURLToPath } from 'node:url';

process.loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url)));

const { adminDb } = await import('@/lib/supabase/admin');
const { packToolboxSkill, readToolboxManifest, TOOLBOX_ROOT, toolboxZipPath } = await import('@/lib/toolbox');

const db = adminDb();
for (const entry of await readToolboxManifest(TOOLBOX_ROOT)) {
  const { bytes, skills, sha } = await packToolboxSkill(TOOLBOX_ROOT, entry.name);
  const zipPath = toolboxZipPath(entry.name, sha);

  const { data: current, error: readErr } = await db.from('toolbox_skills').select('zip_path').eq('name', entry.name).maybeSingle();
  if (readErr) throw readErr;
  if (current?.zip_path === zipPath) {
    console.log(`${entry.name}：沒有變更`);
    continue;
  }

  const { error: upErr } = await db.storage.from('skills').upload(zipPath, bytes, { contentType: 'application/zip', upsert: true });
  if (upErr) throw upErr;
  const { error: rowErr } = await db.from('toolbox_skills').upsert({
    name: entry.name,
    title: entry.title,
    summary: entry.summary,
    skills,
    zip_path: zipPath,
    updated_at: new Date().toISOString(),
  });
  if (rowErr) throw rowErr;
  console.log(`${entry.name}：已上傳 ${zipPath}`);
  // 舊 zip 保留，正在跑的 run 可能還在下載；日後再手動清理
  if (current?.zip_path) console.log(`  舊檔 ${current.zip_path} 保留，可日後清理`);
}
