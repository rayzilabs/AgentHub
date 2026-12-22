import type { UIMessage, UIMessageChunk } from 'ai';
import { describe, expect, it } from 'vitest';
import {
  consumeToEnd, deliveredFiles, hasContent, interruptedProgress, readSnapshots, textOf, textOnly, toolEvents, toolRecords,
} from '../src/ui-stream';

function chunks(list: UIMessageChunk[]): ReadableStream<UIMessageChunk> {
  return new ReadableStream({
    start(controller) {
      for (const c of list) controller.enqueue(c);
      controller.close();
    },
  });
}

const textChunks: UIMessageChunk[] = [
  { type: 'start', messageId: 'm1' },
  { type: 'text-start', id: 't1' },
  { type: 'text-delta', id: 't1', delta: '你' },
  { type: 'text-delta', id: 't1', delta: '好' },
  { type: 'text-end', id: 't1' },
  { type: 'finish' },
];

describe('ui-stream', () => {
  it('readSnapshots 逐步產生快照，最後回傳完整訊息', async () => {
    const it = readSnapshots(chunks(textChunks));
    const seen: string[] = [];
    let r = await it.next();
    while (!r.done) {
      seen.push(textOf(r.value));
      r = await it.next();
    }
    expect(seen.at(-1)).toBe('你好');
    expect(r.value.failure).toBeUndefined();
    expect(textOf(r.value.final)).toBe('你好');
  });

  it('error chunk 會變成 failure', async () => {
    const outcome = await consumeToEnd(chunks([
      { type: 'start', messageId: 'm1' },
      { type: 'error', errorText: '模型掛了' },
    ]));
    expect(outcome.failure).toBe('模型掛了');
  });

  it('textOf / toolEvents / hasContent', () => {
    const m = {
      id: 'x',
      role: 'assistant',
      parts: [
        { type: 'text', text: 'A' },
        { type: 'tool-write_file', toolCallId: 'c1', state: 'output-available', input: {}, output: {} },
        { type: 'text', text: 'B' },
      ],
    } as unknown as UIMessage;
    expect(textOf(m)).toBe('A\n\nB');
    expect(textOf(undefined)).toBe('');
    expect(toolEvents(m)).toEqual([{ tool: 'write_file', state: 'output-available' }]);
    expect(hasContent(m)).toBe(true);
    expect(hasContent({ id: 'y', role: 'assistant', parts: [] } as UIMessage)).toBe(false);
    expect(hasContent(undefined)).toBe(false);
    // 已取走的排隊訊息只存在 final 裡，刪掉 final 這則訊息就從畫面消失了
    expect(hasContent({ id: 'y', role: 'assistant', parts: [{ type: 'data-interjection', id: 'q', data: { id: 'q', text: '補充' } }] } as UIMessage)).toBe(true);
    expect(hasContent({ id: 'y', role: 'assistant', parts: [{ type: 'data-warning', data: { text: '提醒' } }] } as UIMessage)).toBe(false);
  });

  it('interruptedProgress：已完成與進行中的步驟描述加上已寫出的文字，不含工具輸出', () => {
    const m = {
      id: 'x',
      role: 'assistant',
      parts: [
        { type: 'tool-bash', toolCallId: 'c1', state: 'output-available', input: { command: 'ls', description: '列出檔案' }, output: { output: '機密輸出' } },
        { type: 'text', text: '先看過檔案了' },
        { type: 'tool-read_file', toolCallId: 'c2', state: 'output-available', input: { path: 'a.md' }, output: '機密內容' },
        { type: 'tool-bash', toolCallId: 'c3', state: 'output-error', input: { command: 'x', description: '失敗的步驟' }, errorText: '錯誤' },
        { type: 'tool-bash', toolCallId: 'c4', state: 'input-available', input: { command: 'sleep 90', description: '長任務' } },
      ],
    } as unknown as UIMessage;
    const text = interruptedProgress(m);
    expect(text).toBe('已完成的步驟：列出檔案；read_file\n\n中斷時正在進行：長任務\n\n先看過檔案了');
    expect(text).not.toContain('機密');
    expect(interruptedProgress({ id: 'y', role: 'assistant', parts: [{ type: 'text', text: '只有文字' }] } as UIMessage)).toBe('只有文字');
    expect(interruptedProgress(undefined)).toBe('');
  });

  it('toolEvents 帶出 description 與 metadata 裡的時間', () => {
    const m = {
      id: 'x',
      role: 'assistant',
      metadata: { tool_times: { c1: { started_at: '2026-10-13T00:00:00.000Z', ended_at: '2026-10-13T00:00:12.000Z' } } },
      parts: [
        { type: 'tool-bash', toolCallId: 'c1', state: 'output-available', input: { command: 'python a.py', description: '計算評等' }, output: { exitCode: 0, output: 'ok', timedOut: false } },
        { type: 'tool-bash', toolCallId: 'c2', state: 'input-available', input: { command: 'ls' } },
      ],
    } as unknown as UIMessage;
    expect(toolEvents(m)).toEqual([
      { tool: 'bash', state: 'output-available', description: '計算評等', started_at: '2026-10-13T00:00:00.000Z', ended_at: '2026-10-13T00:00:12.000Z' },
      { tool: 'bash', state: 'input-available' },
    ]);
  });

  it('toolRecords 另外帶 tool_call_id、截短的輸入與輸出；錯誤時輸出是錯誤訊息', () => {
    const m = {
      id: 'x',
      role: 'assistant',
      parts: [
        { type: 'tool-bash', toolCallId: 'c1', state: 'output-available', input: { command: 'cat big' }, output: { output: 'x'.repeat(5000) } },
        { type: 'tool-bash', toolCallId: 'c2', state: 'output-error', input: { command: 'boom' }, errorText: '指令失敗' },
        { type: 'tool-bash', toolCallId: 'c3', state: 'input-streaming' },
      ],
    } as unknown as UIMessage;
    const [a, b, c] = toolRecords(m);
    expect(a).toMatchObject({ tool: 'bash', state: 'output-available', tool_call_id: 'c1', input: '{"command":"cat big"}' });
    expect(a.output!.length).toBeLessThan(2_100);
    expect(a.output).toContain('已截斷');
    expect(b).toMatchObject({ tool_call_id: 'c2', input: '{"command":"boom"}', output: '指令失敗' });
    expect(c).toEqual({ tool: 'bash', state: 'input-streaming', tool_call_id: 'c3' });
  });

  it('textOnly 只留文字部分', () => {
    const m = {
      id: 'x',
      role: 'assistant',
      parts: [
        { type: 'step-start' },
        { type: 'text', text: 'A' },
        { type: 'tool-write_file', toolCallId: 'c1', state: 'output-available', input: {}, output: {} },
        { type: 'dynamic-tool', toolName: 'mcp__x', toolCallId: 'c2', state: 'input-available', input: {} },
        { type: 'text', text: 'B' },
      ],
    } as unknown as UIMessage;
    expect(textOnly(m)).toEqual({ id: 'x', role: 'assistant', parts: [{ type: 'text', text: 'A' }, { type: 'text', text: 'B' }] });
  });

  it('deliveredFiles 收 deliver_file 與 deliver_files 的成功檔案，略過錯誤', () => {
    const f = (id: string) => ({ file_id: id, name: `${id}.md`, folder: '顧問/W51', size: 1 });
    const m = { id: 'm', role: 'assistant', parts: [
      { type: 'tool-deliver_file', toolCallId: 'a', state: 'output-available', input: {}, output: f('a') },
      { type: 'tool-deliver_file', toolCallId: 'b', state: 'output-available', input: {}, output: { error: 'x' } },
      { type: 'tool-deliver_files', toolCallId: 'c', state: 'output-available', input: {},
        output: { files: [f('c1'), f('c2')], errors: [{ path: 'z', error: 'x' }] } },
      { type: 'tool-deliver_files', toolCallId: 'd', state: 'input-available', input: {} },
    ] } as unknown as UIMessage;
    expect(deliveredFiles(m).map((x) => x.file_id)).toEqual(['a', 'c1', 'c2']);
  });
});
