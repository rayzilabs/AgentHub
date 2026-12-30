"""每年持有稅試算：房屋稅（房屋稅 2.0）與地價稅。只用標準函式庫。

用法：
  python3 holding_tax.py house --value 1800000 --city 臺北市 --use single-self|self|rent-standard|other
                               [--households 2] [--threshold 1500000] [--rate 3.2] [--months 12] [--json]
  python3 holding_tax.py land --value 10000000 [--start 2000000] [--self-use] [--json]

依據（資料截至 2026-12-29，見 references/county-rates.md）：
- 房屋稅條例第 5 條：自住 1.2%；本人、配偶、未成年子女全國只有 1 戶、自住、現值在縣市公告門檻以下 1%；
  出租申報達當地一般租金標準或繼承共有 1.5%～2.4%、其他住家用 2%～4.8%，依全國總持有戶數由縣市訂差別稅率。
- 門檻內建 116 年期（116 年 5 月開徵）已查到公告的縣市；差別稅率只內建已逐級核對的臺北市、新北市、臺中市、高雄市。
  其他縣市要用 --threshold、--rate 提供。
- 土地稅法第 16、17 條：地價稅基本 10‰，超過累進起點地價依倍數累進 15‰～55‰；自用住宅用地 2‰。
- 金額四捨五入到元。
"""
from __future__ import annotations

import argparse
import json
import sys
from decimal import ROUND_HALF_UP, Decimal

PERIOD = "116 年期"
# 116 年期全國單一自住房屋現值一定金額（元）
THRESHOLDS = {
    "臺北市": 3_091_400, "新北市": 2_322_200, "桃園市": 1_817_100, "臺中市": 1_526_400, "臺南市": 1_565_000,
    "高雄市": 2_151_100, "基隆市": 1_333_000, "新竹市": 1_825_500, "新竹縣": 1_791_500, "苗栗縣": 1_650_900,
    "雲林縣": 1_851_800, "屏東縣": 1_292_600, "花蓮縣": 1_362_900, "澎湖縣": 1_986_100, "連江縣": 1_046_700,
}
MEDIA_ONLY = {"基隆市", "新竹縣"}  # 只查到媒體彙整，還沒有縣市公告原文佐證
# 臺北市 114～116 年期單一自住稅基逐年折減 30%、20%、10%（臺北市房屋稅徵收率表註 1，117 年期起不再折減）
TAIPEI_SINGLE_SELF_CUT = Decimal("0.10")
LOW_VALUE_EXEMPT = 200_000  # 第 15 條第 1 項第 9 款的 10 萬元會隨標準價格重評調整，各縣市約 10～11 萬，抓寬一點提醒
# 自 113 年 7 月 1 日起的差別稅率：(全國戶數上限, 稅率%)，最後一級上限 None；已逐級核對的縣市共用同一組級距
DIFF_RATE_CITIES = {"臺北市", "新北市", "臺中市", "高雄市"}
DIFF_TIERS = {
    "other": [(2, Decimal("3.2")), (4, Decimal("3.8")), (6, Decimal("4.2")), (None, Decimal("4.8"))],
    "rent-standard": [(4, Decimal("1.5")), (6, Decimal("2.0")), (None, Decimal("2.4"))],
}
USE_LABEL = {
    "single-self": "全國單一自住", "self": "自住或公益出租", "rent-standard": "出租達一般租金標準或繼承共有", "other": "其他住家用",
}


