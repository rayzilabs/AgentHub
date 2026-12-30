"""即時查國際貿易署開放資料：貨品輸出入規定、規定代號說明與主管機關、戰略性高科技貨品出口實體管理名單。
每份資料下載後在記憶體快取 24 小時（下載時就整理成查詢用的索引）；更新失敗時沿用舊資料並在 warnings 說明，10 分鐘內不再重試。"""
import re
import threading
import time
import unicodedata
from datetime import date

import common
from tariff import display_code, parse_code

URLS = {
    "all_goods": "https://fbfh.trade.gov.tw/fh/ap/downLoadListf_exportFile.jsp?d_type=AllGoodsRule",
    "ireg": "https://fbfh.trade.gov.tw/fh/ap/downLoadListf_exportFile.jsp?d_type=IReg",
    "ereg": "https://fbfh.trade.gov.tw/fh/ap/downLoadListf_exportFile.jsp?d_type=EReg",
    "admin": "https://fbfh.trade.gov.tw/fh/ap/downLoadListf_exportFile.jsp?d_type=RegAdmin",
    "entity": "https://www.trade.gov.tw/OpenData/getOpenData.aspx?oid=0F2CD336A579151B",
}
NAMES = {"all_goods": "貨品輸出入規定", "ireg": "輸入規定代號", "ereg": "輸出規定代號", "admin": "規定與主管機關",
         "entity": "出口實體管理名單"}
# 方向 → (規定代號說明表, 主管機關表裡的欄位)
DIRECTIONS = {"import": ("ireg", 2), "export": ("ereg", 3)}
# 每份資料預期的表頭（前幾欄）；不符就當作格式改了，不更新快取
HEADERS = {
    "all_goods": ["貨品號列", "輸入輸出", "實施日期", "截止日期", "規定代號"],
    "ireg": ["輸入規定代號", "規定中文說明", "規定英文說明", "規定生效日"],
    "ereg": ["輸出規定代號", "規定中文說明", "規定英文說明", "規定生效日"],
    "admin": ["序號", "主管機關", "輸入規定代號", "輸出規定代號"],
    "entity": ["名稱name", "別名alias", "地址address", "護照號碼IDNumber", "產製日期createdate"],
}
TTL = 24 * 3600
RETRY = 600
# 平台 runtime 呼叫 MCP 工具的上限是 120 秒；冷查最多依序下載 4 份，每份最多 20 秒
TIMEOUT = 20


def _table(body, key):
    """檢查表頭、筆數與欄數後回傳資料列；不符就丟 SourceError（快取沿用舊資料）。"""
    rows = common.csv_rows(body)
    expected = HEADERS[key]
    if not rows or [h.strip() for h in rows[0][:len(expected)]] != expected:
        raise common.SourceError(f"欄位和預期不同，國際貿易署可能改了格式（收到：{rows[0][:len(expected)] if rows else '空檔'}）")
    data = rows[1:]
    if not data:
        raise common.SourceError("沒有資料列")
    short = sum(len(r) < len(expected) for r in data)
    if short:
        raise common.SourceError(f"有 {short} 列欄位不足，國際貿易署可能改了格式")
    return data


def _goods_index(body):
    """號列 → [(輸入或輸出, 實施日, 截止日或 None, 規定代號)]（含歷史）。"""
    index = {}
    for r in _table(body, "all_goods"):
        flag, start, end = r[1].strip(), _roc(r[2]), _roc(r[3])
        if flag not in ("I", "E") or start is None or (r[3].strip() and end is None):
            raise common.SourceError(f"{r[0].strip()} 的輸入輸出欄或日期不是預期格式（民國年 7 碼）：{r[1:4]}")
        index.setdefault(r[0].strip(), []).append((flag, start, end, r[4].split()))
    return index


def _codes_index(key):
    def parse(body):
        """規定代號 → (說明, 生效日)；說明表把免證寫成「(空白)」，這裡換成貨品輸出入規定用的 123。"""
        return {("123" if r[0].strip() == "(空白)" else r[0].strip()): (r[1].strip(), _roc(r[3])) for r in _table(body, key)}
    return parse


def _admin_index(body):
    """方向 → {規定代號 → [主管機關]}。"""
    index = {direction: {} for direction in DIRECTIONS}
    for r in _table(body, "admin"):
        for direction, (_, col) in DIRECTIONS.items():
            for c in r[col].split():
                index[direction].setdefault(c, []).append(r[1].strip())
    return index


def _roc(value):
    value = (value or "").strip()
    return f"{int(value[:3]) + 1911:04d}-{value[3:5]}-{value[5:]}" if re.fullmatch(r"\d{7}", value) else None


class _Cached:
    def __init__(self, key, fetch, clock, parse):
        self.key, self.fetch, self.clock, self.parse = key, fetch, clock, parse
        self.data, self.loaded_at, self.lock = None, 0.0, threading.Lock()
        self.error, self.retry_at = None, 0.0

    def get(self, warnings):
        with self.lock:
            now = self.clock()
            if self.data is not None and now - self.loaded_at < TTL:
                return self.data
            if self.data is None or now >= self.retry_at:
                try:
                    body, _ = self.fetch(URLS[self.key], timeout=TIMEOUT)
                    self.data, self.loaded_at = self.parse(body), self.clock()
                    return self.data
                except (common.SourceError, UnicodeDecodeError) as e:
                    if self.data is None:
                        raise common.SourceError(f"國際貿易署「{NAMES[self.key]}」下載失敗：{e}") from e
                    self.error, self.retry_at = e, self.clock() + RETRY
            warnings.append(f"國際貿易署「{NAMES[self.key]}」更新失敗（{self.error}），沿用 {self.downloaded_at()} 下載的資料")
            return self.data

    def downloaded_at(self):
        return common.taipei_iso(self.loaded_at)


