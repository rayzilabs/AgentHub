"""經濟部商業發展署商工登記公示資料 API（data.gcis.nat.gov.tw，免金鑰）。

改寫自 asgard-ai-platform/mcp-tw-company（MIT）的 API 代號與查詢條件。部分 API 只限授權 IP
（2026-12-02 實測：商業名稱搜尋、用分公司統編查分公司都回「非授權介接之IP」），這裡只用不限 IP 的幾支。
"""
import json
import re
import ssl
import threading
import time
from concurrent.futures import ThreadPoolExecutor
import urllib.parse
import urllib.request

BASE = "https://data.gcis.nat.gov.tw/od/data/api/"
ENTITY = "673F0FC0-B3A7-429F-9041-E9866836B66D"  # 統編查是否為公司、分公司及商業
COMPANY = "5F64D864-61CB-4D0D-8AD9-492047CC1EA6"  # 公司登記基本資料-應用一
COMPANY_ITEMS = "236EE382-4942-41A9-BD03-CA0709025E7C"  # 公司登記基本資料-應用三（營業項目）
BUSINESS = "426D5542-5F05-43EB-83F9-F1300F14E1F1"  # 商業登記基本資料-應用三
SEARCH = "6BBA2268-1367-4B42-9CCA-BC17499EBE8C"  # 公司名稱關鍵字查詢
DIRECTORS = "4E5F7653-1B91-4DDC-99D5-468530FAE396"  # 公司登記董監事資料集

VERIFY_URL = "https://findbiz.nat.gov.tw/"
WEIGHTS = (1, 2, 1, 2, 1, 2, 4, 1)

# 經濟部的憑證鏈過不了 Python 3.13 起預設的嚴格 X.509 檢查；CA 驗證照做，只放寬這一項（同上游做法）
_SSL = ssl.create_default_context()
if hasattr(ssl, "VERIFY_X509_STRICT"):
    _SSL.verify_flags &= ~ssl.VERIFY_X509_STRICT


# 經濟部限制同時連線數（2026-12-08 實測 6 條會回「超出同時最大連線數量」、3 條正常）；整台機器的查詢共用
_SLOTS = threading.BoundedSemaphore(3)
BUSY = "超出同時最大連線數量".encode("utf-8")


class GcisError(Exception):
    """經濟部 API 連不上或回了看不懂的內容。訊息會直接給模型看。"""


def valid_ubn(ubn: str) -> bool:
    """統一編號檢查碼（財政部財政資訊中心 110 年 12 月公告改為被 5 整除；第 7 碼為 7 時乘積和 10 可取 1 或 0）。"""
    if not re.fullmatch(r"\d{8}", ubn):
        return False
    total = 0
    for digit, weight in zip(ubn, WEIGHTS):
        product = int(digit) * weight
        total += product // 10 + product % 10
    if total % 5 == 0:
        return True
    # 第 7 碼為 7：7 × 4 = 28，數字和 10 可再取 1 或 0；取 0 和上面同餘，只要多檢查取 1（total − 9）
    return ubn[6] == "7" and (total - 9) % 5 == 0


def roc_to_iso(value):
    """民國日期 0760221 → 1987-02-21；空白回 None。"""
    value = (value or "").strip()
    if not re.fullmatch(r"\d{7}", value):
        return None
    return f"{int(value[:3]) + 1911:04d}-{value[3:5]}-{value[5:]}"


