// 顧問大類的固定清單；代號存在 agent_templates.domain（資料庫 check 也限定這幾個），空字串＝未選
export const DOMAINS = [
  { id: 'finance', label: '金融' },
  { id: 'business', label: '企業營運' },
] as const;

export type DomainId = (typeof DOMAINS)[number]['id'];
/** null＝全部；other＝沒選大類的 */
export type DomainFilter = DomainId | 'other' | null;

const isDomainId = (v: string): v is DomainId => DOMAINS.some((d) => d.id === v);

export function domainLabel(id: string): string | null {
  return DOMAINS.find((d) => d.id === id)?.label ?? null;
}

/** 首頁的 ?domain= 參數；不認得的值（含重複參數）一律當全部 */
export function parseDomainParam(v: string | string[] | undefined): DomainFilter {
  if (typeof v !== 'string') return null;
  if (v === 'other') return 'other';
  return isDomainId(v) ? v : null;
}

export function filterByDomain<T extends { domain: string }>(list: T[], f: DomainFilter): T[] {
  if (f === null) return list;
  if (f === 'other') return list.filter((t) => !isDomainId(t.domain));
  return list.filter((t) => t.domain === f);
}

/** 首頁篩選按鈕：全部、各大類（0 位也列）、其他（0 位就不列） */
export function domainTabs(list: { domain: string }[]): { filter: DomainFilter; label: string; count: number }[] {
  const tabs: { filter: DomainFilter; label: string; count: number }[] = [
    { filter: null, label: '全部', count: list.length },
    ...DOMAINS.map((d) => ({ filter: d.id, label: d.label, count: filterByDomain(list, d.id).length })),
  ];
  const other = filterByDomain(list, 'other').length;
  if (other > 0) tabs.push({ filter: 'other', label: '其他', count: other });
  return tabs;
}
