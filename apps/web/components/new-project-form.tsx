'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AdvisorPicks } from '@/components/advisor-picks';
import { api } from '@/lib/client-api';

export function NewProjectForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; name: string; problem: string } | null>(null);
  const hasProblem = problem.trim().length > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // 建立期間欄位還能改，所以推薦要用送出當下的值
    const sent = { name: name.trim(), problem: problem.trim() };
    setBusy(true);
    setError(null);
    try {
      const p = await api<{ id: string }>('/api/projects', { method: 'POST', json: { name: sent.name } });
      if (sent.problem) {
        setCreated({ id: p.id, ...sent });
        router.refresh();
      } else {
        router.push(`/projects/${p.id}`);
      }
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (created) return <AdvisorPicks project={{ id: created.id, name: created.name }} problem={created.problem} />;

  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block">
        <span className="sr-only">專案名稱</span>
        <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：第四季新產品上市"
          className="field mt-0 rounded-full px-5" />
      </label>
      <label className="block">
        <span className="label">想處理什麼問題？（選填，填了會推薦顧問）</span>
        <textarea value={problem} onChange={(e) => setProblem(e.target.value)} maxLength={500} rows={3}
          placeholder="例如：要跟新供應商簽一年的合約，想確認條款和稅務" className="field" />
      </label>
      <div className="flex items-center justify-end gap-3">
        <span className="hint mt-0" aria-hidden="true">{problem.length}/500</span>
        <button disabled={busy} className="btn btn-primary min-h-12">
          {busy ? '建立中…' : hasProblem ? '建立並推薦顧問' : '建立專案'}
        </button>
      </div>
      {error && <p role="alert" className="notice notice-error">{error}</p>}
    </form>
  );
}
