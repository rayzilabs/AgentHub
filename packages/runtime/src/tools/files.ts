import path from 'node:path';
import { tool } from 'ai';
import { z } from 'zod';
import { detectImage, type ImageMediaType, type ImageRegistry } from '../images';
import { readBounded, runInSandbox, type Sandbox } from '../sandbox';
import { DESCRIPTION_FIELD, MAX_OUTPUT, truncate } from './bash';

/** 多讀一些位元組再截斷，確保 20000 字元內不會切到多位元組字 */
const READ_LIMIT_BYTES = MAX_OUTPUT * 4;

const IMAGE_MAX_BYTES = 20 * 1024 * 1024;

/** 共用資料夾底下的檔案才有 Storage 版本可比對：回傳相對 sharedRoot、以 / 連接的路徑 */
function sharedName(images: ImageRegistry, target: string): string | null {
  const rel = path.relative(images.sharedRoot, target);
  if (!rel || path.isAbsolute(rel)) return null;
  const segs = rel.split(path.sep);
  return segs.includes('..') ? null : segs.join('/');
}

/**
 * 圖片的說明（可看或無法檢視）。位元組經沙盒取出（權限與 bash 相同）；可看的圖片交給 images 保管，由 toModelOutput 給模型。
 */
async function readImage(sandbox: Sandbox, cwd: string, target: string, mediaType: ImageMediaType, images: ImageRegistry | undefined, toolCallId: string): Promise<{ content: string }> {
  const name = path.basename(target);
  const unviewable = { content: `這張圖不在共用資料夾（或與上傳的版本不同），無法檢視：${name}` };
  const sharedFile = images && sharedName(images, target);
  if (!images || !sharedFile) return unviewable;
  const read = await readBounded(sandbox, cwd, target, IMAGE_MAX_BYTES, 'read_file');
  if ('error' in read || !read.bytes || read.size === 0) return unviewable;
  const { bytes } = read;
  if (bytes.length > IMAGE_MAX_BYTES) return unviewable;
  if (!(await images.resolve(sharedFile, bytes))) return unviewable;
  images.keep(toolCallId, { mediaType, bytes });
  return { content: `圖片：${name}（${mediaType}，${bytes.length} bytes）` };
}

/** 以沙盒帳號讀寫：權限與 bash 相同，讀不到的檔案（含 symlink 指向的）一樣讀不到 */
export function readFileTool(cwd: string, sandbox: Sandbox, images?: ImageRegistry) {
  return tool({
    description: '讀取檔案。相對路徑以你的工作目錄為基準，也可以用絕對路徑讀專案共用檔案。超過 20000 字元會被截斷。專案共用資料夾裡的圖片（png、jpg、webp、gif）會直接給你看。',
    inputSchema: z.object({ path: z.string() }),
    execute: async ({ path: p }, { toolCallId }): Promise<{ content: string } | { error: string }> => {
      const target = path.resolve(cwd, p);
      // 一個行程讀出開頭（以 base64 傳回，圖片的位元組才不會被當成文字弄壞）：是圖片才另外讀整個檔案
      const r = await runInSandbox(sandbox, ['bash', '-c', 'set -o pipefail; head -c "$1" -- "$2" | base64 -w0', 'read_file', String(READ_LIMIT_BYTES), target], { cwd });
      if (r.code !== 0) return { error: r.stderr.trim() || `無法讀取 ${target}` };
      const bytes = Buffer.from(r.stdout, 'base64');
      const mediaType = detectImage(bytes);
      if (mediaType) return readImage(sandbox, cwd, target, mediaType, images, toolCallId);
      return { content: truncate(bytes.toString('utf8')) };
    },
    // 存進資料庫的是 execute 的輸出（只有文字）；圖片只在這裡交給模型
    toModelOutput: ({ toolCallId, output }) => {
      const image = images?.imageFor(toolCallId);
      if (!image || !('content' in output)) return { type: 'json', value: output };
      return {
        type: 'content',
        value: [
          { type: 'text', text: output.content },
          { type: 'file', mediaType: image.mediaType, data: { type: 'data', data: image.bytes } },
        ],
      };
    },
  });
}

export function writeFileTool(cwd: string, sandbox: Sandbox) {
  return tool({
    description: '寫入檔案（覆蓋），需要的資料夾會自動建立。相對路徑以你的工作目錄為基準。',
    inputSchema: z.object({ path: z.string(), content: z.string(), description: DESCRIPTION_FIELD }),
    execute: async ({ path: p, content }) => {
      const target = path.resolve(cwd, p);
      // 內容從 stdin 傳入，不放進指令參數
      const r = await runInSandbox(
        sandbox,
        ['bash', '-c', 'mkdir -p -- "$(dirname -- "$1")" && cat > "$1"', 'write_file', target],
        { cwd, input: content },
      );
      if (r.code !== 0) return { error: r.stderr.trim() || `無法寫入 ${target}` };
      return { ok: true, path: target };
    },
  });
}
