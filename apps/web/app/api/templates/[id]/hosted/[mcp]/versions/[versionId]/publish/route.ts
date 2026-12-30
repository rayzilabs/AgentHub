import { requireUser } from '@/lib/auth';
import { route, type RouteCtx } from '@/lib/http';
import { getVersion, publicVersion, publishVersion } from '@/lib/services/hosted-mcp';
import { adminDb } from '@/lib/supabase/admin';

type Ctx = RouteCtx<{ id: string; mcp: string; versionId: string }>;

export const POST = route(async (req: Request, { params }: Ctx) => {
  const user = await requireUser(req);
  const { id, mcp, versionId } = await params;
  const db = adminDb();
  await getVersion(db, user.id, id, mcp, versionId);
  return publicVersion(await publishVersion(db, user.id, versionId));
});
