import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSandbox } from '../src/sandbox';
import { expandSkill, loadSkill, skillTool, splitArgs } from '../src/tools/skill';
import type { SkillMeta } from '../src/types';
import { tmpRoots } from './helpers';

const local = createSandbox();

/** 在暫存的 skills 資料夾裡寫好每個 skill 的 SKILL.md 與其他檔案 */
async function skillsFixture(files: Record<string, string>) {
  const { agentsRoot } = await tmpRoots();
  const skillsDir = path.join(path.dirname(agentsRoot), 'skills', 'a1');
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(skillsDir, name);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return skillsDir;
}

const md = (name: string, body: string) => `---\nname: ${name}\ndescription: ${name} 的說明\n---\n\n${body}`;

describe('splitArgs', () => {
  it('以空白切分，雙引號內視為一個參數', () => {
    expect(splitArgs('a  "b c" d')).toEqual(['a', 'b c', 'd']);
    expect(splitArgs('')).toEqual([]);
  });
});

describe('expandSkill', () => {
  it('替換 ${CLAUDE_SKILL_DIR}、$ARGUMENTS[N]、$N、$ARGUMENTS', () => {
    expect(expandSkill('${CLAUDE_SKILL_DIR}/a.py $ARGUMENTS[1] $0 | $ARGUMENTS', { dir: '/s/x', args: 'p "q r"' }))
      .toBe('/s/x/a.py q r p | p "q r"');
  });

  it('超出範圍的 $N 保留原文，金額不會被吃掉；$ARGUMENTS[N] 超出範圍換成空字串', () => {
    expect(expandSkill('門檻 NT$5,000，停損 $100，[$ARGUMENTS[5]]', { dir: '/s', args: 'a' }))
      .toBe('門檻 NT$5,000，停損 $100，[]');
    expect(expandSkill("awk '{print $1}' x.csv", { dir: '/s', args: '' })).toBe("awk '{print $1}' x.csv");
  });

  it('本文沒有 $ARGUMENTS 而有參數時，最後加上 ARGUMENTS 行；沒參數則不加', () => {
    expect(expandSkill('做事', { dir: '/s', args: '台積電' })).toBe('做事\n\nARGUMENTS: 台積電');
    expect(expandSkill('做事', { dir: '/s', args: '' })).toBe('做事');
  });
});

