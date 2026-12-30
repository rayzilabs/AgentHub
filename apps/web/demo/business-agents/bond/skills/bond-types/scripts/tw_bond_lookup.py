#!/usr/bin/env python3
"""查櫃買中心 OpenAPI 的債券發行資料（公債、金融債券、普通公司債）。只用 Python 標準函式庫。

用代號（--code）或發行人／簡稱（--name）查。不給 --file 時連櫃買 OpenAPI 抓當天的資料：
  公債     https://www.tpex.org.tw/openapi/v1/bond_ISSBD1_data
  金融債券 https://www.tpex.org.tw/openapi/v1/bond_ISSBD3_data
  普通公司債 https://www.tpex.org.tw/openapi/v1/bond_ISSBD4_data
櫃買 OpenAPI 只公布欄位名稱，沒有公布代碼表，所以代碼欄位原樣列出，不自行解讀。
"""
from __future__ import annotations

import argparse
import http.client
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

API = 'https://www.tpex.org.tw/openapi/v1/bond_ISSBD{n}_data'
SWAGGER = 'https://www.tpex.org.tw/openapi/'
CATEGORIES = {'1': '公債', '3': '金融債券', '4': '普通公司債'}
CODE_FIELDS = {'計付息方式': 'InterestBasis', '計息次數': 'CouponFrequency', '付息次數': 'PaidFrequency',
               '有無擔保': 'Guaranteed', '還本FLAG': 'PrincipalRepayment', '上市櫃否': 'ListingStatus', '幣別': 'Currency'}
MAX_RESULTS = 20


def iso(s: str) -> str | None:
    s = (s or '').strip()
    return f'{s[:4]}-{s[4:6]}-{s[6:8]}' if len(s) == 8 and s.isdigit() else (s or None)


def num(s: str) -> float | int | None:
    try:
        v = float(s)
    except (TypeError, ValueError):
        return None
    return int(v) if v.is_integer() else v


def bond_rows(data, source: str) -> list[dict]:
    if not isinstance(data, list) or not all(isinstance(r, dict) for r in data):
        raise RuntimeError(f'櫃買 OpenAPI 回傳的格式不是債券清單（{source}），可能在維護。請稍後再試，或請使用者到櫃買中心債券專區查詢')
    return data


def fetch(url: str) -> list[dict]:
    req = urllib.request.Request(url, headers={'User-Agent': 'agenthub-bond-advisor/1.0'})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read()
    except (OSError, http.client.HTTPException) as e:
        raise RuntimeError(f'連不上櫃買 OpenAPI（{url}），或下載不完整：{e}。請稍後再試，或請使用者到櫃買中心債券專區查詢') from e
    try:
        data = json.loads(raw.decode('utf-8'))
    except ValueError as e:
        raise RuntimeError(f'櫃買 OpenAPI 回傳的格式不是債券清單（{url}），可能在維護。請稍後再試，或請使用者到櫃買中心債券專區查詢') from e
    return bond_rows(data, url)


def fetch_all(category: str | None) -> tuple[list[dict], list[str]]:
    sources = [API.format(n=n) for n, name in CATEGORIES.items() if not category or category == name]
    # 三類各約 0.2～2 MB，同時抓
    with ThreadPoolExecutor(len(sources)) as pool:
        return [row for part in pool.map(fetch, sources) for row in part], sources


def text(r: dict, key: str) -> str:
    return (r.get(key) or '').strip()


def matured(r: dict, day: str) -> bool:
    return (r.get('MaturityDate') or '9') <= day


