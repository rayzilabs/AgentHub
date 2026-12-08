"""共用：下載（UA、SSL 設定、可讀的錯誤）、名稱正規化、台灣時間。"""
import re
import shutil
import ssl
import unicodedata
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

UA = "agenthub-taiwan-counterparty/1.0"
TAIPEI = timezone(timedelta(hours=8))

# 部分政府網站的憑證鏈過不了 Python 3.13 起預設的嚴格 X.509 檢查；CA 驗證照做，只放寬這一項（同 taiwan-company）
_SSL = ssl.create_default_context()
if hasattr(ssl, "VERIFY_X509_STRICT"):
    _SSL.verify_flags &= ~ssl.VERIFY_X509_STRICT


class SourceError(Exception):
    """官方網站連不上或回了錯誤。訊息不含網址（環境部網址裡有金鑰）。"""


def _open(url, timeout):
    request = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        return urllib.request.urlopen(request, timeout=timeout, context=_SSL)
    except urllib.error.HTTPError as e:
        raise SourceError(f"HTTP {e.code}") from e
    except (urllib.error.URLError, OSError) as e:
        raise SourceError(f"連不上（{getattr(e, 'reason', e)}）") from e


def get(url, timeout=30) -> bytes:
    response = _open(url, timeout)
    try:
        with response:
            return response.read()
    except OSError as e:
        raise SourceError(f"讀取中斷（{e}）") from e


def download(url, dest, timeout=60) -> str:
    """串流存到 dest（不整份放進記憶體），回傳 Content-Type 的 charset（小寫；沒有就空字串）。"""
    response = _open(url, timeout)
    try:
        with response, open(dest, "wb") as f:
            shutil.copyfileobj(response, f, 1 << 20)
            expected, got = response.headers.get("Content-Length"), f.tell()
            charset = (response.headers.get_content_charset() or "").lower()
    except OSError as e:
        raise SourceError(f"下載中斷（{e}）") from e
    # 勞動部伺服器會中途斷線卻不報錯（2026-12-08 在 E2B 實測），只能比對大小
    if expected and expected.isdigit() and got != int(expected):
        raise SourceError(f"下載不完整（收到 {got:,}／{int(expected):,} bytes，伺服器中途斷線）")
    return charset


def normalize(name) -> str:
    """比對用：全形轉半形、去掉空白、「臺」一律當「台」。"""
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", name or "")).replace("臺", "台")


def roc_to_iso(value):
    """民國日期 1150504 → 2026-05-04；格式不對回 None。"""
    value = (value or "").strip()
    if not re.fullmatch(r"\d{7}", value):
        return None
    return f"{int(value[:3]) + 1911:04d}-{value[3:5]}-{value[5:]}"


def taipei_iso(timestamp) -> str:
    return datetime.fromtimestamp(timestamp, TAIPEI).isoformat(timespec="seconds")
