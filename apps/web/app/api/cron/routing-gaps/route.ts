import { requireCronSecret } from '@/lib/cron';
import { route } from '@/lib/http';
import { purgeRoutingGaps } from '@/lib/services/recommendations';
import { adminDb } from '@/lib/supabase/admin';

/** Vercel 排程每天呼叫：刪除超過 180 天的沒人接需求紀錄 */
export const GET = route(async (req: Request) => {
  requireCronSecret(req, 'routing-gaps');
  const deleted = await purgeRoutingGaps(adminDb());
  console.log(`[cron] routing-gaps 完成：刪除 ${deleted} 筆`);
  return { deleted };
});
