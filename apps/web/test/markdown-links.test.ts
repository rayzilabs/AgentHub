import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { isExternalHref, Markdown } from '@/components/markdown';

const render = (text: string) => renderToStaticMarkup(createElement(Markdown, { text }));
const anchor = (html: string, href: string) => html.match(new RegExp(`<a[^>]*href="${href}"[^>]*>`))?.[0] ?? '';

describe('isExternalHref', () => {
  it('http(s) 網址算站外', () => {
    expect(isExternalHref('https://mops.twse.com.tw')).toBe(true);
    expect(isExternalHref('HTTP://x.com')).toBe(true);
  });

  it('站內路徑、錨點、mailto、沒有網址都不算', () => {
    for (const href of ['/projects', '#a', 'mailto:a@b.c', undefined]) expect(isExternalHref(href), String(href)).toBe(false);
  });
});

describe('Markdown 連結', () => {
  it('站外連結另開，看完切回來對話還在', () => {
    const a = anchor(render('[外](https://x.com)'), 'https://x.com');
    expect(a).toContain('target="_blank"');
    expect(a).toContain('rel="noopener noreferrer"');
  });

  it('站內連結與錨點留在原頁', () => {
    const html = render('[內](/projects) [錨](#a)');
    expect(anchor(html, '/projects')).not.toContain('target=');
    expect(anchor(html, '#a')).not.toContain('target=');
  });
});

describe('Markdown 表格', () => {
  it('表格外框帶 table-scroll，可橫滑時有提示', () => {
    expect(render('| a | b |\n| --- | --- |\n| 1 | 2 |')).toMatch(/<div class="[^"]*table-scroll[^"]*"><table/);
  });
});
