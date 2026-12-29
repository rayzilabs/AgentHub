"""即時查國際貿易署開放資料：貨品輸出入規定、規定代號說明與主管機關、戰略性高科技貨品出口實體管理名單。
每份資料下載後在記憶體快取 24 小時；更新失敗時沿用舊資料並在 warnings 說明。"""
import csv
import io
import re
import threading
import time
import unicodedata
from datetime import date, datetime

import common
from tariff import display_code, normalize_code

URLS = {
    "all_goods": "https://fbfh.trade.gov.tw/fh/ap/downLoadListf_exportFile.jsp?d_type=AllGoodsRule",
    "ireg": "https://fbfh.trade.gov.tw/fh/ap/downLoadListf_exportFile.jsp?d_type=IReg",
    "ereg": "https://fbfh.trade.gov.tw/fh/ap/downLoadListf_exportFile.jsp?d_type=EReg",
    "admin": "https://fbfh.trade.gov.tw/fh/ap/downLoadListf_exportFile.jsp?d_type=RegAdmin",
    "entity": "https://www.trade.gov.tw/OpenData/getOpenData.aspx?oid=0F2CD336A579151B",
}
NAMES = {"all_goods": "貨品輸出入規定", "ireg": "輸入規定代號", "ereg": "輸出規定代號", "admin": "規定與主管機關",
         "entity": "出口實體管理名單"}
TTL = 24 * 3600
# 貨品輸出入規定用 123 表示免證；代號說明表把它寫成「(空白)」
FREE_CODE = "123"


def _rows(body):
    rows = list(csv.reader(io.StringIO(body.decode("utf-8-sig"))))
    return [r for r in rows[1:] if any(v.strip() for v in r)]


def _roc(value):
    value = (value or "").strip()
    return f"{int(value[:3]) + 1911:04d}-{value[3:5]}-{value[5:]}" if re.fullmatch(r"\d{7}", value) else None


class _Cached:
    def __init__(self, key, fetch, clock):
        self.key, self.fetch, self.clock = key, fetch, clock
        self.rows, self.loaded_at, self.lock = None, 0.0, threading.Lock()

    def get(self, warnings):
        with self.lock:
            if self.rows is not None and self.clock() - self.loaded_at < TTL:
                return self.rows
            try:
                body, _ = self.fetch(URLS[self.key])
                self.rows, self.loaded_at = _rows(body), self.clock()
            except (common.SourceError, UnicodeDecodeError) as e:
                if self.rows is None:
                    raise common.SourceError(f"國際貿易署「{NAMES[self.key]}」下載失敗：{e}") from e
                warnings.append(f"國際貿易署「{NAMES[self.key]}」更新失敗（{e}），沿用 {self.downloaded_at()} 下載的資料")
            return self.rows

    def downloaded_at(self):
        return datetime.fromtimestamp(self.loaded_at, common.TAIPEI).isoformat(timespec="seconds")


