"""不動產買賣的稅費試算：買方契稅、印花稅、登記費；賣方土地增值稅、個人房地合一稅。只用標準函式庫。

用法：
  python3 transaction_tax.py buyer --house-value 1000000 --land-value 5000000 --land-declared 1200000 [--contract-date 2026-12-01] [--json]
  python3 transaction_tax.py land-vat --current-value 8000000 --previous-value 2000000 --cpi 120 --years 10
                                      [--improvement 0] [--self-use] [--json]
  python3 transaction_tax.py income-tax --price 20000000 --cost 12000000 --land-increment 3000000
                                        --acquired 2020-03-01 --sold 2026-12-01 [--expenses 500000]
                                        [--self-use | --non-resident | --involuntary] [--json]

依據（資料截至 2026-12-29，見 references/tax-rules.md）：
- 契稅：買賣契價 6%（契稅條例第 3 條），契價以評定標準價格（房屋評定現值）為準（第 13 條）；
  契約成立之日起 30 日內申報（第 16 條）。
- 印花稅：不動產買賣契據千分之一（印花稅法第 7 條第 4 款）。
- 登記費：權利價值千分之一（土地法第 76 條），土地按申報地價、建物按房屋評定現值。
- 土地增值稅：土地稅法第 31～34 條；漲價倍數 = 漲價總數額 ÷ 物價指數調整後的前次移轉現值。
- 房地合一稅（個人）：所得稅法第 4-4、4-5、14-4～14-6 條；移轉登記日次日起 30 日內申報（第 14-5 條）。
- 期限：始日不算入（行政程序法第 48 條），本腳本未含末日遇假日的順延。
- 金額四捨五入到元。
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from decimal import ROUND_HALF_UP, Decimal

HOUSE_LAND_REFORM = dt.date(2016, 1, 1)  # 105 年 1 月 1 日以後取得才適用房地合一
HOUSE_LAND_2_0 = dt.date(2021, 7, 1)  # 110 年 7 月 1 日以後交易適用房地合一 2.0 的稅率
SELF_USE_EXEMPT = 4_000_000
EXPENSE_RATE = Decimal("0.03")
EXPENSE_CAP = 300_000


def yuan(value) -> int:
    return int(Decimal(value).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def deadline(start: dt.date) -> str:
    """始日不算入，第 30 天為末日（行政程序法第 48 條第 2 項）。"""
    return (start + dt.timedelta(days=30)).isoformat()


def add_years(d: dt.date, years: int) -> dt.date:
    try:
        return d.replace(year=d.year + years)
    except ValueError:  # 2 月 29 日
        return d.replace(year=d.year + years, day=28)


def buyer(a) -> dict:
    deed_tax = yuan(Decimal(a.house_value) * Decimal("0.06"))
    stamp_base = a.house_value + a.land_value
    stamp_tax = stamp_base // 1000  # 元以下尾數不計
    reg_base = a.land_declared + a.house_value
    registration_fee = yuan(Decimal(reg_base) / 1000)
    r = {
        "deed_tax": deed_tax,
        "stamp_tax": stamp_tax,
        "registration_fee": registration_fee,
        "total": deed_tax + stamp_tax + registration_fee,
        "steps": [
            f"契稅 = 房屋評定現值 {a.house_value:,} × 6% = {deed_tax:,}（契稅條例第 3、13 條）",
            f"印花稅 = （房屋評定現值 {a.house_value:,} + 公告土地現值 {a.land_value:,}）× 1‰ = {stamp_tax:,}（印花稅法第 7 條）",
            f"登記費 = （申報地價 {a.land_declared:,} + 房屋評定現值 {a.house_value:,}）× 1‰ = {registration_fee:,}（土地法第 76 條）",
        ],
        "notes": [
            "另有書狀費（按張計收，以地政事務所公告為準）、地政士費用、履約保證費與貸款相關費用，依各自報價",
            "地價稅、房屋稅依成屋買賣定型化契約，以交屋日為準按日數比例分擔",
        ],
    }
    if a.contract_date:
        r["deed_tax_deadline"] = deadline(a.contract_date)
        r["notes"].append(
            f"契稅：契約成立日 {a.contract_date} 起 30 日內申報，末日 {r['deed_tax_deadline']}（契稅條例第 16 條；"
            "末日遇假日順延）；逾期每 3 日加徵 1% 怠報金，最高 1.5 萬元（第 24 條）"
        )
    return r


def land_vat(a) -> dict:
    adjusted = Decimal(a.previous_value) * Decimal(str(a.cpi)) / 100
    increment = Decimal(a.current_value) - adjusted - Decimal(a.improvement)
    steps = [
        f"調整後前次移轉現值 = {a.previous_value:,} × {a.cpi:g} ÷ 100 = {yuan(adjusted):,}（土地稅法第 32 條）",
        f"漲價總數額 = {a.current_value:,} − {yuan(adjusted):,} − 改良費用 {a.improvement:,} = {yuan(increment):,}（第 31 條）",
    ]
    if increment <= 0:
        return {"increment": yuan(increment), "tax": 0, "steps": steps + ["沒有漲價，不用繳土地增值稅"], "notes": []}

    ratio = increment / adjusted
    notes = []
    if a.self_use:
        tax = increment * Decimal("0.10")
        steps.append(f"自用住宅用地：{yuan(increment):,} × 10% = {yuan(tax):,}（第 34 條）")
        notes.append(
            "自用住宅用地要符合：土地所有權人或配偶、直系親屬在該地辦竣戶籍登記，沒有出租或營業（第 9 條）；"
            "出售前 1 年內沒有營業或出租；房屋評定現值未達基地公告土地現值 10% 時不適用，但房屋完工滿 1 年以上不在此限；"
            "一生一次（第 34 條第 1～4 項）。用過一次後，再出售要符合一生一屋 5 個條件（第 34 條第 5 項），請逐項確認"
        )
        notes.append("10% 只適用都市土地 3 公畝、非都市 7 公畝以內的部分，超過部分按一般稅率，要分開計算（第 34 條第 1 項）")
    else:
        # 速算公式：漲價總數額 × 稅率 − 調整後前次移轉現值 × 累進差額
        rate, deduct = ("0.20", "0") if ratio < 1 else ("0.30", "0.10") if ratio < 2 else ("0.40", "0.30")
        general = increment * Decimal(rate) - adjusted * Decimal(deduct)
        base = increment * Decimal("0.20")
        cut = Decimal("0.40") if a.years > 40 else Decimal("0.30") if a.years > 30 else Decimal("0.20") if a.years > 20 else Decimal(0)
        tax = general - (general - base) * cut
        steps.append(f"漲價倍數 = {yuan(increment):,} ÷ {yuan(adjusted):,} = {ratio:.2f}（第 33 條第 1 項：未達 1 倍 20%、1～2 倍 30%、2 倍以上 40%）")
        steps.append(f"一般稅額 = {yuan(increment):,} × {Decimal(rate):.0%} − {yuan(adjusted):,} × {Decimal(deduct):.0%} = {yuan(general):,}")
        if cut:
            steps.append(f"持有 {a.years:g} 年，超過最低稅率部分減徵 {int(cut * 100)}%：{yuan(general):,} − ({yuan(general):,} − {yuan(base):,}) × {int(cut * 100)}% = {yuan(tax):,}（第 33 條第 6～8 項）")
        notes.append("若是自用住宅用地，加 --self-use 重算（10%）；出售自用住宅用地 2 年內重購，可申請重購退稅（第 35 條）")
    notes.append("金額以稅捐稽徵處核定為準；申報移轉現值以訂約日起 30 日內申報時的當期公告土地現值為準（第 30 條）")
    return {"increment": yuan(increment), "ratio": float(round(ratio, 4)), "tax": yuan(tax), "steps": steps, "notes": notes}


def income_tax(a) -> dict:
    acquired, sold = a.acquired, a.sold
    if acquired < HOUSE_LAND_REFORM:
        raise SystemExit(f"取得日 {a.acquired} 在 105 年 1 月 1 日以前，適用舊制（房屋交易所得併入綜合所得稅），本腳本不計算，請洽國稅局或會計師")
    if sold < HOUSE_LAND_2_0:
        raise SystemExit(f"交易日 {a.sold} 在 110 年 7 月 1 日以前，適用房地合一 1.0 的稅率，本腳本只算 2.0，請洽國稅局或會計師")

    expenses = a.expenses
    notes = []
    if expenses is None:
        expenses = min(yuan(Decimal(a.price) * EXPENSE_RATE), EXPENSE_CAP)
        notes.append(f"沒有提供費用，按成交價 3% 推計、最高 30 萬元：{expenses:,}（所得稅法第 14-6 條）；有單據時用實際金額")
    income = a.price - a.cost - expenses
    taxable = income - a.land_increment
    steps = [
        f"交易所得 = 成交價 {a.price:,} − 成本 {a.cost:,} − 費用 {expenses:,} = {income:,}（第 14-4 條第 1 項）",
        f"課稅餘額 = 交易所得 {income:,} − 土地漲價總數額 {a.land_increment:,} = {taxable:,}（第 14-4 條第 3 項）",
    ]

    over = lambda years: sold > add_years(acquired, years)  # noqa: E731 「超過 N 年」
    if a.self_use:
        if sold < add_years(acquired, 6):
            raise SystemExit("自住優惠要設籍、持有並居住連續滿 6 年（所得稅法第 4-5 條第 1 項第 1 款），持有期間不到 6 年不能用")
        rate = Decimal("0.10")
        tax = max(Decimal(taxable) - SELF_USE_EXEMPT, 0) * rate
        steps.append(f"自住：400 萬元以下免稅，超過部分 10%：max({taxable:,} − 4,000,000, 0) × 10% = {yuan(tax):,}（第 4-5 條第 1 項第 1 款、第 14-4 條第 3 項）")
        notes.append("自住優惠的其他條件要逐項確認：本人或配偶、未成年子女設籍並居住；交易前 6 年內沒有出租、營業或執行業務使用；6 年內沒有用過")
    else:
        if a.non_resident:
            rate = Decimal("0.35") if over(2) else Decimal("0.45")
            label = "非境內居住者：2 年以內 45%、超過 2 年 35%（第 14-4 條第 3 項第 2 款）"
        elif a.involuntary and not over(5):
            rate = Decimal("0.20")
            label = "非自願因素且持有 5 年以下 20%（第 14-4 條第 3 項第 1 款第 5 目）"
        else:
            rate = Decimal("0.15") if over(10) else Decimal("0.20") if over(5) else Decimal("0.35") if over(2) else Decimal("0.45")
            label = "持有 2 年以內 45%、超過 2 年未逾 5 年 35%、超過 5 年未逾 10 年 20%、超過 10 年 15%（第 14-4 條第 3 項第 1 款）"
        tax = max(Decimal(taxable), 0) * rate
        steps.append(f"稅率 {int(rate * 100)}%：{label}")
        steps.append(f"應納稅額 = max({taxable:,}, 0) × {int(rate * 100)}% = {yuan(tax):,}")

    if income < 0:
        notes.append(f"交易損失 {-income:,} 可以從交易日以後 3 年內的房屋、土地交易所得減除（第 14-4 條第 2 項）；有損失也要申報")
    elif taxable < 0:
        notes.append("交易所得是正的，只是減掉土地漲價總數額後沒有餘額，所以不用繳稅；這不是交易損失，不能扣抵以後的所得")
    filing = deadline(sold)
    notes.append(f"不論有無應納稅額，完成所有權移轉登記日的次日起 30 日內申報，末日 {filing}（第 14-5 條；末日遇假日順延）")
    notes.append("出售自住房地繳稅後 2 年內重購自住房地，可申請按重購價占出售價比率退稅（第 14-8 條）")
    return {
        "expenses": expenses, "income": income, "taxable_income": taxable, "rate": float(rate), "tax": yuan(tax),
        "filing_deadline": filing, "steps": steps, "notes": notes,
    }


def main():
    p = argparse.ArgumentParser(description="不動產買賣稅費試算")
    sub = p.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("buyer")
    b.add_argument("--house-value", type=int, required=True, help="房屋評定現值")
    b.add_argument("--land-value", type=int, required=True, help="公告土地現值總額（已乘面積與權利範圍）")
    b.add_argument("--land-declared", type=int, required=True, help="申報地價總額")
    b.add_argument("--contract-date", type=dt.date.fromisoformat)
    lv = sub.add_parser("land-vat")
    lv.add_argument("--current-value", type=int, required=True, help="申報移轉現值總額")
    lv.add_argument("--previous-value", type=int, required=True, help="前次移轉現值或原規定地價總額")
    lv.add_argument("--cpi", type=float, required=True, help="物價指數（百分比，例如 120）")
    lv.add_argument("--years", type=float, required=True, help="土地持有年數")
    lv.add_argument("--improvement", type=int, default=0)
    lv.add_argument("--self-use", action="store_true")
    it = sub.add_parser("income-tax")
    it.add_argument("--price", type=int, required=True)
    it.add_argument("--cost", type=int, required=True)
    it.add_argument("--land-increment", type=int, required=True, help="依公告土地現值計算的土地漲價總數額")
    it.add_argument("--expenses", type=int)
    it.add_argument("--acquired", type=dt.date.fromisoformat, required=True)
    it.add_argument("--sold", type=dt.date.fromisoformat, required=True, help="完成所有權移轉登記日")
    group = it.add_mutually_exclusive_group()
    group.add_argument("--self-use", action="store_true")
    group.add_argument("--non-resident", action="store_true")
    group.add_argument("--involuntary", action="store_true")
    for s in (b, lv, it):
        s.add_argument("--json", action="store_true")
    a = p.parse_args()

    result = {"buyer": buyer, "land-vat": land_vat, "income-tax": income_tax}[a.cmd](a)
    if a.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return
    for line in result["steps"]:
        print(line)
    for line in result["notes"]:
        print(f"提醒：{line}")


if __name__ == "__main__":
    sys.exit(main())
