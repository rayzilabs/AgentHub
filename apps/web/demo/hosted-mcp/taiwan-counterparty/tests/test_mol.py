"""mol.py 的測試：不連網，用 2026-12-08 勞動部公布資料的實際格式做小型 fixture。
執行：在 taiwan-counterparty 目錄 `python -m unittest discover -s tests`"""
import io
import os
import tempfile
import time
import unittest
from unittest import mock

import common
import mol

HEADER = "主管機關,公告日期,處分日期,處分字號,事業單位名稱或負責人,違法法規法條,違反法規內容,罰鍰金額,備註說明\n"
LABOR = ("\ufeff" + HEADER
         + '屏東縣,20261203,20261130,屏府勞動資字第1150320764號,"臺豪鋼鐵股份有限公司(Chen Hao)",勞動基準法第24條,'
           "延長工作時間未依規定加給工資。,50000,外籍移工勞動條件專案檢查\n"
         + "高雄市,20250101,20241220,高市勞字第1號,臺豪鋼鐵股份有限公司(王小明),勞動基準法第30條,出勤紀錄未記載。,20000,\n"
         + "台南市,20260301,20260215,南市勞字第2號,臺豪鋼鐵股份有限公司高雄廠(張三),勞動基準法第32條,超時工作。,30000,\n"
         + "台北市,20260601,20260520,北市勞字第3號,陳詩茹即泰子企業行,勞動基準法第22條,工資未全額給付。,20000,\n")
PENSION = ("\ufeff主管機關,公告日期,處分日期,處分字號,事業單位名稱或負責人,違法法規法條,違反法規內容,處分金額或滯納金,備註說明\n"
           "台北市,20261207,20261030,北市勞資第11560571881號,珂汎國際有限公司,勞工退休金條例第12條第1項,"
           "雇主未依規定標準發給資遣費。,300000,\n")
INSURANCE = PENSION.replace("台北市,20261207,20261030,北市勞資第11560571881號,珂汎國際有限公司,勞工退休金條例第12條第1項,"
                            "雇主未依規定標準發給資遣費。,300000",
                            "勞動部勞工保險局,20261113,20261030,勞局納字第11501897311號,郭子微即歐琳達餐飲店,"
                            "勞工職業災害保險及保護法第12條,未為所屬勞工辦理投保、退保手續。,20000")
PENSION_ROW = {"主管機關": "台北市", "公告日期": "20261207", "處分日期": "20261030", "處分字號": "北市勞資第11560571881號",
               "事業單位名稱或負責人": "珂汎國際有限公司", "違法法規法條": "勞工退休金條例第12條第1項",
               "違反法規內容": "雇主未依規定標準發給資遣費。", "處分金額或滯納金": "300000", "備註說明": ""}
ELDER = ("主管機關,公告日期,處分日期,處分字號,事業單位名稱或負責人,違法法規法條,違反法規內容,備註說明\n"
         "高雄市,20230221,20221216,高市勞就字第11140146300號,極強股份有限公司/張坤銘,"
         "中高齡者及高齡者就業促進法第12條第1項,對求職人以年齡為由而予以差別待遇,\n")

CODE = {law: code for law, code in mol.SOURCES}


class FakeFetch:
    """依代號回傳 fixture；沒有的代號當成下載失敗。"""

    def __init__(self, files):
        self.files = files  # 代號 -> (bytes, charset)
        self.calls = []

    def __call__(self, url, dest):
        code = url.rsplit("/", 1)[1]
        self.calls.append(code)
        if code not in self.files:
            raise common.SourceError("HTTP 404")
        body, charset = self.files[code]
        with open(dest, "wb") as f:
            f.write(body)
        return charset


def labor_only():
    return FakeFetch({CODE["勞動基準法"]: (LABOR.encode("utf-8"), "utf-8")})


class FakeLookup:
    """勞動部 datastore 完整比對：rows 是 {代號: {完整名稱: [資料列]}}；fail 裡的代號當成連不上。"""

    def __init__(self, rows=None, fail=()):
        self.rows, self.fail, self.calls = rows or {}, set(fail), []

    def __call__(self, code, unit):
        self.calls.append((code, unit))
        if code in self.fail:
            raise common.SourceError("HTTP 503")
        return self.rows.get(code, {}).get(unit, []), "20261208T024629"


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.clock = time.time()

    def store(self, fetch, lookup=None):
        return mol.LaborStore(self.tmp.name, fetch=fetch, now=lambda: self.clock, spawn=lambda fn: fn(),
                              lookup=lookup or FakeLookup())


