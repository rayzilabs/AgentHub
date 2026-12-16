import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';
import { parseSkillsZip, type SkillMeta } from '@/lib/skills-zip';

export type ToolboxEntry = { name: string; title: string; summary: string };

/** repo 的 toolbox/ 絕對路徑 */
export const TOOLBOX_ROOT = fileURLToPath(new URL('../../../toolbox', import.meta.url));

/** 打包時略過：快取檔與編輯器雜訊 */
const JUNK = /(^|\/)(__pycache__|\.DS_Store)(\/|$)|\.pyc$/;
/** 固定時間戳，同內容才會得到同一個 sha */
const FIXED_MTIME = new Date('2020-01-01T00:00:00Z');

export async function readToolboxManifest(root: string): Promise<ToolboxEntry[]> {
  return JSON.parse(await readFile(path.join(root, 'toolbox.json'), 'utf8')) as ToolboxEntry[];
}

async function walk(dir: string, prefix: string, out: string[]): Promise<void> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const rel = `${prefix}/${e.name}`;
    if (JUNK.test(rel)) continue;
    if (e.isDirectory()) await walk(path.join(dir, e.name), rel, out);
    else if (e.isFile()) out.push(rel);
  }
}

export async function packToolboxSkill(
  root: string,
  name: string,
): Promise<{ bytes: Uint8Array; skills: SkillMeta[]; sha: string }> {
  const paths: string[] = [];
  await walk(path.join(root, name), name, paths);
  paths.sort();
  const entries: Record<string, [Uint8Array, { mtime: Date; level: 6 }]> = {};
  for (const p of paths) {
    entries[p] = [new Uint8Array(await readFile(path.join(root, p))), { mtime: FIXED_MTIME, level: 6 }];
  }
  const bytes = zipSync(entries);
  const skills = parseSkillsZip(bytes);
  if (skills.length !== 1 || skills[0].name !== name) {
    throw new Error(`工具箱 ${name} 必須剛好有一個名為 ${name} 的 skill`);
  }
  return { bytes, skills, sha: createHash('sha256').update(bytes).digest('hex') };
}

export function toolboxZipPath(name: string, sha: string): string {
  return `toolbox/${name}/${sha}.zip`;
}
