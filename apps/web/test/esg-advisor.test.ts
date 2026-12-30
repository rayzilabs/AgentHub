// ESG 永續揭露顧問（demo/business-agents/esg）特有的規則與 skill 附的試算腳本。
// 格式、skill 清單、description 寫法、引用檔案、MCP 設定、標示、禁用詞、NOTICE、資料日期等共用規則在 business-agents.test.ts。
// 算例依環境部 113/2/22 環部氣字第 1139101260 號公告備註的公式（燃料用量 × 低位熱值 × 4.1868×10⁻⁹ × 係數）、
// 環境部「溫室氣體排放量盤查作業指引」113 年版的混合冷媒例題，以及碳費收費辦法第 5、6、9 條手算核對。
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { BUSINESS_AGENTS_ROOT, loadDemoAgents, type DemoAgent } from '@/lib/demo';
import { skillScripts } from './skill-scripts';

const SKILLS = join(BUSINESS_AGENTS_ROOT, 'esg', 'skills');
const read = (file: string) => readFileSync(join(SKILLS, file), 'utf8');
const { py, pyError } = skillScripts(SKILLS);
const GHG = 'ghg-inventory/scripts/ghg_calc.py';
const LISTED = 'sustainability-report/scripts/listed_esg.py';
const dir = mkdtempSync(join(tmpdir(), 'esg-'));
let seq = 0;
const tmpFile = (name: string, text: string) => {
  const file = join(dir, `${seq++}-${name}`);
  writeFileSync(file, text, 'utf8');
  return file;
};
const activity = (rows: string[]) => tmpFile('activity.csv', ['source,kind,item,amount,lhv,market_ef,leak_rate', ...rows].join('\n'));
const calc = (...rows: string[]) => py(GHG, ['calc', activity(rows)]);
const calcError = (...rows: string[]) => pyError(GHG, ['calc', activity(rows)]);
const fee = (...args: string[]) => py(GHG, ['carbon-fee', ...args]);

describe('ESG 永續揭露顧問', () => {
  let agent: DemoAgent;
  beforeAll(async () => {
    agent = (await loadDemoAgents(BUSINESS_AGENTS_ROOT)).find((a) => a.slug === 'esg')!;
  });

  it('補助交給政府補助與標案顧問、合約與廣告法律責任交給法務、會計數字交給會計稅務，不做 ESG 投資建議', () => {
    for (const name of ['政府補助與標案顧問', '企業法務顧問', '會計稅務顧問']) expect(agent.input.system_prompt).toContain(name);
    expect(agent.input.system_prompt).toContain('不做 ESG 投資建議');
  });

  it('漂綠檢查只看證據並改寫，違不違法交給法務的 ad-claims-review', () => {
    const skill = read('green-claims-check/SKILL.md');
    expect(skill).toContain('ad-claims-review');
    expect(agent.input.system_prompt).toContain('ad-claims-review');
  });

  it('試算一律標「估算，不是查證結果」，碳權抵換不能算成減量', () => {
    for (const text of [agent.input.system_prompt, read('ghg-inventory/SKILL.md')]) expect(text).toContain('估算，不是查證結果');
    for (const text of [agent.input.system_prompt, read('green-claims-check/SKILL.md')]) expect(text).toContain('抵換不能算成減量');
  });

  it('沒有的資料不編：問卷沒有數字就寫還沒盤查，不填估計值冒充實際值', () => {
    expect(read('customer-esg-questionnaire/SKILL.md')).toContain('沒有的不編');
  });

  // 數字由下方 ghg_calc.py 的算例檢查
  it('係數表附公告文號', () => {
    expect(read('ghg-inventory/references/emission-factors.json')).toContain('環部授氣字第 1139101231 號');
  });

  it('規定時程表附金管會、環境部的文號', () => {
    const timeline = read('esg-obligations/references/obligations-timeline.md');
    for (const s of ['金管證審字第11403851756號', '環部氣字第1139101260號', '碳費收費辦法第 5 條']) expect(timeline).toContain(s);
  });
});

