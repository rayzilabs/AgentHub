// 政府補助與標案顧問（demo/business-agents/grants）特有的規則與 skill 附的腳本。
// 格式、skill 清單、MCP 設定、標示、NOTICE、資料日期等共用規則在 business-agents.test.ts。
import { execFileSync } from 'node:child_process';
import { join, posix } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { BUSINESS_AGENTS_ROOT, loadDemoAgents, type DemoAgent } from '@/lib/demo';
import { parseSkillsZip } from '@/lib/skills-zip';

const DIR = join(BUSINESS_AGENTS_ROOT, 'grants');

describe('政府補助與標案顧問', () => {
  let grants: DemoAgent;
  let files: Record<string, string>; // skill zip 裡的檔案（路徑 → 內容），和上架到平台的一樣

  beforeAll(async () => {
    grants = (await loadDemoAgents(BUSINESS_AGENTS_ROOT)).find((a) => a.slug === 'grants')!;
    files = Object.fromEntries(Object.entries(unzipSync(grants.skillsZip)).map(([p, b]) => [p, strFromU8(b)]));
  });

  it('每個 skill 的 description 寫明什麼情況用', () => {
    for (const s of parseSkillsZip(grants.skillsZip)) expect(s.description, s.name).toMatch(/時用|用：/);
  });

  // 2026-12-03 正式站驗收：設定訪談的「建議方向」與地方方案憑印象補了錯的額度與電話
  it('金額、期限、電話只能來自參考資料、MCP 或使用者文件，設定訪談不寫額度', () => {
    expect(grants.input.system_prompt).toContain('不能憑印象補');
    expect(files['grants-setup/SKILL.md']).toContain('不寫額度、比例、期限');
  });

  // 2026-12-03 修正後重跑：查不到額度時改用「通常約 50～100 萬」「通常 3～5 月受理」帶過，設定訪談仍用貸款舊名
  it('不用「通常」「約」補估計值，設定訪談用方案現行名稱', () => {
    expect(grants.input.system_prompt).toContain('也不能用「通常」「約」「一般」補估計值');
    expect(files['grants-setup/SKILL.md']).toContain('不是舊名「青年創業及啟動金貸款」');
  });

  // 2026-12-03 第三次重跑：prompt 規則擋不住，比對表的額度欄空著時模型仍在括號裡補估計值，改成資料表直接寫死、輸出表只准抄原文
  it('地方型 SBIR 在目錄裡不列額度，比對表的額度與受理期間只抄目錄原文', () => {
    const programs = files['grant-matching/references/programs.md'];
    expect(programs).toContain('依各縣市當年度須知（本表不列）');
    expect(programs).not.toContain('臺中');
    expect(programs).not.toMatch(/多數每年上半年受理/);
    expect(files['grant-matching/SKILL.md']).toContain('只能抄 `programs.md` 該列原文');
  });

  // Codex 複查 61e4562：設定訪談叫其他 skill 直接套「補助款 ≦ 自籌款 ≦ 實收資本額」，會漏掉 SBIR 的財務規劃證明例外
  it('設定訪談不直接套自籌款上限，改依方案查 eligibility 第四節', () => {
    const setup = files['grants-setup/SKILL.md'];
    expect(setup).not.toMatch(/直接算「補助款/);
    expect(setup).toContain('${CLAUDE_SKILL_DIR}/../grant-matching/references/eligibility.md');
  });

  it('skill 與 references 引用的檔案都在 zip 裡（含 ../ 跨 skill 引用）', () => {
    for (const [path, text] of Object.entries(files)) {
      const skill = path.split('/')[0];
      for (const [, rel] of text.matchAll(/\$\{CLAUDE_SKILL_DIR\}\/([\w./-]+)/g)) {
        expect(files, `${path} → ${rel}`).toHaveProperty([posix.normalize(`${skill}/${rel}`)]);
      }
    }
  });
});

describe('pcc_url.py（組政府電子採購網查詢網址，不連網）', () => {
  const run = (args: string[]) =>
    execFileSync(process.platform === 'win32' ? 'python' : 'python3', [join(DIR, 'skills', 'tender-search', 'scripts', 'pcc_url.py'), ...args], {
      encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  const query = (args: string[]) => Object.fromEntries(new URL(run(args)).searchParams);
  // 失敗時回傳錯誤訊息（不是 Python traceback），成功時回傳 null
  const error = (args: string[]): string | null => {
    try {
      run(args);
      return null;
    } catch (e) {
      return String((e as { stderr?: string }).stderr ?? e);
    }
  };

  it('招標：不給日期查現在能投標的；起訖都給才改查期間', () => {
    expect(query(['tender', '網站維護'])).toMatchObject({ tenderName: '網站維護', dateType: 'isNow' });
    expect(query(['tender', '印刷', '--start', '2026/11/01', '--end', '2026/11/30'])).toMatchObject({
      dateType: 'isDate', tenderStartDate: '2026/11/01', tenderEndDate: '2026/11/30',
    });
  });

  it('招標：只給一個日期、日期不存在、開始晚於結束都要報錯，不能默默改查現在的案子', () => {
    for (const args of [
      ['tender', '網站', '--start', '2026/11/01'],
      ['tender', '網站', '--start', '2026/02/30', '--end', '2026/03/01'],
      ['tender', '網站', '--start', '2026/12/01', '--end', '2026/11/01'],
    ]) {
      const msg = error(args);
      expect(msg, args.join(' ')).not.toBeNull();
      expect(msg, args.join(' ')).not.toMatch(/Traceback/);
    }
  });

  it('決標：日期必填、最多 186 天、日期格式錯誤給中文說明', () => {
    expect(query(['award', '--vendor', 'A&B 公司', '--start', '2026/06/05', '--end', '2026/12/02'])).toMatchObject({
      gottenVendorName: 'A&B 公司', awardAnnounceStartDate: '2026/06/05', awardAnnounceEndDate: '2026/12/02',
    });
    expect(error(['award', '網站'])).toMatch(/--start/);
    expect(error(['award', '網站', '--start', '2026/01/01', '--end', '2026/12/02'])).toMatch(/186/);
    const bad = error(['award', '網站', '--start', '2026-06-05', '--end', '2026/12/02']);
    expect(bad).toMatch(/YYYY\/MM\/DD/);
    expect(bad).not.toMatch(/Traceback/);
  });
});
