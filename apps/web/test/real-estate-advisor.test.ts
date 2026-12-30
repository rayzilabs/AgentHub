// 不動產顧問（demo/business-agents/real-estate）特有的規則與 skill 附的試算腳本。
// 格式、skill 清單、description 寫法、引用檔案、MCP 設定、標示、禁用詞、NOTICE、資料日期等共用規則在 business-agents.test.ts。
// 算例都依條文手算核對過：土地稅法第 16、33、34 條，所得稅法第 14-4、14-5 條，房屋稅條例第 5 條，契稅條例第 3、16 條，
// 印花稅法第 7 條，土地法第 76 條。
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { BUSINESS_AGENTS_ROOT } from '@/lib/demo';
import { skillScripts } from './skill-scripts';

const SKILLS = join(BUSINESS_AGENTS_ROOT, 'real-estate', 'skills');
const read = (file: string) => readFileSync(join(SKILLS, file), 'utf8');
const { py, pyError } = skillScripts(SKILLS);
const LVR = 'price-lookup/scripts/lvr.py';
const TX = 'transaction-tax/scripts/transaction_tax.py';
const HOLD = 'holding-tax/scripts/holding_tax.py';
const lvr = (...args: string[]) => py(LVR, args);
const tx = (...args: string[]) => py(TX, args);
const txError = (...args: string[]) => pyError(TX, args);
const hold = (...args: string[]) => py(HOLD, args);
const holdError = (...args: string[]) => pyError(HOLD, args);
const loan = (...args: string[]) => py('mortgage-budget/scripts/mortgage.py', args);

// 只需要 system_prompt，直接讀 agent.json，不必把所有顧問的 skill 打包（打包與載入在 business-agents.test.ts 驗證）
const systemPrompt: string = JSON.parse(readFileSync(join(BUSINESS_AGENTS_ROOT, 'real-estate', 'agent.json'), 'utf8')).system_prompt;

describe('不動產顧問', () => {
  it('不做投資建議、不預測房價、不估價', () => {
    for (const s of ['不做投資建議', '不預測房價', '不估價']) expect(systemPrompt).toContain(s);
    expect(read('price-lookup/SKILL.md')).toContain('不估價');
    expect(read('mortgage-budget/SKILL.md')).toContain('不推薦');
  });

  it('契約條款交給企業法務顧問、公司稅務交給會計稅務顧問，並說明什麼時候找地政士、律師、估價師', () => {
    for (const s of ['企業法務顧問', '會計稅務顧問', '地政士', '律師', '不動產估價師']) expect(systemPrompt).toContain(s);
  });

  it('期限用日曆日算，並提醒末日遇假日順延（沒有掛 taiwan-holidays）', () => {
    expect(systemPrompt).toContain('行政程序法第 48 條');
    expect(read('transaction-tax/SKILL.md')).toContain('行政程序法第 48 條');
  });
});

