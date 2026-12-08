"""對方提供財報時的財務比率（離線）。

流動比率 = 流動資產 ÷ 流動負債；速動比率 =（流動資產 − 存貨）÷ 流動負債；負債比率 = 負債總額 ÷ 資產總額；
我方採購占對方營收 = 我方一年預計採購金額 ÷ 對方年營收。四捨五入到小數兩位；分母是 0 或沒給時回 null 並說明。
改寫自 davideldersveld/Finance-for-Cowork（MIT）screen-new-supplier 的比率公式。

數字來自對方提供的財報，未經查核；比率只是證據，不是信用評分，也不設及格門檻。

用法：python3 ratios.py --current-assets 1200000 --current-liabilities 1000000 [--inventory 300000]
      [--total-liabilities N --total-assets N] [--revenue N --annual-spend N] [--json]
"""
import argparse
import json
from decimal import ROUND_HALF_UP, Decimal

FIELDS = {
    "current_assets": "流動資產", "current_liabilities": "流動負債", "inventory": "存貨",
    "total_liabilities": "負債總額", "total_assets": "資產總額", "revenue": "對方年營收", "annual_spend": "我方一年預計採購金額",
}
LABELS = {"current_ratio": "流動比率", "quick_ratio": "速動比率", "debt_ratio": "負債比率", "dependency": "我方採購占對方營收"}


def ratio(numerator, denominator, name, denominator_label, notes):
    if numerator is None or denominator is None:
        return None
    if denominator == 0:
        notes.append(f"{denominator_label}是 0，{name}算不出來")
        return None
    return float((Decimal(str(numerator)) / Decimal(str(denominator))).quantize(Decimal("0.01"), ROUND_HALF_UP))


def compute(v):
    notes = []
    current_assets, current_liabilities = v["current_assets"], v["current_liabilities"]
    quick_assets = None if current_assets is None else current_assets - (v["inventory"] or 0)
    result = {
        "current_ratio": ratio(current_assets, current_liabilities, LABELS["current_ratio"], "流動負債", notes),
        "quick_ratio": ratio(quick_assets, current_liabilities, LABELS["quick_ratio"], "流動負債", notes),
        "debt_ratio": ratio(v["total_liabilities"], v["total_assets"], LABELS["debt_ratio"], "資產總額", notes),
        "dependency": ratio(v["annual_spend"], v["revenue"], LABELS["dependency"], "對方年營收", notes),
    }
    missing = [label for key, label in FIELDS.items() if v[key] is None and key != "inventory"]
    if missing:
        notes.append("沒有提供：" + "、".join(missing) + "，相關比率回 null")
    notes.append("數字來自對方提供的財報，未經查核")
    result["notes"] = notes
    return result


def main():
    parser = argparse.ArgumentParser(description="對方提供財報時的財務比率")
    for key, label in FIELDS.items():
        parser.add_argument("--" + key.replace("_", "-"), type=float, default=None, help=f"{label}（元）")
    parser.add_argument("--json", action="store_true", help="輸出 JSON")
    args = vars(parser.parse_args())
    for key, label in FIELDS.items():
        if args[key] is not None and args[key] < 0:
            parser.error(f"--{key.replace('_', '-')}（{label}）不能是負數")
    result = compute(args)
    if args["json"]:
        print(json.dumps(result, ensure_ascii=False))
        return
    for key, label in LABELS.items():
        print(f"{label}：{'算不出來' if result[key] is None else f'{result[key]:.2f}'}")
    for note in result["notes"]:
        print(f"註：{note}")


if __name__ == "__main__":
    main()
