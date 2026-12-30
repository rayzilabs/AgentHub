#!/usr/bin/env python3
"""期限試算：從某一天起算 N 個月或 N 日，末日是哪一天（離線）。

依行政程序法第 48 條（https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode=A0030055）：
- 第 2 項：始日不計算在內（送達日、公告日的次日開始算）。
- 第 3 項：以月計算的，末日是最後一個月和起算日相當日的前一天；最後一個月沒有相當日的，以那個月的最後一天為末日。
- 第 4 項：末日是星期日、國定假日或其他休息日的，延到次日；末日是星期六的，延到下星期一上午。
這支腳本只處理星期六、日；國定假日、補假與颱風停班要請使用者自己確認。審定書或通知函寫的期限優先。

用法：python3 deadline.py --from 2026-03-10 --months 3 [--json]
      python3 deadline.py --from 1151201 --days 30 [--json]
日期可用西元 YYYY-MM-DD／YYYYMMDD 或民國 YYYMMDD（1150310）。
"""
import argparse
import calendar
import json
import sys
from datetime import date, timedelta

BASIS = "行政程序法第 48 條第 2～4 項"
NOTE = "只順延星期六、日；末日或順延後的日子遇國定假日、補假或颱風停班，要再往後延，請自行確認。審定書或通知函寫的期限優先。"
WEEKDAYS = "一二三四五六日"


class DeadlineError(ValueError):
    pass


def to_date(value):
    s = value.strip().replace("-", "").replace("/", "").replace(".", "")
    if not s.isdigit() or len(s) not in (7, 8):
        raise DeadlineError(f"日期格式不合：{value}（要 YYYY-MM-DD 或民國 YYYMMDD）")
    y, m, d = (int(s[:3]) + 1911, int(s[3:5]), int(s[5:])) if len(s) == 7 else (int(s[:4]), int(s[4:6]), int(s[6:]))
    try:
        return date(y, m, d)
    except ValueError:
        raise DeadlineError(f"日期不存在：{value}")


def add_months(start, months):
    """最後一個月和 start 相當日的前一天；沒有相當日就取那個月月底。"""
    y, m = divmod(start.month - 1 + months, 12)
    y, m = start.year + y, m + 1
    if start.day > calendar.monthrange(y, m)[1]:
        return date(y, m, calendar.monthrange(y, m)[1])
    return date(y, m, start.day) - timedelta(days=1)


def calculate(origin, months=None, days=None):
    if (months is None) == (days is None):
        raise DeadlineError("要給 --months 或 --days 其中一個")
    if (months if months is not None else days) < 1:
        raise DeadlineError("期間要是正整數")
    start = origin + timedelta(days=1)
    last = add_months(start, months) if months is not None else start + timedelta(days=days - 1)
    due, due_note = last, ""
    if last.weekday() == 5:
        due, due_note = last + timedelta(days=2), "末日是星期六，延到下星期一上午"
    elif last.weekday() == 6:
        due, due_note = last + timedelta(days=1), "末日是星期日，延到星期一"
    return {
        "from": origin.isoformat(), "start": start.isoformat(), "last_day": last.isoformat(),
        "last_weekday": WEEKDAYS[last.weekday()], "due": due.isoformat(), "due_weekday": WEEKDAYS[due.weekday()],
        "due_note": due_note, "note": NOTE, "basis": BASIS,
    }


def main():
    parser = argparse.ArgumentParser(description="期限試算（行政程序法第 48 條）")
    parser.add_argument("--from", dest="origin", required=True, help="送達日、公告日等事件發生日")
    parser.add_argument("--months", type=int, help="期間是幾個月")
    parser.add_argument("--days", type=int, help="期間是幾日")
    parser.add_argument("--json", action="store_true", help="輸出 JSON")
    args = parser.parse_args()
    try:
        r = calculate(to_date(args.origin), args.months, args.days)
    except DeadlineError as e:
        print(f"錯誤：{e}", file=sys.stderr)
        sys.exit(2)
    if args.json:
        print(json.dumps(r, ensure_ascii=False))
        return
    print(f"{r['from']} 發生，{r['start']} 起算，末日 {r['last_day']}（星期{r['last_weekday']}）")
    if r["due_note"]:
        print(f"{r['due_note']}：{r['due']}（星期{r['due_weekday']}）")
    print(f"{r['note']}依據：{r['basis']}")


if __name__ == "__main__":
    main()
