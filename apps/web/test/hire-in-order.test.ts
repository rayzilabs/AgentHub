import { describe, expect, it } from 'vitest';
import { hireInOrder } from '@/lib/hire-in-order';

const none = async () => new Set<string>();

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
    await hireInOrder(['a', 'b', 'c'], hire, none);
    expect(calls).toEqual(['a', 'b', 'c']);
    expect(maxRunning).toBe(1);
  });

  it('失敗不中斷', async () => {
    const hire = async (id: string) => {
      if (id === 'b') throw new Error('請填寫金鑰：crm.TOKEN');
    };
    const result = await hireInOrder(['a', 'b', 'c'], hire, none);
    expect(result.get('a')).toEqual({ ok: true });
    expect(result.get('b')).toEqual({ ok: false, error: '請填寫金鑰：crm.TOKEN' });
    expect(result.get('c')).toEqual({ ok: true });
  });

  it('專案裡已經有的不再加入，直接算成功', async () => {
    const calls: string[] = [];
    const hire = async (id: string) => {
      calls.push(id);
    };
    const result = await hireInOrder(['a', 'b'], hire, async () => new Set(['a']));
    expect(calls).toEqual(['b']);
    expect(result.get('a')).toEqual({ ok: true });
  });

  it('回應遺失但其實已加入時，重送不會再加入一次', async () => {
    const project = new Set<string>();
    let calls = 0;
    const hire = async (id: string) => {
      calls++;
      project.add(id);
      if (calls === 1) throw new Error('Failed to fetch');
    };
    const hired = async () => new Set(project);

    const first = await hireInOrder(['a'], hire, hired);
    expect(first.get('a')).toEqual({ ok: false, error: 'Failed to fetch' });

    const retry = await hireInOrder(['a'], hire, hired);
    expect(retry.get('a')).toEqual({ ok: true });
    expect(calls).toBe(1);
  });

  it('讀不到專案目前的顧問時不加入任何人', async () => {
    const calls: string[] = [];
    const hire = async (id: string) => {
      calls.push(id);
    };
    const hired = async (): Promise<Set<string>> => {
      throw new Error('伺服器錯誤');
    };
    await expect(hireInOrder(['a'], hire, hired)).rejects.toThrow('伺服器錯誤');
    expect(calls).toEqual([]);
  });
});
