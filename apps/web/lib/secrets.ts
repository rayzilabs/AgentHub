import type { McpServer } from '@/lib/schemas';

export type NeededSecret = { server: string; key: string; description?: string };

export function neededSecrets(servers: Pick<McpServer, 'name' | 'required_secrets'>[]): NeededSecret[] {
  return servers.flatMap((s) => (s.required_secrets ?? []).map((r) => ({ server: s.name, key: r.key, description: r.description })));
}
