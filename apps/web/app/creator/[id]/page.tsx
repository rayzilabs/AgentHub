import type { IdCtx } from '@/lib/http';
import { BackLink } from '@/components/back-link';
import { TemplateEditor } from '@/components/template-editor';
import { orNotFound, requirePageUser } from '@/lib/page-guards';
import { listMyOrgs } from '@/lib/services/orgs';
import { getEditableTemplate } from '@/lib/services/templates';
import { listToolbox } from '@/lib/services/toolbox';
import { adminDb } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export default async function EditTemplatePage({ params }: IdCtx) {
  const { id } = await params;
  const user = await requirePageUser(`/creator/${id}`);
  const [template, toolbox] = await Promise.all([
    orNotFound(getEditableTemplate(adminDb(), user.id, id)),
    listToolbox(adminDb()),
  ]);
  const orgName = template.org_id
    ? (await listMyOrgs(adminDb(), user.id)).find((o) => o.id === template.org_id)?.name ?? null
    : null;
  return (
    <div className="mx-auto max-w-3xl pb-10">
      <div className="mb-4">
        <BackLink href="/creator" label="我上架的 agent" />
      </div>
      <TemplateEditor initial={template} orgName={orgName} toolbox={toolbox} />
    </div>
  );
}
