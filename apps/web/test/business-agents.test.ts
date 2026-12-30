import { readdir, readFile } from 'node:fs/promises';
import path, { posix } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { BUSINESS_AGENTS_ROOT, loadDemoAgents, type DemoAgent } from '@/lib/demo';
import type { DomainId } from '@/lib/domains';
import { parseSkillsZip } from '@/lib/skills-zip';

/**
 * 只上架到市集的顧問（demo/business-agents/<slug>/）的共用規則。新增顧問時在這裡加一筆設定，
 * 沒有設定的資料夾會讓測試失敗，避免漏測。
 */
type AgentSpec = {
  /** 市集大類，預設企業營運；債券這類金融顧問也放這裡，因為 demo/agents 會被租進 Demo 專案 */
  domain?: DomainId;
  skills: string[];
  /** agent.json 的 mcp_servers（含 schema 預設值） */
  mcpServers: unknown[];
  /** system prompt 要寫出的 MCP 工具名稱（runtime 給模型的名稱是 <MCP 名稱，- 換成 _>__<工具>） */
  toolNames: string[];
  /** 每個 SKILL.md 開頭都要讀的專案記憶 */
  playbook: string;
  /** 共同開頭聲明之後，這位顧問另外要有的句子 */
  extraDisclaimer?: string;
  /** NOTICE.md 必須提到的來源與授權 */
  noticeMentions: string[];
  /** 檔案（相對於 skills/）允許出現的禁用詞：用語對照表、說明「不要套用某外國法」時會點名它 */
  allowedTerms?: Record<string, string[]>;
  /** 不放數字與價格、所以不用標「資料截至」的範本（相對於 skills/） */
  undatedReferences?: string[];
  /** 每個 skill 的 description 都要符合的寫法（例如寫明「什麼情況用」） */
  descriptionPattern?: RegExp;
  /** 這個領域另外要擋的外國制度專有名詞（agent.json 與 skill 檔都檢查，不受 allowedTerms 影響） */
  bannedPattern?: RegExp;
};

const DEMO_NOTE = '（示範內容，正式版本將由執業專業人士提供）';
const DISCLAIMER = '以下為一般性分析，不構成正式法律、財務或授信意見';
const CHINA_TERMS = ['視頻', '營銷', '質量', '用戶', '性價比', '網絡', '信息', '軟件', '優化', '打造爆款'];
// 美國法規與美國情境殘留；`${CLAUDE_SKILL_DIR}` 這類 skill 變數不算，只擋「$ 後面接數字」的美元金額
const US_RESIDUE = ['FTC', 'CAN-SPAM', 'GDPR', 'CCPA', 'FLSA', 'at-will', '401(k)', 'W-2', 'Product Hunt', 'MRR', 'paywall', 'USD'];
const DOLLAR_AMOUNT = /\$\s?\d/;

