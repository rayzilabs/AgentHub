/**
 * 官方工具箱（docx／pptx／xlsx／pdf skill）需要的系統與語言套件。
 * 範本建置（scripts/e2b-templates.ts）直接以 root 執行這段；既有沙盒由 scripts/install-toolbox-deps.ts 用 sudo 補裝。
 * 可重複執行：apt、pip、npm 都是冪等的，fontconfig 檔每次覆寫。
 */
import { sleepSoon } from '@/lib/hosts';
import type { Machine, RuntimeHost } from '@/lib/hosts/types';
import { shellQuote } from '@/lib/project-runtime';

export const TOOLBOX_DEPS_SCRIPT = [
  'set -euo pipefail',
  'export DEBIAN_FRONTEND=noninteractive',
  // 上次補裝若中途被打斷（沙盒暫停），先把裝到一半的套件設定完，重跑才不會卡在 dpkg was interrupted
  'dpkg --configure -a',
  'apt-get -o DPkg::Lock::Timeout=120 update',
  // fonts-arphic-uming：reportlab 只能內嵌 TrueType，Noto CJK 是 CFF（OTF/TTC）不能用，中文 PDF 靠這套
  // zip：docx／pptx 編輯既有檔案後用 zip -XrDy 重新打包
  'apt-get -o DPkg::Lock::Timeout=120 install -y --no-install-recommends libreoffice-writer libreoffice-calc libreoffice-impress pandoc poppler-utils qpdf fonts-noto-cjk fonts-arphic-uming zip',
  'rm -rf /var/lib/apt/lists/*',
  // 基底的 python3 在 /usr/local，以它的 pip 全域安裝，所有帳號都 import 得到
  'python3 -m pip install python-docx python-pptx openpyxl pypdf pdfplumber pypdfium2 reportlab pdf2image markitdown Pillow defusedxml lxml',
  // 範本的 node 在 /usr/local，全域套件在 /usr/local/lib/node_modules（沙盒以 NODE_PATH 指向這裡）
  'npm install -g --no-audit --no-fund docx pptxgenjs react react-dom react-icons sharp',
  // Word／PowerPoint 檔常指定微軟正黑體，沙盒沒有這套字型：對應到 Noto Sans CJK TC，轉 PDF 時才不會變方塊。
  // UMing 只給 reportlab 用檔案路徑載入，對 fontconfig 隱藏，否則 LibreOffice 遇到沒指定中文字型的文字會挑 UMing CN（簡體字形）。
  // 沒指定中文字型時 LibreOffice 從 serif 字族找字，偏向 Noto Serif CJK TC（跟台灣 Word 預設新細明體一樣是明體）；
  // 這兩個 alias 不綁定，英文的 serif／sans-serif 仍是 DejaVu
  'mkdir -p /etc/fonts/conf.d',
  "cat > /etc/fonts/conf.d/65-agenthub-cjk.conf <<'FONTCONF'",
  '<?xml version="1.0"?>',
  '<!DOCTYPE fontconfig SYSTEM "fonts.dtd">',
  '<fontconfig>',
  '  <alias binding="same"><family>Microsoft JhengHei</family><prefer><family>Noto Sans CJK TC</family></prefer></alias>',
  '  <alias binding="same"><family>微軟正黑體</family><prefer><family>Noto Sans CJK TC</family></prefer></alias>',
  '  <selectfont><rejectfont><glob>/usr/share/fonts/truetype/arphic/*</glob></rejectfont></selectfont>',
  '  <alias><family>serif</family><prefer><family>Noto Serif CJK TC</family></prefer></alias>',
  '  <alias><family>sans-serif</family><prefer><family>Noto Sans CJK TC</family></prefer></alias>',
  '</fontconfig>',
  'FONTCONF',
  'fc-cache -f',
].join('\n');

const PDF_FONTS_EMBEDDED = (font: string) =>
  `pdffonts "$d/t.pdf" | tee /dev/stderr | awk 'NR>2 && $1 ~ /${font}/ && $(NF-4)=="yes" {ok=1} END{exit !ok}'`;