describe('references', () => {
  it('房屋稅單一自住門檻列出 22 縣市，並標公告年度', () => {
    const md = read('holding-tax/references/county-rates.md');
    const counties = [
      '臺北市', '新北市', '桃園市', '臺中市', '臺南市', '高雄市', '基隆市', '新竹市', '新竹縣', '苗栗縣', '彰化縣',
      '南投縣', '雲林縣', '嘉義市', '嘉義縣', '屏東縣', '宜蘭縣', '花蓮縣', '臺東縣', '澎湖縣', '金門縣', '連江縣',
    ];
    for (const c of counties) expect(md, c).toContain(`| ${c} |`);
    expect(md).toContain('116 年期');
  });

  it('三種定型化契約應記載事項附內政部網址', () => {
    for (const f of ['buying-process/references/standard-contract.md', 'presale-homes/references/standard-contract.md', 'renting/references/standard-contract.md']) {
      expect(read(f), f).toMatch(/https:\/\/[\w.]*moi\.gov\.tw/);
    }
  });

  it('實價登錄的備註清單分「排除」與「保留但標示」兩節，lvr.py 用到的標籤都寫在對應的表裡', () => {
    const md = read('price-lookup/references/remarks-filter.md');
    const [, exclude, flag] = md.split(/^## (?:排除|保留但標示)$/m);
    expect(flag, '要有「## 排除」與「## 保留但標示」兩節').toBeDefined();
    const script = read(LVR);
    const labels = (list: string) =>
      [...script.split(`\n${list} = [`)[1].split('\n]')[0].matchAll(/\("([^"]+)", \[/g)].map((m) => m[1]);
    for (const label of [...labels('EXCLUDE'), '已解約']) expect(exclude, label).toContain(`| ${label} |`);
    for (const label of labels('FLAG')) expect(flag, label).toMatch(new RegExp(`\\| ${label}(（租賃）)? \\|`));
  });

  it('holding_tax.py 內建的單一自住門檻和 county-rates.md 的 116 年期一致，表上沒有金額的縣市要使用者提供', () => {
    const rows = [...read('holding-tax/references/county-rates.md').matchAll(/^\| (\S+[市縣]) \| ([^|]+) \| [^|]+（\d+） \|/gm)];
    expect(rows).toHaveLength(22);
    for (const [, city, amount] of rows) {
      const args = ['house', '--value', '9000000', '--city', city, '--use', 'single-self'];
      const listed = amount.match(/^(\S+) 元$/);
      if (listed) expect(hold(...args).notes.join(), city).toContain(listed[1]);
      else expect(holdError(...args), city).toContain('--threshold');
    }
  });
});

// 實價登錄 CSV：UTF-8 BOM、第 1 列中文欄名、第 2 列英文欄名（內政部開放資料格式）
const SALE_HEAD = ['鄉鎮市區', '交易標的', '土地位置建物門牌', '交易年月日', '建物型態', '主要用途', '建築完成年月', '建物移轉總面積平方公尺', '總價元', '單價元平方公尺', '車位類別', '車位移轉總面積平方公尺', '車位總價元', '備註'];
const RENT_HEAD = ['鄉鎮市區', '交易標的', '土地位置建物門牌', '租賃年月日', '建物型態', '主要用途', '建築完成年月', '建物總面積平方公尺', '總額元', '單價元平方公尺', '車位類別', '車位面積平方公尺', '車位總額元', '備註', '出租型態'];
const PING = 3.30579;

const csvDir = mkdtempSync(join(tmpdir(), 'lvr-'));
afterAll(() => rmSync(csvDir, { recursive: true, force: true }));
let csvCount = 0;

function csvFile(head: string[], rows: Record<string, string>[]): string {
  const file = join(csvDir, `${csvCount++}_lvr_land_a.csv`);
  const lines = [head.join(','), head.map((h) => `en ${h}`).join(','), ...rows.map((r) => head.map((h) => r[h] ?? '').join(','))];
  writeFileSync(file, '﻿' + lines.join('\n'), 'utf8');
  return file;
}

// 每坪單價（萬元）→ 一列 30 坪、沒有車位的買賣
const BASE_PRICES = [60, 62, 64, 66, 68, 70, 72, 74, 76, 78];
const sale =(wanPerPing: number, extra: Record<string, string> = {}) => {
  const ping = 30;
  return {
    鄉鎮市區: '大安區', 交易標的: '房地(土地+建物)', 土地位置建物門牌: '臺北市大安區和平東路二段１號', 交易年月日: '1150815',
    建物型態: '住宅大樓(11層含以上有電梯)', 主要用途: '住家用', 建築完成年月: '0950101',
    建物移轉總面積平方公尺: String(ping * PING), 總價元: String(wanPerPing * ping * 10000), 車位總價元: '0', 車位移轉總面積平方公尺: '0', 備註: '',
    ...extra,
  };
};

describe('實價登錄（lvr.py）', () => {
  it('網址：本期用 Download、季資料用 DownloadSeason；縣市可用中文或代碼', () => {
    expect(lvr('url', '--city', '臺北市', '--kind', 'sale').url).toBe('https://plvr.land.moi.gov.tw/Download?fileName=a_lvr_land_a.csv');
    expect(lvr('url', '--city', 'F', '--kind', 'presale', '--season', '115S3').url)
      .toBe('https://plvr.land.moi.gov.tw/DownloadSeason?season=115S3&type=csv&fileName=f_lvr_land_b.csv');
    expect(lvr('url', '--city', '台中市', '--kind', 'rent').url).toBe('https://plvr.land.moi.gov.tw/Download?fileName=b_lvr_land_c.csv');
    expect(pyError(LVR, ['url', '--city', '火星市', '--kind', 'sale'])).toContain('縣市');
  });

  it('排除特殊交易、只有土地或車位的交易，拆掉車位價後算每坪單價的中位數與四分位', () => {
    const rows = [
      ...BASE_PRICES.map((p) => sale(p)),
      sale(40, { 備註: '親友、員工、共有人或其他特殊關係間之交易；' }),
      sale(30, { 備註: '協議價購；' }),
      sale(10, { 交易標的: '車位', 備註: '僅車位交易；' }),
      sale(5, { 交易標的: '土地' }),
      // 含車位：總價 2,400 萬、車位 240 萬、扣掉車位 10 坪 → (2,400 − 240) 萬 ÷ 30 坪 = 72 萬／坪
      sale(80, { 交易標的: '房地(土地+建物)+車位', 建物移轉總面積平方公尺: String(40 * PING), 總價元: '24000000', 車位總價元: '2400000', 車位移轉總面積平方公尺: String(10 * PING) }),
      sale(70, { 備註: '其他增建；' }),
    ];
    const r = lvr('stats', '--file', csvFile(SALE_HEAD, rows), '--kind', 'sale');
    expect(r.count).toBe(12);
    expect(r.excluded).toMatchObject({ 親友或特殊關係: 1, 協議價購: 1, 只有土地或車位: 2 });
    expect(r.flagged).toMatchObject({ 增建: 1 });
    // 60…78、72、70 共 12 筆，排序後中位數 = (70 + 70) ÷ 2
    expect(r).toMatchObject({ unit: '萬元／坪', median: 70 });
    expect(r.q1).toBeLessThan(r.median);
    expect(r.q3).toBeGreaterThan(r.median);
  });

  it('樣本少於 10 筆不給中位數，並提醒', () => {
    const r = lvr('stats', '--file', csvFile(SALE_HEAD, [60, 70, 80].map((p) => sale(p))), '--kind', 'sale');
    expect(r.count).toBe(3);
    expect(r.median).toBeNull();
    expect(r.warnings.join()).toContain('10 筆');
  });

  it('有車位面積但車位價格沒有分開（填 0）時不扣車位，改用總價 ÷ 總面積並標示', () => {
    // 總價 2,400 萬、總面積 40 坪（含車位 10 坪）、車位價 0 → 2,400 萬 ÷ 40 坪 = 60 萬／坪（扣掉車位面積會誤算成 80）
    const row = sale(0, { 建物移轉總面積平方公尺: String(40 * PING), 總價元: '24000000', 車位總價元: '0', 車位移轉總面積平方公尺: String(10 * PING) });
    const r = lvr('stats', '--file', csvFile(SALE_HEAD, [row]), '--kind', 'sale', '--samples', '1');
    expect(r.samples[0].unit).toBe(60);
    expect(r.flagged).toMatchObject({ 車位價格未分開: 1 });
  });

  it('依行政區、路名、建物型態篩選', () => {
    const rows = [
      ...BASE_PRICES.map((p) => sale(p)),
      sale(100, { 鄉鎮市區: '信義區', 土地位置建物門牌: '臺北市信義區松仁路１號' }),
      sale(30, { 建物型態: '公寓(5樓含以下無電梯)' }),
    ];
    const file = csvFile(SALE_HEAD, rows);
    expect(lvr('stats', '--file', file, '--kind', 'sale', '--district', '信義區').count).toBe(1);
    expect(lvr('stats', '--file', file, '--kind', 'sale', '--road', '和平東路').count).toBe(11);
    expect(lvr('stats', '--file', file, '--kind', 'sale', '--type', '公寓').count).toBe(1);
  });

  it('租賃算每坪月租金（元），並提醒只涵蓋經紀業與包租業的租約', () => {
    const rent = (yuanPerPing: number) => ({
      鄉鎮市區: '大安區', 交易標的: '租賃房屋', 土地位置建物門牌: '臺北市大安區和平東路二段１號', 租賃年月日: '1150815',
      建物型態: '住宅大樓(11層含以上有電梯)', 主要用途: '住家用', 建物總面積平方公尺: String(20 * PING),
      總額元: String(yuanPerPing * 20), 車位總額元: '0', 車位面積平方公尺: '0', 備註: '', 出租型態: '整棟(戶)出租',
    });
    const r = lvr('stats', '--file', csvFile(RENT_HEAD, [1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900, 2000].map(rent)), '--kind', 'rent');
    expect(r.count).toBe(11);
    expect(r).toMatchObject({ unit: '元／坪／月', median: 1500 });
    expect(r.warnings.join()).toContain('經紀業');
  });
});

describe('交易稅費（transaction_tax.py）', () => {
  it('買方：契稅 6%、印花稅千分之一、登記費千分之一，契稅申報期限是訂約次日起 30 日', () => {
    const r = tx('buyer', '--house-value', '1000000', '--land-value', '5000000', '--land-declared', '1200000', '--contract-date', '2026-12-01');
    expect(r.deed_tax).toBe(60000);
    expect(r.stamp_tax).toBe(6000);
    expect(r.registration_fee).toBe(2200);
    expect(r.deed_tax_deadline).toBe('2026-12-31');
  });

  it('印花稅元以下尾數不計', () => {
    expect(tx('buyer', '--house-value', '800', '--land-value', '6000000', '--land-declared', '1000000').stamp_tax).toBe(6000);
  });

  it('自用住宅用地的提醒包含設籍條件與評定現值未達基地公告現值 10% 的限制', () => {
    const notes = tx('land-vat', '--current-value', '8000000', '--previous-value', '2000000', '--cpi', '120', '--years', '10', '--self-use').notes.join();
    expect(notes).toContain('辦竣戶籍登記');
    expect(notes).toContain('10%');
  });

  it.each([
    // 前次移轉現值 200 萬、物價指數 120% → 調整後 240 萬；申報現值 800 萬 → 漲價總數額 560 萬、倍數 2.33
    [['--years', '10'], 1520000], // 560 萬 × 40% − 240 萬 × 30%
    [['--years', '25'], 1440000], // 持有超過 20 年：560 萬 × 36% − 240 萬 × 24%
    [['--years', '35'], 1400000], // 超過 30 年：560 萬 × 34% − 240 萬 × 21%
    [['--years', '45'], 1360000], // 超過 40 年：560 萬 × 32% − 240 萬 × 18%
    [['--years', '10', '--self-use'], 560000], // 自用住宅用地 10%（土地稅法第 34 條）
  ])('土地增值稅 %j → %i', (args, tax) => {
    expect(tx('land-vat', '--current-value', '8000000', '--previous-value', '2000000', '--cpi', '120', ...args).tax).toBe(tax);
  });

  it('土地增值稅：漲價倍數未達 1 倍按 20%，改良費用可以減除', () => {
    // 調整後 200 萬；申報現值 350 萬、改良費 50 萬 → 漲價總數額 100 萬 → 20 萬
    expect(tx('land-vat', '--current-value', '3500000', '--previous-value', '2000000', '--cpi', '100', '--improvement', '500000', '--years', '5').tax).toBe(200000);
  });

  // 成交 2,000 萬 − 成本 1,200 萬 − 土地漲價總數額 300 萬
  const INCOME = ['income-tax', '--price', '20000000', '--cost', '12000000', '--land-increment', '3000000'];

  it.each([
    [['--acquired', '2020-03-01', '--sold', '2026-12-01'], 0.2, 900000],
    [['--acquired', '2024-12-01', '--sold', '2026-12-01'], 0.45, 2025000], // 剛好 2 年仍是「二年以內」
    [['--acquired', '2024-12-01', '--sold', '2026-12-02'], 0.35, 1575000],
    [['--acquired', '2016-06-01', '--sold', '2026-12-01'], 0.15, 675000],
    [['--acquired', '2025-06-01', '--sold', '2026-12-01', '--non-resident'], 0.45, 2025000],
    [['--acquired', '2023-06-01', '--sold', '2026-12-01', '--non-resident'], 0.35, 1575000],
    [['--acquired', '2023-06-01', '--sold', '2026-12-01', '--involuntary'], 0.2, 900000],
  ])('房地合一（費用 50 萬、所得 450 萬）%j → 稅率 %s、稅額 %s', (args, rate, tax) => {
    const r = tx(...INCOME, '--expenses', '500000', ...args);
    expect(r.taxable_income).toBe(4500000);
    expect(r.rate).toBe(rate);
    expect(r.tax).toBe(tax);
  });

  it('房地合一：104 年以前取得的適用舊制，腳本不算', () => {
    expect(txError(...INCOME, '--expenses', '500000', '--acquired', '2014-06-01', '--sold', '2026-12-01')).toContain('舊制');
  });

  it('房地合一：110 年 7 月 1 日以前交易適用 1.0 的稅率，腳本不算', () => {
    expect(txError(...INCOME, '--expenses', '500000', '--acquired', '2019-01-01', '--sold', '2020-07-01')).toContain('110 年 7 月 1 日');
  });

  it('房地合一：先算交易所得再減土地漲價總數額；所得為正、減完變負數時稅額 0，但不是可扣抵的交易損失', () => {
    // 1,000 萬 − 950 萬 − 費用 20 萬 = 所得 30 萬；再減土地漲價總數額 50 萬 → 餘額 −20 萬
    const r = tx('income-tax', '--price', '10000000', '--cost', '9500000', '--land-increment', '500000', '--expenses', '200000', '--acquired', '2020-03-01', '--sold', '2026-12-01');
    expect(r.income).toBe(300000);
    expect(r.taxable_income).toBe(-200000);
    expect(r.tax).toBe(0);
    expect(r.notes.join()).not.toContain('3 年內');
  });

  it('房地合一：沒有費用單據時按成交價 3% 推計、最高 30 萬', () => {
    const r = tx(...INCOME, '--acquired', '2020-03-01', '--sold', '2026-12-01');
    expect(r.expenses).toBe(300000);
    expect(r.taxable_income).toBe(4700000);
  });

  it('房地合一：自住 400 萬以下免稅，超過部分 10%；持有未滿 6 年不能用', () => {
    const self = (cost: string, acquired: string) =>
      tx('income-tax', '--price', '20000000', '--cost', cost, '--land-increment', '3000000', '--expenses', '500000', '--acquired', acquired, '--sold', '2026-12-01', '--self-use');
    expect(self('11500000', '2018-01-01').tax).toBe(100000); // 所得 500 萬 → (500 − 400) 萬 × 10%
    expect(self('13000000', '2018-01-01').tax).toBe(0); // 所得 350 萬
    expect(txError('income-tax', '--price', '20000000', '--cost', '11500000', '--land-increment', '3000000', '--expenses', '500000', '--acquired', '2022-01-01', '--sold', '2026-12-01', '--self-use')).toContain('6 年');
  });

  it('房地合一：虧損不用繳稅，可自交易日以後 3 年內的房地交易所得減除；申報期限是移轉登記次日起 30 日', () => {
    const r = tx('income-tax', '--price', '10000000', '--cost', '12000000', '--land-increment', '0', '--expenses', '200000', '--acquired', '2020-03-01', '--sold', '2026-12-01');
    expect(r.tax).toBe(0);
    expect(r.notes.join()).toContain('3 年');
    expect(r.filing_deadline).toBe('2026-12-31');
  });
});

describe('持有稅（holding_tax.py）', () => {
  const house = (...args: string[]) => hold('house', ...args);

  it('自住 1.2%；全國單一自住且現值在門檻以下 1%，超過門檻回到 1.2%', () => {
    expect(house('--value', '1000000', '--city', '臺北市', '--use', 'self').tax).toBe(12000);
    expect(house('--value', '2000000', '--city', '新北市', '--use', 'single-self')).toMatchObject({ rate: 0.01, tax: 20000 });
    const over = house('--value', '3500000', '--city', '臺北市', '--use', 'single-self');
    expect(over).toMatchObject({ rate: 0.012, tax: 42000 });
    expect(over.notes.join()).toContain('309萬1,400');
  });

  it('臺北市 116 年期單一自住稅基折減 10%（臺北市房屋稅徵收率表註 1），超過門檻不折減', () => {
    const r = house('--value', '2000000', '--city', '臺北市', '--use', 'single-self');
    expect(r).toMatchObject({ rate: 0.01, tax: 18000 }); // 200 萬 × (1 − 10%) × 1%
    expect(r.notes.join()).toContain('折減 10%');
    expect(house('--value', '3500000', '--city', '臺北市', '--use', 'single-self').tax).toBe(42000);
  });

  it('現值很低的住家用房屋提醒房屋稅條例第 15 條第 1 項第 9 款的免徵', () => {
    expect(house('--value', '105000', '--city', '桃園市', '--use', 'self').notes.join()).toContain('第 15 條第 1 項第 9 款');
  });

  it('門檻沒查到的縣市要使用者提供 --threshold', () => {
    expect(holdError('house', '--value', '1000000', '--city', '彰化縣', '--use', 'single-self')).toContain('--threshold');
    expect(house('--value', '1000000', '--city', '彰化縣', '--use', 'single-self', '--threshold', '1500000').tax).toBe(10000);
  });

  it.each([
    ['臺北市', 'other', '2', 0.032], ['臺北市', 'other', '3', 0.038], ['新北市', 'other', '6', 0.042], ['高雄市', 'other', '7', 0.048],
    ['臺中市', 'rent-standard', '4', 0.015], ['臺北市', 'rent-standard', '5', 0.02], ['臺北市', 'rent-standard', '7', 0.024],
  ])('%s %s 全國 %s 戶 → %s', (city, use, households, rate) => {
    const r = house('--value', '1000000', '--city', city, '--use', use, '--households', households);
    expect(r.rate).toBe(rate);
    expect(r.tax).toBe(Math.round(1000000 * rate));
  });

  it('差別稅率沒核對到逐級數字的縣市要使用者提供 --rate', () => {
    expect(holdError('house', '--value', '1000000', '--city', '桃園市', '--use', 'other', '--households', '2')).toContain('--rate');
    expect(house('--value', '1000000', '--city', '桃園市', '--use', 'other', '--households', '2', '--rate', '3.2').tax).toBe(32000);
  });

  it.each([
    [['--value', '5000000', '--self-use'], 10000], // 自用住宅用地 2‰
    [['--value', '1500000', '--start', '2000000'], 15000], // 未超過累進起點 10‰
    [['--value', '10000000', '--start', '2000000'], 140000], // 第二級：1,000 萬 × 15‰ − 200 萬 × 0.005
    [['--value', '30000000', '--start', '2000000'], 700000], // 第四級：3,000 萬 × 35‰ − 200 萬 × 0.175
  ])('地價稅 %j → %i', (args, tax) => {
    expect(hold('land', ...args).tax).toBe(tax);
  });
});

describe('房貸試算（mortgage.py）', () => {
  it('本息平均攤還：1,000 萬、年利率 2.4%、30 年', () => {
    const r = loan('--principal', '10000000', '--rate', '2.4', '--years', '30');
    expect(r.monthly_payment).toBe(38994);
    expect(r.total_interest).toBe(4037889);
  });

  it('寬限期只繳利息，之後用剩下的年數攤還', () => {
    const r = loan('--principal', '10000000', '--rate', '2.4', '--years', '30', '--grace-years', '2');
    expect(r.grace_payment).toBe(20000);
    expect(r.monthly_payment).toBe(40902);
    expect(r.total_interest).toBe(4223147);
  });

  it('本金平均攤還：第一期最高、之後逐月減少，總利息 = 本金 × 月利率 × (期數 + 1) ÷ 2', () => {
    const r = loan('--principal', '10000000', '--rate', '2.4', '--years', '30', '--method', 'equal-principal');
    expect(r.first_payment).toBe(47778);
    expect(r.last_payment).toBe(27833);
    expect(r.total_interest).toBe(3610000);
  });

  it('剛好是 0.5 元時四捨五入進位（不受浮點誤差影響）', () => {
    // 105 萬 × (1.88% ÷ 12) × 361 ÷ 2 = 296,922.5
    expect(loan('--principal', '1050000', '--rate', '1.88', '--years', '30', '--method', 'equal-principal').total_interest).toBe(296923);
  });

  it('給月收入時算月付占所得比', () => {
    expect(loan('--principal', '10000000', '--rate', '2.4', '--years', '30', '--income', '100000').payment_to_income).toBeCloseTo(0.39, 2);
  });
});
