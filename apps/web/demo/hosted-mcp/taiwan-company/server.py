"""AgentHub 平台代管 MCP：用統一編號查經濟部商工登記。驗證部分沿用 docs/creator/examples/hosted-python。"""
import os

import anyio
import jwt
import uvicorn
from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.transport_security import TransportSecuritySettings
from starlette.responses import JSONResponse

import fia
import gcis

MCP_URL = os.environ["AGENTHUB_MCP_URL"]
PLATFORM_URL = os.environ["AGENTHUB_PLATFORM_URL"].rstrip("/")
_jwks = jwt.PyJWKClient(f"{PLATFORM_URL}/.well-known/jwks.json", cache_keys=True, lifespan=300)

server = MCPServer(
    "taiwan-company",
    instructions="查台灣公司與商業（行號）的登記資料（經濟部商業發展署商工登記公示資料）與營業稅籍（財政部財政資訊中心），都是即時查詢。",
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
async def search_companies(keyword: str, include_inactive: bool = False) -> dict:
    """用公司名稱關鍵字找公司，回傳統編、名稱、登記狀態、代表人、地址。
    預設只找營業中（核准設立）的公司，最多 20 筆；include_inactive=True 時連已解散、撤銷、廢止、破產的
    公司一起找（最多 50 筆；要逐一查 33 種登記狀態，約 20～30 秒，只在查核需要時用）。
    truncated=True 代表結果被截掉、還有更多，不能說成「沒有其他同名公司」。
    使用時機：只知道公司名稱、要找統編；查核交易對象時要確認有沒有同名或名稱相近、已解散的公司。
    商業（行號）不能用名稱找，要請使用者提供統編。keyword：至少 2 個字，例如「台灣積體電路」。"""
    try:
        return await anyio.to_thread.run_sync(lambda: gcis.search_companies(keyword, gcis.fetch, include_inactive))
    except (ValueError, gcis.GcisError) as e:
        raise ToolError(str(e)) from e


@server.tool()
async def get_directors(ubn: str) -> dict:
    """用統編查公司登記的董事、監察人（含法人代表）與持股。依公司法第 393 條第 2 項，這是應公開的登記事項。
    使用時機：查核交易對象時確認公司的董監事組成、代表人是不是登記的董事長；
    商業（行號）與分公司沒有董監事。只呈現登記內容，不要再用這些人的姓名去查其他資料。"""
    try:
        return await anyio.to_thread.run_sync(gcis.get_directors, ubn, gcis.fetch)
    except gcis.GcisError as e:
        raise ToolError(str(e)) from e


@server.tool()
async def lookup_tax_registration(ubn: str) -> dict:
    """用統編查財政部營業（稅籍）登記：營業地址、組織型態、稅籍設立日期、行業、是否使用統一發票。
    只收營業中的稅籍；查不到不代表已歇業（可能停業、非營業中或從未設籍），要對照 lookup_ubn 的登記狀態。
    使用時機：確認對方的稅籍是否營業中、能不能開統一發票（不使用統一發票多半是小規模營業人）。"""
    try:
        return await anyio.to_thread.run_sync(fia.lookup_tax_registration, ubn, fia.fetch)
    except fia.FiaError as e:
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
