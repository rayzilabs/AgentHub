"""房貸月付與總利息試算。只用標準函式庫。只算金額，不推薦貸款產品。

用法：
  python3 mortgage.py --principal 10000000 --rate 2.4 --years 30 [--grace-years 2]
                      [--method equal-payment|equal-principal] [--income 100000] [--json]

公式（見 references/loan-notes.md）：
- 本息平均攤還：每月付款 = P × r × (1 + r)^n ÷ ((1 + r)^n − 1)，r 為月利率、n 為攤還期數。
- 本金平均攤還：每月本金 P ÷ n，利息按剩餘本金計算，第一期最高、逐月遞減。
- 寬限期：期間只繳利息 P × r，之後用剩下的期數攤還。
- 月付四捨五入到元；總利息用未取整的金額計算後四捨五入。
"""
from __future__ import annotations

import argparse
import json
import sys
from decimal import ROUND_HALF_UP, Decimal


def yuan(value: float) -> int:
    """四捨五入到元（內建 round 遇 .5 會取偶數）。"""
    return int(Decimal(str(value)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def main():
    p = argparse.ArgumentParser(description="房貸月付與總利息試算")
    p.add_argument("--principal", type=float, required=True, help="貸款本金（元）")
    p.add_argument("--rate", type=float, required=True, help="年利率（百分比）")
    p.add_argument("--years", type=int, required=True, help="貸款年限（含寬限期）")
    p.add_argument("--grace-years", type=int, default=0)
    p.add_argument("--method", choices=["equal-payment", "equal-principal"], default="equal-payment")
    p.add_argument("--income", type=float, help="每月收入（元），用來算月付占收入比")
    p.add_argument("--json", action="store_true")
    a = p.parse_args()
    if a.grace_years >= a.years:
        raise SystemExit("寬限期要比貸款年限短")

    P, r = a.principal, a.rate / 100 / 12
    grace_n, n = a.grace_years * 12, (a.years - a.grace_years) * 12
    interest_only = P * r
    grace_interest = interest_only * grace_n
    result = {"method": a.method, "principal": yuan(P), "annual_rate": a.rate, "years": a.years, "grace_years": a.grace_years}
    if grace_n:
        result["grace_payment"] = yuan(interest_only)

    if a.method == "equal-payment":
        monthly = P / n if r == 0 else P * r * (1 + r) ** n / ((1 + r) ** n - 1)
        interest = monthly * n - P + grace_interest
        result.update(monthly_payment=yuan(monthly), total_interest=yuan(interest))
        first = monthly
        steps = [f"每月付款 = {P:,.0f} × {r:.6f} × (1 + r)^{n} ÷ ((1 + r)^{n} − 1) = {yuan(monthly):,}"]
    else:
        base = P / n
        first, last = base + interest_only, base * (1 + r)
        interest = P * r * (n + 1) / 2 + grace_interest
        result.update(first_payment=yuan(first), last_payment=yuan(last), total_interest=yuan(interest))
        steps = [f"每月本金 = {P:,.0f} ÷ {n} = {yuan(base):,}；第一期 {yuan(first):,}、最後一期 {yuan(last):,}"]
    if grace_n:
        steps.insert(0, f"寬限期 {grace_n} 個月只繳利息：{P:,.0f} × {r:.6f} = {yuan(interest_only):,}／月")
    steps.append(f"總利息 = {yuan(interest):,}；本息合計 = {yuan(P + interest):,}")
    if a.income:
        result["payment_to_income"] = round(first / a.income, 4)
        steps.append(f"月付占收入 = {yuan(first):,} ÷ {a.income:,.0f} = {first / a.income:.1%}")
    result["steps"] = steps
    result["notes"] = [
        "多數房貸是機動利率，利率變動時月付會跟著變；金額以銀行試算與核貸結果為準",
        "寬限期越長，之後的月付越高、總利息越多",
    ]

    if a.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return
    for line in steps + [f"提醒：{x}" for x in result["notes"]]:
        print(line)


if __name__ == "__main__":
    sys.exit(main())
