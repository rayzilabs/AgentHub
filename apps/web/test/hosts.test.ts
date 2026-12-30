import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepAlive } from '@/lib/hosts';
import type { Machine } from '@/lib/hosts/types';
import { fakeRuntimeHost } from './helpers';

const m: Machine = { host: 'e2b', name: 'sbx-1', url: 'https://8080-sbx-1.e2b.app', token: 'tok' };

describe('keepAlive', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('依用途決定延長多久：專案 5 分鐘、代管 MCP 部署 15 分鐘、代管 MCP 被呼叫 5 分鐘', async () => {
    const host = fakeRuntimeHost('e2b');
    await keepAlive(host, m, 'project');
    await keepAlive(host, m, 'mcp');
    await keepAlive(host, m, 'mcpRequest');
    expect(host.extend.mock.calls).toEqual([[m, 5 * 60_000], [m, 15 * 60_000], [m, 5 * 60_000]]);
  });

  it('回傳機器狀態，呼叫端只需處理 gone', async () => {
    const host = fakeRuntimeHost('e2b');
    host.extend.mockResolvedValue('gone');
    expect(await keepAlive(host, m, 'project')).toBe('gone');
  });

  it('延長失敗只警告（帶機器名稱）並回 undefined，讓呼叫端照樣往下做', async () => {
    const host = fakeRuntimeHost('e2b');
    host.extend.mockRejectedValue(new Error('E2B API 500'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await keepAlive(host, m, 'project')).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('sbx-1'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('E2B API 500'));
  });
});
