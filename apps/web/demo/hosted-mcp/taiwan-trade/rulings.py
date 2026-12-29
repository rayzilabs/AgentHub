"""關務署稅則預先審核案例（data/rulings.csv）的全文搜尋。"""
import csv
import re

from tariff import _norm_text, display_code, normalize_code

FIELDS = ("reason", "code", "_h", "_s", "_c", "declared_name", "material", "use", "doc_no", "date", "tariff_name_zh", "tariff_name_en", "remark")
SEARCHED = ("declared_name", "material", "use", "reason", "tariff_name_zh", "tariff_name_en")


class RulingBook:
    def __init__(self, path, tariff_codes, data_date):
        with open(path, encoding="utf-8-sig", newline="") as f:
            reader = csv.reader(f)
            next(reader)
            self.rows = []
            for r in reader:
                if len(r) < len(FIELDS):
                    continue
                row = dict(zip(FIELDS, (v.strip() for v in r)))
                row["date"] = row["date"].replace("/", "-")
                row["_text"] = _norm_text(" ".join(row[k] for k in SEARCHED))
                self.rows.append(row)
        self.rows.sort(key=lambda x: x["date"], reverse=True)
        self.tariff_codes = tariff_codes
        self.data_version = f"關務署開放資料「稅則預先審核案例」（檔案日期 {data_date}，之後的案例不在資料裡）"

    def search(self, keyword="", code_prefix="", limit=10) -> dict:
        terms = _norm_text(keyword).split()
        prefix = normalize_code(code_prefix)
        if prefix and not re.fullmatch(r"\d{1,11}", prefix):
            raise ValueError("code_prefix 要是號列的前幾碼數字")
        if not terms and not prefix:
            raise ValueError("請給關鍵字（品名、材質、用途）或號列前幾碼")
        hits = [r for r in self.rows if r["code"].startswith(prefix) and all(t in r["_text"] for t in terms)]
        limit = max(1, min(int(limit), 30))
        return {
            "total": len(hits),
            "results": [{
                "code": r["code"], "code_display": display_code(r["code"]), "code_in_current_tariff": r["code"] in self.tariff_codes,
                "date": r["date"], "doc_no": r["doc_no"], "declared_name": r["declared_name"], "material": r["material"],
                "use": r["use"], "reason": r["reason"], "tariff_name_zh": r["tariff_name_zh"],
            } for r in hits[:limit]],
            "note": ("預審案例是海關對當時那件貨品的個案認定，只能當相似先例參考，不代表你的貨品一定歸同一號列；"
                     "code_in_current_tariff 為 false 表示該號列在現行稅則檔裡已不存在（稅則修正後改列），要重新查現行號列"),
            "data_version": self.data_version,
        }
