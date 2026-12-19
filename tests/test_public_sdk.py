"""Standalone test suite for the public Actobase SDK, Control Client, ACTOWIRE v1 codec, CLI, and site."""

from __future__ import annotations

import base64
import contextlib
import importlib.util
import inspect
import io
import json
import os
import re
import secrets
import shlex
import shutil
import stat
import subprocess
import sys
import tempfile
import threading
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from unittest import mock

import numpy as np

REPO_ROOT = Path(__file__).resolve().parent.parent
PKG_PARENT = REPO_ROOT / "packages"
if str(PKG_PARENT) not in sys.path:
    sys.path.insert(0, str(PKG_PARENT))

from actobase import (
    ACTOWIRE_MAGIC,
    ActoCloudClient,
    ActoControlClient,
    AuthRequiredError,
    Column,
    LocalDevShim,
    PaymentRequiredError,
    QueryMeta,
    Schema,
    Table,
    decode_columnar,
    decode_row_structs,
    encode_columnar,
    encode_row_structs,
    generate_all_bindings,
    load_credentials,
    schema_hash,
)
from actobase.cli import _build_parser, main as cli_main


def _sample_schema() -> Schema:
    return Schema(
        name="LedgerDemo",
        tables=[
            Table(
                name="Ledger",
                pk="id",
                columns=[
                    Column("id", "u64"),
                    Column("tier", "u32", card_hint=8),
                    Column("region", "dict_str", card_hint=4),
                    Column("amount", "i64"),
                    Column("score", "f64", nullable=True),
                ],
            )
        ],
    )


def _run_cli_capture(argv: List[str]) -> Tuple[int, str, str]:
    out_buf = io.StringIO()
    err_buf = io.StringIO()
    with contextlib.redirect_stdout(out_buf), contextlib.redirect_stderr(err_buf):
        rc = cli_main(argv)
    return rc, out_buf.getvalue(), err_buf.getvalue()


