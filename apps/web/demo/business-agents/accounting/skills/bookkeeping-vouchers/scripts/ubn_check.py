"""統一編號檢查碼（離線）。

規則：8 碼數字依序乘 1,2,1,2,1,2,4,1，每個乘積的十位數與個位數相加後加總，能被 5 整除即正確
（財政部財政資訊中心 110 年 12 月公告由被 10 整除放寬為被 5 整除）。第 7 碼為 7 時乘積是 28，數字和 10
可再取 1 或 0，任一種能整除即正確。改寫自 StuartYo/ledger-room（MIT）ledger_room/ubn.py。

檢查碼對只代表號碼格式沒錯，不代表這家公司存在或還在營業；要查登記狀態請用 taiwan_company__lookup_ubn。

用法：python3 ubn_check.py 22099131 12345678 [--json]
"""
import argparse
import json
import re

WEIGHTS = (1, 2, 1, 2, 1, 2, 4, 1)


def valid_ubn(ubn: str) -> bool:
    if not re.fullmatch(r"\d{8}", ubn):
        return False
    total = sum(int(d) * w // 10 + int(d) * w % 10 for d, w in zip(ubn, WEIGHTS))
    if total % 5 == 0:
        return True
    # 第 7 碼為 7：數字和 10 取 1 時總和少 9（取 0 和原本同餘，上面已檢查過）
    return ubn[6] == "7" and (total - 9) % 5 == 0


def main():
    parser = argparse.ArgumentParser(description="統一編號檢查碼")
    parser.add_argument("ubns", nargs="+", help="8 碼統一編號，可以一次給多個")
    parser.add_argument("--json", action="store_true", help="輸出 JSON")
    args = parser.parse_args()
    results = [{"ubn": u, "valid": valid_ubn(u)} for u in args.ubns]
    if args.json:
        print(json.dumps({"results": results}, ensure_ascii=False))
    else:
        for r in results:
            print(f"{r['ubn']}：{'檢查碼正確' if r['valid'] else '格式或檢查碼錯誤，請再跟對方確認'}")


if __name__ == "__main__":
    main()
