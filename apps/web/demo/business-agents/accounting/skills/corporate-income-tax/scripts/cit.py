"""營利事業所得稅試算（所得稅法）。只用標準函式庫。

子指令：
  tax            結算應納稅額        python3 cit.py tax --income 1000000 [--json]
  provisional    9 月暫繳稅額        python3 cit.py provisional --last-year-tax 240000 | --first-half-income 300000
  undistributed  未分配盈餘加徵      python3 cit.py undistributed --amount 1000000
  entertainment  交際費限額          python3 cit.py entertainment --purchases 0 --sales 0 [--freight 0] [--service 0]
                                     [--export 0] [--blue] [--actual 200000]

依據（資料截至 2026-12-03）：
- 稅率 20％；全年課稅所得額 12 萬元以下免徵；超過 12 萬元者，應納稅額不得超過超過部分的半數
  （所得稅法第 5 條第 5 項，109 年度起）。元以下捨去，與財政部稅務入口網的營所稅試算頁相同。
- 暫繳：上年度結算應納稅額的二分之一；公司組織使用藍色申報書或經會計師簽證者，可以改用當年度前六個月
  營業收入試算前半年所得額，按當年度稅率計算（第 67 條）。獨資、合夥與小規模營利事業不用暫繳（第 69 條）。
  前半年試算的算法：前半年所得額 × 2 依第 5 條算出全年稅額，再取二分之一。元以下捨去。
  按上年度稅額一半計算的暫繳稅額在 2,000 元以下者，98 年度起免辦暫繳（財政部稅務入口網營所稅問答）。
- 未分配盈餘：107 年度起加徵 5％（第 66-9 條）；未分配盈餘的計算（減除項目）請會計師確認後再帶入。
- 交際費：依進貨、銷貨、運輸、勞務四類分級累計，使用藍色申報書的限度較高；外銷結匯收入另得在 2％
  內列支特別交際應酬費（第 37 條，查核準則第 80 條）。
"""
import argparse
import json
from decimal import ROUND_FLOOR, Decimal

EXEMPT = 120_000
RATE = Decimal("0.2")
PROVISIONAL_EXEMPT = 2_000

# 第 37 條：(級距上限, 一般申報千分比, 藍色申報書千分比)，級距以全年金額累計
BRACKETS = {
    "purchases": [(30_000_000, "1.5", "2"), (150_000_000, "1", "1.5"), (600_000_000, "0.5", "1"), (None, "0.25", "0.5")],
    "sales": [(30_000_000, "4.5", "6"), (150_000_000, "3", "4"), (600_000_000, "2", "3"), (None, "1", "1.5")],
    "freight": [(30_000_000, "6", "7"), (150_000_000, "5", "6"), (None, "4", "5")],
    "service": [(9_000_000, "10", "12"), (45_000_000, "6", "8"), (None, "4", "6")],
}
LABELS = {"purchases": "進貨", "sales": "銷貨", "freight": "貨運運價", "service": "勞務營業收益"}


def floor_yuan(value) -> int:
    return int(Decimal(value).quantize(Decimal("1"), rounding=ROUND_FLOOR))


def income_tax(income: int) -> dict:
    if income <= EXEMPT:
        return {"income": income, "tax": 0, "steps": [f"課稅所得 {income:,} 在 12 萬元以下，免徵"]}
    full = Decimal(income) * RATE
    half = Decimal(income - EXEMPT) / 2
    tax = floor_yuan(min(full, half))
    return {"income": income, "tax": tax, "steps": [
        f"甲：{income:,} × 20% = {full:,.1f}",
        f"乙：（{income:,} − 120,000）÷ 2 = {half:,.1f}",
        f"應納稅額取較低者、元以下捨去 = {tax:,}",
    ]}


