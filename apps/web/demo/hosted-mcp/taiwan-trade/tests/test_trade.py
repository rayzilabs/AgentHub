"""trade.py 的測試：不連網，用 2026-12-29 國際貿易署開放資料的實際欄位與寫法。"""
import unittest
from datetime import date

import common
import trade
from fixtures import FakeFetch

ALL_GOODS = ("﻿貨品號列,輸入輸出,實施日期,截止日期,規定代號\n"
             '85171300005,E,1120623,,"123 S01"\n'
             '85171300005,I,1120623,,"123 602"\n'
             '85171300005,I,1010101,1120622,"121"\n'
             '04090000007,I,0950623,,"123 F01 MW0"\n')
IREG = ("﻿輸入規定代號,規定中文說明,規定英文說明,規定生效日,資料筆數\n"
        "(空白),准許（免除簽發許可證）。,Import permitted (free from licensing),0880701,12605\n"
        "121,由經濟部國際貿易署簽發輸入許可證。,x,1130301,3\n"
        "602,（一）進口屬「應經核准之電信管制射頻器材」，應取得國家通訊傳播委員會核發之進口核准證。,x,1110415,55\n"
        "F01,輸入商品應依照「食品及相關產品輸入查驗辦法」規定，向衛生福利部食品藥物管理署申請辦理輸入查驗。,x,1030210,2160\n"
        "MW0,大陸物品不准輸入。,x,0880420,2631\n")
EREG = ("﻿輸出規定代號,規定中文說明,規定英文說明,規定生效日,資料筆數\n"
        "(空白),准許（免除簽發許可證）。,Export permitted (free from licensing),0880701,12252\n"
        "S01,輸往北韓敏感貨品清單內列管項目出口或再出口至北韓者，應申請戰略性高科技貨品輸出許可證。,x,1130116,455\n")
ADMIN = ("﻿序號,主管機關,輸入規定代號,輸出規定代號,單位物件識別碼OID\n"
         "1,國家通訊傳播委員會,602,,2.16.886.101\n"
         "2,衛生福利部食品藥物管理署,F01,,2.16.886.102\n"
         "3,經濟部國際貿易署,121 MW0,121 S01,2.16.886.103\n")
ENTITY = ("﻿名稱name,別名alias,地址address,護照號碼IDNumber,產製日期createdate\n"
          '"DALIAN GLOBAL UNITY SHIPPING CO., LTD.; 簡體中文：大连宁联船务有限公司","DALIAN GLOBAL UNITY SHIPPING AGENCY","Dalian China","","20261228"\n'
          '"ARMED ISLAMIC GROUP","GIA; GROUPEMENT ISLAMIQUE ARME","","","20261228"\n'
          '"SUN, Wei; 簡體中文：孙伟","","Liaoning Province China","210521198207010412","20261228"\n')


def rule_files():
    return {trade.URLS["all_goods"]: ALL_GOODS, trade.URLS["ireg"]: IREG, trade.URLS["ereg"]: EREG, trade.URLS["admin"]: ADMIN}


class Clock:
    def __init__(self):
        self.t = 1_000_000.0

    def __call__(self):
        return self.t