describe('盤查試算（ghg_calc.py calc）', () => {
  it('固定燃燒：柴油 1,000 公升 × 低位熱值 8,629 千卡 → 2.686 公噸 CO2e（範疇一）', () => {
    const r = calc('鍋爐,stationary,柴油,1000,,,');
    expect(r.rows[0]).toMatchObject({ scope: 1, tco2e: 2.686 });
    expect(r.rows[0].source).toContain('環部授氣字第 1139101231 號');
    expect(r.rows[0].source).toContain('能源產品單位熱值表');
  });

  it('移動燃燒：車用汽油預設用盤查作業指引例題的「未控制」係數，1,000 公升 → 2.238', () => {
    expect(calc('公務車,mobile,車用汽油,1000,,,').rows[0].tco2e).toBe(2.238);
    expect(calc('貨車,mobile,柴油,1000,,,').rows[0].tco2e).toBe(2.718);
  });

  it('天然氣要分 NG1、NG2；液化石油氣以公升計', () => {
    expect(calc('熱水爐,stationary,天然氣NG2,1000,,,').rows[0].tco2e).toBe(2.058);
    expect(calc('廚房,stationary,液化石油氣,500,,,').rows[0].tco2e).toBe(0.788);
    expect(pyError(GHG, ['calc', tmpFile('a.csv', 'source,kind,item,amount\n鍋爐,stationary,天然氣,100')])).toContain('天然氣NG1');
  });

  it('有供應商或檢測的低位熱值時優先用，出處寫明', () => {
    const row = calc('鍋爐,stationary,柴油,1000,8400,,').rows[0];
    expect(row.tco2e).toBe(2.615);
    expect(row.source).toContain('使用者提供的低位熱值');
  });

  it('外購電力：位置基礎用能源署產業盤查係數；有市場基礎係數才另算市場基礎', () => {
    const r = calc('廠區,electricity,產業,100000,,,', '宿舍,electricity,表燈非營業,10000,,,');
    expect(r.rows.map((x: { tco2e: number }) => x.tco2e)).toEqual([46.6, 4.71]);
    expect(r.totals).toMatchObject({ scope2_location: 51.31 });
    expect(r.totals.scope2_market).toBeNull();
    const green = calc('廠區,electricity,產業,100000,,0,');
    expect(green.totals).toMatchObject({ scope2_location: 46.6, scope2_market: 0 });
  });

  it('冷媒：補充量 × GWP；混合冷媒依盤查作業指引例題（R-407B 2,546.7、R-402A 只算 HFC-125 是 1,902）', () => {
    expect(calc('冰水機,refrigerant,R-407B,2,,,').rows[0]).toMatchObject({ scope: 1, tco2e: 5.093 });
    expect(calc('冷凍櫃,refrigerant,R-402A,1,,,').rows[0].tco2e).toBe(1.902);
    // 有填逸散率時，數量是原始填充量
    expect(calc('冷氣,refrigerant,HFC-134a,10,,,0.03').rows[0].tco2e).toBe(0.39);
  });

  it('R-22 不是盤查辦法第 3 條列的溫室氣體：0，並說明', () => {
    const row = calc('舊冷氣,refrigerant,R-22,5,,,').rows[0];
    expect(row.tco2e).toBe(0);
    expect(row.note).toContain('不屬於');
  });

  it('化糞池：BOD 公斤 × 0.6 × 0.5（環境部公告附表三）× GWP 28', () => {
    expect(calc('化糞池,septic,化糞池,1000,,,').rows[0]).toMatchObject({ scope: 1, tco2e: 8.4 });
  });

  it('合計分範疇一、二，四捨五入到小數第 3 位（盤查辦法第 4 條），並標估算', () => {
    const r = calc('鍋爐,stationary,柴油,1000,,,', '廠區,electricity,產業,100000,,,');
    expect(r.totals).toMatchObject({ scope1: 2.686, scope2_location: 46.6, total_location: 49.286 });
    expect(r.disclaimer).toContain('估算，不是查證結果');
  });

  it('R-1234yf 在附表四是「<1」：記 0，並說明只需定性說明', () => {
    const row = calc('車用冷氣,refrigerant,R-1234yf,1,,,').rows[0];
    expect(row.tco2e).toBe(0);
    expect(row.note).toContain('定性說明');
  });

  it('逸散率要填小數（3% 填 0.03），填成百分比數字會報錯', () => {
    expect(calcError('冷氣,refrigerant,HFC-134a,10,,,3')).toContain('0.03');
  });

  it('septic 的 item 只能是化糞池', () => {
    expect(calcError('廢水,septic,廢水處理廠,1000,,,')).toContain('化糞池');
  });

  it('CSV 欄位多出來（例如數字 100,000 沒加引號）、缺欄位、沒有資料列都報錯，不默默算錯', () => {
    expect(calcError('廠區,electricity,產業,100,000,,,')).toContain('引號');
    expect(pyError(GHG, ['calc', tmpFile('nohead.csv', 'source,kind,amount\n鍋爐,stationary,1000')])).toContain('item');
    expect(pyError(GHG, ['calc', tmpFile('empty.csv', 'source,kind,item,amount\n')])).toContain('沒有資料');
  });

  it('不認得的項目列出可用的項目；負數報錯', () => {
    expect(pyError(GHG, ['calc', tmpFile('b.csv', 'source,kind,item,amount\n鍋爐,stationary,木炭粉,1')])).toContain('柴油');
    expect(pyError(GHG, ['calc', tmpFile('c.csv', 'source,kind,item,amount\n鍋爐,stationary,柴油,-1')])).toContain('不能是負數');
  });
});

