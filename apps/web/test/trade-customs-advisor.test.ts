// 進出口與關務顧問（demo/business-agents/trade-customs）特有的規則與 skill 附的試算腳本。
// 格式、skill 清單、description 寫法、引用檔案、MCP 設定、標示、禁用詞、NOTICE、資料日期等共用規則在 business-agents.test.ts。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { BUSINESS_AGENTS_ROOT, loadDemoAgents, type DemoAgent } from '@/lib/demo';
import { skillScripts } from './skill-scripts';

const SKILLS = join(BUSINESS_AGENTS_ROOT, 'trade-customs', 'skills');
const read = (file: string) => readFileSync(join(SKILLS, file), 'utf8');
const { py, pyError } = skillScripts(SKILLS);
const DUTY = 'import-duty-estimate/scripts/duty.py';
const flags = (args: Record<string, string | number>) => Object.entries(args).flatMap(([k, v]) => [`--${k}`, String(v)]);
const duty = (args: Record<string, string | number>) => py(DUTY, flags(args));
const dutyError = (args: Record<string, string | number>) => pyError(DUTY, flags(args));

describe('進出口與關務顧問', () => {
  let agent: DemoAgent;
  beforeAll(async () => {
    agent = (await loadDemoAgents(BUSINESS_AGENTS_ROOT)).find((a) => a.slug === 'trade-customs')!;
  });

  it('營業稅申報與記帳交給會計稅務顧問、合約交給法務顧問，海外市場分析不做', () => {
    const prompt = agent.input.system_prompt;
    for (const name of ['會計稅務顧問', '法務顧問', '海外市場']) expect(prompt).toContain(name);
  });

  it('拒絕協助低報價格、拆單逃稅、洗產地與規避管制', () => {
    const prompt = agent.input.system_prompt;
    for (const s of ['低報', '拆單', '洗產地', '規避管制', '海關緝私條例第 37 條']) expect(prompt).toContain(s);
    expect(read('trade-controls/SKILL.md')).toContain('貿易法第 27 條');
  });

  it('稅率與規定代號只能來自工具或 references，不憑印象；號列只列候選', () => {
    expect(agent.input.system_prompt).toContain('不憑印象');
    expect(agent.input.system_prompt).toContain('data_version');
    const hs = read('hs-classification/SKILL.md');
    expect(hs).toContain('候選');
    expect(hs).toContain('taiwan_trade__search_rulings');
    expect(hs).toContain('關稅法第 21 條');
  });

  it('什麼時候找報關行或關務律師寫在 system prompt', () => {
    expect(agent.input.system_prompt).toContain('報關行或關務律師');
  });

  it('稅費估算的稅基都附條號：完稅價格、匯率、貨物稅、營業稅', () => {
    const ref = read('import-duty-estimate/references/duty-basics.md');
    for (const s of ['關稅法第 29 條', '關稅法第 39 條', '貨物稅條例第 18 條', '加值型及非加值型營業稅法第 20 條']) expect(ref).toContain(s);
  });

  it('推廣貿易服務費不寫死比率，只寫法定上限，比率請使用者提供', () => {
    const ref = read('import-duty-estimate/references/duty-basics.md');
    expect(ref).toContain('貿易法第 21 條');
    expect(ref).toContain('萬分之四‧二五');
    expect(ref).toContain('推廣貿易服務費免收項目範圍');
    expect(read('import-duty-estimate/SKILL.md')).toContain('--trade-fee-rate');
    expect(read('import-duty-estimate/SKILL.md')).toContain('--tobacco-alcohol-tax');
  });

  it('營業稅先問能不能扣抵，才決定要不要算進成本', () => {
    expect(read('import-duty-estimate/SKILL.md')).toContain('能不能扣抵');
  });

  it('小額進口：2,000 元、半年 6 次、拆單，各附出處', () => {
    const ref = read('small-parcel-ecommerce/references/small-parcel-rules.md');
    for (const s of ['2,000 元', '逾 6 次', '台財關字第1061011007號令', '台財關字第1061018778號公告', '郵包物品進出口通關辦法第 7 條', '空運快遞貨物通關辦法第 14 條', '1 月至 6 月']) {
      expect(ref).toContain(s);
    }
    expect(read('small-parcel-ecommerce/SKILL.md')).toContain('拆單');
  });

  it('報關期限與滯報費附條號', () => {
    const ref = read('customs-clearance/references/clearance-basics.md');
    for (const s of ['關稅法第 16 條', '十五日', '關稅法第 73 條', '新臺幣二百元']) expect(ref).toContain(s);
  });

  it('貿易管制：大陸物品代號、出口實體名單比對 0 筆只能寫本次未比對到', () => {
    const skill = read('trade-controls/SKILL.md');
    for (const s of ['MW0', 'MP1', 'taiwan_trade__get_trade_rules', 'taiwan_trade__screen_export_entity', '本次未比對到', '貿易法第 13 條']) {
      expect(skill).toContain(s);
    }
  });

  it('原產地：實質轉型的兩個標準附條號，ECFA 稅率不在第二欄', () => {
    const ref = read('origin-fta/references/origin-basics.md');
    expect(ref).toContain('進口貨物原產地認定標準第 7 條');
    expect(ref).toContain('前六位碼');
    expect(ref).toContain('百分之三十五');
    expect(ref).toContain('ECFA');
  });

  it('貿易條件不抄 ICC 原文，合約條款交給法務顧問', () => {
    const skill = read('incoterms/SKILL.md');
    expect(skill).toContain('不抄國際商會');
    expect(skill).toContain('法務顧問');
  });

  it('設定訪談存成 trade-playbook，先問能不能扣抵進口營業稅', () => {
    const setup = read('trade-setup/SKILL.md');
    expect(setup).toContain('memory_write');
    expect(setup).toContain('能不能扣抵');
  });
});

