// 債券殖利率顧問（demo/business-agents/bond）特有的規則與 skill 附的腳本。
// 格式、skill 清單、description 寫法、引用檔案、MCP 設定、標示、禁用詞、NOTICE、資料日期等共用規則在 business-agents.test.ts。
// 試算的對照答案：櫃買中心 2026-12-29「等殖成交系統行情表」（BDdys01a、BDdys100）的平均殖利率與平均百元價格，
// 行情表註明百元價格是由平均殖利率換算；交割日是成交日後第 2 個營業日（2026-12-31）。
// 資料抓取腳本用 test/fixtures/bond/ 裡 2026-12-29 下載的官方檔案（--file），測試不連網路。
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { BUSINESS_AGENTS_ROOT } from '@/lib/demo';
import { skillScripts } from './skill-scripts';

const SKILLS = join(BUSINESS_AGENTS_ROOT, 'bond', 'skills');
const FIXTURES = fileURLToPath(new URL('./fixtures/bond', import.meta.url));
const fixture = (name: string) => join(FIXTURES, name);
const read = (file: string) => readFileSync(join(SKILLS, file), 'utf8');
const { py, pyError } = skillScripts(SKILLS);
const BOND_CALC = 'yield-price-calc/scripts/bond_calc.py';
const calc = (...args: string[]) => py(BOND_CALC, args);
const calcError = (...args: string[]) => pyError(BOND_CALC, args);
const SETTLE = '2026-12-31';
const curves = (...args: string[]) => py('yield-curve/scripts/curves.py', args);
const lookup = (...args: string[]) => py('bond-types/scripts/tw_bond_lookup.py', ['--file', fixture('issbd-sample.json'), ...args]);

describe('債券殖利率顧問', () => {
  // 只讀 agent.json；loadDemoAgents 會打包所有顧問與代管 MCP，格式驗證已在 business-agents.test.ts
  const agent: { input: { system_prompt: string } } = {
    input: JSON.parse(readFileSync(join(BUSINESS_AGENTS_ROOT, 'bond', 'agent.json'), 'utf8')),
  };

  it('政策與景氣交給總經顧問、個別 ETF 交給 ETF 顧問、企業授信交給授信審查顧問', () => {
    for (const name of ['總經顧問', 'ETF 顧問', '授信審查顧問']) expect(agent.input.system_prompt).toContain(name);
  });

  it('數字只能來自腳本或官方資料，殖利率要附資料日期與出處', () => {
    expect(agent.input.system_prompt).toContain('數字只能來自');
    expect(agent.input.system_prompt).toContain('資料日期');
  });

  it('沒掛 taiwan-holidays，任何檔案都不能叫它的工具', () => {
    const all = [agent.input.system_prompt, ...['yield-price-calc', 'duration-sensitivity', 'yield-curve'].map((s) => read(`${s}/SKILL.md`))];
    for (const text of all) expect(text).not.toContain('taiwan_holidays__');
  });

  it('櫃買沒列評等不能說成沒有評等；信用利差不做信用評分', () => {
    expect(read('bond-types/SKILL.md')).toContain('櫃買資料未列評等');
    expect(read('credit-spread/SKILL.md')).toContain('不做信用評分');
  });

  it('櫃買代碼表沒公布的欄位不自行解讀，付息次數要看公開說明書', () => {
    expect(read('bond-types/SKILL.md')).toContain('公開說明書');
    expect(read('yield-price-calc/SKILL.md')).toContain('分次還本');
  });

  it('美債與台債連動只講機制，不預測', () => {
    expect(read('us-tw-linkage/SKILL.md')).toContain('不預測');
  });

  it('試算說明交割日慣例與櫃買公式出處', () => {
    const skill = read('yield-price-calc/SKILL.md');
    expect(skill).toContain('成交日後第 2 個營業日');
    expect(read('yield-price-calc/references/tw-conventions.md')).toContain('櫃檯買賣債券殖利率與百元參考價格換算公式');
  });
});

