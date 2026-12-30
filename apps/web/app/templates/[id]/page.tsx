import type { IdCtx } from '@/lib/http';
import Link from 'next/link';
import { BackLink } from '@/components/back-link';
import { HireForm } from '@/components/hire-form';
import { currentUser } from '@/lib/auth';
import { domainLabel } from '@/lib/domains';
import { orNotFound } from '@/lib/page-guards';
import { listProjects } from '@/lib/services/projects';
import { getTemplate } from '@/lib/services/templates';
import { adminDb } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export default async function TemplatePage({ params }: IdCtx) {
  const { id } = await params;
  const user = await currentUser();
  const [template, projects] = await Promise.all([
    orNotFound(getTemplate(adminDb(), id, user?.id ?? null)),
    user ? listProjects(adminDb(), user.id) : [],
  ]);

  return (
    <>
    <BackLink href="/" label="市集" />
    <div className="grid gap-8 pb-10 pt-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-12 lg:pb-14 lg:pt-6">
      <header className="min-w-0">
        {template.org_name && <p className="mb-2"><span className="chip">「{template.org_name}」組織專用</span></p>}
        <p className="text-sm"><span className="font-medium text-link">{domainLabel(template.domain) && `${domainLabel(template.domain)} · `}{template.category || '未分類'}</span><span className="text-muted">，由 {template.creator_name || '匿名創作者'} 製作</span></p>
        <h1 className="mt-2 font-display text-2xl font-bold sm:text-4xl">{template.name}</h1>
        <p className="mt-5 max-w-2xl whitespace-pre-line text-muted sm:text-xl">{template.description || '（創作者還沒寫介紹）'}</p>
      </header>

      <aside className="panel h-fit p-6 shadow-float lg:sticky lg:top-[calc(var(--nav-h,57px)+1.5rem)] lg:max-h-[calc(100dvh-var(--nav-h,57px)-3rem)] lg:overflow-y-auto lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <h2 className="mb-4 text-xl font-semibold">加入你的專案</h2>
        {template.status === 'pending' ? (
          <p className="text-muted">等管理員核准後才能加入專案。<Link href={`/creator/${template.id}`} className="link">回去編輯</Link></p>
        ) : template.status === 'draft' ? (
          <p className="text-muted">{template.org_id ? '這是草稿，上架後才能加入專案。' : '這是你的草稿，上架後才能加入專案。'}<Link href={`/creator/${template.id}`} className="link">回去編輯</Link></p>
        ) : user ? (
          <HireForm templateId={template.id} mcpServers={template.mcp_servers.map((s) => ({ name: s.name, required_secrets: s.required_secrets }))} projects={projects.map((p) => ({ id: p.id, name: p.name }))} />
        ) : (
          <p className="text-muted"><Link href={`/login?next=/templates/${template.id}`} className="link">登入</Link>後就能加入專案。</p>
        )}
      </aside>

      <section className="min-w-0 lg:col-start-1">
        <h2 className="group-title text-base">這位顧問會的事</h2>
        {template.skills.length === 0 && template.toolbox_skills.length === 0 && <p className="hint">沒有額外的 skill，只靠創作者寫的工作方法。</p>}
        {(template.skills.length > 0 || template.toolbox_skills.length > 0) && (
          <ul className="grid gap-3 sm:grid-cols-2">
            {template.skills.map((s) => (
              <li key={s.name} className="panel min-w-0 p-5 [overflow-wrap:anywhere]">
                <div className="font-medium">{s.name}</div>
                <div className="mt-1 text-sm text-muted">{s.description}</div>
              </li>
            ))}
            {template.toolbox_skills.map((s) => (
              <li key={s.name} className="panel min-w-0 p-5 [overflow-wrap:anywhere]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{s.title}</span>
                  <span className="chip">官方工具箱</span>
                </div>
                <div className="mt-1 text-sm text-muted">{s.summary}</div>
              </li>
            ))}
          </ul>
        )}

        {template.mcp_servers.length > 0 && (
          <>
            <h2 className="group-title mt-10 text-base">會用到的工具</h2>
            <ul className="flex flex-wrap gap-2 px-1">
              {template.mcp_servers.map((s) => <li key={s.name} className="chip">{s.name}</li>)}
            </ul>
          </>
        )}
      </section>
    </div>
    </>
  );
}
