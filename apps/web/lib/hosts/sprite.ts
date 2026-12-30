import { posix } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { APIError, SpritesClient, type Sprite } from '@fly/sprites';
import { env } from '@/lib/env';
import type { Liveness, Machine, RuntimeHost, ServiceSpec } from './types';

/** SDK 的 APIError 會把 API 回傳的錯誤物件當成 message（變成 "[object Object]"），改取裡面的訊息與狀態碼。 */
export function errorText(e: unknown): string {
  if (e instanceof APIError) {
    const detail = e.errorCode as unknown;
    const message = detail && typeof detail === 'object' && 'message' in detail ? String(detail.message) : e.message;
    return e.statusCode ? `Sprites API ${e.statusCode}：${message}` : message;
  }
  return e instanceof Error ? e.message : String(e);
}

/** Sprites API 偶爾回 5xx（例如 internal_error），稍後重試通常就會成功。 */
export async function retryTransient<T>(fn: () => Promise<T>, delayMs = 2000, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      const transient = e instanceof APIError && e.statusCode !== undefined && e.statusCode >= 500;
      if (!transient || attempt >= attempts) throw e;
      await sleep(delayMs);
    }
  }
}

/** Sprites API 回 404 時 SDK 一律丟出帶 statusCode 的 APIError；訊息比對只作為保守的備援（不比對 "404"，UUID 可能含這三個字）。 */
export function isNotFound(e: unknown): boolean {
  if (e instanceof APIError && e.statusCode !== undefined) return e.statusCode === 404;
  return /\bnot found\b/i.test(errorText(e));
}

type SpritesLike = Pick<SpritesClient, 'getSprite' | 'createSprite' | 'deleteSprite'>;

/** 已存在就沿用，否則建立（網址要通過 Fly 驗證） */
export async function getOrCreateSprite(c: SpritesLike, name: string): Promise<Sprite> {
  try {
    return await c.getSprite(name);
  } catch (e) {
    if (!isNotFound(e)) throw e;
  }
  return c.createSprite(name, { urlSettings: { auth: 'sprite' } });
}

/** 只刪名稱以 prefix 開頭的 Sprite；已經不在就算成功 */
export async function deleteSpriteIfExists(c: SpritesLike, name: string, prefix: string): Promise<void> {
  if (!name.startsWith(prefix)) throw new Error(`拒絕刪除不是 ${prefix} 開頭的 Sprite：${name}`);
  await c.deleteSprite(name).catch((e) => {
    if (!isNotFound(e)) throw e;
  });
}

/** 服務不存在時回傳 null */
export async function findService(sprite: Sprite, name: string) {
  return sprite.getService(name).catch((e: unknown) => {
    if (isNotFound(e)) return null;
    throw e;
  });
}

/**
 * 佈建 runtime 時額外要做的事（接在共用沙盒設定之後，以 runtime 帳號執行）。
 * E2B 範本已裝好語言工具與 numpy、pandas，也沒有 /.sprite/bin 的包裝腳本，所以只有 Sprite 要做。
 */
const SPRITE_RUNTIME_SETUP: readonly string[] = [
  // /.sprite/bin 的語言包裝腳本（python3、node、go、java…）第一次執行時，會把各自的 export 行寫進 runtime 帳號的
  // /etc/profile.d/languages_env；沙盒帳號寫不進去，於是每種語言在沙盒裡都會失敗（2026-10-30 正式站 75% 的對話撞到）。
  // 由 runtime 帳號先替所有包裝腳本補齊（讀出它們會寫的那行，不執行語言工具本身）；補不了只警告
  'LANG_ENV=/etc/profile.d/languages_env; { [ -f "$LANG_ENV" ] || sudo install -m 644 -o "$(id -un)" /dev/null "$LANG_ENV"; '
    + 'grep -h \'>> "$LANG_ENV"\' /.sprite/bin/* 2>/dev/null | sed -n \'s/^ *echo .\\(export [A-Za-z_]*=.*\\). >> "\\$LANG_ENV"$/\\1/p\' | sort -u | '
    + 'while IFS= read -r line; do grep -q "^${line%%=*}=" "$LANG_ENV" || echo "$line" >> "$LANG_ENV"; done; } || echo "[setup] 補齊 languages_env 失敗" >&2',
  // 包裝腳本也把自己的路徑（"$PYENV_ROOT/shims" 這類）寫進 languages_paths；寫不進去只印 Permission denied，
  // 但每次執行都會混進顧問看到的輸出。以剛補齊的 languages_env 展開後補上；變數沒定義、展開不完整的跳過
  'LANG_PATHS=/etc/profile.d/languages_paths; { [ -f "$LANG_PATHS" ] || sudo install -m 644 -o "$(id -un)" /dev/null "$LANG_PATHS"; '
    + '( set +u; . "$LANG_ENV"; grep -h \'>> "$LANG_PATHS"\' /.sprite/bin/* 2>/dev/null | sed -n \'s/^ *echo "\\([^"]*\\)" >> "\\$LANG_PATHS".*$/\\1/p\' | sort -u | '
    + 'while IFS= read -r p; do eval "d=\\"$p\\""; case "$d" in /?*/*) ;; *) continue ;; esac; grep -qxF "$d" "$LANG_PATHS" || echo "$d" >> "$LANG_PATHS"; done ); } '
    + '|| echo "[setup] 補齊 languages_paths 失敗" >&2',
  // 顧問最常用的計算套件先裝進 pyenv 的 Python，
  // 不必每次自己建 venv 安裝；裝不起來（例如暫時連不上 PyPI）只警告，顧問仍可自行安裝
  // set -euo pipefail 下沒有 pyenv 時 ls 會失敗，|| true 讓這一步不會中止整個佈建
  'py=$(ls -d /.sprite/languages/python/pyenv/versions/*/bin 2>/dev/null | sort -V | tail -1 || true); '
    + 'if [ -n "$py" ]; then sudo "$py/pip" install --quiet --disable-pip-version-check numpy pandas || echo "[setup] 預先安裝 numpy、pandas 失敗" >&2; fi',
];

