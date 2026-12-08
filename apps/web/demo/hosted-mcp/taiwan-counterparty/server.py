"""AgentHub 平台代管 MCP：查交易對象有沒有出現在政府公布的違法、裁處名單。
驗證部分沿用 taiwan-company（docs/creator/examples/hosted-python）。"""
import os

import anyio
import jwt
import uvicorn
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.transport_security import TransportSecuritySettings
from starlette.responses import JSONResponse

import common
import fsc
import moenv
import mol

MCP_URL = os.environ["AGENTHUB_MCP_URL"]
PLATFORM_URL = os.environ["AGENTHUB_PLATFORM_URL"].rstrip("/")
_jwks = jwt.PyJWKClient(f"{PLATFORM_URL}/.well-known/jwks.json", cache_keys=True, lifespan=300)
STORE = mol.LaborStore(os.path.join(os.path.expanduser("~"), ".cache", "taiwan-counterparty"))

server = MCPServer(
    "taiwan-counterparty",
    instructions=(
        "查台灣交易對象有沒有出現在政府公布的名單：勞動部違反勞動法令事業單位（7 種法規）、"
        "環境部列管事業污染源裁處（用統編，要平台設定金鑰）、金管會對上市櫃公司的裁罰。"
        "每份資料的涵蓋期間不同，看各工具回傳的 coverage；0 筆只代表本次未查到，不代表沒有。"
        "failed_sources 列出這次沒查成的資料，要和真的 0 筆分開告訴使用者。"
    ),
)


@server.tool()
async def check_labor_violations(name: str, representative: str = "", limit: int = 30) -> dict:
    """用事業單位名稱查勞動部公布的違反勞動法令紀錄（勞基法、性平法、勞退條例、就服法、職災保險法、
    中高齡就業法、工會法），回傳處分日期、處分字號、違反法條與內容、罰鍰。
    match 是「完全同名」或「名稱包含」；名單裡括號中的負責人會拆成 unit_representative，
    傳入 representative（商工登記的代表人）時 representative_match 會標 True／False（英文拼音或沒資料時是 None）。
    同名不代表同一家：完全同名且 representative_match 是 True → 名稱與負責人都相符；完全同名但 representative_match
    是 None → 名稱相符、負責人無法比對；representative_match 是 False 或「名稱包含」→ 寫「可能同名，未確認」。
    methods 寫每份資料的比對方式：勞退條例（以及還沒下載好的資料）只能完整名稱比對，
    所以 name 一定要用商工登記上的完整名稱，representative 傳商工登記的代表人。
    failed_sources 是這次沒查成的資料；全部都查不到時回錯誤。
    使用時機：查核交易對象的勞動法令紀錄。name 至少 2 個字。"""
    try:
        return await anyio.to_thread.run_sync(lambda: STORE.search(name, representative, limit))
    except (ValueError, common.SourceError) as e:
        raise ToolError(str(e)) from e


@server.tool()
async def check_environmental_penalties(ubn: str, limit: int = 30) -> dict:
    """用 8 碼統一編號查環境部列管事業污染源裁處：裁處書字號、違反法令與事實、裁處金額與日期、
    是否訴願、罰鍰是否繳清、情節重大、改善完妥與否。
    平台還沒設定環境部金鑰時回 available=False 與官方查詢網址，請使用者自己查（不是錯誤）。
    使用時機：交易對象有工廠、製造或會產生污染的業務時。"""
    try:
        return await anyio.to_thread.run_sync(lambda: moenv.check(ubn, limit))
    except moenv.MoenvError as e:
        raise ToolError(str(e)) from e


@server.tool()
async def check_fsc_penalties(keyword: str) -> dict:
    """用股票代號或公司名稱查金管會證期局對上市櫃公司的裁罰（公開資訊觀測站開放資料）：
    發函日期、違規事由、違反法規、裁處情形。只涵蓋上市櫃公司；未上市櫃公司不用查。
    資料裡的公司名稱是簡稱，優先用股票代號查；match 是「股票代號」「簡稱相同」或「名稱開頭和簡稱相同（可能同名，未確認）」，
    後者要寫「可能同名，未確認」。簡稱和全名差很多的（例如台積電）用名稱查不到。
    使用時機：交易對象是上市櫃公司時。"""
    try:
        return await anyio.to_thread.run_sync(fsc.check, keyword, fsc.fetch)
    except (ValueError, fsc.FscError) as e:
        raise ToolError(str(e)) from e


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
    STORE.warm()
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8080")))
