"""溫室氣體盤查與碳費試算（離線）。係數從 ../references/emission-factors.json 讀。

calc：讀活動數據 CSV（欄位 source,kind,item,amount,lhv,market_ef,leak_rate；後三欄可留空），逐列算公噸 CO2e。
  - stationary／mobile（燃料燃燒）：用量 × 低位熱值 × 4.1868×10⁻⁹ ×（CO2 + CH4 × GWP + N2O × GWP）÷ 1000
    （環境部 113 年 2 月 22 日環部氣字第1139101260號公告備註的公式）。有 lhv 就用使用者提供的熱值。
  - electricity：度數 × 能源署電力排碳係數 ÷ 1000（位置基礎）；有 market_ef（公斤 CO2e／度）時另算市場基礎。
  - refrigerant：公斤 × GWP ÷ 1000；有 leak_rate 時公斤是原始填充量，乘逸散率。混合冷媒依成分比例加權。
  - septic：BOD 公斤 × 0.6 × 0.5 × CH4 GWP ÷ 1000（環境部公告附表三）。
  每列四捨五入到小數第 3 位（溫室氣體排放量盤查登錄及查驗管理辦法第 4 條），合計用各列的結果加總，與報表逐列加總一致。
carbon-fee：碳費收費辦法第 3、5、6、9 條。
改寫自 takusaotome/claude-skills-library（MIT）esg-reporter 的 calculate_emissions.py 結構。

結果是估算，不是查證結果。

用法：python3 ghg_calc.py calc activity.csv [--json]
      python3 ghg_calc.py carbon-fee --emissions 40000 [--rate general|A|B] [--high-leakage --period 1]
             [--domestic-credits 2000] [--json]
"""
import argparse
import csv
import decimal
import json
import math
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

FACTORS = json.loads((Path(__file__).resolve().parent.parent / "references" / "emission-factors.json").read_text(encoding="utf-8"))
DISCLAIMER = "估算，不是查證結果：係數依" + FACTORS["sources"]["combustion"] + "與能源署電力排碳係數，熱值未提供時用能源署能源產品單位熱值表"
COMBUSTION_SOURCE = FACTORS["sources"]["combustion"]
FEE = FACTORS["carbon_fee"]
REQUIRED_COLUMNS = ("source", "kind", "item", "amount")
SCOPE = {"stationary": 1, "mobile": 1, "refrigerant": 1, "septic": 1, "electricity": 2}
KIND_LABEL = {"stationary": "固定燃燒", "mobile": "移動燃燒"}
RATES = FEE["rates"]
K_VALUE = FEE["k_value"]
LEAKAGE_FACTOR = {int(k): Decimal(str(v)) for k, v in FEE["leakage_factor"].items()}


def d(x):
    return Decimal(str(x))


def r3(x):
    return d(x).quantize(Decimal("0.001"), ROUND_HALF_UP)


def num(row, key, line, required=False):
    raw = (row.get(key) or "").strip()
    if not raw:
        if required:
            raise SystemExit(f"第 {line} 列缺 {key}")
        return None
    try:
        value = d(raw.replace(",", ""))
    except ArithmeticError:
        raise SystemExit(f"第 {line} 列的 {key}「{raw}」不是數字")
    if value < 0:
        raise SystemExit(f"第 {line} 列的 {key} 不能是負數")
    return value


def decimal_arg(raw):
    try:
        value = Decimal(raw.replace(",", ""))
    except decimal.InvalidOperation:
        value = None
    if value is None or not value.is_finite():
        raise argparse.ArgumentTypeError(f"「{raw}」不是數字")
    return value


def unknown(kind, item, names):
    raise SystemExit(f"不認得 {kind} 的項目「{item}」，可用：{'、'.join(names)}")


def combustion(kind, item, amount, lhv):
    table = FACTORS[kind]
    if item not in table:
        unknown(kind, item, table)
    f = table[item]
    fuel = item.split("-")[0]
    if lhv is None:
        hv = FACTORS["heating_values"][fuel]
        lhv, hv_source = d(hv["kcal"]), f"低位熱值 {hv['kcal']:,} 千卡／{hv['unit']}（能源署能源產品單位熱值表）"
    else:
        hv_source = f"使用者提供的低位熱值 {lhv:,} 千卡"
    gwp = FACTORS["gwp"]
    per_tj = d(f["co2"]) + d(f["ch4"]) * d(gwp["CH4"]) + d(f["n2o"]) * d(gwp["N2O"])
    kg = amount * lhv * d(FACTORS["kcal_to_tj"]) * per_tj
    return kg / 1000, f"{COMBUSTION_SOURCE}（{KIND_LABEL[kind]}，{item}）；{hv_source}"


