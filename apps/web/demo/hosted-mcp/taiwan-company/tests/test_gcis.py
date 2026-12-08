"""gcis.py 的測試：不連網，用固定的經濟部商工登記 API 回應（2026-12-02 實際查到的格式）。
執行：在 taiwan-company 目錄 `python -m unittest discover -s tests`"""
import io
import unittest

import gcis

ENTITY, COMPANY, COMPANY_ITEMS, BUSINESS, SEARCH = gcis.ENTITY, gcis.COMPANY, gcis.COMPANY_ITEMS, gcis.BUSINESS, gcis.SEARCH


def entity(company="N", branch="N", business="N"):
    return [{"Year": "115", "exist": company, "TYPE": "公司"},
            {"Year": "115", "exist": branch, "TYPE": "分公司"},
            {"Year": "115", "exist": business, "TYPE": "商業"}]


class FakeApi:
    """依 API 代號回傳固定資料，並記下查了哪些 API 與條件。"""

    def __init__(self, responses):
        self.responses = responses
        self.calls = []

    def __call__(self, api_id, filter_expr, top=50):
        self.calls.append((api_id, filter_expr))
        result = self.responses.get(api_id, [])
        if isinstance(result, Exception):
            raise result
        return result


class UbnChecksum(unittest.TestCase):
    def test_valid_numbers(self):
        # 台積電、新富工業、微意識商行（合夥），都是經濟部查得到的真實統編
        for ubn in ["22099131", "63304348", "88539336"]:
            self.assertTrue(gcis.valid_ubn(ubn), ubn)

    def test_seventh_digit_seven_has_two_ways_to_pass(self):
        # 第 7 碼是 7 時，乘積和為 10，取 1 或 0 都可以（財政部 110 年檢查碼邏輯）
        self.assertTrue(gcis.valid_ubn("10458574"))

    def test_invalid_numbers(self):
        for ubn in ["22099132", "1234567", "2209913a", ""]:
            self.assertFalse(gcis.valid_ubn(ubn), ubn)


class RocDate(unittest.TestCase):
    def test_converts_roc_date(self):
        self.assertEqual(gcis.roc_to_iso("0760221"), "1987-02-21")
        self.assertEqual(gcis.roc_to_iso("1151126"), "2026-11-26")

    def test_empty_stays_none(self):
        self.assertIsNone(gcis.roc_to_iso(""))
        self.assertIsNone(gcis.roc_to_iso(None))


