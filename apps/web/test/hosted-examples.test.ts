import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { parseArgs } from '../scripts/hosted-mcp';
import { createTemplate } from '@/lib/services/templates';
import { cleanupFailed, parseMcpJson, removeOrphanBundles, type HostedOps } from '@/lib/services/hosted-mcp';
import { seedUser, testDb } from './helpers';

const examples = fileURLToPath(new URL('../../../docs/creator/examples/', import.meta.url));
const read = (p: string) => readFileSync(`${examples}${p}`, 'utf8');

describe('代管 MCP 範本', () => {
  it('兩個範本的 mcp.json 都合格', () => {
    expect(parseMcpJson(read('hosted-python/mcp.json'))).toEqual({ runtime: 'python', start: 'python server.py', install: 'requirements.txt' });
    expect(parseMcpJson(read('hosted-node/mcp.json'))).toEqual({ runtime: 'node', start: 'node server.mjs', install: 'package.json' });
  });

  it('都驗證 X-AgentHub-Token，aud 取自 AGENTHUB_MCP_URL、iss 取自 AGENTHUB_PLATFORM_URL', () => {
    for (const file of ['hosted-python/server.py', 'hosted-node/server.mjs']) {
      const src = read(file);
      expect(src).toMatch(/x-agenthub-token/i);
      expect(src).toContain('AGENTHUB_MCP_URL');
      expect(src).toContain('AGENTHUB_PLATFORM_URL');
      expect(src).toContain('/.well-known/jwks.json');
      expect(src).toContain('ES256');
    }
    expect(read('hosted-python/requirements.txt')).toContain('mcp==2.3.0');
  });
});

