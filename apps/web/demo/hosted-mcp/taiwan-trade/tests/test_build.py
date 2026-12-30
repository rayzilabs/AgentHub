"""build_data.py 的測試：不連網，用假的下載函式。"""
import json
import os
import unittest

import build_data
import fixtures

TARIFF = (fixtures.TARIFF_HEADER + "".join(fixtures.TARIFF_ROWS)).encode("utf-8")
RULINGS = (fixtures.RULING_HEADER + "".join(fixtures.RULING_ROWS)).encode("utf-8")
HEADERS = {"Last-Modified": "Thu, 24 Apr 2025 01:02:03 GMT"}


GOOD = {build_data.SOURCES["tariff"]: TARIFF, build_data.SOURCES["rulings"]: RULINGS}


class Build(unittest.TestCase):
    def setUp(self):
        self.dir = fixtures.make_data_dir(self)
        for name in ("tariff.csv", "rulings.csv", "sources.json"):
            os.remove(os.path.join(self.dir, name))

    def read(self, name):
        with open(os.path.join(self.dir, name), "rb") as f:
            return f.read()

    def test_writes_files_and_sources(self):
        summary = build_data.build(self.dir, fetch=fixtures.FakeFetch(GOOD, headers=HEADERS), min_rows=1)
        self.assertEqual(self.read("tariff.csv"), TARIFF)
        self.assertEqual(self.read("rulings.csv"), RULINGS)
        sources = json.loads(self.read("sources.json"))
        self.assertEqual(sources["tariff"]["last_modified"], "2025-04-24")
        self.assertEqual(sources["tariff"]["rows"], 4)
        self.assertEqual(sources["rulings"]["rows"], 2)
        self.assertEqual(sources["tariff"]["url"], build_data.SOURCES["tariff"])
        self.assertEqual(len(sources["tariff"]["sha256"]), 64)
        self.assertEqual(summary["obsolete_phases"], [])

    def test_wrong_header_writes_nothing(self):
        bad = {**GOOD, build_data.SOURCES["rulings"]: "﻿\"欄位\",\"不對\"\n\"1\",\"2\"\n".encode("utf-8")}
        with self.assertRaises(build_data.BuildError) as cm:
            build_data.build(self.dir, fetch=fixtures.FakeFetch(bad, headers=HEADERS), min_rows=1)
        self.assertIn("欄位", str(cm.exception))
        self.assertFalse(os.path.exists(os.path.join(self.dir, "tariff.csv")))

    def test_broken_tariff_rows_are_errors(self):
        short = (fixtures.TARIFF_HEADER + "".join(fixtures.TARIFF_ROWS) + '"04090000"\n').encode("utf-8")
        bad_code = (fixtures.TARIFF_HEADER + "".join(fixtures.TARIFF_ROWS)
                    + '"0409000","天然蜜","Natural honey","35%","","45%","","KGM",,"",""\n').encode("utf-8")
        for body, expected in ((short, "欄"), (bad_code, "0409000")):
            with self.assertRaises(build_data.BuildError) as cm:
                build_data.build(self.dir, fetch=fixtures.FakeFetch({**GOOD, build_data.SOURCES["tariff"]: body}, headers=HEADERS), min_rows=1)
            self.assertIn(expected, str(cm.exception))

    def test_too_few_rows_is_error(self):
        with self.assertRaises(build_data.BuildError) as cm:
            build_data.build(self.dir, fetch=fixtures.FakeFetch(GOOD, headers=HEADERS), min_rows=100)
        self.assertIn("筆數", str(cm.exception))

    def test_amendment_code_missing_from_new_tariff_is_error(self):
        no_honey = (fixtures.TARIFF_HEADER + "".join(fixtures.TARIFF_ROWS[1:])).encode("utf-8")
        with self.assertRaises(build_data.BuildError) as cm:
            build_data.build(self.dir, fetch=fixtures.FakeFetch({**GOOD, build_data.SOURCES["tariff"]: no_honey}, headers=HEADERS), min_rows=1)
        self.assertIn("04090000", str(cm.exception))

    def test_reports_phases_already_covered_by_newer_file(self):
        newer = {"Last-Modified": "Fri, 01 Jan 2027 00:00:00 GMT"}
        summary = build_data.build(self.dir, fetch=fixtures.FakeFetch(GOOD, headers=newer), min_rows=1)
        self.assertIn("114.6.4 04090000 2026-01-01", summary["obsolete_phases"])


if __name__ == "__main__":
    unittest.main()
