"""fia.py 的測試：不連網，用 2026-12-08 財政部稅籍 API 實際查到的回應。
執行：在 taiwan-company 目錄 `python -m unittest discover -s tests`"""
import io
import unittest
import urllib.error
from unittest import mock

import fia

TSMC = {
    "ban": "22099131", "businessAddress": "新竹市東　區科園里科學園區力行六路８號", "headquartersBan": "",
    "businessNm": "台灣積體電路製造股份有限公司", "capitalAmount": 259323700670, "businessSetupDate": "0760321",
    "businessType": "股份有限公司", "isUseInvoice": "Y",
    "industryCd": "261199", "industryNm": "其他積體電路製造", "industryCd1": "261111", "industryNm1": "矽晶圓製造",
    "industryCd2": "282011", "industryNm2": "一次電池製造", "industryCd3": "", "industryNm3": "",
}


class LookupTaxRegistration(unittest.TestCase):
    def test_tax_found_maps_fields(self):
        r = fia.lookup_tax_registration("22099131", lambda ubn: TSMC)
        self.assertTrue(r["found"])
        self.assertIs(r["uses_invoice"], True)
        self.assertEqual(r["setup_date"], "1987-03-21")
        self.assertEqual(r["organization"], "股份有限公司")
        self.assertEqual(r["industries"], [
            {"code": "261199", "name": "其他積體電路製造"}, {"code": "261111", "name": "矽晶圓製造"},
            {"code": "282011", "name": "一次電池製造"}])
        self.assertIsNone(r["headquarters_ubn"])
        self.assertIn("eip.fia.gov.tw", r["source_url"])

    def test_not_using_invoice(self):
        r = fia.lookup_tax_registration("22099131", lambda ubn: {**TSMC, "isUseInvoice": "N"})
        self.assertIs(r["uses_invoice"], False)

    def test_tax_404_is_not_closed(self):
        r = fia.lookup_tax_registration("05086977", lambda ubn: None)
        self.assertFalse(r["found"])
        self.assertIn("不在財政部營業中稅籍資料", r["note"])
        self.assertIn("不代表已歇業", r["note"])

    def test_tax_bad_checksum_skips_api(self):
        def boom(ubn):
            raise AssertionError("不該呼叫 API")
        r = fia.lookup_tax_registration("22099132", boom)
        self.assertFalse(r["found"])
        self.assertIn("檢查碼", r["note"])


class Fetch(unittest.TestCase):
    def test_404_is_none(self):
        err = urllib.error.HTTPError("u", 404, "Not Found", {}, io.BytesIO(b'{"error":"Not Found"}'))
        with mock.patch("urllib.request.urlopen", side_effect=err):
            self.assertIsNone(fia.fetch("05086977"))

    def test_server_error_is_readable(self):
        err = urllib.error.HTTPError("u", 503, "Unavailable", {}, io.BytesIO(b""))
        with mock.patch("urllib.request.urlopen", side_effect=err):
            with self.assertRaises(fia.FiaError) as cm:
                fia.fetch("22099131")
        self.assertIn("財政部", str(cm.exception))

    def test_network_error_is_readable(self):
        with mock.patch("urllib.request.urlopen", side_effect=urllib.error.URLError("timed out")):
            with self.assertRaises(fia.FiaError):
                fia.fetch("22099131")

    def test_non_json_is_readable(self):
        class Resp(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False
        with mock.patch("urllib.request.urlopen", return_value=Resp(b"<html>maintenance</html>")):
            with self.assertRaises(fia.FiaError):
                fia.fetch("22099131")


if __name__ == "__main__":
    unittest.main()
