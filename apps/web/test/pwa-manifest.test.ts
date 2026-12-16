import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import manifest from '@/app/manifest';
import { setThemeColor, THEME_COLORS, themeBootScript } from '@/lib/theme-color';
import { config } from '@/proxy';

describe('manifest', () => {
  it('加到主畫面後名稱是 AgentHub、全螢幕開啟', () => {
    const m = manifest();
    expect(m).toMatchObject({
      name: 'AgentHub',
      short_name: 'AgentHub',
      start_url: '/',
      display: 'standalone',
      lang: 'zh-Hant-TW',
      background_color: THEME_COLORS.light,
      theme_color: THEME_COLORS.light,
    });
  });

  it('圖示有一般 192、512 與 Android 自適應 512，檔案都存在', () => {
    const { icons } = manifest();
    expect(icons).toEqual([
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ]);
    for (const icon of icons ?? []) {
      expect(existsSync(fileURLToPath(new URL(`../public${icon.src}`, import.meta.url))), icon.src).toBe(true);
    }
  });
});

/** 最小的 document 替身：只有 boot script 與 setThemeColor 會用到的部分 */
function fakeDocument() {
  type Meta = { name: string; content: string };
  const metas: Meta[] = [];
  return {
    metas,
    documentElement: { dataset: {} as Record<string, string> },
    head: { appendChild: (m: Meta) => void metas.push(m) },
    createElement: () => ({ name: '', content: '' }),
    querySelector: (sel: string) => (sel === 'meta[name="theme-color"]' ? metas.find((m) => m.name === 'theme-color') ?? null : null),
  };
}
const runBoot = (doc: ReturnType<typeof fakeDocument>, getItem: () => string | null) =>
  new Function('document', 'localStorage', themeBootScript)(doc, { getItem });

describe('狀態列顏色', () => {
  // theme-color 由 boot script 自己建立，Next 不輸出：Next 管的 meta 換頁時會被換回淺色
  it('layout 不讓 Next 輸出 theme-color', () => {
    const layout = readFileSync(fileURLToPath(new URL('../app/layout.tsx', import.meta.url)), 'utf8');
    expect(layout).not.toMatch(/themeColor\s*:/);
  });

  it('選了深色：開頁就套深色，並建立深色的 theme-color', () => {
    const doc = fakeDocument();
    runBoot(doc, () => 'dark');
    expect(doc.documentElement.dataset.theme).toBe('dark');
    expect(doc.metas).toEqual([{ name: 'theme-color', content: THEME_COLORS.dark }]);
  });

  it('沒選或選淺色：建立淺色的 theme-color', () => {
    const doc = fakeDocument();
    runBoot(doc, () => null);
    expect(doc.documentElement.dataset.theme).toBeUndefined();
    expect(doc.metas).toEqual([{ name: 'theme-color', content: THEME_COLORS.light }]);
  });

  it('localStorage 讀不到（無痕、被封鎖）仍建立淺色的 theme-color', () => {
    const doc = fakeDocument();
    runBoot(doc, () => { throw new Error('blocked'); });
    expect(doc.metas).toEqual([{ name: 'theme-color', content: THEME_COLORS.light }]);
  });

  it('setThemeColor 更新既有的 meta，不重複建立；沒有時補建', () => {
    const doc = fakeDocument();
    vi.stubGlobal('document', doc);
    try {
      setThemeColor('dark');
      expect(doc.metas).toEqual([{ name: 'theme-color', content: THEME_COLORS.dark }]);
      setThemeColor('light');
      expect(doc.metas).toEqual([{ name: 'theme-color', content: THEME_COLORS.light }]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('proxy matcher', () => {
  // 瀏覽器抓 manifest 與圖示不帶登入 cookie，不能經過登入檢查
  const matches = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);

  it('manifest 與圖示不經過 proxy', () => {
    for (const path of ['/manifest.webmanifest', '/favicon.ico', '/apple-icon.png', '/icon.svg', '/icons/icon-192.png']) {
      expect(matches(path), path).toBe(false);
    }
  });

  it('一般頁面仍經過 proxy', () => {
    expect(matches('/projects/abc')).toBe(true);
  });
});
