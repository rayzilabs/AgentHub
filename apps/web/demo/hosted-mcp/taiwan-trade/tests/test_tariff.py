"""tariff.py 的測試：不連網。前半用小型資料夾，最後一組讀套件內真正打包的資料。"""
import os
import unittest
from datetime import date

import fixtures
import tariff

PACKAGE_DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")


class Get(unittest.TestCase):
    def setUp(self):
        self.book = tariff.TariffBook(fixtures.make_data_dir(self))

    def test_base_row_with_rates_units_and_rule_codes(self):
        r = self.book.get("85171300005", date(2026, 12, 29))
        self.assertEqual(r["code"], "85171300005")
        self.assertEqual(r["code_display"], "8517.13.00.00-5")
        self.assertEqual(r["name_zh"], "智慧型手機")
        self.assertEqual(r["rates"]["col1"], "0%")
        self.assertEqual(r["rates"]["col3"], "10%")
        self.assertEqual(r["import_codes"], ["602"])
        self.assertEqual(r["export_codes"], ["S01"])
        self.assertEqual(r["units"], {"quantity": "PCE", "weight": "KGM"})
        self.assertIsNone(r["amendment"])

    def test_col2_split_into_groups_with_country_names(self):
        groups = self.book.get("04090000007", date(2025, 5, 1))["rates"]["col2_groups"]
        self.assertEqual(groups[0]["rate"], "0%")
        self.assertIn("NZ", groups[0]["countries"])
        self.assertEqual(groups[1], {"rate": "7%", "countries": ["SZ"], "country_names": ["史瓦帝尼"]})

    def test_empty_col2_means_no_agreement_rate(self):
        self.assertEqual(self.book.get("22030000107", date(2026, 12, 29))["rates"]["col2_groups"], [])

    def test_accepts_dotted_code(self):
        self.assertEqual(self.book.get("8517.13.00.00-5", date(2026, 12, 29))["code"], "85171300005")

    def test_unknown_code_is_lookup_error_pointing_to_search(self):
        with self.assertRaises(LookupError) as cm:
            self.book.get("85171300000", date(2026, 12, 29))
        self.assertIn("search_tariff", str(cm.exception))

    def test_bad_code_is_value_error(self):
        with self.assertRaises(ValueError):
            self.book.get("8517", date(2026, 12, 29))

    def test_every_result_has_version_and_gc411(self):
        r = self.book.get("85171300005", date(2026, 12, 29))
        self.assertIn("2025-04-24", r["data_version"])
        self.assertIn("114.6.4", r["data_version"])
        self.assertEqual(r["verify_url"], tariff.GC411_URL)
        self.assertTrue(any("機動" in c for c in r["not_included"]))
        self.assertTrue(any("ECFA" in c for c in r["not_included"]))


class Amendments(unittest.TestCase):
    """修正表的階段：生效日以後才套用、選已開始的最後一階，之後的階段列在 upcoming。"""

    def setUp(self):
        self.book = tariff.TariffBook(fixtures.make_data_dir(self))

    def test_before_in_force_uses_base_file(self):
        r = self.book.get("04090000007", date(2025, 7, 4))
        self.assertIsNone(r["amendment"])
        self.assertEqual(r["rates"]["col2"], "0% (PA,GT,NI,SV,HN,NZ,SG,BZ) 7% (SZ)")
        self.assertEqual(r["upcoming"][0]["from"], "2025-07-05")

    def test_picks_latest_started_phase(self):
        r = self.book.get("04090000007", date(2026, 12, 31))
        self.assertEqual(r["rates"]["col2"], "0% (PA,GT,NI,SV,HN,NZ,SG,BZ) 3.5% (SZ) 20% (PY)")
        self.assertEqual(r["amendment"]["id"], "114.6.4")
        self.assertEqual(r["amendment"]["phase_from"], "2026-01-01")
        self.assertEqual([u["from"] for u in r["upcoming"]], ["2027-01-01"])

    def test_last_phase_from_2027(self):
        r = self.book.get("04090000007", date(2027, 1, 1))
        self.assertEqual(r["rates"]["col2"], "0% (PA,GT,NI,SV,HN,NZ,SG,SZ,BZ) 20% (PY)")
        self.assertEqual(r["upcoming"], [])

    def test_phase_already_in_base_file_is_not_applied(self):
        # 稅則檔比階段新時，以稅則檔為準（檔案可能已含之後的其他修正）
        sources = {**fixtures.SOURCES, "tariff": {**fixtures.SOURCES["tariff"], "last_modified": "2026-06-01"}}
        book = tariff.TariffBook(fixtures.make_data_dir(self, sources=sources))
        r = book.get("04090000007", date(2026, 12, 31))
        self.assertIsNone(r["amendment"])
        self.assertEqual(r["rates"]["col2"], "0% (PA,GT,NI,SV,HN,NZ,SG,BZ) 7% (SZ)")
        self.assertEqual([u["from"] for u in r["upcoming"]], ["2027-01-01"])


