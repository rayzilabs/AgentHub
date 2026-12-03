"""產生一年的國稅申報與繳納期限（法定日期，未含假日順延）。只用標準函式庫。

用法：
  python3 deadlines.py --year 2027 --entity company|sole --vat regular|monthly|small
                       [--january-long-holiday] [--no-withholding] [--ics 檔名.ics] [--json]

--entity   company＝公司；sole＝獨資、合夥（行號）
--vat      regular＝每兩個月申報 401／403；monthly＝零稅率經核准按月申報；small＝小規模營業人（國稅局查定、寄繳款書）
--january-long-holiday  當年 1 月有連續 3 日以上國定假日時加上，扣（免）繳憑單與股利憑單延到 2/5 申報、2/15 填發

每筆期限都附 check_from（期限前一天）：呼叫 taiwan_holidays__add_workdays（from＝check_from、workdays＝1）
得到的日期就是順延後的期限（末日遇星期日、國定假日或其他休息日順延，行政程序法第 48 條第 4 項）。

依據（資料截至 2026-12-03）：
- 扣繳稅款：次月 10 日前（所得稅法第 92 條第 1 項）；扣（免）繳憑單 1 月底前申報、2 月 10 日前填發，
  1 月遇連續 3 日以上國定假日延至 2/5、2/15（同條）；股利憑單 1 月底前申報（第 102-1 條）。
- 二代健保補充保費：給付日次月底前（全民健康保險法第 31 條、扣取及繳納補充保險費辦法第 4 條）。
- 營業稅：每兩個月一期，次期開始 15 日內申報（營業稅法第 35 條第 1 項）；零稅率經核准者按月於次月 15 日前（同條第 2 項）；
  小規模營業人由國稅局每三個月查定、寄繳款書（第 40 條），依繳款書期限繳納。
- 營所稅結算申報：5 月 1 日至 31 日申報上一年度（所得稅法第 71 條），獨資、合夥也要申報但不計算繳納稅額（同條第 2 項）；
  小規模的獨資、合夥免辦結算申報，國稅局核定的所得直接併入資本主或合夥人的綜所稅（同條第 2 項但書）。
- 未分配盈餘：所得年度辦理結算申報的次年 5 月申報（第 102-2 條），所以 2027 年 5 月申報的是 2025 年度的未分配盈餘。
- 暫繳：9 月 1 日至 30 日（第 67 條），獨資、合夥與小規模營利事業免辦（第 69 條）。
- 以上是曆年制（1 月至 12 月）；非曆年制的會計年度要依核准的年度調整，請會計師確認。
"""
import argparse
import calendar
import datetime as dt
import json


def last_day(year: int, month: int) -> dt.date:
    return dt.date(year, month, calendar.monthrange(year, month)[1])