describe('loadSkill', () => {
  const skills: SkillMeta[] = [
    { name: 'dcf', description: '估值', path: 'dcf' },
    { name: 'cmd', description: '指令', path: 'tools/cmd' },
    { name: 'bad', description: '失敗', path: 'bad' },
  ];

  it('回傳資料夾說明行加上去掉 frontmatter 的本文，本文裡的 --- 保留', async () => {
    const skillsDir = await skillsFixture({ 'dcf/SKILL.md': md('dcf', '# DCF\n\n---\n結尾') });
    const dir = path.join(skillsDir, 'dcf');
    expect(await loadSkill({ skills, skillsDir, sandbox: local, name: 'dcf' })).toEqual({
      content: `這個 skill 的資料夾：${dir}（SKILL.md 裡的相對路徑都以這裡為準）\n\n# DCF\n\n---\n結尾`,
    });
  });

  it('skill 帶 root 時從 root/<path> 讀，資料夾說明行與 ${CLAUDE_SKILL_DIR} 都是那個路徑', async () => {
    const skillsDir = await skillsFixture({ 'docx/SKILL.md': md('docx', '顧問自己的') });
    const root = path.join(path.dirname(path.dirname(skillsDir)), 'toolbox');
    await mkdir(path.join(root, 'docx'), { recursive: true });
    await writeFile(path.join(root, 'docx', 'SKILL.md'), md('docx', '工具箱的 ${CLAUDE_SKILL_DIR}/x.py'));
    const dir = path.join(root, 'docx');
    const withRoot: SkillMeta[] = [{ name: 'docx', description: '文件', path: 'docx', root }];
    expect(await loadSkill({ skills: withRoot, skillsDir, sandbox: local, name: 'docx' })).toEqual({
      content: `這個 skill 的資料夾：${dir}（SKILL.md 裡的相對路徑都以這裡為準）\n\n工具箱的 ${dir}/x.py`,
    });
  });

  it('接受 BOM 與 Windows 換行的 frontmatter', async () => {
    const skillsDir = await skillsFixture({ 'dcf/SKILL.md': `﻿${md('dcf', '本文')}`.replace(/\n/g, '\r\n') });
    const r = (await loadSkill({ skills, skillsDir, sandbox: local, name: 'dcf' })) as { content: string };
    expect(r.content.endsWith('\n\n本文')).toBe(true);
    expect(r.content).not.toContain('name: dcf');
  });

  it('執行 !`指令`，以 skill 資料夾為工作目錄，參數先替換再執行', async () => {
    const skillsDir = await skillsFixture({
      'tools/cmd/SKILL.md': md('cmd', '值：!`cat data.txt`，參數：!`echo $0`'),
      'tools/cmd/data.txt': '42\n',
    });
    const r = (await loadSkill({ skills, skillsDir, sandbox: local, name: 'cmd', args: '台積電' })) as { content: string };
    expect(r.content).toContain('值：42，參數：台積電');
  });

  it('指令失敗換成 [指令失敗：…]，工具本身不失敗', async () => {
    const skillsDir = await skillsFixture({ 'bad/SKILL.md': md('bad', 'A !`exit 3` B') });
    const r = (await loadSkill({ skills, skillsDir, sandbox: local, name: 'bad' })) as { content: string };
    expect(r.content).toContain('A [指令失敗：結束碼 3] B');
  });

  it('指令逾時換成 [指令失敗：逾時]', async () => {
    const skillsDir = await skillsFixture({ 'bad/SKILL.md': md('bad', 'A !`sleep 5` B') });
    const r = (await loadSkill({ skills, skillsDir, sandbox: local, name: 'bad', commandTimeoutMs: 200 })) as { content: string };
    expect(r.content).toContain('A [指令失敗：逾時] B');
  });

  it('run 中止時立刻打斷 !`指令`，不等指令逾時', async () => {
    const skillsDir = await skillsFixture({ 'bad/SKILL.md': md('bad', 'A !`sleep 5` B') });
    const t = skillTool({ skills, skillsDir, sandbox: local });
    const started = Date.now();
    const r = (await t.execute!({ name: 'bad' }, { toolCallId: 't', messages: [], abortSignal: AbortSignal.timeout(100) } as never)) as { content: string };
    expect(Date.now() - started).toBeLessThan(3000);
    expect(r.content).toContain('A [指令失敗：已中止] B');
  });

  it('run 已中止：剩下的 !`指令` 不再開程序', async () => {
    const skillsDir = await skillsFixture({ 'bad/SKILL.md': md('bad', 'A !`echo 1` B !`echo 2`') });
    let spawned = 0;
    const counting = { ...local, spawn: (...a: Parameters<typeof local.spawn>) => { spawned++; return local.spawn(...a); } };
    const r = (await loadSkill({ skills, skillsDir, sandbox: counting, name: 'bad', abortSignal: AbortSignal.abort() })) as { content: string };
    expect(r.content).toContain('A [指令失敗：已中止] B [指令失敗：已中止]');
    expect(spawned).toBe(0);
  });

  it('找不到名稱時回傳錯誤並列出可用名稱', async () => {
    const skillsDir = await skillsFixture({});
    expect(await loadSkill({ skills, skillsDir, sandbox: local, name: 'nope' }))
      .toEqual({ error: '找不到 skill「nope」。可用的 skills：dcf、cmd、bad' });
  });

  it('SKILL.md 讀不到時回傳錯誤', async () => {
    const skillsDir = await skillsFixture({});
    const r = (await loadSkill({ skills, skillsDir, sandbox: local, name: 'dcf' })) as { error: string };
    expect(r.error).toMatch(/^讀不到 skill「dcf」的 SKILL\.md：/);
  });

  it('超過 60000 字元截斷', async () => {
    const skillsDir = await skillsFixture({ 'dcf/SKILL.md': md('dcf', 'x'.repeat(70_000)) });
    const r = (await loadSkill({ skills, skillsDir, sandbox: local, name: 'dcf' })) as { content: string };
    expect(r.content).toContain('已截斷');
    expect(r.content.length).toBeLessThan(61_000);
  });
});