def refrigerant_gwp(item):
    """回傳（GWP，出處，說明）；GWP 是 None 表示不屬於盤查範圍。"""
    if item in FACTORS["not_inventoried"]:
        return None, "盤查辦法第 3 條", FACTORS["not_inventoried"][item]
    gas = FACTORS["refrigerant_aliases"].get(item, item)
    if gas in FACTORS["gwp"]:
        gwp = FACTORS["gwp"][gas]
        return d(gwp), f"{gas} GWP {gwp:,}", FACTORS["gwp_note"] if gwp == 0 else None
    if item in FACTORS["refrigerant_blends"]:
        parts = FACTORS["refrigerant_blends"][item]
        total = sum(d(FACTORS["gwp"][g]) * d(share) for g, share in parts.items())
        mix = " + ".join(f"{g} {FACTORS['gwp'][g]:,} × {share:.0%}" for g, share in parts.items())
        return total, f"{item} GWP {total.normalize():,}（{mix}）", None
    names = [*FACTORS["refrigerant_aliases"], *FACTORS["refrigerant_blends"], *FACTORS["not_inventoried"]]
    unknown("refrigerant", item, names)


def calc_row(row, line):
    kind, item = (row.get("kind") or "").strip(), (row.get("item") or "").strip()
    if kind not in SCOPE:
        raise SystemExit(f"第 {line} 列的 kind「{kind}」不認得，可用：{'、'.join(SCOPE)}")
    amount = num(row, "amount", line, required=True)
    market = note = None
    if kind in KIND_LABEL:
        tonnes, source = combustion(kind, item, amount, num(row, "lhv", line))
    elif kind == "electricity":
        if item not in FACTORS["electricity_types"]:
            unknown(kind, item, FACTORS["electricity_types"])
        year = FACTORS["electricity"]["latest"]
        ef = FACTORS["electricity"][year][FACTORS["electricity_types"][item]]
        tonnes = amount * d(ef) / 1000
        source = f"能源署 {year} 年度電力排碳係數 {ef} 公斤 CO2e／度（{item}）"
        market_ef = num(row, "market_ef", line)
        if market_ef is not None:
            market = r3(amount * market_ef / 1000)
    elif kind == "refrigerant":
        gwp, source, note = refrigerant_gwp(item)
        leak = num(row, "leak_rate", line)
        if leak is not None and leak > 1:
            raise SystemExit(f"第 {line} 列的 leak_rate 要用小數，3% 填 0.03")
        kg = amount * leak if leak is not None else amount
        if gwp is None:
            tonnes = Decimal(0)
        else:
            tonnes = kg * gwp / 1000
            source = f"環境部公告附表四：{source}" + (f"；原始填充量 × 逸散率 {leak}" if leak is not None else "；補充量")
    else:
        if item != "化糞池":
            unknown(kind, item, ["化糞池"])
        s, gwp = FACTORS["septic"], FACTORS["gwp"]["CH4"]
        tonnes = amount * d(s["bo_per_bod"]) * d(s["mcf"]) * d(gwp) / 1000
        source = f"環境部公告附表三：BOD × {s['bo_per_bod']} × 化糞池 MCF {s['mcf']} × CH4 GWP {gwp}"
    out = {
        "source_name": (row.get("source") or "").strip(), "kind": kind, "item": item, "amount": float(amount),
        "scope": SCOPE[kind], "tco2e": float(r3(tonnes)), "source": source,
    }
    if market is not None:
        out["tco2e_market"] = float(market)
    if note:
        out["note"] = note
    return out