describe('碳費試算（ghg_calc.py carbon-fee，碳費收費辦法）', () => {
  it('一般費率：（40,000 − K 值 25,000）× 1 × 300 = 4,500,000', () => {
    expect(fee('--emissions', '40000')).toMatchObject({ chargeable: 15000, fee: 4500000, subject: true });
  });

  it('非高碳洩漏、優惠費率 A：（40,000 − 25,000）× 50 = 750,000', () => {
    expect(fee('--emissions', '40000', '--rate', 'A').fee).toBe(750000);
  });

  it('高碳洩漏且有核定自主減量計畫：K 值 0、第一期調整係數 0.2（第 5、6 條）', () => {
    expect(fee('--emissions', '40000', '--rate', 'A', '--high-leakage', '--period', '1')).toMatchObject({ chargeable: 8000, fee: 400000 });
    expect(fee('--emissions', '40000', '--rate', 'B', '--high-leakage', '--period', '2').fee).toBe(1600000);
  });

  it('國內減量額度扣除比率 1.2、上限為收費排放量 10%（第 9 條）', () => {
    expect(fee('--emissions', '40000', '--domestic-credits', '2000')).toMatchObject({ deduction: 1500, fee: 4050000 });
    expect(fee('--emissions', '40000', '--domestic-credits', '500')).toMatchObject({ deduction: 600, fee: 4320000 });
  });

  it('高碳洩漏第三期調整係數 0.6：40,000 × 0.6 × 50 = 1,200,000', () => {
    expect(fee('--emissions', '40000', '--rate', 'A', '--high-leakage', '--period', '3').fee).toBe(1200000);
  });

  it('扣除額不超過收費排放量的 10%（不先四捨五入放大扣除）', () => {
    const r = fee('--emissions', '25000.026', '--domestic-credits', '1');
    expect(r.deduction).toBeLessThanOrEqual(r.chargeable * 0.1);
    expect(r.fee).toBe(7);
  });

  it('收費排放量四捨五入到小數第 3 位，費額小數無條件捨去（第 5 條第 4 項）', () => {
    expect(fee('--emissions', '25000.1234')).toMatchObject({ chargeable: 0.123, fee: 36 });
    expect(fee('--emissions', '25000.1245').chargeable).toBe(0.125);
  });

  it('恰好 2.5 萬公噸是徵收對象；排放量照輸入的十進位數字判斷，不被浮點數進位', () => {
    expect(fee('--emissions', '25000')).toMatchObject({ subject: true, fee: 0 });
    expect(fee('--emissions', '24999.999999999999').subject).toBe(false);
    expect(pyError(GHG, ['carbon-fee', '--emissions', 'nan'])).toContain('數字');
  });

  it('未達 2.5 萬公噸不是徵收對象（第 3 條）', () => {
    const r = fee('--emissions', '20000');
    expect(r).toMatchObject({ subject: false, fee: 0 });
    expect(r.notes.join('')).toContain('第 3 條');
  });
});

