"""海關進口稅則：讀打包的關務署開放資料（data/tariff.csv），再依日期套用我們維護的修正表（data/amendments.json）。"""
import csv
import json
import os
import re
import unicodedata
from datetime import date

GC411_URL = "https://portal.sw.nat.gov.tw/APGQ/GC411"
COUNTRIES = {
    "PA": "巴拿馬", "GT": "瓜地馬拉", "NI": "尼加拉瓜", "SV": "薩爾瓦多", "HN": "宏都拉斯", "NZ": "紐西蘭",
    "SG": "新加坡", "PY": "巴拉圭", "SZ": "史瓦帝尼", "MH": "馬紹爾群島", "BZ": "貝里斯", "LDCs": "低度開發國家",
}
NOT_INCLUDED = [
    "行政院依關稅法公告的機動稅率（GC411 會顯示）",
    "ECFA 早期收穫稅率（看關務署的 ECFA 對照表）",
    "反傾銷稅、平衡稅、特別防衛措施",
    "貨物稅、菸酒稅、營業稅等內地稅（稽徵規定欄只是代號）",
]
COLUMNS = ("code", "name_zh", "name_en", "col1", "col2", "col3", "unit_qty", "unit_weight", "collection", "import", "export")


def normalize_code(code) -> str:
    return re.sub(r"[\s.\-]", "", unicodedata.normalize("NFKC", code or ""))


def parse_code(code) -> str:
    """正規化並檢查 11 碼號列；不合格就丟 ValueError。"""
    normalized = normalize_code(code)
    if not re.fullmatch(r"\d{11}", normalized):
        raise ValueError("號列要 11 碼數字（例如 8517.13.00.00-5）；不確定時先用 search_tariff 找")
    return normalized


def covered_by_base(phase, base_date) -> bool:
    """修正階段在稅則檔日期當天或之前就開始了：稅則檔已經是這個稅率，查詢時不再套用。"""
    return phase["from"] <= base_date


def display_code(code) -> str:
    return f"{code[:4]}.{code[4:6]}.{code[6:8]}.{code[8:10]}-{code[10:]}"


def parse_col2(text):
    """「0% (PA,GT) 7% (SZ)」→ [{rate, countries, country_names}]；空字串代表沒有協定稅率。"""
    groups = []
    for rate, countries in re.findall(r"([^()]+?)\s*\(([^)]*)\)", text or ""):
        codes = [c.strip() for c in countries.split(",") if c.strip()]
        groups.append({"rate": rate.strip(), "countries": codes, "country_names": [COUNTRIES.get(c, c) for c in codes]})
    return groups


def _norm_text(text) -> str:
    return unicodedata.normalize("NFKC", text or "").lower().replace("臺", "台")


def _read_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _read_csv(path, fields):
    """跳過表頭，欄數不足的列略過，每格去掉前後空白，配成 dict。"""
    with open(path, encoding="utf-8-sig", newline="") as f:
        reader = csv.reader(f)
        next(reader)
        return [dict(zip(fields, (v.strip() for v in r))) for r in reader if len(r) >= len(fields)]


class TariffBook:
    def __init__(self, data_dir):
        self.rows = {r["code"]: r for r in _read_csv(os.path.join(data_dir, "tariff.csv"), COLUMNS)}
        for r in self.rows.values():
            r["_text"] = _norm_text(r["name_zh"] + " " + r["name_en"])
        self.sources = _read_json(os.path.join(data_dir, "sources.json"))
        amend = _read_json(os.path.join(data_dir, "amendments.json"))
        self.amendments = amend["amendments"]
        self.base_date = self.sources["tariff"]["last_modified"]
        applied = "、".join(a["id"] for a in self.amendments)
        self.data_version = (
            f"關務署開放資料海關進口稅則（檔案日期 {self.base_date}）＋本平台修正表（已套用：{applied}；"
            f"修正表核對到 {amend['checked_through']}）。報關前請到關港貿單一窗口 GC411 核對當日稅率")
        # 每個 8 碼稅則號別的所有階段（附所屬修正），依開始日期排序；稅則檔已涵蓋的階段不套用
        self._phases = {}
        for a in self.amendments:
            for item in a["items"]:
                for p in item["phases"]:
                    if not covered_by_base(p, self.base_date):
                        self._phases.setdefault(item["code8"], []).append((p, a))
        for phases in self._phases.values():
            phases.sort(key=lambda pa: pa[0]["from"])

    def get(self, code, on: date) -> dict:
        code = parse_code(code)
        row = self.rows.get(code)
        if not row:
            raise LookupError(f"稅則檔裡沒有 {code}；請用 search_tariff 以前幾碼或品名找現行號列")
        day = on.isoformat()
        if day < self.base_date:
            raise ValueError(f"稅則檔是 {self.base_date} 的版本，查不到更早日期的稅率；過去的稅率請到關港貿單一窗口 GC411（{GC411_URL}）查")
        phases = self._phases.get(code[:8], [])
        started = [pa for pa in phases if pa[0]["from"] <= day]
        rates = {k: row[k] for k in ("col1", "col2", "col3")}
        amendment = None
        if started:
            phase, a = started[-1]
            rates = {k: phase[k] for k in ("col1", "col2", "col3")}
            amendment = {"id": a["id"], "title": a["title"], "source_url": a["source_url"], "phase_from": phase["from"]}
        return {
            "code": code, "code_display": display_code(code), "name_zh": row["name_zh"], "name_en": row["name_en"],
            "date": day,
            "rates": {**rates, "col2_groups": parse_col2(rates["col2"])},
            "units": {"quantity": row["unit_qty"], "weight": row["unit_weight"]},
            "collection_codes": row["collection"].split(),
            "import_codes": row["import"].split(), "export_codes": row["export"].split(),
            "rule_codes_note": f"輸入／輸出規定代號是稅則檔（{self.base_date}）的版本；現行規定與說明用 get_trade_rules 查國際貿易署",
            "amendment": amendment,
            "upcoming": [{**p, "amendment": a["id"]} for p, a in phases if p["from"] > day],
            "data_version": self.data_version, "verify_url": GC411_URL, "not_included": NOT_INCLUDED,
        }

    def search(self, query, limit=20) -> dict:
        q = normalize_code(query)
        if re.fullmatch(r"\d{1,11}", q):
            hits = [r for c, r in self.rows.items() if c.startswith(q)]
        else:
            terms = _norm_text(query).split()
            if not terms:
                raise ValueError("請給品名關鍵字（中文或英文）或號列的前幾碼")
            hits = [r for r in self.rows.values() if all(t in r["_text"] for t in terms)]
        limit = max(1, min(int(limit), 100))
        return {
            "total": len(hits),
            "results": [{"code": r["code"], "code_display": display_code(r["code"]), "name_zh": r["name_zh"],
                         "name_en": r["name_en"]} for r in hits[:limit]],
            "note": "這些是用貨名文字找到的候選號列，不是歸類結論；歸類要依解釋準則與類註、章註判斷。稅率用 get_tariff 查",
            "data_version": self.data_version,
        }
