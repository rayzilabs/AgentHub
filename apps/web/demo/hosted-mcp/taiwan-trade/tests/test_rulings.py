"""rulings.py 的測試：不連網，用小型資料夾。"""
import os
import unittest

import rulings
from fixtures import make_data_dir


class Search(unittest.TestCase):
    def setUp(self):
        d = make_data_dir(self)
        self.book = rulings.RulingBook(os.path.join(d, "rulings.csv"), {"96170010009"}, "2020-04-23")

    def test_keyword_matches_declared_name_material_use_or_reason(self):
        for q in ("保溫瓶", "不銹鋼304", "飲料保溫", "真空保溫"):
            self.assertEqual([r["code"] for r in self.book.search(q)["results"]], ["96170010009"], q)

    def test_result_fields(self):
        r = self.book.search("保溫瓶")["results"][0]
        self.assertEqual(r["code_display"], "9617.00.10.00-9")
        self.assertEqual(r["date"], "2018-03-01")
        self.assertEqual(r["doc_no"], "107CA0001")
        self.assertEqual(r["declared_name"], "不銹鋼保溫瓶 500ml")
        self.assertIn("宜歸列", r["reason"])

    def test_marks_codes_missing_from_current_tariff(self):
        res = self.book.search("飲料")["results"]
        flags = {r["code"]: r["code_in_current_tariff"] for r in res}
        self.assertEqual(flags, {"96170010009": True, "39241000001": False})

    def test_code_prefix_filter(self):
        self.assertEqual([r["code"] for r in self.book.search("飲料", code_prefix="3924")["results"]], ["39241000001"])

    def test_newest_first_and_total(self):
        r = self.book.search("飲料")
        self.assertEqual([x["date"] for x in r["results"]], ["2018-03-01", "2017-05-02"])
        self.assertEqual(r["total"], 2)

    def test_note_says_rulings_are_precedents_not_binding_and_data_age(self):
        r = self.book.search("保溫瓶")
        self.assertIn("2020-04-23", r["data_version"])
        self.assertIn("個案", r["note"])

    def test_needs_keyword_or_prefix(self):
        with self.assertRaises(ValueError):
            self.book.search("", code_prefix="")


if __name__ == "__main__":
    unittest.main()
