'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client-api';
import type { McpServer } from '@/lib/schemas';
import { neededSecrets } from '@/lib/secrets';
import { SecretFields, type SecretValues } from './secret-fields';

type ProjectOption = { id: string; name: string };
/** 只需要 MCP 名稱與需要的金鑰；不會拿到創作者的指令、網址或 headers。 */
type HireMcpServer = Pick<McpServer, 'name' | 'required_secrets'>;

export function HireForm({ templateId, mcpServers, projects }: { templateId: string; mcpServers: HireMcpServer[]; projects: ProjectOption[] }) {
  const router = useRouter();
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '');
  const [secrets, setSecrets] = useState<SecretValues>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const needed = neededSecrets(mcpServers);

  if (projects.length === 0) {
    return (
      <div>
        <div className="notice notice-info">要先有一個專案才能加入顧問。</div>
        <Link href="/projects" className="btn btn-secondary mt-3">建立專案</Link>
      </div>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/api/projects/${projectId}/agents`, { method: 'POST', json: { template_id: templateId, secrets } });
      router.push(`/projects/${projectId}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block">
        <span className="label">加入哪個專案</span>
        <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="field">
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <SecretFields needed={needed} values={secrets} onChange={setSecrets} />
      {error && <p role="alert" className="notice notice-error">{error}</p>}
      <button disabled={busy} className="btn btn-primary w-full">
        {busy ? '加入中…' : '加入這位顧問'}
      </button>
    </form>
  );
}
