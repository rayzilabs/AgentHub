import { requireUser } from '@/lib/auth';
import { readJson, route, type IdCtx } from '@/lib/http';
import { InviteSchema } from '@/lib/schemas';
import { invite } from '@/lib/services/orgs';
import { adminDb } from '@/lib/supabase/admin';


export const POST = route(async (req: Request, { params }: IdCtx) => {
  const user = await requireUser(req);
  const { email } = await readJson(req, InviteSchema);
  return invite(adminDb(), user.id, (await params).id, email);
});
