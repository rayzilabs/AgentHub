"""server 的工具層與平台通行證測試（不連網；稅則與預審案例用套件內打包的資料）。
執行：在 taiwan-trade 目錄 `python -m unittest discover -s tests`（需要 requirements.txt 的套件）"""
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

import server  # noqa: E402
import trade  # noqa: E402
from fixtures import FakeFetch  # noqa: E402
from test_trade import rule_files, ENTITY  # noqa: E402


def call(name, args):
    return asyncio.run(server.server.call_tool(name, args))


class Tools(unittest.TestCase):
    def setUp(self):
        for attr in ("RULES", "ENTITIES"):
            self.addCleanup(setattr, server, attr, getattr(server, attr))
        server.RULES = trade.TradeRules(FakeFetch(rule_files()))
        server.ENTITIES = trade.EntityList(FakeFetch({trade.URLS["entity"]: ENTITY}))

    def assertReadableToolError(self, name, args, text):
        with self.assertRaises(ToolError) as cm:
            call(name, args)
        self.assertNotIsInstance(cm.exception, UnexpectedToolError)
        self.assertIn(text, str(cm.exception))

    def test_lists_six_tools(self):
        names = sorted(t.name for t in asyncio.run(server.server.list_tools()))
        self.assertEqual(names, ["explain_trade_codes", "get_tariff", "get_trade_rules", "screen_export_entity",
                                 "search_rulings", "search_tariff"])

    def test_get_tariff_uses_date(self):
        self.assertIn("20% (PY)", str(call("get_tariff", {"code": "0409.00.00.00-7", "import_date": "2027-01-01"})))

    def test_bad_date_and_unknown_code_are_readable(self):
        self.assertReadableToolError("get_tariff", {"code": "04090000007", "import_date": "2027/1/1"}, "YYYY-MM-DD")
        self.assertReadableToolError("get_tariff", {"code": "85171300000"}, "search_tariff")

    def test_search_tools(self):
        self.assertIn("8517", str(call("search_tariff", {"query": "智慧型手機"})))
        self.assertIn("total", str(call("search_rulings", {"keyword": "保溫瓶"})))

    def test_trade_rules_and_entity(self):
        self.assertIn("國家通訊傳播委員會", str(call("get_trade_rules", {"code": "85171300005"})))
        self.assertIn("大陸物品不准輸入", str(call("explain_trade_codes", {"codes": ["MW0"], "direction": "import"})))
        self.assertIn("完全相同", str(call("screen_export_entity", {"name": "ARMED ISLAMIC GROUP"})))

    def test_source_down_is_readable(self):
        server.RULES = trade.TradeRules(FakeFetch(rule_files(), fail={trade.URLS["all_goods"]}))
        self.assertReadableToolError("get_trade_rules", {"code": "85171300005"}, "國際貿易署")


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
        self.assertIn("get_tariff", r.text)

    def test_missing_wrong_audience_or_expired_token_is_401(self):
        self.assertEqual(self.post().status_code, 401)
        self.assertEqual(self.post(self.token(aud="http://other/mcp")).status_code, 401)
        self.assertEqual(self.post(self.token(iss="http://other-platform")).status_code, 401)
        self.assertEqual(self.post(self.token(exp=int(time.time()) - 600)).status_code, 401)


if __name__ == "__main__":
    unittest.main()
