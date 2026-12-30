import type { LanguageModelUsage } from 'ai';
import type { Db } from './db';
import { errorText } from './errors';
import type { AgentInstance } from './types';

/** response.modelId 是實際回答的模型；step.model 在備援時仍是主模型（見 model-fallback.ts） */
export type StepLike = { usage: LanguageModelUsage; response: { modelId: string } };

export type UsageContext = { db: Db; projectId: string; runId: string; instance: AgentInstance };

export function usageRow(ctx: UsageContext, step: StepLike) {
  return {
    run_id: ctx.runId,
    project_id: ctx.projectId,
    instance_id: ctx.instance.id,
    template_id: ctx.instance.template_id,
    creator_id: ctx.instance.creator_id,
    model: step.response.modelId,
    prompt_tokens: step.usage.inputTokens ?? 0,
    output_tokens: step.usage.outputTokens ?? 0,
    cached_tokens: step.usage.inputTokenDetails?.cacheReadTokens ?? 0,
    thought_tokens: step.usage.outputTokenDetails?.reasoningTokens ?? 0,
  };
}

export type UsageWrites = {
  /** 每一步結束時呼叫：寫入不等完成，不擋 agent 的下一步 */
  recorder(ctx: UsageContext): (step: StepLike) => void;
  /** run 收尾前等所有寫入完成（失敗只記 log，不丟錯） */
  settle(): Promise<void>;
};

/** 一個 run 一份 */
export function createUsageWrites(): UsageWrites {
  const pending: Promise<void>[] = [];
  return {
    recorder: (ctx) => (step) => {
      pending.push((async () => {
        try {
          const { error } = await ctx.db.from('usage_events').insert(usageRow(ctx, step));
          if (error) throw error;
        } catch (e) {
          console.error('[usage] 寫入失敗', errorText(e));
        }
      })());
    },
    settle: async () => {
      await Promise.all(pending);
    },
  };
}