def describe(r: dict, today: str) -> dict:
    rating = text(r, 'BondRating')
    repayment = text(r, 'PrincipalRepaymentDescription')
    warnings = []
    if repayment:
        warnings.append(f'分次還本（{repayment}）：不能用到期一次還本的公式試算殖利率與百元價')
    if r.get('CouponFrequency') != '1' or r.get('PaidFrequency') != '1':
        warnings.append('計息或付息次數代碼不是 1，實際付息方式以公開說明書為準，試算前先確認')
    if matured(r, today):
        warnings.append('已到期')
    # 賣回權欄位（PutOptionDate／PutOptionPrice）幾乎每筆都填了到期日與 0，不能當成有賣回權，所以不輸出
    return {
        'bond_code': r.get('BondCode'),
        'short_name': r.get('ShortName'),
        'issuer': r.get('IssuerName'),
        'category': CATEGORIES.get(r.get('BondType', ''), f"其他（債券種類代碼 {r.get('BondType')}）"),
        'coupon_rate_pct': num(r.get('CouponRate')),
        'issue_date': iso(r.get('IssueDate')),
        'maturity_date': iso(r.get('MaturityDate')),
        'issue_amount': num(r.get('IssueAmount')),
        'outstanding_amount': num(r.get('OutstandingAmount')),
        'rating': rating or '櫃買資料未列評等',
        'rating_agency': text(r, 'BondRatingAgency') or None,
        'issuer_rating': ' '.join(x for x in [text(r, 'IssuerRatingAgency'), text(r, 'IssuerRating')] if x) or None,
        'guarantee_description': text(r, 'GuaranteeDescription') or None,
        'principal_repayment': repayment or None,
        'raw_codes': {k: r.get(v) for k, v in CODE_FIELDS.items()},
        'warnings': warnings,
    }


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description='查櫃買中心債券發行資料')
    p.add_argument('--code', help='債券代號，例如 A15109')
    p.add_argument('--name', help='發行人名稱或債券簡稱的一部分，例如 台電')
    p.add_argument('--category', choices=list(CATEGORIES.values()), help='只查某一類')
    p.add_argument('--include-matured', action='store_true', help='連已到期的一起列')
    p.add_argument('--file', help='已下載的 OpenAPI JSON（測試用）')
    p.add_argument('--json', action='store_true')
    a = p.parse_args(argv)
    if not a.code and not a.name:
        print('錯誤：要給 --code 或 --name', file=sys.stderr)
        return 2
    try:
        if a.file:
            with open(a.file, encoding='utf-8') as f:
                rows, sources = bond_rows(json.load(f), a.file), [a.file]
            if a.category:
                code = next(n for n, name in CATEGORIES.items() if name == a.category)
                rows = [r for r in rows if r.get('BondType') == code]
        else:
            rows, sources = fetch_all(a.category)
    except (RuntimeError, OSError, ValueError) as e:
        print(f'錯誤：{e}', file=sys.stderr)
        return 2
    data_date = max((r.get('Date') or '' for r in rows), default='')
    if a.code:
        hits = [r for r in rows if (r.get('BondCode') or '').upper() == a.code.strip().upper()]
    else:
        hits = [r for r in rows if a.name in (r.get('IssuerName') or '') or a.name in (r.get('ShortName') or '')]
        if not a.include_matured:
            hits = [r for r in hits if not matured(r, data_date)]
    hits.sort(key=lambda r: r.get('MaturityDate') or '')
    results = [describe(r, data_date) for r in hits[:MAX_RESULTS]]
    notes = [
        '櫃買 OpenAPI 只公布欄位名稱、沒有公布代碼表，raw_codes 的代碼原樣列出，意義以公開說明書或櫃買中心說明為準',
        '「櫃買資料未列評等」只表示這份資料沒填，不代表這檔債券沒有評等',
    ]
    if not results:
        notes.insert(0, f'查不到符合「{a.code or a.name}」的債券（已到期的預設不列，可加 --include-matured）')
    elif len(hits) > MAX_RESULTS:
        notes.insert(0, f'共 {len(hits)} 筆，只列到期日最早的 {MAX_RESULTS} 筆，請縮小條件')
    out = {'data_date': iso(data_date), 'results': results, 'notes': notes,
           'source': {'name': '櫃買中心 OpenAPI 債券發行資料', 'urls': sources, 'docs': SWAGGER}}
    print(json.dumps(out, ensure_ascii=False, indent=None if a.json else 1))
    return 0


if __name__ == '__main__':
    sys.exit(main())
