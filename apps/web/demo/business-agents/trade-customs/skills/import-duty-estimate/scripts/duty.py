"""進口稅費與到岸成本試算（離線）。

完稅價格（關稅法第 29 條）＝交易價格＋運至輸入口岸的運費＋保險費：FOB 要加運費與保險費，CFR 要加保險費，CIF 已含。
外幣按報關匯率換算（關稅法第 39 條，財政部關務署每旬公告）。
關稅：從價＝完稅價格 × 稅率；從量＝每單位金額 × 數量；兩者都給（稅則寫「或…從高」）時取高者。
貨物稅稅基＝完稅價格＋關稅（貨物稅條例第 18 條）。
營業稅稅基＝完稅價格＋關稅＋貨物稅＋菸酒稅與菸品健康福利捐（加值型及非加值型營業稅法第 20 條），稅率預設 5%。
推廣貿易服務費：使用者提供比率才算（貿易法第 21 條只定上限萬分之四‧二五），以完稅價格估算；
未逾新臺幣 100 元免收（經濟部國際貿易署〈推廣貿易服務費免收項目範圍〉第八點），以整張報單判斷。
每一項四捨五入到元；實際金額以海關稅單為準。稅率要用 taiwan_trade__get_tariff 查到的數字，不要憑印象填。
改寫自 mochistudio-vn/kitviet（MIT）tinh-landed-cost 的拆法（要付的錢與成本分開、營業稅能扣抵就不算成本）。

用法：python3 duty.py --terms FOB --value 3000 --freight 200 --insurance 10 --fx 32 --duty-rate 5
      [--specific-duty 38 --quantity 100] [--commodity-tax-rate 15] [--tobacco-alcohol-tax 2600]
      [--trade-fee-rate 0.04] [--vat-rate 5]
      [--vat-creditable yes|no] [--other-costs 8000] [--units 500] [--json]
"""
import argparse
import json
from decimal import ROUND_HALF_UP, Decimal

TERMS = ("FOB", "CFR", "CIF")
TRADE_FEE_EXEMPT_MAX = 100


def dec(value) -> Decimal:
    return Decimal(str(value or 0))


def won(value) -> int:
    return int(dec(value).quantize(Decimal("1"), ROUND_HALF_UP))


def pct(base, rate) -> Decimal:
    return dec(base) * dec(rate) / Decimal(100)


def compute(a):
    notes = []
    value, fx, freight, insurance = dec(a["value"]), dec(a["fx"]), dec(a["freight"]), dec(a["insurance"])
    if a["terms"] == "FOB":
        cif = value + freight + insurance
    elif a["terms"] == "CFR":
        cif = value + insurance
    else:
        cif = value
    customs_value = won(cif * fx)

    ad_valorem = won(pct(customs_value, a["duty_rate"])) if a["duty_rate"] is not None else None
    specific = won(dec(a["specific_duty"]) * dec(a["quantity"])) if a["specific_duty"] is not None else None
    duty = max(x for x in (ad_valorem, specific) if x is not None)
    if ad_valorem is not None and specific is not None:
        notes.append(f"從價 {ad_valorem:,} 元、從量 {specific:,} 元，取高者")

    commodity_tax = won(pct(customs_value + duty, a["commodity_tax_rate"])) if a["commodity_tax_rate"] else 0
    tobacco_alcohol = won(a["tobacco_alcohol_tax"])
    vat_base = customs_value + duty + commodity_tax + tobacco_alcohol
    vat = won(pct(vat_base, a["vat_rate"]))
    trade_fee = won(pct(customs_value, a["trade_fee_rate"])) if a["trade_fee_rate"] is not None else None
    if trade_fee is None:
        notes.append("推廣貿易服務費沒有算：請提供目前的收取比率（--trade-fee-rate），或在稅單上看實際金額")
    elif trade_fee <= TRADE_FEE_EXEMPT_MAX:
        notes.append(f"推廣貿易服務費 {trade_fee:,} 元未逾 100 元，免收（以整張報單合計判斷；同一張報單有多項貨品時要合計後再看）")
        trade_fee = 0
    taxes = duty + commodity_tax + tobacco_alcohol
    payable = taxes + vat + (trade_fee or 0)

    other = won(a["other_costs"])
    cost_wo_vat = customs_value + taxes + (trade_fee or 0) + other
    landed = {"yes": cost_wo_vat, "no": cost_wo_vat + vat}.get(a["vat_creditable"])
    if landed is None:
        notes.append("還不知道進口營業稅能不能扣抵銷項稅額：一般營業人通常可以扣抵、不算成本；個人或免稅營業人要算進成本。先問清楚再定到岸成本")
    per_unit = float((dec(landed) / dec(a["units"])).quantize(Decimal("0.01"), ROUND_HALF_UP)) if landed is not None and a["units"] else None
    result = {
        "terms": a["terms"], "customs_value": customs_value, "duty": duty, "commodity_tax": commodity_tax,
        "tobacco_alcohol_tax": tobacco_alcohol, "vat_base": vat_base, "vat": vat, "trade_fee": trade_fee, "payable_total": payable,
        "landed_cost": landed, "landed_cost_if_creditable": cost_wo_vat, "landed_cost_if_not_creditable": cost_wo_vat + vat,
        "landed_cost_per_unit": per_unit,
    }
    if a["fx"] == 1:
        notes.append("匯率是 1：金額已是新臺幣，或還沒填報關匯率（--fx）")
    notes.append("每項四捨五入到元，實際以海關稅單為準；機動稅率、反傾銷稅、商港服務費、報關行費用沒有算進稅費（後兩者可放 --other-costs）")
    result["notes"] = notes
    return result


