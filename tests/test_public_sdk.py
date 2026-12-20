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
    ActoClientError,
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

    def __init__(
        self,
        *,
        disable_direct_rotate_route: bool = False,
        endpoint_override: Optional[str] = None,
    ) -> None:
        self.disable_direct_rotate_route = disable_direct_rotate_route
        self.endpoint_override = endpoint_override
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
                            "cli": "actobase signup --instant --json",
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
                    endpoint = (
                        server_self.endpoint_override
                        if server_self.endpoint_override is not None
                        else "https://eu-central.data.actobase.com:443"
                    )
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

    # Canonical manifest byte-for-byte sync with site/.well-known/agent-manifest.json
    assert pkg_mf_path.read_bytes() == site_mf_path.read_bytes(), (
        "packages/actobase/agent_manifest.json and site/.well-known/agent-manifest.json must be byte-for-byte identical"
    )
    mf = json.loads(pkg_mf_path.read_text(encoding="utf-8"))
    openapi = json.loads(site_openapi_path.read_text(encoding="utf-8"))
    assert mf["openapi"] == openapi, "Canonical manifest['openapi'] must equal site/openapi.json"
    assert mf["version"] == "2.0.0" and openapi["info"]["version"] == "2.0.0"
    assert "/v1/pricing/comparisons" in openapi["paths"] and "/v1/pricing/estimate" in openapi["paths"]

    # Every cli_command in the canonical manifest must parse cleanly against cli._build_parser()
    parser = _build_parser()
    tool_names: List[str] = []
    for tool in mf["mcp_tools"]:
        tool_names.append(tool["name"])
        cmd = tool.get("cli_command")
        assert isinstance(cmd, str) and cmd.startswith(("actobase ", "acto ")), (
            f"Invalid cli_command on {tool['name']}: {cmd!r}"
        )
        tokens = shlex.split(cmd)[1:]
        concrete = [re.sub(r"<[^>]+>", "starter" if tok == "<tier>" else "dummy_val", tok) for tok in tokens]
        parsed = parser.parse_args(concrete)
        assert parsed.command is not None

    # Installer metadata & standalone CLI SHA256 digest consistency
    assert mf["installer"]["default_command"] == "curl -fsSL https://actobase.com/install.sh | sh"
    cli_bin_p = REPO_ROOT / "site" / "cli" / "actobase"
    cli_sha_p = REPO_ROOT / "site" / "cli" / "actobase.sha256"
    assert cli_bin_p.is_file() and cli_sha_p.is_file()
    import hashlib

    expected_sha = cli_sha_p.read_text(encoding="utf-8").strip().split()[0].lower()
    actual_sha = hashlib.sha256(cli_bin_p.read_bytes()).hexdigest().lower()
    assert actual_sha == expected_sha, f"site/cli/actobase.sha256 mismatch: {actual_sha} != {expected_sha}"

    # site/app.js MCP comment matches exact canonical tool names
    app_js = site_app_path.read_text(encoding="utf-8")
    for tname in tool_names:
        assert tname in app_js, f"site/app.js missing canonical MCP tool name {tname!r}"

    # Official ClickBench query labels, 43/43 Native ClickBench, Vector, Networking, Storage & 403 Formal Proofs
    bench = json.loads(site_bench_path.read_text(encoding="utf-8"))
    cb_qs = bench["olap"]["clickbench"]["queries"]
    assert [q["id"] for q in cb_qs] == ["Q0", "Q1", "Q2", "Q3", "Q4", "R1", "Q12"]
    r1 = next(q for q in cb_qs if q["id"] == "R1")
    assert "RegionID Rollup" in r1["description"]
    cb43 = bench["olap"]["clickbench_native_43"]
    assert cb43["native_count"] == 43 and cb43["total_queries"] == 43 and cb43["fallback_count"] == 0
    assert len(cb43["queries"]) == 43 and cb43["total_wall_speedup_x"] == 3.88
    assert cb43["wall_wins"] == 41 and cb43["kernel_wins"] == 42
    assert bench["vector"]["cpu_quantized_cold_qps"] > 38000
    assert bench["vector"]["cpu_quantized_warm_qps"] > 56000
    assert len(bench["networking"]["protocols"]) == 6
    assert bench["storage_tiers"]["web_analytics"]["formats"][0]["decode_gbps"] > 45.0
    assert bench["security_reactive"]["live_key_rotation"]["max_live_tenants_per_node"] == 512
    vf = bench["verification"]
    assert vf["formal_proofs"] == 403 and vf["formal_pillars_count"] == 11 and vf["unproved_assumptions"] == 0
    assert vf["mutations_rejected"] == 17 and vf["mutations_total"] == 17
    assert sum(p["proofs"] for p in vf["formal_pillars"]) == 403

    # Scoped HTTP 402 & hardened SignupResponse contract
    metered_props = openapi["paths"]["/v1/metered/query"]["post"]["requestBody"]["content"]["application/json"]["schema"]["properties"]
    assert "sql" in metered_props
    assert "402" in openapi["paths"]["/v1/metered/query"]["post"]["responses"]
    assert "402" not in openapi["paths"]["/v1/query"]["post"]["responses"]
    assert "402" not in openapi["paths"]["/v1/ingest/{table}"]["post"]["responses"]

    su_schema = openapi["components"]["schemas"]["SignupResponse"]
    assert su_schema["properties"]["plan"]["const"] == "free"
    assert "billing_state" in su_schema["required"]
    assert "requested_plan_tier" in su_schema["required"]
    assert "quota" in su_schema["properties"]

    sig_metered = inspect.signature(ActoControlClient.metered_query)
    assert "sql" in sig_metered.parameters and "payment_header" in sig_metered.parameters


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
                assert exc.recovery["cli"] == "actobase signup --instant --json"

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

            # rotate_key calls POST /v1/keys/rotate directly FIRST in 1 roundtrip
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

        # Even with NO cached tenant_id, rotate_key hits POST /v1/keys/rotate in 1 roundtrip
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

    # Fallback to POST /v1/tenants/{id}/keys/rotate on 404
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

        # 1. actobase signup --instant --plan dedicated --save --json (hardened Free Sandbox + 0o600)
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
        assert err401["recovery"]["cli"] == "actobase signup --instant --json"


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

    # 6. Compact declarative full-stack app manifest quickstart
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