describe('殖利率與百元價格換算（bond_calc.py）', () => {

  it.each([
    // 代號、票面利率、到期日、櫃買平均殖利率、櫃買平均百元價格
    ['A06104', '1.125', '2027-03-01', '1.4230', 99.9503],
    ['A10107', '0.375', '2031-06-23', '1.7650', 94.0662],
    ['A11108', '1.25', '2027-09-23', '1.4510', 99.8536],
    ['A12108', '1.125', '2028-09-15', '1.5505', 99.2869],
    ['A15108', '1.75', '2031-09-04', '1.7700', 99.9076],
    ['A15202', '1.25', '2028-04-17', '1.5510', 99.6156],
    ['A15204', '1.625', '2028-10-19', '1.4825', 100.2494],
    ['A15109', '2.0', '2036-10-27', '1.9190', 100.7161],
    ['A15107', '2.125', '2046-07-28', '2.0682', 100.9013],
    ['A15105', '1.875', '2056-05-29', '2.2506', 91.9791],
  ])('%s 殖利率 %s%% → 百元價 %d（和櫃買行情表一致）', (_code, coupon, maturity, yld, price) => {
    const r = calc('price', '--coupon', coupon, '--maturity', maturity, '--settle', SETTLE, '--yield', yld);
    expect(r.clean_price).toBe(price);
  });

  it('反過來由百元價求殖利率', () => {
    const r = calc('yield', '--coupon', '1.875', '--maturity', '2056-05-29', '--settle', SETTLE, '--price', '91.9791');
    expect(r.yield_pct).toBe(2.2506);
  });

  it('依成交面額算金額：除息價與應計利息各自四捨五入到元，交割金額是兩者相加', () => {
    // 前一付息日 2026-10-27 到交割日 65 天，本期 365 天：50,000,000 × 2% × 65 ÷ 365 = 178,082.19
    const r = calc('price', '--coupon', '2', '--maturity', '2036-10-27', '--settle', SETTLE, '--yield', '1.919', '--face', '50000000');
    expect(r.accrued_amount).toBe(178082);
    expect(Number.isInteger(r.clean_amount)).toBe(true);
    expect(r.settlement_amount).toBe(r.clean_amount + r.accrued_amount);
    expect(r.days).toEqual({ accrued: 65, to_next_coupon: 300, in_period: 365 });
  });

  it('在付息日交割、殖利率等於票面利率時是平價，沒有應計利息', () => {
    const r = calc('price', '--coupon', '1.75', '--maturity', '2031-09-04', '--settle', '2026-09-04', '--yield', '1.75');
    expect(r.clean_price).toBe(100);
    expect(r.accrued_per_100).toBe(0);
    const semi = calc('price', '--coupon', '2', '--maturity', '2030-06-30', '--settle', '2026-12-30', '--yield', '2', '--frequency', '2');
    expect(semi.clean_price).toBe(100);
  });

  it('自我檢查用算出的百元價反算殖利率，全部檢查通過', () => {
    const r = calc('price', '--coupon', '1.875', '--maturity', '2056-05-29', '--settle', SETTLE, '--yield', '2.2506');
    expect(r.checks.map((c: { name: string }) => c.name)).toContain('反算殖利率一致');
    expect(r.checks_passed).toBe(true);
  });

  it('期中交割、殖利率等於票面利率時，櫃買公式算出略低於 100，檢查仍要通過', () => {
    const r = calc('price', '--coupon', '3', '--maturity', '2027-01-01', '--settle', '2026-07-01', '--yield', '3');
    expect(r.clean_price).toBe(99.9889);
    expect(r.checks_passed).toBe(true);
  });

  it('月底發行、到期日落在 2 月底：付息日跟著發行日，發行當天沒有應計利息', () => {
    const r = calc('price', '--coupon', '2', '--frequency', '2', '--issue', '2026-08-31', '--settle', '2026-08-31',
      '--maturity', '2027-02-28', '--yield', '2', '--face', '1000000');
    expect(r.previous_coupon).toBe('2026-08-31');
    expect(r.accrued_amount).toBe(0);
  });

  it('剛好是 0.5 的金額與百元價要進位，不受浮點誤差影響', () => {
    // 1,000,000 × 0.525% ÷ 2 × 13 ÷ 182 = 187.5 元
    const r = calc('price', '--coupon', '0.525', '--frequency', '2', '--settle', '2028-01-14', '--maturity', '2028-07-01', '--yield', '1', '--face', '1000000');
    expect(r.accrued_amount).toBe(188);
    // 殖利率 0：100.3625 − 0.18125 = 100.18125
    const zero = calc('price', '--coupon', '0.725', '--frequency', '2', '--settle', '2028-04-01', '--maturity', '2028-07-01', '--yield', '0');
    expect(zero.clean_price).toBe(100.1813);
  });

  it('百元價反算不出合理殖利率、或輸入不是正常數字時報錯，不回傳結果', () => {
    const base = ['--coupon', '2', '--maturity', '2027-01-01', '--settle', '2026-07-01'];
    expect(calcError('yield', '--coupon', '2', '--settle', '2026-12-30', '--maturity', '2026-12-31', '--price', '99')).toContain('錯誤：');
    expect(calcError('yield', ...base, '--price', '0')).toContain('百元價要大於 0');
    expect(calcError('price', ...base, '--yield', 'nan')).toContain('錯誤：');
    expect(calcError('price', ...base, '--yield', '3', '--face', '-1000000')).toContain('面額要大於 0');
    expect(calcError('risk', ...base, '--yield', '3', '--shocks', '25,50,')).toContain('錯誤：情境');
  });

  it('交割日不早於到期日、付息次數不是 1 或 2、畸零期間都報錯', () => {
    const base = ['--coupon', '2', '--maturity', '2036-10-27', '--yield', '2'];
    expect(calcError('price', ...base, '--settle', '2036-10-27')).toContain('交割日要早於到期日');
    expect(calcError('price', ...base, '--settle', SETTLE, '--frequency', '4')).toContain('每年付息 1 次或 2 次');
    // 發行 3 年 6 個月：最後一期是畸零年期，櫃買用另一條公式
    expect(calcError('price', '--coupon', '2', '--maturity', '2029-10-17', '--issue', '2026-04-17', '--settle', SETTLE, '--yield', '2')).toContain('畸零');
  });
});

