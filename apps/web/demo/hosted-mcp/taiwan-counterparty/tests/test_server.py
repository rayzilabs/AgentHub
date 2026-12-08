"""server 的工具層與平台通行證測試（不連網）。
執行：在 taiwan-counterparty 目錄 `python -m unittest discover -s tests`（需要 requirements.txt 的套件）"""
import asyncio
import os
import tempfile
import time
import unittest

import jwt
from cryptography.hazmat.primitives.asymmetric import ec
from starlette.testclient import TestClient

os.environ.setdefault("AGENTHUB_MCP_URL", "http://127.0.0.1:8080/mcp")
os.environ.setdefault("AGENTHUB_PLATFORM_URL", "http://127.0.0.1:1")
os.environ.pop("MOENV_API_KEY", None)

from mcp.server.mcpserver.exceptions import ToolError, UnexpectedToolError  # noqa: E402

import common  # noqa: E402
import fsc  # noqa: E402
import mol  # noqa: E402
import server  # noqa: E402
from test_mol import FakeFetch, FakeLookup, labor_only  # noqa: E402


def call(name, args):
    return asyncio.run(server.server.call_tool(name, args))


class Tools(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        orig = server.STORE
        self.addCleanup(setattr, server, "STORE", orig)
        server.STORE = mol.LaborStore(tmp.name, fetch=labor_only(), spawn=lambda fn: fn(), lookup=FakeLookup())

    def test_lists_three_tools(self):
        names = sorted(t.name for t in asyncio.run(server.server.list_tools()))
        self.assertEqual(names, ["check_environmental_penalties", "check_fsc_penalties", "check_labor_violations"])

    def test_without_moenv_key_other_tools_work(self):
        env = call("check_environmental_penalties", {"ubn": "22099131"})
        self.assertIn("尚未設定環境部金鑰", str(env))
        labor = call("check_labor_violations", {"name": "臺豪鋼鐵"})
        self.assertIn("屏府勞動資字第1150320764號", str(labor))

    def test_short_name_is_readable_tool_error(self):
        with self.assertRaises(ToolError) as cm:
            call("check_labor_violations", {"name": "台"})
        self.assertNotIsInstance(cm.exception, UnexpectedToolError)
        self.assertIn("至少 2 個字", str(cm.exception))

    def test_labor_all_failed_is_readable_tool_error(self):
        server.STORE = mol.LaborStore(server.STORE.cache_dir, fetch=FakeFetch({}), spawn=lambda fn: fn(),
                                      lookup=FakeLookup(fail={code for _, code in mol.SOURCES}))
        with self.assertRaises(ToolError) as cm:
            call("check_labor_violations", {"name": "臺豪鋼鐵"})
        self.assertNotIsInstance(cm.exception, UnexpectedToolError)
        self.assertIn("勞動部", str(cm.exception))

    def test_fsc_down_is_readable_tool_error(self):
        orig = fsc.fetch
        def down(url, timeout=30):
            raise common.SourceError("HTTP 500")
        fsc.fetch = down
        self.addCleanup(setattr, fsc, "fetch", orig)
        with self.assertRaises(ToolError) as cm:
            call("check_fsc_penalties", {"keyword": "6706"})
        self.assertNotIsInstance(cm.exception, UnexpectedToolError)
        self.assertIn("金管會", str(cm.exception))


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
        self.assertIn("check_labor_violations", r.text)

    def test_missing_wrong_audience_or_expired_token_is_401(self):
        self.assertEqual(self.post().status_code, 401)
        self.assertEqual(self.post(self.token(aud="http://other/mcp")).status_code, 401)
        self.assertEqual(self.post(self.token(iss="http://other-platform")).status_code, 401)
        self.assertEqual(self.post(self.token(exp=int(time.time()) - 600)).status_code, 401)


if __name__ == "__main__":
    unittest.main()
