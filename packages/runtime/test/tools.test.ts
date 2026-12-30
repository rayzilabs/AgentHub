import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bashTool, killedNote, MAX_OUTPUT, runBash, truncate } from '../src/tools/bash';
import type { z } from 'zod';
import { readFileTool, writeFileTool } from '../src/tools/files';
import { createSandbox } from '../src/sandbox';
import { tmpRoots } from './helpers';

// 工具執行選項：測試只用得到這兩個欄位
const opts = { toolCallId: 't', messages: [] } as never;
const local = createSandbox();

async function workDir() {
  const { agentsRoot } = await tmpRoots();
  const dir = path.join(agentsRoot, 'a1');
  await mkdir(dir, { recursive: true });
  return dir;
}

describe('runBash', () => {
  it('在指定目錄執行', async () => {
    const cwd = await workDir();
    await runBash(local, 'echo hi > out.txt', cwd);
    expect(await readFile(path.join(cwd, 'out.txt'), 'utf8')).toBe('hi\n');
  });

  it('非 0 結束碼回傳而不丟例外，並包含 stderr', async () => {
    const r = await runBash(local, 'echo boom >&2; exit 3', await workDir());
    expect(r.exitCode).toBe(3);
    expect(r.output).toContain('boom');
  });

  it('killedNote：只有不是我們砍的 SIGKILL 才說明可能是記憶體超過上限（所有顧問的指令合計 6 GB）', () => {
    expect(killedNote('SIGKILL', false)).toContain('記憶體超過上限');
    expect(killedNote('SIGKILL', false)).toContain('合計 6 GB');
    expect(killedNote('SIGKILL', false)).not.toContain('8 GB');
    expect(killedNote('SIGKILL', true)).toBe('');
    expect(killedNote(null, false)).toBe('');
    expect(killedNote('SIGTERM', false)).toBe('');
  });

  // Windows 的 Git Bash 把 SIGKILL 回報成結束碼 2304、signal 為 null；Sprite（Linux）才會回報 SIGKILL
  it.skipIf(process.platform === 'win32')('被 SIGKILL 終止（沙盒記憶體超過上限時核心就是這樣砍）：輸出說明原因；一般失敗不加', async () => {
    const killed = await runBash(local, 'echo 開始; kill -9 $$', await workDir());
    expect(killed.output).toContain('記憶體不足');
    const failed = await runBash(local, 'exit 3', await workDir());
    expect(failed.output).not.toContain('記憶體');
  });

  it('逾時會中止', async () => {
    const r = await runBash(local, 'sleep 5', await workDir(), 200);
    expect(r.timedOut).toBe(true);
  });

  it('多位元組輸出不會被誤判為過長', async () => {
    const r = await runBash(local, 'echo 你好', await workDir());
    expect(r.output).toBe('你好\n');
    expect(r.output).not.toContain('已截斷');
  });

  it('逾時會連子行程一起終止', async () => {
    const start = Date.now();
    const r = await runBash(local, 'sleep 5; echo x', await workDir(), 200);
    expect(r.timedOut).toBe(true);
    expect(Date.now() - start).toBeLessThan(1500);
  });

  it('逾時時，脫離行程群組的孫行程佔住 stdout 也不會卡住', async () => {
    const start = Date.now();
    const r = await runBash(local, `perl -e 'setpgrp; sleep 5' & echo started`, await workDir(), 300);
    expect(r.timedOut).toBe(true);
    expect(r.output).toContain('started');
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it('看不到 runtime 的環境變數（平台金鑰不會帶進 bash）', async () => {
    process.env.AGENTHUB_FAKE_SECRET = 'leak';
    try {
      const r = await runBash(local, 'echo "[$AGENTHUB_FAKE_SECRET]"', await workDir());
      expect(r.output.trim()).toBe('[]');
    } finally {
      delete process.env.AGENTHUB_FAKE_SECRET;
    }
  });

  it('輸出過長會截斷', async () => {
    const r = await runBash(local, `head -c 50000 /dev/zero | tr '\\0' a`, await workDir());
    expect(r.output.length).toBeLessThan(MAX_OUTPUT + 100);
    expect(r.output).toContain('已截斷');
  });
});

describe('truncate', () => {
  it('短文字不變', () => {
    expect(truncate('abc', 10)).toBe('abc');
  });
});

describe('read_file / write_file', () => {
  it('寫入時自動建立資料夾，讀取支援相對與絕對路徑', async () => {
    const cwd = await workDir();
    const w = await writeFileTool(cwd, local).execute!({ path: 'notes/a.md', content: '內容' }, opts);
    expect(w).toMatchObject({ ok: true });
    expect(await readFileTool(cwd, local).execute!({ path: 'notes/a.md' }, opts)).toEqual({ content: '內容' });
    expect(await readFileTool(cwd, local).execute!({ path: path.join(cwd, 'notes/a.md') }, opts)).toEqual({ content: '內容' });
  });

  it('寫入的內容原樣保存（多位元組、換行、引號）', async () => {
    const cwd = await workDir();
    const content = '第一行\n"引號" $變數 `反引號`\n';
    await writeFileTool(cwd, local).execute!({ path: 'q.md', content }, opts);
    expect(await readFile(path.join(cwd, 'q.md'), 'utf8')).toBe(content);
  });

  it('檔案不存在時回傳錯誤而不丟例外', async () => {
    const r = await readFileTool(await workDir(), local).execute!({ path: 'nope.txt' }, opts);
    expect(r).toHaveProperty('error');
  });

  it('讀一般文字檔只起一個沙盒行程（判斷是不是圖片與讀內容合在一起）', async () => {
    const cwd = await workDir();
    await writeFile(path.join(cwd, 'a.md'), '中文內容');
    let spawns = 0;
    const counting = { ...local, spawn: (argv: string[], o: { cwd: string }) => { spawns++; return local.spawn(argv, o); } };
    expect(await readFileTool(cwd, counting).execute!({ path: 'a.md' }, opts)).toEqual({ content: '中文內容' });
    expect(spawns).toBe(1);
  });

  it('讀取過長的檔案會截斷', async () => {
    const cwd = await workDir();
    await writeFile(path.join(cwd, 'big.txt'), 'x'.repeat(50_000));
    const r = (await readFileTool(cwd, local).execute!({ path: 'big.txt' }, opts)) as unknown as { content: string };
    expect(r.content).toContain('已截斷');
  });
});

describe('工具的 description 欄位', () => {
  it('bash 與 write_file 可選填 description，欄位說明要求寫一句中文', async () => {
    const dir = await workDir();
    for (const t of [bashTool(dir, local), writeFileTool(dir, local)]) {
      const schema = t.inputSchema as unknown as z.ZodObject<z.ZodRawShape>;
      expect((schema.shape.description as z.ZodType).description).toContain('一句中文');
      expect(schema.safeParse({ command: 'ls', path: 'a.md', content: 'b' }).success).toBe(true);
      expect(schema.safeParse({ command: 'ls', path: 'a.md', content: 'b', description: '列出檔案' }).success).toBe(true);
    }
  });
});