def provisional(last_year_tax=None, first_half_income=None) -> dict:
    if last_year_tax is not None:
        tax = floor_yuan(Decimal(last_year_tax) / 2)
        r = {"method": "上年度結算應納稅額 ÷ 2", "provisional_tax": tax, "exempt": tax <= PROVISIONAL_EXEMPT,
             "steps": [f"{last_year_tax:,} ÷ 2 = {tax:,}"]}
        if r["exempt"]:
            r["steps"].append("暫繳稅額 2,000 元以下，免辦暫繳")
        return r
    annual = income_tax(first_half_income * 2)["tax"]
    tax = floor_yuan(Decimal(annual) / 2)
    return {"method": "前六個月營業收入試算（限公司組織、藍色申報書或會計師簽證）", "provisional_tax": tax,
            "steps": [f"前半年所得 {first_half_income:,} × 2 = {first_half_income * 2:,}", f"全年稅額 {annual:,} ÷ 2 = {tax:,}"]}


def entertainment(amounts: dict, blue: bool, export: int, actual=None) -> dict:
    limit = Decimal(0)
    steps = []
    for key, value in amounts.items():
        lower = 0
        for upper, normal, blue_rate in BRACKETS[key]:
            if value <= lower:
                break
            part = (min(value, upper) if upper else value) - lower
            permille = Decimal(blue_rate if blue else normal)
            amount = Decimal(part) * permille / 1000
            limit += amount
            steps.append(f"{LABELS[key]} {part:,} × {permille}‰ = {amount:,.0f}")
            lower = upper or value
    if export:
        extra = Decimal(export) * Decimal("0.02")
        limit += extra
        steps.append(f"外銷結匯收入 {export:,} × 2% = {extra:,.0f}（特別交際應酬費）")
    result = {"limit": floor_yuan(limit), "blue_form": blue, "steps": steps}
    if actual is not None:
        allowed = min(actual, result["limit"])
        result.update(actual=actual, allowed=allowed, disallowed=actual - allowed)
    return result


def main():
    parser = argparse.ArgumentParser(description="營利事業所得稅試算")
    sub = parser.add_subparsers(dest="cmd", required=True)
    t = sub.add_parser("tax", help="結算應納稅額")
    t.add_argument("--income", type=int, required=True, help="全年課稅所得額（12 個月）")
    p = sub.add_parser("provisional", help="暫繳稅額")
    g = p.add_mutually_exclusive_group(required=True)
    g.add_argument("--last-year-tax", type=int, help="上年度結算申報應納稅額")
    g.add_argument("--first-half-income", type=int, help="當年度前六個月試算的所得額")
    u = sub.add_parser("undistributed", help="未分配盈餘加徵")
    u.add_argument("--amount", type=int, required=True, help="依第 66-9 條算出的未分配盈餘")
    e = sub.add_parser("entertainment", help="交際費限額")
    for key, label in LABELS.items():
        e.add_argument(f"--{key}", type=int, default=0, help=f"全年{label}淨額")
    e.add_argument("--export", type=int, default=0, help="全年外銷結匯收入")
    e.add_argument("--blue", action="store_true", help="經核准使用藍色申報書")
    e.add_argument("--actual", type=int, help="帳上實際交際費")
    for sp in (t, p, u, e):
        sp.add_argument("--json", action="store_true", help="輸出 JSON")
    a = parser.parse_args()
    if a.cmd == "tax":
        r = income_tax(a.income)
    elif a.cmd == "provisional":
        r = provisional(a.last_year_tax, a.first_half_income)
    elif a.cmd == "undistributed":
        tax = floor_yuan(Decimal(a.amount) * Decimal("0.05"))
        r = {"amount": a.amount, "tax": tax, "steps": [f"{a.amount:,} × 5% = {tax:,}"]}
    else:
        r = entertainment({k: getattr(a, k) for k in LABELS}, a.blue, a.export, a.actual)
    print(json.dumps(r, ensure_ascii=False, indent=None if a.json else 2))


if __name__ == "__main__":
    main()