/** [標籤, 指令]：以顧問（一般）帳號跑，每條都自給自足（node 要自己帶 NODE_PATH，沙盒平常由 runtime 帶） */
export const TOOLBOX_DEPS_CHECKS: [string, string][] = [
  ['soffice', 'soffice --version'],
  ['pandoc', 'pandoc --version | head -1'],
  ['pdftoppm', 'pdftoppm -v 2>&1 | head -1'],
  ['qpdf', 'qpdf --version | head -1'],
  ['zip', 'zip -v | head -2'],
  ['微軟正黑體對應到 Noto Sans CJK TC', 'fc-match "Microsoft JhengHei" | tee /dev/stderr | grep -q "Noto Sans CJK TC"'],
  ['UMing 對 fontconfig 隱藏', '! fc-list | grep -i uming'],
  ['英文的 serif 仍是 DejaVu', 'fc-match serif | tee /dev/stderr | grep -q "DejaVu Serif"'],
  [
    'python 套件',
    'python3 -c "import docx, pptx, openpyxl, pypdf, pdfplumber, pypdfium2, reportlab, pdf2image, markitdown, PIL, defusedxml, lxml"',
  ],
  [
    'node 套件',
    `NODE_PATH=/usr/local/lib/node_modules node -e "require('docx');require('pptxgenjs');require('react');require('react-dom/server');require('react-icons/fa');require('sharp')"`,
  ],
  [
    'reportlab 內嵌 UMing TW 產生中文 PDF',
    [
      'd=$(mktemp -d)',
      // uming.ttc 的子字型：0 CN、1 HK、2 TW、3 TW MBE
      `python3 -c 'from reportlab.pdfbase import pdfmetrics; from reportlab.pdfbase.ttfonts import TTFont; from reportlab.pdfgen import canvas; pdfmetrics.registerFont(TTFont("UMing", "/usr/share/fonts/truetype/arphic/uming.ttc", subfontIndex=2)); import sys; c = canvas.Canvas(sys.argv[1] + "/t.pdf"); c.setFont("UMing", 14); c.drawString(72, 720, "繁體中文測試：報價單"); c.save()' "$d"`,
      PDF_FONTS_EMBEDDED('UMingTW'),
    ].join(' && '),
  ],
  [
    'LibreOffice 轉指定微軟正黑體的中文 docx 成 PDF（內嵌 Noto Sans CJK）',
    [
      'd=$(mktemp -d)',
      `python3 -c 'import docx, sys; from docx.oxml.ns import qn; p = docx.Document(); r = p.add_paragraph().add_run("繁體中文測試：報價單"); r._element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:eastAsia"), "Microsoft JhengHei"); p.save(sys.argv[1] + "/t.docx")' "$d"`,
      'timeout 180 soffice --headless --convert-to pdf --outdir "$d" "$d/t.docx"',
      PDF_FONTS_EMBEDDED('.*NotoSansCJK'),
    ].join(' && '),
  ],
  [
    'LibreOffice 轉沒指定中文字型的 docx 成 PDF（內嵌 Noto Serif CJK）',
    [
      'd=$(mktemp -d)',
      `python3 -c 'import docx, sys; p = docx.Document(); p.add_paragraph("繁體中文測試：報價單"); p.save(sys.argv[1] + "/t.docx")' "$d"`,
      'timeout 180 soffice --headless --convert-to pdf --outdir "$d" "$d/t.docx"',
      PDF_FONTS_EMBEDDED('.*NotoSerifCJK'),
    ].join(' && '),
  ],
];

/** 補裝指令本身最多跑多久 */
export const TOOLBOX_DEPS_EXEC_TIMEOUT_MS = 900_000;
/** 補裝前把沙盒存活時間拉長到多久（要比指令逾時長） */
export const TOOLBOX_DEPS_ALIVE_MS = 20 * 60_000;

/**
 * 既有沙盒補裝（scripts/install-toolbox-deps.ts 逐台呼叫）。E2B 連線只給沙盒 5 分鐘存活時間，指令的逾時不會延長它，
 * 補裝跑超過 5 分鐘沙盒就會被暫停、dpkg 停在一半，所以先喚醒再拉長存活時間。
 * 原本暫停的（沒人在用）不論成敗都讓它很快再睡，免得同時醒著的台數撞到 E2B 的上限；醒著的不動。
 */
export async function installToolboxDeps(host: RuntimeHost, m: Machine): Promise<void> {
  const wasPaused = (await host.status(m)) === 'paused';
  try {
    await host.exec(m, 'true');
    const live = await host.extend(m, TOOLBOX_DEPS_ALIVE_MS);
    if (live !== 'running') throw new Error(`喚醒後沙盒狀態是 ${live}，無法延長存活時間`);
    await host.exec(m, `sudo -n bash -c ${shellQuote(TOOLBOX_DEPS_SCRIPT)}`, { timeoutMs: TOOLBOX_DEPS_EXEC_TIMEOUT_MS });
  } finally {
    if (wasPaused) await sleepSoon(host, m);
  }
}
