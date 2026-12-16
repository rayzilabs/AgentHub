import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { packToolboxSkill, readToolboxManifest, TOOLBOX_ROOT, toolboxZipPath } from '@/lib/toolbox';

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0)) rmSync(d, { recursive: true, force: true });
});

function fakeRoot(skills: Record<string, string[]>) {
  const root = mkdtempSync(path.join(tmpdir(), 'toolbox-'));
  tmps.push(root);
  for (const [dir, names] of Object.entries(skills)) {
    mkdirSync(path.join(root, dir), { recursive: true });
    for (const n of names) {
      writeFileSync(path.join(root, dir, 'SKILL.md'), `---\nname: ${n}\ndescription: 測試 ${n}\n---\n內容\n`);
    }
  }
  return root;
}

describe('packToolboxSkill', () => {
  it('docx：只有一個 skill、含 LICENSE.txt、不含差異 md', async () => {
    const { bytes, skills } = await packToolboxSkill(TOOLBOX_ROOT, 'docx');
    expect(skills).toHaveLength(1);
    expect(skills[0]).toMatchObject({ name: 'docx', path: 'docx' });
    expect(skills[0].description.length).toBeGreaterThan(0);
    const files = Object.keys(unzipSync(bytes));
    expect(files).toContain('docx/LICENSE.txt');
    expect(files).toContain('docx/SKILL.md');
    expect(files.some((f) => f.includes('差異'))).toBe(false);
    expect(files.some((f) => /__pycache__|\.pyc$|\.DS_Store/.test(f))).toBe(false);
  });

  it('同內容打包兩次 sha 相同', async () => {
    const a = await packToolboxSkill(TOOLBOX_ROOT, 'pdf');
    const b = await packToolboxSkill(TOOLBOX_ROOT, 'pdf');
    expect(a.sha).toBe(b.sha);
    expect(a.sha).toMatch(/^[0-9a-f]{64}$/);
  });

  it('資料夾裡有兩個 skill 時丟錯', async () => {
    const root = fakeRoot({ foo: ['foo'] });
    mkdirSync(path.join(root, 'foo', 'extra'));
    writeFileSync(path.join(root, 'foo', 'extra', 'SKILL.md'), '---\nname: extra\ndescription: x\n---\n');
    await expect(packToolboxSkill(root, 'foo')).rejects.toThrow('工具箱 foo 必須剛好有一個名為 foo 的 skill');
  });

  it('skill 名稱與資料夾不符時丟錯', async () => {
    const root = fakeRoot({ foo: ['bar'] });
    await expect(packToolboxSkill(root, 'foo')).rejects.toThrow('工具箱 foo 必須剛好有一個名為 foo 的 skill');
  });
});

describe('toolbox 其他', () => {
  it('toolboxZipPath', () => {
    expect(toolboxZipPath('docx', 'abc')).toBe('toolbox/docx/abc.zip');
  });

  it('readToolboxManifest 讀到四筆', async () => {
    const m = await readToolboxManifest(TOOLBOX_ROOT);
    expect(m.map((e) => e.name)).toEqual(['docx', 'pdf', 'pptx', 'xlsx']);
  });
});