describe('上市櫃 ESG 揭露資料（listed_esg.py）', () => {
  const rows = [
    { 出表日期: '1151229', 報告年度: '114', 公司代號: '1101', 公司名稱: '台泥', '範疇一排放量(噸CO2e)': '41020073.6100' },
    { 出表日期: '1151229', 報告年度: '114', 公司代號: '1102', 公司名稱: '亞泥', '範疇一排放量(噸CO2e)': '9000000.0000' },
    { 出表日期: '1151229', 報告年度: '114', 公司代號: '1103', 公司名稱: '嘉泥', '範疇一排放量(噸CO2e)': 'N/A' },
    { 出表日期: '1151229', 報告年度: '114', 公司代號: '1104', 公司名稱: '嘉泥二', '範疇一排放量(噸CO2e)': '1.0000' },
  ];
  const file = tmpFile('twse.json', JSON.stringify(rows));
  const find = (...args: string[]) => py(LISTED, ['find', '--topic', 'ghg', '--file', file, ...args]);

  it('用公司代號找，回傳原始欄位與報告年度', () => {
    const r = find('--company', '1101');
    expect(r.results[0].matches).toHaveLength(1);
    expect(r.results[0].matches[0]).toMatchObject({ 公司名稱: '台泥', 報告年度: '114' });
  });

  it('用簡稱找到多家時標「可能同名，未確認」', () => {
    const r = find('--company', '嘉泥');
    expect(r.results[0].matches).toHaveLength(2);
    expect(r.results[0].note).toContain('可能同名，未確認');
  });

  it('找不到只寫本次未查到', () => {
    expect(find('--company', '9999').results[0].note).toContain('本次未查到');
  });

  it('官方資料偶有未跳脫的控制字元，照樣讀得進來', () => {
    const messy = tmpFile('messy.json', '[{"公司代號":"2330","公司名稱":"台積電","範疇一資料邊界":"母公司\n及子公司"}]');
    const r = py(LISTED, ['find', '--topic', 'ghg', '--file', messy, '--company', '2330']);
    expect(r.results[0].matches[0].範疇一資料邊界).toBe('母公司\n及子公司');
  });

  it('來源格式改版（不是資料列的陣列）時記進 failed_sources，不中斷', () => {
    const changed = tmpFile('changed.json', '{"message":"維護中"}');
    const r = py(LISTED, ['find', '--topic', 'ghg', '--file', changed, '--file', file, '--company', '1101']);
    expect(r.failed_sources).toHaveLength(1);
    expect(r.failed_sources[0].source).toBe(changed);
    expect(r.results[0].matches).toHaveLength(1);
  });

  it('列出證交所與櫃買中心的官方網址（溫室氣體是 t187ap46_L_1、t187ap46_O_1）', () => {
    expect(py(LISTED, ['urls', '--topic', 'ghg']).urls).toEqual([
      'https://openapi.twse.com.tw/v1/opendata/t187ap46_L_1',
      'https://www.tpex.org.tw/openapi/v1/t187ap46_O_1',
    ]);
  });
});
