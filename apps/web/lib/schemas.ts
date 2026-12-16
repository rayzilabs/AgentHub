import { z } from 'zod';
import { DOMAINS } from '@/lib/domains';

export const McpServerSchema = z
  .object({
    name: z.string().trim().min(1, 'MCP 需要名稱').regex(/^[A-Za-z0-9_-]+$/, 'MCP 名稱只能用英數字、- 和 _'),
    transport: z.enum(['stdio', 'http', 'remote']),
    command: z.string().trim().optional(),
    args: z.array(z.string()).optional(),
    url: z.url('MCP 網址格式不正確').optional(),
    hosted: z.boolean().optional(),
    headers: z.record(z.string(), z.string()).optional(),
    required_secrets: z
      .array(z.object({
        key: z.string().regex(/^[A-Z][A-Z0-9_]*$/, '金鑰名稱只能用大寫英文、數字和底線，且以英文開頭'),
        description: z.string().optional(),
      }))
      .default([]),
  })
  .superRefine((s, ctx) => {
    if (s.transport === 'stdio' && !s.command) {
      ctx.addIssue({ code: 'custom', message: `MCP「${s.name}」需要啟動指令`, path: ['command'] });
    }
    const hosted = s.transport === 'remote' && s.hosted === true;
    if ((s.transport === 'http' || s.transport === 'remote') && !hosted && !s.url) {
      ctx.addIssue({ code: 'custom', message: `MCP「${s.name}」需要網址`, path: ['url'] });
    }
    if (hosted && s.url) {
      ctx.addIssue({ code: 'custom', message: `MCP「${s.name}」由平台代管，不需要網址`, path: ['url'] });
    }
    if (s.transport === 'remote' && s.url && !s.url.startsWith('https://')) {
      ctx.addIssue({ code: 'custom', message: `MCP「${s.name}」的網址必須是 https`, path: ['url'] });
    }
    if (s.transport === 'remote' && (s.headers || s.required_secrets.length > 0)) {
      ctx.addIssue({ code: 'custom', message: `MCP「${s.name}」由平台通行證驗證，不能設定標頭或金鑰` });
    }
  });

export type McpServer = z.infer<typeof McpServerSchema>;

const McpServerList = z.array(McpServerSchema).superRefine((list, ctx) => {
  const seen = new Set<string>();
  for (const s of list) {
    if (seen.has(s.name)) ctx.addIssue({ code: 'custom', message: `MCP 名稱「${s.name}」重複` });
    seen.add(s.name);
  }
});

const TemplateFields = {
  name: z.string().trim().min(1, '請填寫名稱').max(60, '名稱最多 60 個字'),
  description: z.string().trim().max(500, '介紹最多 500 個字'),
  category: z.string().trim().max(30, '分類最多 30 個字'),
  domain: z.enum(['', ...DOMAINS.map((d) => d.id)], '大類只能選金融或企業營運'),
  system_prompt: z.string(),
  mcp_servers: McpServerList,
  toolbox: z.array(z.string().trim().min(1)).max(4, '工具箱最多勾選 4 個')
    .refine((l) => new Set(l).size === l.length, '工具箱不能重複勾選'),
};

export const TemplateInputSchema = z.object({
  name: TemplateFields.name,
  description: TemplateFields.description.default(''),
  category: TemplateFields.category.default(''),
  domain: TemplateFields.domain.default(''),
  system_prompt: TemplateFields.system_prompt.default(''),
  mcp_servers: TemplateFields.mcp_servers.default([]),
  toolbox: TemplateFields.toolbox.default([]),
  /** 只在建立時決定；TemplatePatchSchema 刻意沒有這個欄位，公開與組織之間不能互換 */
  org_id: z.uuid('組織 id 格式不對').optional(),
});
export type TemplateInput = z.infer<typeof TemplateInputSchema>;

export const TemplatePatchSchema = z.object({
  name: TemplateFields.name.optional(),
  description: TemplateFields.description.optional(),
  category: TemplateFields.category.optional(),
  domain: TemplateFields.domain.optional(),
  system_prompt: TemplateFields.system_prompt.optional(),
  mcp_servers: TemplateFields.mcp_servers.optional(),
  toolbox: TemplateFields.toolbox.optional(),
  process_upload: z.boolean().optional(),
});
export type TemplatePatch = z.infer<typeof TemplatePatchSchema>;

const OrgName = z.string().trim().min(1, '組織名稱 1～50 個字').max(50, '組織名稱 1～50 個字');
/** 做顧問的人刪帳號時：transfer＝轉給最早加入的管理員（沒有其他管理員就刪除）、delete＝跟著刪除。不帶時由資料庫預設 transfer。 */
const CreatorDeletedAction = z.enum(['transfer', 'delete'], '請選擇轉給管理員或跟著刪除');

export const OrgInputSchema = z.object({
  name: OrgName,
  require_template_approval: z.boolean().optional(),
  creator_deleted_action: CreatorDeletedAction.optional(),
});
export type OrgInput = z.infer<typeof OrgInputSchema>;

export const OrgPatchSchema = z.object({
  name: OrgName.optional(),
  require_template_approval: z.boolean().optional(),
  creator_deleted_action: CreatorDeletedAction.optional(),
});
export type OrgPatch = z.infer<typeof OrgPatchSchema>;

export const InviteSchema = z.object({ email: z.email('請輸入有效的 Email') });

export const MemberPatchSchema = z.object({ role: z.enum(['admin', 'member']) });

export const InvitationActionSchema = z.object({ action: z.enum(['approve', 'reject']) });
export const MyInvitationActionSchema = z.object({ action: z.enum(['accept', 'decline']) });

export const MessageTextSchema = z.string().trim().min(1, '請輸入訊息');
