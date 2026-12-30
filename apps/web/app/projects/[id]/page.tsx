import type { IdCtx } from '@/lib/http';
import { BackLink } from '@/components/back-link';
import { Workspace } from '@/components/workspace/workspace';
import { orNotFound, requirePageUser } from '@/lib/page-guards';
import { getProjectDetail } from '@/lib/services/projects';
import { adminDb } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export default async function ProjectPage({ params }: IdCtx) {
  const { id } = await params;
  const user = await requirePageUser(`/projects/${id}`);
  const initial = await orNotFound(getProjectDetail(adminDb(), user.id, id));
  return (
    <>
      <BackLink href="/projects" label="我的專案" />
      <Workspace initial={initial} />
    </>
  );
}
