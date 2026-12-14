import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BackLink } from '@/components/back-link';

describe('BackLink', () => {
  it('固定連到上一層，從分享連結直接進來也能回去', () => {
    const html = renderToStaticMarkup(createElement(BackLink, { href: '/projects', label: '我的專案' }));
    expect(html).toContain('href="/projects"');
    expect(html).toContain('我的專案');
    expect(html).toContain('aria-label="回到我的專案"');
  });
});