describe('存續期間與利率情境（bond_calc.py risk）', () => {
  // 三個測試共用同一次試算結果
  let r: ReturnType<typeof calc>;
  beforeAll(() => {
    r = calc('risk', '--coupon', '2', '--maturity', '2036-10-27', '--settle', SETTLE, '--yield', '1.919');
  });

  it('年付息：麥考利存續期間 = 修正存續期間 × (1 + 殖利率)，和數值存續期間一致', () => {
    expect(r.macaulay_duration).toBeCloseTo(r.modified_duration * 1.01919, 4);
    expect(Math.abs(r.modified_duration - r.effective_duration)).toBeLessThan(0.001);
    expect(r.checks_passed).toBe(true);
  });

  it('DV01 用含息價格算', () => {
    expect(r.dv01_per_100).toBeCloseTo(r.modified_duration * r.dirty_price * 0.0001, 5);
  });

  it('預設 ±25、±50、±100、±200bp 情境，每檔列只用存續期間、加凸性、完整重算三個價格', () => {
    expect(r.scenarios.map((s: { shock_bp: number }) => s.shock_bp)).toEqual([-200, -100, -50, -25, 25, 50, 100, 200]);
    for (const s of r.scenarios) {
      // 凸性為正：完整重算的價格一定高於只用存續期間的估計，加凸性後更接近
      expect(s.exact_price).toBeGreaterThan(s.duration_only_price);
      expect(Math.abs(s.exact_price - s.duration_convexity_price)).toBeLessThan(Math.abs(s.exact_price - s.duration_only_price));
    }
  });
});

