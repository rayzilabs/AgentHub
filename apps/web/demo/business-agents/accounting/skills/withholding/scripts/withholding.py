"""非薪資所得的扣繳稅款與二代健保補充保費。只用標準函式庫。薪資（含兼職、獎金）請人資顧問算。

用法：
  python3 withholding.py --type professional --amount 50000 [--non-resident] [--no-nhi] [--paid-on 2026-12-15] [--json]
  python3 withholding.py --type professional --net 45000      # 稅款與補充保費由公司負擔，回推給付總額

類別（--type）：
  professional  執行業務報酬（格式代號 9A，例如設計師、顧問、律師、會計師以個人身分收的報酬）
  author        稿費、版稅、樂譜、作曲、編劇、漫畫、講演鐘點費（9B）
  rent          租金（51）
  interest      利息
  royalty       權利金
  commission    佣金
  prize         競技、競賽、機會中獎獎金（91，政府獎券除外）
  dividend      股利（公司分配給股東）
  other         其他所得（92）：居住者不扣繳、不扣補充保費，只要 1 月列單申報免扣繳憑單；非居住者請會計師判斷

依據（資料截至 2026-12-03）：
- 居住者（境內居住個人、境內有固定營業場所的營利事業）：佣金、利息、租金、權利金、競賽獎金、執行業務報酬 10％；
  每次應扣稅額不超過 2,000 元免扣（各類所得扣繳率標準第 2 條、第 13 條）。公司分配給居住者的股利不扣繳。
- 非居住者（境外個人、境內無固定營業場所的營利事業）：上述各類 20％、股利 21％，沒有 2,000 元免扣；
  個人稿費、版稅、講演鐘點費等每次 5,000 元以下免扣（第 3 條第 8 款）。
- 二代健保補充保費 2.11％：執行業務收入、股利、利息、租金單次給付達 2 萬元才扣，單次超過 1,000 萬元的部分不扣
  （全民健康保險法第 31 條、扣取及繳納補充保險費辦法第 4 條；費率見健保署公告）。佣金、權利金、競賽獎金不扣。
  非居住者通常不是健保保險對象，不扣；對方是職業工會會員或專技人員自行執業並提出證明者，用 --no-nhi。
- 期限：扣繳稅款次月 10 日前繳納（所得稅法第 92 條第 1 項）；非居住者自代扣之日起 10 日內繳納並申報（同條第 2 項）；
  補充保費給付日次月底前繳納。本腳本的日期未含假日順延，請用 taiwan_holidays__add_workdays 判斷。
- 金額四捨五入到元。
"""
import argparse
import calendar
import datetime as dt
import json
import sys
from decimal import ROUND_HALF_UP, Decimal

NHI_RATE = Decimal("0.0211")
NHI_MIN = 20_000
NHI_CAP = 10_000_000
EXEMPT_TAX = 2_000
AUTHOR_NONRESIDENT_EXEMPT = 5_000

# 類別 → (居住者稅率, 非居住者稅率, 是否扣補充保費, 中文名稱)
TYPES = {
    "professional": ("0.10", "0.20", True, "執行業務報酬"),
    "author": ("0.10", "0.20", True, "稿費、版稅、講演鐘點費"),
    "rent": ("0.10", "0.20", True, "租金"),
    "interest": ("0.10", "0.20", True, "利息"),
    "royalty": ("0.10", "0.20", False, "權利金"),
    "commission": ("0.10", "0.20", False, "佣金"),
    "prize": ("0.10", "0.20", False, "競技、競賽、機會中獎獎金"),
    "dividend": ("0", "0.21", True, "股利"),
    "other": ("0", None, False, "其他所得"),
}


