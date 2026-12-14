import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import manifest from '@/app/manifest';
import { THEME_COLORS, themeBootScript } from '@/lib/theme-color';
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

describe('狀態列顏色', () => {
  it('開頁時若選了深色，inline script 會把 theme-color 改成深色', () => {
    expect(themeBootScript).toContain('theme-color');
    expect(themeBootScript).toContain(THEME_COLORS.dark);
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