describe('殖利率曲線與利差（curves.py）', () => {
  it('台灣公債：5 個指標年期、資料日期、2－10 年與 2－30 年利差', () => {
    const r = curves('tw', '--file', fixture('Curve.20261229.ods'));
    expect(r.data_date).toBe('2026-12-29');
    expect(r.benchmarks.map((b: { tenor_years: number }) => b.tenor_years)).toEqual([2, 5, 10, 20, 30]);
    expect(r.benchmarks[2]).toMatchObject({ bond_code: 'A15109', yield_pct: 1.919, residual_years: 9.829 });
    expect(r.spreads_bp).toMatchObject({ '2y-10y': 43.65, '2y-30y': 76.81 });
    expect(r.zero_curve['Cubic B-Spline']['10']).toBe(1.8898);
    expect(r.zero_curve.Svensson['10']).toBe(1.872);
  });

  it('公司債參考利率對公債的 G-spread：公債殖利率依剩餘年限線性內插，短於最短指標公債的年期不算', () => {
    const r = curves('credit', '--file', fixture('COCurve.20261229.ods'), '--gov-file', fixture('Curve.20261229.ods'));
    expect(r.data_date).toBe('2026-12-29');
    expect(r.reference_yields.twAAA['5y']).toBe(2.2978);
    // 5 年：1.77 + (5 − 4.682) × (1.919 − 1.77) ÷ (9.829 − 4.682) = 1.7792
    expect(r.g_spread_bp.twAAA['5y']).toBe(51.86);
    expect(r.g_spread_bp.twBBB['10y']).toBe(80.47);
    expect(r.g_spread_bp.twAAA['1y']).toBeNull();
  });

  it('美國公債：取檔案裡最新一天，算 2－10 年與 3 個月－10 年利差', () => {
    const r = curves('us', '--file', fixture('ust-202612.xml'));
    expect(r.data_date).toBe('2026-12-28');
    expect(r.yields_pct['10y']).toBe(5.04);
    expect(r.spreads_bp).toMatchObject({ '2y-10y': 19, '3m-10y': 54 });
  });

  it('美國公債指定日期：取那一天（沒有就取之前最近一天），不取之後的', () => {
    expect(curves('us', '--file', fixture('ust-202612.xml'), '--date', '2026-12-23')).toMatchObject({ data_date: '2026-12-23', yields_pct: { '10y': 5.03 } });
    expect(curves('us', '--file', fixture('ust-202612.xml'), '--date', '2026-12-26').data_date).toBe('2026-12-24');
  });

  it('美債減台債：同年期並列，兩邊資料日期分開寫', () => {
    const r = curves('compare', '--tw-file', fixture('Curve.20261229.ods'), '--us-file', fixture('ust-202612.xml'));
    expect([r.tw_date, r.us_date]).toEqual(['2026-12-29', '2026-12-28']);
    expect(r.rows.find((x: { tenor: string }) => x.tenor === '10y')).toMatchObject({ tw_pct: 1.919, us_pct: 5.04, us_minus_tw_bp: 312.1 });
  });
});

describe('櫃買債券發行資料（tw_bond_lookup.py）', () => {
  it('用代號查公債：票面利率、發行與到期日', () => {
    const [b] = lookup('--code', 'A15109').results;
    expect(b).toMatchObject({ bond_code: 'A15109', category: '公債', coupon_rate_pct: 2, issue_date: '2026-10-27', maturity_date: '2036-10-27' });
  });

  it('用發行人名稱查；沒有評等寫「櫃買資料未列評等」，有評等照抄機構與等級', () => {
    const [tsmc] = lookup('--name', '台積').results;
    expect(tsmc).toMatchObject({ bond_code: 'B618BP', category: '普通公司債', rating: '櫃買資料未列評等' });
    const [taipower] = lookup('--code', 'B903WE').results;
    expect(taipower.rating).toBe('AAA(twn)');
  });

  it('分次還本與次順位的文字照抄，並提醒不能用到期一次還本的公式試算', () => {
    const [cpc] = lookup('--code', 'B71893').results;
    expect(cpc.principal_repayment).toContain('各還本50%');
    expect(cpc.warnings.join('')).toContain('分次還本');
    const [sub] = lookup('--code', 'B92603').results;
    expect(sub.guarantee_description).toContain('受償順位');
  });

  it('代碼意義沒公布的欄位原樣列出並標示', () => {
    const r = lookup('--code', 'A15109');
    expect(r.results[0].raw_codes).toMatchObject({ 計付息方式: '1', 計息次數: '1', 付息次數: '1' });
    expect(r.notes.join('')).toContain('代碼');
  });

  it('讀檔時也照 --category 篩選', () => {
    expect(lookup('--code', 'A15109', '--category', '金融債券').results).toEqual([]);
  });

  it('OpenAPI 回傳的不是債券清單時報錯', () => {
    const bad = join(mkdtempSync(join(tmpdir(), 'bond-')), 'bad.json');
    writeFileSync(bad, '{"error":"maintenance"}');
    expect(pyError('bond-types/scripts/tw_bond_lookup.py', ['--file', bad, '--code', 'A15109'])).toContain('錯誤：櫃買 OpenAPI 回傳的格式');
  });

  it('查不到回空清單並說明', () => {
    const r = lookup('--code', 'ZZZZZZ');
    expect(r.results).toEqual([]);
    expect(r.notes.join('')).toContain('查不到');
  });
});
