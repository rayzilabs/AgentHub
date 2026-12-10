import { describe, expect, it } from 'vitest';
import { domainLabel, domainTabs, filterByDomain, parseDomainParam } from '@/lib/domains';

const list = [{ domain: 'finance' }, { domain: 'finance' }, { domain: 'business' }, { domain: '' }];

describe('顧問大類', () => {
  it('parseDomainParam 只認代號與 other，其他都當全部', () => {
    expect(parseDomainParam('finance')).toBe('finance');
    expect(parseDomainParam('other')).toBe('other');
    for (const v of [undefined, '', 'Finance', '金融', ['finance', 'business']]) expect(parseDomainParam(v)).toBeNull();
  });

  it('filterByDomain', () => {
    expect(filterByDomain(list, null)).toHaveLength(4);
    expect(filterByDomain(list, 'finance')).toHaveLength(2);
    expect(filterByDomain(list, 'other')).toEqual([{ domain: '' }]);
  });

  it('domainTabs 列出全部與各類人數，沒有未分類就不列其他', () => {
    expect(domainTabs(list)).toEqual([
      { filter: null, label: '全部', count: 4 }, { filter: 'finance', label: '金融', count: 2 },
      { filter: 'business', label: '企業營運', count: 1 }, { filter: 'other', label: '其他', count: 1 },
    ]);
    expect(domainTabs([{ domain: 'finance' }]).map((t) => t.label)).toEqual(['全部', '金融', '企業營運']);
  });

  it('domainLabel', () => {
    expect(domainLabel('business')).toBe('企業營運');
    expect(domainLabel('')).toBeNull();
    expect(domainLabel('Finance')).toBeNull();
  });
});