class TradeRules:
    def __init__(self, fetch=common.fetch, clock=time.time):
        self.cache = {k: _Cached(k, fetch, clock) for k in ("all_goods", "ireg", "ereg", "admin")}

    def _describe(self, codes, direction, warnings):
        table = {r[0].strip(): (r[1].strip(), _roc(r[3])) for r in self.cache["ireg" if direction == "import" else "ereg"].get(warnings)}
        col = 2 if direction == "import" else 3
        authorities = {}
        for r in self.cache["admin"].get(warnings):
            for c in r[col].split():
                authorities.setdefault(c, []).append(r[1].strip())
        out = []
        for code in codes:
            desc, effective = table.get("(空白)" if code == FREE_CODE else code, (None, None))
            out.append({"code": code, "description": desc, "effective": effective, "authorities": authorities.get(code, [])})
        return out

    def rules_for(self, hs_code, on: date) -> dict:
        code = normalize_code(hs_code)
        if not re.fullmatch(r"\d{11}", code):
            raise ValueError("號列要 11 碼數字（例如 8517.13.00.00-5）")
        warnings, day = [], on.isoformat()
        rows = [r for r in self.cache["all_goods"].get(warnings) if r[0].strip() == code]
        if not rows:
            raise LookupError(f"國際貿易署的貨品輸出入規定裡沒有 {code}；請先用 search_tariff 確認現行號列")
        result = {"code": code, "code_display": display_code(code), "date": day}
        for flag, direction in (("I", "import"), ("E", "export")):
            current = [r for r in rows if r[1].strip() == flag and (_roc(r[2]) or "") <= day and (not r[3].strip() or _roc(r[3]) >= day)]
            items = []
            for r in current:
                for item in self._describe(r[4].split(), direction, warnings):
                    items.append({**item, "since": _roc(r[2])})
            result[direction] = items
        return {
            **result, "warnings": warnings, "source_url": URLS["all_goods"],
            "data_as_of": self.cache["all_goods"].downloaded_at(), "queried_at": common.now_taipei().isoformat(timespec="seconds"),
            "note": ("123 代表免證（准許，免除簽發許可證）。其他代號要照 description 辦（許可證、同意文件、檢驗、檢疫）；"
                     "MW0／MP1 只限制大陸物品，看原產地。出口另要比對出口實體管理名單（screen_export_entity）"),
        }

    def explain(self, codes, direction) -> dict:
        if direction not in ("import", "export"):
            raise ValueError("direction 要是 import（輸入規定）或 export（輸出規定）")
        codes = [unicodedata.normalize("NFKC", c).strip().upper() for c in codes if c and c.strip()]
        if not codes:
            raise ValueError("請給至少一個規定代號，例如 F01、MW0、S01")
        warnings = []
        return {"direction": direction, "codes": self._describe(codes, direction, warnings), "warnings": warnings,
                "source_url": URLS["ireg" if direction == "import" else "ereg"]}


def _norm_name(text):
    text = unicodedata.normalize("NFKC", text or "").upper()
    return re.sub(r"\s+", " ", re.sub(r"[^\w一-鿿]+", " ", text)).strip()


def _has_cjk(text):
    return re.search(r"[一-鿿]", text) is not None


def _contains(outer, inner):
    if _has_cjk(inner):
        return len(inner) >= 2 and inner in outer
    return f" {inner} " in f" {outer} "


class EntityList:
    def __init__(self, fetch=common.fetch, clock=time.time):
        self.cache = _Cached("entity", fetch, clock)

    def screen(self, name, limit=20) -> dict:
        query = _norm_name(name)
        if len(query.replace(" ", "")) < 2:
            raise ValueError("名稱至少 2 個字（英文名稱請給完整名稱，例如公司全名）")
        warnings = []
        rows = self.cache.get(warnings)
        hits = []
        for r in rows:
            names = [n.split("：", 1)[-1].strip() for n in r[0].split(";")]
            aliases = [a.strip() for a in r[1].split(";")]
            best = None
            for cand in filter(None, names + aliases):
                c = _norm_name(cand)
                if c == query:
                    best = ("完全相同", cand)
                    break
                if best is None and (_contains(c, query) or _contains(query, c)):
                    best = ("部分相同", cand)
            if best:
                hits.append({"name": r[0].strip(), "aliases": r[1].strip(), "address": r[2].strip(),
                             "match": best[0], "matched_on": best[1]})
        hits.sort(key=lambda h: h["match"] != "完全相同")
        created = {r[4].strip() for r in rows if len(r) > 4}
        return {
            "query": name, "total": len(hits), "results": hits[:max(1, min(int(limit), 50))], "entries": len(rows),
            "data_as_of": _roc8(max(created)) if created else None, "warnings": warnings, "source_url": URLS["entity"],
            "queried_at": common.now_taipei().isoformat(timespec="seconds"),
            "note": ("比對到不代表就是同一個實體，要用地址、別名等資料確認，確認是同一個就停止交易並洽國際貿易署；"
                     "0 筆只代表本次未比對到名單，不代表可以出口：仍要查貨品的輸出規定代號與戰略性高科技貨品管制清單。"
                     "名單以英文為主，中文名稱只收簡體字，查不到時改用英文全名再查"),
        }


def _roc8(value):
    return f"{value[:4]}-{value[4:6]}-{value[6:]}" if re.fullmatch(r"\d{8}", value or "") else value
