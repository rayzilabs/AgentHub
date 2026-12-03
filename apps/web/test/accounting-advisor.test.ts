// 會計稅務顧問（demo/business-agents/accounting）特有的規則與 skill 附的試算腳本。
// 格式、skill 清單、description 寫法、引用檔案、MCP 設定、標示、禁用詞、NOTICE、資料日期等共用規則在 business-agents.test.ts。
// 算例出處：法條例題、財政部稅務入口網試算頁，以及 amplify-lab/summa-tw-accounting（MIT）examples/standard_cases.json
// 標「官方」的題目；標「自行設計」的題目都依條文手算核對過。
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUSINESS_AGENTS_ROOT, loadDemoAgents } from '@/lib/demo';
import { skillScripts } from './skill-scripts';

const { py, pyError } = skillScripts(join(BUSINESS_AGENTS_ROOT, 'accounting', 'skills'));
const vat = (...args: string[]) => py('business-tax/scripts/vat.py', args);
const cit = (...args: string[]) => py('corporate-income-tax/scripts/cit.py', args);

it('薪資計算交給人資顧問，經營分析交給財務分析顧問', async () => {
  const agent = (await loadDemoAgents(BUSINESS_AGENTS_ROOT)).find((a) => a.slug === 'accounting')!;
  expect(agent.input.system_prompt).toContain('人資顧問');
  expect(agent.input.system_prompt).toContain('財務分析顧問');
});

describe('統編檢查碼（ubn_check.py）', () => {
  const run = (...ubns: string[]) => py('bookkeeping-vouchers/scripts/ubn_check.py', ubns).results.map((r: { valid: boolean }) => r.valid);

  it('真實統編通過、改一碼就不通過', () => {
    expect(run('22099131', '63304348', '88539336', '22099132')).toEqual([true, true, true, false]);
  });

  it('第 7 碼是 7：乘積和 10 可取 1（財政部財政資訊中心 110 年 12 月公告的檢查邏輯）', () => {
    expect(run('10458574')).toEqual([true]);
  });

  it('不是 8 碼數字直接判定錯誤', () => {
    expect(run('1234567', '2209913a')).toEqual([false, false]);
  });
});

describe('營業稅（vat.py）', () => {
  const period = (args: Record<string, number>) =>
    vat('period', ...Object.entries(args).flatMap(([k, v]) => [`--${k}`, String(v)]));

  it.each([
    // 財政部營業稅試算頁（summa vat_off_01～08）
    [{ 'output-tax': 15000, 'input-tax': 10000 }, 5000, 0],
    [{ 'output-tax': 30000, 'input-tax': 80000 }, 0, 50000],
    [{ 'output-tax': 1234567, 'input-tax': 654321 }, 580246, 0],
    [{ 'output-tax': 0, 'input-tax': 3000 }, 0, 3000],
    // 不得扣抵的進項（第 19 條）與上期留抵（第 39 條第 2 項）
    [{ 'output-tax': 100000, 'input-tax': 70000, 'non-deductible': 3000 }, 33000, 0],
    [{ 'output-tax': 100000, 'input-tax': 60000, 'prior-credit': 25000 }, 15000, 0],
    [{ 'output-tax': 100000, 'input-tax': 60000, 'prior-credit': 50000 }, 0, 10000],
    [{ 'output-tax': 80000, 'input-tax': 100000, 'prior-credit': 5000 }, 0, 25000],
  ])('%o → 應納 %i、留抵 %i', (args, payable, carried) => {
    const r = period(args);
    expect(r.payable).toBe(payable);
    expect(r.credit_carried).toBe(carried);
  });

  it('零稅率與固定資產的溢付稅額在退稅限額內退還，其餘留抵（第 39 條第 1 項）', () => {
    // 溢付 100,000；限額 = 零稅率銷售額 400,000 × 5% + 固定資產進項 30,000 = 50,000
    const r = period({ 'output-tax': 50000, 'input-tax': 150000, 'zero-rated-sales': 400000, 'fixed-asset-input-tax': 30000 });
    expect(r).toMatchObject({ payable: 0, refund_limit: 50000, refund: 50000, credit_carried: 50000 });
    // 限額大於溢付：全退
    expect(period({ 'output-tax': 0, 'input-tax': 20000, 'fixed-asset-input-tax': 20000 })).toMatchObject({ refund: 20000, credit_carried: 0 });
  });

  it('含稅拆算：稅額 = 總計 × 5% ÷ 1.05 四捨五入（施行細則第 38 條公式）', () => {
    expect(vat('split', '--total', '10500')).toMatchObject({ net: 10000, tax: 500 });
    expect(vat('split', '--total', '1000')).toMatchObject({ net: 952, tax: 48 });
    // 未稅加稅：銷項稅額四捨五入（第 14 條）
    expect(vat('split', '--net', '9990')).toMatchObject({ tax: 500, total: 10490 });
  });

  it('小規模營業人：起徵點貨物 10 萬、勞務 5 萬（114/1/1 起），兼營按比例合計', () => {
    const small = (goods: number, services: number) =>
      vat('small', '--goods', String(goods), '--services', String(services));
    expect(small(90000, 0)).toMatchObject({ below_threshold: true, monthly_tax: 0 });
    // 60,000 / 100,000 + 25,000 / 50,000 = 110% → 課徵；85,000 × 1% = 850
    expect(small(60000, 25000)).toMatchObject({ below_threshold: false, monthly_tax: 850, quarterly_tax: 2550 });
    // 每月 20 萬以上就不是小規模營業人，要使用統一發票
    expect(small(210000, 0).warnings.join()).toContain('統一發票');
  });
});

