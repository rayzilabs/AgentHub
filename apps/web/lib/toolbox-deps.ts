/**
 * 官方工具箱（docx／pptx／xlsx／pdf skill）需要的系統與語言套件。
 * 範本建置（scripts/e2b-templates.ts）直接以 root 執行這段；既有沙盒由 scripts/install-toolbox-deps.ts 用 sudo 補裝。
 * 可重複執行：apt、pip、npm 都是冪等的，fontconfig 檔每次覆寫。
 */
export const TOOLBOX_DEPS_SCRIPT = [
  'set -euo pipefail',
  'export DEBIAN_FRONTEND=noninteractive',
  'apt-get update',
  // fonts-arphic-uming：reportlab 只能內嵌 TrueType，Noto CJK 是 CFF（OTF/TTC）不能用，中文 PDF 靠這套
  'apt-get install -y --no-install-recommends libreoffice-writer libreoffice-calc libreoffice-impress pandoc poppler-utils qpdf fonts-noto-cjk fonts-arphic-uming',
  'rm -rf /var/lib/apt/lists/*',
  // 基底的 python3 在 /usr/local，以它的 pip 全域安裝，所有帳號都 import 得到
  'python3 -m pip install python-docx python-pptx openpyxl pypdf pdfplumber pypdfium2 reportlab pdf2image markitdown Pillow defusedxml lxml',
  // 範本的 node 在 /usr/local，全域套件在 /usr/local/lib/node_modules（沙盒以 NODE_PATH 指向這裡）
  'npm install -g --no-audit --no-fund docx pptxgenjs react react-dom react-icons sharp',
  // Word／PowerPoint 檔常指定微軟正黑體，沙盒沒有這套字型：對應到 Noto Sans CJK TC，轉 PDF 時才不會變方塊
  'mkdir -p /etc/fonts/conf.d',
  "cat > /etc/fonts/conf.d/65-agenthub-jhenghei.conf <<'FONTCONF'",
  '<?xml version="1.0"?>',
  '<!DOCTYPE fontconfig SYSTEM "fonts.dtd">',
  '<fontconfig>',
  '  <alias binding="same"><family>Microsoft JhengHei</family><prefer><family>Noto Sans CJK TC</family></prefer></alias>',
  '  <alias binding="same"><family>微軟正黑體</family><prefer><family>Noto Sans CJK TC</family></prefer></alias>',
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
  ['微軟正黑體對應到 Noto Sans CJK', 'fc-match "Microsoft JhengHei" | tee /dev/stderr | grep -q "Noto Sans CJK"'],
  [
    'python 套件',
    'python3 -c "import docx, pptx, openpyxl, pypdf, pdfplumber, pypdfium2, reportlab, pdf2image, markitdown, PIL, defusedxml, lxml"',
  ],
  [
    'node 套件',
    `NODE_PATH=/usr/local/lib/node_modules node -e "require('docx');require('pptxgenjs');require('react');require('react-dom/server');require('react-icons/fa');require('sharp')"`,
  ],
  [
    'reportlab 內嵌 uming 產生中文 PDF',
    [
      'd=$(mktemp -d)',
      'fc-list :lang=zh-tw file family index | grep -i uming',
      `python3 -c 'from reportlab.pdfbase import pdfmetrics; from reportlab.pdfbase.ttfonts import TTFont; from reportlab.pdfgen import canvas; pdfmetrics.registerFont(TTFont("UMing", "/usr/share/fonts/truetype/arphic/uming.ttc", subfontIndex=0)); import sys; c = canvas.Canvas(sys.argv[1] + "/t.pdf"); c.setFont("UMing", 14); c.drawString(72, 720, "繁體中文測試：報價單"); c.save()' "$d"`,
      PDF_FONTS_EMBEDDED('[Uu][Mm]ing'),
    ].join(' && '),
  ],
  [
    'LibreOffice 轉中文 docx 成 PDF（內嵌 Noto Sans CJK）',
    [
      'd=$(mktemp -d)',
      `python3 -c 'import docx, sys; p = docx.Document(); p.add_paragraph("繁體中文測試：報價單"); p.save(sys.argv[1] + "/t.docx")' "$d"`,
      'timeout 180 soffice --headless --convert-to pdf --outdir "$d" "$d/t.docx"',
      PDF_FONTS_EMBEDDED('.*Noto.*CJK'),
    ].join(' && '),
  ],
];