class TradeRules:
    def __init__(self, fetch=common.fetch, clock=time.time):
        parsers = {"all_goods": _goods_index, "ireg": _codes_index("ireg"), "ereg": _codes_index("ereg"), "admin": _admin_index}
        self.cache = {k: _Cached(k, fetch, clock, parse) for k, parse in parsers.items()}

    def _describe(self, codes, direction, warnings):
        table = self.cache[DIRECTIONS[direction][0]].get(warnings)
        authorities = self.cache["admin"].get(warnings)[direction]
        out = []
        for code in codes:
            desc, effective = table.get(code, (None, None))
            out.append({"code": code, "description": desc, "effective": effective, "authorities": authorities.get(code, [])})
        return out

    def rules_for(self, hs_code, on: date) -> dict:
        code = parse_code(hs_code)
        warnings, day = [], on.isoformat()
        rows = self.cache["all_goods"].get(warnings).get(code)
        if not rows:
            raise LookupError(f"國際貿易署的貨品輸出入規定裡沒有 {code}；請先用 search_tariff 確認現行號列")
        result = {"code": code, "code_display": display_code(code), "date": day}
        for flag, direction in (("I", "import"), ("E", "export")):
            current = [r for r in rows if r[0] == flag and r[1] <= day and (r[2] is None or r[2] >= day)]
            result[direction] = [{**item, "since": start} for _, start, _, codes in current
                                 for item in self._describe(codes, direction, warnings)]
        newer = sorted({(x["code"], x["effective"]) for d in ("import", "export") for x in result[d] if x["effective"] and x["effective"] > day})
        for code, effective in newer:
            warnings.append(f"規定代號 {code} 的說明是 {effective} 起的現行版本，晚於查詢日 {day}；查詢日當時的說明可能不同，要向國際貿易署或主管機關確認")
        return {
            **result, "warnings": warnings, "source_url": URLS["all_goods"],
            "data_as_of": self.cache["all_goods"].downloaded_at(), "queried_at": common.taipei_iso(),
            "note": ("123 代表免證（准許，免除簽發許可證）。其他代號要照 description 辦（許可證、同意文件、檢驗、檢疫）；"
                     "MW0／MP1 只限制大陸物品，看原產地。出口另要比對出口實體管理名單（screen_export_entity）"),
        }

    def explain(self, codes, direction) -> dict:
        if direction not in DIRECTIONS:
            raise ValueError("direction 要是 import（輸入規定）或 export（輸出規定）")
        codes = [unicodedata.normalize("NFKC", c).strip().upper() for c in codes if c and c.strip()]
        if not codes:
            raise ValueError("請給至少一個規定代號，例如 F01、MW0、S01")
        warnings = []
        return {"direction": direction, "codes": self._describe(codes, direction, warnings), "warnings": warnings,
                "source_url": URLS[DIRECTIONS[direction][0]]}


def _norm_name(text):
    text = unicodedata.normalize("NFKC", text or "").upper()
    return re.sub(r"\s+", " ", re.sub(r"[^\w一-鿿]+", " ", text)).strip()


def _contains(outer, inner):
    if re.search(r"[一-鿿]", inner):
        return len(inner) >= 2 and inner in outer
    return f" {inner} " in f" {outer} "


def _entity_index(body):
    """名單每筆附上已正規化的名稱與別名（中文名稱去掉「簡體中文：」前綴），以及名單產製日期。"""
    rows = _table(body, "entity")
    entries = []
    for r in rows:
        names = [n.split("：", 1)[-1].strip() for n in r[0].split(";")]
        aliases = [a.strip() for a in r[1].split(";")]
        entries.append((r, [(cand, _norm_name(cand)) for cand in filter(None, names + aliases)]))
    created = {r[4].strip() for r in rows}
    return {"entries": entries, "data_as_of": _ymd8(max(created)) if created else None}


class EntityList:
    def __init__(self, fetch=common.fetch, clock=time.time):
        self.cache = _Cached("entity", fetch, clock, _entity_index)

    def screen(self, name, limit=20) -> dict:
        query = _norm_name(name)
        if len(query.replace(" ", "")) < 2:
            raise ValueError("名稱至少 2 個字（英文名稱請給完整名稱，例如公司全名）")
        warnings = []
        data = self.cache.get(warnings)
        hits = []
        for r, candidates in data["entries"]:
            best = None
            for cand, c in candidates:
                if c == query:
                    best = ("完全相同", cand)
                    break
                if best is None and (_contains(c, query) or _contains(query, c)):
                    best = ("部分相同", cand)
            if best:
                hits.append({"name": r[0].strip(), "aliases": r[1].strip(), "address": r[2].strip(),
                             "match": best[0], "matched_on": best[1]})
        hits.sort(key=lambda h: h["match"] != "完全相同")
        return {
            "query": name, "total": len(hits), "results": hits[:max(1, min(int(limit), 50))], "entries": len(data["entries"]),
            "data_as_of": data["data_as_of"], "warnings": warnings, "source_url": URLS["entity"],
            "queried_at": common.taipei_iso(),
            "note": ("比對到不代表就是同一個實體，要用地址、別名等資料確認，確認是同一個就停止交易並洽國際貿易署；"
                     "0 筆只代表本次未比對到名單，不代表可以出口：仍要查貨品的輸出規定代號與戰略性高科技貨品管制清單。"
                     "名單以英文為主，中文名稱只收簡體字，查不到時改用英文全名再查"),
        }


def _ymd8(value):
    return f"{value[:4]}-{value[4:6]}-{value[6:]}" if re.fullmatch(r"\d{8}", value or "") else value