class Rules(unittest.TestCase):
    def test_current_codes_with_description_and_authority(self):
        r = trade.TradeRules(FakeFetch(rule_files())).rules_for("8517.13.00.00-5", date(2026, 12, 29))
        imp = {x["code"]: x for x in r["import"]}
        self.assertEqual(set(imp), {"123", "602"})
        self.assertIn("電信管制射頻器材", imp["602"]["description"])
        self.assertEqual(imp["602"]["authorities"], ["國家通訊傳播委員會"])
        self.assertEqual(imp["602"]["since"], "2023-06-23")
        self.assertEqual(imp["123"]["description"], "准許（免除簽發許可證）。")
        self.assertEqual([x["code"] for x in r["export"]], ["123", "S01"])
        self.assertEqual(r["export"][1]["authorities"], ["經濟部國際貿易署"])
        self.assertIn("trade.gov.tw", r["source_url"])

    def test_old_rows_used_for_past_date(self):
        r = trade.TradeRules(FakeFetch(rule_files())).rules_for("85171300005", date(2020, 1, 1))
        self.assertEqual([x["code"] for x in r["import"]], ["121"])

    def test_unknown_code_is_lookup_error(self):
        with self.assertRaises(LookupError):
            trade.TradeRules(FakeFetch(rule_files())).rules_for("85171300000", date(2026, 12, 29))

    def test_explain_codes(self):
        r = trade.TradeRules(FakeFetch(rule_files())).explain(["MW0", "f01", "ZZZ"], "import")
        self.assertEqual([x["code"] for x in r["codes"]], ["MW0", "F01", "ZZZ"])
        self.assertEqual(r["codes"][0]["description"], "大陸物品不准輸入。")
        self.assertIsNone(r["codes"][2]["description"])

    def test_cached_for_a_day_then_refreshed(self):
        fetch, clock = FakeFetch(rule_files()), Clock()
        rules = trade.TradeRules(fetch, clock)
        rules.rules_for("85171300005", date(2026, 12, 29))
        n = len(fetch.calls)
        rules.rules_for("85171300005", date(2026, 12, 29))
        self.assertEqual(len(fetch.calls), n)
        clock.t += 25 * 3600
        rules.rules_for("85171300005", date(2026, 12, 29))
        self.assertGreater(len(fetch.calls), n)

    def test_refresh_failure_keeps_old_data_with_warning(self):
        fetch, clock = FakeFetch(rule_files()), Clock()
        rules = trade.TradeRules(fetch, clock)
        rules.rules_for("85171300005", date(2026, 12, 29))
        clock.t += 25 * 3600
        fetch.fail = {trade.URLS["all_goods"]}
        r = rules.rules_for("85171300005", date(2026, 12, 29))
        self.assertEqual({x["code"] for x in r["import"]}, {"123", "602"})
        self.assertTrue(any("HTTP 500" in w for w in r["warnings"]))

    def test_refresh_failure_waits_before_retrying(self):
        fetch, clock = FakeFetch(rule_files()), Clock()
        rules = trade.TradeRules(fetch, clock)
        rules.rules_for("85171300005", date(2026, 12, 29))
        clock.t += 25 * 3600
        fetch.fail = {trade.URLS["all_goods"]}
        rules.rules_for("85171300005", date(2026, 12, 29))
        n = fetch.calls.count(trade.URLS["all_goods"])
        clock.t += 60
        r = rules.rules_for("85171300005", date(2026, 12, 29))
        self.assertEqual(fetch.calls.count(trade.URLS["all_goods"]), n)
        self.assertTrue(any("HTTP 500" in w for w in r["warnings"]))
        clock.t += trade.RETRY
        rules.rules_for("85171300005", date(2026, 12, 29))
        self.assertEqual(fetch.calls.count(trade.URLS["all_goods"]), n + 1)

    def test_retry_wait_counts_from_when_the_failure_ended(self):
        files, clock = rule_files(), Clock()
        rules = trade.TradeRules(FakeFetch(files), clock)
        rules.rules_for("85171300005", date(2026, 12, 29))
        calls = []

        def slow_failure(url, timeout=60):
            calls.append(url)
            if url == trade.URLS["all_goods"]:
                clock.t += 60
                raise common.SourceError("逾時")
            return files[url].encode("utf-8"), {}

        for cache in rules.cache.values():
            cache.fetch = slow_failure
        clock.t += 25 * 3600
        rules.rules_for("85171300005", date(2026, 12, 29))
        clock.t += trade.RETRY - 30
        rules.rules_for("85171300005", date(2026, 12, 29))
        self.assertEqual(calls.count(trade.URLS["all_goods"]), 1)

    def test_downloads_use_short_timeout(self):
        fetch = FakeFetch(rule_files())
        trade.TradeRules(fetch).rules_for("85171300005", date(2026, 12, 29))
        self.assertEqual(set(fetch.timeouts), {trade.TIMEOUT})
        self.assertLessEqual(trade.TIMEOUT * 4, 100)

    def test_maintenance_page_does_not_replace_cached_data(self):
        fetch, clock = FakeFetch(rule_files()), Clock()
        rules = trade.TradeRules(fetch, clock)
        rules.rules_for("85171300005", date(2026, 12, 29))
        clock.t += 25 * 3600
        fetch.files[trade.URLS["all_goods"]] = "<html><body>系統維護中</body></html>"
        r = rules.rules_for("85171300005", date(2026, 12, 29))
        self.assertEqual({x["code"] for x in r["import"]}, {"123", "602"})
        self.assertTrue(any("欄位" in w for w in r["warnings"]))

    def test_unexpected_date_format_is_source_error(self):
        files = rule_files()
        files[trade.URLS["all_goods"]] = files[trade.URLS["all_goods"]].replace("1120623,,", "20270101,,", 1)
        with self.assertRaises(common.SourceError) as cm:
            trade.TradeRules(FakeFetch(files)).rules_for("85171300005", date(2026, 12, 29))
        self.assertIn("日期", str(cm.exception))

    def test_description_newer_than_query_date_is_warned(self):
        r = trade.TradeRules(FakeFetch(rule_files())).rules_for("85171300005", date(2023, 7, 1))
        self.assertTrue(any("S01" in w and "2024-01-16" in w for w in r["warnings"]))

    def test_first_download_failure_is_source_error(self):
        with self.assertRaises(common.SourceError) as cm:
            trade.TradeRules(FakeFetch(rule_files(), fail={trade.URLS["all_goods"]})).rules_for("85171300005", date(2026, 12, 29))
        self.assertIn("國際貿易署", str(cm.exception))


