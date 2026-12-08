"""金管會證期局對上市櫃公司的裁罰（公開資訊觀測站開放資料 t187ap22，免金鑰）。"""
import csv
import io
import time

import common

MARKETS = [
    ("上市", "https://mopsfin.twse.com.tw/opendata/t187ap22_L.csv"),
    ("上櫃", "https://mopsfin.twse.com.tw/opendata/t187ap22_O.csv"),
]
COVERAGE = "只涵蓋上市櫃公司近期由證期局裁罰的案件；未上市櫃公司、其他機關的裁罰不在這裡，0 筆不代表沒有裁罰。"


class FscError(Exception):
    """金管會開放資料都連不上。訊息會直接給模型看。"""


fetch = common.get


def check(keyword, api=None):
    api = api or fetch
    key = common.normalize(keyword)
    if len(key) < 2:
        raise ValueError("請用股票代號或公司名稱（至少 2 個字）查，例如「6706」或「惠特」")
    records, failed = [], []
    for market, url in MARKETS:
        try:
            text = api(url).decode("utf-8-sig", "replace")
        except common.SourceError as e:
            failed.append({"market": market, "error": f"金管會{market}公司裁罰資料連不上（{e}）"})
            continue
        for row in csv.DictReader(io.StringIO(text)):
            code, company = (row.get("股票代號") or "").strip(), common.normalize(row.get("公司名稱"))
            if key == code or (company and (company in key or key in company)):
                records.append({
                    "market": market, "date": common.roc_to_iso(row.get("發函日期")), "stock_code": code,
                    "company": (row.get("公司名稱") or "").strip(), "reason": (row.get("違規事由") or "").strip(),
                    "law": (row.get("違反法規") or "").strip(), "penalty": (row.get("裁處情形") or "").strip(),
                })
    if len(failed) == len(MARKETS):
        raise FscError("金管會上市、上櫃公司裁罰開放資料都連不上，請稍後再查，或到公開資訊觀測站查詢")
    return {"keyword": keyword, "records": records, "coverage": COVERAGE, "queried_at": common.taipei_iso(time.time()),
            "sources": [{"market": m, "url": u} for m, u in MARKETS], "failed_sources": failed}
