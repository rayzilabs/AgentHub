import { mkdir } from 'node:fs/promises';
import {
  generateId, stepCountIs, ToolLoopAgent,
  type LanguageModel, type ModelMessage, type ToolSet, type UIMessageChunk,
} from 'ai';
import type { Config } from '../config';
import type { Db } from '../db';
import { modelErrorText } from '../errors';
import { withInbox, type Inbox } from '../inbox';
import { connectMcpServers } from '../mcp';
import { withToolTimes } from '../tool-clock';
import { agentDir, mergeSkills, skillsDir, type SharedFile } from '../sync';
import { createSandbox, sandboxUserFor } from '../sandbox';
import { bashTool } from '../tools/bash';
import { readFileTool, writeFileTool } from '../tools/files';
import { deliverFilesTool, deliverFileTool, type DeliveryBudget } from '../tools/deliver';
import { loadMemoryIndex, memoryTools } from '../tools/memory';
import { skillTool } from '../tools/skill';
import type { ImageRegistry } from '../images';
import type { EnvResult } from '../requirements';
import { isPast, type RunClock } from '../run-clock';
import type { AgentInstance } from '../types';
import type { StepLike } from '../usage';
import type { ConsultantRunner, RecordSpeech } from '../consultant';
import { assignTaskTool } from '../tools/delegate';
import { conveneDiscussionTool } from '../tools/discuss';
import { buildConsultantInstructions, buildManagerInstructions } from './prompts';

/** 只擋失控的迴圈；正常工作由 run-clock 的時間預算收尾（30 步曾讓月報在 13 分鐘前就被切斷） */
export const MAX_STEPS = 80;
/** 模型呼叫失敗（多半是尖峰時配額用完）的重試次數；間隔 2、4、8、16、32 秒，撐過約一分鐘的尖峰 */
export const MODEL_RETRIES = 5;

type WrapUpNotes = { time: string; steps: string };

export const CONSULTANT_WRAP_UP: WrapUpNotes = {
  time: '時間已到，不能再使用工具。請根據目前已取得的結果直接回覆，並明確列出哪些部分沒有完成、原因是時間不足。',
  steps: '工具使用次數已達上限，不能再使用工具。請根據目前已取得的結果直接回覆，並明確列出哪些部分沒有完成、原因是工具使用次數用完。',
};
export const MANAGER_WRAP_UP: WrapUpNotes = {
  time: '時間已到，不能再使用工具。請彙整各顧問已交回的內容直接回覆使用者；缺漏或沒有完成的部分要明講，不要自行補數字。',
  steps: '工具使用次數已達上限，不能再使用工具。請彙整各顧問已交回的內容直接回覆使用者；缺漏或沒有完成的部分要明講，不要自行補數字。',
};

/**
 * 過了 at 之後的每一步、以及最後一步，都不准呼叫工具，並在指示最後補上收尾說明。
 * 最後一步若還在呼叫工具，迴圈結束時就沒有任何文字回覆。
 * 用 toolChoice 而不是清空工具：對話歷史裡已有工具呼叫，Gemini 需要看到工具定義。
 */
export function wrapUpStep(at: number | undefined, instructions: string, notes: WrapUpNotes) {
  const wrapped = (note: string) => ({
    toolChoice: 'none' as const,
    instructions: `${instructions}

## 收尾
${note}`,
  });
  return ({ stepNumber }: { stepNumber: number }) => {
    if (isPast(at)) return wrapped(notes.time);
    if (stepNumber >= MAX_STEPS - 1) return wrapped(notes.steps);
    return {};
  };
}

export type ConsultantContext = {
  db: Db;
  model: LanguageModel;
  config: Pick<Config, 'PROJECT_ID' | 'AGENTS_ROOT' | 'SHARED_ROOT' | 'SANDBOX_USER'>;
  instance: AgentInstance;
  sharedFiles: SharedFile[];
  secrets: Record<string, Record<string, string>>;
  onStepEnd?: (step: StepLike) => Promise<void> | void;
  /** 過了這個時間就收尾（不准再用工具） */
  wrapUpAt?: number;
  /** remote 型 MCP 經平台閘道；沒有時這類 MCP 列為無法使用 */
  gateway?: PlatformGateway;
  /** read_file 讀共用資料夾圖片用（見 images.ts） */
  images?: ImageRegistry;
  /** 顧問自己的套件環境（見 requirements.ts） */
  env?: EnvResult;
  /** deliver_file 登記交付檔案所屬的 run，以及這個 run 所有顧問共用的交付額度；兩者都有才提供 deliver_file／deliver_files */
  runId?: string;
  deliveries?: DeliveryBudget;
  /** 使用者排隊的訊息；只有根 agent 有，主管派出去的顧問不接 */
  inbox?: Inbox;
  /** 這個 run 同步失敗的工具箱名稱，略過並警告 */
  toolboxFailed?: ReadonlySet<string>;
};