describe('稅費試算（duty.py）', () => {
  it('CIF 新臺幣 10,000、關稅 5%：關稅 500、營業稅稅基 10,500、營業稅 525', () => {
    const r = duty({ terms: 'CIF', value: 10000, 'duty-rate': 5 });
    expect(r.customs_value).toBe(10000);
    expect(r.duty).toBe(500);
    expect(r.vat_base).toBe(10500);
    expect(r.vat).toBe(525);
    expect(r.trade_fee).toBeNull();
    expect(r.payable_total).toBe(1025);
  });

  it('FOB 要加運費與保險費，再按報關匯率換算', () => {
    const r = duty({ terms: 'FOB', value: 3000, freight: 200, insurance: 10, fx: 32, 'duty-rate': 5 });
    expect(r.customs_value).toBe(102720);
  });

  it('CFR 只要加保險費', () => {
    expect(duty({ terms: 'CFR', value: 1000, insurance: 5, 'duty-rate': 0 }).customs_value).toBe(1005);
  });

  it('FOB 沒給運費、CFR 沒給保險費時報錯，不自己假設', () => {
    expect(dutyError({ terms: 'FOB', value: 3000, insurance: 10, 'duty-rate': 5 })).toContain('運費');
    expect(dutyError({ terms: 'CFR', value: 3000, 'duty-rate': 5 })).toContain('保險費');
  });

  it('貨物稅的稅基是完稅價格加關稅，營業稅再加貨物稅', () => {
    const r = duty({ terms: 'CIF', value: 100000, 'duty-rate': 10, 'commodity-tax-rate': 15 });
    expect(r.duty).toBe(10000);
    expect(r.commodity_tax).toBe(16500);
    expect(r.vat_base).toBe(126500);
    expect(r.vat).toBe(6325);
  });

  it('從量與從價都給時取高者', () => {
    expect(duty({ terms: 'CIF', value: 10000, 'duty-rate': 30, 'specific-duty': 38, quantity: 100 }).duty).toBe(3800);
    expect(duty({ terms: 'CIF', value: 20000, 'duty-rate': 30, 'specific-duty': 38, quantity: 100 }).duty).toBe(6000);
    expect(duty({ terms: 'CIF', value: 10000, 'specific-duty': 38, quantity: 100 }).duty).toBe(3800);
  });

  it('從量稅沒給數量或數量是 0 時報錯', () => {
    expect(dutyError({ terms: 'CIF', value: 10000, 'specific-duty': 38 })).toContain('數量');
    expect(dutyError({ terms: 'CIF', value: 10000, 'specific-duty': 38, quantity: 0 })).toContain('quantity');
    expect(dutyError({ terms: 'CIF', value: 10000, 'duty-rate': 5, units: 0 })).toContain('units');
  });

  it('推廣貿易服務費要使用者給比率才算', () => {
    expect(duty({ terms: 'CIF', value: 1000000, 'duty-rate': 0, 'trade-fee-rate': 0.04 }).trade_fee).toBe(400);
  });

  it('推廣貿易服務費未逾 100 元免收，不算進稅費與成本', () => {
    const r = duty({ terms: 'CIF', value: 100000, 'duty-rate': 0, 'trade-fee-rate': 0.04, 'vat-creditable': 'yes', units: 100 });
    expect(r.trade_fee).toBe(0);
    expect(r.payable_total).toBe(5000);
    expect(r.landed_cost).toBe(100000);
    expect(r.landed_cost_per_unit).toBe(1000);
    expect(r.notes.join('')).toContain('100 元');
    expect(duty({ terms: 'CIF', value: 250000, 'duty-rate': 0, 'trade-fee-rate': 0.04 }).trade_fee).toBe(0);
    expect(duty({ terms: 'CIF', value: 252500, 'duty-rate': 0, 'trade-fee-rate': 0.04 }).trade_fee).toBe(101);
  });

  it('菸酒稅與菸品健康福利捐要加進營業稅稅基', () => {
    const r = duty({ terms: 'CIF', value: 10000, 'duty-rate': 0, 'tobacco-alcohol-tax': 2600 });
    expect(r.tobacco_alcohol_tax).toBe(2600);
    expect(r.vat_base).toBe(12600);
    expect(r.vat).toBe(630);
    expect(r.payable_total).toBe(3230);
  });

  it('營業稅能扣抵時不算進到岸成本，不知道時兩種都列並提醒要問', () => {
    const yes = duty({ terms: 'CIF', value: 10000, 'duty-rate': 5, 'vat-creditable': 'yes', 'other-costs': 1000 });
    expect(yes.landed_cost).toBe(11500);
    const no = duty({ terms: 'CIF', value: 10000, 'duty-rate': 5, 'vat-creditable': 'no', 'other-costs': 1000 });
    expect(no.landed_cost).toBe(12025);
    const unknown = duty({ terms: 'CIF', value: 10000, 'duty-rate': 5, 'other-costs': 1000 });
    expect(unknown.landed_cost).toBeNull();
    expect(unknown.landed_cost_if_creditable).toBe(11500);
    expect(unknown.landed_cost_if_not_creditable).toBe(12025);
    expect(unknown.notes.join('')).toContain('能不能扣抵');
  });

  it('給件數時算每件成本', () => {
    expect(duty({ terms: 'CIF', value: 10000, 'duty-rate': 5, 'vat-creditable': 'yes', units: 100 }).landed_cost_per_unit).toBe(105);
  });

  it('負數與不認得的貿易條件報錯', () => {
    expect(dutyError({ terms: 'CIF', value: -1, 'duty-rate': 5 })).not.toBeNull();
    expect(dutyError({ terms: 'DDP', value: 1000, 'duty-rate': 5 })).toContain('FOB');
  });
});
