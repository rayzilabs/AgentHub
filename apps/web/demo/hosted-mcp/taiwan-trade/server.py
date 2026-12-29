"""AgentHub 平台代管 MCP：台灣進出口關務資料（海關進口稅則、稅則預審案例、貨品輸出入規定、出口實體管理名單）。
驗證部分沿用 taiwan-company（docs/creator/examples/hosted-python）。"""
import os
import re
from datetime import date

import anyio
import jwt
import uvicorn
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.transport_security import TransportSecuritySettings
from starlette.responses import JSONResponse

import common
import rulings
import tariff
import trade

MCP_URL = os.environ["AGENTHUB_MCP_URL"]
PLATFORM_URL = os.environ["AGENTHUB_PLATFORM_URL"].rstrip("/")
_jwks = jwt.PyJWKClient(f"{PLATFORM_URL}/.well-known/jwks.json", cache_keys=True, lifespan=300)

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
TARIFF = tariff.TariffBook(DATA)
RULINGS = rulings.RulingBook(os.path.join(DATA, "rulings.csv"), set(TARIFF.rows), TARIFF.sources["rulings"]["last_modified"])
RULES = trade.TradeRules()
ENTITIES = trade.EntityList()

server = MCPServer(
    "taiwan-trade",
    instructions=(
        "台灣進出口關務資料。稅則與預審案例是打包的關務署開放資料（每筆回傳 data_version），"
        "輸出入規定與出口實體管理名單即時查國際貿易署。查到的號列是候選，不是歸類結論；"
        "稅率報關前要到關港貿單一窗口 GC411 核對（verify_url）。"
    ),
)


def _day(value) -> date:
    if not value:
        return common.now_taipei().date()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ValueError("日期格式要是 YYYY-MM-DD（例如 2027-01-15）")
    return date.fromisoformat(value)


async def _run(fn):
    try:
        return await anyio.to_thread.run_sync(fn)
    except (ValueError, LookupError, common.SourceError) as e:
        raise ToolError(str(e)) from e


@server.tool()
async def search_tariff(query: str, limit: int = 20) -> dict:
    """用中文或英文貨名關鍵字（空白分隔，全部都要出現）或號列前幾碼找海關進口稅則的號列。
    回傳候選號列與貨名，不含稅率（稅率用 get_tariff）。結果只是文字比對到的候選，不是歸類結論。
    使用時機：還不知道號列、要列候選號列、或確認報關行給的號列存在。"""
    return await _run(lambda: TARIFF.search(query, limit))


@server.tool()
async def get_tariff(code: str, import_date: str = "") -> dict:
    """查 11 碼號列（可含點與橫線，例如 8517.13.00.00-5）在某個進口日期（YYYY-MM-DD，預設今天）的
    第一、二、三欄稅率、第二欄各協定國的稅率（col2_groups）、統計單位、稽徵規定代號、輸入／輸出規定代號。
    稅則檔套用了本平台的修正表：amendment 是這次套用的修正，upcoming 是之後才生效的分年稅率。
    每筆都有 data_version 與 verify_url（GC411）；not_included 列出沒有涵蓋的稅（機動稅率、ECFA、反傾銷、內地稅）。
    使用時機：估算關稅、比較用哪一欄稅率。"""
    return await _run(lambda: TARIFF.get(code, _day(import_date)))


@server.tool()
async def search_rulings(keyword: str = "", code_prefix: str = "", limit: int = 10) -> dict:
    """搜尋關務署稅則預先審核案例（申報貨品名稱、材質、用途、分類理由；關鍵字空白分隔全部都要出現），
    可用 code_prefix 限定號列前幾碼。回傳號列、發文日期與文號、分類理由，新的在前；
    code_in_current_tariff 為 false 表示該號列現已不存在。資料到 2020 年左右，只能當相似先例。
    使用時機：判斷號列時找類似貨品過去怎麼歸類。"""
    return await _run(lambda: RULINGS.search(keyword, code_prefix, limit))


@server.tool()
async def get_trade_rules(code: str, on_date: str = "") -> dict:
    """即時查國際貿易署的貨品輸出入規定：11 碼號列在某日（YYYY-MM-DD，預設今天）的輸入與輸出規定代號，
    附每個代號的說明、主管機關與實施日期。123 代表免證（准許）。
    使用時機：確認進口要不要許可證、同意文件、檢驗檢疫，大陸物品能不能進口，出口有沒有管制。"""
    return await _run(lambda: RULES.rules_for(code, _day(on_date)))


@server.tool()
async def explain_trade_codes(codes: list[str], direction: str) -> dict:
    """即時查國際貿易署的規定代號說明與主管機關。direction 是 import（輸入規定）或 export（輸出規定），
    同一個代號在兩邊的意思可能不同。查不到的代號 description 是 null。
    使用時機：使用者或報關行給了規定代號（例如 F01、MW0、S01），要知道意思。"""
    return await _run(lambda: RULES.explain(codes, direction))


@server.tool()
async def screen_export_entity(name: str, limit: int = 20) -> dict:
    """即時比對國際貿易署的戰略性高科技貨品出口實體管理名單（名稱與別名；英文為主，中文只有簡體字）。
    match 是「完全相同」或「部分相同」（整個字詞相符才算）。比對到不代表就是同一個實體，要用地址確認；
    0 筆只代表本次未比對到，不代表可以出口。回傳 data_as_of（名單產製日期）與 queried_at。
    使用時機：出口或轉出口前確認買方、收貨人、最終使用者。"""
    return await _run(lambda: ENTITIES.screen(name, limit))


class PlatformAuth:
    """只接受平台簽發的通行證（X-AgentHub-Token，ES256）。平台以外的請求一律 401。"""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope["headers"]}
            token = headers.get("x-agenthub-token")
            try:
                await anyio.to_thread.run_sync(verify, token)
            except jwt.PyJWKClientConnectionError as e:
                return await JSONResponse({"error": f"取不到平台公鑰：{e}"}, status_code=503)(scope, receive, send)
            except (jwt.InvalidTokenError, jwt.PyJWKClientError) as e:
                return await JSONResponse({"error": f"通行證無效：{e}"}, status_code=401)(scope, receive, send)
        await self.app(scope, receive, send)


def verify(token):
    if not token:
        raise jwt.InvalidTokenError("缺少平台通行證")
    key = _jwks.get_signing_key_from_jwt(token).key
    return jwt.decode(token, key, algorithms=["ES256"], audience=MCP_URL, issuer=PLATFORM_URL, leeway=30,
                      options={"require": ["exp", "iss", "aud", "sub"]})


# 平台代管機器的網址不固定，來源由通行證把關，不做 Host 檢查
app = PlatformAuth(server.streamable_http_app(
    streamable_http_path="/mcp", stateless_http=True, json_response=True,
    transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False)))

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8080")))