describe('營所稅（cit.py）', () => {
  it.each([
    // 財政部營利事業所得稅試算頁（summa cit_off_01～07）：元以下捨去
    [120000, 0], [120001, 0], [175555, 27777], [200000, 40000], [200001, 40000], [500000, 100000], [1333333, 266666],
    [150000, 15000], [100000, 0],
  ])('課稅所得 %i → 應納 %i（所得稅法第 5 條第 5 項）', (income, tax) => {
    expect(cit('tax', '--income', String(income)).tax).toBe(tax);
  });

  it('暫繳：上年度應納稅額的一半；或用前半年所得試算（第 67 條）', () => {
    expect(cit('provisional', '--last-year-tax', '240000').provisional_tax).toBe(120000);
    // 前半年所得 300,000 → 全年 600,000 → 稅額 120,000 → 暫繳 60,000
    expect(cit('provisional', '--first-half-income', '300000').provisional_tax).toBe(60000);
  });

  it.each([
    [3999, 1999, true],
    [4000, 2000, true],
    [4002, 2001, false],
  ])('暫繳：上年度稅額 %i 的一半是 %i，2,000 元以下免辦（98 年度起）→ exempt %s', (last, tax, exempt) => {
    expect(cit('provisional', '--last-year-tax', String(last))).toMatchObject({ provisional_tax: tax, exempt });
  });

  it('未分配盈餘加徵 5%（第 66-9 條，107 年度起）', () => {
    expect(cit('undistributed', '--amount', '1000000').tax).toBe(50000);
  });

  it.each([
    // 所得稅法第 37 條（查核準則第 80 條）；summa ent_01～05
    [['--purchases', '20000000', '--sales', '30000000'], 165000],
    [['--purchases', '200000000', '--sales', '200000000', '--blue'], 1100000],
    [['--purchases', '60000000', '--sales', '100000000', '--export', '60000000'], 1620000],
    [['--service', '50000000'], 326000],
    [['--freight', '180000000'], 900000],
  ])('交際費限額 %j → %i', (args, limit) => {
    expect(cit('entertainment', ...args).limit).toBe(limit);
  });

  it('交際費：給實際金額時算出可認列與剔除', () => {
    expect(cit('entertainment', '--purchases', '20000000', '--sales', '30000000', '--actual', '200000'))
      .toMatchObject({ limit: 165000, allowed: 165000, disallowed: 35000 });
  });
});