def fetch(api_id: str, filter_expr: str, top: int = 50):
    """實際呼叫經濟部 API。測試時換成假的。"""
    query = urllib.parse.urlencode({"$format": "json", "$filter": filter_expr, "$skip": 0, "$top": top})
    request = urllib.request.Request(f"{BASE}{api_id}?{query}", headers={"User-Agent": "agenthub-taiwan-company/1.0"})
    for attempt in range(2):
        try:
            with _SLOTS, urllib.request.urlopen(request, timeout=20, context=_SSL) as response:
                raw = response.read()
        except OSError as e:
            raise GcisError(f"經濟部商工登記 API 暫時連不上（{e}），請稍後再查，或請使用者到 {VERIFY_URL} 查詢") from e
        if BUSY not in raw or attempt:
            break
        time.sleep(1)  # 別人（或另一台機器）正佔著連線，等一下再試一次
    if not raw.strip():
        return []
    if BUSY in raw:
        raise GcisError(f"經濟部商工登記 API 目前同時查詢的人太多，請過幾秒再查，或請使用者到 {VERIFY_URL} 查詢")
    try:
        rows = json.loads(raw.decode("utf-8"))
    except ValueError as e:  # 含 UnicodeDecodeError 與 JSONDecodeError
        raise GcisError(f"經濟部商工登記 API 回傳的不是資料，請稍後再查，或請使用者到 {VERIFY_URL} 查詢") from e
    if not isinstance(rows, list) or not all(isinstance(r, dict) for r in rows):
        raise GcisError(f"經濟部商工登記 API 回傳的格式不對（可能在維護），請稍後再查，或請使用者到 {VERIFY_URL} 查詢")
    return rows


def _items(rows, key):
    return [{"code": i.get("Business_Item"), "name": i.get("Business_Item_Desc")} for r in rows for i in (r.get(key) or [])]


def _company(ubn, api):
    # 基本資料與營業項目是兩支獨立的 API，同時查
    with ThreadPoolExecutor(2) as pool:
        profile = pool.submit(api, COMPANY, f"Business_Accounting_NO eq {ubn}")
        items = pool.submit(api, COMPANY_ITEMS, f"Business_Accounting_NO eq {ubn}")
        rows, item_rows = profile.result(), items.result()
    if not rows:
        return {"found": False, "note": "經濟部判定是公司，但查不到基本資料，請到公示資料查詢網站確認"}
    c = rows[0]
    out = {
        "found": True,
        "name": c.get("Company_Name"),
        "status": c.get("Company_Status_Desc"),
        "representative": c.get("Responsible_Name"),
        "address": c.get("Company_Location"),
        "registered_by": c.get("Register_Organization_Desc"),
        "setup_date": roc_to_iso(c.get("Company_Setup_Date")),
        "last_change_date": roc_to_iso(c.get("Change_Of_Approval_Data")),
        "capital": c.get("Capital_Stock_Amount"),
        "paid_in_capital": c.get("Paid_In_Capital_Amount"),
        "business_items": _items(item_rows, "Cmp_Business"),
    }
    start, end = roc_to_iso(c.get("Sus_Beg_Date")), roc_to_iso(c.get("Sus_End_Date"))
    if start or end:
        out["suspended"] = {"from": start, "to": end}
    return out


def _business(ubn, api):
    rows = api(BUSINESS, f"President_No eq {ubn}")
    if not rows:
        return {"found": False, "note": "經濟部判定是商業（行號），但查不到基本資料，請到公示資料查詢網站確認"}
    b = rows[0]
    return {
        "found": True,
        "name": b.get("Business_Name"),
        "status": b.get("Business_Current_Status_Desc"),
        "organization": b.get("Business_Organization_Type_Desc"),
        "address": b.get("Business_Address"),
        "registered_by": b.get("Agency_Desc"),
        "setup_date": roc_to_iso(b.get("Business_Setup_Approve_Date")),
        "business_items": _items(rows, "Business_Item_Old"),
    }