class ParseUnit(unittest.TestCase):
    def test_parse_unit_and_representative(self):
        self.assertEqual(mol.parse_unit("臺豪鋼鐵股份有限公司(Chen Hao)"), ("臺豪鋼鐵股份有限公司", "Chen Hao"))
        self.assertEqual(mol.parse_unit("千才科技股份有限公司(\n高嵩岳)"), ("千才科技股份有限公司", "高嵩岳"))
        self.assertEqual(mol.parse_unit("極強股份有限公司/張坤銘"), ("極強股份有限公司", "張坤銘"))
        self.assertEqual(mol.parse_unit("陳詩茹即泰子企業行"), ("陳詩茹即泰子企業行", None))
        self.assertEqual(mol.parse_unit("台灣某某股份有限公司(台北分公司)"), ("台灣某某股份有限公司(台北分公司)", None))

    def test_parse_unit_shop_suffix_and_label_prefix(self):
        self.assertEqual(mol.parse_unit("王小明(泰子商行)"), ("王小明(泰子商行)", None))
        self.assertEqual(mol.parse_unit("林大同(大同企業社)"), ("林大同(大同企業社)", None))
        self.assertEqual(mol.parse_unit("某某有限公司(負責人：王大明)"), ("某某有限公司", "王大明"))


class Search(Base):
    def test_labor_match_basis(self):
        r = self.store(labor_only()).search("台豪鋼鐵股份有限公司", representative="王小明")
        matches = [(x["unit_name"], x["match"], x["decision_date"]) for x in r["records"]]
        self.assertEqual(matches, [
            ("臺豪鋼鐵股份有限公司", "完全同名", "2026-11-30"),
            ("臺豪鋼鐵股份有限公司", "完全同名", "2024-12-20"),
            ("臺豪鋼鐵股份有限公司高雄廠", "名稱包含", "2026-02-15"),
        ])
        self.assertIsNone(r["records"][0]["representative_match"])  # 英文拼音不和中文姓名比
        self.assertIs(r["records"][1]["representative_match"], True)
        self.assertIs(r["records"][2]["representative_match"], False)
        first = r["records"][0]
        self.assertEqual(first["law"], "勞動基準法")
        self.assertEqual(first["amount"], 50000)
        self.assertEqual(first["doc_no"], "屏府勞動資字第1150320764號")
        self.assertIn("勞動基準法", r["data_as_of"])
        self.assertIn("announcement.mol.gov.tw", r["verify_url"])

    def test_without_representative_match_is_none(self):
        r = self.store(labor_only()).search("臺豪鋼鐵")
        self.assertTrue(all(x["representative_match"] is None for x in r["records"]))
        self.assertTrue(all(x["match"] == "名稱包含" for x in r["records"]))

    def test_labor_limit_reports_total(self):
        r = self.store(labor_only()).search("臺豪鋼鐵", limit=1)
        self.assertEqual((r["total"], r["returned"], len(r["records"])), (3, 1, 1))

    def test_amount_column_names(self):
        fetch = FakeFetch({CODE["勞工職業災害保險及保護法"]: (INSURANCE.encode("utf-8"), "utf-8")})
        r = self.store(fetch).search("歐琳達餐飲店")
        self.assertEqual(r["records"][0]["amount"], 20000)
        self.assertIsNone(r["records"][0]["unit_representative"])

    def test_pension_uses_exact_lookup(self):
        lookup = FakeLookup({CODE["勞工退休金條例"]: {"珂汎國際有限公司": [PENSION_ROW]}})
        fetch = labor_only()
        r = self.store(fetch, lookup).search("珂汎國際有限公司", representative="王大明")
        self.assertNotIn(CODE["勞工退休金條例"], fetch.calls)  # 108 MB 不下載
        pension = [(c, u) for c, u in lookup.calls if c == CODE["勞工退休金條例"]]
        self.assertEqual(pension, [(CODE["勞工退休金條例"], "珂汎國際有限公司"), (CODE["勞工退休金條例"], "珂汎國際有限公司(王大明)")])
        rec = next(x for x in r["records"] if x["law"] == "勞工退休金條例")
        self.assertEqual((rec["amount"], rec["match"], rec["decision_date"]), (300000, "完全同名", "2026-10-30"))
        self.assertIn("完整名稱", r["methods"]["勞工退休金條例"])
        self.assertIn("部分", r["methods"]["勞動基準法"])
        self.assertEqual(r["data_as_of"]["勞工退休金條例"], "2026-12-08T02:46:29+08:00")

    def test_big5_file(self):
        fetch = FakeFetch({CODE["中高齡者及高齡者就業促進法"]: (ELDER.encode("cp950"), "big5")})
        r = self.store(fetch).search("極強股份有限公司", representative="張坤銘")
        self.assertEqual(r["total"], 1)
        self.assertEqual(r["records"][0]["unit_representative"], "張坤銘")
        self.assertIs(r["records"][0]["representative_match"], True)

    def test_partial_search_matches_whole_unit_text(self):
        shop = HEADER + "台北市,20260601,20260520,北市勞字第4號,王小明(泰子商行),勞動基準法第22條,工資未全額給付。,20000,\n"
        fetch = FakeFetch({CODE["勞動基準法"]: (shop.encode("utf-8"), "utf-8")})
        r = self.store(fetch).search("泰子商行")
        self.assertEqual([(x["unit"], x["match"]) for x in r["records"]], [("王小明(泰子商行)", "名稱包含")])

    def test_all_sources_failed_raises(self):
        lookup = FakeLookup(fail={code for _, code in mol.SOURCES})
        with self.assertRaises(common.SourceError) as cm:
            self.store(FakeFetch({}), lookup).search("臺豪鋼鐵")
        self.assertIn("勞動部", str(cm.exception))

    def test_name_too_short(self):
        with self.assertRaises(ValueError) as cm:
            self.store(labor_only()).search(" 台 ")
        self.assertIn("至少 2 個字", str(cm.exception))