export type PlatformGateway = { baseUrl: string; token: string };

export type BuiltAgent = {
  instructions: string;
  warnings: string[];
  streamUI(input: { messages: ModelMessage[]; abortSignal?: AbortSignal }): Promise<ReadableStream<UIMessageChunk>>;
  close(): Promise<void>;
};

/**
 * 把 MCP 啟動警告放進 UI 串流（data-warning），前端與存下來的 ui_message 都看得到。
 * 警告緊接在 start 之後送出；不用 createUIMessageStream 的 merge，因為它不會把取消往上游傳，
 * run 逾時收尾時 agent 串流就停不下來。
 */
function withWarnings(stream: ReadableStream<UIMessageChunk>, warnings: string[]): ReadableStream<UIMessageChunk> {
  if (warnings.length === 0) return stream;
  let sent = false;
  const sendWarnings = (controller: TransformStreamDefaultController<UIMessageChunk>) => {
    if (sent) return;
    sent = true;
    for (const text of warnings) controller.enqueue({ type: 'data-warning', data: { text } });
  };
  return stream.pipeThrough(
    new TransformStream<UIMessageChunk, UIMessageChunk>({
      transform(chunk, controller) {
        if (chunk.type === 'start') {
          controller.enqueue(chunk);
          sendWarnings(controller);
        } else {
          sendWarnings(controller);
          controller.enqueue(chunk);
        }
      },
      flush: sendWarnings,
    }),
  );
}

type StreamableAgent = {
  stream(o: { messages: ModelMessage[]; abortSignal?: AbortSignal }): PromiseLike<{
    toUIMessageStream(o: { generateMessageId: () => string; onError: (e: unknown) => string }): ReadableStream<UIMessageChunk>;
  }>;
};

function wrapAgent(
  agent: StreamableAgent, instructions: string, warnings: string[], close: () => Promise<void>, inbox?: Inbox,
): BuiltAgent {
  return {
    instructions,
    warnings,
    close,
    streamUI: async ({ messages, abortSignal }) => {
      const result = await agent.stream({ messages, abortSignal });
      const ui = withToolTimes(result.toUIMessageStream({ generateMessageId: generateId, onError: modelErrorText }));
      return withWarnings(inbox ? inbox.pipe(ui) : ui, warnings);
    },
  };
}

