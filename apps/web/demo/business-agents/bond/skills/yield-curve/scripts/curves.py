#!/usr/bin/env python3
"""抓官方殖利率資料並算利差。只用 Python 標準函式庫。

子指令：
  tw       櫃買中心「殖利率曲線」：2／5／10／20／30 年指標公債殖利率與零息殖利率曲線，算 2－10 年、2－30 年利差
  credit   櫃買中心「公司債參考利率」（twAAA～twBBB），算對公債的 G-spread（公債殖利率依剩餘年限線性內插）
  us       美國財政部 Daily Treasury Par Yield Curve Rates，算 2－10 年、3 個月－10 年利差
  compare  同年期的美國公債減台灣指標公債

不給 --file 時連官方網站抓最新一天（--date 可指定日期）；給 --file 就讀已下載的檔案。
櫃買的檔案用 ODS 格式（XLS 要另裝套件），以 zipfile＋xml 解析。
"""
from __future__ import annotations

import argparse
import http.client
import json
import re
import sys
import urllib.parse
import urllib.request
import zipfile
import xml.etree.ElementTree as ET
from datetime import date, timedelta
from io import BytesIO

TPEX = 'https://www.tpex.org.tw'
TPEX_LIST = TPEX + '/www/zh-tw/bond/govDaily2'
TPEX_PAGE = TPEX + '/zh-tw/bond/info/statistics-daily/gov-daily.html'
UST = 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml'
UST_PAGE = 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve'
UA = {'User-Agent': 'agenthub-bond-advisor/1.0'}
T = '{urn:oasis:names:tc:opendocument:xmlns:table:1.0}'
X = '{urn:oasis:names:tc:opendocument:xmlns:text:1.0}'
US_TENORS = [('1m', 'BC_1MONTH'), ('2m', 'BC_2MONTH'), ('3m', 'BC_3MONTH'), ('4m', 'BC_4MONTH'), ('6m', 'BC_6MONTH'),
             ('1y', 'BC_1YEAR'), ('2y', 'BC_2YEAR'), ('3y', 'BC_3YEAR'), ('5y', 'BC_5YEAR'), ('7y', 'BC_7YEAR'),
             ('10y', 'BC_10YEAR'), ('20y', 'BC_20YEAR'), ('30y', 'BC_30YEAR')]


class DataError(RuntimeError):
    pass


