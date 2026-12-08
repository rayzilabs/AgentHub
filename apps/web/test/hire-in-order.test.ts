import { describe, expect, it } from 'vitest';
import { hireInOrder } from '@/lib/hire-in-order';

describe('hireInOrder', () => {
  it('依序呼叫', async () => {
    const calls: string[] = [];
    let running = 0;
    let maxRunning = 0;
    const hire = async (id: string) => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      calls.push(id);
      await new Promise((r) => setTimeout(r, 5));
      running--;
    };
    await hireInOrder(['a', 'b', 'c'], hire, new Set());
    expect(calls).toEqual(['a', 'b', 'c']);
    expect(maxRunning).toBe(1);
  });

  it('失敗不中斷', async () => {
    const hire = async (id: string) => {
      if (id === 'b') throw new Error('請填寫金鑰：crm.TOKEN');
    };
    const result = await hireInOrder(['a', 'b', 'c'], hire, new Set());
    expect(result.get('a')).toEqual({ ok: true });
    expect(result.get('b')).toEqual({ ok: false, error: '請填寫金鑰：crm.TOKEN' });
    expect(result.get('c')).toEqual({ ok: true });
  });

  it('跳過已加入的', async () => {
    const calls: string[] = [];
    const hire = async (id: string) => {
      calls.push(id);
    };
    const result = await hireInOrder(['a', 'b'], hire, new Set(['a']));
    expect(calls).toEqual(['b']);
    expect(result.has('a')).toBe(false);
  });
});