def calc(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        missing = [c for c in REQUIRED_COLUMNS if c not in (reader.fieldnames or [])]
        if missing:
            raise SystemExit(f"CSV 表頭缺 {'、'.join(missing)}，表頭要是 source,kind,item,amount,lhv,market_ef,leak_rate")
        rows = []
        for i, row in enumerate(reader, start=2):
            if None in row:  # DictReader 把多出來的欄位放在 None 底下
                raise SystemExit(f"第 {i} 列的欄位比表頭多：數字的千分位逗號要拿掉，或整個數字加引號（例如 \"100,000\"）")
            rows.append(calc_row(row, i))
    if not rows:
        raise SystemExit("CSV 沒有資料列")
    total = lambda xs: float(r3(sum((d(x) for x in xs), Decimal(0))))
    scope1 = total(r["tco2e"] for r in rows if r["scope"] == 1)
    elec = [r for r in rows if r["scope"] == 2]
    scope2 = total(r["tco2e"] for r in elec)
    has_market = any("tco2e_market" in r for r in elec)
    scope2_market = total(r.get("tco2e_market", r["tco2e"]) for r in elec) if has_market else None
    totals = {
        "scope1": scope1, "scope2_location": scope2, "scope2_market": scope2_market,
        "total_location": total([scope1, scope2]),
        "total_market": total([scope1, scope2_market]) if has_market else None,
    }
    return {"rows": rows, "totals": totals, "disclaimer": DISCLAIMER}


def carbon_fee(a):
    emissions = a.emissions
    notes = []
    if emissions < K_VALUE:
        notes.append("全廠直接排放加用電間接排放年合計未達 2.5 萬公噸 CO2e，不是碳費徵收對象（碳費收費辦法第 3 條）")
        return {"subject": False, "fee": 0, "notes": notes}
    if a.high_leakage and a.period not in LEAKAGE_FACTOR:
        raise SystemExit("高碳洩漏風險要指定 --period 1、2 或 3（碳費收費辦法第 6 條）")
    k, factor = (0, LEAKAGE_FACTOR[a.period]) if a.high_leakage else (K_VALUE, Decimal(1))
    chargeable = r3((emissions - k) * factor)
    deduction = Decimal(0)
    if a.domestic_credits:
        # 不四捨五入：先進位會讓扣除額超過 10% 上限
        deduction = min(a.domestic_credits * d(FEE["domestic_credit_ratio"]), chargeable * d(FEE["domestic_credit_cap"]))
        notes.append(f"國內減量額度扣除比率 {FEE['domestic_credit_ratio']}，上限為收費排放量的 {FEE['domestic_credit_cap']:.0%}（碳費收費辦法第 9 條）")
    rate = RATES[a.rate]
    fee = math.floor((chargeable - deduction) * rate)
    notes.append("收費排放量 =（年排放量 − K 值）× 排放量調整係數，四捨五入到小數第 3 位；費額小數無條件捨去（碳費收費辦法第 5 條）")
    if a.high_leakage:
        notes.append("高碳洩漏風險：K 值為零，調整係數依期別（碳費收費辦法第 5、6 條），要有核定的自主減量計畫並經認定")
    if a.rate != "general":
        notes.append("優惠費率要有核定的自主減量計畫並達指定削減率")
    notes.append(f"費率：一般 {RATES['general']} 元、優惠 A {RATES['A']} 元、優惠 B {RATES['B']} 元（{FEE['source']}）")
    return {
        "subject": True, "emissions": float(emissions), "k_value": k, "adjustment_factor": float(factor),
        "chargeable": float(chargeable), "deduction": float(deduction), "rate": rate, "fee": fee,
        "notes": notes, "disclaimer": "估算，不是主管機關核定的碳費",
    }


def main():
    parser = argparse.ArgumentParser(description="溫室氣體盤查與碳費試算")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("calc", help="依活動數據 CSV 算排放量")
    p.add_argument("csv")
    p.add_argument("--json", action="store_true")
    p = sub.add_parser("carbon-fee", help="碳費試算")
    p.add_argument("--emissions", type=decimal_arg, required=True, help="年排放量（公噸 CO2e，全廠直接加用電間接）")
    p.add_argument("--rate", choices=list(RATES), default="general")
    p.add_argument("--high-leakage", action="store_true", help="經認定屬高碳洩漏風險")
    p.add_argument("--period", type=int, help="高碳洩漏的期別 1、2、3")
    p.add_argument("--domestic-credits", type=decimal_arg, default=Decimal(0), help="國內減量額度（公噸）")
    p.add_argument("--json", action="store_true")
    a = parser.parse_args()
    if a.cmd == "carbon-fee" and (a.emissions < 0 or a.domestic_credits < 0):
        parser.error("排放量與減量額度不能是負數")
    result = calc(a.csv) if a.cmd == "calc" else carbon_fee(a)
    if a.json:
        print(json.dumps(result, ensure_ascii=False))
        return
    if a.cmd == "calc":
        for r in result["rows"]:
            print(f"範疇{r['scope']}　{r['source_name']}　{r['item']}　{r['tco2e']:.3f} 公噸 CO2e　（{r['source']}）")
        for k, v in result["totals"].items():
            if v is not None:
                print(f"{k}：{v:.3f} 公噸 CO2e")
        print(result["disclaimer"])
    else:
        print(f"應繳碳費：{result['fee']:,} 元")
        for n in result["notes"]:
            print(f"註：{n}")


if __name__ == "__main__":
    main()
