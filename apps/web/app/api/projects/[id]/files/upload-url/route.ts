import { requireUser } from '@/lib/auth';
import { route, type IdCtx } from '@/lib/http';
import { createUploadUrl } from '@/lib/services/files';
import { adminDb } from '@/lib/supabase/admin';

export const POST = route(async (req: Request, { params }: IdCtx) => {
  const user = await requireUser(req);
  return createUploadUrl(adminDb(), user.id, (await params).id);
});
