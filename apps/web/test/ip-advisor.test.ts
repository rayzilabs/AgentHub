// 智財商標顧問（demo/business-agents/ip）特有的規則與 skill 附的試算腳本。
// 格式、skill 清單、description 寫法、引用檔案、MCP 設定、標示、禁用詞、NOTICE、資料日期等共用規則在 business-agents.test.ts。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUSINESS_AGENTS_ROOT } from '@/lib/demo';
import { skillScripts } from './skill-scripts';

const SKILLS = join(BUSINESS_AGENTS_ROOT, 'ip', 'skills');
const read = (file: string) => readFileSync(join(SKILLS, file), 'utf8');
const { py, pyError } = skillScripts(SKILLS);
const fee = (...args: string[]) => py('trademark-filing/scripts/tm_fee.py', args);
const feeError = (...args: string[]) => pyError('trademark-filing/scripts/tm_fee.py', args);

describe('智財商標顧問', () => {
  // 只看 system prompt；格式驗證與 skill 打包在 business-agents.test.ts
  const prompt: string = JSON.parse(readFileSync(join(BUSINESS_AGENTS_ROOT, 'ip', 'agent.json'), 'utf8')).system_prompt;

  it('合約條款交法務、員工條款交人資、品牌好不好聽交行銷、查對方公司交交易對象查核', () => {
    for (const name of ['法務顧問', '人資顧問', '行銷顧問', '交易對象查核顧問']) expect(prompt).toContain(name);
  });

  it('不下侵權或近似的確定結論', () => {
    expect(prompt).toContain('不下侵權或近似的確定結論');
    expect(read('trademark-clearance/SKILL.md')).toContain('不下「不近似」「可以用」的結論');
    expect(read('ip-dispute-response/SKILL.md')).toContain('不下「沒有侵權」「對方一定告不贏」「可以放心寄」的結論');
  });

  it('沒有即時商標查詢：請使用者到智財局商標檢索系統查，查完貼回', () => {
    const guide = read('trademark-clearance/references/tipo-search-guide.md');
    expect(guide).toContain('https://cloud.tipo.gov.tw/S282/S282WV1/');
    expect(guide).toContain('類似組群');
    expect(read('trademark-clearance/SKILL.md')).toContain('貼回');
  });

  it('期限用腳本算（行政程序法第 48 條），國定假日請使用者確認', () => {
    expect(prompt).toContain('deadline.py');
    expect(prompt).toContain('遇假日順延');
    for (const f of ['patent-strategy/SKILL.md', 'trade-secrets/SKILL.md']) expect(read(f), f).toContain('${CLAUDE_SKILL_DIR}/../trademark-filing/scripts/deadline.py');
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
  // 115.12.23 修正、116.1.1 施行：第 35～45 類服務也比照商品，每類超過 20 個每多一個加 200 元
  const NEW = ['--date', '2027-01-01'];
  const OLD = ['--date', '2026-12-31'];

  it('第 1～34 類 20 個商品以下每類 3,000 元；註冊費每類 2,500 元、延展每類 4,000 元', () => {
    const r = fee(...NEW, '--class', '25:12');
    expect(r).toMatchObject({ application_total: 3000, registration_fee: 2500, renewal_fee: 4000 });
    expect(r.classes).toEqual([{ class: 25, fee: 3000, detail: '第 25 類 12 個商品或服務：3,000 元' }]);
    expect(r.source).toContain('商標規費收費標準');
  });

  it('商品超過 20 個，每多一個加 200 元（新舊制相同）', () => {
    expect(fee(...NEW, '--class', '9:25').application_total).toBe(4000);
    expect(fee(...OLD, '--class', '9:25').application_total).toBe(4000);
  });

  it('116 年 1 月 1 日起：服務每類超過 20 個每多一個加 200；第 35 類零售批發超過 5 個每多一個加 500', () => {
    expect(fee(...NEW, '--class', '43:21').application_total).toBe(3200);
    expect(fee(...NEW, '--class', '35:retail=7,other=22').application_total).toBe(4400);
    expect(fee(...NEW, '--class', '35:retail=2').application_total).toBe(3000);
    expect(fee(...NEW, '--class', '43:21', '--class', '35:retail=5,other=21').application_fee).toBe(6400);
  });

  it('115 年 12 月 31 日以前申請：服務每類 3,000 元，只有第 35 類零售批發超過 5 個加收', () => {
    expect(fee(...OLD, '--class', '43:21').application_total).toBe(3000);
    expect(fee(...OLD, '--class', '35:retail=7,other=22').application_total).toBe(4000);
    expect(fee(...OLD, '--class', '43:21', '--class', '35:retail=5,other=21').application_fee).toBe(6000);
  });

  it('申請日可用民國日期，結果寫出套用哪一版', () => {
    expect(fee('--date', '1151231', '--class', '43:21')).toMatchObject({ filing_date: '2026-12-31', application_total: 3000 });
    expect(fee(...NEW, '--class', '43:21').fee_rule).toContain('116 年 1 月 1 日');
  });

  it('電子申請每件減 300；全部用參考名稱每類再減 300；加速審查每類加 6,000', () => {
    const r = fee(...NEW, '--class', '25:5', '--class', '18:5', '--efile', '--standard-names', '--expedite');
    expect(r).toMatchObject({ application_fee: 6000, efile_discount: 300, standard_names_discount: 600, expedite_fee: 12000, application_total: 17100 });
  });

  it('參考名稱減收只適用電子申請', () => {
    expect(feeError('--class', '25:5', '--standard-names')).toContain('電子申請');
  });

  it('類別不在 1～45、第 35 類沒分零售與其他或寫錯、同一類重複、日期錯誤時拒絕', () => {
    expect(feeError('--class', '46:3')).toContain('1～45');
    expect(feeError('--class', '35:10')).toContain('retail=');
    expect(feeError('--class', '35:retail=0,other=0')).toContain('至少');
    expect(feeError('--class', '35:retail=7,retail=1')).toContain('重複');
    expect(feeError('--class', '25:3', '--class', '25:4')).toContain('重複');
    expect(feeError('--date', '2026-02-30', '--class', '25:3')).toContain('日期');
  });
});

describe('trademark-filing：期限試算腳本（行政程序法第 48 條）', () => {
  const deadline = (...args: string[]) => py('trademark-filing/scripts/deadline.py', args);

  it('始日不算入，以月計算的末日是相當日的前一天：公告日 115.3.10 起 3 個月，末日 115.6.10', () => {
    expect(deadline('--from', '2026-03-10', '--months', '3')).toMatchObject({ start: '2026-03-11', last_day: '2026-06-10', due: '2026-06-10' });
  });

  it('最後一個月沒有相當日時以月底為末日', () => {
    expect(deadline('--from', '2026-08-30', '--months', '6').last_day).toBe('2027-02-28');
  });

  it('可用民國日期；以日計算', () => {
    expect(deadline('--from', '1151201', '--days', '30')).toMatchObject({ start: '2026-12-02', last_day: '2026-12-31' });
  });

  it('末日是星期日延到星期一；星期六延到下星期一上午；平日不動', () => {
    expect(deadline('--from', '2026-05-07', '--months', '1')).toMatchObject({ last_day: '2026-06-07', due: '2026-06-08' });
    const sat = deadline('--from', '2026-05-06', '--months', '1');
    expect(sat).toMatchObject({ last_day: '2026-06-06', due: '2026-06-08' });
    expect(sat.due_note).toContain('上午');
    expect(deadline('--from', '2026-05-04', '--months', '1')).toMatchObject({ last_day: '2026-06-04', due: '2026-06-04' });
  });

  it('提醒國定假日要自行確認，並附依據', () => {
    const r = deadline('--from', '2026-03-10', '--months', '3');
    expect(r.note).toContain('國定假日');
    expect(r.basis).toContain('行政程序法第 48 條');
  });

  it('沒給期間或日期錯誤時拒絕', () => {
    expect(pyError('trademark-filing/scripts/deadline.py', ['--from', '2026-03-10'])).toContain('--months');
    expect(pyError('trademark-filing/scripts/deadline.py', ['--from', '2026-02-30', '--days', '1'])).toContain('日期');
  });

  it('期間要是正整數', () => {
    for (const args of [['--months', '0'], ['--days', '0'], ['--days', '-1']]) {
      expect(pyError('trademark-filing/scripts/deadline.py', ['--from', '2026-03-10', ...args]), args.join(' ')).toContain('正整數');
    }
  });
});