describe('非薪資扣繳與補充保費（withholding.py）', () => {
  const w = (...args: string[]) => py('withholding/scripts/withholding.py', args);

  it.each([
    // [類別, 金額, 其他參數, 扣繳稅額, 補充保費, 實付]
    ['professional', 50000, [], 5000, 1055, 43945],
    ['professional', 20000, [], 0, 422, 19578], // 稅額剛好 2,000 免扣（扣繳率標準第 13 條）；補充保費剛好達 2 萬門檻
    ['professional', 19999, [], 0, 0, 19999],
    ['professional', 100000, ['--non-resident', '--no-nhi'], 20000, 0, 80000], // 非居住者沒有 2,000 免扣
    ['author', 5000, ['--non-resident', '--no-nhi'], 0, 0, 5000], // 非居住者稿費、講演鐘點費每次 5,000 以下免扣
    ['author', 5001, ['--non-resident', '--no-nhi'], 1000, 0, 4001],
    ['author', 20010, [], 2001, 422, 17587],
    // 稅款角以下免收（稅款解繳作業辦法第 5 條）：20,009 的 10% 是 2,000.9 → 2,000，仍免扣；補充保費才四捨五入
    ['rent', 20009, [], 0, 422, 19587],
    ['rent', 30005, [], 3000, 633, 26372],
    ['rent', 600000, [], 60000, 12660, 527340], // 健保署算例：一次付 6 個月租金
    ['interest', 25000, [], 2500, 528, 21972],
    ['dividend', 30000, [], 0, 633, 29367], // 居住者股利不扣稅（併入綜所稅），仍扣補充保費
    ['dividend', 30000, ['--non-resident', '--no-nhi'], 6300, 0, 23700],
    // 補充保費看健保投保資格、不看稅法居住者：在台受僱已投保但未滿 183 天，股利照扣（辦法第 4 條第 2 項第 6 款反面）
    ['dividend', 30000, ['--non-resident', '--nhi-insured'], 6300, 633, 23067],
    ['royalty', 50000, [], 5000, 0, 45000], // 權利金不在補充保費的六類所得
    ['professional', 50000, ['--no-nhi'], 5000, 0, 45000], // 有職業工會投保證明，免扣補充保費
    ['other', 30000, [], 0, 0, 30000], // 其他所得（92）不扣繳、不扣補充保費，只列單申報免扣繳憑單
  ] as const)('%s %i %j → 稅 %i、補充保費 %i、實付 %i', (type, amount, extra, tax, nhi, net) => {
    expect(w('--type', type, '--amount', String(amount), ...extra)).toMatchObject({ tax, nhi, net });
  });

  it('稅款與補充保費由公司負擔：回推給付總額，扣完剛好是對方要拿的錢', () => {
    // 45,000 ÷（1 − 10% − 2.11%）≒ 51,200.5；給付 51,199 時稅 5,119（角以下免收）、補充保費 1,080，實拿 45,000
    expect(w('--type', 'professional', '--net', '45000')).toMatchObject({ gross: 51199, tax: 5119, nhi: 1080, net: 45000 });
    // 超過補充保費 1,000 萬上限：保費固定 211,000，給付 22,456,666 − 稅 2,245,666 − 211,000 剛好 2,000 萬
    expect(w('--type', 'professional', '--net', '20000000')).toMatchObject({ gross: 22456666, tax: 2245666, nhi: 211000, net: 20000000 });
    // 低到不用扣的，給付總額就是實拿
    expect(w('--type', 'professional', '--net', '15000')).toMatchObject({ gross: 15000, tax: 0, nhi: 0 });
  });

  it('期限：稅款次月 10 日、補充保費次月底；非居住者代扣當天算第 1 天的 10 日內（未含末日順延）', () => {
    expect(w('--type', 'rent', '--amount', '30000', '--paid-on', '2026-12-15')).toMatchObject({ tax_due: '2027-01-10', nhi_due: '2027-01-31' });
    const nonResident = ['--type', 'professional', '--amount', '30000', '--non-resident', '--no-nhi'];
    expect(w(...nonResident, '--paid-on', '2026-12-15')).toMatchObject({ tax_due: '2026-12-24', holiday_window: { from: '2026-12-15', to: '2026-12-24' } });
    // 國稅局例題：115/2/13 代扣，2/13～2/22 遇春節連假，延長 5 日（所得稅法第 92 條第 2 項）
    expect(w(...nonResident, '--paid-on', '2026-02-13', '--long-holiday').tax_due).toBe('2026-02-27');
  });

  it('非居住者的六類所得沒說健保資格就停下來問，不拿稅法居住者身分代替', () => {
    expect(pyError('withholding/scripts/withholding.py', ['--type', 'dividend', '--amount', '30000', '--non-resident'])).toMatch(/健保保險對象/);
  });

  it('不認得的類別給中文錯誤，並列出可用的類別', () => {
    expect(pyError('withholding/scripts/withholding.py', ['--type', 'salary', '--amount', '30000'])).toMatch(/薪資.*人資顧問/);
  });
});

