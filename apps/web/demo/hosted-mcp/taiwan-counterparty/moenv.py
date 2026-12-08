"""環境部「列管事業污染源裁處資料」（data.moenv.gov.tw/api/v2/ems_p_46，要免費金鑰）。

金鑰由平台申請，放在代管 MCP 的金鑰（MOENV_API_KEY）；沒設定時工具回說明與官方網址，其他工具照常。
欄位依政府資料開放平臺資料集 34101 的欄位說明；設定金鑰後要實測一次確認回應格式（見 README）。
"""
import json
import os
import re
import time
import urllib.parse

import common

BASE = "https://data.moenv.gov.tw/api/v2/ems_p_46"
VERIFY_URL = "https://prtr.moenv.gov.tw/"
WEIGHTS = (1, 2, 1, 2, 1, 2, 4, 1)
FIELDS = {  # 環境部欄位 -> 回給模型的中文欄名
    "document_no": "裁處書字號", "county_name": "裁處機關", "fac_name": "事業名稱", "transgress_name": "違規人名稱",
    "transgress_type": "污染類別", "transgress_date": "違反時間", "transgress_law": "違反法令", "openinfor": "違反事實",
    "penalty_money": "裁處金額", "penalty_date": "裁處日期", "ispetition": "是否訴願訴訟", "petition_results": "訴願訴訟結果",
    "paymentstate": "罰鍰是否繳清", "isimportant": "情節重大", "is_improve": "改善完妥與否",
}
NO_KEY_NOTE = ("尚未設定環境部金鑰（MOENV_API_KEY），這次查不了環境部裁處資料。"
               "請使用者到環境部的查詢平台用統一編號自己查，或請平台管理者設定金鑰。")


class MoenvError(Exception):
    """環境部 API 連不上、金鑰無效或回了看不懂的內容。訊息會直接給模型看，不含金鑰。"""


def valid_ubn(ubn: str) -> bool:
    """統一編號檢查碼（同 taiwan-company：被 5 整除；第 7 碼為 7 時乘積和 10 可取 1 或 0）。"""
    if not re.fullmatch(r"\d{8}", ubn):
        return False
    total = sum(int(d) * w // 10 + int(d) * w % 10 for d, w in zip(ubn, WEIGHTS))
    return total % 5 == 0 or (ubn[6] == "7" and (total - 9) % 5 == 0)


def build_url(ubn, key, limit):
    query = {"api_key": key, "format": "JSON", "limit": limit, "filters": f"ban,EQ,{ubn}", "sort": "penalty_date desc"}
    return f"{BASE}?{urllib.parse.urlencode(query)}"


def fetch(ubn, key, limit) -> bytes:
    return common.get(build_url(ubn, key, limit))


def check(ubn, limit=30, key=None, api=fetch):
    ubn = (ubn or "").strip()
    key = (os.environ.get("MOENV_API_KEY", "") if key is None else key).strip()
    if not valid_ubn(ubn):
        return {"ubn": ubn, "found": False, "note": "統一編號要是 8 位數字且檢查碼正確，請再確認一次（環境部裁處資料用統編查）"}
    if not key:
        return {"ubn": ubn, "available": False, "note": NO_KEY_NOTE, "verify_url": VERIFY_URL}
    limit = max(1, min(int(limit), 100))
    try:
        text = api(ubn, key, limit).decode("utf-8-sig", "replace")
    except common.SourceError as e:
        raise MoenvError(f"環境部資料開放平臺暫時連不上（{e}），請稍後再查，或請使用者到 {VERIFY_URL} 用統編查詢") from e
    try:
        data = json.loads(text)
        rows = data["records"]
    except (ValueError, KeyError, TypeError) as e:
        if re.search(r"api[ _]?key", text, re.I):  # 金鑰錯誤時回 200 純文字「該 API KEY 不存在或已失效。」
            raise MoenvError("環境部金鑰（MOENV_API_KEY）無效或已失效，請平台管理者到環境部資料開放平臺確認後重新設定；"
                             f"這次請使用者到 {VERIFY_URL} 用統編查詢") from e
        raise MoenvError(f"環境部資料開放平臺回了看不懂的內容（可能在維護），請稍後再查，或請使用者到 {VERIFY_URL} 查詢") from e
    if any(str(row.get("ban") or "").strip() != ubn for row in rows):
        # 篩選語法或欄位名稱不對時 API 會回別家的資料，不能當成這家的命中
        raise MoenvError(f"環境部回傳的資料不是統編 {ubn} 的（篩選沒有作用，可能 API 改版），這次查不了；"
                         f"請使用者到 {VERIFY_URL} 用統編查詢")
    records = [{label: (str(row.get(field) or "").strip() or None) for field, label in FIELDS.items()} for row in rows]
    total = data.get("total")
    return {
        "ubn": ubn, "available": True, "total": int(total) if str(total or "").isdigit() else len(records),
        "records": records, "queried_at": common.taipei_iso(time.time()),
        "source_url": BASE, "verify_url": VERIFY_URL,
        "coverage": "環境部列管事業（工廠、場所）的污染裁處，用統一編號比對。0 筆只代表本次沒查到，"
                    "不代表沒有環保違規；沒有列管的事業、用其他統編登記的工廠不會出現在這裡。",
    }