export async function buildConsultant(ctx: ConsultantContext): Promise<BuiltAgent> {
  const sandbox = createSandbox(sandboxUserFor(ctx.config, ctx.instance.id), { pathPrefix: ctx.env?.bin });
  const workDir = agentDir(ctx.config.AGENTS_ROOT, ctx.instance.id);
  await mkdir(workDir, { recursive: true });

  const gateway = ctx.gateway && { ...ctx.gateway, instanceId: ctx.instance.id };
  // 記憶索引和 MCP 連線互不相關，一起做；索引的錯誤留到下面 await 時處理（那時 MCP 已連上，失敗要關掉）
  const pendingMemories = loadMemoryIndex(ctx.db, ctx.config.PROJECT_ID, ctx.instance.id);
  pendingMemories.catch(() => undefined);
  const mcp = await connectMcpServers(ctx.instance.mcp_servers, ctx.secrets, workDir, sandbox, { gateway });
  try {
    const memories = await pendingMemories;
    const merged = mergeSkills(ctx.instance, ctx.config.AGENTS_ROOT, ctx.toolboxFailed);
    const instructions = buildConsultantInstructions({
      instance: ctx.instance,
      skills: merged.skills,
      workDir,
      sharedRoot: ctx.config.SHARED_ROOT,
      sharedFiles: ctx.sharedFiles,
      memories,
      mcpWarnings: mcp.warnings,
      envFailure: ctx.env?.failure,
      envPackages: ctx.env?.packages,
      now: new Date(),
    });
    const warnings = [...mcp.warnings, ...merged.warnings];
    if (ctx.env?.failure) warnings.push(`顧問 ${ctx.instance.name} 的套件安裝失敗`);

    const tools: ToolSet = {
      bash: bashTool(workDir, sandbox),
      read_file: readFileTool(workDir, sandbox, ctx.images),
      write_file: writeFileTool(workDir, sandbox),
      ...memoryTools(ctx.db, ctx.config.PROJECT_ID, ctx.instance.id),
      ...mcp.tools,
    };
    if (ctx.runId && ctx.deliveries) {
      const deliver = {
        cwd: workDir, sandbox, db: ctx.db, projectId: ctx.config.PROJECT_ID,
        instanceId: ctx.instance.id, runId: ctx.runId, budget: ctx.deliveries,
      };
      tools.deliver_file = deliverFileTool(deliver);
      tools.deliver_files = deliverFilesTool(deliver);
    }
    if (merged.skills.length > 0) {
      tools.skill = skillTool({
        skills: merged.skills, skillsDir: skillsDir(ctx.config.AGENTS_ROOT, ctx.instance.id), sandbox,
      });
    }

    const agent = new ToolLoopAgent({
      model: ctx.model,
      instructions,
      tools,
      stopWhen: stepCountIs(MAX_STEPS),
      maxRetries: MODEL_RETRIES,
      onStepEnd: ctx.onStepEnd,
      prepareStep: withInbox(wrapUpStep(ctx.wrapUpAt, instructions, CONSULTANT_WRAP_UP), ctx.inbox),
    });

    return wrapAgent(agent, instructions, warnings, mcp.close, ctx.inbox);
  } catch (e) {
    // 組裝失敗時 MCP 連線（含 stdio 子行程）沒有人會關，先關掉再往上丟
    await mcp.close();
    throw e;
  }
}

export type ManagerContext = {
  db: Db;
  model: LanguageModel;
  config: Pick<Config, 'PROJECT_ID' | 'SHARED_ROOT' | 'SANDBOX_USER'>;
  manager: AgentInstance;
  consultants: AgentInstance[];
  sharedFiles: SharedFile[];
  runner: ConsultantRunner;
  record: RecordSpeech;
  onStepEnd?: (step: StepLike) => Promise<void> | void;
  clock?: Pick<RunClock, 'consultantWrapUpAt' | 'consultantStopAt'>;
  images?: ImageRegistry;
  inbox?: Inbox;
};

export async function buildManager(ctx: ManagerContext): Promise<BuiltAgent> {
  const memories = await loadMemoryIndex(ctx.db, ctx.config.PROJECT_ID, ctx.manager.id);
  const instructions = buildManagerInstructions({
    consultants: ctx.consultants,
    memories,
    sharedRoot: ctx.config.SHARED_ROOT,
    sharedFiles: ctx.sharedFiles,
    now: new Date(),
  });
  const tools: ToolSet = {
    read_file: readFileTool(ctx.config.SHARED_ROOT, createSandbox(ctx.config.SANDBOX_USER), ctx.images),
    ...memoryTools(ctx.db, ctx.config.PROJECT_ID, ctx.manager.id),
    assign_task: assignTaskTool({
      consultants: ctx.consultants, run: ctx.runner, record: ctx.record, acceptUntil: ctx.clock?.consultantWrapUpAt,
    }),
    convene_discussion: conveneDiscussionTool({
      consultants: ctx.consultants, run: ctx.runner, record: ctx.record, acceptUntil: ctx.clock?.consultantWrapUpAt,
    }),
  };
  const agent = new ToolLoopAgent({
    model: ctx.model,
    instructions,
    tools,
    stopWhen: stepCountIs(MAX_STEPS),
    maxRetries: MODEL_RETRIES,
    onStepEnd: ctx.onStepEnd,
    prepareStep: withInbox(wrapUpStep(ctx.clock?.consultantStopAt, instructions, MANAGER_WRAP_UP), ctx.inbox),
  });
  return wrapAgent(agent, instructions, [], async () => {}, ctx.inbox);
}
