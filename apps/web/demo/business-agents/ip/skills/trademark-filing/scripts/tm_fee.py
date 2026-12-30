#!/usr/bin/env python3
"""商標註冊申請的官方規費試算（離線）。

依《商標規費收費標準》（全國法規資料庫 pcode J0070005），金額看申請日：
- 第 2 條第 1 項（115 年 12 月 23 日修正、116 年 1 月 1 日施行）：第 1～34 類、第 36～45 類每類 20 個商品或服務以下 3,000 元，
  超過每個加 200 元；第 35 類特定商品零售批發服務 5 個以下且其他服務 20 個以下 3,000 元，零售批發每多 1 個加 500 元、其他服務每多 1 個加 200 元。
- 115 年 12 月 31 日以前申請（113 年 5 月 1 日起的版本）：商品同上；第 35～45 類服務每類 3,000 元，
  只有第 35 類特定商品零售服務超過 5 個，每多 1 個加 500 元。
- 第 2 條第 2 項：電子申請每件減 300 元；全部商品服務都用電子申請系統的參考名稱，每類再減 300 元。
- 第 2 條第 3 項：加速審查每類加 6,000 元。
- 第 3 條註冊費每類 2,500 元；第 4 條延展註冊費每類 4,000 元。
只算官方規費，不含代理人服務費。

用法：python3 tm_fee.py [--date 申請日] --class 25:12 --class 35:retail=7,other=22 [--efile] [--standard-names] [--expedite] [--json]
"""
import argparse
import json
import sys
from datetime import date

sys.dont_write_bytecode = True  # 不在 skill 目錄留下 __pycache__
from deadline import DeadlineError, to_date  # noqa: E402

DATA_AS_OF = "2026-12-29"
SOURCE = "商標規費收費標準第 2～4 條（https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=J0070005）"
BASE, OVER_ITEM, RETAIL_OVER = 3000, 200, 500
EFILE_DISCOUNT, STANDARD_NAMES_DISCOUNT, EXPEDITE = 300, 300, 6000
REGISTRATION, RENEWAL = 2500, 4000
SERVICE_OVER_FROM = date(2027, 1, 1)
RULES = {
    True: "116 年 1 月 1 日起申請：商品與服務每類超過 20 個，每多 1 個加 200 元；第 35 類零售批發超過 5 個，每多 1 個加 500 元",
    False: "115 年 12 月 31 日以前申請：商品每類超過 20 個，每多 1 個加 200 元；服務每類 3,000 元，只有第 35 類零售批發超過 5 個，每多 1 個加 500 元",
}
CLASS35_FORMAT = "第 35 類要寫成 35:retail=零售批發服務數,other=其他服務數，例如 35:retail=3,other=2"


class FeeError(ValueError):
    pass


def parse_class(spec, service_over):
    head, _, rest = spec.partition(":")
    try:
        cls = int(head)
    except ValueError:
        raise FeeError(f"類別要寫成「類別:商品數」，例如 25:12，收到「{spec}」")
    if not 1 <= cls <= 45:
        raise FeeError(f"類別只能是 1～45，收到第 {cls} 類")
    if cls == 35:
        counts = {}
        for part in filter(None, rest.split(",")):
            key, _, value = part.partition("=")
            if key not in ("retail", "other") or not value.isdigit():
                raise FeeError(CLASS35_FORMAT)
            if key in counts:
                raise FeeError(f"第 35 類的 {key} 重複了，{CLASS35_FORMAT}")
            counts[key] = int(value)
        if not counts:
            raise FeeError(CLASS35_FORMAT)
        retail, other = counts.get("retail", 0), counts.get("other", 0)
        if retail + other < 1:
            raise FeeError("第 35 類至少要有 1 個服務")
        fee = BASE + max(0, retail - 5) * RETAIL_OVER + (max(0, other - 20) * OVER_ITEM if service_over else 0)
        detail = f"第 35 類零售批發服務 {retail} 個、其他服務 {other} 個：{fee:,} 元"
        return cls, fee, detail
    if not rest.isdigit() or int(rest) < 1:
        raise FeeError(f"第 {cls} 類的商品或服務數要是正整數，收到「{rest}」")
    items = int(rest)
    fee = BASE + (max(0, items - 20) * OVER_ITEM if cls <= 34 or service_over else 0)
    return cls, fee, f"第 {cls} 類 {items} 個商品或服務：{fee:,} 元"


