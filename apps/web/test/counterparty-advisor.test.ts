// 交易對象查核顧問（demo/business-agents/counterparty）特有的規則與 skill 附的試算腳本。
// 格式、skill 清單、description 寫法、引用檔案、MCP 設定、標示、禁用詞、NOTICE、資料日期等共用規則在 business-agents.test.ts。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { BUSINESS_AGENTS_ROOT, loadDemoAgents, type DemoAgent } from '@/lib/demo';
import { skillScripts } from './skill-scripts';

const SKILLS = join(BUSINESS_AGENTS_ROOT, 'counterparty', 'skills');
const read = (file: string) => readFileSync(join(SKILLS, file), 'utf8');
const { py, pyError } = skillScripts(SKILLS);
const ratios = (args: Record<string, number>) =>
  py('counterparty-documents/scripts/ratios.py', Object.entries(args).flatMap(([k, v]) => [`--${k}`, String(v)]));

describe('交易對象查核顧問', () => {
  let agent: DemoAgent;
  beforeAll(async () => {
    agent = (await loadDemoAgents(BUSINESS_AGENTS_ROOT)).find((a) => a.slug === 'counterparty')!;
  });

  it('合約交給法務、發票扣繳交給會計稅務、自家投標交給補助與標案顧問', () => {
    for (const name of ['法務顧問', '會計稅務顧問', '政府補助與標案顧問']) expect(agent.input.system_prompt).toContain(name);
  });

  it('只建議不決定，不做信用評分', () => {
    expect(agent.input.system_prompt).toContain('不做信用評分');
    expect(agent.input.system_prompt).toContain('可以往來');
    expect(read('dd-report/SKILL.md')).toContain('不做信用評分');
  });

  it('不對自然人做身家調查：只呈現依法公開的登記事項，不用代表人或董監事姓名去查', () => {
    expect(agent.input.system_prompt).toContain('不對自然人做身家調查');
    const privacy = read('dd-report/references/privacy-boundary.md');
    expect(privacy).toContain('公司法第 393 條第 2 項');
    expect(privacy).toContain('個人資料保護法第 19 條第 1 項第 3 款、第 7 款');
    expect(privacy).toContain('不用代表人或董監事的姓名查判決、新聞、社群');
    expect(read('litigation-check/SKILL.md')).toContain('不用代表人或董監事的姓名查');
  });

  it('報告分三段，並標出要請律師或會計師的情形', () => {
    const report = read('dd-report/SKILL.md') + read('dd-report/references/report-template.md');
    for (const heading of ['查到的事實', '警訊', '沒查到不代表沒有']) expect(report).toContain(heading);
    expect(report).toContain('這種情況建議請律師或會計師進一步查核');
  });

  it('拒絕往來與重大欠稅不程式查，附官方查詢網址請使用者自己查', () => {
    const lists = read('public-records-check/references/public-lists.md');
    expect(lists).toContain('https://web.pcc.gov.tw/vms/rvlm/rvlmPublicSearch');
    expect(lists).toContain('https://www.mof.gov.tw/majorTaxRefund/d0fb3bf1cf344458b5ad2bde0b18b1c0');
    expect(read('public-records-check/SKILL.md')).toContain('貼回來');
  });

  it('工具失敗、沒查、查到 0 筆分開寫，0 筆只能寫本次未查到', () => {
    const skill = read('public-records-check/SKILL.md');
    expect(skill).toContain('本次未查到');
    expect(skill).toContain('failed_sources');
  });

  it('主文「被告應給付」不等於對方輸了，要看當事人欄確認角色', () => {
    expect(read('litigation-check/SKILL.md')).toContain('要到第 3 步看當事人欄確認角色');
  });

  it('金管會資料是簡稱：優先用股票代號查，名稱開頭相同的寫可能同名', () => {
    const skill = read('public-records-check/SKILL.md');
    expect(skill).toContain('優先用股票代號查');
    expect(skill).toContain('可能同名，未確認');
  });

  it('整體證據狀態三選一，範本不混寫兩種', () => {
    const template = read('dd-report/references/report-template.md');
    expect(template).not.toMatch(/警訊（\d+ 項），還缺資料/);
    expect(template).toContain('整體證據狀態三選一');
  });
});

describe('財務比率（ratios.py）', () => {
  it('流動比率 1,200,000／1,000,000 → 1.2', () => {
    expect(ratios({ 'current-assets': 1200000, 'current-liabilities': 1000000 }).current_ratio).toBe(1.2);
  });

  it('速動比率扣存貨 300,000 → 0.9', () => {
    expect(ratios({ 'current-assets': 1200000, 'current-liabilities': 1000000, inventory: 300000 }).quick_ratio).toBe(0.9);
  });

  it('分母是 0 回 null 並說明，不報錯', () => {
    const r = ratios({ 'current-assets': 1200000, 'current-liabilities': 0 });
    expect(r.current_ratio).toBeNull();
    expect(r.quick_ratio).toBeNull();
    expect(r.notes.join('')).toContain('流動負債是 0');
  });

  it('負債比率與我方採購占對方營收的比例；沒給的欄位回 null', () => {
    const r = ratios({
      'current-assets': 1, 'current-liabilities': 1, 'total-liabilities': 600000, 'total-assets': 1000000,
      revenue: 5000000, 'annual-spend': 2000000,
    });
    expect([r.debt_ratio, r.dependency]).toEqual([0.6, 0.4]);
    expect(ratios({ 'current-assets': 1, 'current-liabilities': 1 }).debt_ratio).toBeNull();
  });

  it('負數金額報錯', () => {
    expect(pyError('counterparty-documents/scripts/ratios.py', ['--current-assets', '-1', '--current-liabilities', '1'])).toContain('不能是負數');
  });
});
