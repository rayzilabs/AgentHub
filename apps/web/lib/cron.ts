import { env } from '@/lib/env';
import { HttpError } from '@/lib/http';

/** 檢查 Vercel 排程帶的 CRON_SECRET；沒設定回 503、不符回 401 */
export function requireCronSecret(req: Request, name: string) {
  const secret = env.cronSecret;
  if (!secret) throw new HttpError(503, '未設定 CRON_SECRET');
  const auth = req.headers.get('authorization');
  if (auth !== `Bearer ${secret}`) {
    // Vercel 的 Runtime Logs 只列出有輸出的請求；印出原因（不印密鑰）才查得到排程有沒有帶對
    console.warn(`[cron] ${name} 拒絕：${auth ? '密鑰不符' : '沒有帶密鑰'}`);
    throw new HttpError(401, '未授權');
  }
}
