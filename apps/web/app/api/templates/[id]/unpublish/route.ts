import { requireUser } from '@/lib/auth';
import { route, type IdCtx } from '@/lib/http';
import { unpublishTemplate } from '@/lib/services/templates';
import { adminDb } from '@/lib/supabase/admin';

export const POST = route(async (req: Request, { params }: IdCtx) => {
  const user = await requireUser(req);
  return unpublishTemplate(adminDb(), user.id, (await params).id);
});