def lookup_ubn(ubn: str, api=fetch) -> dict:
    ubn = (ubn or "").strip()
    result = {"ubn": ubn, "valid_checksum": valid_ubn(ubn), "verify_url": VERIFY_URL}
    if not result["valid_checksum"]:
        result.update(found=False, note="統一編號格式或檢查碼不對（要 8 碼數字），請再跟對方確認一次")
        return result
    types = [r.get("TYPE") for r in api(ENTITY, f"NO eq {ubn}") if r.get("exist") == "Y"]
    if not types:
        result.update(found=False, note=(
            "經濟部的公司與商業登記都查不到。可能是執行業務者（會計師、律師等個人事務所）、"
            "機關團體、學校、外國公司辦事處，或還沒完成登記；稅籍請到財政部稅務入口網查"))
        return result
    result["entity_type"] = types[0]
    if types[0] == "公司":
        result.update(_company(ubn, api))
    elif types[0] == "商業":
        result.update(_business(ubn, api))
    else:
        result.update(found=True, note="這是分公司的統編；分公司的詳細資料請到公示資料查詢網站查")
    status = result.get("status")
    if status and status != "核准設立":
        result["warnings"] = [f"登記狀態是「{status}」，不是核准設立：開發票、付款或簽約前請先確認對方是否還在營業"]
    return result


def search_companies(keyword: str, api=fetch, include_inactive: bool = False) -> dict:
    keyword = (keyword or "").strip()
    if len(keyword) < 2 or not re.fullmatch(r"[\w㐀-鿿（）()．.、&\-]+", keyword):
        raise ValueError("公司名稱關鍵字至少 2 個字，只能有文字、數字與括號，不能有空白")
    if include_inactive:
        # API 一定要帶狀態代碼（01 核准設立～33），要找已解散、破產、廢止的公司只能逐一查再合併；
        # 某個狀態查失敗不拖垮整次搜尋，在 note 說明
        def by_status(code):
            try:
                return api(SEARCH, f"Company_Name like {keyword} and Company_Status eq {code:02d}", top=20)
            except GcisError as e:
                return e
        with ThreadPoolExecutor(3) as pool:
            batches = list(pool.map(by_status, range(1, 34)))
        errors = [b for b in batches if isinstance(b, GcisError)]
        if len(errors) == len(batches):
            raise errors[0]
        rows = [r for b in batches if not isinstance(b, GcisError) for r in b]
        truncated, rows = len(rows) > 50, rows[:50]
        scope = "含已解散、撤銷、廢止、破產等所有狀態的公司（最多 50 筆）"
        if errors:
            scope += f"；有 {len(errors)} 種登記狀態這次沒查成（{errors[0]}），結果可能不完整"
    else:
        rows = api(SEARCH, f"Company_Name like {keyword} and Company_Status eq 01", top=20)
        truncated = len(rows) >= 20
        scope = "只列核准設立（營業中）的公司"
    return {
        "keyword": keyword,
        "note": scope + "；商業（行號）的名稱搜尋需要授權，請改用統編查或到公示資料查詢網站",
        "truncated": truncated,
        "verify_url": VERIFY_URL,
        "results": [{
            "ubn": r.get("Business_Accounting_NO"),
            "name": r.get("Company_Name"),
            "status": r.get("Company_Status_Desc"),
            "representative": r.get("Responsible_Name"),
            "address": r.get("Company_Location"),
        } for r in rows],
    }


def get_directors(ubn: str, api=fetch) -> dict:
    ubn = (ubn or "").strip()
    result = {"ubn": ubn, "verify_url": VERIFY_URL, "legal_basis": "公司法第 393 條第 2 項：董事、監察人姓名及持股為應公開事項"}
    if not valid_ubn(ubn):
        result.update(found=False, directors=[], note="統一編號格式或檢查碼不對（要 8 碼數字），請再跟對方確認一次")
        return result
    rows = api(DIRECTORS, f"Business_Accounting_NO eq {ubn}")
    result["directors"] = [{
        "title": r.get("Person_Position_Name"),
        "name": r.get("Person_Name"),
        "juristic_person": r.get("Juristic_Person_Name") or None,
        "shares": r.get("Person_Shareholding"),
    } for r in rows]
    result["found"] = bool(rows)
    if not rows:
        result["note"] = "查不到董監事資料：商業（行號）、分公司沒有董監事；公司則請到公示資料查詢網站確認"
    return result
