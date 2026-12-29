// 智財商標顧問（demo/business-agents/ip）特有的規則與 skill 附的試算腳本。
// 格式、skill 清單、description 寫法、引用檔案、MCP 設定、標示、禁用詞、NOTICE、資料日期等共用規則在 business-agents.test.ts。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { BUSINESS_AGENTS_ROOT, loadDemoAgents, type DemoAgent } from '@/lib/demo';
import { skillScripts } from './skill-scripts';

const SKILLS = join(BUSINESS_AGENTS_ROOT, 'ip', 'skills');
const read = (file: string) => readFileSync(join(SKILLS, file), 'utf8');
const { py, pyError } = skillScripts(SKILLS);
const fee = (...args: string[]) => py('trademark-filing/scripts/tm_fee.py', args);
const feeError = (...args: string[]) => pyError('trademark-filing/scripts/tm_fee.py', args);

describe('智財商標顧問', () => {
  let agent: DemoAgent;
  beforeAll(async () => {
    agent = (await loadDemoAgents(BUSINESS_AGENTS_ROOT)).find((a) => a.slug === 'ip')!;
  });

  it('合約條款交法務、員工條款交人資、品牌好不好聽交行銷、查對方公司交交易對象查核', () => {
    for (const name of ['法務顧問', '人資顧問', '行銷顧問', '交易對象查核顧問']) expect(agent.input.system_prompt).toContain(name);
  });

  it('不下侵權或近似的確定結論', () => {
    expect(agent.input.system_prompt).toContain('不下侵權或近似的確定結論');
    for (const f of ['trademark-clearance/SKILL.md', 'ip-dispute-response/SKILL.md']) expect(read(f), f).toContain('不下');
  });

  it('沒有即時商標查詢：請使用者到智財局商標檢索系統查，查完貼回', () => {
    const guide = read('trademark-clearance/references/tipo-search-guide.md');
    expect(guide).toContain('https://cloud.tipo.gov.tw/S282/S282WV1/');
    expect(guide).toContain('類似組群');
    expect(read('trademark-clearance/SKILL.md')).toContain('貼回');
  });

  it('期限用日曆日算，提醒末日遇假日順延（行政程序法第 48 條第 4 項）', () => {
    expect(agent.input.system_prompt).toContain('遇假日順延');
    expect(read('trademark-filing/references/filing-and-maintenance.md')).toContain('行政程序法第 48 條第 4 項');
  });

  it('警告函看公平會處理原則的先行程序；正式回函交法務的 legal-letter', () => {
    const ftc = read('ip-dispute-response/references/warning-letter-rules.md');
    for (const s of ['第 3 點', '第 4 點', '公平交易法第 25 條', '新型專利技術報告', '113 年 3 月 29 日']) expect(ftc, s).toContain(s);
    expect(read('ip-dispute-response/SKILL.md')).toContain('legal-letter');
  });

  it('著作權：出資聘人沒約定歸受聘人（第 12 條），合約寫法交法務', () => {
    const md = read('copyright-ownership/SKILL.md');
    expect(md).toContain('著作權法第 12 條');
    expect(md).toContain('法務顧問');
  });

  it('專利：發明優惠期 12 個月、設計 6 個月；不寫請求項', () => {
    const ref = read('patent-strategy/references/patent-types.md');
    expect(ref).toContain('第 22 條第 3 項');
    expect(ref).toContain('第 122 條第 3 項');
    expect(read('patent-strategy/SKILL.md')).toContain('不寫請求項');
  });

  it('營業秘密：員工保密與競業交人資顧問', () => {
    expect(read('trade-secrets/SKILL.md')).toContain('人資顧問');
  });
});

describe('trademark-filing：商標規費試算腳本', () => {
  it('第 1～34 類 20 個商品以下每類 3,000 元；註冊費每類 2,500 元、延展每類 4,000 元', () => {
    const r = fee('--class', '25:12');
    expect(r).toMatchObject({ application_total: 3000, registration_fee: 2500, renewal_fee: 4000 });
    expect(r.classes).toEqual([{ class: 25, fee: 3000, detail: '第 25 類 12 個商品或服務：3,000 元' }]);
  });

  it('超過 20 個，每多一個加 200 元', () => {
    expect(fee('--class', '9:25').application_total).toBe(4000);
  });

  it('第 35 類：零售批發 5 個以下且其他服務 20 個以下 3,000 元，零售每多一個加 500、其他每多一個加 200', () => {
    expect(fee('--class', '35:retail=7,other=22').application_total).toBe(4400);
    expect(fee('--class', '35:retail=2').application_total).toBe(3000);
  });

  it('電子申請每件減 300；全部用參考名稱每類再減 300；加速審查每類加 6,000', () => {
    const r = fee('--class', '25:5', '--class', '18:5', '--efile', '--standard-names', '--expedite');
    expect(r).toMatchObject({ application_fee: 6000, efile_discount: 300, standard_names_discount: 600, expedite_fee: 12000, application_total: 17100 });
  });

  it('參考名稱減收只適用電子申請', () => {
    expect(feeError('--class', '25:5', '--standard-names')).toContain('電子申請');
  });

  it('類別不在 1～45、第 35 類沒分零售與其他、同一類重複時拒絕', () => {
    expect(feeError('--class', '46:3')).toContain('1～45');
    expect(feeError('--class', '35:10')).toContain('retail=');
    expect(feeError('--class', '25:3', '--class', '25:4')).toContain('重複');
  });

  it('附資料日期與出處', () => {
    const r = fee('--class', '25:1');
    expect(r.source).toContain('商標規費收費標準');
    expect(r.data_as_of).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
