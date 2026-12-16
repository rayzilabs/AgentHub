import { describe, expect, it } from 'vitest';
import type { Machine } from '@/lib/hosts/types';
import { shellQuote } from '@/lib/project-runtime';
import { installToolboxDeps, TOOLBOX_DEPS_CHECKS, TOOLBOX_DEPS_SCRIPT } from '@/lib/toolbox-deps';
import { fakeRuntimeHost } from './helpers';

describe('TOOLBOX_DEPS_SCRIPT', () => {
  it('以 set -euo pipefail 開頭，且不用 sudo（範本建置本來就是 root）', () => {
    expect(TOOLBOX_DEPS_SCRIPT.startsWith('set -euo pipefail')).toBe(true);
    expect(TOOLBOX_DEPS_SCRIPT).not.toMatch(/\bsudo\b/);
  });

  it('apt 套件齊全且不裝建議套件', () => {
    const line = TOOLBOX_DEPS_SCRIPT.split('\n').find((l) => l.startsWith('apt-get') && l.includes(' install '))!;
    expect(line).toContain('--no-install-recommends');
    for (const p of ['libreoffice-writer', 'libreoffice-calc', 'libreoffice-impress', 'pandoc', 'poppler-utils', 'qpdf', 'fonts-noto-cjk', 'fonts-arphic-uming', 'zip']) {
      expect(line).toMatch(new RegExp(`\\b${p}\\b`));
    }
  });

  it('先收拾上次中斷的 dpkg，apt 遇到鎖會等而不是直接失敗', () => {
    const lines = TOOLBOX_DEPS_SCRIPT.split('\n');
    const configure = lines.indexOf('dpkg --configure -a');
    expect(configure).toBeGreaterThan(0);
    const apt = lines.filter((l) => l.startsWith('apt-get'));
    expect(apt).toHaveLength(2);
    for (const l of apt) {
      expect(l).toContain('-o DPkg::Lock::Timeout=120');
      expect(lines.indexOf(l)).toBeGreaterThan(configure);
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

  it('UMing 對 fontconfig 隱藏，沒指定中文字型時偏向台灣字形的 Noto', () => {
    expect(TOOLBOX_DEPS_SCRIPT).toContain('<rejectfont><glob>/usr/share/fonts/truetype/arphic/*</glob></rejectfont>');
    expect(TOOLBOX_DEPS_SCRIPT).toContain('<alias><family>serif</family><prefer><family>Noto Serif CJK TC</family></prefer></alias>');
  });

  it('不含 tesseract', () => {
    expect(TOOLBOX_DEPS_SCRIPT.toLowerCase()).not.toContain('tesseract');
  });
});

describe('TOOLBOX_DEPS_CHECKS', () => {
  const all = TOOLBOX_DEPS_CHECKS.map(([, c]) => c).join('\n');
  it('涵蓋執行檔、字型對應、python／node 匯入與中文 PDF／LibreOffice 轉檔', () => {
    for (const s of ['soffice --version', 'pandoc --version', 'pdftoppm -v', 'qpdf --version', 'zip -v', 'Microsoft JhengHei', 'Noto Sans CJK', "require('docx')", 'uming.ttc', 'subfontIndex=2', 'UMingTW', 'pdffonts', '--convert-to pdf', 'NotoSansCJK', 'NotoSerifCJK', 'fc-list']) {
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

describe('installToolboxDeps', () => {
  const m: Machine = { host: 'e2b', name: 'sbx-1', url: 'https://8080-sbx-1.e2b.app', token: 'tok' };
  const install = `sudo -n bash -c ${shellQuote(TOOLBOX_DEPS_SCRIPT)}`;

  it('先喚醒、把存活時間拉到 20 分鐘，再以 15 分鐘逾時補裝；原本暫停的裝完讓它 15 秒後暫停', async () => {
    const host = fakeRuntimeHost('e2b');
    host.status.mockResolvedValue('paused');
    await installToolboxDeps(host, m);
    expect(host.exec.mock.calls).toEqual([[m, 'true'], [m, install, { timeoutMs: 900_000 }]]);
    expect(host.extend.mock.calls).toEqual([[m, 20 * 60_000], [m, 15_000]]);
    const order = (fn: { mock: { invocationCallOrder: number[] } }, i: number) => fn.mock.invocationCallOrder[i];
    expect(order(host.exec, 0)).toBeLessThan(order(host.extend, 0));
    expect(order(host.extend, 0)).toBeLessThan(order(host.exec, 1));
    expect(order(host.exec, 1)).toBeLessThan(order(host.extend, 1));
  });

  it('補裝失敗時原本暫停的也會讓它暫停，錯誤照樣丟出', async () => {
    const host = fakeRuntimeHost('e2b');
    host.status.mockResolvedValue('paused');
    host.exec.mockImplementation(async (_m: Machine, script: string) => {
      if (script === 'true') return '';
      throw new Error('apt 失敗');
    });
    await expect(installToolboxDeps(host, m)).rejects.toThrow('apt 失敗');
    expect(host.extend.mock.calls.at(-1)).toEqual([m, 15_000]);
  });

  it('原本醒著的不縮短（可能有人正在對話）', async () => {
    const host = fakeRuntimeHost('e2b');
    await installToolboxDeps(host, m);
    expect(host.extend.mock.calls).toEqual([[m, 20 * 60_000]]);
  });

  it('延長不成功（喚醒後又不在了）就不補裝', async () => {
    const host = fakeRuntimeHost('e2b');
    host.status.mockResolvedValue('paused');
    host.extend.mockResolvedValueOnce('gone');
    await expect(installToolboxDeps(host, m)).rejects.toThrow('gone');
    expect(host.exec.mock.calls).toEqual([[m, 'true']]);
  });
});
