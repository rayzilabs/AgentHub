"""server 的工具層與平台通行證測試（不連網）。
執行：在 taiwan-company 目錄 `python -m unittest discover -s tests`（需要 requirements.txt 的套件）"""
import asyncio
import os
import time
import unittest

import jwt
from cryptography.hazmat.primitives.asymmetric import ec
from starlette.testclient import TestClient

os.environ.setdefault("AGENTHUB_MCP_URL", "http://127.0.0.1:8080/mcp")
os.environ.setdefault("AGENTHUB_PLATFORM_URL", "http://127.0.0.1:1")

from mcp.server.mcpserver.exceptions import ToolError, UnexpectedToolError  # noqa: E402

import fia  # noqa: E402
import gcis  # noqa: E402
import server  # noqa: E402


def call(name, args):
    return asyncio.run(server.server.call_tool(name, args))


class Tools(unittest.TestCase):
    def setUp(self):
        self.orig = gcis.fetch

    def tearDown(self):
        gcis.fetch = self.orig

    def test_lists_four_tools(self):
        names = sorted(t.name for t in asyncio.run(server.server.list_tools()))
        self.assertEqual(names, ["get_directors", "lookup_tax_registration", "lookup_ubn", "search_companies"])

    def test_accounting_calls_still_work(self):
        # 會計稅務顧問的 skill 只用 lookup_ubn(ubn) 與 search_companies(keyword)：新參數都要是選填
        tools = {t.name: t for t in asyncio.run(server.server.list_tools())}
        self.assertEqual(tools["lookup_ubn"].input_schema["required"], ["ubn"])
        self.assertEqual(tools["search_companies"].input_schema["required"], ["keyword"])
        calls = []
        gcis.fetch = lambda api_id, filter_expr, top=50: calls.append(filter_expr) or []
        call("search_companies", {"keyword": "台灣積體電路"})
        self.assertEqual(calls, ["Company_Name like 台灣積體電路 and Company_Status eq 01"])

    def test_tax_api_down_is_readable_tool_error(self):
        orig = fia.fetch
        def down(ubn):
            raise fia.FiaError("財政部稅籍 API 暫時連不上")
        fia.fetch = down
        try:
            with self.assertRaises(ToolError) as cm:
                call("lookup_tax_registration", {"ubn": "22099131"})
        finally:
            fia.fetch = orig
        self.assertNotIsInstance(cm.exception, UnexpectedToolError)
        self.assertIn("暫時連不上", str(cm.exception))

    def test_lookup_uses_gcis(self):
        gcis.fetch = lambda api_id, filter_expr, top=50: (
            [{"TYPE": "商業", "exist": "Y"}] if api_id == gcis.ENTITY else
            [{"Business_Name": "微意識商行", "Business_Current_Status_Desc": "核准設立", "Business_Organization_Type_Desc": "合夥"}])
        out = call("lookup_ubn", {"ubn": "88539336"})
        self.assertIn("微意識商行", str(out))

    def test_api_down_is_readable_tool_error(self):
        def down(*_args, **_kw):
            raise gcis.GcisError("經濟部商工登記 API 暫時連不上")
        gcis.fetch = down
        with self.assertRaises(ToolError) as cm:
            call("lookup_ubn", {"ubn": "22099131"})
        self.assertNotIsInstance(cm.exception, UnexpectedToolError)
        self.assertIn("暫時連不上", str(cm.exception))

    def test_bad_keyword_is_readable_tool_error(self):
        with self.assertRaises(ToolError) as cm:
            call("search_companies", {"keyword": "台"})
        self.assertNotIsInstance(cm.exception, UnexpectedToolError)
        self.assertIn("至少 2 個字", str(cm.exception))


class PlatformToken(unittest.TestCase):
    """只有平台簽發的通行證（ES256、iss＝平台網址、aud＝這個版本的 MCP 網址、未過期）能呼叫。"""

    @classmethod
    def setUpClass(cls):
        cls.key = ec.generate_private_key(ec.SECP256R1())
        public = cls.key.public_key()
        cls.orig_jwks = server._jwks
        server._jwks = type("FakeJwks", (), {"get_signing_key_from_jwt": lambda self, t: type("K", (), {"key": public})()})()
        cls.client = TestClient(server.app)
        cls.client.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None, None, None)
        server._jwks = cls.orig_jwks

    def token(self, **override):
        claims = {"iss": server.PLATFORM_URL, "aud": server.MCP_URL, "sub": "project-1", "exp": int(time.time()) + 300}
        claims.update(override)
        return jwt.encode(claims, self.key, algorithm="ES256", headers={"kid": "test"})

    def post(self, token=None):
        headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
        if token:
            headers["X-AgentHub-Token"] = token
        body = {"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}}
        return self.client.post("/mcp", json=body, headers=headers)

    def test_valid_token_lists_tools(self):
        r = self.post(self.token())
        self.assertEqual(r.status_code, 200)
        self.assertIn("lookup_ubn", r.text)

    def test_missing_wrong_audience_or_expired_token_is_401(self):
        self.assertEqual(self.post().status_code, 401)
        self.assertEqual(self.post(self.token(aud="http://other/mcp")).status_code, 401)
        self.assertEqual(self.post(self.token(iss="http://other-platform")).status_code, 401)
        self.assertEqual(self.post(self.token(exp=int(time.time()) - 600)).status_code, 401)

    def test_forged_signature_or_missing_claim_is_401(self):
        other = ec.generate_private_key(ec.SECP256R1())
        claims = {"iss": server.PLATFORM_URL, "aud": server.MCP_URL, "sub": "project-1", "exp": int(time.time()) + 300}
        self.assertEqual(self.post(jwt.encode(claims, other, algorithm="ES256", headers={"kid": "test"})).status_code, 401)
        no_sub = {k: v for k, v in claims.items() if k != "sub"}
        self.assertEqual(self.post(jwt.encode(no_sub, self.key, algorithm="ES256", headers={"kid": "test"})).status_code, 401)


if __name__ == "__main__":
    unittest.main()
