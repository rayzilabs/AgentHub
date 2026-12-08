"""財政部財政資訊中心「營業（稅籍）登記」API（eip.fia.gov.tw/OAI，免金鑰，政府資料開放授權）。

只收營業中的稅籍：停業、歇業、解散、破產或從未設籍的統編回 404（2026-12-08 實測），所以查不到不能說成「已歇業」。
"""
import json
import urllib.error
import urllib.request

from gcis import _SSL, roc_to_iso, valid_ubn

BASE = "https://eip.fia.gov.tw/OAI/api/businessRegistration/"
VERIFY_URL = "https://www.etax.nat.gov.tw/"
NOT_FOUND_NOTE = (
    "不在財政部營業中稅籍資料（可能停業、歇業、非營業中，或從未辦理稅籍登記），不代表已歇業；"
    "請對照 lookup_ubn 的登記狀態，或請對方提供最近一期的營業稅申報書或統一發票")


class FiaError(Exception):
    """財政部 API 連不上或回了看不懂的內容。訊息會直接給模型看。"""


def fetch(ubn: str):
    """實際呼叫財政部 API；查不到（404）回 None。測試時換成假的。"""
    request = urllib.request.Request(BASE + ubn, headers={"User-Agent": "agenthub-taiwan-company/1.0"})
    try:
        with urllib.request.urlopen(request, timeout=20, context=_SSL) as response:
            raw = response.read()
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise FiaError(f"財政部稅籍 API 回應錯誤（HTTP {e.code}），請稍後再查，或請使用者到 {VERIFY_URL} 查詢") from e
    except OSError as e:
        raise FiaError(f"財政部稅籍 API 暫時連不上（{e}），請稍後再查，或請使用者到 {VERIFY_URL} 查詢") from e
    try:
        data = json.loads(raw.decode("utf-8"))
    except ValueError as e:
        raise FiaError(f"財政部稅籍 API 回傳的不是資料（可能在維護），請稍後再查，或請使用者到 {VERIFY_URL} 查詢") from e
    if not isinstance(data, dict):
        raise FiaError(f"財政部稅籍 API 回傳的格式不對，請稍後再查，或請使用者到 {VERIFY_URL} 查詢")
    return data


def lookup_tax_registration(ubn: str, api=fetch) -> dict:
    ubn = (ubn or "").strip()
    result = {"ubn": ubn, "source_url": BASE + ubn, "verify_url": VERIFY_URL}
    if not valid_ubn(ubn):
        result.update(found=False, note="統一編號格式或檢查碼不對（要 8 碼數字），請再跟對方確認一次")
        return result
    d = api(ubn)
    if d is None:
        result.update(found=False, note=NOT_FOUND_NOTE)
        return result
    industries = [{"code": d.get(f"industryCd{s}"), "name": d.get(f"industryNm{s}")} for s in ("", "1", "2", "3")]
    result.update(
        found=True,
        status="營業中",
        name=d.get("businessNm"),
        address=d.get("businessAddress"),
        organization=d.get("businessType"),
        setup_date=roc_to_iso(d.get("businessSetupDate")),
        capital=d.get("capitalAmount"),
        industries=[i for i in industries if i["code"]],
        uses_invoice={"Y": True, "N": False}.get(d.get("isUseInvoice")),
        headquarters_ubn=d.get("headquartersBan") or None,
    )
    if result["uses_invoice"] is False:
        result["note"] = "不使用統一發票（多半是國稅局核定的小規模營業人，開不出可扣抵進項的三聯式或電子發票）"
    return result
