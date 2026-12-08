"""fsc.py 的測試：不連網，用 2026-12-08 金管會開放資料的實際格式。"""
import unittest

import common
import fsc

LISTED = ("\ufeff出表日期,發函日期,股票代號,公司名稱,違規事由,違反法規,裁處情形\n"
          '"1151208","1150504","6706","惠特","惠特公司遲至115年2月4日始辦理公告申報。","證券交易法第36條第3項第2款","處徐○○罰鍰新臺幣24萬元"\n'
          '"1151208","1150428","1435","中福","未依規定期限重行公告申報財務報告。","證券交易法第178條第1項第4款","處陳○新臺幣24萬元罰鍰"\n')
OTC = ("\ufeff出表日期,發函日期,股票代號,公司名稱,違規事由,違反法規,裁處情形\n"
       '"1151208","1150310","6706","惠特","測試用上櫃紀錄。","證券交易法第14條","警告"\n')


def api_for(files):
    def api(url, timeout=30):
        if url not in files:
            raise common.SourceError("HTTP 500")
        return files[url].encode("utf-8")
    return api


L, O = (url for _, url in fsc.MARKETS)


class Check(unittest.TestCase):
    def test_fsc_match_by_code_and_name(self):
        api = api_for({L: LISTED, O: OTC})
        by_code = fsc.check("6706", api)
        self.assertEqual([(r["market"], r["date"]) for r in by_code["records"]], [("上市", "2026-05-04"), ("上櫃", "2026-03-10")])
        self.assertEqual(by_code["records"][0]["penalty"], "處徐○○罰鍰新臺幣24萬元")
        by_name = fsc.check("惠特科技股份有限公司", api)
        self.assertEqual(len(by_name["records"]), 2)
        self.assertEqual(fsc.check("中福", api)["records"][0]["stock_code"], "1435")
        self.assertEqual(fsc.check("台積電", api)["records"], [])
        self.assertIn("上市櫃", by_code["coverage"])

    def test_name_match_basis_and_no_substring_hits(self):
        # CSV 的公司名稱是簡稱：只認股票代號、簡稱完全相同、或查詢名稱以簡稱開頭（標成可能同名）
        api = api_for({L: LISTED, O: OTC})
        self.assertEqual({r["match"] for r in fsc.check("6706", api)["records"]}, {"股票代號"})
        self.assertEqual(fsc.check("中福", api)["records"][0]["match"], "簡稱相同")
        prefix = fsc.check("惠特科技股份有限公司", api)["records"]
        self.assertEqual({r["match"] for r in prefix}, {"名稱開頭和簡稱相同（可能同名，未確認）"})
        self.assertEqual(fsc.check("台中福興股份有限公司", api)["records"], [])
        self.assertEqual(fsc.check("股份有限公司", api)["records"], [])

    def test_one_market_down_is_listed(self):
        r = fsc.check("6706", api_for({L: LISTED}))
        self.assertEqual(len(r["records"]), 1)
        self.assertEqual([f["market"] for f in r["failed_sources"]], ["上櫃"])

    def test_both_markets_down_raises(self):
        with self.assertRaises(fsc.FscError):
            fsc.check("6706", api_for({}))

    def test_keyword_too_short(self):
        with self.assertRaises(ValueError):
            fsc.check("惠", api_for({L: LISTED, O: OTC}))


if __name__ == "__main__":
    unittest.main()
