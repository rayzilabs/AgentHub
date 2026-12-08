'use client';

import type { McpServer } from '@/lib/schemas';

export type NeededSecret = { server: string; key: string; description?: string };
export type SecretValues = Record<string, Record<string, string>>;

export function neededSecrets(servers: Pick<McpServer, 'name' | 'required_secrets'>[]): NeededSecret[] {
  return servers.flatMap((s) => (s.required_secrets ?? []).map((r) => ({ server: s.name, ...r })));
}

export function SecretFields({ needed, values, onChange }: { needed: NeededSecret[]; values: SecretValues; onChange: (v: SecretValues) => void }) {
  if (needed.length === 0) return null;
  return (
    <fieldset className="rounded-xl bg-sunken p-4 [&>legend+*]:clear-left">
      <legend className="float-left mb-1 w-full text-sm font-medium">這位顧問的工具需要你的金鑰</legend>
      <p className="hint mt-0">只會存在你的專案裡，創作者看不到。</p>
      {needed.map((n) => (
        <label key={`${n.server}.${n.key}`} className="mt-3 block">
          <span className="label"><span className="chip mr-2">{n.server}</span>{n.key}</span>
          {n.description && <span className="hint block">{n.description}</span>}
          <input
            required
            type="password"
            autoComplete="off"
            value={values[n.server]?.[n.key] ?? ''}
            onChange={(e) => onChange({ ...values, [n.server]: { ...values[n.server], [n.key]: e.target.value } })}
            className="field font-mono"
          />
        </label>
      ))}
    </fieldset>
  );
}
