"""勞動部「違反勞動法令事業單位（雇主）」公布資料（apiservice.mol.gov.tw 開放資料，免金鑰）。

官方 datastore API 只能完整字串比對，查名稱的一部分要整份下載：CSV 下載後串流匯入 sqlite（每份一個 db），
查詢在 sqlite 裡比對，全程不把整份放進記憶體。

勞動部伺服器從代管機器（美國）下載只有 150～190 KB/s，連線會在隨機位置斷掉（2026-12-08 在 E2B 實測），
所以勞退條例那份（108 MB）不下載，一律用 datastore 完整比對；其他份還沒下載好時也先用完整比對。
"""
import csv
import json
import os
import re
import sqlite3
import sys
import threading
import time
import urllib.parse

import common

DOWNLOAD = "https://apiservice.mol.gov.tw/OdService/download/"
DATASTORE = "https://apiservice.mol.gov.tw/OdService/rest/datastore/"
VERIFY_URL = "https://announcement.mol.gov.tw/"
SOURCES = [  # (法規, 開放資料代號)
    ("勞動基準法", "A17000000J-030225-svj"),
    ("性別平等工作法", "A17000000J-030226-sop"),
    ("勞工退休金條例", "A17000000J-030227-POn"),
    ("就業服務法", "A17000000J-030228-p2G"),
    ("勞工職業災害保險及保護法", "A17000000J-030471-WCv"),
    ("中高齡者及高齡者就業促進法", "A17000000J-030472-56W"),
    ("工會法", "A17000000J-030542-tEK"),
]
EXACT_ONLY = {"A17000000J-030227-POn"}  # 勞退條例：108 MB，代管機器下載不完
MAX_AGE = 24 * 3600
PARTIAL = "名稱部分比對（整份下載的資料）"
EXACT = ("完整名稱比對（勞動部 API）：只查得到名稱和傳入的完全相同、且名單沒寫負責人或負責人和 representative "
         "相同的紀錄；負責人換過、寫英文拼音或名稱寫法不同的查不到，請使用者到官網確認")
COVERAGE = ("勞動部依各法公布的違法事業單位（雇主）。各份收錄期間不同：勞動基準法約自民國 100 年 11 月起、"
            "勞工退休金條例約自 108 年 10 月起；勞動部自 114 年 10 月 23 日起公布的資訊持續公布、沒有期限，"
            "更早的依當時規定可能已下架。各份的比對方式看 methods。0 筆只代表本次在這些資料裡沒查到，"
            "不代表沒有違法紀錄。")
NAME_COLUMN = "事業單位名稱或負責人"
AMOUNT_COLUMNS = ("罰鍰金額", "處分金額或滯納金")
COLUMNS = ("law", "authority", "announce_date", "decision_date", "doc_no", "unit", "unit_name",
           "unit_representative", "article", "content", "amount", "note")
# 括號裡是這些字時，是名稱的一部分（例如分公司），不是負責人
ORG_HINTS = ("公司", "廠", "門市", "分店", "營業所", "辦事處", "工地")
CJK = re.compile(r"[一-鿿]")


def _one_line(text):
    """勞動部的名稱欄常在括號前後換行。"""
    return re.sub(r"\s*\n\s*", "", text or "").strip()


def parse_unit(raw):
    """「公司(負責人)」「公司/負責人」拆成名稱與負責人；「某某即某某商行」這類獨資寫法不拆。"""
    unit = _one_line(raw)
    m = re.fullmatch(r"(.+?)[(（]([^()（）]+)[)）]", unit)
    if m and not any(h in m.group(2) for h in ORG_HINTS):
        return m.group(1).strip(), m.group(2).strip()
    if "/" in unit:
        name, rep = unit.rsplit("/", 1)
        if name.strip() and rep.strip():
            return name.strip(), rep.strip()
    return unit, None


def _iso(value):
    value = (value or "").strip()
    return f"{value[:4]}-{value[4:6]}-{value[6:]}" if re.fullmatch(r"\d{8}", value) else (value or None)