class Fetch(unittest.TestCase):
    def test_connection_cut_mid_download_is_source_error(self):
        import http.client
        from unittest import mock

        class Response:
            headers = {"Content-Length": "100"}

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

            def read(self):
                raise http.client.IncompleteRead(b"abc", 97)

        with mock.patch("urllib.request.urlopen", return_value=Response()):
            with self.assertRaises(common.SourceError):
                common.fetch("https://example.invalid/x")


class Entities(unittest.TestCase):
    def setUp(self):
        self.list = trade.EntityList(FakeFetch({trade.URLS["entity"]: ENTITY}))

    def test_exact_and_partial_whole_word_match(self):
        r = self.list.screen("Dalian Global Unity Shipping Co., Ltd.")
        self.assertEqual(r["results"][0]["match"], "完全相同")
        self.assertEqual(self.list.screen("dalian global unity shipping")["results"][0]["match"], "部分相同")

    def test_alias_and_simplified_chinese_name(self):
        self.assertEqual(self.list.screen("GIA")["results"][0]["name"], "ARMED ISLAMIC GROUP")
        self.assertEqual(self.list.screen("大连宁联船务有限公司")["results"][0]["match"], "完全相同")

    def test_no_substring_inside_words(self):
        self.assertEqual(self.list.screen("ARM")["results"], [])

    def test_no_id_numbers_in_output_and_data_date(self):
        r = self.list.screen("Sun Wei")
        self.assertNotIn("210521198207010412", str(r))
        self.assertEqual(r["data_as_of"], "2026-12-28")
        self.assertEqual(r["entries"], 3)

    def test_zero_hits_note(self):
        r = self.list.screen("Rayzi Trading")
        self.assertEqual(r["results"], [])
        self.assertIn("本次未比對到", r["note"])

    def test_swapped_columns_keep_old_data(self):
        fetch, clock = FakeFetch({trade.URLS["entity"]: ENTITY}), Clock()
        entities = trade.EntityList(fetch, clock)
        entities.screen("SUN Wei")
        clock.t += 25 * 3600
        fetch.files[trade.URLS["entity"]] = ENTITY.replace("地址address,護照號碼IDNumber", "護照號碼IDNumber,地址address")
        r = entities.screen("SUN Wei")
        self.assertEqual(r["total"], 1)
        self.assertEqual(r["results"][0]["address"], "Liaoning Province China")
        self.assertTrue(r["warnings"])

    def test_short_query_is_value_error(self):
        with self.assertRaises(ValueError):
            self.list.screen("A")


if __name__ == "__main__":
    unittest.main()