class LookupUbn(unittest.TestCase):
    def test_bad_checksum_does_not_call_api(self):
        api = FakeApi({})
        r = gcis.lookup_ubn("22099132", api)
        self.assertFalse(r["valid_checksum"])
        self.assertEqual(api.calls, [])
        self.assertIn("檢查碼", r["note"])

    def test_company_returns_profile_and_business_items(self):
        api = FakeApi({
            ENTITY: entity(company="Y"),
            COMPANY: [{"Business_Accounting_NO": "63304348", "Company_Status_Desc": "核准設立", "Company_Name": "新富工業股份有限公司",
                       "Capital_Stock_Amount": 10000000, "Paid_In_Capital_Amount": 10000000, "Responsible_Name": "王小明",
                       "Company_Location": "臺北市", "Register_Organization_Desc": "臺北市政府", "Company_Setup_Date": "0580802",
                       "Change_Of_Approval_Data": "1100101", "Revoke_App_Date": "", "Sus_App_Date": "", "Sus_Beg_Date": "", "Sus_End_Date": ""}],
            COMPANY_ITEMS: [{"Business_Accounting_NO": "63304348", "Cmp_Business": [
                {"Business_Seq_NO": "0001", "Business_Item": "F106020", "Business_Item_Desc": "日常用品批發業"},
                {"Business_Seq_NO": "0002", "Business_Item": "F401010", "Business_Item_Desc": "國際貿易業"}]}],
        })
        r = gcis.lookup_ubn("63304348", api)
        self.assertTrue(r["found"])
        self.assertEqual(r["entity_type"], "公司")
        self.assertEqual(r["name"], "新富工業股份有限公司")
        self.assertEqual(r["status"], "核准設立")
        self.assertEqual(r["setup_date"], "1969-08-02")
        self.assertEqual(r["capital"], 10000000)
        self.assertEqual(r["business_items"], [{"code": "F106020", "name": "日常用品批發業"}, {"code": "F401010", "name": "國際貿易業"}])
        self.assertIn((COMPANY, "Business_Accounting_NO eq 63304348"), api.calls)
        self.assertIn("findbiz.nat.gov.tw", r["verify_url"])

    def test_business_reports_sole_or_partnership(self):
        api = FakeApi({
            ENTITY: entity(business="Y"),
            BUSINESS: [{"President_No": "88539336", "Business_Name": "微意識商行", "Business_Current_Status": "01",
                        "Business_Current_Status_Desc": "核准設立", "Business_Setup_Approve_Date": "1110128",
                        "Business_Organization_Type_Desc": "合夥", "Agency_Desc": "臺中市政府", "Business_Address": "臺中市西區",
                        "Business_Item_Old": [{"Business_Seq_No": "1", "Business_Item": "F204110", "Business_Item_Desc": "布疋、衣著、鞋、帽、傘、服飾品零售業"}]}],
        })
        r = gcis.lookup_ubn("88539336", api)
        self.assertEqual(r["entity_type"], "商業")
        self.assertEqual(r["organization"], "合夥")
        self.assertEqual(r["name"], "微意識商行")
        self.assertEqual(r["setup_date"], "2022-01-28")
        self.assertEqual(r["business_items"], [{"code": "F204110", "name": "布疋、衣著、鞋、帽、傘、服飾品零售業"}])

    def test_branch_office_only_reports_type(self):
        # 用分公司統編查分公司的 API 限定授權 IP（2026-12-02 實測「非授權介接之IP」），只回類型與公示查詢網址
        api = FakeApi({ENTITY: entity(branch="Y")})
        r = gcis.lookup_ubn("27950876", api)
        self.assertTrue(r["found"])
        self.assertEqual(r["entity_type"], "分公司")
        self.assertEqual(api.calls, [(ENTITY, "NO eq 27950876")])
        self.assertIn("findbiz.nat.gov.tw", r["verify_url"])

    def test_not_registered_explains_other_possibilities(self):
        api = FakeApi({ENTITY: entity()})
        r = gcis.lookup_ubn("12345675", api)
        self.assertTrue(r["valid_checksum"])
        self.assertFalse(r["found"])
        self.assertIn("執行業務", r["note"])

    def test_suspended_company_is_flagged(self):
        api = FakeApi({
            ENTITY: entity(company="Y"),
            COMPANY: [{"Business_Accounting_NO": "63304348", "Company_Status_Desc": "停業", "Company_Name": "某公司",
                       "Company_Setup_Date": "1000101", "Sus_Beg_Date": "1150101", "Sus_End_Date": "1151231"}],
            COMPANY_ITEMS: [],
        })
        r = gcis.lookup_ubn("63304348", api)
        self.assertEqual(r["status"], "停業")
        self.assertEqual(r["suspended"], {"from": "2026-01-01", "to": "2026-12-31"})
        self.assertIn("停業", r["warnings"][0])