def build(year: int, entity: str, vat: str, long_holiday: bool, withholding: bool) -> list:
    items = []

    def add(date: dt.date, item: str, basis: str):
        items.append({"date": date.isoformat(), "check_from": (date - dt.timedelta(days=1)).isoformat(),
                      "item": item, "legal_basis": basis})

    file_by, give_by = (dt.date(year, 2, 5), dt.date(year, 2, 15)) if long_holiday else (dt.date(year, 1, 31), dt.date(year, 2, 10))
    if withholding:
        for m in range(1, 13):
            add(dt.date(year, m, 10), "繳納上月扣繳稅款（有扣繳才需要）", "所得稅法第 92 條第 1 項")
            add(last_day(year, m), "繳納上月扣取的二代健保補充保費（有扣取才需要）", "全民健康保險法第 31 條")
        add(file_by, f"申報 {year - 1} 年度扣繳憑單與免扣繳憑單（網路申報 1/1 起）", "所得稅法第 92 條第 1 項")
        add(give_by, f"填發 {year - 1} 年度扣繳憑單與免扣繳憑單給所得人（網路申報可勾選免填發）", "所得稅法第 92 條第 1 項")
    if entity == "company":
        add(file_by, f"申報 {year - 1} 年度股利憑單及全年股利分配彙總資料（有分配股利才需要）", "所得稅法第 102-1 條")

    if vat == "regular":
        for m in (1, 3, 5, 7, 9, 11):
            prev = (m - 2) % 12  # 1 月申報前一年 11-12 月
            add(dt.date(year, m, 15), f"營業稅申報繳納（401／403，{prev}-{prev + 1} 月）", "加值型及非加值型營業稅法第 35 條第 1 項")
    elif vat == "monthly":
        for m in range(1, 13):
            add(dt.date(year, m, 15), f"營業稅按月申報繳納（401，{(m - 2) % 12 + 1} 月）", "加值型及非加值型營業稅法第 35 條第 2 項")

    may = dt.date(year, 5, 31)
    if entity == "company":
        add(may, f"{year - 1} 年度營利事業所得稅結算申報", "所得稅法第 71 條第 1 項")
        add(may, f"{year - 2} 年度未分配盈餘申報（{year - 1} 年度結算申報的次年；未分配的加徵 5%）", "所得稅法第 66-9、102-2 條")
    elif vat == "small":
        add(may, f"資本主或合夥人申報 {year - 1} 年度綜合所得稅（小規模行號免辦營所稅結算申報，國稅局核定的所得併入營利所得）",
            "所得稅法第 71 條第 2 項但書")
    else:
        add(may, f"{year - 1} 年度營利事業所得稅結算申報（獨資、合夥：申報但不計算繳納稅額，盈餘併入資本主或合夥人綜所稅）",
            "所得稅法第 71 條第 2 項")
    if entity == "company" and vat != "small":
        add(dt.date(year, 9, 30), f"{year} 年度營利事業所得稅暫繳", "所得稅法第 67 條")
    return sorted(items, key=lambda x: x["date"])


def to_ics(year: int, items: list) -> str:
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//AgentHub//tax-calendar//ZH-TW", "CALSCALE:GREGORIAN"]
    for i, x in enumerate(items):
        day = x["date"].replace("-", "")
        lines += ["BEGIN:VEVENT", f"UID:{year}-{i}-{day}@agenthub-tax-calendar", f"DTSTAMP:{day}T000000Z",
                  f"DTSTART;VALUE=DATE:{day}", f"SUMMARY:{x['item']}", f"DESCRIPTION:{x['legal_basis']}；遇假日順延到次一上班日",
                  "END:VEVENT"]
    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"


def main():
    parser = argparse.ArgumentParser(description="國稅申報期限")
    parser.add_argument("--year", type=int, required=True)
    parser.add_argument("--entity", choices=["company", "sole"], required=True)
    parser.add_argument("--vat", choices=["regular", "monthly", "small"], required=True)
    parser.add_argument("--january-long-holiday", action="store_true")
    parser.add_argument("--no-withholding", action="store_true", help="完全沒有扣繳義務（沒有付薪資、租金、執行業務報酬等）")
    parser.add_argument("--ics", help="另外輸出 .ics 行事曆檔")
    parser.add_argument("--json", action="store_true")
    a = parser.parse_args()
    items = build(a.year, a.entity, a.vat, a.january_long_holiday, not a.no_withholding)
    if a.ics:
        with open(a.ics, "w", encoding="utf-8", newline="") as f:
            f.write(to_ics(a.year, items))
    result = {"year": a.year, "deadlines": items,
              "note": "法定日期；每筆用 taiwan_holidays__add_workdays（from＝check_from、workdays＝1）確認順延後的日期"}
    if a.vat == "small":
        result["small_business"] = "小規模營業人不用申報營業稅：國稅局每三個月查定一次、寄繳款書，照繳款書上的期限繳"
    print(json.dumps(result, ensure_ascii=False, indent=None if a.json else 2))


if __name__ == "__main__":
    main()