describe('申報行事曆（deadlines.py）', () => {
  const d = (...args: string[]) => py('tax-calendar/scripts/deadlines.py', args).deadlines as { date: string; check_from: string; item: string }[];
  const has = (list: { date: string; item: string }[], date: string, word: string) =>
    list.some((x) => x.date === date && x.item.includes(word));

  it('一般公司：單月 15 日營業稅、1 月底扣繳憑單、5 月底結算、9 月底暫繳', () => {
    const list = d('--year', '2027', '--entity', 'company', '--vat', 'regular');
    expect(has(list, '2027-01-15', '營業稅')).toBe(true);
    expect(has(list, '2027-11-15', '營業稅')).toBe(true);
    expect(has(list, '2027-01-31', '扣繳憑單')).toBe(true);
    expect(has(list, '2027-02-10', '填發')).toBe(true);
    expect(has(list, '2027-05-31', '2026 年度營利事業所得稅結算申報')).toBe(true);
    // 未分配盈餘在所得年度結算申報的次年申報（第 102-2 條）：2027 年申報的是 2025 年度
    expect(has(list, '2027-05-31', '2025 年度未分配盈餘')).toBe(true);
    expect(has(list, '2027-09-30', '暫繳')).toBe(true);
    // 交給 taiwan_holidays__add_workdays（from＝前一天、workdays＝1）判斷順延
    expect(list.find((x) => x.date === '2027-01-31')!.check_from).toBe('2027-01-30');
  });

  it('獨資合夥與小規模營業人不用暫繳（第 69 條）；小規模營業人沒有 401 申報', () => {
    const sole = d('--year', '2027', '--entity', 'sole', '--vat', 'small');
    expect(sole.some((x) => x.item.includes('暫繳'))).toBe(false);
    expect(sole.some((x) => x.item.includes('401'))).toBe(false);
    expect(sole.some((x) => x.item.includes('未分配盈餘'))).toBe(false);
  });

  it('小規模行號免辦營所稅結算申報，改提醒資本主申報綜所稅（第 71 條第 2 項但書）；一般行號仍要申報', () => {
    const small = d('--year', '2027', '--entity', 'sole', '--vat', 'small');
    expect(small.some((x) => x.item.includes('營利事業所得稅結算申報'))).toBe(false);
    expect(has(small, '2027-05-31', '綜合所得稅')).toBe(true);
    expect(has(d('--year', '2027', '--entity', 'sole', '--vat', 'regular'), '2027-05-31', '營利事業所得稅結算申報')).toBe(true);
  });

  it('零稅率按月申報：每月 15 日', () => {
    const list = d('--year', '2027', '--entity', 'company', '--vat', 'monthly');
    expect(list.filter((x) => x.item.includes('營業稅')).length).toBe(12);
  });

  it('1 月有連續 3 日以上國定假日：扣繳憑單延到 2/5 申報、2/15 填發（第 92 條）', () => {
    const list = d('--year', '2028', '--entity', 'company', '--vat', 'regular', '--january-long-holiday');
    expect(has(list, '2028-02-05', '扣繳憑單')).toBe(true);
    expect(has(list, '2028-02-15', '填發')).toBe(true);
  });

  it('輸出 .ics 行事曆檔', () => {
    const out = join(mkdtempSync(join(tmpdir(), 'ics-')), 'tax.ics');
    py('tax-calendar/scripts/deadlines.py', ['--year', '2027', '--entity', 'company', '--vat', 'regular', '--ics', out]);
    const ics = readFileSync(out, 'utf8');
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART;VALUE=DATE:20270531');
  });
});
