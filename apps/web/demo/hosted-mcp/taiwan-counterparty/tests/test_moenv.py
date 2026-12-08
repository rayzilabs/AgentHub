"""moenv.py 的測試：不連網。錯誤訊息是 2026-12-08 實測環境部 API 的回應。"""
import json
import unittest
import urllib.parse

import common
import moenv

KEY = "11111111-2222-3333-4444-555555555555"
RECORD = {
    "ems_no": "E5600001", "fac_name": "某某化工股份有限公司某某廠", "county_name": "高雄市",
    "document_no": "高市環局稽字第1150000001號", "transgress_date": "2026-03-01", "transgress_law": "空氣污染防制法第24條",
    "penalty_money": "100000", "penalty_date": "2026-04-01", "ispetition": "否", "petition_results": "",
    "transgress_type": "空", "transgress_name": "某某化工股份有限公司", "openinfor": "未依許可證內容操作",
    "ban": "22099131", "paymentstate": "已繳清", "isimportant": "否", "is_improve": "是",
}


def returns(body):
    def api(ubn, key, limit):
        return body.encode("utf-8") if isinstance(body, str) else body
    return api


class Check(unittest.TestCase):
    def test_env_without_key(self):
        def boom(*a):
            raise AssertionError("沒有金鑰不該呼叫 API")
        r = moenv.check("22099131", key="", api=boom)
        self.assertIs(r["available"], False)
        self.assertIn("尚未設定環境部金鑰", r["note"])
        self.assertEqual(r["verify_url"], "https://prtr.moenv.gov.tw/")

    def test_env_bad_key(self):
        for body in ("該 API KEY 不存在或已失效。", "api_key 不存在。"):
            with self.assertRaises(moenv.MoenvError) as cm:
                moenv.check("22099131", key=KEY, api=returns(body))
            self.assertIn("金鑰", str(cm.exception))
            self.assertNotIn(KEY, str(cm.exception))

    def test_env_maintenance(self):
        def down(*a):
            raise common.SourceError("HTTP 503")
        for api in (down, returns("<html>系統維護中</html>")):
            with self.assertRaises(moenv.MoenvError) as cm:
                moenv.check("22099131", key=KEY, api=api)
            self.assertIn("prtr.moenv.gov.tw", str(cm.exception))

    def test_env_maps_records(self):
        body = json.dumps({"total": "1", "records": [RECORD]}, ensure_ascii=False)
        r = moenv.check("22099131", key=KEY, api=returns(body))
        self.assertIs(r["available"], True)
        self.assertEqual(r["total"], 1)
        rec = r["records"][0]
        self.assertEqual(rec["裁處書字號"], "高市環局稽字第1150000001號")
        self.assertEqual(rec["違反事實"], "未依許可證內容操作")
        self.assertEqual(rec["罰鍰是否繳清"], "已繳清")
        self.assertIsNone(rec["訴願訴訟結果"])
        self.assertNotIn(KEY, json.dumps(r, ensure_ascii=False))
        self.assertIn("queried_at", r)

    def test_env_rows_for_other_ubn_mean_filter_failed(self):
        # 篩選沒作用時 API 會回別家的資料，不能當成這家的命中
        other = dict(RECORD, ban="12345678")
        body = json.dumps({"total": "2", "records": [RECORD, other]}, ensure_ascii=False)
        with self.assertRaises(moenv.MoenvError) as cm:
            moenv.check("22099131", key=KEY, api=returns(body))
        self.assertIn("篩選", str(cm.exception))
        self.assertIn("prtr.moenv.gov.tw", str(cm.exception))

    def test_env_bad_ubn(self):
        def boom(*a):
            raise AssertionError("檢查碼錯誤不該呼叫 API")
        r = moenv.check("22099132", key=KEY, api=boom)
        self.assertIs(r["found"], False)
        self.assertIn("檢查碼", r["note"])

    def test_url_filters_by_ubn_newest_first(self):
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(moenv.build_url("22099131", KEY, 30)).query)
        self.assertEqual(query["filters"], ["ban,EQ,22099131"])
        self.assertEqual(query["sort"], ["penalty_date desc"])
        self.assertEqual(query["limit"], ["30"])
        self.assertEqual(query["api_key"], [KEY])


if __name__ == "__main__":
    unittest.main()