class SearchCompanies(unittest.TestCase):
    def test_search_active_companies_by_name(self):
        api = FakeApi({SEARCH: [{"Business_Accounting_NO": "22099131", "Company_Name": "台灣積體電路製造股份有限公司",
                                 "Company_Status_Desc": "核准設立", "Responsible_Name": "魏哲家", "Company_Location": "新竹市"}]})
        r = gcis.search_companies("台灣積體電路", api)
        self.assertEqual(api.calls, [(SEARCH, "Company_Name like 台灣積體電路 and Company_Status eq 01")])
        self.assertEqual(r["results"][0]["ubn"], "22099131")

    def test_rejects_short_or_unsafe_keyword(self):
        for bad in ["台", "a and Company_Status eq 02"]:
            with self.assertRaises(ValueError):
                gcis.search_companies(bad, FakeApi({}))

    def test_include_inactive_queries_every_status(self):
        # API 規定一定要帶狀態代碼（01～33），所以要找已解散、破產的公司只能逐一查再合併
        def api(api_id, filter_expr, top=50):
            calls.append(filter_expr)
            if filter_expr.endswith("eq 06"):
                return [{"Business_Accounting_NO": "05086977", "Company_Name": "保裕建設股份有限公司", "Company_Status_Desc": "破產"}]
            if filter_expr.endswith("eq 01"):
                return [{"Business_Accounting_NO": "12345675", "Company_Name": "保裕建設開發有限公司", "Company_Status_Desc": "核准設立"}]
            return []
        calls = []
        r = gcis.search_companies("保裕建設", api, include_inactive=True)
        self.assertEqual(sorted(calls), [f"Company_Name like 保裕建設 and Company_Status eq {c:02d}" for c in range(1, 34)])
        self.assertEqual([x["status"] for x in r["results"]], ["核准設立", "破產"])
        self.assertNotIn("只列核准設立", r["note"])

    def test_include_inactive_keeps_results_when_some_statuses_fail(self):
        def api(api_id, filter_expr, top=50):
            if filter_expr.endswith("eq 06"):
                return [{"Business_Accounting_NO": "05086977", "Company_Name": "保裕建設股份有限公司", "Company_Status_Desc": "破產"}]
            if filter_expr.endswith(("eq 02", "eq 03")):
                raise gcis.GcisError("經濟部商工登記 API 暫時連不上")
            return []
        r = gcis.search_companies("保裕建設", api, include_inactive=True)
        self.assertEqual([x["status"] for x in r["results"]], ["破產"])
        self.assertIn("2 種登記狀態這次沒查成", r["note"])

    def test_include_inactive_all_failed_raises(self):
        def down(api_id, filter_expr, top=50):
            raise gcis.GcisError("經濟部商工登記 API 暫時連不上")
        with self.assertRaises(gcis.GcisError):
            gcis.search_companies("保裕建設", down, include_inactive=True)

    def test_include_inactive_marks_truncation(self):
        def many(api_id, filter_expr, top=50):
            code = filter_expr[-2:]
            return [{"Business_Accounting_NO": f"{code}{i:06d}", "Company_Name": f"保裕建設{code}{i}", "Company_Status_Desc": code} for i in range(2)]
        r = gcis.search_companies("保裕建設", many, include_inactive=True)
        self.assertEqual(len(r["results"]), 50)
        self.assertIs(r["truncated"], True)
        self.assertIs(gcis.search_companies("保裕建設", lambda *a, **k: [], include_inactive=True)["truncated"], False)


class Directors(unittest.TestCase):
    ROWS = [
        {"Person_Position_Name": "董事長", "Person_Name": "魏哲家", "Juristic_Person_Name": "", "Person_Shareholding": 7656724},
        {"Person_Position_Name": "董事", "Person_Name": "葉俊顯", "Juristic_Person_Name": "行政院國家發展基金管理會", "Person_Shareholding": 1653709980},
    ]

    def test_directors_maps_fields(self):
        api = FakeApi({gcis.DIRECTORS: self.ROWS})
        r = gcis.get_directors("22099131", api)
        self.assertEqual(api.calls, [(gcis.DIRECTORS, "Business_Accounting_NO eq 22099131")])
        self.assertTrue(r["found"])
        self.assertEqual(r["directors"][1], {"title": "董事", "name": "葉俊顯", "juristic_person": "行政院國家發展基金管理會", "shares": 1653709980})
        self.assertIn("公司法第 393 條", r["legal_basis"])

    def test_no_directors_explains_why(self):
        r = gcis.get_directors("88539336", FakeApi({}))
        self.assertFalse(r["found"])
        self.assertIn("商業", r["note"])

    def test_bad_checksum_skips_api(self):
        api = FakeApi({})
        r = gcis.get_directors("22099132", api)
        self.assertFalse(r["found"])
        self.assertEqual(api.calls, [])