def main():
    p = argparse.ArgumentParser(description="進口稅費與到岸成本試算")
    p.add_argument("--terms", required=True, help="FOB、CFR 或 CIF（其他條件先換算成這三種）")
    p.add_argument("--value", type=float, required=True, help="發票金額（外幣或新臺幣）")
    p.add_argument("--freight", type=float, help="運至輸入口岸的運費（和 --value 同幣別）")
    p.add_argument("--insurance", type=float, help="保險費（和 --value 同幣別）")
    p.add_argument("--fx", type=float, default=1.0, help="報關匯率（新臺幣／外幣），預設 1")
    p.add_argument("--duty-rate", type=float, help="從價關稅稅率（%）")
    p.add_argument("--specific-duty", type=float, help="從量關稅（新臺幣／每單位）")
    p.add_argument("--quantity", type=float, help="從量關稅的數量（單位照稅則，例如 KGM）")
    p.add_argument("--commodity-tax-rate", type=float, help="貨物稅稅率（%）")
    p.add_argument("--tobacco-alcohol-tax", type=float, help="菸酒稅與菸品健康福利捐合計（新臺幣，依菸酒稅法從量算好再填）")
    p.add_argument("--trade-fee-rate", type=float, help="推廣貿易服務費收取比率（%）")
    p.add_argument("--vat-rate", type=float, default=5.0, help="營業稅稅率（%），預設 5")
    p.add_argument("--vat-creditable", choices=["yes", "no"], help="進口營業稅能不能扣抵")
    p.add_argument("--other-costs", type=float, help="其他到岸後費用（新臺幣，例如報關費、內陸運費、商港服務費）")
    p.add_argument("--units", type=float, help="件數，用來算每件成本")
    p.add_argument("--json", action="store_true", help="輸出 JSON")
    a = vars(p.parse_args())
    a["terms"] = a["terms"].upper()
    if a["terms"] not in TERMS:
        p.error("--terms 只接受 FOB、CFR、CIF；其他貿易條件請先換算成到達台灣口岸的價格（見 references/duty-basics.md）")
    for key, v in a.items():
        if isinstance(v, float) and v < 0:
            p.error(f"--{key.replace('_', '-')} 不能是負數")
    for key in ("fx", "quantity", "units"):
        if a[key] == 0:
            p.error(f"--{key} 不能是 0")
    if a["terms"] == "FOB" and a["freight"] is None:
        p.error("FOB 要加運至輸入口岸的運費：請提供 --freight（不知道就先問貨代報價，不要自己假設）")
    if a["terms"] in ("FOB", "CFR") and a["insurance"] is None:
        p.error("FOB／CFR 要加保險費：請提供 --insurance（沒有投保也要填實際情況，海關可能另行核估）")
    if a["duty_rate"] is None and a["specific_duty"] is None:
        p.error("請提供 --duty-rate 或 --specific-duty（用 taiwan_trade__get_tariff 查）")
    if a["specific_duty"] is not None and a["quantity"] is None:
        p.error("從量關稅要提供數量 --quantity")
    result = compute(a)
    if a["json"]:
        print(json.dumps(result, ensure_ascii=False))
        return
    labels = {"customs_value": "完稅價格", "duty": "關稅", "commodity_tax": "貨物稅", "tobacco_alcohol_tax": "菸酒稅與健康福利捐",
              "vat_base": "營業稅稅基", "vat": "營業稅",
              "trade_fee": "推廣貿易服務費", "payable_total": "進口時要繳的稅費合計", "landed_cost": "到岸成本",
              "landed_cost_if_creditable": "到岸成本（營業稅可扣抵）", "landed_cost_if_not_creditable": "到岸成本（營業稅不可扣抵）",
              "landed_cost_per_unit": "每件成本"}
    for key, label in labels.items():
        if result[key] is not None:
            print(f"{label}：{result[key]:,} 元")
    for n in result["notes"]:
        print("- " + n)


if __name__ == "__main__":
    main()