def test_posix_installer_and_standalone_cli_e2e() -> None:
    import functools
    from http.server import SimpleHTTPRequestHandler

    install_sh = REPO_ROOT / "site" / "install.sh"
    assert install_sh.is_file()

    # 1. Strict POSIX sh -n syntax check (0 warnings/errors)
    proc_syn = subprocess.run(["sh", "-n", str(install_sh)], capture_output=True, text=True, check=False)
    assert proc_syn.returncode == 0 and proc_syn.stderr == "", f"install.sh syntax check failed: {proc_syn.stderr}"

    class _QuietSiteHandler(SimpleHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:  # noqa: A002
            _ = (fmt, args)

    site_dir = REPO_ROOT / "site"
    site_handler = functools.partial(_QuietSiteHandler, directory=str(site_dir))
    site_httpd = ThreadingHTTPServer(("127.0.0.1", 0), site_handler)
    site_httpd.daemon_threads = True
    site_url = f"http://127.0.0.1:{site_httpd.server_address[1]}"
    site_thread = threading.Thread(target=site_httpd.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
    site_thread.start()

    try:
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)
            fake_home = tmp / "userhome"
            fake_home.mkdir()
            cfg_dir = tmp / "cfg"

            ro_sys_path = ":".join(
                d for d in ("/usr/bin", "/bin") if os.path.isdir(d) and not os.access(d, os.W_OK)
            ) or os.environ.get("PATH", "/usr/bin:/bin")

            base_env = {
                "PATH": ro_sys_path,
                "HOME": str(fake_home),
                "SHELL": "/bin/sh",
                "ACTOBASE_INSTALL_BASE_URL": site_url,
                "ACTOBASE_CONFIG_DIR": str(cfg_dir),
            }

            # (a1) Valid install into isolated temp HOME
            p_inst = subprocess.run(
                ["sh", str(install_sh)],
                capture_output=True,
                text=True,
                env=base_env,
                timeout=15,
                check=False,
            )
            assert p_inst.returncode == 0, f"install.sh failed: {p_inst.stderr}\n{p_inst.stdout}"
            assert "SHA256 verified" in p_inst.stdout
            assert "export PATH=" in p_inst.stdout

            installed_bin = fake_home / ".actobase" / "bin" / "actobase"
            installed_alias = fake_home / ".actobase" / "bin" / "acto"
            assert installed_bin.is_file()
            assert stat.S_IMODE(os.stat(installed_bin).st_mode) == 0o755
            assert installed_alias.is_symlink()

            p_ver = subprocess.run([str(installed_bin), "--version"], capture_output=True, text=True, env=base_env, check=False)
            assert p_ver.returncode == 0 and p_ver.stdout.strip() == "actobase 2.0.0"

            # (a2) Tampered SHA256 must fail closed without installing
            bad_site = tmp / "tampered_site"
            (bad_site / "cli").mkdir(parents=True)
            shutil.copy2(site_dir / "cli" / "actobase", bad_site / "cli" / "actobase")
            (bad_site / "cli" / "actobase.sha256").write_text("0" * 64 + "  actobase\n", encoding="utf-8")
            bad_httpd = ThreadingHTTPServer(
                ("127.0.0.1", 0),
                functools.partial(_QuietSiteHandler, directory=str(bad_site)),
            )
            bad_httpd.daemon_threads = True
            bad_url = f"http://127.0.0.1:{bad_httpd.server_address[1]}"
            bad_thread = threading.Thread(target=bad_httpd.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
            bad_thread.start()
            try:
                bad_home = tmp / "badhome"
                bad_home.mkdir()
                p_bad = subprocess.run(
                    ["sh", str(install_sh)],
                    capture_output=True,
                    text=True,
                    env={**base_env, "HOME": str(bad_home), "ACTOBASE_INSTALL_BASE_URL": bad_url},
                    timeout=15,
                    check=False,
                )
                assert p_bad.returncode != 0, "Tampered SHA256 must fail closed!"
                assert "mismatch" in p_bad.stderr.lower()
                assert not (bad_home / ".actobase" / "bin" / "actobase").exists()
            finally:
                bad_httpd.shutdown()
                bad_httpd.server_close()
                bad_thread.join(timeout=5.0)

            # (b) End-to-end local offline sandbox flow using installed standalone `actobase`
            def run_bin(cmd_args: List[str]) -> subprocess.CompletedProcess[str]:
                return subprocess.run(
                    [str(installed_bin), *cmd_args],
                    capture_output=True,
                    text=True,
                    env=base_env,
                    timeout=15,
                    check=False,
                )

            r_init_l = run_bin(["init", "--local", "--json"])
            assert r_init_l.returncode == 0, r_init_l.stderr
            init_l = json.loads(r_init_l.stdout)
            assert init_l["mode"] == "local" and init_l["verified_select_1"] is True
            creds_file = cfg_dir / "credentials.json"
            assert creds_file.is_file() and stat.S_IMODE(os.stat(creds_file).st_mode) == 0o600

            r_sql = run_bin(["sql", "SELECT 42 AS answer", "--json"])
            assert r_sql.returncode == 0, r_sql.stderr
            sql_res = json.loads(r_sql.stdout)
            assert sql_res["columns"] == ["answer"] and sql_res["rows"] == [[42]]

            # Human ASCII table output
            r_sql_h = run_bin(["sql", "SELECT 42 AS answer"])
            assert r_sql_h.returncode == 0 and "answer" in r_sql_h.stdout and "42" in r_sql_h.stdout

            # Load CSV + NDJSON and query
            sample_csv = tmp / "sample.csv"
            sample_csv.write_text("id,name,price\n1,alpha,10.5\n2,bravo,20.0\n3,gamma,30.25\n", encoding="utf-8")
            r_load = run_bin(["load", str(sample_csv), "--table", "items", "--json"])
            assert r_load.returncode == 0, r_load.stderr
            load_res = json.loads(r_load.stdout)
            assert load_res["table"] == "items" and load_res["rows_loaded"] == 3

            r_cnt = run_bin(["sql", "SELECT COUNT(*) AS n, SUM(id) AS s FROM items", "--json"])
            assert r_cnt.returncode == 0, r_cnt.stderr
            assert json.loads(r_cnt.stdout)["rows"] == [[3, 6]]

            sample_nd = tmp / "events.ndjson"
            sample_nd.write_text('{"k":"a","v":5}\n{"k":"b","v":9}\n', encoding="utf-8")
            r_nd = run_bin(["load", str(sample_nd), "--table", "ev", "--json"])
            assert r_nd.returncode == 0 and json.loads(r_nd.stdout)["rows_loaded"] == 2

            r_st = run_bin(["status", "--json"])
            assert r_st.returncode == 0
            st_res = json.loads(r_st.stdout)
            assert st_res["authenticated"] is True and st_res["mode"] == "local" and "items" in st_res["tables"]

            r_doc = run_bin(["doctor", "--json"])
            assert r_doc.returncode == 0 and json.loads(r_doc.stdout)["status"] == "ok"

            r_upg = run_bin(["upgrade", "pro", "--json"])
            assert r_upg.returncode == 0 and json.loads(r_upg.stdout)["plan_tier"] == "pro"

            r_out = run_bin(["logout", "--json"])
            assert r_out.returncode == 0 and json.loads(r_out.stdout)["removed"] is True
            assert not creds_file.exists()

            # (c1) End-to-end cloud flow WITH a real persistent data-plane endpoint_url
            with _MockDataPlaneServer() as dp_srv, _MockControlServer(endpoint_override=dp_srv.base_url) as mock_srv:
                dp_srv.valid_keys = mock_srv.keys
                r_init_c = run_bin(["init", "--api-url", mock_srv.base_url, "--json"])
                assert r_init_c.returncode == 0, r_init_c.stderr
                init_c = json.loads(r_init_c.stdout)
                assert init_c["mode"] == "cloud"
                assert init_c["endpoint"] == dp_srv.base_url
                assert init_c["plan"] == "free" and init_c["billing_state"] == "unpaid"
                assert init_c["verified_select_1"] is True
                assert creds_file.is_file() and stat.S_IMODE(os.stat(creds_file).st_mode) == 0o600
                assert len(dp_srv.query_log) >= 1, "init must verify SELECT 1 on provisioned data-plane endpoint"

                # Cloud load -> /v1/schema + /v1/ingest/items?mode=replace (application/vnd.actobase.wire, ACW1)
                r_cload = run_bin(["load", str(sample_csv), "--table", "items", "--json"])
                assert r_cload.returncode == 0, r_cload.stderr
                cload = json.loads(r_cload.stdout)
                assert cload["mode"] == "cloud" and cload["rows_loaded"] == 3 and cload["wire_bytes"] > 0
                assert any(
                    path == "/v1/ingest/items" and "mode=replace" in qs and "application/vnd.actobase.wire" in ct
                    for path, qs, ct in dp_srv.ingest_log
                ), f"Expected /v1/ingest/items?mode=replace with application/vnd.actobase.wire, got {dp_srv.ingest_log}"

                # Subsequent cloud SQL MUST see the persisted rows via ACW1 binary decode!
                r_csql = run_bin(["sql", "SELECT COUNT(*) AS n, SUM(id) AS s FROM items", "--json"])
                assert r_csql.returncode == 0, r_csql.stderr
                csql = json.loads(r_csql.stdout)
                assert csql["mode"] == "cloud" and csql["rows"] == [[3, 6]] and csql["wire_bytes"] > 0

                # Cloud DDL + DML works directly against data plane (never rejected with 403)
                r_ddl = run_bin(["sql", "CREATE TABLE notes (id INTEGER, body TEXT)", "--json"])
                assert r_ddl.returncode == 0, r_ddl.stderr
                r_dml = run_bin(["sql", "INSERT INTO notes VALUES (1, 'persisted')", "--json"])
                assert r_dml.returncode == 0, r_dml.stderr
                r_sel = run_bin(["sql", "SELECT id, body FROM notes", "--json"])
                assert r_sel.returncode == 0, r_sel.stderr
                assert json.loads(r_sel.stdout)["rows"] == [[1, "persisted"]]

                r_cst = run_bin(["status", "--json"])
                assert r_cst.returncode == 0 and json.loads(r_cst.stdout)["authenticated"] is True

                r_cupg = run_bin(["upgrade", "pro", "--json"])
                assert r_cupg.returncode == 0 and json.loads(r_cupg.stdout)["url"].startswith("https://checkout.stripe.com/")

                r_cdoc = run_bin(["doctor", "--json"])
                assert r_cdoc.returncode == 0 and json.loads(r_cdoc.stdout)["status"] == "ok"

                # Also verify packages/actobase/cli.py against the exact same provisioned cloud data plane!
                pkg_cloud_cfg = tmp / "pkg_cloud_cfg" / "credentials.json"
                rc, out, err = _run_cli_capture(
                    ["init", "--api-url", mock_srv.base_url, "--config-path", str(pkg_cloud_cfg), "--json"]
                )
                assert rc == 0, err
                assert json.loads(out)["endpoint"] == dp_srv.base_url
                rc, out, err = _run_cli_capture(
                    ["load", str(sample_csv), "--table", "pkg_items", "--config-path", str(pkg_cloud_cfg), "--json"]
                )
                assert rc == 0, err
                assert json.loads(out)["rows_loaded"] == 3
                rc, out, err = _run_cli_capture(
                    ["sql", "SELECT COUNT(*) AS n, SUM(id) AS s FROM pkg_items", "--config-path", str(pkg_cloud_cfg), "--json"]
                )
                assert rc == 0, err
                assert json.loads(out)["rows"] == [[3, 6]]
                rc, out, err = _run_cli_capture(
                    ["sql", "CREATE TABLE pkg_t (x INTEGER)", "--config-path", str(pkg_cloud_cfg), "--json"]
                )
                assert rc == 0, err

                r_cout = run_bin(["logout", "--json"])
                assert r_cout.returncode == 0 and not creds_file.exists()

            # (c2) Without a distinct data-plane endpoint_url: read-only SELECT works, load & DDL fail closed!
            with _MockControlServer(endpoint_override="") as cp_only:
                r_init_cp = run_bin(["init", "--api-url", cp_only.base_url, "--json"])
                assert r_init_cp.returncode == 0, r_init_cp.stderr
                r_ro = run_bin(["sql", "SELECT 1 AS ok", "--json"])
                assert r_ro.returncode == 0 and json.loads(r_ro.stdout)["rows"] == [[1]]
                r_bad_load = run_bin(["load", str(sample_csv), "--table", "items", "--json"])
                assert r_bad_load.returncode != 0, "load without data-plane endpoint must fail closed!"
                assert json.loads(r_bad_load.stderr)["code"] == "DATA_PLANE_REQUIRED"
                r_bad_ddl = run_bin(["sql", "CREATE TABLE x (id INT)", "--json"])
                assert r_bad_ddl.returncode != 0, "DDL without data-plane endpoint must fail closed!"
                assert json.loads(r_bad_ddl.stderr)["code"] == "DATA_PLANE_REQUIRED"

                # Same fail-closed guarantees on packages/actobase/cli.py
                pkg_cp_cfg = tmp / "pkg_cp_cfg" / "credentials.json"
                rc, out, err = _run_cli_capture(
                    ["init", "--api-url", cp_only.base_url, "--config-path", str(pkg_cp_cfg), "--json"]
                )
                assert rc == 0, err
                rc, out, err = _run_cli_capture(
                    ["load", str(sample_csv), "--table", "items", "--config-path", str(pkg_cp_cfg), "--json"]
                )
                assert rc != 0 and json.loads(err)["code"] == "DATA_PLANE_REQUIRED"
                rc, out, err = _run_cli_capture(
                    ["sql", "CREATE TABLE x (id INT)", "--config-path", str(pkg_cp_cfg), "--json"]
                )
                assert rc != 0 and json.loads(err)["code"] == "DATA_PLANE_REQUIRED"
                run_bin(["logout", "--json"])

            # (d) Uninstall cleans up installed binary + alias cleanly
            p_un = subprocess.run(
                ["sh", str(install_sh), "--uninstall"],
                capture_output=True,
                text=True,
                env=base_env,
                timeout=15,
                check=False,
            )
            assert p_un.returncode == 0, p_un.stderr
            assert not installed_bin.exists() and not installed_alias.exists()

            # (e) Verify Python package CLI (`actobase.cli`) matches the exact simplified UX
            pkg_cfg = tmp / "pkg_cfg" / "credentials.json"
            rc, out, err = _run_cli_capture(["init", "--local", "--config-path", str(pkg_cfg), "--json"])
            assert rc == 0, err
            assert json.loads(out)["verified_select_1"] is True
            assert stat.S_IMODE(os.stat(pkg_cfg).st_mode) == 0o600

            rc, out, err = _run_cli_capture(["sql", "SELECT 42 AS answer", "--config-path", str(pkg_cfg), "--json"])
            assert rc == 0, err
            assert json.loads(out)["rows"] == [[42]]

            rc, out, err = _run_cli_capture(["load", str(sample_csv), "--table", "items", "--config-path", str(pkg_cfg), "--json"])
            assert rc == 0, err
            assert json.loads(out)["rows_loaded"] == 3

            rc, out, err = _run_cli_capture(["status", "--config-path", str(pkg_cfg), "--json"])
            assert rc == 0 and json.loads(out)["authenticated"] is True

            rc, out, err = _run_cli_capture(["doctor", "--config-path", str(pkg_cfg), "--json"])
            assert rc == 0 and json.loads(out)["status"] == "ok"

            rc, out, err = _run_cli_capture(["logout", "--config-path", str(pkg_cfg), "--json"])
            assert rc == 0 and not pkg_cfg.exists()
    finally:
        site_httpd.shutdown()
        site_httpd.server_close()
        site_thread.join(timeout=5.0)


class _MockDataPlaneServer:
    """Persistent SQLite-backed mock data-plane speaking /ping, /v1/schema, /v1/ingest/{table}, and /v1/query (ACW1)."""

    def __init__(self) -> None:
        import sqlite3

        self.conn = sqlite3.connect(":memory:", check_same_thread=False)
        self.lock = threading.Lock()
        self.valid_keys: Dict[str, str] = {}
        self.schema_log: List[Dict[str, Any]] = []
        self.ingest_log: List[Tuple[str, str, str]] = []
        self.query_log: List[str] = []

        dp_self = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, fmt: str, *args: Any) -> None:  # noqa: A002
                _ = (fmt, args)

            def _send_bytes(self, status: int, content_type: str, body: bytes) -> None:
                self.send_response(status)
                self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def _send_json(self, status: int, obj: Dict[str, Any]) -> None:
                self._send_bytes(status, "application/json", json.dumps(obj, separators=(",", ":")).encode("utf-8"))

            def _is_authed(self) -> bool:
                if not dp_self.valid_keys:
                    return True
                auth = self.headers.get("Authorization") or ""
                return auth.startswith("Bearer ") and auth[7:].strip() in dp_self.valid_keys

            def do_GET(self) -> None:  # noqa: N802
                path = self.path.split("?", 1)[0]
                if path == "/ping":
                    self._send_json(HTTPStatus.OK, {"status": "ok", "protocol": "HTTP/3", "wire_format": "ACTOWIRE-v1"})
                    return
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "not_found"})

            def do_POST(self) -> None:  # noqa: N802
                if not self._is_authed():
                    self._send_json(HTTPStatus.UNAUTHORIZED, {"error": "unauthorized"})
                    return
                parts = self.path.split("?", 1)
                path = parts[0]
                qs = parts[1] if len(parts) > 1 else ""
                length = int(self.headers.get("Content-Length") or "0")
                raw = self.rfile.read(length) if length > 0 else b""
                ct = self.headers.get("Content-Type") or ""

                if path == "/v1/schema":
                    sc = json.loads(raw.decode("utf-8"))
                    dp_self.schema_log.append(sc)
                    with dp_self.lock:
                        for tbl in sc.get("tables", []):
                            tname = tbl["name"]
                            col_defs = []
                            for col in tbl.get("columns", []):
                                dt = col.get("dtype", "dict_str")
                                st = "REAL" if dt == "f64" else ("INTEGER" if dt in ("i32", "i64", "u32", "u64", "bool") else "TEXT")
                                col_defs.append(f'"{col["name"]}" {st}')
                            dp_self.conn.execute(f'DROP TABLE IF EXISTS "{tname}"')
                            dp_self.conn.execute(f'CREATE TABLE "{tname}" ({", ".join(col_defs)})')
                        dp_self.conn.commit()
                    self._send_json(HTTPStatus.OK, {"status": "ok", "schema": sc.get("name"), "tables": [t["name"] for t in sc.get("tables", [])]})
                    return

                if path.startswith("/v1/ingest/"):
                    tname = path[len("/v1/ingest/") :]
                    dp_self.ingest_log.append((path, qs, ct))
                    batch = decode_columnar(raw, copy=True)
                    col_names = batch.col_names
                    n_rows = batch.n_rows
                    with dp_self.lock:
                        if "mode=replace" in qs:
                            dp_self.conn.execute(f'DELETE FROM "{tname}"')
                        if n_rows > 0 and col_names:
                            decoded_cols: List[List[Any]] = []
                            for cname, dt in zip(col_names, batch.col_dtypes):
                                arr = batch.columns[cname]
                                vm = batch.valid_masks.get(cname)
                                if dt == "dict_str":
                                    dlist = batch.dicts.get(cname, [])
                                    vals: List[Any] = [dlist[int(c)] if int(c) < len(dlist) else "" for c in arr.tolist()]
                                elif dt == "bool":
                                    vals = [int(v) for v in arr.tolist()]
                                else:
                                    vals = arr.tolist()
                                if vm is not None:
                                    vml = vm.tolist()
                                    for ri in range(n_rows):
                                        if not vml[ri]:
                                            vals[ri] = None
                                decoded_cols.append(vals)
                            q_cols = ", ".join(f'"{c}"' for c in col_names)
                            ph = ", ".join("?" for _ in col_names)
                            dp_self.conn.executemany(
                                f'INSERT INTO "{tname}" ({q_cols}) VALUES ({ph})',
                                [tuple(decoded_cols[ci][ri] for ci in range(len(col_names))) for ri in range(n_rows)],
                            )
                        dp_self.conn.commit()
                    self._send_json(HTTPStatus.OK, {"status": "ok", "table": tname, "n_rows": n_rows})
                    return

                if path == "/v1/query":
                    if "application/json" in ct or raw.lstrip().startswith(b"{"):
                        sql_str = str(json.loads(raw.decode("utf-8")).get("sql") or "")
                    else:
                        sql_str = raw.decode("utf-8")
                    dp_self.query_log.append(sql_str)
                    with dp_self.lock:
                        try:
                            cur = dp_self.conn.execute(sql_str)
                            if cur.description:
                                cols = [d[0] for d in cur.description]
                                rows = cur.fetchall()
                            else:
                                dp_self.conn.commit()
                                cols = []
                                rows = []
                            cur.close()
                        except Exception as exc:
                            self._send_json(HTTPStatus.BAD_REQUEST, {"status": "error", "error": str(exc)})
                            return

                    n_rows = len(rows)
                    specs: List[Tuple[str, str]] = []
                    col_arrays: Dict[str, Any] = {}
                    dicts_map: Dict[str, List[str]] = {}
                    valid_masks: Dict[str, np.ndarray] = {}
                    for ci, cname in enumerate(cols):
                        vals = [r[ci] for r in rows]
                        has_null = any(v is None for v in vals)
                        if has_null:
                            valid_masks[cname] = np.asarray([0 if v is None else 1 for v in vals], dtype=np.uint8)
                        non_null = [v for v in vals if v is not None]
                        if any(isinstance(v, str) for v in non_null):
                            specs.append((cname, "dict_str"))
                            s2i: Dict[str, int] = {}
                            dl: List[str] = []
                            codes = []
                            for v in vals:
                                if v is None:
                                    codes.append(0)
                                    continue
                                sv = str(v)
                                cid = s2i.get(sv)
                                if cid is None:
                                    cid = len(dl)
                                    s2i[sv] = cid
                                    dl.append(sv)
                                codes.append(cid)
                            col_arrays[cname] = np.asarray(codes, dtype=np.dtype("<u4"))
                            dicts_map[cname] = dl
                        elif any(isinstance(v, float) for v in non_null):
                            specs.append((cname, "f64"))
                            col_arrays[cname] = np.asarray([0.0 if v is None else float(v) for v in vals], dtype=np.dtype("<f8"))
                        else:
                            specs.append((cname, "i64"))
                            col_arrays[cname] = np.asarray([0 if v is None else int(v) for v in vals], dtype=np.dtype("<i8"))

                    qmeta = QueryMeta(total_groups=n_rows, result_n_rows=n_rows, exec_ms=0.1, wall_ms=0.2, cache_hit=True, status=0)
                    frame = encode_columnar(
                        col_arrays,
                        specs,
                        dicts=dicts_map or None,
                        valid_masks=valid_masks or None,
                        include_col_names=True,
                        query_meta=qmeta,
                    )
                    self._send_bytes(HTTPStatus.OK, "application/x-actowire", frame)
                    return

                self._send_json(HTTPStatus.NOT_FOUND, {"error": "not_found"})

        self._httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self._httpd.daemon_threads = True
        self.base_url = f"http://127.0.0.1:{self._httpd.server_address[1]}"
        self._thread = threading.Thread(target=self._httpd.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)

    def __enter__(self) -> "_MockDataPlaneServer":
        self._thread.start()
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self._httpd.shutdown()
        self._httpd.server_close()
        self._thread.join(timeout=5.0)
        self.conn.close()