class Cache(Base):
    def test_cache_reused_within_24h(self):
        fetch = labor_only()
        store = self.store(fetch)
        store.search("臺豪鋼鐵")
        self.clock += 23 * 3600
        store.search("臺豪鋼鐵")
        self.assertEqual(fetch.calls.count(CODE["勞動基準法"]), 1)
        self.clock += 2 * 3600
        store.search("臺豪鋼鐵")
        self.assertEqual(fetch.calls.count(CODE["勞動基準法"]), 2)

    def test_failed_refresh_keeps_old_cache(self):
        store = self.store(labor_only())
        store.search("臺豪鋼鐵")
        store.fetch = FakeFetch({})
        self.clock += 25 * 3600
        r = store.search("臺豪鋼鐵")
        self.assertEqual(r["total"], 3)
        failed = {f["law"]: f for f in r["failed_sources"]}
        self.assertIsNotNone(failed["勞動基準法"]["using_data_from"])
        self.assertIn("HTTP 404", failed["勞動基準法"]["error"])
        self.assertEqual(os.listdir(self.tmp.name).count(CODE["勞動基準法"] + ".db"), 1)
        self.assertFalse([n for n in os.listdir(self.tmp.name) if n.endswith(".part")])

    def test_missing_file_falls_back_to_exact_lookup(self):
        lookup = FakeLookup()
        r = self.store(labor_only(), lookup).search("臺豪鋼鐵")
        self.assertEqual(r["total"], 3)
        self.assertEqual(r["failed_sources"], [])
        self.assertIn("部分", r["methods"]["勞動基準法"])
        self.assertIn("完整名稱", r["methods"]["就業服務法"])
        self.assertIn((CODE["就業服務法"], "臺豪鋼鐵"), lookup.calls)
        self.assertNotIn((CODE["勞動基準法"], "臺豪鋼鐵"), lookup.calls)

    def test_lookup_down_is_failed_source(self):
        lookup = FakeLookup(fail={CODE["就業服務法"]})
        r = self.store(labor_only(), lookup).search("臺豪鋼鐵")
        failed = {f["law"]: f for f in r["failed_sources"]}
        self.assertEqual(list(failed), ["就業服務法"])
        self.assertIn("HTTP 503", failed["就業服務法"]["error"])
        self.assertIsNone(failed["就業服務法"]["using_data_from"])
        self.assertEqual(r["total"], 3)

    def test_failed_download_waits_30_minutes_before_retry(self):
        fetch = FakeFetch({})
        store = self.store(fetch)
        store.search("臺豪鋼鐵")
        self.clock += 29 * 60
        store.search("臺豪鋼鐵")
        self.assertEqual(fetch.calls.count(CODE["勞動基準法"]), 1)
        self.clock += 2 * 60
        store.search("臺豪鋼鐵")
        self.assertEqual(fetch.calls.count(CODE["勞動基準法"]), 2)

    def test_unexpected_refresh_error_is_recorded(self):
        def broken(url, dest):
            raise RuntimeError("意外錯誤")
        store = self.store(broken)
        store.search("臺豪鋼鐵")
        self.assertIn("意外錯誤", store.errors[CODE["勞動基準法"]])

    def test_corrupt_cache_falls_back_to_exact_lookup(self):
        store = self.store(labor_only())
        store.search("臺豪鋼鐵")
        with open(os.path.join(self.tmp.name, CODE["勞動基準法"] + ".db"), "wb") as f:
            f.write(b"not a database" * 100)
        lookup = FakeLookup()
        store.lookup = lookup
        r = store.search("臺豪鋼鐵")
        self.assertIn("完整名稱", r["methods"]["勞動基準法"])
        self.assertIn((CODE["勞動基準法"], "臺豪鋼鐵"), lookup.calls)
        self.assertIn("勞動基準法", [f["law"] for f in r["failed_sources"]])

    def test_bad_format_keeps_exact_lookup(self):
        fetch = FakeFetch({CODE["勞動基準法"]: ("<html>維護中</html>".encode("utf-8"), "utf-8")})
        store = self.store(fetch)
        r = store.search("臺豪鋼鐵")
        self.assertIn("完整名稱", r["methods"]["勞動基準法"])
        self.assertIn("格式", store.errors[CODE["勞動基準法"]])


class Download(unittest.TestCase):
    def test_incomplete_download_is_error(self):
        class Resp(io.BytesIO):
            headers = mock.Mock(**{"get.return_value": "1000", "get_content_charset.return_value": "utf-8"})

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False
        with tempfile.TemporaryDirectory() as tmp, \
                mock.patch("urllib.request.urlopen", return_value=Resp(b"x" * 400)):
            with self.assertRaises(common.SourceError) as cm:
                common.download("https://example.test/a.csv", os.path.join(tmp, "a.part"))
        self.assertIn("不完整", str(cm.exception))


if __name__ == "__main__":
    unittest.main()
