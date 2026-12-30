import { env } from '@/lib/env';
import type { Db } from '@/lib/supabase/admin';
import { createE2bHost } from './e2b';
import { createSpriteHost, errorText } from './sprite';
import { STAY_AWAKE_MS, type HostName, type Liveness, type Machine, type RuntimeHost } from './types';

export function defaultHost(): HostName {
  return env.defaultRuntimeHost;
}

export function hostFor(name: HostName): RuntimeHost {
  if (name === 'sprite') return createSpriteHost();
  return createE2bHost();
}

/** sleepSoon 之後再過多久暫停 */
export const SLEEP_SOON_MS = 15_000;

/** 延長存活；失敗只警告並回 undefined */
async function tryExtend(host: Pick<RuntimeHost, 'extend'>, m: Machine, ms: number, failure: string): Promise<Liveness | undefined> {
  try {
    return await host.extend(m, ms);
  } catch (e) {
    console.warn(`[extend] ${m.host} ${m.name} ${failure}：${errorText(e)}`);
    return undefined;
  }
}

/**
 * 讓機器很快暫停（E2B 有請求時自動喚醒；Sprite 不需要，extend 什麼都不做）。建立與每次連線都會把 E2B 的逾時拉到 5～15 分鐘，
 * 營運腳本逐台處理時會同時醒著很多台，撞到 Hobby 同時 10 台的上限：連已搬好的專案都叫不醒。
 * 只能在這台確定沒人在用時呼叫（例如換資料列之前）；失敗只警告，頂多多醒幾分鐘。
 */
export async function sleepSoon(host: Pick<RuntimeHost, 'extend'>, m: Machine): Promise<void> {
  await tryExtend(host, m, SLEEP_SOON_MS, '縮短存活時間失敗，它會多醒幾分鐘');
}

/**
 * 依用途延長機器存活（見 STAY_AWAKE_MS）。失敗只警告並回 undefined（請求本身也會叫醒暫停的機器），呼叫端只需處理 'gone'。
 */
export async function keepAlive(
  host: Pick<RuntimeHost, 'extend'>, m: Machine, purpose: keyof typeof STAY_AWAKE_MS,
): Promise<Liveness | undefined> {
  return tryExtend(host, m, STAY_AWAKE_MS[purpose], '延長存活時間失敗，照樣繼續');
}

type MachineRow = { host: HostName; sprite_name: string | null; sprite_url: string | null; host_token: string | null };

/** 缺名稱或網址（還沒佈建好）回 null */
export function projectMachine(p: MachineRow): Machine | null {
  if (!p.sprite_name || !p.sprite_url) return null;
  return { host: p.host, name: p.sprite_name, url: p.sprite_url, token: p.host_token };
}

export async function loadProjectMachine(db: Db, projectId: string): Promise<Machine | null> {
  const { data, error } = await db.from('projects').select('host, sprite_name, sprite_url, host_token').eq('id', projectId).single();
  if (error) throw error;
  return projectMachine(data as MachineRow);
}
