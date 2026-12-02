// 執行顧問 skill 附的 Python 試算腳本（加 --json，回傳解析後的結果）。不載入 .env、不連雲端。
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

export function skillScripts(skillsDir: string) {
  // 腳本在 Linux 沙盒執行；Windows 主控台預設不是 UTF-8，所以測試時指定
  const py = (script: string, args: string[]) =>
    JSON.parse(execFileSync(process.platform === 'win32' ? 'python' : 'python3', [join(skillsDir, script), ...args, '--json'], {
      encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' },
    }));

  // 失敗時回傳錯誤訊息，成功時回傳 null
  const pyError = (script: string, args: string[]): string | null => {
    try {
      py(script, args);
      return null;
    } catch (e) {
      return String((e as { stderr?: string }).stderr ?? e);
    }
  };

  return { py, pyError };
}
