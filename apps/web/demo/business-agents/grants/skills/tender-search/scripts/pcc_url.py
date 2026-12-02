"""組政府電子採購網的查詢網址，交給使用者自己點開（不連網）。

招標：python pcc_url.py tender 網站維護 [--org 機關] [--way 公開招標] [--notice 公開閱覽] [--start 2026/11/01 --end 2026/11/30]
決標：python pcc_url.py award 網站維護 --start 2026/06/05 --end 2026/12/02 [--org 機關] [--vendor 得標廠商]
日期用西元 YYYY/MM/DD；決標未登入一次最多查 186 天；招標不給日期就是「現在還能投標」的案子。
"""
import argparse
import datetime as dt
from urllib.parse import urlencode

BASE = "https://web.pcc.gov.tw/prkms/tender/common"
TENDER_WAYS = {
    "全部": "TENDER_WAY_ALL_DECLARATION", "公開招標": "TENDER_WAY_1", "公開取得電子報價單": "TENDER_WAY_12",
    "公開取得報價單或企劃書": "TENDER_WAY_2", "經公開評選或公開徵求之限制性招標": "TENDER_WAY_4",
    "選擇性招標(個案)": "TENDER_WAY_3", "電子競價": "TENDER_WAY_10",
}
NOTICE_TYPES = {"招標公告": "TENDER_DECLARATION", "公開徵求": "SEARCH_APPEAL", "公開閱覽": "PUBLIC_READ", "政府採購預告": "PREDICT"}
AWARD_MAX_DAYS = 186


def tender_url(keyword="", org="", way="全部", notice="招標公告", start="", end=""):
    p = {"pageSize": 50, "firstSearch": "true", "searchType": "basic", "isBinding": "N", "isLogIn": "N", "level_1": "on",
         "orgName": org, "tenderName": keyword, "tenderType": NOTICE_TYPES[notice], "tenderWay": TENDER_WAYS[way],
         "dateType": "isNow"}
    if start and end:
        p.update(dateType="isDate", tenderStartDate=start, tenderEndDate=end)
    return f"{BASE}/basic/readTenderBasic?{urlencode(p)}"


def award_url(keyword="", org="", vendor="", start="", end=""):
    days = (dt.datetime.strptime(end, "%Y/%m/%d") - dt.datetime.strptime(start, "%Y/%m/%d")).days
    if not 0 <= days <= AWARD_MAX_DAYS:
        raise SystemExit(f"決標公告日期一次最多查 {AWARD_MAX_DAYS} 天，而且開始日不能晚於結束日，請分段查")
    p = {"pageSize": 50, "firstSearch": "true", "isQuery": "true", "isBinding": "N", "isLogIn": "N",
         "orgName": org, "tenderName": keyword, "tenderStatus": "TENDER_STATUS_1", "tenderWay": "TENDER_WAY_ALL_DECLARATION",
         "awardAnnounceStartDate": start, "awardAnnounceEndDate": end, "tenderRange": "TENDER_RANGE_ALL",
         "gottenVendorName": vendor}
    return f"{BASE}/agent/readTenderAgent?{urlencode(p)}"


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="組政府電子採購網查詢網址")
    ap.add_argument("kind", choices=["tender", "award"])
    ap.add_argument("keyword", nargs="?", default="")
    ap.add_argument("--org", default="")
    ap.add_argument("--vendor", default="")
    ap.add_argument("--way", default="全部", choices=list(TENDER_WAYS))
    ap.add_argument("--notice", default="招標公告", choices=list(NOTICE_TYPES))
    ap.add_argument("--start", default="")
    ap.add_argument("--end", default="")
    a = ap.parse_args()
    if a.kind == "tender":
        print(tender_url(a.keyword, a.org, a.way, a.notice, a.start, a.end))
    else:
        if not (a.start and a.end):
            raise SystemExit("決標查詢要給 --start 與 --end（西元 YYYY/MM/DD）")
        print(award_url(a.keyword, a.org, a.vendor, a.start, a.end))
