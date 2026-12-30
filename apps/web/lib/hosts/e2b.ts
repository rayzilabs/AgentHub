import { CommandExitError, NotFoundError, Sandbox, type SandboxConnectOpts, type SandboxOpts } from 'e2b';
import { env } from '@/lib/env';
import { STAY_AWAKE_MS, type Liveness, type Machine, type MachineKind, type RuntimeHost, type ServiceSpec } from './types';

export const E2B_TEMPLATES: Record<MachineKind, string> = { project: 'agenthub-runtime', mcp: 'agenthub-mcp' };

const SVC_PATH = '/usr/local/bin/agenthub-svc';

/**
 * E2B 沒有服務管理員：以迴圈執行指令（降權成 user），結束後等 2 秒重啟。
 * 用法：agenthub-svc <名稱> <指令> [參數…]｜--restart <名稱>｜--stop <名稱>
 * 以 root、並由 setsid 讓本腳本成為程序群組領頭，pid 檔記的就是群組 id，--stop 才送得到整組。
 * 同名服務的「停舊的、記自己的 pid」與 --stop 以 flock 排隊：兩個啟動交錯（A 停、B 停、A 起、B 起）時，
 * 後起的會先停掉先起的，不會留下沒記在 pid 檔、停不掉的迴圈。迴圈開始前放掉鎖，之後的停止與重啟才進得來。
 * 輸出附加到 /var/log/agenthub/<名稱>.log（每次重啟只留最後 1000 行）；目錄 700、檔案 600，只有 root 讀得到。
 */
export const E2B_SERVICE_SCRIPT = `#!/bin/bash
dir=/var/lib/agenthub/svc
mkdir -p /var/log/agenthub /run/agenthub/locks "$dir"
chmod 700 /var/log/agenthub /run/agenthub/locks
lock() { exec 9> "/run/agenthub/locks/$1.lock" && flock 9; }
stop() {
  local pidf="/run/agenthub/$1.pid" pid
  [ -f "$pidf" ] || return 0
  pid=$(cat "$pidf")
  if kill -0 "$pid" 2>/dev/null; then
    kill -TERM -- "-$pid" || { echo "停不掉服務 $1：找不到程序群組 $pid" >&2; return 1; }
    for _ in $(seq 20); do kill -0 -- "-$pid" 2>/dev/null || break; sleep 0.5; done
    if kill -0 -- "-$pid" 2>/dev/null; then kill -KILL -- "-$pid"; sleep 0.5; fi
  fi
  rm -f "$pidf"
}
if [ "$1" = "--stop" ]; then
  lock "$2" || exit 1
  stop "$2"
  exit
fi
if [ "$1" = "--restart" ]; then
  mapfile -d '' -t saved < "$dir/$2.args" || exit 1
  set -- "$2" "\${saved[@]}"
fi
name="$1"; shift
log="/var/log/agenthub/$name.log"
lock "$name" || exit 1
stop "$name" || exit 1
echo $$ > "/run/agenthub/$name.pid"
printf '%s\\0' "$@" > "$dir/$name.args.tmp" && mv "$dir/$name.args.tmp" "$dir/$name.args"
touch "$log" && chmod 600 "$log"
exec 9>&-
while true; do
  tail -n 1000 "$log" > "$log.tmp" && chmod 600 "$log.tmp" && mv "$log.tmp" "$log"
  sudo -n -u user -H -- "$@" >> "$log" 2>&1
  sleep 2
done
`;

/**
 * E2B 範本建置的最後一步會把 user 改回空密碼、/usr/local 改回其他帳號可寫（在範本裡改了也會被蓋掉，2026-11-27 實測）。
 * 不處理的話，沙盒帳號不用密碼就能 su 成 user（有 sudo），或換掉 runtime 與 root 會執行的 node、python。
 * 每台建立後先以 root 鎖回來；暫停再叫醒會保留。
 */
export const E2B_LOCKDOWN_SCRIPT = [
  'set -eu',
  "usermod -p '*' root",
  "usermod -p '*' user",
  'chown -R root:root /usr/local',
  'chmod -R go-w /usr/local',
  'chmod o-w /etc/inittab /code 2>/dev/null || true',
].join('\n');