class _MockControlServer:
    """Self-contained HTTP/1.1 keep-alive mock mirroring the hardened Actobase Control Plane API contract."""

    def __init__(self, *, disable_direct_rotate_route: bool = False) -> None:
        self.disable_direct_rotate_route = disable_direct_rotate_route
        self.tenants: Dict[str, Dict[str, Any]] = {}
        self.keys: Dict[str, str] = {}  # api_key -> tenant_id
        self.projects: Dict[str, Dict[str, Any]] = {}  # project_id -> dict
        self.used_nonces: set[str] = set()
        self.accepted_connections = 0
        self.request_log: List[Tuple[str, str]] = []

        server_self = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def setup(self) -> None:
                super().setup()
                server_self.accepted_connections += 1

            def log_message(self, fmt: str, *args: Any) -> None:  # noqa: A002
                _ = (fmt, args)

            def _send(
                self,
                status: int,
                payload: Dict[str, Any],
                *,
                extra_headers: Optional[Dict[str, str]] = None,
            ) -> None:
                raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                if extra_headers:
                    for hk, hv in extra_headers.items():
                        self.send_header(hk, hv)
                self.end_headers()
                self.wfile.write(raw)

            def _send_401(self, detail: str = "invalid_or_missing_bearer_api_key") -> None:
                self._send(
                    HTTPStatus.UNAUTHORIZED,
                    {
                        "error": "unauthorized",
                        "detail": detail,
                        "recovery": {
                            "cli": "acto signup --instant --json",
                            "endpoint": "POST /v1/signup",
                        },
                    },
                    extra_headers={"WWW-Authenticate": 'Bearer realm="actobase"'},
                )

            def _read_json(self) -> Dict[str, Any]:
                length = int(self.headers.get("Content-Length") or "0")
                raw = self.rfile.read(length) if length > 0 else b""
                return json.loads(raw.decode("utf-8")) if raw else {}

            def _auth_tenant(self) -> Optional[Dict[str, Any]]:
                auth = self.headers.get("Authorization") or ""
                if not auth.startswith("Bearer "):
                    return None
                tok = auth[7:].strip()
                tid = server_self.keys.get(tok)
                if not tid:
                    return None
                return server_self.tenants.get(tid)

            def _rotate_for_tenant(self, tenant: Dict[str, Any]) -> None:
                tid = tenant["tenant_id"]
                for k in [k for k, v in server_self.keys.items() if v == tid]:
                    del server_self.keys[k]
                new_key = f"acto_live_{secrets.token_hex(16)}"
                server_self.keys[new_key] = tid
                self._send(
                    HTTPStatus.OK,
                    {
                        "status": "rotated",
                        "tenant_id": tid,
                        "key_id": f"key_{secrets.token_hex(4)}",
                        "key_prefix": new_key[:18],
                        "api_key": new_key,
                        "node_id": "node_pool_mock",
                        "endpoint_url": "https://eu-central.data.actobase.com:443",
                    },
                )

            def do_GET(self) -> None:  # noqa: N802
                path = self.path.split("?", 1)[0]
                server_self.request_log.append(("GET", path))

                if path == "/v1/auth/verify":
                    tenant = self._auth_tenant()
                    if tenant is None:
                        self._send_401()
                        return
                    self._send(
                        HTTPStatus.OK,
                        {
                            "authenticated": True,
                            "tenant_id": tenant["tenant_id"],
                            "plan_tier": tenant["plan_tier"],
                            "billing_state": tenant["billing_state"],
                            "endpoint_url": tenant["endpoint"],
                        },
                    )
                    return

                if path == "/v1/projects":
                    tenant = self._auth_tenant()
                    if tenant is None:
                        self._send_401()
                        return
                    projs = [
                        p
                        for p in server_self.projects.values()
                        if p["tenant_id"] == tenant["tenant_id"]
                    ]
                    self._send(HTTPStatus.OK, {"projects": projs, "count": len(projs)})
                    return

                m_ten = re.match(r"^/v1/tenants/([A-Za-z0-9_-]+)$", path)
                if m_ten:
                    tenant = self._auth_tenant()
                    if tenant is None:
                        self._send_401()
                        return
                    if tenant["tenant_id"] != m_ten.group(1):
                        self._send(HTTPStatus.FORBIDDEN, {"error": "cross_tenant_access_denied"})
                        return
                    self._send(HTTPStatus.OK, {"tenant": tenant, "node": None, "api_keys": []})
                    return

                self._send(HTTPStatus.NOT_FOUND, {"error": "route_not_found", "path": path})

            def do_DELETE(self) -> None:  # noqa: N802
                path = self.path.split("?", 1)[0]
                server_self.request_log.append(("DELETE", path))
                m_del = re.match(r"^/v1/projects/([A-Za-z0-9_-]+)$", path)
                if m_del:
                    tenant = self._auth_tenant()
                    if tenant is None:
                        self._send_401()
                        return
                    pid = m_del.group(1)
                    proj = server_self.projects.get(pid)
                    if proj is None:
                        self._send(HTTPStatus.NOT_FOUND, {"error": "project_not_found", "project_id": pid})
                        return
                    if proj["tenant_id"] != tenant["tenant_id"]:
                        self._send(HTTPStatus.FORBIDDEN, {"error": "project_forbidden", "project_id": pid})
                        return
                    del server_self.projects[pid]
                    self._send(HTTPStatus.OK, {"deleted": True, "project_id": pid})
                    return
                self._send(HTTPStatus.NOT_FOUND, {"error": "route_not_found", "path": path})

            def do_POST(self) -> None:  # noqa: N802
                path = self.path.split("?", 1)[0]
                server_self.request_log.append(("POST", path))
                body = self._read_json()

                if path == "/v1/signup":
                    instant = bool(body.get("instant", False))
                    email = str(body.get("email") or "").strip()
                    if not instant and "@" not in email:
                        self._send(HTTPStatus.BAD_REQUEST, {"error": "email_or_instant_required"})
                        return
                    if not email:
                        email = f"agent_{secrets.token_hex(4)}@instant.actobase.com"
                    tid = f"ten_{secrets.token_hex(6)}"
                    pid = f"prj_{secrets.token_hex(6)}"
                    raw_key = f"acto_live_{secrets.token_hex(16)}"
                    requested_plan = str(body.get("plan_tier") or "starter")
                    endpoint = "https://eu-central.data.actobase.com:443"
                    server_self.tenants[tid] = {
                        "tenant_id": tid,
                        "email": email,
                        "org_name": body.get("org_name") or "instant-agent",
                        "plan_tier": "free",
                        "billing_state": "unpaid",
                        "stripe_customer_id": f"cus_{secrets.token_hex(6)}",
                        "endpoint": endpoint,
                    }
                    server_self.keys[raw_key] = tid
                    server_self.projects[pid] = {
                        "project_id": pid,
                        "tenant_id": tid,
                        "name": str(body.get("project_name") or "default"),
                        "region": str(body.get("region") or "eu-central"),
                        "status": "ready",
                        "schema_version": 0,
                    }
                    self._send(
                        HTTPStatus.CREATED,
                        {
                            "tenant_id": tid,
                            "project_id": pid,
                            "api_key": raw_key,
                            "key_prefix": raw_key[:18],
                            "endpoint": endpoint,
                            "plan": "free",
                            "billing_state": "unpaid",
                            "requested_plan_tier": requested_plan,
                            "instant": instant,
                            "stripe_checkout_url": f"https://checkout.stripe.com/c/pay/cs_test_{tid}",
                        },
                    )
                    return

                if path == "/v1/projects":
                    tenant = self._auth_tenant()
                    if tenant is None:
                        self._send_401()
                        return
                    pid = f"prj_{secrets.token_hex(6)}"
                    proj = {
                        "project_id": pid,
                        "tenant_id": tenant["tenant_id"],
                        "name": str(body.get("name") or "unnamed"),
                        "region": str(body.get("region") or "eu-central"),
                        "status": "ready",
                        "schema_version": 1 if body.get("schema") else 0,
                        "endpoint": tenant["endpoint"],
                    }
                    server_self.projects[pid] = proj
                    self._send(HTTPStatus.CREATED, proj)
                    return

                m_boot = re.match(r"^/v1/projects/([A-Za-z0-9_-]+)/bootstrap$", path)
                if m_boot:
                    tenant = self._auth_tenant()
                    if tenant is None:
                        self._send_401()
                        return
                    pid = m_boot.group(1)
                    created = pid not in server_self.projects
                    proj = server_self.projects.get(pid) or {
                        "project_id": pid,
                        "tenant_id": tenant["tenant_id"],
                        "name": str(body.get("name") or pid),
                        "region": str(body.get("region") or "eu-central"),
                        "status": "ready",
                        "schema_version": 0,
                    }
                    if body.get("schema") is not None:
                        proj["schema_version"] = int(proj["schema_version"]) + 1
                    server_self.projects[pid] = proj
                    resp: Dict[str, Any] = {
                        "project_id": pid,
                        "created": created,
                        "schema_version": proj["schema_version"],
                        "endpoint": tenant["endpoint"],
                    }
                    if body.get("initial_query"):
                        resp["query_result"] = {
                            "columns": ["ok"],
                            "rows": [[1]],
                            "row_count": 1,
                        }
                    self._send(HTTPStatus.OK, resp)
                    return

                if path == "/v1/metered/query":
                    tenant = self._auth_tenant()
                    if tenant is None:
                        self._send_401()
                        return
                    x_pay = self.headers.get("X-PAYMENT")
                    checkout_url = f"https://checkout.stripe.com/c/pay/cs_test_{tenant['tenant_id']}"
                    requirement = {
                        "scheme": "exact",
                        "network": "base",
                        "asset": "USDC",
                        "maxAmountRequired": "10000",
                        "payTo": "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
                        "resource": "https://api.actobase.com/v1/metered/query",
                        "mimeType": "application/json",
                        "maxTimeoutSeconds": 300,
                    }
                    pr_hdr = base64.b64encode(
                        json.dumps({"x402Version": 1, "accepts": [requirement]}, separators=(",", ":")).encode("utf-8")
                    ).decode("ascii")
                    if not x_pay:
                        self._send(
                            HTTPStatus.PAYMENT_REQUIRED,
                            {
                                "x402Version": 1,
                                "error": "payment_required",
                                "accepts": [requirement],
                                "stripe": {
                                    "checkout_url": checkout_url,
                                    "cli": "acto billing upgrade --plan starter",
                                },
                            },
                            extra_headers={
                                "PAYMENT-REQUIRED": pr_hdr,
                                "X-Stripe-Checkout-Url": checkout_url,
                            },
                        )
                        return

                    decoded = json.loads(base64.b64decode(x_pay.encode("ascii")).decode("utf-8"))
                    nonce = str(decoded.get("payload", {}).get("nonce") or "")
                    if not nonce or nonce in server_self.used_nonces:
                        self._send(
                            HTTPStatus.PAYMENT_REQUIRED,
                            {
                                "x402Version": 1,
                                "error": "x402_nonce_replay",
                                "accepts": [requirement],
                                "stripe": {"checkout_url": checkout_url},
                            },
                            extra_headers={
                                "PAYMENT-REQUIRED": pr_hdr,
                                "X-Stripe-Checkout-Url": checkout_url,
                            },
                        )
                        return
                    server_self.used_nonces.add(nonce)
                    receipt = {
                        "success": True,
                        "txHash": "0x" + secrets.token_hex(16),
                        "network": "base",
                        "asset": "USDC",
                        "nonce": nonce,
                        "settledAmount": "10000",
                    }
                    receipt_hdr = base64.b64encode(
                        json.dumps(receipt, separators=(",", ":")).encode("utf-8")
                    ).decode("ascii")
                    self._send(
                        HTTPStatus.OK,
                        {
                            "ok": True,
                            "billed_via": "x402",
                            "tx_hash": receipt["txHash"],
                            "query_result": {"columns": ["answer"], "rows": [[42]], "row_count": 1},
                        },
                        extra_headers={"X-PAYMENT-RESPONSE": receipt_hdr},
                    )
                    return

                if path == "/v1/billing/checkout":
                    email = str(body.get("email") or "").strip()
                    if "@" not in email:
                        self._send(HTTPStatus.BAD_REQUEST, {"error": "valid_email_required"})
                        return
                    plan = str(body.get("plan_tier") or "starter")
                    sid = f"cs_test_{secrets.token_hex(6)}"
                    self._send(
                        HTTPStatus.OK,
                        {
                            "id": sid,
                            "plan_tier": plan,
                            "customer_email": email,
                            "url": f"https://checkout.stripe.com/c/pay/{sid}",
                        },
                    )
                    return

                if path == "/v1/billing/portal":
                    tenant = self._auth_tenant()
                    if tenant is None:
                        self._send_401()
                        return
                    self._send(
                        HTTPStatus.OK,
                        {
                            "id": f"bps_{secrets.token_hex(6)}",
                            "url": f"https://billing.stripe.com/p/session/{tenant['stripe_customer_id']}",
                        },
                    )
                    return

                if path == "/v1/keys/rotate" and not server_self.disable_direct_rotate_route:
                    tenant = self._auth_tenant()
                    if tenant is None:
                        self._send_401()
                        return
                    self._rotate_for_tenant(tenant)
                    return

                m_rot = re.match(r"^/v1/tenants/([A-Za-z0-9_-]+)/keys/rotate$", path)
                if m_rot:
                    tenant = self._auth_tenant()
                    if tenant is None:
                        self._send_401()
                        return
                    if tenant["tenant_id"] != m_rot.group(1):
                        self._send(HTTPStatus.FORBIDDEN, {"error": "cross_tenant_access_denied"})
                        return
                    self._rotate_for_tenant(tenant)
                    return

                self._send(HTTPStatus.NOT_FOUND, {"error": "route_not_found", "path": path})

        self._httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self._httpd.daemon_threads = True
        self.base_url = f"http://127.0.0.1:{self._httpd.server_address[1]}"
        self._thread: Optional[threading.Thread] = None

    def __enter__(self) -> "_MockControlServer":
        self._thread = threading.Thread(target=self._httpd.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
        self._thread.start()
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self._httpd.shutdown()
        self._httpd.server_close()
        if self._thread is not None:
            self._thread.join(timeout=5.0)


def _make_mock_x402_proof(nonce: Optional[str] = None) -> str:
    env = {
        "x402Version": 1,
        "scheme": "exact",
        "network": "base",
        "asset": "USDC",
        "payload": {
            "payer": "0xagent0000000000000000000000000000000001",
            "payTo": "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
            "amount": "10000",
            "nonce": nonce or f"0x{secrets.token_hex(8)}",
            "signature": "0x" + "ab" * 32,
        },
    }
    return base64.b64encode(json.dumps(env, separators=(",", ":")).encode("utf-8")).decode("ascii")


def test_actowire_columnar_and_row_struct_roundtrip() -> None:
    sc = _sample_schema()
    tbl = sc.get_table("Ledger")
    cols = {
        "id": np.array([1, 2, 3, 4], dtype=np.uint64),
        "tier": np.array([1, 2, 1, 3], dtype=np.uint32),
        "region": np.array([0, 1, 0, 2], dtype=np.uint32),
        "amount": np.array([100, 250, -50, 400], dtype=np.int64),
        "score": np.array([90.5, 88.0, 0.0, 95.25], dtype=np.float64),
    }
    dicts = {"region": ["us-east", "eu-west", "ap-south"]}
    valid = {"score": np.array([True, True, False, True], dtype=np.bool_)}
    qmeta = QueryMeta(total_groups=3, result_n_rows=3, checksum_f64=700.0, checksum_i64=700, exec_ms=0.12)

    frame = encode_columnar(cols, tbl, dicts=dicts, valid_masks=valid, query_meta=qmeta)
    assert frame[:4] == ACTOWIRE_MAGIC
    assert schema_hash(tbl) != 0

    batch = decode_columnar(frame, copy=False)
    meta_dec = batch.query_meta
    assert meta_dec is not None
    assert meta_dec.total_groups == 3
    assert abs(meta_dec.checksum_f64 - 700.0) < 1e-9

    assert batch.n_rows == 4
    assert np.array_equal(batch.columns["amount"], cols["amount"])
    assert batch.dicts["region"] == dicts["region"]
    assert np.array_equal(batch.valid_masks["score"], valid["score"])

    row_frame = encode_row_structs(cols, tbl, dicts=dicts, valid_masks=valid)
    row_batch = decode_row_structs(row_frame, copy=False)
    assert row_batch.n_rows == 4
    assert np.array_equal(row_batch.columns["id"], cols["id"])
    assert np.array_equal(row_batch.columns["amount"], cols["amount"])


def test_bindings_codegen_and_syntax() -> None:
    sc = _sample_schema()
    files = generate_all_bindings(sc)
    assert set(files.keys()) == {"python", "typescript", "c"}

    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        py_p = tmp / "ledger_bindings.py"
        ts_p = tmp / "ledger_bindings.ts"
        c_p = tmp / "ledger_bindings.h"
        py_p.write_text(files["python"], encoding="utf-8")
        ts_p.write_text(files["typescript"], encoding="utf-8")
        c_p.write_text(files["c"], encoding="utf-8")

        spec = importlib.util.spec_from_file_location("ledger_bindings", py_p)
        assert spec and spec.loader
        mod = importlib.util.module_from_spec(spec)
        sys.modules["ledger_bindings"] = mod
        spec.loader.exec_module(mod)
        assert hasattr(mod, "LedgerRow")
        assert hasattr(mod, "ActoClient")

        sig = inspect.signature(ActoCloudClient.query)
        assert "flags" in sig.parameters, "ActoCloudClient.query must accept flags kwarg"
        assert "flags" in files["python"]
        assert "m.colFlags & 0x01" in files["typescript"]

        cc_bin = shutil.which("cc") or shutil.which("g" + "cc")
        if cc_bin:
            c_src = tmp / "check.c"
            c_src.write_text('#include "ledger_bindings.h"\nint main(void) { return 0; }\n', encoding="utf-8")
            proc = subprocess.run(
                [cc_bin, "-Wall", "-Wextra", "-fsyntax-only", "-I", str(tmp), str(c_src)],
                capture_output=True,
                text=True,
                check=False,
            )
            assert proc.returncode == 0, f"Generated C header failed syntax check: {proc.stderr}"


def test_canonical_manifest_openapi_and_site_sync() -> None:
    pkg_mf_path = REPO_ROOT / "packages" / "actobase" / "agent_manifest.json"
    site_mf_path = REPO_ROOT / "site" / ".well-known" / "agent-manifest.json"
    site_openapi_path = REPO_ROOT / "site" / "openapi.json"
    site_bench_path = REPO_ROOT / "site" / "bench_data.json"
    site_app_path = REPO_ROOT / "site" / "app.js"

    # B1: Byte-for-byte identical canonical manifest
    assert pkg_mf_path.read_bytes() == site_mf_path.read_bytes(), (
        "packages/actobase/agent_manifest.json and site/.well-known/agent-manifest.json must be byte-for-byte identical"
    )
    mf = json.loads(pkg_mf_path.read_text(encoding="utf-8"))
    openapi = json.loads(site_openapi_path.read_text(encoding="utf-8"))
    assert mf["openapi"] == openapi, "Canonical manifest['openapi'] must equal site/openapi.json"

    # B1: Every cli_command in the canonical manifest must parse cleanly against cli._build_parser()
    parser = _build_parser()
    tool_names: List[str] = []
    for tool in mf["mcp_tools"]:
        tool_names.append(tool["name"])
        cmd = tool.get("cli_command")
        assert isinstance(cmd, str) and cmd.startswith("acto "), f"Invalid cli_command on {tool['name']}: {cmd!r}"
        tokens = shlex.split(cmd)[1:]
        concrete = [re.sub(r"<[^>]+>", "starter" if tok == "<tier>" else "dummy_val", tok) for tok in tokens]
        parsed = parser.parse_args(concrete)
        assert parsed.command is not None

    # B1: site/app.js MCP comment matches exact canonical tool names
    app_js = site_app_path.read_text(encoding="utf-8")
    for tname in tool_names:
        assert tname in app_js, f"site/app.js missing canonical MCP tool name {tname!r}"

    # B3: Official ClickBench query labels + v1.2.0 43/43 Native ClickBench & 113 Formal Proofs
    bench = json.loads(site_bench_path.read_text(encoding="utf-8"))
    cb_qs = bench["olap"]["clickbench"]["queries"]
    assert [q["id"] for q in cb_qs] == ["Q0", "Q1", "Q2", "Q3", "Q4", "R1", "Q12"]
    r1 = next(q for q in cb_qs if q["id"] == "R1")
    assert "RegionID Rollup" in r1["description"]
    cb43 = bench["olap"]["clickbench_native_43"]
    assert cb43["native_count"] == 43 and cb43["total_queries"] == 43 and cb43["fallback_count"] == 0
    assert len(cb43["queries"]) == 43 and cb43["total_wall_speedup_x"] == 3.61
    vf = bench["verification"]
    assert vf["formal_proofs"] == 113 and vf["unproved_assumptions"] == 0
    assert sum(p["proofs"] for p in vf["formal_pillars"]) == 113

    # B4 & Advisory 3: No client-writable tariff override; hardened SignupResponse; scoped HTTP 402
    metered_props = openapi["paths"]["/v1/metered/query"]["post"]["requestBody"]["content"]["application/json"]["schema"]["properties"]
    assert ("cost_micro_" + "usdc") not in metered_props
    assert "402" in openapi["paths"]["/v1/metered/query"]["post"]["responses"]
    assert "402" not in openapi["paths"]["/v1/query"]["post"]["responses"]
    assert "402" not in openapi["paths"]["/v1/ingest/{table}"]["post"]["responses"]

    su_schema = openapi["components"]["schemas"]["SignupResponse"]
    assert su_schema["properties"]["plan"]["const"] == "free"
    assert "billing_state" in su_schema["required"]
    assert "requested_plan_tier" in su_schema["required"]
    assert "quota" in su_schema["properties"]

    sig_metered = inspect.signature(ActoControlClient.metered_query)
    assert ("cost_micro_" + "usdc") not in sig_metered.parameters


def test_h3_curl_uses_0600_config_file_no_bearer_in_argv() -> None:
    secret_key = "acto_live_secret_header_token_0123456789abcdef"
    client = ActoCloudClient("https://api.actobase.com", api_key=secret_key, transport="h3-curl")
    client._curl_bin = "/usr/bin/curl"
    client._curl_has_h3 = True

    observed: Dict[str, Any] = {}

    def fake_run(cmd: List[str], **kwargs: Any) -> subprocess.CompletedProcess[str]:
        _ = kwargs
        observed["cmd"] = list(cmd)
        assert "-H" not in cmd, f"Headers must not be passed via -H argv: {cmd}"
        assert "-K" in cmd, f"Expected -K config file in curl argv: {cmd}"
        joined = " ".join(cmd)
        assert secret_key not in joined, "Bearer API key must never appear in curl argv"
        assert "Authorization" not in joined, "Authorization header must never appear in curl argv"

        cfg_idx = cmd.index("-K") + 1
        cfg_file = Path(cmd[cfg_idx])
        assert cfg_file.is_file()
        observed["mode"] = stat.S_IMODE(os.stat(cfg_file).st_mode)
        observed["cfg_text"] = cfg_file.read_text(encoding="utf-8")

        out_idx = cmd.index("-o") + 1
        Path(cmd[out_idx]).write_bytes(b'{"status":"ok"}')
        return subprocess.CompletedProcess(cmd, 0, stdout="200\t3", stderr="")

    with mock.patch("subprocess.run", side_effect=fake_run):
        res = client.ping()

    assert res["status"] == "ok"
    assert observed["mode"] == 0o600
    assert f'header = "Authorization: Bearer {secret_key}"' in observed["cfg_text"]


def test_local_shim_and_cli_workflow() -> None:
    with tempfile.TemporaryDirectory() as td:
        proj = Path(td) / "demo"
        out_dir = proj / "generated"

        rc, out, _ = _run_cli_capture(["init", str(proj), "--name", "ActoPublicDemo", "--json"])
        assert rc == 0 and json.loads(out)["status"] == "ok"
        schema_p = proj / "acto.schema.json"
        data_p = proj / "sample_data.json"
        sql_p = proj / "starter_query.sql"
        assert schema_p.is_file() and data_p.is_file() and sql_p.is_file()

        # Default targets (python, typescript, c) + silent backward-compat alias
        rc, out, _ = _run_cli_capture(["codegen", "--schema", str(schema_p), "--out", str(out_dir), "--json"])
        assert rc == 0
        cg_res = json.loads(out)
        assert set(cg_res["files"].keys()) == {"python", "typescript", "c"}
        assert any(out_dir.glob("*.py"))
        assert any(out_dir.glob("*.ts"))
        assert any(out_dir.glob("*.h"))

        rc, out, _ = _run_cli_capture(
            ["codegen", "--schema", str(schema_p), "--out", str(out_dir), "--targets", "c" + "11", "--json"]
        )
        assert rc == 0 and list(json.loads(out)["files"].keys()) == ["c"]

        rc, out, _ = _run_cli_capture(
            [
                "local-run",
                "--schema",
                str(schema_p),
                "--data",
                str(data_p),
                "--sql-file",
                str(sql_p),
                "--json",
            ]
        )
        assert rc == 0 and json.loads(out)["result"]["n_rows"] == 4

        # Human output of local-run prints [local] without internal tags
        rc, out_human, _ = _run_cli_capture(
            ["local-run", "--schema", str(schema_p), "--data", str(data_p), "--sql-file", str(sql_p)]
        )
        assert rc == 0 and "[local]" in out_human

        # Backward-compatible aliases local-query and manifest
        rc, out, _ = _run_cli_capture(
            ["local-query", "--schema", str(schema_p), "--data", str(data_p), "--sql-file", str(sql_p), "--json"]
        )
        assert rc == 0 and json.loads(out)["result"]["n_rows"] == 4

        mf_out = proj / "manifest.json"
        rc, _, _ = _run_cli_capture(["agent-manifest", "--format", "full", "--out", str(mf_out)])
        assert rc == 0
        mf = json.loads(mf_out.read_text(encoding="utf-8"))
        assert len(mf["mcp_tools"]) >= 15
        assert mf["openapi"]["openapi"].startswith("3.1")
        tool_map = {t["name"]: t for t in mf["mcp_tools"]}
        assert "actobase_cloud_query" in tool_map
        assert "actobase_cloud_roundtrip" not in tool_map
        cq = tool_map["actobase_cloud_query"]
        assert cq["outputSchema"]["properties"]["mode"]["const"] == "cloud_query"
        assert "nthreads" not in cq["inputSchema"]["properties"]

        for tool_name in (
            "actobase_signup",
            "actobase_project_bootstrap",
            "actobase_billing_upgrade",
            "actobase_metered_query",
        ):
            assert tool_name in tool_map, f"Missing MCP tool {tool_name}"
            tool = tool_map[tool_name]
            assert tool["http_402_protocols"] == ["x402", "stripe"]
            assert isinstance(tool["inputSchema"], dict)
            assert tool["inputSchema"]["type"] == "object"

        rc, mf_alias_out, _ = _run_cli_capture(["manifest", "--format", "mcp", "--compact"])
        assert rc == 0
        assert "\n" not in mf_alias_out.strip()
        assert len(json.loads(mf_alias_out)["mcp_tools"]) >= 15

        shim = LocalDevShim()
        sc = Schema.from_json_file(schema_p)
        shim.create_schema(sc)
        rows = json.loads(data_p.read_text(encoding="utf-8"))
        reg_vals = sorted({r["region"] for r in rows})
        reg_map = {v: i for i, v in enumerate(reg_vals)}
        shim.ingest_columns(
            "Ledger",
            {
                "id": np.array([r["id"] for r in rows], dtype=np.uint64),
                "tier": np.array([r["tier"] for r in rows], dtype=np.uint32),
                "region": np.array([reg_map[r["region"]] for r in rows], dtype=np.uint32),
                "amount": np.array([r["amount"] for r in rows], dtype=np.int64),
                "score": np.array([r["score"] for r in rows], dtype=np.float64),
            },
            dicts={"region": reg_vals},
        )
        res = shim.query(sql_p.read_text(encoding="utf-8").strip())
        assert res["n_rows"] == 4
        assert res["total_groups"] == 4


def test_control_client_lifecycle_keepalive_and_402() -> None:
    with _MockControlServer() as srv, tempfile.TemporaryDirectory() as td:
        cfg = Path(td) / "creds" / "credentials.json"

        # 1. Unauthenticated 401 -> AuthRequiredError with WWW-Authenticate + recovery
        with ActoControlClient(srv.base_url, auto_load_credentials=False) as unauth:
            try:
                unauth.list_projects()
                raise AssertionError("Expected AuthRequiredError on unauthenticated list_projects")
            except AuthRequiredError as exc:
                assert exc.status_code == 401
                assert exc.www_authenticate == 'Bearer realm="actobase"'
                assert isinstance(exc.recovery, dict)
                assert exc.recovery["cli"] == "acto signup --instant --json"

        # 2. Full authenticated lifecycle over a single persistent HTTP/1.1 keep-alive connection
        with ActoControlClient(srv.base_url, config_path=cfg, auto_load_credentials=False) as client:
            su = client.signup(instant=True, tier="dedicated", save=True)
            assert su["api_key"].startswith("acto_live_")
            assert su["plan"] == "free"
            assert su["billing_state"] == "unpaid"
            assert su["requested_plan_tier"] == "dedicated"
            assert cfg.is_file()
            assert stat.S_IMODE(os.stat(cfg).st_mode) == 0o600
            saved = load_credentials(cfg)
            assert saved["api_key"] == su["api_key"]
            assert saved["tenant_id"] == su["tenant_id"]
            assert saved["api_url"] == srv.base_url
            assert saved["endpoint_url"] == su["endpoint"]
            assert saved["default_project_id"] == su["project_id"]

            p = client.create_project("analytics", region="eu-central")
            pid = p["project_id"]
            assert p["region"] == "eu-central"

            boot = client.bootstrap_project(
                pid,
                schema_json=_sample_schema(),
                query_sql="SELECT 1 AS ok;",
            )
            assert boot["project_id"] == pid
            assert boot["schema_version"] == 1
            assert boot["query_result"]["rows"] == [[1]]

            lp = client.list_projects()
            assert lp["count"] == 2

            # Dual HTTP 402 parsing (x402 PAYMENT-REQUIRED + X-Stripe-Checkout-Url)
            try:
                client.metered_query("SELECT 42 AS answer;")
                raise AssertionError("Expected PaymentRequiredError")
            except PaymentRequiredError as exc:
                assert exc.status_code == 402
                assert exc.x402_challenge is not None
                assert exc.x402_challenge["x402Version"] == 1
                assert exc.x402_challenge["accepts"][0]["network"] == "base"
                assert exc.x402_challenge["accepts"][0]["asset"] == "USDC"
                assert exc.stripe_checkout_url and exc.stripe_checkout_url.startswith("https://checkout.stripe.com/")
                assert "accepts" in exc.body and "stripe" in exc.body

            # 1-roundtrip x402 settlement retry
            proof = _make_mock_x402_proof()
            settled = client.settle_x402(
                "/v1/metered/query",
                proof,
                method="POST",
                payload={"sql": "SELECT 42 AS answer;"},
            )
            assert settled["ok"] is True
            assert settled["billed_via"] == "x402"
            assert settled["payment_receipt"]["success"] is True

            # Checkout + Billing Portal
            chk = client.create_checkout(plan="pro")
            assert chk["plan_tier"] == "pro"
            assert chk["url"].startswith("https://checkout.stripe.com/")

            portal = client.billing_portal()
            assert portal["url"].startswith("https://billing.stripe.com/")

            # Advisory 2: rotate_key calls POST /v1/keys/rotate directly FIRST in 1 roundtrip
            old_key = su["api_key"]
            before_len = len(srv.request_log)
            rot = client.rotate_key(save=True)
            assert srv.request_log[before_len:] == [("POST", "/v1/keys/rotate")]
            assert rot["api_key"] != old_key
            assert stat.S_IMODE(os.stat(cfg).st_mode) == 0o600
            assert load_credentials(cfg)["api_key"] == rot["api_key"]

            del_res = client.delete_project(pid)
            assert del_res["deleted"] is True

            # Verify persistent keep-alive reused 1 TCP socket across the entire flow
            assert client._connections_opened == 1

        # Advisory 2: Even with NO cached tenant_id, rotate_key hits POST /v1/keys/rotate in 1 roundtrip
        with ActoControlClient(srv.base_url, api_key=rot["api_key"], auto_load_credentials=False) as no_tid:
            assert no_tid.tenant_id is None
            before_len = len(srv.request_log)
            rot2 = no_tid.rotate_key()
            assert srv.request_log[before_len:] == [("POST", "/v1/keys/rotate")]
            assert rot2["api_key"] != rot["api_key"]

        # Verify old key fails with 401
        with ActoControlClient(srv.base_url, api_key=old_key, auto_load_credentials=False) as stale:
            try:
                stale.list_projects()
                raise AssertionError("Expected 401 for revoked key")
            except AuthRequiredError as exc:
                assert exc.status_code == 401

    # Advisory 2: Fallback to POST /v1/tenants/{id}/keys/rotate on 404
    with _MockControlServer(disable_direct_rotate_route=True) as fallback_srv:
        with ActoControlClient(fallback_srv.base_url, auto_load_credentials=False) as client:
            su = client.signup(instant=True)
            before_len = len(fallback_srv.request_log)
            rot = client.rotate_key()
            assert rot["api_key"] != su["api_key"]
            assert fallback_srv.request_log[before_len:] == [
                ("POST", "/v1/keys/rotate"),
                ("POST", f"/v1/tenants/{su['tenant_id']}/keys/rotate"),
            ]


def test_cli_control_api_commands() -> None:
    with _MockControlServer() as srv, tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        cfg = tmp / "acto_creds.json"
        schema_p = tmp / "schema.json"
        schema_p.write_text(_sample_schema().to_json(), encoding="utf-8")

        # 1. acto signup --instant --plan dedicated --save --json (hardened Free Sandbox + 0o600)
        rc, out, err = _run_cli_capture(
            [
                "signup",
                "--instant",
                "--plan",
                "dedicated",
                "--save",
                "--json",
                "--api-url",
                srv.base_url,
                "--config-path",
                str(cfg),
            ]
        )
        assert rc == 0, err
        assert "\n" not in out.strip(), "Control-plane --json output must be compact single-line JSON"
        su = json.loads(out)
        assert su["plan"] == "free"
        assert su["billing_state"] == "unpaid"
        assert su["requested_plan_tier"] == "dedicated"
        assert su["credentials_saved"] is True
        assert stat.S_IMODE(os.stat(cfg).st_mode) == 0o600

        # 2. acto project create (and ergonomics alias `projects list`)
        rc, out, err = _run_cli_capture(
            ["project", "create", "--name", "cli-proj", "--region", "eu-central", "--json", "--config-path", str(cfg)]
        )
        assert rc == 0, err
        assert "\n" not in out.strip()
        proj = json.loads(out)
        pid = proj["project_id"]

        # 3. acto project bootstrap
        rc, out, err = _run_cli_capture(
            [
                "project",
                "bootstrap",
                "--project-id",
                pid,
                "--schema",
                str(schema_p),
                "--query",
                "SELECT 1 AS ok;",
                "--json",
                "--config-path",
                str(cfg),
            ]
        )
        assert rc == 0, err
        assert "\n" not in out.strip()
        boot = json.loads(out)
        assert boot["schema_version"] == 1
        assert boot["query_result"]["rows"] == [[1]]

        # 4. acto project list & alias `acto projects list`
        rc, out, err = _run_cli_capture(["project", "list", "--json", "--config-path", str(cfg)])
        assert rc == 0 and json.loads(out)["count"] == 2
        rc, out, err = _run_cli_capture(["projects", "list", "--json", "--config-path", str(cfg)])
        assert rc == 0 and json.loads(out)["count"] == 2

        # 5. acto billing query -> HTTP 402 structured JSON error carrying x402 + stripe
        rc, out, err = _run_cli_capture(
            ["billing", "query", "--sql", "SELECT 42 AS answer;", "--json", "--config-path", str(cfg)]
        )
        assert rc == 2
        assert "\n" not in err.strip()
        err402 = json.loads(err)
        assert err402["code"] == "PAYMENT_REQUIRED"
        assert err402["http_status"] == 402
        assert err402["x402_challenge"]["x402Version"] == 1
        assert err402["stripe_checkout_url"].startswith("https://checkout.stripe.com/")

        # 6. acto billing upgrade --plan starter --x402-payment PROOF -> 1-roundtrip settlement
        proof = _make_mock_x402_proof()
        rc, out, err = _run_cli_capture(
            [
                "billing",
                "upgrade",
                "--plan",
                "starter",
                "--x402-payment",
                proof,
                "--query",
                "SELECT 42 AS answer;",
                "--json",
                "--config-path",
                str(cfg),
            ]
        )
        assert rc == 0, err
        assert "\n" not in out.strip()
        settled = json.loads(out)
        assert settled["ok"] is True and settled["billed_via"] == "x402"

        # 7. acto billing upgrade --plan pro (Stripe Checkout URL) + acto billing portal
        rc, out, err = _run_cli_capture(
            ["billing", "upgrade", "--plan", "pro", "--json", "--config-path", str(cfg)]
        )
        assert rc == 0, err
        assert json.loads(out)["url"].startswith("https://checkout.stripe.com/")

        rc, out, err = _run_cli_capture(["billing", "portal", "--json", "--config-path", str(cfg)])
        assert rc == 0, err
        assert json.loads(out)["url"].startswith("https://billing.stripe.com/")

        # 8. acto key rotate --save (and alias `acto keys rotate --save`)
        old_key = load_credentials(cfg)["api_key"]
        rc, out, err = _run_cli_capture(["key", "rotate", "--save", "--json", "--config-path", str(cfg)])
        assert rc == 0, err
        assert "\n" not in out.strip()
        rot = json.loads(out)
        assert rot["api_key"] != old_key
        assert stat.S_IMODE(os.stat(cfg).st_mode) == 0o600
        assert load_credentials(cfg)["api_key"] == rot["api_key"]

        rc, out, err = _run_cli_capture(["keys", "rotate", "--save", "--json", "--config-path", str(cfg)])
        assert rc == 0, err
        rot2 = json.loads(out)
        assert rot2["api_key"] != rot["api_key"]

        # 9. acto project delete
        rc, out, err = _run_cli_capture(
            ["project", "delete", "--project-id", pid, "--json", "--config-path", str(cfg)]
        )
        assert rc == 0, err
        assert json.loads(out)["deleted"] is True

        # 10. HTTP 401 AuthRequiredError CLI JSON output
        rc, out, err = _run_cli_capture(
            ["project", "list", "--api-url", srv.base_url, "--api-key", "invalid_key", "--json"]
        )
        assert rc == 1
        err401 = json.loads(err)
        assert err401["code"] == "AUTH_REQUIRED"
        assert err401["http_status"] == 401
        assert err401["www_authenticate"] == 'Bearer realm="actobase"'
        assert err401["recovery"]["cli"] == "acto signup --instant --json"


def test_runnable_developer_examples() -> None:
    examples_root = REPO_ROOT / "examples"

    # 1. Existing ledger_quickstart scaffold runs cleanly through `acto local-run`
    lq_dir = examples_root / "ledger_quickstart"
    rc, out, err = _run_cli_capture(
        [
            "local-run",
            "--schema",
            str(lq_dir / "acto.schema.json"),
            "--data",
            str(lq_dir / "sample_data.json"),
            "--sql-file",
            str(lq_dir / "starter_query.sql"),
            "--json",
        ]
    )
    assert rc == 0, err
    assert json.loads(out)["result"]["n_rows"] == 4

    # 2. Real-time web analytics example
    proc_an = subprocess.run(
        [sys.executable, str(examples_root / "realtime_analytics" / "run_analytics.py"), "--rows", "2000", "--json"],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert proc_an.returncode == 0, f"realtime_analytics failed: {proc_an.stderr}\n{proc_an.stdout}"
    an_res = json.loads(proc_an.stdout)
    assert an_res["parity"]["all_passed"] is True
    assert set(an_res["generated_sdks"].keys()) == {"python", "typescript", "c"}
    assert an_res["batch"]["rows"] == 2000

    # 3. Multi-tenant fintech ledger OLTP example
    proc_fl = subprocess.run(
        [sys.executable, str(examples_root / "fintech_ledger_oltp" / "run_ledger.py"), "--json"],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert proc_fl.returncode == 0, f"fintech_ledger_oltp failed: {proc_fl.stderr}\n{proc_fl.stdout}"
    fl_res = json.loads(proc_fl.stdout)
    assert fl_res["sqlite_parity_passed"] is True
    assert fl_res["transfers"]["committed"] > 0
    assert fl_res["transfers"]["rejected_cross_tenant"] > 0

    # 4. Multi-model AI agent RAG + graph + RLS example
    proc_rg = subprocess.run(
        [sys.executable, str(examples_root / "ai_agent_rag_graph" / "run_rag_graph.py"), "--json"],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert proc_rg.returncode == 0, f"ai_agent_rag_graph failed: {proc_rg.stderr}\n{proc_rg.stdout}"
    rg_res = json.loads(proc_rg.stdout)
    assert rg_res["rls_enforcement"]["cross_tenant_bridge_edges_quarantined"] == 12
    assert rg_res["rls_enforcement"]["cross_tenant_leaks"] == 0
    assert rg_res["agent_manifest_inspection"]["mcp_tool_count"] >= 15

    # 5. Autonomous AI-agent 401/402 x402 + Stripe billing example (offline mock)
    proc_x4 = subprocess.run(
        [sys.executable, str(examples_root / "x402_autonomous_agent" / "run_agent_billing.py"), "--json"],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert proc_x4.returncode == 0, f"x402_autonomous_agent failed: {proc_x4.stderr}\n{proc_x4.stdout}"
    x4_res = json.loads(proc_x4.stdout)
    assert x4_res["step5_x402_settlement"]["receipt_success"] is True
    assert x4_res["step6_nonce_replay_blocked"] is True
    assert x4_res["step7_stripe_and_key_rotation"]["keep_alive_sockets_opened"] == 1

    # 6. Compact declarative full-stack .act app quickstart
    proc_da = subprocess.run(
        [sys.executable, str(examples_root / "declarative_app_quickstart" / "run_demo.py"), "--json"],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert proc_da.returncode == 0, f"declarative_app_quickstart failed: {proc_da.stderr}\n{proc_da.stdout}"
    da_res = json.loads(proc_da.stdout)
    assert da_res["oltp_and_reactive"]["balance_conserved_all_tenants"] is True
    assert da_res["oltp_and_reactive"]["reactive_phantom_alerts"] == 0
    assert da_res["oltp_and_reactive"]["reactive_cross_tenant_leaks"] == 0
    assert da_res["vector_rag_rls"]["cross_tenant_leaks"] == 0
    assert da_res["actowire_and_sql_parity"]["sqlite_parity_passed"] is True


def test_benchmarks_repro_kit() -> None:
    bench_root = REPO_ROOT / "benchmarks"
    repro_py = bench_root / "repro.py"
    assert repro_py.is_file()

    # 1. --help works cleanly
    proc_help = subprocess.run(
        [sys.executable, str(repro_py), "--help"],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    assert proc_help.returncode == 0, proc_help.stderr
    assert "--local-smoke" in proc_help.stdout
    assert "--self-test-local" in proc_help.stdout
    assert "--url" in proc_help.stdout

    # 2. --self-test-local executes full ACTOWIRE v1 + SQL parity verification
    with tempfile.TemporaryDirectory() as td:
        out_json = Path(td) / "repro_smoke.json"
        proc_run = subprocess.run(
            [
                sys.executable,
                str(repro_py),
                "--self-test-local",
                "--rows",
                "2000",
                "--trials",
                "2",
                "--out",
                str(out_json),
            ],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        assert proc_run.returncode == 0, f"repro.py --self-test-local failed: {proc_run.stderr}\n{proc_run.stdout}"
        report = json.loads(proc_run.stdout)
        assert report["mode"] == "local_smoke"
        assert report["wire_format"] == "ACTOWIRE-v1"
        assert len(report["queries"]) == 5
        assert report["parity"]["all_passed"] is True
        assert out_json.is_file() and json.loads(out_json.read_text(encoding="utf-8")) == report

    # 3. ClickBench submission template & driver script sanity checks
    cb_dir = bench_root / "clickbench"
    cb_tpl = json.loads((cb_dir / "template.json").read_text(encoding="utf-8"))
    assert cb_tpl["system"] == "Actobase"
    assert cb_tpl["proprietary"] == "yes"
    assert cb_tpl["tuned"] == "no"
    query_sh = cb_dir / "query.sh"
    assert query_sh.is_file()
    if shutil.which("bash"):
        proc_syn = subprocess.run(["bash", "-n", str(query_sh)], capture_output=True, text=True, check=False)
        assert proc_syn.returncode == 0, proc_syn.stderr
        proc_qh = subprocess.run(["bash", str(query_sh), "--help"], capture_output=True, text=True, check=False)
        assert proc_qh.returncode == 0, proc_qh.stderr


def test_zero_internal_ip_or_local_path_leaks() -> None:
    forbidden = [
        # Local paths and internal repo modules
        r"/home/[a-zA-Z0-9_-]+/",
        r"/home/",
        r"/mnt/back" + r"up26",
        r"actoc\.schema_" + r"ir",
        r"actoc\.sql_" + r"jit",
        r"cloud\.h3_" + r"server",
        r"actobase_" + r"rt\.c",
        r"submission/db-" + r"benchmark",
        r"work" + r"graph",
        r"control_" + r"plane",
        r"151\.115\.90\." + r"219",
        r"4pa" + r"pps",
        r"action" + r"basis",
        # Internal engine implementation words
        r"\bC" + r"11\b",
        r"\bG" + r"CC\b",
        r"\bAV" + r"X2\b",
        r"\bSI" + r"MD\b",
        r"io_" + r"uring",
        r"O_" + r"DIRECT",
        r"\bm" + r"map\b",
        r"MAP_" + r"POPULATE",
        r"ActoS" + r"lab",
        r"ActoFlat" + r"Idx",
        r"\bqui" + r"nn\b",
        r"\bAli" + r"en\b",
        r"lib/" + r"sql\.aln",
        r"actobase-" + r"h3d",
        r"actobase_" + r"h3c",
        r"libacto" + r"base",
        r"bit" + r"col",
        r"\bs" + r"lab\b",
        r"\bra" + r"dix\b",
        r"\bst" + r"race\b",
        r"acto" + r"bin",
        r"acto" + r"col",
        r"Lean\s+" + r"4",
        r"BUG-",
        r"write-" + r"ahead",
        r"\bZS" + r"TD\b",
        r"BIT" + r"PACK",
        r"Zone" + r"Map",
        r"\bcty" + r"pes\b",
        r"\bCU" + r"DA\b",
        r"cuB" + r"LAS",
        r"sm_" + r"75",
        r"RTX\s*20" + r"80",
        r"\bCS" + r"R\b",
        r"\bHN" + r"SW\b",
        r"\bS" + r"Q8\b",
        r"\bSP" + r"SC\b",
        r"seq" + r"lock",
        r"Dek" + r"ker",
        r"FNV-" + r"1a",
        r"Wy" + r"hash",
        r"ngtc" + r"p2",
        r"OpenSSL\s+" + r"3\.6",
        r"prop" + r"ext",
        r"Classical\." + r"choice",
        r"Quot\." + r"sound",
        # Host hardware and OS leaks
        r"i7-" + r"5820K",
        r"\bUbu" + r"ntu\b",
        r"Linux\s+" + r"7",
        r"/dev/" + r"nvme",
        # Disclaimers, meta language, stale claims, broken links, removed fields
        r"Private\s+" + r"Beta",
        r"Stage\s+" + r"[123]",
        r"\bM" + r"VP\b",
        r"\bproto" + r"type\b",
        r"IP-" + r"safe",
        r"ip_" + r"safe",
        r"ip_" + r"boundary",
        r"clean-" + r"room",
        r"zero cloud engine " + r"exposure",
        r"Prototype\s+" + r"Lifecycle",
        r"30\s+" + r"theorems",
        r"10-" + r"file",
        r"caught 3 WAL " + r"bugs",
        r"#method" + r"ology",
        r"PCRE" + r"2",
        r"\bRat" + r"tle\b",
        r"\bRyz" + r"en\b",
        r"\bc6a\b",
        r"\bc6id\b",
        r"50\s+formal\s+" + r"proofs",
        r"50\s+machine-checked",
        r"cost_micro_" + r"usdc",
    ]
    forbidden_case_sensitive = [
        r"\bA" + r"RT\b",
    ]
    rx = re.compile("|".join(forbidden), re.IGNORECASE)
    rx_cs = re.compile("|".join(forbidden_case_sensitive))
    skip_dirs = {".git", "__pycache__", ".pytest_cache"}
    text_suffixes = {
        ".act",
        ".py",
        ".ts",
        ".h",
        ".c",
        ".md",
        ".json",
        ".html",
        ".css",
        ".js",
        ".txt",
        ".toml",
        ".sh",
        ".sql",
        ".csv",
    }

    for p in REPO_ROOT.rglob("*"):
        if any(part in skip_dirs for part in p.parts):
            continue
        if p.is_file() and (p.suffix in text_suffixes or p.parent.name == "clickbench"):
            if p.name == "test_public_sdk.py":
                continue
            txt = p.read_text(encoding="utf-8", errors="ignore")
            m = rx.search(txt) or rx_cs.search(txt)
            assert m is None, f"Forbidden internal/meta pattern {m.group(0)!r} leaked in {p.relative_to(REPO_ROOT)}"


if __name__ == "__main__":
    test_actowire_columnar_and_row_struct_roundtrip()
    test_bindings_codegen_and_syntax()
    test_canonical_manifest_openapi_and_site_sync()
    test_h3_curl_uses_0600_config_file_no_bearer_in_argv()
    test_local_shim_and_cli_workflow()
    test_control_client_lifecycle_keepalive_and_402()
    test_cli_control_api_commands()
    test_runnable_developer_examples()
    test_benchmarks_repro_kit()
    test_zero_internal_ip_or_local_path_leaks()
    print("PUBLIC_SDK_TESTS_OK")
