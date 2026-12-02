"""營業稅試算（加值型及非加值型營業稅法）。只用標準函式庫。

子指令：
  period  一期（兩個月）401 申報的應納、留抵與退稅
          python3 vat.py period --output-tax 100000 --input-tax 70000 [--non-deductible 3000]
                 [--prior-credit 0] [--zero-rated-sales 0] [--fixed-asset-input-tax 0] [--json]
  split   含稅與未稅換算
          python3 vat.py split --total 10500 | --net 10000 [--json]
  small   小規模營業人（查定課徵）的起徵點與稅額
          python3 vat.py small --goods 60000 --services 25000 [--json]

依據（資料截至 2026-12-03）：
- 應納或溢付 = 銷項稅額 − 可扣抵進項稅額（第 15 條第 1 項）；交際應酬、員工福利、自用乘人小汽車、
  非本業使用的進項不得扣抵（第 19 條第 1 項）；溢付先抵上期留抵後的應納稅額，其餘留抵（第 39 條第 2 項）。
- 因零稅率銷售或取得固定資產而溢付的部分可以退還（第 39 條第 1 項）；退稅限額＝零稅率銷售額 × 5％
  ＋ 固定資產進項稅額（401 申報書的填寫方式），超過限額的部分留抵。
- 銷項稅額尾數四捨五入（第 14 條）；憑含稅金額計算進項稅額：總計 × 5％ ÷（1＋5％），四捨五入
  （施行細則第 38 條第 4、5 項）。
- 小規模營業人稅率 1％（第 13 條），國稅局每三個月查定一次（第 40 條）；起徵點自 114/1/1 起銷售貨物每月
  10 萬元、銷售勞務每月 5 萬元，兼營時依兩者各占起徵點的比例合計，達 100％ 才課徵（財政部 113/12/12
  台財稅字第 11304677940 號令）。每月銷售額達 20 萬元就不屬於小規模營業人，要使用統一發票。
"""
import argparse
import json
from decimal import ROUND_HALF_UP, Decimal

RATE = Decimal("0.05")
SMALL_RATE = Decimal("0.01")
GOODS_THRESHOLD = 100_000
SERVICES_THRESHOLD = 50_000
INVOICE_THRESHOLD = 200_000


def round_yuan(value) -> int:
    return int(Decimal(value).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def period(output_tax, input_tax, non_deductible=0, prior_credit=0, zero_rated_sales=0, fixed_asset_input_tax=0):
    deductible = input_tax - non_deductible
    balance = output_tax - deductible - prior_credit
    if balance >= 0:
        return {"payable": balance, "overpaid": 0, "refund_limit": 0, "refund": 0, "credit_carried": 0,
                "steps": [f"銷項 {output_tax:,} − 可扣抵進項 {deductible:,} − 上期留抵 {prior_credit:,} = 應納 {balance:,}"]}
    overpaid = -balance
    limit = round_yuan(Decimal(zero_rated_sales) * RATE) + fixed_asset_input_tax
    refund = min(overpaid, limit)
    steps = [f"銷項 {output_tax:,} − 可扣抵進項 {deductible:,} − 上期留抵 {prior_credit:,} = 溢付 {overpaid:,}"]
    if limit:
        steps.append(f"退稅限額 = 零稅率銷售額 {zero_rated_sales:,} × 5% + 固定資產進項 {fixed_asset_input_tax:,} = {limit:,}")
        steps.append(f"應退 {refund:,}（溢付與限額取小），留抵 {overpaid - refund:,}")
    return {"payable": 0, "overpaid": overpaid, "refund_limit": limit, "refund": refund,
            "credit_carried": overpaid - refund, "steps": steps}


def split(total=None, net=None):
    if total is not None:
        tax = round_yuan(Decimal(total) * RATE / (1 + RATE))
        return {"total": total, "net": total - tax, "tax": tax, "steps": [f"稅額 = {total:,} × 5% ÷ 1.05 ≒ {tax:,}（四捨五入）"]}
    tax = round_yuan(Decimal(net) * RATE)
    return {"total": net + tax, "net": net, "tax": tax, "steps": [f"稅額 = {net:,} × 5% ≒ {tax:,}（四捨五入）"]}


def small(goods=0, services=0):
    ratio = Decimal(goods) / GOODS_THRESHOLD + Decimal(services) / SERVICES_THRESHOLD
    below = ratio < 1
    monthly = 0 if below else round_yuan(Decimal(goods + services) * SMALL_RATE)
    warnings = []
    if goods + services >= INVOICE_THRESHOLD:
        warnings.append("每月銷售額已達 20 萬元，不屬於小規模營業人，應使用統一發票、每兩個月自行申報（401）")
    return {
        "monthly_sales": goods + services,
        "threshold_ratio": float(round(ratio * 100, 1)),
        "below_threshold": below,
        "monthly_tax": monthly,
        "quarterly_tax": monthly * 3,
        "warnings": warnings,
        "note": "實際稅額以國稅局查定的銷售額與繳款書為準；查定銷售額不是自己申報的營業額",
    }


def main():
    parser = argparse.ArgumentParser(description="營業稅試算")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("period", help="一期 401 申報的應納、留抵與退稅")
    p.add_argument("--output-tax", type=int, required=True, help="銷項稅額")
    p.add_argument("--input-tax", type=int, required=True, help="進項稅額（全部）")
    p.add_argument("--non-deductible", type=int, default=0, help="其中不得扣抵的進項稅額（第 19 條）")
    p.add_argument("--prior-credit", type=int, default=0, help="上期累積留抵稅額")
    p.add_argument("--zero-rated-sales", type=int, default=0, help="本期零稅率銷售額")
    p.add_argument("--fixed-asset-input-tax", type=int, default=0, help="本期進項稅額中屬於固定資產的部分")
    s = sub.add_parser("split", help="含稅與未稅換算")
    g = s.add_mutually_exclusive_group(required=True)
    g.add_argument("--total", type=int, help="含稅總計")
    g.add_argument("--net", type=int, help="未稅銷售額")
    m = sub.add_parser("small", help="小規模營業人起徵點與查定稅額")
    m.add_argument("--goods", type=int, default=0, help="每月銷售貨物金額（查定或預估）")
    m.add_argument("--services", type=int, default=0, help="每月銷售勞務金額（查定或預估）")
    for sp in (p, s, m):
        sp.add_argument("--json", action="store_true", help="輸出 JSON")
    a = parser.parse_args()
    if a.cmd == "period":
        r = period(a.output_tax, a.input_tax, a.non_deductible, a.prior_credit, a.zero_rated_sales, a.fixed_asset_input_tax)
    elif a.cmd == "split":
        r = split(a.total, a.net)
    else:
        r = small(a.goods, a.services)
    print(json.dumps(r, ensure_ascii=False) if a.json else json.dumps(r, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