def calculate(specs, filing_date, efile=False, standard_names=False, expedite=False):
    if not specs:
        raise FeeError("至少要給一個類別，例如 --class 25:12")
    if standard_names and not efile:
        raise FeeError("參考名稱減收只適用電子申請，請一起加 --efile")
    service_over = filing_date >= SERVICE_OVER_FROM
    by_class = {}
    for spec in specs:
        cls, fee, detail = parse_class(spec, service_over)
        if cls in by_class:
            raise FeeError(f"第 {cls} 類重複了，同一類的商品或服務請合在一起算")
        by_class[cls] = {"class": cls, "fee": fee, "detail": detail}
    classes = list(by_class.values())
    n = len(classes)
    application_fee = sum(c["fee"] for c in classes)
    efile_discount = EFILE_DISCOUNT if efile else 0
    names_discount = STANDARD_NAMES_DISCOUNT * n if standard_names else 0
    expedite_fee = EXPEDITE * n if expedite else 0
    return {
        "filing_date": filing_date.isoformat(),
        "fee_rule": RULES[service_over],
        "classes": classes,
        "application_fee": application_fee,
        "efile_discount": efile_discount,
        "standard_names_discount": names_discount,
        "expedite_fee": expedite_fee,
        "application_total": application_fee - efile_discount - names_discount + expedite_fee,
        "registration_fee": REGISTRATION * n,
        "renewal_fee": RENEWAL * n,
        "note": "只含官方規費，不含代理人服務費；註冊費在核准審定書送達後 2 個月內繳，延展費在專用期限屆滿前 6 個月內繳",
        "data_as_of": DATA_AS_OF,
        "source": SOURCE,
    }


def main():
    parser = argparse.ArgumentParser(description="商標註冊申請的官方規費試算")
    parser.add_argument("--date", help="申請日，YYYY-MM-DD 或民國 YYYMMDD；不給就用今天")
    parser.add_argument("--class", dest="classes", action="append", default=[], help="類別:商品數；第 35 類寫 35:retail=N,other=N")
    parser.add_argument("--efile", action="store_true", help="電子申請")
    parser.add_argument("--standard-names", action="store_true", help="全部商品服務都用電子申請系統的參考名稱")
    parser.add_argument("--expedite", action="store_true", help="申請加速審查")
    parser.add_argument("--json", action="store_true", help="輸出 JSON")
    args = parser.parse_args()
    try:
        filing_date = to_date(args.date) if args.date else date.today()
        r = calculate(args.classes, filing_date, args.efile, args.standard_names, args.expedite)
    except (FeeError, DeadlineError) as e:
        print(f"錯誤：{e}", file=sys.stderr)
        sys.exit(2)
    if args.json:
        print(json.dumps(r, ensure_ascii=False))
        return
    print(f"申請日 {r['filing_date']}，{r['fee_rule']}")
    for c in r["classes"]:
        print(c["detail"])
    print(f"申請費小計 {r['application_fee']:,} 元；電子申請減 {r['efile_discount']:,} 元；參考名稱減 {r['standard_names_discount']:,} 元；加速審查加 {r['expedite_fee']:,} 元")
    print(f"申請時應繳 {r['application_total']:,} 元；核准後註冊費 {r['registration_fee']:,} 元；日後延展每次 {r['renewal_fee']:,} 元")
    print(f"{r['note']}。資料截至 {r['data_as_of']}，出處：{r['source']}")


if __name__ == "__main__":
    main()