def test_cli_installer_and_csv_edge_cases() -> None:
    import functools
    import importlib.machinery
    import importlib.util
    from http.server import SimpleHTTPRequestHandler

    install_sh = REPO_ROOT / "site" / "install.sh"
    standalone_cli = REPO_ROOT / "site" / "cli" / "actobase"

    # Load standalone CLI module cleanly to inspect defaults & curl header injection guard
    loader = importlib.machinery.SourceFileLoader("standalone_actobase_cli", str(standalone_cli))
    spec = importlib.util.spec_from_loader(loader.name, loader)
    assert spec is not None
    sa_mod = importlib.util.module_from_spec(spec)
    loader.exec_module(sa_mod)

    # ApiClient defaults to prefer_h3=True
    with sa_mod.ApiClient("https://api.actobase.com", auto_load_credentials=False) as sa_c:
        assert sa_c.prefer_h3 is True, "Standalone ApiClient must default to prefer_h3=True"

    # CRLF/NUL header injection rejected BEFORE writing curl -K config in BOTH clients
    for bad_hdrs in (
        {"Authorization": "Bearer ok\r\nurl = http://evil.invalid"},
        {"X-Bad\nName": "val"},
        {"X-Null": "abc\x00def"},
    ):
        cloud_c = ActoCloudClient("https://api.actobase.com", api_key="k", transport="h3-curl")
        cloud_c._curl_bin = "/usr/bin/curl"
        cloud_c._curl_has_h3 = True
        try:
            cloud_c._request_h3_curl("GET", "https://api.actobase.com/ping", body=b"", headers=bad_hdrs)
            raise AssertionError(f"ActoCloudClient accepted CRLF/NUL header: {bad_hdrs}")
        except ActoClientError:
            pass

        with sa_mod.ApiClient("https://api.actobase.com", auto_load_credentials=False) as sa_c:
            try:
                sa_c._request_curl_h3("/usr/bin/curl", "GET", "/ping", body_bytes=None, headers=bad_hdrs)
                raise AssertionError(f"Standalone ApiClient accepted CRLF/NUL header: {bad_hdrs}")
            except sa_mod.ActoError as exc:
                assert exc.code == "INVALID_HEADER"

    # install.sh hardening checks (dash -n, unset HOME, unsafe INSTALL_DIR, CRLF sha256, mktemp, https proto, traps)
    sh_text = install_sh.read_text(encoding="utf-8")
    assert ".tmp.$$" not in sh_text, "install.sh must not use predictable .tmp.$$ staging paths"
    assert "mktemp " in sh_text
    assert "--proto '=https' --tlsv1.2" in sh_text
    assert "trap 'cleanup; exit 130' INT" in sh_text
    assert "trap 'cleanup; exit 143' TERM" in sh_text
    assert "trap 'cleanup; exit 129' HUP" in sh_text
    if shutil.which("dash"):
        p_dash = subprocess.run(["dash", "-n", str(install_sh)], capture_output=True, text=True, check=False)
        assert p_dash.returncode == 0 and p_dash.stderr == "", f"dash -n failed: {p_dash.stderr}"

    clean_env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin")}
    p_nohome = subprocess.run(["sh", str(install_sh)], capture_output=True, text=True, env=clean_env, check=False)
    assert p_nohome.returncode != 0 and "HOME" in p_nohome.stderr
    p_rootdir = subprocess.run(
        ["sh", str(install_sh)],
        capture_output=True,
        text=True,
        env={**clean_env, "ACTOBASE_INSTALL_DIR": "/"},
        check=False,
    )
    assert p_rootdir.returncode != 0
    p_emptydir = subprocess.run(
        ["sh", str(install_sh)],
        capture_output=True,
        text=True,
        env={**clean_env, "ACTOBASE_INSTALL_DIR": ""},
        check=False,
    )
    assert p_emptydir.returncode != 0
    for bad_env_key in ("ACTOBASE_BASE_URL", "ACTOBASE_INSTALL_BASE_URL"):
        p_http = subprocess.run(
            ["sh", str(install_sh)],
            capture_output=True,
            text=True,
            env={**clean_env, "HOME": "/tmp/actobase-nonhttps-check", bad_env_key: "http://evil.example.com"},
            check=False,
        )
        assert p_http.returncode != 0 and "HTTPS" in p_http.stderr, f"Non-HTTPS {bad_env_key} must fail closed: {p_http.stderr}"

    class _QuietSiteHandler(SimpleHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:  # noqa: A002
            _ = (fmt, args)

    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)

        # CRLF actobase.sha256 verifies & installs cleanly
        crlf_site = tmp / "crlf_site"
        (crlf_site / "cli").mkdir(parents=True)
        shutil.copy2(standalone_cli, crlf_site / "cli" / "actobase")
        sha_raw = (REPO_ROOT / "site" / "cli" / "actobase.sha256").read_text(encoding="utf-8").strip()
        (crlf_site / "cli" / "actobase.sha256").write_bytes((sha_raw + "\r\n").encode("utf-8"))
        crlf_httpd = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(_QuietSiteHandler, directory=str(crlf_site)))
        crlf_httpd.daemon_threads = True
        crlf_url = f"http://127.0.0.1:{crlf_httpd.server_address[1]}"
        crlf_t = threading.Thread(target=crlf_httpd.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
        crlf_t.start()
        try:
            crlf_home = tmp / "crlf_home"
            crlf_home.mkdir()
            p_crlf = subprocess.run(
                ["sh", str(install_sh)],
                capture_output=True,
                text=True,
                env={**clean_env, "HOME": str(crlf_home), "ACTOBASE_INSTALL_BASE_URL": crlf_url},
                timeout=15,
                check=False,
            )
            assert p_crlf.returncode == 0, f"CRLF sha256 install failed: {p_crlf.stderr}"
            assert (crlf_home / ".actobase" / "bin" / "actobase").is_file()
        finally:
            crlf_httpd.shutdown()
            crlf_httpd.server_close()
            crlf_t.join(timeout=5.0)

        # Whitespace-padded CSV headers + NaN/Inf + duplicate column names in BOTH CLIs
        tricky_csv = tmp / "tricky.csv"
        tricky_csv.write_text(
            " id , name , price , tag , a , a_1 , a \n"
            "1, alpha, 10.5, nan, 1, 2, 3\n"
            "2, bravo, 20.0, inf, 4, 5, 6\n"
            "3, gamma, 30.25, -inf, 7, 8, 9\n",
            encoding="utf-8",
        )

        def _reject_nonfinite(const_str: str) -> Any:
            raise ValueError(f"Non-standard JSON constant emitted: {const_str}")

        # Test standalone CLI (local + status missing local.db + doctor flag override)
        sa_cfg_dir = tmp / "sa_cfg"
        sa_env = {**clean_env, "HOME": str(tmp), "ACTOBASE_CONFIG_DIR": str(sa_cfg_dir)}
        r0 = subprocess.run([str(standalone_cli), "init", "--local", "--json"], capture_output=True, text=True, env=sa_env, check=False)
        assert r0.returncode == 0, r0.stderr
        sa_db = sa_cfg_dir / "local.db"
        assert sa_db.is_file() and stat.S_IMODE(os.stat(sa_db).st_mode) == 0o600

        r_ld = subprocess.run([str(standalone_cli), "load", str(tricky_csv), "--table", "tricky", "--json"], capture_output=True, text=True, env=sa_env, check=False)
        assert r_ld.returncode == 0, r_ld.stderr
        ld_obj = json.loads(r_ld.stdout, parse_constant=_reject_nonfinite)
        col_names = [c["name"] for c in ld_obj["columns"]]
        col_types = {c["name"]: c["dtype"] for c in ld_obj["columns"]}
        assert col_names == ["id", "name", "price", "tag", "a", "a_1", "a_2"], f"Unexpected deduped columns: {col_names}"
        assert col_types["tag"] == "dict_str", f"NaN/Inf column must stay dict_str, got {col_types}"
        assert col_types["price"] == "f64"

        r_q = subprocess.run(
            [str(standalone_cli), "sql", "SELECT id, name, price, tag, a, a_1, a_2 FROM tricky ORDER BY id", "--json"],
            capture_output=True,
            text=True,
            env=sa_env,
            check=False,
        )
        assert r_q.returncode == 0, r_q.stderr
        q_obj = json.loads(r_q.stdout, parse_constant=_reject_nonfinite)
        assert q_obj["rows"][0][0] == 1
        assert q_obj["rows"][0][1] is not None and "alpha" in q_obj["rows"][0][1]
        assert q_obj["rows"][0][2] == 10.5
        assert isinstance(q_obj["rows"][0][3], str) and "nan" in q_obj["rows"][0][3].lower()
        assert q_obj["rows"][0][4:] == [1, 2, 3]
        assert q_obj["rows"][2][4:] == [7, 8, 9]

        # doctor --api-url/--api-key overrides saved local credentials
        with _MockControlServer() as mock_cp:
            su_c = ActoControlClient(mock_cp.base_url, auto_load_credentials=False).signup(instant=True)
            r_doc_ov = subprocess.run(
                [str(standalone_cli), "doctor", "--api-url", mock_cp.base_url, "--api-key", su_c["api_key"], "--json"],
                capture_output=True,
                text=True,
                env=sa_env,
                check=False,
            )
            assert r_doc_ov.returncode == 0, r_doc_ov.stderr
            doc_ov = json.loads(r_doc_ov.stdout)
            ep_chk = [c for c in doc_ov["checks"] if c["name"] == "endpoint"][0]
            assert mock_cp.base_url in ep_chk["detail"], f"doctor did not override local mode: {ep_chk}"

            # Also verify package CLI doctor override
            pkg_cfg = tmp / "pkg_ov" / "credentials.json"
            rc, out, err = _run_cli_capture(["init", "--local", "--config-path", str(pkg_cfg), "--json"])
            assert rc == 0, err
            pkg_db = pkg_cfg.parent / "local.db"
            assert pkg_db.is_file() and stat.S_IMODE(os.stat(pkg_db).st_mode) == 0o600
            rc, out, err = _run_cli_capture(
                ["doctor", "--config-path", str(pkg_cfg), "--api-url", mock_cp.base_url, "--api-key", su_c["api_key"], "--json"]
            )
            assert rc == 0, err
            pkg_ep = [c for c in json.loads(out)["checks"] if c["name"] == "endpoint"][0]
            assert mock_cp.base_url in pkg_ep["detail"]

            # CSV edge cases on package CLI too
            rc, out, err = _run_cli_capture(["load", str(tricky_csv), "--table", "tricky", "--config-path", str(pkg_cfg), "--json"])
            assert rc == 0, err
            pkg_ld = json.loads(out, parse_constant=_reject_nonfinite)
            assert [c["name"] for c in pkg_ld["columns"]] == ["id", "name", "price", "tag", "a", "a_1", "a_2"]
            assert {c["name"]: c["dtype"] for c in pkg_ld["columns"]}["tag"] == "dict_str"
            rc, out, err = _run_cli_capture(
                ["sql", "SELECT id, name, price, tag, a, a_1, a_2 FROM tricky ORDER BY id", "--config-path", str(pkg_cfg), "--json"]
            )
            assert rc == 0, err
            pkg_rows = json.loads(out, parse_constant=_reject_nonfinite)["rows"]
            assert pkg_rows[0][1] is not None and "alpha" in pkg_rows[0][1] and pkg_rows[0][2] == 10.5
            assert pkg_rows[0][4:] == [1, 2, 3]

            # Deleting local.db -> status returns status=="error" AND never recreates local.db (BOTH CLIs)
            sa_db.unlink()
            r_st_err = subprocess.run([str(standalone_cli), "status", "--json"], capture_output=True, text=True, env=sa_env, check=False)
            assert r_st_err.returncode != 0
            assert json.loads(r_st_err.stdout)["status"] == "error"
            assert not sa_db.exists(), "standalone status must NOT silently recreate deleted local.db!"

            pkg_db.unlink()
            rc, out, err = _run_cli_capture(["status", "--config-path", str(pkg_cfg), "--json"])
            assert rc != 0
            assert json.loads(out)["status"] == "error"
            assert not pkg_db.exists(), "package status must NOT silently recreate deleted local.db!"

    # Zero phantom registry install commands + correct default_project_id in site/app.js
    phantom_rx = re.compile(r"bun add actobase|npm i actobase|cargo add actobase|uvx actobase\b|uv pip install actobase\b|pip install actobase\b")
    for check_p in (
        REPO_ROOT / "site" / "app.js",
        REPO_ROOT / "site" / "index.html",
        REPO_ROOT / "site" / "llms.txt",
        REPO_ROOT / "README.md",
        REPO_ROOT / "packages" / "actobase" / "agent_manifest.json",
        REPO_ROOT / "site" / ".well-known" / "agent-manifest.json",
    ):
        txt = check_p.read_text(encoding="utf-8")
        m = phantom_rx.search(txt)
        assert m is None, f"Phantom registry command {m.group(0)!r} found in {check_p.relative_to(REPO_ROOT)}"
    app_js_text = (REPO_ROOT / "site" / "app.js").read_text(encoding="utf-8")
    assert 'db.default_project_id or "default"' in app_js_text


def test_installer_instant_path_and_polite_act_alias() -> None:
    import functools
    from http.server import SimpleHTTPRequestHandler

    install_sh = REPO_ROOT / "site" / "install.sh"
    site_dir = REPO_ROOT / "site"
    ro_sys = ":".join(
        d for d in ("/usr/bin", "/bin") if os.path.isdir(d) and not os.access(d, os.W_OK)
    )
    assert ro_sys, "Expected standard read-only system PATH (/usr/bin:/bin)"

    class _QuietSiteHandler(SimpleHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:  # noqa: A002
            _ = (fmt, args)

    httpd = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(_QuietSiteHandler, directory=str(site_dir)))
    httpd.daemon_threads = True
    site_url = f"http://127.0.0.1:{httpd.server_address[1]}"
    thread = threading.Thread(target=httpd.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
    thread.start()

    try:
        with tempfile.TemporaryDirectory() as td:
            tmp = Path(td)

            # Mode 1: Writable $HOME/.local/bin already in $PATH, no 'act' collision
            h1 = tmp / "m1_home"
            lb1 = h1 / ".local" / "bin"
            lb1.mkdir(parents=True)
            env1 = {
                "PATH": f"{lb1}:{ro_sys}",
                "HOME": str(h1),
                "SHELL": "/bin/bash",
                "ACTOBASE_INSTALL_BASE_URL": site_url,
                "ACTOBASE_CONFIG_DIR": str(tmp / "m1_cfg"),
                "PYTHONDONTWRITEBYTECODE": "1",
            }
            p1 = subprocess.run(["sh", str(install_sh)], capture_output=True, text=True, env=env1, timeout=15, check=False)
            assert p1.returncode == 0, f"Mode 1 install failed: {p1.stderr}\n{p1.stdout}"
            assert "Ready now:" in p1.stdout and "(alias: act)" in p1.stdout
            assert "export PATH=" not in p1.stdout, f"Should not prompt export PATH when linked on PATH: {p1.stdout}"
            assert not (h1 / ".bashrc").exists(), "Should not touch .bashrc when linked directly on PATH"
            assert (lb1 / "actobase").is_symlink() and (lb1 / "act").is_symlink()

            # Both `actobase` and `act` run IMMEDIATELY in the exact same shell with zero PATH edits
            v_main = subprocess.run(["sh", "-c", "actobase --version"], capture_output=True, text=True, env=env1, check=False)
            v_act = subprocess.run(["sh", "-c", "act --version"], capture_output=True, text=True, env=env1, check=False)
            assert v_main.returncode == 0 and v_main.stdout.strip() == "actobase 2.0.0"
            assert v_act.returncode == 0 and v_act.stdout.strip() == "actobase 2.0.0"

            # argv[0] polish: `act --help`, `act init --local`, `act load`, `act sql`
            h_act = subprocess.run(["sh", "-c", "act --help"], capture_output=True, text=True, env=env1, check=False)
            assert h_act.returncode == 0 and h_act.stdout.startswith("usage: act ")
            csv1 = tmp / "m1.csv"
            csv1.write_text("id,val\n1,10\n2,32\n", encoding="utf-8")
            r_act_flow = subprocess.run(
                [
                    "sh",
                    "-c",
                    f'act init --local --json >/dev/null && act load "{csv1}" --table nums --json >/dev/null && act sql "SELECT SUM(val) AS total FROM nums" --json',
                ],
                capture_output=True,
                text=True,
                env=env1,
                check=False,
            )
            assert r_act_flow.returncode == 0, r_act_flow.stderr
            assert json.loads(r_act_flow.stdout)["rows"] == [[42]]

            # Re-running installer is idempotent and keeps both symlinks
            p1_re = subprocess.run(["sh", str(install_sh)], capture_output=True, text=True, env=env1, timeout=15, check=False)
            assert p1_re.returncode == 0 and "(alias: act)" in p1_re.stdout and "Kept existing" not in p1_re.stdout

            # Uninstall cleanly removes both ~/.actobase/bin and our ~/.local/bin symlinks
            p1_un = subprocess.run(["sh", str(install_sh), "--uninstall"], capture_output=True, text=True, env=env1, check=False)
            assert p1_un.returncode == 0
            assert not (lb1 / "actobase").exists() and not (lb1 / "act").exists()
            assert not (h1 / ".actobase" / "bin" / "actobase").exists()

            # Mode 2: Writable $HOME/.local/bin in $PATH + pre-existing unrelated 'act' (both earlier & later on PATH!)
            for order in ("earlier", "later"):
                h2 = tmp / f"m2_{order}_home"
                lb2 = h2 / ".local" / "bin"
                other2 = h2 / "other_bin"
                lb2.mkdir(parents=True)
                other2.mkdir(parents=True)
                foreign_act = other2 / "act"
                foreign_act.write_text("#!/bin/sh\necho FOREIGN_ACT_UNTOUCHED\n", encoding="utf-8")
                os.chmod(foreign_act, 0o755)
                path2 = f"{other2}:{lb2}:{ro_sys}" if order == "earlier" else f"{lb2}:{other2}:{ro_sys}"
                env2 = {
                    "PATH": path2,
                    "HOME": str(h2),
                    "SHELL": "/bin/bash",
                    "ACTOBASE_INSTALL_BASE_URL": site_url,
                }
                p2 = subprocess.run(["sh", str(install_sh)], capture_output=True, text=True, env=env2, timeout=15, check=False)
                assert p2.returncode == 0, f"Mode 2 ({order}) failed: {p2.stderr}\n{p2.stdout}"
                assert "Kept existing 'act'" in p2.stdout and str(foreign_act) in p2.stdout
                assert "Ready now:" in p2.stdout and "(alias: act)" not in p2.stdout
                assert (lb2 / "actobase").is_symlink()
                assert not (lb2 / "act").exists() and not (lb2 / "act").is_symlink()
                v2 = subprocess.run(["sh", "-c", "actobase --version"], capture_output=True, text=True, env=env2, check=False)
                assert v2.returncode == 0 and v2.stdout.strip() == "actobase 2.0.0"
                f2 = subprocess.run(["sh", "-c", "act"], capture_output=True, text=True, env=env2, check=False)
                assert f2.returncode == 0 and f2.stdout.strip() == "FOREIGN_ACT_UNTOUCHED"
                # Uninstall must never touch unrelated 'act'
                subprocess.run(["sh", str(install_sh), "--uninstall"], capture_output=True, text=True, env=env2, check=False)
                assert foreign_act.is_file() and "FOREIGN_ACT_UNTOUCHED" in foreign_act.read_text(encoding="utf-8")

            # Priority 2 writable custom dir under $HOME/ (ignoring /tmp)
            h2p = tmp / "m2p_home"
            custom_bin = h2p / "custom_tools" / "bin"
            custom_bin.mkdir(parents=True)
            env2p = {
                "PATH": f"/tmp:{custom_bin}:{ro_sys}",
                "HOME": str(h2p),
                "SHELL": "/bin/sh",
                "ACTOBASE_INSTALL_BASE_URL": site_url,
            }
            p2p = subprocess.run(["sh", str(install_sh)], capture_output=True, text=True, env=env2p, timeout=15, check=False)
            assert p2p.returncode == 0, p2p.stderr
            assert (custom_bin / "actobase").is_symlink() and not Path("/tmp/actobase").exists()

            # Mode 3: Read-only $PATH -> idempotent shell rc update (bash + fish) + prints export PATH hint
            h3 = tmp / "m3_home"
            h3.mkdir()
            env3 = {
                "PATH": ro_sys,
                "HOME": str(h3),
                "SHELL": "/bin/bash",
                "ACTOBASE_INSTALL_BASE_URL": site_url,
            }
            p3a = subprocess.run(["sh", str(install_sh)], capture_output=True, text=True, env=env3, timeout=15, check=False)
            assert p3a.returncode == 0, p3a.stderr
            assert "export PATH=" in p3a.stdout
            bashrc = h3 / ".bashrc"
            assert bashrc.is_file()
            rc_once = bashrc.read_text(encoding="utf-8")
            assert rc_once.count("# Actobase CLI") == 1 and rc_once.count(".actobase/bin") == 1

            # Re-running installer writes the PATH block strictly ONCE
            p3b = subprocess.run(["sh", str(install_sh)], capture_output=True, text=True, env=env3, timeout=15, check=False)
            assert p3b.returncode == 0, p3b.stderr
            rc_twice = bashrc.read_text(encoding="utf-8")
            assert rc_twice == rc_once and rc_twice.count("# Actobase CLI") == 1

            # Fish shell idempotency
            h3f = tmp / "m3_fish_home"
            h3f.mkdir()
            env3f = {
                "PATH": ro_sys,
                "HOME": str(h3f),
                "SHELL": "/usr/bin/fish",
                "ACTOBASE_INSTALL_BASE_URL": site_url,
            }
            assert subprocess.run(["sh", str(install_sh)], capture_output=True, text=True, env=env3f, check=False).returncode == 0
            assert subprocess.run(["sh", str(install_sh)], capture_output=True, text=True, env=env3f, check=False).returncode == 0
            fish_rc = h3f / ".config" / "fish" / "conf.d" / "actobase.fish"
            assert fish_rc.is_file() and fish_rc.read_text(encoding="utf-8").count("# Actobase CLI") == 1

            # Mode 4a: ACTOBASE_NO_MODIFY_PATH=1 leaves rc files completely untouched
            h4a = tmp / "m4a_home"
            h4a.mkdir()
            env4a = {
                "PATH": ro_sys,
                "HOME": str(h4a),
                "SHELL": "/bin/bash",
                "ACTOBASE_INSTALL_BASE_URL": site_url,
                "ACTOBASE_NO_MODIFY_PATH": "1",
            }
            p4a = subprocess.run(["sh", str(install_sh)], capture_output=True, text=True, env=env4a, timeout=15, check=False)
            assert p4a.returncode == 0, p4a.stderr
            assert "export PATH=" in p4a.stdout
            assert not (h4a / ".bashrc").exists() and not (h4a / ".profile").exists() and not (h4a / ".zshrc").exists()

            # Mode 4b: ACTOBASE_NO_ALIAS=1 skips creating 'act' symlink everywhere
            h4b = tmp / "m4b_home"
            lb4b = h4b / ".local" / "bin"
            lb4b.mkdir(parents=True)
            env4b = {
                "PATH": f"{lb4b}:{ro_sys}",
                "HOME": str(h4b),
                "SHELL": "/bin/bash",
                "ACTOBASE_INSTALL_BASE_URL": site_url,
                "ACTOBASE_NO_ALIAS": "1",
            }
            p4b = subprocess.run(["sh", str(install_sh)], capture_output=True, text=True, env=env4b, timeout=15, check=False)
            assert p4b.returncode == 0, p4b.stderr
            assert (lb4b / "actobase").is_symlink()
            assert not (lb4b / "act").exists() and not (lb4b / "act").is_symlink()
            assert not (h4b / ".actobase" / "bin" / "act").exists() and not (h4b / ".actobase" / "bin" / "act").is_symlink()
            assert "(alias: act)" not in p4b.stdout

            # Shell-safety & edge-case regressions under dash (or POSIX sh)
            posix_sh = shutil.which("dash") or "sh"

            # 1) Metacharacter injection in ACTOBASE_INSTALL_DIR (RCE-proof RC quoting + fail-closed \n / \r / :)
            h_rce = tmp / "m5_rce_home"
            h_rce.mkdir()
            pwn_marker = tmp / "PWNED_RCE"
            tricky_dir = tmp / f'dir "q" \'sq\' $(touch {pwn_marker})'
            env_rce = {
                "PATH": ro_sys,
                "HOME": str(h_rce),
                "SHELL": "/bin/bash",
                "ACTOBASE_INSTALL_DIR": str(tricky_dir),
                "ACTOBASE_INSTALL_BASE_URL": site_url,
            }
            p_rce = subprocess.run([posix_sh, str(install_sh)], capture_output=True, text=True, env=env_rce, timeout=15, check=False)
            assert p_rce.returncode == 0, f"Metacharacter INSTALL_DIR failed: {p_rce.stderr}\n{p_rce.stdout}"
            rc_rce = h_rce / ".bashrc"
            assert rc_rce.is_file()
            bash_bin = shutil.which("bash")
            if bash_bin:
                p_bn = subprocess.run([bash_bin, "-n", str(rc_rce)], capture_output=True, text=True, check=False)
                assert p_bn.returncode == 0, f"bash -n failed on generated .bashrc: {p_bn.stderr}\n{rc_rce.read_text()}"
                p_src = subprocess.run(
                    [bash_bin, "-c", f'. "{rc_rce}" && actobase --version'],
                    capture_output=True,
                    text=True,
                    env={"PATH": ro_sys, "HOME": str(h_rce)},
                    check=False,
                )
                assert p_src.returncode == 0 and p_src.stdout.strip() == "actobase 2.0.0", p_src.stderr
            p_dash_src = subprocess.run(
                [posix_sh, "-c", f'. "{rc_rce}" && actobase --version'],
                capture_output=True,
                text=True,
                env={"PATH": ro_sys, "HOME": str(h_rce)},
                check=False,
            )
            assert p_dash_src.returncode == 0 and p_dash_src.stdout.strip() == "actobase 2.0.0", p_dash_src.stderr
            assert not pwn_marker.exists(), "Sourcing generated .bashrc must never execute command substitution!"

            # Reject newline, CR, and ':' fail-closed in ACTOBASE_INSTALL_DIR
            for bad_dir in (f"{tmp}/bad\ninject", f"{tmp}/bad\rinject", f"{tmp}/bad:colon"):
                env_bad = {
                    "PATH": ro_sys,
                    "HOME": str(h_rce),
                    "SHELL": "/bin/bash",
                    "ACTOBASE_INSTALL_DIR": bad_dir,
                    "ACTOBASE_INSTALL_BASE_URL": site_url,
                }
                p_bad = subprocess.run([posix_sh, str(install_sh)], capture_output=True, text=True, env=env_bad, timeout=10, check=False)
                assert p_bad.returncode != 0, f"Unsafe INSTALL_DIR {bad_dir!r} must fail closed"

            # 2) Pre-existing foreign 'act' and 'acto' directly inside ACTOBASE_INSTALL_DIR survive install & --uninstall
            h_same = tmp / "m6_same_dir_home"
            lb_same = h_same / ".local" / "bin"
            lb_same.mkdir(parents=True)
            nektos_same = lb_same / "act"
            nektos_same.write_text("#!/bin/sh\necho NEKTOS_ACT_SAME_DIR\n", encoding="utf-8")
            os.chmod(nektos_same, 0o755)
            foreign_acto = lb_same / "acto"
            foreign_acto.write_text("#!/bin/sh\necho FOREIGN_ACTO_FILE\n", encoding="utf-8")
            os.chmod(foreign_acto, 0o755)
            env_same = {
                "PATH": f"{lb_same}:{ro_sys}",
                "HOME": str(h_same),
                "SHELL": "/bin/bash",
                "ACTOBASE_INSTALL_DIR": str(lb_same),
                "ACTOBASE_INSTALL_BASE_URL": site_url,
            }
            p_same = subprocess.run([posix_sh, str(install_sh)], capture_output=True, text=True, env=env_same, timeout=15, check=False)
            assert p_same.returncode == 0, f"Same-dir install failed: {p_same.stderr}\n{p_same.stdout}"
            assert "Kept existing 'act'" in p_same.stdout
            assert nektos_same.is_file() and not nektos_same.is_symlink()
            assert "NEKTOS_ACT_SAME_DIR" in nektos_same.read_text(encoding="utf-8")
            assert foreign_acto.is_file() and not foreign_acto.is_symlink()
            assert "FOREIGN_ACTO_FILE" in foreign_acto.read_text(encoding="utf-8")
            p_same_un = subprocess.run([posix_sh, str(install_sh), "--uninstall"], capture_output=True, text=True, env=env_same, timeout=15, check=False)
            assert p_same_un.returncode == 0, p_same_un.stderr
            assert not (lb_same / "actobase").exists()
            assert nektos_same.is_file() and "NEKTOS_ACT_SAME_DIR" in nektos_same.read_text(encoding="utf-8")
            assert foreign_acto.is_file() and "FOREIGN_ACTO_FILE" in foreign_acto.read_text(encoding="utf-8")

            # 3) Read-only $PATH containing pre-existing 'act' -> Step C fallback must NOT create ~/.actobase/bin/act
            h_ro_act = tmp / "m7_ro_act_home"
            ro_act_dir = tmp / "m7_ro_act_bin"
            h_ro_act.mkdir()
            ro_act_dir.mkdir()
            nektos_ro = ro_act_dir / "act"
            nektos_ro.write_text("#!/bin/sh\necho NEKTOS_ACT_RO_PATH\n", encoding="utf-8")
            os.chmod(nektos_ro, 0o755)
            os.chmod(ro_act_dir, 0o555)
            try:
                env_ro_act = {
                    "PATH": f"{ro_act_dir}:{ro_sys}",
                    "HOME": str(h_ro_act),
                    "SHELL": "/bin/bash",
                    "ACTOBASE_INSTALL_BASE_URL": site_url,
                }
                p_ro_act = subprocess.run([posix_sh, str(install_sh)], capture_output=True, text=True, env=env_ro_act, timeout=15, check=False)
                assert p_ro_act.returncode == 0, f"RO-PATH + foreign act failed: {p_ro_act.stderr}\n{p_ro_act.stdout}"
                assert "Kept existing 'act'" in p_ro_act.stdout
                assert not (h_ro_act / ".actobase" / "bin" / "act").exists()
                assert not (h_ro_act / ".actobase" / "bin" / "act").is_symlink()
                rc_ro = h_ro_act / ".bashrc"
                assert rc_ro.is_file()
                p_check_ro = subprocess.run(
                    [posix_sh, "-c", f'. "{rc_ro}" && command -v act && act && actobase --version'],
                    capture_output=True,
                    text=True,
                    env=env_ro_act,
                    check=False,
                )
                assert p_check_ro.returncode == 0, p_check_ro.stderr
                out_lines = [ln.strip() for ln in p_check_ro.stdout.splitlines() if ln.strip()]
                assert out_lines[0] == str(nektos_ro), f"act was shadowed: {out_lines}"
                assert out_lines[1] == "NEKTOS_ACT_RO_PATH", out_lines
                assert out_lines[2] == "actobase 2.0.0", out_lines
            finally:
                os.chmod(ro_act_dir, 0o755)

            # 4) Relative ACTOBASE_INSTALL_DIR="./relbin" -> canonicalized absolute symlink target
            h_rel = tmp / "m8_rel_home"
            lb_rel = h_rel / ".local" / "bin"
            rel_cwd = tmp / "m8_work"
            lb_rel.mkdir(parents=True)
            rel_cwd.mkdir()
            env_rel = {
                "PATH": f"{lb_rel}:{ro_sys}",
                "HOME": str(h_rel),
                "SHELL": "/bin/bash",
                "ACTOBASE_INSTALL_DIR": "./relbin",
                "ACTOBASE_INSTALL_BASE_URL": site_url,
            }
            p_rel = subprocess.run([posix_sh, str(install_sh)], cwd=str(rel_cwd), capture_output=True, text=True, env=env_rel, timeout=15, check=False)
            assert p_rel.returncode == 0, f"Relative INSTALL_DIR failed: {p_rel.stderr}\n{p_rel.stdout}"
            link_rel = lb_rel / "actobase"
            assert link_rel.is_symlink()
            raw_target = os.readlink(link_rel)
            assert os.path.isabs(raw_target), f"Symlink target must be absolute, got {raw_target!r}"
            assert Path(raw_target).resolve() == (rel_cwd / "relbin" / "actobase").resolve()
            # Must execute cleanly even from a completely different cwd!
            p_rel_run = subprocess.run([posix_sh, "-c", "actobase --version"], cwd=str(tmp), capture_output=True, text=True, env=env_rel, check=False)
            assert p_rel_run.returncode == 0 and p_rel_run.stdout.strip() == "actobase 2.0.0", p_rel_run.stderr
            # Uninstalling with the same relative ACTOBASE_INSTALL_DIR cleanly removes the ~/.local/bin symlink too
            p_rel_un = subprocess.run([posix_sh, str(install_sh), "--uninstall"], cwd=str(rel_cwd), capture_output=True, text=True, env=env_rel, check=False)
            assert p_rel_un.returncode == 0, p_rel_un.stderr
            assert not link_rel.exists() and not link_rel.is_symlink()
    finally:
        httpd.shutdown()
        httpd.server_close()
        thread.join(timeout=5.0)


def test_pricing_calculator_data_and_js_parity() -> None:
    comp_path = REPO_ROOT / "site" / "data" / "platform_cost_comparisons.json"
    bi_comp_path = REPO_ROOT / "site" / "data" / "bi_cost_comparisons.json"
    calc_js = REPO_ROOT / "site" / "pricing-calc.js"
    bi_calc_js = REPO_ROOT / "site" / "bi-calc.js"
    app_js = REPO_ROOT / "site" / "app.js"
    calc_test = REPO_ROOT / "tests" / "test_pricing_calc.mjs"
    assert comp_path.is_file() and bi_comp_path.is_file() and calc_js.is_file() and bi_calc_js.is_file() and calc_test.is_file()

    comp = json.loads(comp_path.read_text(encoding="utf-8"))
    assert len(comp["presets"]) == 6
    assert "calculator_spec" in comp and "actobase_commercial_tariff" in comp["calculator_spec"]

    bi_comp = json.loads(bi_comp_path.read_text(encoding="utf-8"))
    assert len(bi_comp["presets"]) == 5
    assert "calculator_spec" in bi_comp and "actobase_bi_tariff" in bi_comp["calculator_spec"]

    node_bin = shutil.which("node")
    if node_bin:
        for js_file in (calc_js, bi_calc_js, app_js):
            p_chk = subprocess.run([node_bin, "--check", str(js_file)], capture_output=True, text=True, check=False)
            assert p_chk.returncode == 0, f"node --check failed on {js_file.name}: {p_chk.stderr}"
        p_calc = subprocess.run([node_bin, str(calc_test)], capture_output=True, text=True, timeout=20, check=False)
        assert p_calc.returncode == 0, f"test_pricing_calc.mjs failed: {p_calc.stderr}\n{p_calc.stdout}"
        res = json.loads(p_calc.stdout.strip())
        assert res["status"] == "PRICING_CALC_TESTS_OK"
        assert res["presets_verified"] == 6
        assert res["max_preset_usd_drift"] <= 0.02
        assert res["max_preset_lat_drift_ms"] == 0
        assert res["bi_presets_verified"] == 5
        assert res["bi_preset_platform_checks"] == 30
        assert res["max_bi_usd_drift"] == 0
        assert res["max_bi_ratio_drift"] == 0
        assert res["bi_randomized_cases"] == 50


def test_no_local_paths_in_public_repo() -> None:
    local_path_rx = re.compile(r"/home/[a-zA-Z0-9_-]+/|/mnt/[a-zA-Z0-9_-]+/")
    skip_dirs = {".git", "__pycache__", ".pytest_cache"}
    text_suffixes = {
        ".py",
        ".ts",
        ".h",
        ".c",
        ".md",
        ".json",
        ".html",
        ".css",
        ".js",
        ".mjs",
        ".txt",
        ".toml",
        ".sh",
        ".sql",
        ".csv",
        ".sha256",
    }
    for p in REPO_ROOT.rglob("*"):
        if any(part in skip_dirs for part in p.parts):
            continue
        if p.is_file() and (p.suffix in text_suffixes or p.parent.name in {"clickbench", "cli"}):
            if p.name == "test_public_sdk.py":
                continue
            txt = p.read_text(encoding="utf-8", errors="ignore")
            m = local_path_rx.search(txt)
            assert m is None, f"Local filesystem path {m.group(0)!r} found in {p.relative_to(REPO_ROOT)}"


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
    test_posix_installer_and_standalone_cli_e2e()
    test_cli_installer_and_csv_edge_cases()
    test_installer_instant_path_and_polite_act_alias()
    test_pricing_calculator_data_and_js_parity()
    test_no_local_paths_in_public_repo()
    print("PUBLIC_SDK_TESTS_OK")
