#!/usr/bin/env python3
"""Autonomous AI-Agent Onboarding & Dual HTTP 402 (x402 + Stripe) Billing Example.

Runs 100% standalone offline using an in-process HTTP/1.1 keep-alive mock
server mirroring the exact Actobase Control API contract (`https://api.actobase.com`).

Demonstrates the complete machine-actionable lifecycle via `ActoControlClient`:
  1. Unauthenticated `401 Unauthorized` -> automatic discovery of `POST /v1/signup`
  2. 1-call instant sandbox signup (`plan: "free"`, `billing_state: "unpaid"`)
     saved to disk with strict `0o600` permissions
  3. 1-call atomic project bootstrap (schema deployment + initial SQL query)
  4. Metered query `HTTP 402 Payment Required` dual-rail challenge:
       - `x402` (`PAYMENT-REQUIRED`, Base USDC `exact`, server-enforced tariff)
       - Stripe (`X-Stripe-Checkout-Url`, commercial plan checkout)
  5. 1-roundtrip autonomous `x402` settlement + single-use nonce replay protection
  6. Stripe Checkout upgrade session + API key rotation over 1 keep-alive socket
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import secrets
import stat
import sys
import tempfile
import threading
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, Optional

EXAMPLE_DIR = Path(__file__).resolve().parent
REPO_ROOT = EXAMPLE_DIR.parent.parent
PKG_DIR = REPO_ROOT / "packages"
if str(PKG_DIR) not in sys.path:
    sys.path.insert(0, str(PKG_DIR))

from actobase import (  # noqa: E402
    ActoControlClient,
    AuthRequiredError,
    Column,
    PaymentRequiredError,
    Schema,
    Table,
    load_credentials,
)


class _LocalMockControlApi:
    """In-process HTTP/1.1 keep-alive mock mirroring Actobase's Control API contract."""

    def __init__(self) -> None:
        self.tenants: Dict[str, Dict[str, Any]] = {}
        self.keys: Dict[str, str] = {}
        self.projects: Dict[str, Dict[str, Any]] = {}
        self.used_nonces: set[str] = set()

        srv = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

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

            def _send_401(self) -> None:
                self._send(
                    HTTPStatus.UNAUTHORIZED,
                    {
                        "error": "unauthorized",
                        "detail": "missing_or_invalid_bearer_api_key",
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
                tid = srv.keys.get(auth[7:].strip())
                return srv.tenants.get(tid) if tid else None

            def do_GET(self) -> None:  # noqa: N802
                path = self.path.split("?", 1)[0]
                if path == "/v1/projects":
                    tenant = self._auth_tenant()
                    if tenant is None:
                        self._send_401()
                        return
                    projs = [p for p in srv.projects.values() if p["tenant_id"] == tenant["tenant_id"]]
                    self._send(HTTPStatus.OK, {"projects": projs, "count": len(projs)})
                    return

                m_ten = re.match(r"^/v1/tenants/([A-Za-z0-9_-]+)$", path)
                if m_ten:
                    tenant = self._auth_tenant()
                    if tenant is None:
                        self._send_401()
                        return
                    self._send(HTTPStatus.OK, {"tenant": tenant})
                    return

                self._send(HTTPStatus.NOT_FOUND, {"error": "route_not_found", "path": path})

            def do_POST(self) -> None:  # noqa: N802
                path = self.path.split("?", 1)[0]
                body = self._read_json()

                if path == "/v1/signup":
                    tid = f"ten_{secrets.token_hex(6)}"
                    pid = f"prj_{secrets.token_hex(6)}"
                    api_key = f"acto_live_{secrets.token_hex(16)}"
                    email = str(body.get("email") or f"agent_{secrets.token_hex(4)}@instant.actobase.com")
                    endpoint = "https://eu-central.data.actobase.com:443"
                    srv.tenants[tid] = {
                        "tenant_id": tid,
                        "email": email,
                        "org_name": str(body.get("org_name") or "autonomous-agent"),
                        "plan_tier": "free",
                        "billing_state": "unpaid",
                        "endpoint": endpoint,
                    }
                    srv.keys[api_key] = tid
                    srv.projects[pid] = {
                        "project_id": pid,
                        "tenant_id": tid,
                        "name": str(body.get("project_name") or "default"),
                        "region": str(body.get("region") or "eu-central"),
                        "schema_version": 0,
                    }
                    self._send(
                        HTTPStatus.CREATED,
                        {
                            "tenant_id": tid,
                            "project_id": pid,
                            "api_key": api_key,
                            "key_prefix": api_key[:18],
                            "endpoint": endpoint,
                            "plan": "free",
                            "billing_state": "unpaid",
                            "requested_plan_tier": str(body.get("plan_tier") or "starter"),
                            "instant": bool(body.get("instant", True)),
                            "stripe_checkout_url": f"https://checkout.stripe.com/c/pay/cs_demo_{tid}",
                        },
                    )
                    return

                m_boot = re.match(r"^/v1/projects/([A-Za-z0-9_-]+)/bootstrap$", path)
                if m_boot:
                    tenant = self._auth_tenant()
                    if tenant is None:
                        self._send_401()
                        return
                    pid = m_boot.group(1)
                    proj = srv.projects.setdefault(
                        pid,
                        {
                            "project_id": pid,
                            "tenant_id": tenant["tenant_id"],
                            "name": pid,
                            "region": "eu-central",
                            "schema_version": 0,
                        },
                    )
                    if body.get("schema"):
                        proj["schema_version"] = int(proj["schema_version"]) + 1
                    resp: Dict[str, Any] = {
                        "project_id": pid,
                        "schema_version": proj["schema_version"],
                        "endpoint": tenant["endpoint"],
                    }
                    if body.get("initial_query"):
                        resp["query_result"] = {"columns": ["ok"], "rows": [[1]], "row_count": 1}
                    self._send(HTTPStatus.OK, resp)
                    return

                if path == "/v1/metered/query":
                    tenant = self._auth_tenant()
                    if tenant is None:
                        self._send_401()
                        return
                    checkout_url = f"https://checkout.stripe.com/c/pay/cs_demo_{tenant['tenant_id']}"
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
                    x_pay = self.headers.get("X-PAYMENT")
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
                    if not nonce or nonce in srv.used_nonces:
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

                    srv.used_nonces.add(nonce)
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
                    plan = str(body.get("plan_tier") or "starter")
                    sid = f"cs_demo_{secrets.token_hex(6)}"
                    self._send(
                        HTTPStatus.OK,
                        {
                            "id": sid,
                            "plan_tier": plan,
                            "url": f"https://checkout.stripe.com/c/pay/{sid}",
                        },
                    )
                    return

                if path == "/v1/keys/rotate":
                    tenant = self._auth_tenant()
                    if tenant is None:
                        self._send_401()
                        return
                    tid = tenant["tenant_id"]
                    for k in [k for k, v in srv.keys.items() if v == tid]:
                        del srv.keys[k]
                    new_key = f"acto_live_{secrets.token_hex(16)}"
                    srv.keys[new_key] = tid
                    self._send(
                        HTTPStatus.OK,
                        {
                            "status": "rotated",
                            "tenant_id": tid,
                            "key_prefix": new_key[:18],
                            "api_key": new_key,
                            "endpoint_url": tenant["endpoint"],
                        },
                    )
                    return

                self._send(HTTPStatus.NOT_FOUND, {"error": "route_not_found", "path": path})

        self._httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self._httpd.daemon_threads = True
        self.base_url = f"http://127.0.0.1:{self._httpd.server_address[1]}"
        self._thread: Optional[threading.Thread] = None

    def __enter__(self) -> "_LocalMockControlApi":
        self._thread = threading.Thread(
            target=self._httpd.serve_forever,
            kwargs={"poll_interval": 0.02},
            daemon=True,
        )
        self._thread.start()
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self._httpd.shutdown()
        self._httpd.server_close()
        if self._thread is not None:
            self._thread.join(timeout=5.0)


def _sign_demo_x402_proof(requirement: Dict[str, Any]) -> str:
    """Create a local mock x402 Base USDC proof envelope for offline testing (zero real funds)."""
    envelope = {
        "x402Version": 1,
        "scheme": requirement["scheme"],
        "network": requirement["network"],
        "asset": requirement["asset"],
        "payload": {
            "payer": "0xagent0000000000000000000000000000000001",
            "payTo": requirement["payTo"],
            "amount": requirement["maxAmountRequired"],
            "nonce": f"0x{secrets.token_hex(8)}",
            "signature": "0x" + "cd" * 32,
        },
    }
    return base64.b64encode(json.dumps(envelope, separators=(",", ":")).encode("utf-8")).decode("ascii")


def run_demo(as_json: bool = False) -> Dict[str, Any]:
    agent_schema = Schema(
        name="AgentMemory",
        tables=[
            Table(
                name="Tasks",
                pk="task_id",
                columns=[
                    Column("task_id", "u64"),
                    Column("priority", "u32"),
                    Column("cost_micro_usd", "i64"),
                ],
            )
        ],
    )

    with _LocalMockControlApi() as mock_srv, tempfile.TemporaryDirectory(prefix="acto_agent_demo_") as td:
        creds_path = Path(td) / "credentials.json"

        with ActoControlClient(
            mock_srv.base_url,
            config_path=creds_path,
            auto_load_credentials=False,
        ) as client:
            # Step 1: Unauthenticated request triggers machine-actionable HTTP 401
            recovery_hint: Optional[Dict[str, Any]] = None
            try:
                client.list_projects()
                raise AssertionError("Expected HTTP 401 before signup")
            except AuthRequiredError as exc:
                assert exc.status_code == 401
                assert exc.www_authenticate == 'Bearer realm="actobase"'
                recovery_hint = exc.recovery
                assert isinstance(recovery_hint, dict) and recovery_hint["endpoint"] == "POST /v1/signup"

            # Step 2: Autonomous 1-call instant signup saved with 0o600 permissions
            signup_res = client.signup(instant=True, tier="starter", save=True)
            assert signup_res["plan"] == "free"
            assert signup_res["billing_state"] == "unpaid"
            assert stat.S_IMODE(os.stat(creds_path).st_mode) == 0o600
            assert load_credentials(creds_path)["api_key"] == signup_res["api_key"]

            # Step 3: 1-call atomic project bootstrap (schema + smoke SQL query)
            boot_res = client.bootstrap_project(
                signup_res["project_id"],
                schema_json=agent_schema,
                query_sql="SELECT 1 AS ok;",
            )
            assert boot_res["schema_version"] == 1
            assert boot_res["query_result"]["rows"] == [[1]]

            # Step 4: Metered SQL query triggers dual HTTP 402 (x402 + Stripe)
            sql = "SELECT 42 AS answer;"
            challenge_req: Optional[Dict[str, Any]] = None
            stripe_url: Optional[str] = None
            try:
                client.metered_query(sql)
                raise AssertionError("Expected HTTP 402 on unpaid metered query")
            except PaymentRequiredError as exc:
                assert exc.status_code == 402
                assert exc.x402_challenge is not None
                challenge_req = exc.x402_challenge["accepts"][0]
                stripe_url = exc.stripe_checkout_url
                assert challenge_req["network"] == "base" and challenge_req["asset"] == "USDC"
                assert stripe_url and stripe_url.startswith("https://checkout.stripe.com/")

            # Step 5: Autonomous 1-roundtrip x402 settlement
            assert challenge_req is not None
            proof = _sign_demo_x402_proof(challenge_req)
            settled = client.settle_x402(
                "/v1/metered/query",
                proof,
                method="POST",
                payload={"sql": sql},
            )
            assert settled["ok"] is True
            assert settled["billed_via"] == "x402"
            assert settled["payment_receipt"]["success"] is True
            assert settled["query_result"]["rows"] == [[42]]

            # Step 6: Verify single-use nonce replay is rejected with HTTP 402
            replay_blocked = False
            try:
                client.settle_x402("/v1/metered/query", proof, method="POST", payload={"sql": sql})
            except PaymentRequiredError as exc:
                replay_blocked = exc.body.get("error") == "x402_nonce_replay"
            assert replay_blocked, "Expected x402 replay protection to reject reused nonce"

            # Step 7: Human/team Stripe Checkout rail + API key rotation on 1 keep-alive socket
            checkout = client.create_checkout(plan="pro")
            assert checkout["url"].startswith("https://checkout.stripe.com/")

            rotated = client.rotate_key(save=True)
            assert rotated["api_key"] != signup_res["api_key"]
            assert stat.S_IMODE(os.stat(creds_path).st_mode) == 0o600
            assert load_credentials(creds_path)["api_key"] == rotated["api_key"]
            connections_opened = client._connections_opened
            assert connections_opened == 1, f"Expected keep-alive reuse (1 socket), got {connections_opened}"

    report = {
        "example": "x402_autonomous_agent",
        "mode": "offline_in_process_mock",
        "step1_401_recovery": recovery_hint,
        "step2_instant_signup": {
            "tenant_id": signup_res["tenant_id"],
            "project_id": signup_res["project_id"],
            "plan": signup_res["plan"],
            "billing_state": signup_res["billing_state"],
            "credentials_mode": "0o600",
        },
        "step3_atomic_bootstrap": {
            "schema_version": boot_res["schema_version"],
            "query_result": boot_res["query_result"],
        },
        "step4_http_402_dual_rails": {
            "x402_network": challenge_req["network"],
            "x402_asset": challenge_req["asset"],
            "x402_max_amount": challenge_req["maxAmountRequired"],
            "stripe_checkout_url": stripe_url,
        },
        "step5_x402_settlement": {
            "billed_via": settled["billed_via"],
            "tx_hash": settled["tx_hash"],
            "receipt_success": settled["payment_receipt"]["success"],
            "query_rows": settled["query_result"]["rows"],
        },
        "step6_nonce_replay_blocked": replay_blocked,
        "step7_stripe_and_key_rotation": {
            "stripe_pro_checkout_url": checkout["url"],
            "key_rotated": True,
            "keep_alive_sockets_opened": connections_opened,
        },
    }

    if as_json:
        print(json.dumps(report, indent=2))
    else:
        print("=== Actobase Autonomous AI-Agent Onboarding & HTTP 402 Example ===")
        print(f"1. HTTP 401 Recovery : discovered {recovery_hint['endpoint']} ({recovery_hint['cli']})")
        print(
            f"2. Instant Signup    : tenant={signup_res['tenant_id']} | plan={signup_res['plan']} "
            f"| billing={signup_res['billing_state']} | creds=0o600"
        )
        print(f"3. Atomic Bootstrap  : schema_v{boot_res['schema_version']} | smoke={boot_res['query_result']['rows']}")
        print(
            f"4. HTTP 402 Dual Rail: x402={challenge_req['network']}/{challenge_req['asset']} "
            f"({challenge_req['maxAmountRequired']} base units) + Stripe Checkout URL"
        )
        print(
            f"5. x402 Settlement   : 1-roundtrip tx={settled['tx_hash'][:18]}... | "
            f"result={settled['query_result']['rows']}"
        )
        print(f"6. Replay Guard      : duplicate nonce rejected={replay_blocked}")
        print(
            f"7. Stripe + Rotate   : pro_checkout=ok | key_rotated=True | "
            f"keep_alive_sockets={connections_opened}"
        )
    return report


def main() -> None:
    ap = argparse.ArgumentParser(description="Actobase Autonomous Agent Onboarding & HTTP 402 Example")
    ap.add_argument("--json", action="store_true", help="Emit structured JSON output")
    args = ap.parse_args()
    run_demo(as_json=args.json)


if __name__ == "__main__":
    main()