export function createSpriteHost(deps?: SpritesLike): RuntimeHost {
  const client = (): SpritesLike => deps ?? new SpritesClient(env.spritesToken);
  const sprite = (m: Machine): Promise<Sprite> => retryTransient(() => client().getSprite(m.name));

  return {
    name: 'sprite',
    restartsServicesItself: true,
    runtimeSetup: SPRITE_RUNTIME_SETUP,

    async create(claim: string): Promise<Machine> {
      const s = await retryTransient(() => getOrCreateSprite(client(), claim));
      if (!s.url) throw new Error('Sprite 沒有對外網址');
      return { host: 'sprite', name: claim, url: s.url, token: null };
    },

    async destroy(name, prefix) {
      await deleteSpriteIfExists(client(), name, prefix);
    },

    async exec(m, script, opts) {
      const { stdout } = await (await sprite(m)).execFile('bash', ['-lc', script], opts?.timeoutMs ? { timeout: opts.timeoutMs } : undefined);
      return String(stdout);
    },

    async writeFile(m, path, content) {
      // 沿用改版前實測過的呼叫方式：以檔案所在目錄開檔案系統、寫相對檔名
      await (await sprite(m)).filesystem(posix.dirname(path)).writeFile(posix.basename(path), content);
    },

    async startService(m, spec: ServiceSpec) {
      const s = await sprite(m);
      const config = { cmd: spec.cmd, args: spec.args, ...(spec.httpPort ? { httpPort: spec.httpPort } : {}) };
      const existing = await findService(s, spec.name);
      // Sprites API 不准用 PUT 改既有服務的設定（409）；設定不同就先刪掉
      if (existing && (existing.cmd !== config.cmd || (existing.args ?? []).join('\0') !== config.args.join('\0'))) {
        await s.deleteService(spec.name);
      }
      const logs = await s.createService(spec.name, config, '10s');
      await logs.processAll(() => {});
      // 新建立的服務已經在跑，不要再重啟（代管 MCP 的部署會被中斷）
      if (!existing) return;
      // 原本就有這個服務：createService 不會重啟正在跑的程序；重新啟動才會載入剛寫入的檔案
      const restartLogs = await s.restartService(spec.name, '10s');
      await restartLogs.processAll(() => {});
    },

    async hasService(m, name) {
      return (await findService(await sprite(m), name)) !== null;
    },

    async restartService(m, name) {
      const logs = await (await sprite(m)).restartService(name, '5s');
      await logs.processAll(() => {});
    },

    async serviceLog(m, name, lines) {
      const logs = await (await sprite(m)).getServiceLogs(name, { lines, duration: '1s' });
      const out: string[] = [];
      await logs.processAll((e) => {
        if ((e.type === 'stdout' || e.type === 'stderr') && e.data) out.push(e.data);
      });
      return out.join('').trimEnd();
    },

    async extend(): Promise<Liveness> {
      return 'running';
    },

    async status(m): Promise<Liveness> {
      try {
        await retryTransient(() => client().getSprite(m.name));
        return 'running';
      } catch (e) {
        if (isNotFound(e)) return 'gone';
        throw e;
      }
    },

    // create 依名稱取得既有的 Sprite，並帶回最新網址寫回資料列
    async reusable() {
      return false;
    },

    edgeHeaders() {
      return { authorization: `Bearer ${env.spritesToken}` };
    },
  };
}