def _amount(value):
    value = (value or "").replace(",", "").strip()
    return int(value) if value.isdigit() else None


def _rows(reader, law, header):
    idx = {h.strip(): i for i, h in enumerate(header)}
    amount_col = next((h for h in AMOUNT_COLUMNS if h in idx), None)

    def cell(row, column):
        i = idx.get(column)
        return row[i].strip() if i is not None and i < len(row) else ""

    for row in reader:
        unit = cell(row, NAME_COLUMN)
        if not unit:
            continue
        name, rep = parse_unit(unit)
        yield (law, cell(row, "主管機關"), _iso(cell(row, "公告日期")), _iso(cell(row, "處分日期")),
               cell(row, "處分字號"), _one_line(unit), name, rep, cell(row, "違法法規法條"),
               cell(row, "違反法規內容"), _amount(cell(row, amount_col)), cell(row, "備註說明") or None,
               common.normalize(name))


def import_csv(csv_path, charset, db_path, law):
    """把勞動部 CSV 逐行匯入新的 sqlite 檔。格式不對丟 SourceError。"""
    encoding = "cp950" if charset in ("big5", "big-5", "x-big5", "cp950") else "utf-8-sig"
    if os.path.exists(db_path):
        os.remove(db_path)
    con = sqlite3.connect(db_path)
    try:
        con.execute(f"create table records ({', '.join(COLUMNS)}, name_key)")
        with open(csv_path, encoding=encoding, errors="replace", newline="") as f:
            reader = csv.reader(f)
            header = next(reader, None) or []
            if NAME_COLUMN not in [h.strip() for h in header]:
                raise common.SourceError(f"檔案格式不符（找不到「{NAME_COLUMN}」欄），勞動部可能改了格式或網站維護中")
            con.executemany(f"insert into records values ({', '.join('?' * (len(COLUMNS) + 1))})",
                            _rows(reader, law, header))
        con.commit()
    finally:
        con.close()


def datastore_lookup(code, unit):
    """勞動部 datastore：「事業單位名稱或負責人」完全等於 unit 的紀錄，回傳 (資料列, 資料更新時間)。"""
    query = urllib.parse.urlencode({"limit": 100, "filters": json.dumps({NAME_COLUMN: unit}, ensure_ascii=False)})
    try:
        data = json.loads(common.get(f"{DATASTORE}{code}?{query}"))
        return data["result"]["records"], data.get("updateTime")
    except (ValueError, KeyError, TypeError) as e:
        raise common.SourceError("勞動部 API 回了看不懂的內容（可能在維護）") from e


def _update_time(value):
    """勞動部 updateTime 20261208T024629 → 2026-12-08T02:46:29+08:00。"""
    m = re.fullmatch(r"(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)", value or "")
    return "{}-{}-{}T{}:{}:{}+08:00".format(*m.groups()) if m else None


def _background(fn):
    threading.Thread(target=fn, daemon=True).start()