describe('營運腳本 hosted-mcp.ts', () => {
  it('參數解析', () => {
    expect(parseArgs(['disable', '123e4567-e89b-12d3-a456-426614174000'])).toEqual({ cmd: 'disable', id: '123e4567-e89b-12d3-a456-426614174000' });
    expect(parseArgs(['cleanup-failed'])).toEqual({ cmd: 'cleanup-failed' });
    expect(() => parseArgs(['disable'])).toThrow('用法');
    expect(() => parseArgs(['disable', 'not-a-uuid'])).toThrow('用法');
    expect(() => parseArgs([])).toThrow('用法');
  });

  it('cleanup-failed：刪掉失敗超過 24 小時（與下架後沒刪成功）的 Sprite，sprite_name 改 null', async () => {
    const db = testDb();
    const creator = await seedUser(db);
    const t = await createTemplate(db, creator.id, {
      name: '代管顧問', description: '', category: '', domain: '', system_prompt: 'p',
      mcp_servers: [{ name: 'fin', transport: 'remote', hosted: true, required_secrets: [] }],
    });
    const old = new Date(Date.now() - 25 * 3600_000).toISOString();
    const rows = [
      { version: 1, status: 'failed', sprite_name: 'agenthub-mcp-old', deploy_started_at: old },
      { version: 2, status: 'failed', sprite_name: 'agenthub-mcp-new', deploy_started_at: new Date().toISOString() },
      { version: 3, status: 'retired', sprite_name: 'agenthub-mcp-leak', deploy_started_at: old },
      { version: 4, status: 'published', sprite_name: 'agenthub-mcp-live', deploy_started_at: old },
      { version: 5, status: 'failed', host: 'e2b', sprite_name: 'sbx-old', deploy_started_at: old },
    ];
    const { error } = await db.from('hosted_mcp_versions').insert(rows.map((r) => ({ host: 'sprite', ...r, template_id: t.id, mcp_name: 'fin', bundle_path: 'x' })));
    if (error) throw error;
    const destroyed: string[] = [];
    const ops = { destroy: async (host: string, name: string) => { destroyed.push(`${host}:${name}`); } } as unknown as HostedOps;
    // 測試打正式資料庫：只清這個範本，不碰真實版本
    expect(await cleanupFailed(db, ops, { templateId: t.id })).toMatchObject({ failed: [] });
    // 依版本的執行環境刪除
    expect(destroyed.sort()).toEqual(['e2b:sbx-old', 'sprite:agenthub-mcp-leak', 'sprite:agenthub-mcp-old']);
    const { data } = await db.from('hosted_mcp_versions').select('version, sprite_name').eq('template_id', t.id).order('version');
    expect(data!.map((r) => r.sprite_name)).toEqual([null, 'agenthub-mcp-new', null, 'agenthub-mcp-live', null]);
  });

  it('cleanup-failed：刪不掉的（Fly 403）只記錄，不擋其他台；只清掉真的刪掉的 sprite_name', async () => {
    const db = testDb();
    const creator = await seedUser(db);
    const t = await createTemplate(db, creator.id, {
      name: '代管顧問', description: '', category: '', domain: '', system_prompt: 'p',
      mcp_servers: [{ name: 'fin', transport: 'remote', hosted: true, required_secrets: [] }],
    });
    const rows = [
      { version: 1, status: 'retired', host: 'sprite', sprite_name: 'agenthub-mcp-stuck' },
      { version: 2, status: 'retired', host: 'e2b', sprite_name: 'sbx-gone' },
    ];
    const { data: inserted, error } = await db.from('hosted_mcp_versions')
      .insert(rows.map((r) => ({ ...r, template_id: t.id, mcp_name: 'fin', bundle_path: 'x' }))).select('id, version');
    if (error) throw error;
    const stuckId = inserted.find((r) => r.version === 1)!.id as string;
    const attempted: string[] = [];
    const ops = {
      destroy: async (host: string, name: string) => {
        attempted.push(`${host}:${name}`);
        if (host === 'sprite') throw new Error('403 Forbidden');
      },
    } as unknown as HostedOps;
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await cleanupFailed(db, ops, { templateId: t.id });

    expect(attempted.sort()).toEqual(['e2b:sbx-gone', 'sprite:agenthub-mcp-stuck']);
    expect(result.destroyed).toEqual(['sbx-gone']);
    expect(result.failed).toEqual([{ id: stuckId, host: 'sprite', name: 'agenthub-mcp-stuck', error: '403 Forbidden' }]);
    const { data } = await db.from('hosted_mcp_versions').select('version, sprite_name').eq('template_id', t.id).order('version');
    expect(data!.map((r) => r.sprite_name)).toEqual(['agenthub-mcp-stuck', null]);
    const message = logged.mock.calls.map((c) => c.join(' ')).join('\n');
    for (const part of [stuckId, 'sprite', 'agenthub-mcp-stuck', '403 Forbidden']) expect(message).toContain(part);
    logged.mockRestore();
  });

  it('cleanup-failed：多台機器有限並行刪除（不逐台等），每台的結果照樣記錄', async () => {
    const db = testDb();
    const creator = await seedUser(db);
    const t = await createTemplate(db, creator.id, {
      name: '代管顧問', description: '', category: '', domain: '', system_prompt: 'p',
      mcp_servers: [{ name: 'fin', transport: 'remote', hosted: true, required_secrets: [] }],
    });
    const names = Array.from({ length: 6 }, (_, i) => `sbx-${i}`);
    const { error } = await db.from('hosted_mcp_versions')
      .insert(names.map((n, i) => ({ version: i + 1, status: 'retired', host: 'e2b', sprite_name: n, template_id: t.id, mcp_name: 'fin', bundle_path: 'x' })));
    if (error) throw error;
    let inFlight = 0;
    let maxInFlight = 0;
    const ops = {
      destroy: async (_host: string, name: string) => {
        maxInFlight = Math.max(maxInFlight, ++inFlight);
        await new Promise((r) => setTimeout(r, 50));
        inFlight--;
        if (name === 'sbx-2') throw new Error('模擬失敗');
      },
    } as unknown as HostedOps;
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = await cleanupFailed(db, ops, { templateId: t.id });

    logged.mockRestore();
    expect(maxInFlight).toBeGreaterThan(1);
    expect(maxInFlight).toBeLessThanOrEqual(4);
    expect(result.destroyed.sort()).toEqual(names.filter((n) => n !== 'sbx-2'));
    expect(result.failed.map((f) => f.name)).toEqual(['sbx-2']);
  });

  it('removeOrphanBundles：刪掉範本已不存在的套件，留下還在的範本的套件', async () => {
    const db = testDb();
    const creator = await seedUser(db);
    const t = await createTemplate(db, creator.id, { name: 'x', description: '', category: '', domain: '', system_prompt: 'p', mcp_servers: [] });
    const orphan = randomUUID();
    const bucket = db.storage.from('mcp-bundles');
    for (const p of [`${t.id}/fin/1.zip`, `${orphan}/fin/1.zip`, `${orphan}/fin/2.zip`]) {
      const { error } = await bucket.upload(p, new Uint8Array([80, 75, 5, 6]), { contentType: 'application/zip' });
      if (error) throw error;
    }
    const removed = await removeOrphanBundles(db);
    expect(removed).toEqual(expect.arrayContaining([`${orphan}/fin/1.zip`, `${orphan}/fin/2.zip`]));
    expect(removed).not.toContain(`${t.id}/fin/1.zip`);
    expect((await bucket.list(t.id)).data!.map((f) => f.name)).toEqual(['fin']);
    expect((await bucket.list(orphan)).data).toEqual([]);
    await bucket.remove([`${t.id}/fin/1.zip`]);
  });
});
