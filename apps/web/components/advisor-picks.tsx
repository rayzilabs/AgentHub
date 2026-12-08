'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { SecretFields } from '@/components/secret-fields';
import { api } from '@/lib/client-api';
import { hireInOrder } from '@/lib/hire-in-order';
import type { SecretValues } from '@/lib/secrets';
import type { ProjectDetail } from '@/lib/services/projects';
import type { Recommendation } from '@/lib/services/recommendations';

export function AdvisorPicks({ project, problem }: { project: { id: string; name: string }; problem: string }) {
  const router = useRouter();
  const [rec, setRec] = useState<Recommendation | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [secrets, setSecrets] = useState<Record<string, SecretValues>>({});
  const [done, setDone] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const projectUrl = `/projects/${project.id}`;
  const projectApi = `/api/projects/${project.id}`;

  async function load() {
    setRec(null);
    setLoadError(null);
    try {
      const r = await api<Recommendation>(`/api/projects/${project.id}/recommendations`, { method: 'POST', json: { problem } });
      setSelected(new Set(r.picks.filter((p) => p.required_secrets.length === 0).map((p) => p.id)));
      setRec(r);
    } catch (err) {
      setLoadError((err as Error).message);
    }
  }

  // 推薦會呼叫 LLM，strict mode 下 effect 會跑兩次，用 ref 擋掉第二次
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggle(id: string) {
    setErrors(({ [id]: _, ...rest }) => rest);
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!rec) return;
    setBusy(true);
    setSubmitError(null);
    const ids = rec.picks.filter((p) => selected.has(p.id)).map((p) => p.id);
    let results;
    try {
      results = await hireInOrder(
        ids,
        async (id) => {
          await api(`/api/projects/${project.id}/agents`, { method: 'POST', json: { template_id: id, secrets: secrets[id] ?? {} } });
        },
        async () => {
          const detail = await api<ProjectDetail>(projectApi);
          return new Set(detail.agents.flatMap((a) => (a.template_id ? [a.template_id] : [])));
        },
      );
    } catch (err) {
      setSubmitError(`無法確認專案目前有哪些顧問（${(err as Error).message}），請稍後再試`);
      setBusy(false);
      return;
    }
    const nextDone = new Set(done);
    const nextErrors: Record<string, string> = {};
    for (const [id, r] of results) {
      if (r.ok) nextDone.add(id);
      else nextErrors[id] = r.error;
    }
    setDone(nextDone);
    setErrors(nextErrors);
    if (ids.every((id) => nextDone.has(id))) router.push(projectUrl);
    else setBusy(false);
  }

  const pending = [...selected].filter((id) => !done.has(id)).length;
  const enterLink = (label: string) => <Link href={projectUrl} className="btn btn-plain">{label}</Link>;

  if (loadError) {
    return (
      <div className="panel space-y-4 p-6">
        <p className="font-medium">專案「{project.name}」已建立。</p>
        <p role="alert" className="notice notice-error">{loadError}</p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => { void load(); }} className="btn btn-secondary">再試一次</button>
          {enterLink('進入專案')}
        </div>
      </div>
    );
  }

  if (!rec) {
    return (
      <div className="panel space-y-3 p-6" aria-live="polite">
        <p className="font-medium">專案「{project.name}」已建立，正在準備工作電腦。</p>
        <p className="text-muted">正在找適合的顧問…（通常幾秒，最久約半分鐘）</p>
        {enterLink('略過，進入專案')}
      </div>
    );
  }

  const uncovered = rec.uncovered && (
    <p className="notice notice-warn">這部分目前沒有顧問處理：{rec.uncovered}</p>
  );

  if (rec.picks.length === 0) {
    return (
      <div className="panel space-y-4 p-6">
        <p className="font-medium">專案「{project.name}」已建立。</p>
        {uncovered || <p className="text-muted">目前市集裡沒有適合這個問題的顧問</p>}
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/" className="btn btn-secondary">到市集看看</Link>
          {enterLink('進入專案')}
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="panel space-y-4 p-6">
      <div>
        <p className="font-medium">專案「{project.name}」已建立，正在準備工作電腦。</p>
        <p className="text-muted">這幾位顧問適合一起處理你的問題：</p>
      </div>
      <ul className="space-y-3">
        {rec.picks.map((p) => {
          const added = done.has(p.id);
          const checked = selected.has(p.id);
          return (
            <li key={p.id} className="rounded-xl bg-sunken p-4">
              <label className="flex items-start gap-3">
                <input type="checkbox" className="mt-1.5 size-4" checked={checked || added} disabled={added || busy}
                  onChange={() => toggle(p.id)} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <Link href={`/templates/${p.id}`} target="_blank" className="font-medium text-link hover:underline">
                      {p.name}
                    </Link>
                    <span className="chip">{p.category}</span>
                    {p.org_name && <span className="chip chip-sage">{p.org_name}</span>}
                    {p.required_secrets.length > 0 && <span className="chip chip-brand">需要你的金鑰</span>}
                    {added && <span className="chip chip-sage">已加入</span>}
                  </span>
                  <span className="mt-1 block text-muted">{p.reason}</span>
                </span>
              </label>
              {checked && !added && p.required_secrets.length > 0 && (
                <div className="mt-3">
                  <SecretFields needed={p.required_secrets} values={secrets[p.id] ?? {}}
                    onChange={(v) => setSecrets((all) => ({ ...all, [p.id]: v }))} />
                </div>
              )}
              {errors[p.id] && <p role="alert" className="notice notice-error mt-3">{errors[p.id]}</p>}
            </li>
          );
        })}
      </ul>
      {uncovered}
      {submitError && <p role="alert" className="notice notice-error">{submitError}</p>}
      <div className="flex flex-wrap items-center gap-3">
        {enterLink(done.size > 0 ? '進入專案' : '略過，進入專案')}
        <button disabled={busy || pending === 0} className="btn btn-primary min-h-12">
          {busy ? '加入中…' : `加入 ${pending} 位並進入`}
        </button>
      </div>
    </form>
  );
}
