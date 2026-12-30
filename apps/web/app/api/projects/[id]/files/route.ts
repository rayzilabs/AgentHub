import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { readJson, route, type IdCtx } from '@/lib/http';
import { completeUpload, entryName, getProjectTree } from '@/lib/services/files';
import { adminDb } from '@/lib/supabase/admin';


export const GET = route(async (req: Request, { params }: IdCtx) => {
  const user = await requireUser(req);
  return getProjectTree(adminDb(), user.id, (await params).id);
});

export const POST = route(async (req: Request, { params }: IdCtx) => {
  const user = await requireUser(req);
  const input = await readJson(req, z.object({ fileId: z.string().uuid(), folderId: z.string().uuid().nullable(), name: entryName }));
  return completeUpload(adminDb(), user.id, (await params).id, input);
});
