export type HostName = 'sprite' | 'e2b';
export type MachineKind = 'project' | 'mcp';
export type Machine = { host: HostName; name: string; url: string; token: string | null };
export type ServiceSpec = { name: string; cmd: string; args: string[]; httpPort?: number };
export type Liveness = 'running' | 'paused' | 'gone';

/**
 * 沒有流量時要醒著多久（E2B 的逾時不看流量；Sprite 不需要）。
 * project：專案機器建立時、對話轉送前、runtime 對話中定期延長；mcp：代管 MCP 機器建立時與部署中（部署由讀取推進，安裝最多約 9 分鐘）；
 * mcpRequest：閘道每次轉送給代管 MCP 前（連續使用時不會中途暫停，閒置後暫停）。
 */
export const STAY_AWAKE_MS = { project: 5 * 60_000, mcp: 15 * 60_000, mcpRequest: 5 * 60_000 };

export interface RuntimeHost {
  readonly name: HostName;
  /** 機器冷開機或叫醒後，服務會不會自己起來（Sprite 有服務管理員；E2B 沒有，要平台重啟） */
  readonly restartsServicesItself: boolean;
  /** 佈建 runtime 時接在共用沙盒設定之後、以 runtime 帳號執行的額外指令（每行一個） */
  readonly runtimeSetup: readonly string[];
  /** claim：固定名稱（spriteName／hostedSpriteName）。Sprite 用它當名稱；E2B 寫進 metadata.claim */
  create(claim: string, kind: MachineKind): Promise<Machine>;
  /** name 可以是機器名稱或 claim；已不在算成功；只刪本平台、前綴相符的 */
  destroy(name: string, prefix: 'agenthub-' | 'agenthub-mcp-'): Promise<void>;
  /** 以 runtime 帳號（Sprite: sprite；E2B: user）跑 bash -lc，回傳 stdout；非 0 結束丟錯。timeoutMs 未給時用各家 SDK 的預設 */
  exec(m: Machine, script: string, opts?: { timeoutMs?: number }): Promise<string>;
  writeFile(m: Machine, path: string, content: string): Promise<void>;
  /** 建立或取代並（重新）啟動 */
  startService(m: Machine, spec: ServiceSpec): Promise<void>;
  hasService(m: Machine, name: string): Promise<boolean>;
  restartService(m: Machine, name: string): Promise<void>;
  serviceLog(m: Machine, name: string, lines: number): Promise<string>;
  /** 延長存活；Sprite 不需要，回 'running' */
  extend(m: Machine, ms: number): Promise<Liveness>;
  status(m: Machine): Promise<Liveness>;
  /** 資料列上記的機器能不能直接沿用；不能就以 claim 重新 create */
  reusable(m: Machine): Promise<boolean>;
  edgeHeaders(m: Machine): Record<string, string>;
}
