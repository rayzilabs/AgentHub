import { describe, expect, it } from 'vitest';
import { TOOLBOX_DEPS_CHECKS, TOOLBOX_DEPS_SCRIPT } from '@/lib/toolbox-deps';

describe('TOOLBOX_DEPS_SCRIPT', () => {
  it('以 set -euo pipefail 開頭，且不用 sudo（範本建置本來就是 root）', () => {
    expect(TOOLBOX_DEPS_SCRIPT.startsWith('set -euo pipefail')).toBe(true);
    expect(TOOLBOX_DEPS_SCRIPT).not.toMatch(/\bsudo\b/);
  });

  it('apt 套件齊全且不裝建議套件', () => {
    const line = TOOLBOX_DEPS_SCRIPT.split('\n').find((l) => l.includes('apt-get install'))!;
    expect(line).toContain('--no-install-recommends');
    for (const p of ['libreoffice-writer', 'libreoffice-calc', 'libreoffice-impress', 'pandoc', 'poppler-utils', 'qpdf', 'fonts-noto-cjk', 'fonts-arphic-uming']) {
      expect(line).toMatch(new RegExp(`\\b${p}\\b`));
    }
  });

  it('pip 與 npm 全域套件齊全', () => {
    const pip = TOOLBOX_DEPS_SCRIPT.split('\n').find((l) => l.includes('pip install'))!;
    for (const p of ['python-docx', 'python-pptx', 'openpyxl', 'pypdf', 'pdfplumber', 'pypdfium2', 'reportlab', 'pdf2image', 'markitdown', 'Pillow', 'defusedxml', 'lxml']) {
      expect(pip).toMatch(new RegExp(`(^|\\s)${p}(\\s|$)`));
    }
    const npm = TOOLBOX_DEPS_SCRIPT.split('\n').find((l) => l.includes('npm install'))!;
    expect(npm).toMatch(/-g\b/);
    for (const p of ['docx', 'pptxgenjs', 'react', 'react-dom', 'react-icons', 'sharp']) {
      expect(npm).toMatch(new RegExp(`(^|\\s)${p}(\\s|$)`));
    }
  });

  it('寫入 fontconfig 把微軟正黑體對應到 Noto Sans CJK TC 並重建字型快取', () => {
    expect(TOOLBOX_DEPS_SCRIPT).toContain('Microsoft JhengHei');
    expect(TOOLBOX_DEPS_SCRIPT).toContain('微軟正黑體');
    expect(TOOLBOX_DEPS_SCRIPT).toContain('Noto Sans CJK TC');
    expect(TOOLBOX_DEPS_SCRIPT).toContain('fc-cache');
  });

  it('不含 tesseract', () => {
    expect(TOOLBOX_DEPS_SCRIPT.toLowerCase()).not.toContain('tesseract');
  });
});

describe('TOOLBOX_DEPS_CHECKS', () => {
  const all = TOOLBOX_DEPS_CHECKS.map(([, c]) => c).join('\n');
  it('涵蓋執行檔、字型對應、python／node 匯入與中文 PDF／LibreOffice 轉檔', () => {
    for (const s of ['soffice --version', 'pandoc --version', 'pdftoppm -v', 'qpdf --version', 'Microsoft JhengHei', 'Noto Sans CJK', "require('docx')", 'uming.ttc', 'pdffonts', '--convert-to pdf', 'fc-list']) {
      expect(all).toContain(s);
    }
  });
  it('每項都有標籤與指令', () => {
    for (const [label, cmd] of TOOLBOX_DEPS_CHECKS) {
      expect(label).toBeTruthy();
      expect(cmd).toBeTruthy();
    }
  });
});