// create／connect 在 SDK 裡是帶 this 泛型的靜態方法，改成一般簽章才能注入假物件
type SandboxSdk = Pick<typeof Sandbox, 'kill' | 'setTimeout' | 'getInfo' | 'list'> & {
  create(template: string, opts: SandboxOpts): Promise<Sandbox>;
  connect(sandboxId: string, opts?: SandboxConnectOpts): Promise<Sandbox>;
};

const quote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;

function checkServiceName(name: string): void {
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) throw new Error(`服務名稱不合法：${name}`);
}

const isNotFound = (e: unknown): boolean => e instanceof NotFoundError;

export function createE2bHost(sdk: SandboxSdk = Sandbox): RuntimeHost {
  const api = () => ({ apiKey: env.e2bApiKey });

  async function connect(m: Machine) {
    return sdk.connect(m.name, api());
  }

  /** 非 0 結束時錯誤訊息帶 stderr */
  async function run(m: Machine, cmd: string, opts: { user?: 'root'; background?: boolean; timeoutMs?: number } = {}): Promise<string> {
    const sbx = await connect(m);
    try {
      const r = await sbx.commands.run(cmd, opts as never);
      return (r as { stdout: string }).stdout;
    } catch (e) {
      if (e instanceof CommandExitError) {
        throw new Error(`指令失敗（結束碼 ${e.exitCode}）：${(e.stderr || e.stdout || e.message).trim()}`);
      }
      throw e;
    }
  }

  async function stopService(m: Machine, name: string): Promise<void> {
    await run(m, `sudo -n agenthub-svc --stop ${quote(name)}`);
  }

  // 內容不同就換掉（先寫暫存檔再 mv），讓腳本更新能傳到已佈建的沙盒
  async function installServiceScript(m: Machine): Promise<void> {
    const tmp = `${SVC_PATH}.new`;
    await run(m, `cat > ${tmp} <<'AGENTHUB_SVC_EOF'
${E2B_SERVICE_SCRIPT}AGENTHUB_SVC_EOF
chown root:root ${tmp} && chmod 755 ${tmp} && if cmp -s ${tmp} ${SVC_PATH}; then rm -f ${tmp}; else mv -f ${tmp} ${SVC_PATH}; fi`, { user: 'root' });
  }

  // setsid -f 讓 agenthub-svc 自己當群組領頭；等 pid 檔出現才算啟動完成。
  // 背景指令的串流要中斷（服務照跑）：一直開著的話，沙盒暫停時 SDK 重連會把它叫醒，呼叫端程序活多久它就醒多久
  async function launch(m: Machine, name: string, argv: string[]): Promise<void> {
    const handle = await (await connect(m)).commands.run(`sudo -n setsid -f agenthub-svc ${argv.map(quote).join(' ')}`, { background: true, timeoutMs: 0 });
    try {
      await run(m, `for _ in $(seq 25); do [ -f /run/agenthub/${name}.pid ] && exit 0; sleep 0.2; done; echo 服務 ${name} 沒有啟動 >&2; exit 1`);
    } finally {
      await handle.disconnect();
    }
  }

  async function infoState(id: string): Promise<Liveness> {
    try {
      const info = await sdk.getInfo(id, api());
      return info.state === 'paused' ? 'paused' : 'running';
    } catch (e) {
      if (isNotFound(e)) return 'gone';
      throw e;
    }
  }

  return {
    name: 'e2b',
    restartsServicesItself: false,
    // 範本已裝好語言工具與 numpy、pandas
    runtimeSetup: [],

    async create(claim, kind) {
      const sbx = await sdk.create(E2B_TEMPLATES[kind], {
        ...api(),
        timeoutMs: STAY_AWAKE_MS[kind],
        lifecycle: { onTimeout: 'pause', autoResume: true },
        network: { allowPublicTraffic: false },
        metadata: { app: 'agenthub', kind, claim },
      });
      try {
        await sbx.commands.run(E2B_LOCKDOWN_SCRIPT, { user: 'root', timeoutMs: 120_000 });
      } catch (e) {
        // 鎖不起來就不交出這台：沙盒帳號能變成 user
        await sdk.kill(sbx.sandboxId, api()).catch(() => undefined);
        const detail = e instanceof CommandExitError ? (e.stderr || e.stdout || e.message).trim() : e instanceof Error ? e.message : String(e);
        throw new Error(`沙盒權限鎖定失敗：${detail}`);
      }
      return { host: 'e2b', name: sbx.sandboxId, url: `https://${sbx.getHost(8080)}`, token: sbx.trafficAccessToken ?? null };
    },

    async destroy(name, prefix) {
      const kill = async (id: string) => {
        try {
          await sdk.kill(id, api());
        } catch (e) {
          if (!isNotFound(e)) throw e;
        }
      };
      if (name.startsWith(prefix)) {
        // 傳入的是 claim：找出本平台、claim 相符的全部沙盒
        const pager = sdk.list({ ...api(), query: { metadata: { app: 'agenthub', claim: name } } });
        while (pager.hasNext) {
          for (const s of await pager.nextItems()) {
            if (s.metadata?.app === 'agenthub' && s.metadata.claim === name) await kill(s.sandboxId);
          }
        }
        return;
      }
      let info;
      try {
        info = await sdk.getInfo(name, api());
      } catch (e) {
        if (isNotFound(e)) return;
        throw e;
      }
      if (info.metadata?.app !== 'agenthub' || !info.metadata.claim?.startsWith(prefix)) {
        throw new Error(`拒絕刪除不屬於本平台或不是 ${prefix} 開頭的沙盒：${name}`);
      }
      await kill(name);
    },

    async exec(m, script, opts) {
      return run(m, `bash -lc ${quote(script)}`, opts?.timeoutMs ? { timeoutMs: opts.timeoutMs } : {});
    },

    async writeFile(m, path, content) {
      await (await connect(m)).files.write(path, content);
    },

    async startService(m, spec: ServiceSpec) {
      checkServiceName(spec.name);
      await installServiceScript(m);
      await stopService(m, spec.name);
      await launch(m, spec.name, [spec.name, spec.cmd, ...spec.args]);
    },

    async hasService(m, name) {
      checkServiceName(name);
      const pid = `/run/agenthub/${name}.pid`;
      try {
        await run(m, `test -f ${pid} && sudo -n kill -0 "$(cat ${pid})"`);
        return true;
      } catch {
        return false;
      }
    },

    async restartService(m, name) {
      checkServiceName(name);
      const args = `/var/lib/agenthub/svc/${name}.args`;
      try {
        await run(m, `test -f ${args}`);
      } catch {
        throw new Error(`服務 ${name} 尚未啟動過，無法重啟`);
      }
      await stopService(m, name);
      await launch(m, name, ['--restart', name]);
    },

    async serviceLog(m, name, lines) {
      checkServiceName(name);
      // 日誌只限 root 讀（顧問帳號讀不到）
      const out = await run(m, `tail -n ${Math.max(1, Math.floor(lines))} /var/log/agenthub/${name}.log 2>/dev/null || true`, { user: 'root' });
      return out.trimEnd();
    },

    async extend(m, ms) {
      try {
        await sdk.setTimeout(m.name, ms, api());
        return 'running';
      } catch (e) {
        // 暫停中的沙盒 setTimeout 也會丟 NotFound，要用 getInfo 區分「暫停」與「真的不見」
        if (!isNotFound(e)) throw e;
        return infoState(m.name);
      }
    },

    async status(m) {
      return infoState(m.name);
    },

    // 重建會換名稱、網址、通行證，所以還在（含暫停）就沿用
    async reusable(m) {
      return (await infoState(m.name)) !== 'gone';
    },

    edgeHeaders(m) {
      if (!m.token) throw new Error('E2B 沙盒缺少通行證（host_token）');
      return { 'e2b-traffic-access-token': m.token };
    },
  };
}
