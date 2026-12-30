import type { LanguageModel, UIMessage } from 'ai';
import { buildConsultant, type PlatformGateway } from './agents/build';
import type { Config } from './config';
import type { Db } from './db';
import { ConsultantStoppedError } from './errors';
import type { ImageRegistry } from './images';
import type { EnvResult } from './requirements';
import type { SharedFile } from './sync';
import type { DeliveryBudget } from './tools/deliver';
import { groupSecrets } from './project-store';
import type { AgentInstance, SecretRow } from './types';
import { readSnapshots, textOf } from './ui-stream';
import type { UsageWrites } from './usage';

export type ConsultantRunner = (instance: AgentInstance, task: string, abortSignal?: AbortSignal) => AsyncGenerator<UIMessage>;

/** summary 給沒做完的發言用：取代文字內容寫進紀錄 */
export type RecordSpeech = (instance: AgentInstance, message: UIMessage, round: number | null, summary?: string) => Promise<void>;

export type ConsultantRunnerDeps = {
  db: Db;
  model: LanguageModel;
  config: Pick<Config, 'PROJECT_ID' | 'AGENTS_ROOT' | 'SHARED_ROOT' | 'SANDBOX_USER'>;
  runId: string;
  sharedFiles: SharedFile[];
  secrets: SecretRow[];
  /** 過了這個時間顧問收尾（不准再用工具） */
  wrapUpAt?: number;
  /** 過了這個時間強制停止顧問 */
  stopAt?: number;
  gateway?: PlatformGateway;
  images?: ImageRegistry;
  /** 這個 run 所有顧問共用的交付額度 */
  deliveries?: DeliveryBudget;
  /** 各顧問的套件環境，以 instance id 查 */
  envs?: Map<string, EnvResult>;
  /** 這個 run 同步失敗的工具箱名稱 */
  toolboxFailed?: ReadonlySet<string>;
  /** 這個 run 的用量寫入 */
  usage: UsageWrites;
};

export function createConsultantRunner(deps: ConsultantRunnerDeps): ConsultantRunner {
  return async function* runConsultant(instance, task, abortSignal) {
    const stopSignal = deps.stopAt === undefined ? undefined : AbortSignal.timeout(Math.max(0, deps.stopAt - Date.now()));
    const signal = stopSignal && abortSignal ? AbortSignal.any([abortSignal, stopSignal]) : stopSignal ?? abortSignal;
    const built = await buildConsultant({
      db: deps.db,
      model: deps.model,
      config: deps.config,
      instance,
      sharedFiles: deps.sharedFiles,
      secrets: groupSecrets(deps.secrets, instance.id),
      onStepEnd: deps.usage.recorder({ db: deps.db, projectId: deps.config.PROJECT_ID, runId: deps.runId, instance }),
      wrapUpAt: deps.wrapUpAt,
      gateway: deps.gateway,
      images: deps.images,
      runId: deps.runId,
      deliveries: deps.deliveries,
      env: deps.envs?.get(instance.id),
      toolboxFailed: deps.toolboxFailed,
    });
    try {
      const snapshots = readSnapshots(await built.streamUI({ messages: [{ role: 'user', content: task }], abortSignal: signal }));
      let r = await snapshots.next();
      while (!r.done) {
        yield r.value;
        r = await snapshots.next();
      }
      if (r.value.failure) {
        // 只有串流以失敗收場、且是停止計時器造成的，才算逾時；正常完成後計時器才觸發不算
        if (stopSignal?.aborted && !abortSignal?.aborted) throw new ConsultantStoppedError(`${instance.name} 超過時間上限`);
        throw new Error(r.value.failure);
      }
      if (!textOf(r.value.final)) throw new Error(`${instance.name} 沒有產生任何回覆`);
    } finally {
      await built.close();
    }
  };
}
