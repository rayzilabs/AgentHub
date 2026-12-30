"""共用：下載（誠實標示的 User-Agent、SSL 設定、可讀的錯誤）、讀 CSV、台灣時間。"""
import csv
import http.client
import io
import ssl
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

# 國際貿易署擋 Python 預設的 Python-urllib；這個值 2026-12-29 在本機與 E2B 實測可以下載
UA = "AgentHub/1.0"
TAIPEI = timezone(timedelta(hours=8))

# 部分政府網站的憑證鏈過不了 Python 3.13 起預設的嚴格 X.509 檢查；CA 驗證照做，只放寬這一項（同 taiwan-company）
_SSL = ssl.create_default_context()
if hasattr(ssl, "VERIFY_X509_STRICT"):
    _SSL.verify_flags &= ~ssl.VERIFY_X509_STRICT


class SourceError(Exception):
    """官方網站連不上或回了錯誤。"""


def fetch(url, timeout=60):
    """回傳 (內容, 回應標頭)。"""
    request = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(request, timeout=timeout, context=_SSL) as response:
            body = response.read()
            expected = response.headers.get("Content-Length")
            headers = dict(response.headers.items())
    except urllib.error.HTTPError as e:
        raise SourceError(f"HTTP {e.code}") from e
    except (urllib.error.URLError, http.client.HTTPException, OSError) as e:
        raise SourceError(f"連不上或中途斷線（{getattr(e, 'reason', e)}）") from e
    if expected and expected.isdigit() and len(body) != int(expected):
        raise SourceError(f"下載不完整（收到 {len(body):,}／{int(expected):,} bytes）")
    return body, headers


def now_taipei() -> datetime:
    return datetime.now(TAIPEI)


def taipei_iso(ts=None) -> str:
    """台灣時間的 ISO 字串（到秒）；ts 是 time.time() 的值，不給就是現在。"""
    moment = now_taipei() if ts is None else datetime.fromtimestamp(ts, TAIPEI)
    return moment.isoformat(timespec="seconds")


def csv_rows(body) -> list:
    """UTF-8（可含 BOM）的 CSV 內容 → 列（含表頭），去掉空白列。"""
    return [r for r in csv.reader(io.StringIO(body.decode("utf-8-sig"))) if any(v.strip() for v in r)]