const AGENTS: Record<string, AgentSpec> = {
  bond: {
    domain: 'finance',
    skills: [
      'bond-etf-vs-direct', 'bond-setup', 'bond-types', 'credit-spread', 'duration-sensitivity',
      'us-tw-linkage', 'yield-curve', 'yield-price-calc',
    ],
    mcpServers: [{ name: 'taiwan-law', transport: 'remote', hosted: true, required_secrets: [] }],
    toolNames: ['taiwan_law__search_taiwan_laws', 'taiwan_law__search_taiwan_regulations'],
    playbook: 'bond-playbook',
    extraDisclaimer: '不推薦個別債券或基金，也不判斷進出場時機',
    noticeMentions: [
      'joselillotrax-cell/fixed-income-mcp', 'JoelLewis/finance_skills', 'howard-lynn-ye/Fin-RSI', 'HKUDS/Vibe-Trading', 'MIT',
      'TauricResearch/Trading-R1', 'anthropics/financial-services', 'Apache License 2.0',
    ],
    descriptionPattern: /時用|用：/,
    // 美國公債與美國市場制度（台灣沒有的抗通膨公債、美國券號、美國評等機構的等級寫法、美國券商與報價系統）
    bannedPattern: /TIPS|CUSIP|Bloomberg|\bLSEG\b|Moody|S&P|municipal|30\/360/i,
  },
  accounting: {
    skills: [
      'accounting-setup', 'bookkeeping-vouchers', 'business-tax', 'corporate-income-tax',
      'invoices', 'month-end-close', 'tax-calendar', 'withholding',
    ],
    mcpServers: [
      { name: 'taiwan-law', transport: 'remote', hosted: true, required_secrets: [] },
      { name: 'taiwan-holidays', transport: 'remote', hosted: true, required_secrets: [] },
      { name: 'taiwan-company', transport: 'remote', hosted: true, required_secrets: [] },
    ],
    toolNames: ['taiwan_law__search_taiwan_laws', 'taiwan_holidays__add_workdays', 'taiwan_company__lookup_ubn'],
    playbook: 'accounting-playbook',
    noticeMentions: [
      'anthropics/knowledge-work-plugins', 'Apache License 2.0', 'StuartYo/ledger-room', 'joepspsps2/tw-payroll-rules',
      'amplify-lab/summa-tw-accounting', 'asgard-ai-platform/mcp-tw-company', 'MIT',
    ],
    descriptionPattern: /時用|用：/,
    bannedPattern: /1099|W-9|\bIRS\b|sales tax|estimated tax|self-employment|QuickBooks|Xero|\bEIN\b|\bCPA\b|Schedule C/i,
  },
  legal: {
    skills: [
      'ad-claims-review', 'contract-review', 'legal-letter', 'legal-risk-triage',
      'legal-setup', 'nda-review', 'online-terms-review', 'privacy-check',
    ],
    mcpServers: [{ name: 'taiwan-law', transport: 'remote', hosted: true, required_secrets: [] }],
    toolNames: [],
    playbook: 'legal-playbook',
    noticeMentions: ['anthropics/claude-for-legal', 'anthropics/knowledge-work-plugins', 'Apache License 2.0'],
    allowedTerms: {
      'ad-claims-review/SKILL.md': ['FTC'],
      'privacy-check/SKILL.md': ['GDPR', 'CCPA'],
      'privacy-check/references/vendor-and-crossborder.md': ['GDPR'],
    },
    undatedReferences: ['legal-letter/references/templates.md', 'privacy-check/references/notice-template.md'],
  },
  hr: {
    skills: [
      'harassment-bullying', 'hiring', 'hr-setup', 'leave', 'onboarding-contract',
      'payroll-insurance', 'termination', 'worker-classification', 'working-hours',
    ],
    mcpServers: [
      { name: 'taiwan-payroll', transport: 'remote', hosted: true, required_secrets: [] },
      { name: 'taiwan-holidays', transport: 'remote', hosted: true, required_secrets: [] },
      { name: 'taiwan-law', transport: 'remote', hosted: true, required_secrets: [] },
    ],
    toolNames: [
      'taiwan_payroll__calculate_payroll', 'taiwan_holidays__count_workdays',
      'taiwan_law__search_taiwan_laws', 'taiwan_law__search_taiwan_regulations', 'taiwan_law__search_taiwan_judgments',
    ],
    playbook: 'hr-playbook',
    noticeMentions: ['anthropics/claude-for-legal', 'anthropics/knowledge-work-plugins', 'Apache License 2.0', 'hikari5014/Labor-Pixie', 'law24tw/tw-legal-calc', 'MIT'],
    descriptionPattern: /時用|用：/,
    bannedPattern: /at-will|FLSA|401\(?k\)?|W-2|\bexempt\b|state law|RSU|EEOC|OSHA|COBRA|FMLA/i,
  },
  grants: {
    skills: [
      'grant-execution', 'grant-matching', 'grant-proposal', 'grants-setup', 'policy-loans',
      'tender-bid', 'tender-performance', 'tender-search',
    ],
    mcpServers: [
      { name: 'taiwan-law', transport: 'remote', hosted: true, required_secrets: [] },
      { name: 'taiwan-holidays', transport: 'remote', hosted: true, required_secrets: [] },
    ],
    toolNames: [
      'taiwan_law__search_taiwan_laws', 'taiwan_law__search_taiwan_regulations',
      'taiwan_holidays__count_workdays', 'taiwan_holidays__add_workdays',
    ],
    playbook: 'grants-playbook',
    extraDisclaimer: '補助與標案資訊以主管機關當年度公告及招標文件為準',
    noticeMentions: [
      'anthropics/knowledge-work-plugins', 'Apache License 2.0', 'ConquestCapital/bid-manager-rfp-skills',
      'Openclaw-Metis/rfp-architect', 'x0c/tech-proposal-writing-skill', 'serzh261/proposal-writing-skill',
      'greenQQQ/bidding-radar-concept', 'msitarzewski/agency-agents', 'MIT',
    ],
  },
  counterparty: {
    skills: [
      'counterparty-documents', 'dd-report', 'dd-setup', 'entity-verification', 'litigation-check', 'public-records-check',
    ],
    mcpServers: [
      { name: 'taiwan-company', transport: 'remote', hosted: true, required_secrets: [] },
      { name: 'taiwan-counterparty', transport: 'remote', hosted: true, required_secrets: [] },
      { name: 'taiwan-law', transport: 'remote', hosted: true, required_secrets: [] },
    ],
    toolNames: [
      'taiwan_company__lookup_ubn', 'taiwan_company__get_directors', 'taiwan_company__lookup_tax_registration',
      'taiwan_counterparty__check_labor_violations', 'taiwan_counterparty__check_environmental_penalties',
      'taiwan_law__search_taiwan_judgments',
    ],
    playbook: 'dd-playbook',
    noticeMentions: [
      'davideldersveld/Finance-for-Cowork', 'MIT', 'duhu2000/financial-services-qcc', 'Apache License 2.0',
      'anthropics/financial-services-plugins', 'anthropics/knowledge-work-plugins', 'broomva/open-kyb',
      'paulieb89/uk-due-diligence-mcp',
    ],
    descriptionPattern: /時用|用：/,
    // 外國 KYC／KYB 制度（美國制裁名單、政治人物名單、受益所有人申報、英國公司登記、中國工商與失信名單）
    bannedPattern: /OFAC|\bPEP\b|\bUBO\b|Companies House|USCC|失信被执行|统一社会信用代码|\bSEC\b/,
  },
  ip: {
    skills: [
      'copyright-ownership', 'ip-dispute-response', 'ip-setup', 'patent-strategy',
      'trade-secrets', 'trademark-clearance', 'trademark-filing',
    ],
    mcpServers: [{ name: 'taiwan-law', transport: 'remote', hosted: true, required_secrets: [] }],
    toolNames: ['taiwan_law__search_taiwan_laws', 'taiwan_law__search_taiwan_judgments', 'taiwan_law__get_taiwan_judgment'],
    playbook: 'ip-playbook',
    noticeMentions: ['anthropics/claude-for-legal', 'Apache License 2.0', 'jordanteague/TMrex', 'MIT'],
    // 著作權法第 65 條第 2 項第 3 款的原文「所利用之質量」
    allowedTerms: { 'copyright-ownership/references/ownership-and-licensing.md': ['質量'] },
    descriptionPattern: /時用|用：/,
    // 美國智財制度（聯邦商標法、混淆判斷因素、數位千禧年著作權法的通知下架、美國專利商標局與其審判委員會、美國法典、合理使用的英文說法）與中國、歐盟主管機關
    bannedPattern: /Lanham|DuPont|Sleekcraft|DMCA|USPTO|TTAB|TSDR|U\.S\.C|fair use|Section 2\(|EUIPO|CNIPA|国家知识产权局|专利/,
  },
  'privacy-security': {
    skills: [
      'data-inventory', 'data-subject-requests', 'incident-response', 'privacy-setup',
      'security-baseline', 'security-plan', 'security-questionnaire', 'website-privacy',
    ],
    mcpServers: [{ name: 'taiwan-law', transport: 'remote', hosted: true, required_secrets: [] }],
    toolNames: ['taiwan_law__search_taiwan_laws', 'taiwan_law__search_taiwan_regulations', 'taiwan_law__search_taiwan_judgments'],
    playbook: 'privacy-playbook',
    noticeMentions: [
      'anthropics/claude-for-legal', 'anthropics/knowledge-work-plugins', 'google/vsaq', 'Apache License 2.0',
      'better-isms/grcskills', 'goul4rt/lgpd-skills', 'mhfed/vn-law-check', 'kgelster/ecom-cookie-audit',
      'Sushegaad/Claude-Skills-Governance-Risk-and-Compliance', 'MIT',
    ],
    undatedReferences: [
      'data-subject-requests/references/reply-templates.md',
      'incident-response/references/notice-templates.md',
      'website-privacy/references/privacy-policy-template.md',
    ],
    descriptionPattern: /時用|用：/,
    // 外國個資與資安制度（巴西、歐盟、英國、美國醫療、歐盟資安指令、美國稽核報告）。
    // 刻意區分大小寫：NOTICE.md 的來源 repo 名稱 goul4rt/lgpd-skills 是小寫，不應被擋
    bannedPattern: /LGPD|ANPD|\bDPO\b|CNIL|\bICO\b|HIPAA|NIS ?2|\bDORA\b|SOC ?2|Standard Contractual/,
  },
  'trade-customs': {
    skills: [
      'customs-clearance', 'hs-classification', 'import-duty-estimate', 'incoterms',
      'origin-fta', 'small-parcel-ecommerce', 'trade-controls', 'trade-setup',
    ],
    mcpServers: [
      { name: 'taiwan-trade', transport: 'remote', hosted: true, required_secrets: [] },
      { name: 'taiwan-law', transport: 'remote', hosted: true, required_secrets: [] },
    ],
    toolNames: [
      'taiwan_trade__search_tariff', 'taiwan_trade__get_tariff', 'taiwan_trade__search_rulings',
      'taiwan_trade__get_trade_rules', 'taiwan_trade__explain_trade_codes', 'taiwan_trade__screen_export_entity',
      'taiwan_law__search_taiwan_laws',
    ],
    playbook: 'trade-playbook',
    noticeMentions: [
      'mochistudio-vn/kitviet', 'MIT', 'sickn33/agentic-awesome-skills', 'Apache License 2.0', 'elimorals/Skills_MX',
      'a5c-ai/babysitter', 'alexrf00/sealed-skills', 'wonsukchoi/domain-experts', 'thecolab-ai/.skills',
    ],
    descriptionPattern: /時用|用：/,
    // 越南、美國、歐盟、墨西哥的關務制度（來源 skill 的殘留）
    bannedPattern: /Hải quan|VNACCS|\bCBP\b|\bHTSUS?\b|USMCA|\bEORI\b|Section 301|\bISF\b|TIGIE|pedimento|\bIVA\b|\bVAT\b|kv:/,
  },
  'real-estate': {
    skills: [
      'buying-process', 'holding-tax', 'mortgage-budget', 'presale-homes', 'price-lookup',
      'realestate-setup', 'renting', 'transaction-tax',
    ],
    mcpServers: [{ name: 'taiwan-law', transport: 'remote', hosted: true, required_secrets: [] }],
    toolNames: ['taiwan_law__search_taiwan_laws', 'taiwan_law__search_taiwan_judgments'],
    playbook: 'realestate-profile',
    noticeMentions: [
      'soreavis/property-deep-dive', 'tahodev/baodao-skill', 'wenchiehlee/skills', 'jackychenlu/tw-life-api-toolbox',
      'clawic/skills', 'zubair-trabzada/ai-realestate-claude', 'MIT', 'hermes-hq/hodios-dist', 'CC0', '政府資料開放授權條款',
    ],
    descriptionPattern: /時用|用：/,
    // 美國不動產制度（產權保險、第三方價金託管、房屋檢驗、社區管理費組織、房貸保險、多重上市系統）
    bannedPattern: /\bescrow\b|title insurance|\bHOA\b|\bPMI\b|\bMLS\b|Zillow|Redfin|closing costs|home inspection/i,
  },
  marketing: {
    skills: [
      'campaign-plan', 'copywriting', 'customer-competitor-research', 'line-official-account',
      'marketing-setup', 'seo-ai-visibility', 'social-content',
    ],
    mcpServers: [{ name: 'tw-marketing', transport: 'remote', hosted: true, required_secrets: [] }],
    toolNames: ['tw_marketing__tw_calendar', 'tw_marketing__site_audit'],
    playbook: 'marketing-playbook',
    extraDisclaimer: '行銷成效會因產業、預算與執行而不同；涉及廣告法規的內容請另請法務確認',
    noticeMentions: ['anthropics/knowledge-work-plugins', 'Apache License 2.0', 'coreyhaines31/marketingskills', 'MIT'],
    allowedTerms: { 'copywriting/references/tw-wording.md': CHINA_TERMS },
  },
  esg: {
    skills: [
      'customer-esg-questionnaire', 'esg-obligations', 'esg-setup', 'ghg-inventory', 'green-claims-check',
      'inventory-review', 'sustainability-report',
    ],
    mcpServers: [{ name: 'taiwan-law', transport: 'remote', hosted: true, required_secrets: [] }],
    toolNames: ['taiwan_law__search_taiwan_laws', 'taiwan_law__search_taiwan_regulations'],
    playbook: 'esg-playbook',
    noticeMentions: [
      'mcorbett51090/RavenClaude', 'mohitagw15856/pm-claude-skills', 'takusaotome/claude-skills-library',
      'msitarzewski/agency-agents', 'microsoft/cat-agent-skills', 'asgard-ai-platform/skills', 'MIT',
    ],
    // 「質量平衡法」是環境部盤查辦法的法定用語
    allowedTerms: { 'ghg-inventory/references/inventory-steps.md': ['質量'] },
    descriptionPattern: /時用|用：/,
    // 外國揭露制度與外國排放係數（台灣盤查要用環境部公告係數與能源署電力係數）
    bannedPattern: /ESRS|\bSEC\b|\bEPA\b|DEFRA|eGRID|SB ?253|SB ?261/,
  },
};

describe('business-agents 資料夾都有測試設定', () => {
  it('每個顧問資料夾都在 AGENTS 對照表裡', async () => {
    const dirs = (await readdir(BUSINESS_AGENTS_ROOT, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
    expect(dirs).toEqual(Object.keys(AGENTS).sort());
  });
});

// 所有顧問只讀一次：每次都會打包 skill 並讀代管 MCP 套件（taiwan-law 約 36 MB），每個 describe 各讀一次會在完整測試時逾時
let loaded: Promise<DemoAgent[]> | undefined;
const loadAll = () => (loaded ??= loadDemoAgents(BUSINESS_AGENTS_ROOT));

describe.each(Object.entries(AGENTS))('%s', (slug, spec) => {
  let agent: DemoAgent;
  let files: { file: string; text: string }[];
  beforeAll(async () => {
    const found = (await loadAll()).find((a) => a.slug === slug);
    if (!found) throw new Error(`找不到 demo/business-agents/${slug}`);
    agent = found;
    files = Object.entries(unzipSync(agent.skillsZip)).map(([file, bytes]) => ({ file, text: strFromU8(bytes) }));
  }, 60_000);

  // 格式由 loadDemoAgents 讀檔時的 TemplateInputSchema 驗證
  it('大類符合設定（預設企業營運）', () => {
    expect(agent.input.domain).toBe(spec.domain ?? 'business');
  });

  it('兩句標示都在', () => {
    expect(agent.input.description).toContain(DEMO_NOTE);
    expect(agent.input.system_prompt).toContain(DISCLAIMER);
    if (spec.extraDisclaimer) expect(agent.input.system_prompt).toContain(spec.extraDisclaimer);
  });

  it('skill zip 解析得出確認過的 skill 清單', () => {
    expect(parseSkillsZip(agent.skillsZip).map((k) => k.name).sort()).toEqual([...spec.skills].sort());
  });

  it('MCP 設定符合，代管 MCP 的套件讀得到', () => {
    expect(agent.input.mcp_servers).toEqual(spec.mcpServers);
    for (const [name, pkg] of Object.entries(agent.hosted)) expect(Object.keys(pkg), name).toContain('mcp.json');
  });

  // 只寫「某 MCP 的 某工具」時，模型會先呼叫不存在的工具名稱（2026-11-12 正式站驗收第 1 輪）
  it('system prompt 用 runtime 實際的工具名稱，skill 不用「某 MCP 的 某工具」的寫法', () => {
    for (const tool of spec.toolNames) expect(agent.input.system_prompt).toContain(tool);
    for (const f of files) expect(f.text, f.file).not.toMatch(/MCP 的 `/);
  });

  it('每個 SKILL.md 都先讀專案記憶，結尾有來源段落並註明台灣化', () => {
    const skillMds = files.filter((f) => f.file.endsWith('SKILL.md'));
    expect(skillMds).toHaveLength(spec.skills.length);
    for (const f of skillMds) {
      expect(f.text, f.file).toContain(spec.playbook);
      expect(f.text, f.file).toMatch(/## 來源/);
      expect(f.text, f.file).toMatch(/改寫為台灣/);
    }
  });

  it('沒有中國用語，也沒有美國法規或美國情境殘留', () => {
    for (const f of files) {
      const allowed = spec.allowedTerms?.[f.file] ?? [];
      for (const term of [...CHINA_TERMS, ...US_RESIDUE].filter((t) => !allowed.includes(t))) {
        expect(f.text.includes(term), `${f.file} 出現「${term}」`).toBe(false);
      }
      expect(f.text, `${f.file} 出現美元金額`).not.toMatch(DOLLAR_AMOUNT);
    }
  });

  it('skill description 符合這位顧問的寫法', () => {
    if (!spec.descriptionPattern) return;
    for (const k of parseSkillsZip(agent.skillsZip)) expect(k.description, k.name).toMatch(spec.descriptionPattern);
  });

  it('沒有這個領域的外國制度專有名詞', () => {
    if (!spec.bannedPattern) return;
    expect(JSON.stringify(agent.input)).not.toMatch(spec.bannedPattern);
    for (const f of files) expect(f.text, f.file).not.toMatch(spec.bannedPattern);
  });

  it('SKILL.md 引用的 references 與 scripts 都在 zip 裡', () => {
    const names = new Set(files.map((f) => f.file));
    for (const f of files.filter((x) => x.file.endsWith('/SKILL.md'))) {
      const skill = f.file.split('/')[0];
      // 可能引用其他 skill 的檔案（../business-tax/...），先正規化成 zip 裡的路徑
      for (const [, rel] of f.text.matchAll(/\$\{CLAUDE_SKILL_DIR\}\/([\w./-]+)/g)) {
        expect(names.has(posix.normalize(`${skill}/${rel}`)), `${f.file} → ${rel}`).toBe(true);
      }
    }
  });

  it('references 都附「資料截至」日期', () => {
    const refs = files.filter((f) => f.file.includes('/references/') && !spec.undatedReferences?.includes(f.file));
    expect(refs.length).toBeGreaterThan(0);
    for (const f of refs) expect(f.text, f.file).toMatch(/資料截至 \d{4}-\d{2}-\d{2}/);
  });

  it('NOTICE.md 列出來源與授權', async () => {
    const notice = await readFile(path.join(BUSINESS_AGENTS_ROOT, slug, 'NOTICE.md'), 'utf8');
    for (const s of spec.noticeMentions) expect(notice).toContain(s);
  });
});
