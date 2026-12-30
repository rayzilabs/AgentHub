"""內政部實價登錄開放資料：產生下載網址、下載並統計每坪單價。只用標準函式庫。

用法：
  python3 lvr.py url   --city 臺北市 --kind sale [--season 115S3] [--json]
  python3 lvr.py stats (--file a_lvr_land_a.csv | --city 臺北市 [--season 115S3]) --kind sale|presale|rent
                       [--district 大安區] [--road 和平東路] [--type 大樓] [--since 1150701] [--until 1150930]
                       [--min-ping 20] [--max-ping 40] [--samples 20] [--json]

規則（資料截至 2026-12-29，見 references/lvr-format.md、references/remarks-filter.md）：
- 檔名 <縣市代碼小寫>_lvr_land_<a 買賣｜b 預售屋｜c 租賃>.csv；UTF-8 BOM；第 1 列中文欄名、第 2 列英文欄名。
- 排除只有土地或車位的交易、預售屋已解約、會讓單價失真的特殊交易；價格可參考但要說明的案件標示出來。
- 有車位時總價扣車位價、面積扣車位面積；1 坪 = 3.30579 平方公尺。
- 樣本少於 10 筆不給中位數與四分位。
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import statistics
import sys
import urllib.request
from collections import Counter

BASE = "https://plvr.land.moi.gov.tw"
PING = 3.30579
MIN_SAMPLES = 10

CITIES = {
    "A": "臺北市", "B": "臺中市", "C": "基隆市", "D": "臺南市", "E": "高雄市", "F": "新北市", "G": "宜蘭縣",
    "H": "桃園市", "I": "嘉義市", "J": "新竹縣", "K": "苗栗縣", "M": "南投縣", "N": "彰化縣", "O": "新竹市",
    "P": "雲林縣", "Q": "嘉義縣", "T": "屏東縣", "U": "花蓮縣", "V": "臺東縣", "W": "金門縣", "X": "澎湖縣",
    "Z": "連江縣",
}
KINDS = {"sale": "a", "presale": "b", "rent": "c"}
# 買賣（含預售屋）與租賃的欄位名稱與單位不同；租金是元／坪／月取整數，買賣是萬元／坪取到 0.1
SALE_SPEC = {
    "date": "交易年月日", "area": "建物移轉總面積平方公尺", "price": "總價元", "park_price": "車位總價元",
    "park_area": "車位移轉總面積平方公尺", "floor": "移轉層次", "building": "建物", "divisor": 10000, "digits": 1, "unit": "萬元／坪",
}
RENT_SPEC = {
    "date": "租賃年月日", "area": "建物總面積平方公尺", "price": "總額元", "park_price": "車位總額元",
    "park_area": "車位面積平方公尺", "floor": "租賃層次", "building": "房屋", "divisor": 1, "digits": None, "unit": "元／坪／月",
}

# (標籤, 備註關鍵字)：比對到就排除
EXCLUDE = [
    ("親友或特殊關係", ["特殊關係"]),
    ("協議價購", ["協議價購"]),
    ("公共設施保留地", ["公共設施保留地"]),
    ("政府標讓售", ["政府機關標讓售"]),
    ("地清或繼承標售", ["地清", "未辦繼承"]),
    ("急買急賣", ["急買急賣"]),
    ("畸零地或合併使用", ["畸零地", "合併使用"]),
    ("重建或都更效益", ["重建", "重劃", "都更"]),
    ("含租約", ["含租約"]),
    ("地上權房屋", ["地上權"]),
    ("法院或行政執行拍賣", ["法拍", "拍賣"]),
    ("只有土地或車位", ["僅車位"]),
]
# 比對到就保留但標示
FLAG = [
    ("預售屋或分件登記", ["分件登記"]),
    ("增建", ["增建", "陽臺外推", "頂樓加蓋", "夾層", "未登記建物"]),
    ("含裝潢或傢俱", ["裝潢", "傢俱"]),
    ("毛胚屋", ["毛胚"]),
    ("含稅費", ["含土地增值稅", "其他稅費"]),
    ("預售屋轉讓", ["權利轉讓", "讓渡", "轉售", "轉讓"]),
    ("續租", ["續租"]),
    ("部分範圍", ["部分範圍"]),
    ("租金含其他費用", ["租金總額含"]),
    ("社會住宅包租代管", ["社會住宅"]),
]


def normalize(text: str) -> str:
    return text.replace("台", "臺")


def city_code(city: str) -> str:
    c = city.strip().upper()
    if c in CITIES:
        return c
    name = normalize(city.strip())
    for code, n in CITIES.items():
        if n == name:
            return code
    raise SystemExit(f"不認得的縣市「{city}」：請用 22 縣市的中文名稱（例如臺北市）或代碼（A、F…）")


def build_url(city: str, kind: str, season: str | None) -> str:
    name = f"{city_code(city).lower()}_lvr_land_{KINDS[kind]}.csv"
    if season:
        return f"{BASE}/DownloadSeason?season={season}&type=csv&fileName={name}"
    return f"{BASE}/Download?fileName={name}"


def read_rows(f):
    """逐列讀取（全國季檔解開約 120 MB，不整份載入記憶體）。"""
    reader = csv.reader(f)
    header = next(reader, [])
    next(reader, None)  # 第 2 列是英文欄名
    for row in reader:
        if row:
            yield dict(zip(header, row))


def run_stats(args) -> dict:
    if args.file:
        with open(args.file, encoding="utf-8-sig", newline="") as f:
            return {"source": args.file, **stats(read_rows(f), args)}
    if not args.city:
        raise SystemExit("請指定 --file（已下載的 CSV）或 --city（直接下載）")
    url = build_url(args.city, args.kind, args.season)
    try:
        with urllib.request.urlopen(url, timeout=60) as resp:
            text = io.TextIOWrapper(resp, encoding="utf-8-sig", newline="")
            return {"source": url, **stats(read_rows(text), args)}
    except OSError as e:
        raise SystemExit(f"下載失敗（{e}）：{url}。請到 https://lvr.land.moi.gov.tw/ 自己查詢，或下載 CSV 後用 --file 讀取")


def num(value: str) -> float:
    try:
        return float(value or 0)
    except ValueError:
        return 0.0


def match(remarks: str, rules) -> list[str]:
    return [label for label, words in rules if any(w in remarks for w in words)]


def stats(rows, args) -> dict:
    rent = args.kind == "rent"
    spec = RENT_SPEC if rent else SALE_SPEC
    digits = spec["digits"]
    district = args.district and normalize(args.district)
    road = args.road and normalize(args.road)

    excluded: Counter[str] = Counter()
    flagged: Counter[str] = Counter()
    kept = []
    for r in rows:
        if district and r.get("鄉鎮市區") != district:
            continue
        if road and road not in normalize(r.get("土地位置建物門牌", "")):
            continue
        if args.type and args.type not in r.get("建物型態", ""):
            continue
        date = r.get(spec["date"], "")
        if (args.since and date < args.since) or (args.until and date > args.until):
            continue

        remarks = r.get("備註", "")
        if spec["building"] not in r.get("交易標的", ""):
            reason = "只有土地或車位"
        elif r.get("解約情形"):
            reason = "已解約"
        else:
            hits = match(remarks, EXCLUDE)
            reason = hits[0] if hits else None
        if reason:
            excluded[reason] += 1
            continue

        area, price = num(r.get(spec["area"])), num(r.get(spec["price"]))
        park_area, park_price = num(r.get(spec["park_area"])), num(r.get(spec["park_price"]))
        # 車位面積與價格都有才扣；只有一邊時跟內政部查詢網一樣用總價 ÷ 總面積，並標示
        flags = match(remarks, FLAG)
        if park_area > 0 and park_price > 0:
            area, price = area - park_area, price - park_price
        elif park_area > 0 or park_price > 0:
            flags.append("車位價格未分開")
        ping = area / PING
        if ping <= 0 or price <= 0:
            excluded["面積或價格不明"] += 1
            continue
        if (args.min_ping and ping < args.min_ping) or (args.max_ping and ping > args.max_ping):
            continue
        flagged.update(flags)
        unit = price / ping / spec["divisor"]
        kept.append({
            "date": date, "address": r.get("土地位置建物門牌", ""), "floor": r.get(spec["floor"], ""),
            "type": r.get("建物型態", ""), "built": r.get("建築完成年月", ""), "ping": round(ping, 2),
            "total": int(num(r.get(spec["price"]))), "unit": round(unit, digits), "flags": flags,
        })

    units = [k["unit"] for k in kept]
    warnings = []
    median = q1 = q3 = None
    if len(units) >= MIN_SAMPLES:
        q1, median, q3 = (round(v, digits) for v in statistics.quantiles(units, n=4, method="inclusive"))
    else:
        warnings.append(f"符合條件的只有 {len(units)} 筆，少於 {MIN_SAMPLES} 筆不計算中位數，請看逐筆資料，或放寬條件、改查季資料")
    if rent:
        warnings.append("租金資料只涵蓋不動產經紀業居間代理與包租業轉租的租約，房東自己出租的大多不在裡面，只是部分市場")
    else:
        warnings.append(
            "成屋買賣在申請所有權移轉登記時一併申報（平均地權條例第 47 條第 2 項），預售屋在簽約或解約日起 30 日內申報（第 47-3 條），"
            "最近一兩個月的成交通常還沒出現"
        )
    warnings.append("單筆成交不等於行情；這是成交資料整理，不是估價")

    kept.sort(key=lambda k: k["date"], reverse=True)
    return {
        "count": len(kept),
        "unit": spec["unit"],
        "median": median,
        "q1": q1,
        "q3": q3,
        "period": [kept[-1]["date"], kept[0]["date"]] if kept else [None, None],
        "excluded": dict(excluded),
        "flagged": dict(flagged),
        "warnings": warnings,
        "samples": kept[: args.samples],
    }


def main():
    p = argparse.ArgumentParser(description="實價登錄開放資料")
    sub = p.add_subparsers(dest="cmd", required=True)
    for name in ("url", "stats"):
        s = sub.add_parser(name)
        s.add_argument("--city")
        s.add_argument("--kind", choices=KINDS, required=True)
        s.add_argument("--season", help="季別，例如 115S3；不給就用本期")
        s.add_argument("--json", action="store_true")
        if name == "stats":
            s.add_argument("--file")
            s.add_argument("--district")
            s.add_argument("--road")
            s.add_argument("--type")
            s.add_argument("--since", help="民國年月日 7 碼，例如 1150701")
            s.add_argument("--until")
            s.add_argument("--min-ping", type=float)
            s.add_argument("--max-ping", type=float)
            s.add_argument("--samples", type=int, default=20)
    args = p.parse_args()

    if args.cmd == "url":
        if not args.city:
            raise SystemExit("請指定 --city")
        result = {"url": build_url(args.city, args.kind, args.season)}
    else:
        result = run_stats(args)

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return
    if args.cmd == "url":
        print(result["url"])
        return
    print(f"資料來源：{result['source']}")
    print(f"符合條件 {result['count']} 筆，期間 {result['period'][0]}～{result['period'][1]}")
    if result["median"] is not None:
        print(f"單價中位數 {result['median']} {result['unit']}（第 1 四分位 {result['q1']}、第 3 四分位 {result['q3']}）")
    print(f"排除：{result['excluded'] or '無'}；標示：{result['flagged'] or '無'}")
    for k in result["samples"]:
        print(f"  {k['date']} {k['address']} {k['floor']} {k['type']} {k['ping']} 坪 總價 {k['total']:,} 單價 {k['unit']} {'、'.join(k['flags'])}")
    for w in result["warnings"]:
        print(f"提醒：{w}")


if __name__ == "__main__":
    sys.exit(main())