def round_yuan(value) -> int:
    return int(Decimal(value).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def charges_nhi(kind: str, non_resident: bool, nhi_exempt: bool) -> bool:
    """這筆給付要不要算補充保費（不看金額門檻）。"""
    return TYPES[kind][2] and not non_resident and not nhi_exempt


def from_gross(kind: str, gross: int, non_resident: bool, nhi_exempt: bool) -> dict:
    resident_rate, nonresident_rate, _, label = TYPES[kind]
    tax = round_yuan(Decimal(gross) * Decimal(nonresident_rate if non_resident else resident_rate))
    notes = []
    if non_resident:
        if kind == "author" and gross <= AUTHOR_NONRESIDENT_EXEMPT:
            tax = 0
            notes.append("非居住者個人稿費、講演鐘點費等每次 5,000 元以下免扣（扣繳率標準第 3 條第 8 款）")
    elif 0 < tax <= EXEMPT_TAX:
        tax = 0
        notes.append("每次應扣稅額不超過 2,000 元，免予扣繳（扣繳率標準第 13 條），但仍要列單申報免扣繳憑單")
    nhi = 0
    if charges_nhi(kind, non_resident, nhi_exempt):
        if gross >= NHI_MIN:
            nhi = round_yuan(Decimal(min(gross, NHI_CAP)) * NHI_RATE)
        else:
            notes.append("單次給付未達 2 萬元，免扣補充保費")
    return {"type": label, "gross": gross, "tax": tax, "nhi": nhi, "net": gross - tax - nhi,
            "resident": not non_resident, "notes": notes}


def from_net(kind: str, net: int, non_resident: bool, nhi_exempt: bool) -> dict:
    """稅款與補充保費由給付人負擔：找扣完不少於實拿的最小給付總額。"""
    plain = from_gross(kind, net, non_resident, nhi_exempt)
    if plain["tax"] == 0 and plain["nhi"] == 0:
        return plain
    resident_rate, nonresident_rate, _, _ = TYPES[kind]
    rate = Decimal(nonresident_rate if non_resident else resident_rate)
    if charges_nhi(kind, non_resident, nhi_exempt):
        rate += NHI_RATE
    estimate = int(Decimal(net) / (1 - rate))
    for gross in range(max(net, estimate - 100), estimate + 100):
        r = from_gross(kind, gross, non_resident, nhi_exempt)
        if r["net"] >= net:
            r["notes"].append(f"稅款與補充保費由公司負擔：給付總額 {gross:,} 元，扣繳憑單與補充保費都以這個金額申報")
            return r
    raise SystemExit("回推不到給付總額，請改用 --amount 逐一試算")


def due_dates(paid_on: str, non_resident: bool) -> dict:
    d = dt.date.fromisoformat(paid_on)
    nxt = dt.date(d.year + (d.month == 12), d.month % 12 + 1, 1)
    tax_due = d + dt.timedelta(days=10) if non_resident else nxt.replace(day=10)
    nhi_due = nxt.replace(day=calendar.monthrange(nxt.year, nxt.month)[1])
    return {"tax_due": tax_due.isoformat(), "nhi_due": nhi_due.isoformat(),
            "due_note": "法定期限，未含假日順延；末日遇假日順延到次一上班日（行政程序法第 48 條第 4 項）"}


def main():
    parser = argparse.ArgumentParser(description="非薪資扣繳與補充保費")
    parser.add_argument("--type", required=True, help="所得類別：" + "、".join(TYPES))
    g = parser.add_mutually_exclusive_group(required=True)
    g.add_argument("--amount", type=int, help="給付總額（扣稅前）")
    g.add_argument("--net", type=int, help="對方要實拿的金額（稅款與補充保費由公司負擔）")
    parser.add_argument("--non-resident", action="store_true", help="非居住者：境外個人（一年在台未滿 183 天）或境外公司")
    parser.add_argument("--no-nhi", action="store_true", help="對方已提出免扣補充保費的證明")
    parser.add_argument("--paid-on", help="給付日 YYYY-MM-DD，用來算繳納期限")
    parser.add_argument("--json", action="store_true", help="輸出 JSON")
    a = parser.parse_args()
    if a.type not in TYPES:
        hint = "薪資、兼職、獎金的扣繳請交給人資顧問計算。" if a.type in ("salary", "bonus", "parttime", "wage") else ""
        sys.exit(f"不認得的類別「{a.type}」。{hint}可用的類別：{'、'.join(f'{k}（{v[3]}）' for k, v in TYPES.items())}")
    _, nonresident_rate, _, label = TYPES[a.type]
    if a.non_resident and nonresident_rate is None:
        sys.exit(f"付給非居住者的{label}要不要扣繳、扣多少，要看所得性質與是否為我國來源所得，請會計師判斷")
    r = from_net(a.type, a.net, a.non_resident, a.no_nhi) if a.net is not None else from_gross(a.type, a.amount, a.non_resident, a.no_nhi)
    if a.paid_on:
        r.update(due_dates(a.paid_on, a.non_resident))
    print(json.dumps(r, ensure_ascii=False, indent=None if a.json else 2))


if __name__ == "__main__":
    main()