class ApiErrors(unittest.TestCase):
    def test_api_failure_raises_readable_error(self):
        api = FakeApi({ENTITY: gcis.GcisError("經濟部商工登記 API 暫時連不上")})
        with self.assertRaises(gcis.GcisError):
            gcis.lookup_ubn("22099131", api)


class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class Fetch(unittest.TestCase):
    """fetch 本身的錯誤處理：換掉 urlopen，不連網。"""

    def setUp(self):
        self.orig = gcis.urllib.request.urlopen

    def tearDown(self):
        gcis.urllib.request.urlopen = self.orig

    def respond(self, body):
        gcis.urllib.request.urlopen = lambda *a, **kw: FakeResponse(body)

    def test_list_of_rows_passes_through(self):
        self.respond('[{"TYPE": "公司", "exist": "Y"}]'.encode("utf-8"))
        self.assertEqual(gcis.fetch(gcis.ENTITY, "NO eq 22099131"), [{"TYPE": "公司", "exist": "Y"}])

    def test_empty_body_is_no_rows(self):
        self.respond(b"  ")
        self.assertEqual(gcis.fetch(gcis.ENTITY, "NO eq 22099131"), [])

    def test_bad_bodies_become_gcis_error(self):
        # 非 JSON、非 UTF-8、JSON 但不是資料列（例如維護中的錯誤物件）都要轉成看得懂的錯誤，不能變成 AttributeError
        for body in [b"<html>maintenance</html>", "維護中".encode("big5"), b'{"error": "maintenance"}', b'["a", "b"]']:
            self.respond(body)
            with self.assertRaises(gcis.GcisError, msg=body):
                gcis.fetch(gcis.ENTITY, "NO eq 22099131")

    def test_too_many_connections_says_busy(self):
        # 2026-12-08 實測：同時 6 條連線時經濟部回這段純文字
        self.respond("超出同時最大連線數量。".encode("utf-8"))
        with self.assertRaises(gcis.GcisError) as cm:
            gcis.fetch(gcis.SEARCH, "Company_Name like 保裕建設 and Company_Status eq 01")
        self.assertIn("同時查詢的人太多", str(cm.exception))

    def test_too_many_connections_retries_once(self):
        bodies = ["超出同時最大連線數量。".encode("utf-8"), '[{"TYPE": "公司"}]'.encode("utf-8")]
        gcis.urllib.request.urlopen = lambda *a, **kw: FakeResponse(bodies.pop(0))
        orig_sleep = gcis.time.sleep
        gcis.time.sleep = lambda s: None
        self.addCleanup(setattr, gcis.time, "sleep", orig_sleep)
        self.assertEqual(gcis.fetch(gcis.SEARCH, "Company_Name like 保裕建設 and Company_Status eq 01"), [{"TYPE": "公司"}])

    def test_at_most_three_connections_at_once(self):
        # 經濟部限制同時連線數，所有工具（含模型並行呼叫）共用 3 條
        import threading
        import time as _time
        active, peak, lock = [0], [0], threading.Lock()

        def slow(*a, **kw):
            with lock:
                active[0] += 1
                peak[0] = max(peak[0], active[0])
            _time.sleep(0.05)
            with lock:
                active[0] -= 1
            return FakeResponse(b"[]")
        gcis.urllib.request.urlopen = slow
        threads = [threading.Thread(target=gcis.fetch, args=(gcis.ENTITY, "NO eq 22099131")) for _ in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertLessEqual(peak[0], 3)

    def test_network_error_becomes_gcis_error(self):
        def down(*_a, **_kw):
            raise gcis.urllib.error.URLError("timed out")
        gcis.urllib.request.urlopen = down
        with self.assertRaises(gcis.GcisError):
            gcis.fetch(gcis.ENTITY, "NO eq 22099131")


if __name__ == "__main__":
    unittest.main()
