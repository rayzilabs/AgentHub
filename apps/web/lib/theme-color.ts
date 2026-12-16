/** 狀態列（meta theme-color）的顏色，和 globals.css 的 --color-paper 淺色／深色值一致 */
export const THEME_COLORS = { light: '#f5f5f7', dark: '#000000' } as const;

// theme-color 這個 meta 由下面的 boot script 建立、setThemeColor 維護，不交給 Next 的 viewport.themeColor：
// Next 管的 meta 每次換頁都會重新渲染成伺服器端的淺色，切到深色後一換頁狀態列就變回淺色。

export function setThemeColor(theme: keyof typeof THEME_COLORS): void {
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content = THEME_COLORS[theme];
}

/** 放在 <head> 的 inline script：在畫面出來前套用上次選的模式並建立狀態列顏色，避免重新整理時先閃一下淺色 */
export const themeBootScript = `(function(){var d=false;try{d=localStorage.getItem('theme')==='dark'}catch(e){}if(d)document.documentElement.dataset.theme='dark';var m=document.createElement('meta');m.name='theme-color';m.content=d?'${THEME_COLORS.dark}':'${THEME_COLORS.light}';document.head.appendChild(m)})()`;
