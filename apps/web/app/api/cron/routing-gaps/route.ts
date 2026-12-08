import { env } from '@/lib/env';
import { HttpError, route } from '@/lib/http';
import { purgeRoutingGaps } from '@/lib/services/recommendations';
import { adminDb } from '@/lib/supabase/admin';

/** Vercel 排程每天呼叫：刪除超過 180 天的沒人接需求紀錄 */
export const GET = route(async (req: Request) => {
  const secret = env.cronSecret;
  if (!secret) throw new HttpError(503, '未設定 CRON_SECRET');
  const auth = req.headers.get('authorization');
  if (auth !== `Bearer ${secret}`) {
    console.warn(`[cron] routing-gaps 拒絕：${auth ? '密鑰不符' : '沒有帶密鑰'}`);
    throw new HttpError(401, '未授權');
  }
  const deleted = await purgeRoutingGaps(adminDb());
  console.log(`[cron] routing-gaps 完成：刪除 ${deleted} 筆`);
  return { deleted };
});
