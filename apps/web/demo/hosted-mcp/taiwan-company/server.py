"""AgentHub 平台代管 MCP：用統一編號查經濟部商工登記。驗證部分沿用 docs/creator/examples/hosted-python。"""
import os

import anyio
import jwt
import uvicorn
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.transport_security import TransportSecuritySettings
from starlette.responses import JSONResponse

import gcis

MCP_URL = os.environ["AGENTHUB_MCP_URL"]
PLATFORM_URL = os.environ["AGENTHUB_PLATFORM_URL"].rstrip("/")
_jwks = jwt.PyJWKClient(f"{PLATFORM_URL}/.well-known/jwks.json", cache_keys=True, lifespan=300)

server = MCPServer(
    "taiwan-company",
    instructions="查台灣公司與商業（行號）的登記資料（經濟部商業發展署商工登記公示資料，即時查詢）。",
)


@server.tool()
async def lookup_ubn(ubn: str) -> dict:
    """用 8 碼統一編號查經濟部商工登記：先驗檢查碼，再回傳是公司、分公司還是商業（行號），
    以及名稱、登記狀態（核准設立、停業、解散、廢止…）、代表人、地址、設立日期、資本額、營業項目；
    商業會標出獨資或合夥。日期已換成西元。
    使用時機：開發票或付款扣繳前核對對方統編與抬頭、確認對方是公司還是行號、對方是否停業或解散、
    看營業項目有沒有登記某項業務。查不到時 note 會說明可能的原因。"""
    try:
        return await anyio.to_thread.run_sync(gcis.lookup_ubn, ubn, gcis.fetch)
    except gcis.GcisError as e:
        raise ToolError(str(e)) from e


@server.tool()
async def search_companies(keyword: str) -> dict:
    """用公司名稱關鍵字找營業中（核准設立）的公司，最多 20 筆，回傳統編、名稱、代表人、地址。
    使用時機：只知道公司名稱、要找統編。商業（行號）不能用名稱找，要請使用者提供統編。
    keyword：至少 2 個字，例如「台灣積體電路」。"""
    try:
        return await anyio.to_thread.run_sync(gcis.search_companies, keyword, gcis.fetch)
    except (ValueError, gcis.GcisError) as e:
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
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8080")))