class Search(unittest.TestCase):
    def setUp(self):
        self.book = tariff.TariffBook(fixtures.make_data_dir(self))

    def test_keyword_matches_chinese_or_english_name(self):
        self.assertEqual([r["code"] for r in self.book.search("保溫瓶")["results"]], ["96170010009"])
        self.assertEqual([r["code"] for r in self.book.search("vacuum flask")["results"]], ["96170010009"])

    def test_all_terms_must_match(self):
        self.assertEqual(self.book.search("保溫瓶 手機")["results"], [])

    def test_digit_prefix(self):
        self.assertEqual([r["code"] for r in self.book.search("8517.13")["results"]], ["85171300005"])

    def test_limit_and_total(self):
        r = self.book.search("e", limit=2)  # 四筆的英文貨名都有 e
        self.assertEqual(len(r["results"]), 2)
        self.assertEqual(r["total"], 4)

    def test_results_say_they_are_candidates(self):
        self.assertIn("候選", self.book.search("保溫瓶")["note"])

    def test_empty_query_is_value_error(self):
        with self.assertRaises(ValueError):
            self.book.search(" ")


class PackagedData(unittest.TestCase):
    """套件內真正打包的資料：稅則檔、修正表都讀得進來，臺巴第 8 號決議文的天然蜜分年稅率照附件。"""

    @classmethod
    def setUpClass(cls):
        cls.book = tariff.TariffBook(PACKAGE_DATA)

    def test_rows_loaded(self):
        self.assertGreater(len(self.book.rows), 12000)

    def test_honey_2027_step(self):
        r = self.book.get("04090000007", date(2027, 1, 1))
        self.assertEqual(r["rates"]["col2"], "0% (PA,GT,NI,SV,HN,NZ,SG,SZ,BZ) 20% (PY)")

    def test_date_before_tariff_file_is_refused(self):
        with self.assertRaises(ValueError) as cm:
            self.book.get("85171300005", date(2025, 4, 23))
        self.assertIn("2025-04-24", str(cm.exception))
        self.assertIn("GC411", str(cm.exception))

    def test_malt_duty_free_after_115_1_28_amendment(self):
        self.assertEqual(self.book.get("11071000008", date(2026, 1, 29))["rates"]["col1"], "7.5%")
        r = self.book.get("11071000008", date(2026, 1, 30))
        self.assertEqual(r["rates"]["col1"], "0%")
        self.assertEqual(r["amendment"]["id"], "115.1.28")

    def test_every_amendment_code_exists_in_tariff(self):
        prefixes = {code[:8] for code in self.book.rows}
        for a in self.book.amendments:
            for item in a["items"]:
                self.assertIn(item["code8"], prefixes, f'{a["id"]} {item["code8"]}')


if __name__ == "__main__":
    unittest.main()
