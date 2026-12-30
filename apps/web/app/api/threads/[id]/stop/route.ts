import { requireUser } from '@/lib/auth';
import { route, type IdCtx } from '@/lib/http';
import { stopThreadRun } from '@/lib/services/run-control';
import { adminDb } from '@/lib/supabase/admin';

export const POST = route(async (req: Request, { params }: IdCtx) => {
  const user = await requireUser(req);
  await stopThreadRun(adminDb(), user.id, (await params).id);
});