def fetch(url: str, page: str, data: dict | None = None) -> bytes:
    """page：連不上時請使用者自己去看的官方網頁"""
    body = urllib.parse.urlencode(data).encode() if data else None
    req = urllib.request.Request(url, data=body, headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.read()
    except (OSError, http.client.HTTPException) as e:
        raise DataError(f'連不上 {url}，或下載不完整：{e}。請稍後再試，或請使用者到 {page} 自己看') from e


def read_or_fetch(path: str | None, fetcher) -> tuple[bytes, str]:
    """給了 --file 就讀檔，否則呼叫 fetcher() 連網抓。回傳（內容, 來源）。"""
    if path:
        with open(path, 'rb') as f:
            return f.read(), path
    return fetcher()


# ---------- 櫃買 ODS ----------

def ods_sheets(raw: bytes) -> list[list[list[str]]]:
    try:
        root = ET.fromstring(zipfile.ZipFile(BytesIO(raw)).read('content.xml'))
    except (zipfile.BadZipFile, KeyError, ET.ParseError) as e:
        raise DataError(f'櫃買檔案不是可讀的 ODS：{e}') from e
    sheets = []
    for t in root.iter(T + 'table'):
        rows = []
        for r in t.iter(T + 'table-row'):
            cells = []
            # 合併儲存格被蓋住的格子（covered-table-cell）也佔一欄，要留空位，否則後面的欄位會錯位
            for c in r:
                if c.tag not in (T + 'table-cell', T + 'covered-table-cell'):
                    continue
                text = ' '.join(''.join(p.itertext()) for p in c.findall(X + 'p')).strip()
                cells += [text] * min(int(c.get(T + 'number-columns-repeated', '1')), 50)
            if any(cells):
                rows.append(cells)
        sheets.append(rows)
    return sheets


def mdy(s: str) -> str | None:
    m = re.search(r'(\d{1,2})/(\d{1,2})/(\d{4})', s)
    return date(int(m[3]), int(m[1]), int(m[2])).isoformat() if m else None


def first_date(rows: list[list[str]]) -> str | None:
    return next((d for r in rows for c in r if (d := mdy(c))), None)


def spreads(y: dict, pairs: list[tuple[str, object, object]]) -> dict:
    """(名稱, 短年期, 長年期) → 長減短的利差（基本點）"""
    return {k: round((y[hi] - y[lo]) * 100, 2) for k, lo, hi in pairs if lo in y and hi in y}


def pct(s: str) -> float | None:
    s = s.replace('%', '').strip()
    try:
        return float(s)
    except ValueError:
        return None


def tpex_file(code: str, on: str | None) -> tuple[bytes, str]:
    """櫃買 govDaily2 的檔案清單 → 指定日期（或最新一天）的 ODS。回傳（內容, 下載網址）。"""
    target = date.fromisoformat(on) if on else date.today()
    for back in range(2):
        month = (target.replace(day=1) - timedelta(days=1)).replace(day=1) if back else target.replace(day=1)
        try:
            listing = json.loads(fetch(TPEX_LIST, TPEX_PAGE, {'date': month.strftime('%Y/%m/01'), 'fileCode': code, 'response': 'json'}))
        except ValueError as e:
            raise DataError(f'櫃買中心的檔案清單不是 JSON（可能在維護），請稍後再試，或請使用者到 {TPEX_PAGE} 自己看') from e
        rows = (listing.get('tables') or [{}])[0].get('data') or []
        for roc, _xls, ods in rows:
            y, m, d = (int(x) for x in roc.split('/'))
            day = date(y + 1911, m, d)
            if day <= target and (on is None or day == target):
                url = TPEX + '/www' + ods
                return fetch(url, TPEX_PAGE), url
        if on:
            break
    raise DataError(f'櫃買中心沒有 {on or "最近兩個月"} 的 {code} 檔案（非營業日不公布）')


def load(path: str | None, code: str, on: str | None) -> tuple[bytes, str]:
    return read_or_fetch(path, lambda: tpex_file(code, on))


def parse_tw(raw: bytes) -> dict:
    sheets = ods_sheets(raw)
    bench_rows, zero_rows = sheets[0], next((rows for rows in sheets[1:] if rows), [])
    data_date = first_date(bench_rows)
    benchmarks = []
    for r in bench_rows:
        m = re.match(r'(\d+)', r[1]) if len(r) > 3 else None
        if m and re.match(r'^[A-Z]\w+$', r[0]) and pct(r[2]) is not None:
            benchmarks.append({'tenor_years': int(m[1]), 'bond_code': r[0], 'yield_pct': pct(r[2]), 'residual_years': float(r[3])})
    models = [c for c in zero_rows[0][1:] if c] if zero_rows else []
    zero = {name: {} for name in models}
    for r in zero_rows[3:]:
        vals = [pct(c) for c in r[1:] if c]
        if re.match(r'^\d+(\.\d+)?m?$', r[0]) and len(vals) == len(models):
            for name, v in zip(models, vals):
                zero[name][r[0]] = v
    if not data_date or len(benchmarks) < 2:
        raise DataError('櫃買殖利率曲線檔案的格式和預期不同，請到櫃買網站確認')
    return {'data_date': data_date, 'benchmarks': benchmarks, 'zero_curve': zero}


def interp(points: list[tuple[float, float]], x: float) -> float | None:
    points = sorted(points)
    if not points or x < points[0][0] or x > points[-1][0]:
        return None
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        if x0 <= x <= x1:
            return y0 + (x - x0) * (y1 - y0) / (x1 - x0)
    return points[-1][1]


def cmd_tw(a) -> dict:
    raw, src = load(a.file, 'Curve', a.date)
    r = parse_tw(raw)
    y = {b['tenor_years']: b['yield_pct'] for b in r['benchmarks']}
    r['spreads_bp'] = spreads(y, [('2y-10y', 2, 10), ('2y-30y', 2, 30), ('5y-30y', 5, 30)])
    r['source'] = {'name': '櫃買中心 殖利率曲線（等殖成交系統成交量加權平均殖利率）', 'file': src, 'page': TPEX_PAGE}
    r['notes'] = ['指標公債殖利率是當天等殖成交系統的成交量加權平均；當天沒成交時沿用最近成交日的值',
                  '零息殖利率曲線有 Cubic B-Spline 與 Svensson 兩種模型，兩者數字不同是正常的']
    return r


def cmd_credit(a) -> dict:
    raw, src = load(a.file, 'COCurve', a.date)
    rows = ods_sheets(raw)[0]
    data_date = first_date(rows)
    header = next((r for r in rows if len(r) > 1 and '1' in r[1] and ('Month' in r[1] or '月' in r[1])), None)
    if not header or not data_date:
        raise DataError('櫃買公司債參考利率檔案的格式和預期不同，請到櫃買網站確認')
    tenors = []  # (欄位位置, 年期代號, 年數)；照原本的欄位位置取值，表頭有空格時才不會錯位
    for i, c in enumerate(header[1:], 1):
        m = re.match(r'(\d+)\s*(個月|年)?', c)
        if m:
            months = 'Month' in c or '月' in c
            tenors.append((i, f'{m[1]}m' if months else f'{m[1]}y', int(m[1]) / (12 if months else 1)))
    ref = {}
    for r in rows:
        if r[0].startswith('tw'):
            ref[r[0]] = {k: p for i, k, _ in tenors if i < len(r) and (p := pct(r[i])) is not None}
    gov_raw, gov_src = load(a.gov_file, 'Curve', a.date or data_date)
    gov = parse_tw(gov_raw)
    pts = [(b['residual_years'], b['yield_pct']) for b in gov['benchmarks']]
    spread = {}
    for grade, ys in ref.items():
        spread[grade] = {}
        for _, k, years in tenors:
            g = interp(pts, years)
            spread[grade][k] = round((ys[k] - g) * 100, 2) if g is not None and k in ys else None
    return {
        'data_date': data_date,
        'gov_data_date': gov['data_date'],
        'reference_yields': ref,
        'g_spread_bp': spread,
        'source': {'name': '櫃買中心 公司債參考利率（17 家報價機構的報價，去掉最高與最低後平均）', 'file': src, 'gov_file': gov_src, 'page': TPEX_PAGE},
        'notes': ['參考利率以「每年付息一次、平價發行」的虛擬債券報價，不是實際成交',
                  'G-spread = 參考利率 − 同年期公債殖利率；公債殖利率用 5 檔指標公債依剩餘年限線性內插，短於最短指標公債的年期不算（null）',
                  '等級是中華信評的台灣等級（tw 開頭），不能直接和國際等級比較'],
    }


def parse_us(raw: bytes, on: str | None = None) -> dict:
    """取檔案裡最新一天；給了 on 就取不晚於 on 的最近一天（美國休市日沒有資料）。"""
    text = raw.decode('utf-8')
    latest = None
    for entry in text.split('<entry>')[1:]:
        vals = dict(re.findall(r'<d:(\w+)[^>]*>([^<]*)</d:', entry))
        day = vals.get('NEW_DATE', '')[:10]
        if day and (on is None or day <= on) and (latest is None or day > latest['NEW_DATE'][:10]):
            latest = vals
    if not latest:
        raise DataError(f'美國財政部的檔案裡沒有{f" {on} 以前的" if on else ""}資料（月初可能還沒公布），請改用上個月：--date')
    yields = {k: float(latest[f]) for k, f in US_TENORS if latest.get(f)}
    return {'data_date': latest['NEW_DATE'][:10], 'yields_pct': yields}


def us_raw(path: str | None, on: str | None) -> tuple[bytes, str]:
    return read_or_fetch(path, lambda: us_fetch(on))


def us_fetch(on: str | None) -> tuple[bytes, str]:
    target = date.fromisoformat(on) if on else date.today()
    for back in range(2):
        month = (target.replace(day=1) - timedelta(days=1)) if back else target
        url = f'{UST}?data=daily_treasury_yield_curve&field_tdr_date_value_month={month:%Y%m}'
        raw = fetch(url, UST_PAGE)
        if b'<entry>' in raw:
            return raw, url
    raise DataError('美國財政部最近兩個月沒有資料')


def cmd_us(a) -> dict:
    raw, src = us_raw(a.file, a.date)
    r = parse_us(raw, a.date)
    y = r['yields_pct']
    r['spreads_bp'] = spreads(y, [('2y-10y', '2y', '10y'), ('3m-10y', '3m', '10y')])
    r['source'] = {'name': 'U.S. Department of the Treasury, Daily Treasury Par Yield Curve Rates', 'file': src, 'page': UST_PAGE}
    r['notes'] = ['美國公債殖利率是平價殖利率（par yield），美國公債每半年付息；台灣指標公債是年付息債券的實際成交殖利率，兩者計算基礎不同，利差只能看大概']
    return r


def cmd_compare(a) -> dict:
    tw_raw, tw_src = load(a.tw_file, 'Curve', a.date)
    tw = parse_tw(tw_raw)
    us_bytes, us_src = us_raw(a.us_file, a.date)
    us = parse_us(us_bytes, a.date)
    rows = []
    for b in tw['benchmarks']:
        k = f"{b['tenor_years']}y"
        u = us['yields_pct'].get(k)
        rows.append({'tenor': k, 'tw_pct': b['yield_pct'], 'us_pct': u, 'us_minus_tw_bp': round((u - b['yield_pct']) * 100, 2) if u is not None else None})
    return {
        'tw_date': tw['data_date'], 'us_date': us['data_date'], 'rows': rows,
        'source': {'tw': tw_src, 'us': us_src},
        'notes': ['兩邊的資料日期可能不同（時差與休市日不同），要分開寫',
                  '美國是平價殖利率、台灣是指標公債成交殖利率，計算基礎不同；利差只說明兩邊水準差多少，不代表報酬，也沒有扣匯率避險成本'],
    }


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description='台灣與美國公債殖利率曲線、公司債參考利率與利差')
    sub = p.add_subparsers(dest='command', required=True)
    for name in ['tw', 'credit', 'us', 'compare']:
        s = sub.add_parser(name)
        s.add_argument('--date', help='資料日期 YYYY-MM-DD，預設最新一天')
        s.add_argument('--json', action='store_true')
        if name in ('tw', 'credit', 'us'):
            s.add_argument('--file', help='已下載的檔案（櫃買 ODS 或美國財政部 XML）')
        if name == 'credit':
            s.add_argument('--gov-file', help='同一天的櫃買殖利率曲線 ODS')
        if name == 'compare':
            s.add_argument('--tw-file')
            s.add_argument('--us-file')
    a = p.parse_args(argv)
    try:
        result = {'tw': cmd_tw, 'credit': cmd_credit, 'us': cmd_us, 'compare': cmd_compare}[a.command](a)
    except (DataError, OSError, ValueError) as e:
        print(f'錯誤：{e}', file=sys.stderr)
        return 2
    print(json.dumps(result, ensure_ascii=False, indent=None if a.json else 1))
    return 0


if __name__ == '__main__':
    sys.exit(main())
