import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';

process.loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url)));

const { adminDb } = await import('../lib/supabase/admin');
const { env } = await import('../lib/env');
const { apiHostedClient, BUSINESS_AGENTS_ROOT, loadDemoAgents, publishDemoAgents } = await import('../lib/demo');
const { findUserIdByEmail } = await import('../lib/runtime-session');

// 用法：pnpm exec tsx scripts/seed-business-agents.ts [--only ip,esg] [--org <組織 id> --creator <組織成員 email>]
// 不給 --org 就上架到公開市集；給 --org 就上架成該組織專用（只有成員看得到、租得到），--creator 要是該組織的成員。
const { values: args } = parseArgs({
  options: {
    only: { type: 'string' },
    org: { type: 'string' },
    creator: { type: 'string', default: 'creator@demo.agenthub.app' },
  },
});

// 不建專案、不租用；用既有帳號上架，不動它的密碼
const db = adminDb();
const creatorId = await findUserIdByEmail(db, args.creator);
if (!creatorId) {
  console.error(`找不到帳號 ${args.creator}。Demo 創作者帳號要先執行 scripts/seed-demo.ts 建立；其他帳號要先在網站註冊。`);
  process.exit(1);
}

let agents = await loadDemoAgents(BUSINESS_AGENTS_ROOT);
if (args.only) {
  const wanted = args.only.split(',').map((s) => s.trim()).filter(Boolean);
  const unknown = wanted.filter((slug) => !agents.some((a) => a.slug === slug));
  if (unknown.length) {
    console.error(`demo/business-agents/ 底下沒有這些資料夾：${unknown.join('、')}。可用的有：${agents.map((a) => a.slug).join('、')}`);
    process.exit(1);
  }
  agents = agents.filter((a) => wanted.includes(a.slug));
}

// 代管 MCP 的部署由正式站推進（部署檢查要用只在正式站的平台私鑰）。
// 以 admin 產生一次性登入連結、在這裡兌換成 session，取得創作者的 access token；不寄信、不改密碼
const { data: link, error: linkError } = await db.auth.admin.generateLink({ type: 'magiclink', email: args.creator });
if (linkError) throw linkError;
const anon = createClient(env.supabaseUrl, env.supabasePublishableKey, { auth: { persistSession: false } });
const { data: session, error: otpError } = await anon.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties.hashed_token });
if (otpError || !session.session) throw otpError ?? new Error('取不到創作者的登入 session');
const hosted = apiHostedClient(env.platformUrl, session.session.access_token);
console.log(`代管 MCP 由 ${env.platformUrl} 部署；上架到${args.org ? `組織 ${args.org}` : '公開市集'}`);

for (const p of await publishDemoAgents(db, creatorId, agents, hosted, args.org)) {
  const deployed = p.deployed.length ? `；部署新版代管 MCP：${p.deployed.join('、')}` : '';
  console.log(`${p.created ? '已建立' : '已更新'}並上架：${p.name}${deployed}`);
}
await anon.auth.signOut({ scope: 'local' });