class LaborStore:
    """整份下載的快取在 cache_dir/<代號>.db，超過 24 小時在背景重新下載，期間照用舊資料；
    更新失敗保留舊檔，並在查詢結果的 failed_sources 說明。沒有本機資料的（含勞退條例）用 datastore 完整比對。"""

    def __init__(self, cache_dir, fetch=common.download, lookup=datastore_lookup, now=time.time, spawn=_background):
        self.cache_dir, self.fetch, self.lookup, self.now, self.spawn = cache_dir, fetch, lookup, now, spawn
        self.locks = {code: threading.Lock() for _, code in SOURCES}
        self.errors = {}  # 代號 -> 最近一次下載失敗的原因

    def _db(self, code):
        return os.path.join(self.cache_dir, f"{code}.db")

    def _fresh(self, code):
        db = self._db(code)
        return os.path.exists(db) and self.now() - os.path.getmtime(db) < MAX_AGE

    def _refresh(self, law, code):
        lock = self.locks[code]
        if not lock.acquire(blocking=False):
            return
        part_csv, part_db = self._db(code) + ".csv.part", self._db(code) + ".part"
        try:
            if self._fresh(code):
                return
            os.makedirs(self.cache_dir, exist_ok=True)
            charset = self.fetch(DOWNLOAD + code, part_csv)
            import_csv(part_csv, charset, part_db, law)
            os.replace(part_db, self._db(code))
            os.utime(self._db(code), (self.now(), self.now()))
            self.errors.pop(code, None)
        except (common.SourceError, OSError, sqlite3.Error, csv.Error) as e:
            self.errors[code] = f"{law}資料下載失敗：{e}"
            print(self.errors[code], file=sys.stderr, flush=True)  # 代管機器的日誌看得到
        finally:
            for path in (part_csv, part_db):
                if os.path.exists(path):
                    os.remove(path)
            lock.release()

    def warm(self):
        """過期或沒下載過的資料在背景下載；伺服器啟動時與每次查詢時呼叫。"""
        for law, code in SOURCES:
            if code not in EXACT_ONLY and not self._fresh(code) and not self.locks[code].locked():
                self.spawn(lambda law=law, code=code: self._refresh(law, code))

    def search(self, name, representative="", limit=30):
        key = common.normalize(name)
        if len(key) < 2:
            raise ValueError("事業單位名稱至少 2 個字，例如「臺豪鋼鐵」；建議用商工登記上的完整名稱")
        limit = max(1, min(int(limit), 100))
        self.warm()
        records, total, methods, data_as_of, failed = [], 0, {}, {}, []
        for law, code in SOURCES:
            db = self._db(code)
            if code in EXACT_ONLY or not os.path.exists(db):
                methods[law] = EXACT
                try:
                    rows, updated = self._exact(law, code, name, representative)
                except common.SourceError as e:
                    failed.append({"law": law, "error": f"{law}查詢失敗：{e}", "using_data_from": None})
                    continue
                data_as_of[law] = updated
                total += len(rows)
                records += [self._record(row, key, representative) for row in rows]
                continue
            methods[law] = PARTIAL
            data_as_of[law] = common.taipei_iso(os.path.getmtime(db))
            if code in self.errors:
                failed.append({"law": law, "error": self.errors[code], "using_data_from": data_as_of[law]})
            con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
            try:
                total += con.execute("select count(*) from records where instr(name_key, ?) > 0", (key,)).fetchone()[0]
                rows = con.execute(
                    f"select {', '.join(COLUMNS)}, name_key from records where instr(name_key, ?) > 0 "
                    "order by name_key = ? desc, decision_date desc limit ?", (key, key, limit)).fetchall()
            finally:
                con.close()
            records += [self._record(row, key, representative) for row in rows]

        records.sort(key=lambda r: r["decision_date"] or "", reverse=True)
        records.sort(key=lambda r: r["match"] != "完全同名")
        return {
            "name": name, "total": total, "returned": min(total, limit), "records": records[:limit],
            "methods": methods, "data_as_of": data_as_of, "queried_at": common.taipei_iso(self.now()),
            "sources": [{"law": law, "url": DOWNLOAD + code} for law, code in SOURCES],
            "verify_url": VERIFY_URL, "coverage": COVERAGE, "failed_sources": failed,
        }

    def _exact(self, law, code, name, representative):
        units = [name.strip()] + ([f"{name.strip()}({representative.strip()})"] if representative.strip() else [])
        rows, updated = [], None
        for unit in units:
            found, updated = self.lookup(code, unit)
            for item in found:
                header = list(item.keys())
                rows += list(_rows([[str(v or "") for v in item.values()]], law, header))
        return rows, _update_time(updated)

    @staticmethod
    def _record(row, key, representative):
        record = dict(zip(COLUMNS, row[:-1]))
        record["match"] = "完全同名" if row[-1] == key else "名稱包含"
        rep, given = record["unit_representative"], (representative or "").strip()
        if not rep or not given or (CJK.search(given) and not CJK.search(rep)):
            record["representative_match"] = None  # 沒資料可比，或英文拼音不和中文姓名比
        else:
            record["representative_match"] = common.normalize(rep) == common.normalize(given)
        return record
