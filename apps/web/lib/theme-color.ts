/** 狀態列（meta theme-color）的顏色，和 globals.css 的 --color-paper 淺色／深色值一致 */
export const THEME_COLORS = { light: '#f5f5f7', dark: '#000000' } as const;

export function setThemeColor(theme: keyof typeof THEME_COLORS): void {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme]);
}

/** 放在 <head> 的 inline script：在畫面出來前套用上次選的模式（含狀態列顏色），避免重新整理時先閃一下淺色 */
export const themeBootScript = `try{if(localStorage.getItem('theme')==='dark'){document.documentElement.dataset.theme='dark';var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute('content','${THEME_COLORS.dark}')}}catch(e){}`;