def yuan(value) -> int:
    return int(Decimal(value).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def wan(amount: int) -> str:
    w, rest = divmod(amount, 10_000)
    return f"{w}萬{rest:,}" if rest else f"{w}萬"


def house(a) -> dict:
    city = a.city.strip().replace("台", "臺")
    notes = []
    base = Decimal(a.value)
    if a.use == "self":
        rate = Decimal("1.2")
        basis = "自住或公益出租人出租 1.2%（房屋稅條例第 5 條第 1 項第 1 款第 1 目）"
        if city == "臺北市":
            notes.append(f"臺北市公益出租人出租的房屋，{PERIOD}稅基折減 12.5%（相當稅率 1.05%，臺北市房屋稅徵收率表註 3）；一般自住不折減")
    elif a.use == "single-self":
        threshold = a.threshold or THRESHOLDS.get(city)
        if threshold is None:
            raise SystemExit(f"{city} 的 {PERIOD}單一自住門檻沒有內建，請查縣市公告後用 --threshold 提供（元）")
        source = "使用者提供" if a.threshold else f"{city} {PERIOD}{'媒體彙整，尚待縣市公告原文核對' if city in MEDIA_ONLY else '公告'}"
        within = a.value <= threshold
        rate = Decimal("1") if within else Decimal("1.2")
        basis = "全國單一自住且現值在門檻以下 1%，超過門檻 1.2%（房屋稅條例第 5 條第 1 項第 1 款第 1 目但書）"
        notes.append(f"門檻 {wan(threshold)} 元（{source}）；房屋現值 {a.value:,} 元{'在門檻以下' if within else '超過門檻'}")
        if within and city == "臺北市":
            base = base * (1 - TAIPEI_SINGLE_SELF_CUT)
            notes.append(f"臺北市 {PERIOD}單一自住稅基折減 10%（相當稅率 0.9%，臺北市房屋稅徵收率表註 1；117 年期起不再折減）")
    else:
        if a.rate is not None:
            rate = Decimal(str(a.rate))
            basis = f"使用者提供的 {city} 稅率"
        else:
            if city not in DIFF_RATE_CITIES:
                raise SystemExit(f"{city} 的差別稅率沒有內建，請查縣市稅捐處公告或稅單，用 --rate 提供（百分比）")
            if not a.households:
                raise SystemExit("請用 --households 提供納稅義務人本人全國持有的同類應稅住家用房屋戶數（配偶名下的不合併）")
            rate = next(r for cap, r in DIFF_TIERS[a.use] if cap is None or a.households <= cap)
            basis = f"{city} 自 113 年 7 月 1 日起的差別稅率，納稅義務人全國 {a.households} 戶（房屋稅條例第 5 條第 2 項，見 references/county-rates.md）"
    if a.value <= LOW_VALUE_EXEMPT:
        notes.append("自然人持有現值 10 萬元以下（依標準價格重評調整，各縣市金額不同）的住家用房屋，全國合計 3 戶以內免徵（房屋稅條例第 15 條第 1 項第 9 款），請查縣市公告的調整後金額")
    if a.months != 12:
        notes.append("按月計算只適用當期新建、增建、改建完成或拆除的房屋（房屋稅條例第 6-1 條第 2 項）；年中買賣由 2 月末日的所有人繳整期，雙方再依契約按交屋日分攤")
    tax = base * rate / 100 * a.months / 12
    shown = f"{a.value:,}" if base == a.value else f"{a.value:,} × (1 − 10%)"
    return {
        "use": USE_LABEL[a.use], "rate": float(rate / 100), "tax": yuan(tax), "basis": basis,
        "steps": [f"房屋稅 = 現值 {shown} × {rate}% × {a.months} ÷ 12 = {yuan(tax):,}"],
        "notes": notes + [
            "要適用自住或出租稅率，要在每期開徵 40 日前（3 月 22 日前）申報，逾期從下一期適用（房屋稅條例第 7 條第 2 項）",
            "實際稅額以稅單為準；現值是房屋評定現值，不是成交價",
        ],
    }


def land(a) -> dict:
    if a.self_use:
        tax = Decimal(a.value) * Decimal("0.002")
        steps = [f"自用住宅用地 2‰：{a.value:,} × 2‰ = {yuan(tax):,}（土地稅法第 17 條）"]
        notes = ["自用住宅用地要在開徵 40 日前（9 月 22 日前）申請，逾期從次年適用（土地稅法第 41 條）；本人、配偶、未成年受扶養親屬以 1 處為限"]
    else:
        if not a.start:
            raise SystemExit("請用 --start 提供土地所在縣市的累進起點地價（地價稅單或稅捐處公告）")
        start = Decimal(a.start)
        value = Decimal(a.value)
        tax = min(value, start) * Decimal("0.010")
        steps = [f"累進起點地價以內 {yuan(min(value, start)):,} × 10‰"]
        # 超過累進起點地價的部分，依超過的倍數分段：未達 5 倍 15‰、5～10 倍 25‰、10～15 倍 35‰、15～20 倍 45‰、20 倍以上 55‰
        excess = value - start
        for low, high, permille in [(0, 5, 15), (5, 10, 25), (10, 15, 35), (15, 20, 45), (20, None, 55)]:
            top = excess if high is None else min(excess, start * high)
            part = top - start * low
            if part <= 0:
                break
            tax += part * permille / 1000
            steps.append(f"超過起點 {low}～{high or '以上'} 倍部分 {yuan(part):,} × {permille}‰")
        steps.append(f"地價稅合計 {yuan(tax):,}（土地稅法第 16 條）")
        notes = ["地價總額是同一縣市內所有土地合併計算（土地稅法第 15 條）；自用住宅用地可申請 2‰（第 17 條）"]
    notes.append("每年 8 月 31 日為納稅義務基準日，11 月 1 日起一個月內徵收（土地稅法第 40 條）")
    return {"tax": yuan(tax), "steps": steps, "notes": notes}


def main():
    p = argparse.ArgumentParser(description="房屋稅與地價稅試算")
    sub = p.add_subparsers(dest="cmd", required=True)
    h = sub.add_parser("house")
    h.add_argument("--value", type=int, required=True, help="房屋評定現值（課稅現值）")
    h.add_argument("--city", required=True)
    h.add_argument("--use", choices=USE_LABEL, required=True)
    h.add_argument("--households", type=int)
    h.add_argument("--threshold", type=int, help="單一自住門檻（元），縣市沒有內建時提供")
    h.add_argument("--rate", type=float, help="稅率（百分比），差別稅率沒有內建時提供")
    h.add_argument("--months", type=int, default=12, help="當期新建、增建、改建完成或拆除時的課稅月數；年中買賣不按月")
    ld = sub.add_parser("land")
    ld.add_argument("--value", type=int, required=True, help="同一縣市內的課稅地價總額")
    ld.add_argument("--start", type=int, help="累進起點地價")
    ld.add_argument("--self-use", action="store_true")
    for s in (h, ld):
        s.add_argument("--json", action="store_true")
    a = p.parse_args()

    result = house(a) if a.cmd == "house" else land(a)
    if a.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return
    if a.cmd == "house":
        print(f"{result['use']}：稅率 {result['rate']:.1%}，{result['basis']}")
    for line in result["steps"]:
        print(line)
    for line in result["notes"]:
        print(f"提醒：{line}")


if __name__ == "__main__":
    sys.exit(main())
