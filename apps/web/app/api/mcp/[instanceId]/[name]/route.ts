import { env } from '@/lib/env';
import { hostFor } from '@/lib/hosts';
import { route, type RouteCtx } from '@/lib/http';
import { bearerToken, requireProjectToken, signCreatorToken } from '@/lib/platform-tokens';
import { forwardToCreator, keepHostedAlive, recordUsage, resolveRemoteTarget, toolCallName } from '@/lib/services/remote-mcp';
import { adminDb } from '@/lib/supabase/admin';

export const maxDuration = 300;

type Ctx = RouteCtx<{ instanceId: string; name: string }>;

async function handle(req: Request, { params }: Ctx): Promise<Response> {
  const { instanceId, name } = await params;
  const projectId = requireProjectToken(bearerToken(req));
  const db = adminDb();
  const target = await resolveRemoteTarget(db, instanceId, name, projectId);
  if (target.edge) await keepHostedAlive(target.edge, target.versionId);

  const body = req.method === 'POST' ? await req.text() : undefined;
  const tool = toolCallName(body);
  const token = signCreatorToken(
    { iss: env.platformUrl, aud: target.url, sub: instanceId, project_id: projectId, template_id: target.templateId },
    env.mcpSigningKey,
  );
  const started = Date.now();
  const onEnd = tool
    ? (ok: boolean) => recordUsage(db, {
        project_id: projectId, instance_id: instanceId, template_id: target.templateId, creator_id: target.creatorId,
        mcp_name: name, tool, ok, duration_ms: Date.now() - started,
      }).catch((e) => console.error('[mcp] 無法記錄用量', e))
    : undefined;
  // 代管機器可能在休眠：tools/call 先叫醒、只送一次（有副作用的工具不能重送）；其他請求遇 502／503 重試
  const hosted = target.edge
    ? { edgeHeaders: hostFor(target.edge.host).edgeHeaders(target.edge), retries: tool ? 0 : 2, wakeFirst: tool !== null, retryDelayMs: 1000 }
    : {};
  return forwardToCreator(req, body, target.url, token, onEnd, hosted);
}

export const POST = route(handle);
export const GET = route(handle);
export const DELETE = route(handle);
