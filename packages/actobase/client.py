"""Public Control-Plane & HTTP/3 (QUIC, ALPN h3) + ACTOWIRE v1 clients for Actobase.

Pure client transport only — zero server or execution engine code.
Provides:
  - `ActoControlClient`: Zero-dependency stdlib HTTP/1.1 keep-alive client for
    1-command signup, project management, atomic project bootstrap, API key
    rotation, 0o600 credential caching, and dual HTTP 402 (`x402` + Stripe) billing.
  - `ActoCloudClient`: Public HTTP/3 (QUIC, ALPN h3) + ACTOWIRE v1 data-plane client
    with automatic HTTPS fallback when UDP/443 is restricted.
"""

from __future__ import annotations

import base64
import http.client
import json
import os
import socket
import time
from pathlib import Path
from typing import TYPE_CHECKING, Any, Dict, Mapping, Optional, Tuple, Union
from urllib.parse import quote, urlparse

if TYPE_CHECKING:
    import numpy as np
    from .schema import Schema, Table

DEFAULT_API_URL = "https://api.actobase.com"


class ActoClientError(RuntimeError):
    """Raised on HTTP/3, control-plane HTTP, or ACTOWIRE v1 transport errors."""

    def __init__(
        self,
        message: str,
        *,
        status_code: Optional[int] = None,
        body: Optional[Dict[str, Any]] = None,
        headers: Optional[Dict[str, str]] = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.body: Dict[str, Any] = dict(body) if isinstance(body, dict) else {}
        self.headers: Dict[str, str] = dict(headers) if isinstance(headers, dict) else {}


class AuthRequiredError(ActoClientError):
    """Raised on HTTP 401 Unauthorized with `WWW-Authenticate` and machine-actionable recovery hint."""

    def __init__(
        self,
        message: str = "Authentication required",
        *,
        www_authenticate: Optional[str] = None,
        recovery: Optional[Any] = None,
        detail: Optional[str] = None,
        body: Optional[Dict[str, Any]] = None,
        headers: Optional[Dict[str, str]] = None,
    ) -> None:
        super().__init__(message, status_code=401, body=body, headers=headers)
        self.www_authenticate = www_authenticate
        self.recovery = recovery
        self.detail = detail or message

    def to_dict(self) -> Dict[str, Any]:
        out: Dict[str, Any] = {
            "status": "error",
            "code": "AUTH_REQUIRED",
            "http_status": 401,
            "error": str(self),
            "detail": self.detail,
        }
        if self.www_authenticate:
            out["www_authenticate"] = self.www_authenticate
        if self.recovery is not None:
            out["recovery"] = self.recovery
        return out


class PaymentRequiredError(ActoClientError):
    """Raised on HTTP 402 Payment Required carrying dual `x402` challenge and Stripe Checkout URL."""

    def __init__(
        self,
        message: str = "Payment required (HTTP 402)",
        *,
        x402_challenge: Optional[Dict[str, Any]] = None,
        stripe_checkout_url: Optional[str] = None,
        payment_required_header: Optional[str] = None,
        body: Optional[Dict[str, Any]] = None,
        headers: Optional[Dict[str, str]] = None,
    ) -> None:
        super().__init__(message, status_code=402, body=body, headers=headers)
        self.x402_challenge = x402_challenge
        self.stripe_checkout_url = stripe_checkout_url
        self.payment_required_header = payment_required_header

    def to_dict(self) -> Dict[str, Any]:
        out: Dict[str, Any] = {
            "status": "error",
            "code": "PAYMENT_REQUIRED",
            "http_status": 402,
            "error": str(self),
            "x402_challenge": self.x402_challenge,
            "stripe_checkout_url": self.stripe_checkout_url,
        }
        if self.body.get("error"):
            out["reason"] = self.body["error"]
        if self.body.get("detail"):
            out["detail"] = self.body["detail"]
        stripe_info = self.body.get("stripe")
        if isinstance(stripe_info, dict) and stripe_info.get("cli"):
            out["stripe_cli"] = stripe_info["cli"]
        return out


def resolve_config_dir(config_path: Optional[Union[str, Path]] = None) -> Path:
    """Resolve the Actobase config directory (`--config-path` parent, `ACTOBASE_CONFIG_PATH` parent, `ACTOBASE_CONFIG_DIR`, or `~/.config/actobase`)."""
    if config_path is not None:
        return Path(config_path).expanduser().parent
    env_path = os.environ.get("ACTOBASE_CONFIG_PATH", "").strip()
    if env_path:
        return Path(env_path).expanduser().parent
    env_dir = os.environ.get("ACTOBASE_CONFIG_DIR", "").strip()
    if env_dir:
        return Path(env_dir).expanduser()
    return Path.home() / ".config" / "actobase"


def resolve_credentials_path(config_path: Optional[Union[str, Path]] = None) -> Path:
    """Resolve the credential cache path (`--config-path`, `ACTOBASE_CONFIG_PATH`, `ACTOBASE_CONFIG_DIR`, or `~/.config/actobase/credentials.json`)."""
    if config_path is not None:
        return Path(config_path).expanduser()
    env_path = os.environ.get("ACTOBASE_CONFIG_PATH", "").strip()
    if env_path:
        return Path(env_path).expanduser()
    env_dir = os.environ.get("ACTOBASE_CONFIG_DIR", "").strip()
    if env_dir:
        return Path(env_dir).expanduser() / "credentials.json"
    return Path.home() / ".config" / "actobase" / "credentials.json"


def load_credentials(config_path: Optional[Union[str, Path]] = None) -> Dict[str, Any]:
    """Load cached Actobase credentials from disk if present; returns `{}` when absent."""
    path = resolve_credentials_path(config_path)
    if not path.is_file():
        return {}
    try:
        parsed = json.loads(path.read_text(encoding="utf-8"))
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


def save_credentials(
    creds: Mapping[str, Any],
    config_path: Optional[Union[str, Path]] = None,
    *,
    merge: bool = True,
) -> Path:
    """Atomically write Actobase credentials to disk with strict `0o600` file permissions."""
    path = resolve_credentials_path(config_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(path.parent, 0o700)
    except OSError:
        pass

    payload: Dict[str, Any] = {}
    if merge and path.is_file():
        try:
            existing = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(existing, dict):
                payload.update(existing)
        except Exception:
            pass

    for key, val in creds.items():
        if val is not None:
            payload[key] = val

    raw = (json.dumps(payload, separators=(",", ":")) + "\n").encode("utf-8")
    open_flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
    tmp_path = path.with_name(f".{path.name}.{os.getpid()}.{time.time_ns()}.{os.urandom(4).hex()}.tmp")
    fd = os.open(str(tmp_path), open_flags, 0o600)
    try:
        with os.fdopen(fd, "wb") as fh:
            try:
                os.fchmod(fh.fileno(), 0o600)
            except OSError:
                pass
            fh.write(raw)
            fh.flush()
    except Exception:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise

    os.replace(tmp_path, path)
    os.chmod(path, 0o600)
    return path


def _validate_http_headers(headers: Mapping[str, str]) -> None:
    """Reject CR/LF/NUL control characters in HTTP header names or values."""
    for raw_k, raw_v in headers.items():
        ks = str(raw_k)
        vs = str(raw_v)
        if not ks or any(ch in ks for ch in ("\r", "\n", "\x00")) or any(ch in vs for ch in ("\r", "\n", "\x00")):
            raise ActoClientError(f"Invalid control character in HTTP header {ks!r}.")


def _decode_b64_json(header_val: Optional[str]) -> Optional[Dict[str, Any]]:
    if not header_val:
        return None
    raw = header_val.strip()
    if not raw:
        return None
    try:
        if raw.startswith("{"):
            parsed = json.loads(raw)
        else:
            padded = raw + "=" * (-len(raw) % 4)
            decoded = base64.b64decode(padded.encode("ascii"))
            parsed = json.loads(decoded.decode("utf-8"))
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


def _coerce_schema_dict(schema_obj: Union["Schema", Dict[str, Any], str, Path]) -> Dict[str, Any]:
    if isinstance(schema_obj, dict):
        return schema_obj
    if hasattr(schema_obj, "to_dict") and callable(schema_obj.to_dict):
        return schema_obj.to_dict()  # type: ignore[no-any-return]
    if isinstance(schema_obj, Path):
        parsed = json.loads(schema_obj.read_text(encoding="utf-8"))
        if not isinstance(parsed, dict):
            raise ActoClientError(f"Schema file {schema_obj} must contain a JSON object.")
        return parsed
    if isinstance(schema_obj, str):
        text = schema_obj.strip()
        if text.startswith("{"):
            parsed = json.loads(text)
            if not isinstance(parsed, dict):
                raise ActoClientError("schema_json string must decode to a JSON object.")
            return parsed
        p = Path(text)
        if p.is_file():
            parsed = json.loads(p.read_text(encoding="utf-8"))
            if not isinstance(parsed, dict):
                raise ActoClientError(f"Schema file {p} must contain a JSON object.")
            return parsed
        raise ActoClientError(f"Schema JSON string is invalid and file does not exist: {text}")
    raise ActoClientError(f"Unsupported schema object type: {type(schema_obj).__name__}")


class ActoControlClient:
    """Zero-dependency HTTP/1.1 keep-alive Control Plane client for Actobase.

    Uses Python stdlib `http.client` with persistent HTTP/1.1 keep-alive, `TCP_NODELAY`,
    and compact JSON (`separators=(",", ":")`) for minimal roundtrips, latency, and bytes.
    """

    def __init__(
        self,
        api_url: Optional[str] = None,
        *,
        api_key: Optional[str] = None,
        tenant_id: Optional[str] = None,
        email: Optional[str] = None,
        config_path: Optional[Union[str, Path]] = None,
        auto_load_credentials: bool = True,
        timeout_s: float = 15.0,
        insecure: bool = False,
        keep_alive: bool = True,
    ) -> None:
        self._explicit_config_path = config_path is not None
        self.config_path = resolve_credentials_path(config_path)
        self.timeout_s = float(timeout_s)
        self.insecure = bool(insecure)
        self.keep_alive = bool(keep_alive)

        creds: Dict[str, Any] = {}
        if auto_load_credentials:
            loaded = load_credentials(self.config_path)
            if loaded and loaded.get("mode") != "local":
                saved_url = str(loaded.get("api_url") or "").rstrip("/")
                req_url = (api_url or os.environ.get("ACTOBASE_API_URL") or "").rstrip("/")
                if (self._explicit_config_path and (not req_url or not saved_url or req_url == saved_url)) or not req_url or not saved_url or req_url == saved_url:
                    creds = loaded

        resolved_url = (
            api_url
            or os.environ.get("ACTOBASE_API_URL")
            or str(creds.get("api_url") or "")
            or DEFAULT_API_URL
        ).rstrip("/")
        self.api_url = resolved_url
        self.api_key: Optional[str] = (
            api_key
            if api_key is not None
            else (os.environ.get("ACTOBASE_API_KEY") or creds.get("api_key"))
        )
        self.tenant_id: Optional[str] = (
            tenant_id
            if tenant_id is not None
            else (os.environ.get("ACTOBASE_TENANT_ID") or creds.get("tenant_id"))
        )
        self.email: Optional[str] = email if email is not None else creds.get("email")
        self.endpoint_url: Optional[str] = creds.get("endpoint_url")
        self.default_project_id: Optional[str] = creds.get("default_project_id")

        parsed = urlparse(self.api_url)
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            raise ActoClientError(f"Invalid api_url: {self.api_url!r}")
        self._scheme = parsed.scheme
        self._host = parsed.hostname
        self._port = int(parsed.port or (443 if self._scheme == "https" else 80))
        self._base_path = parsed.path.rstrip("/")
        self._conn: Optional[http.client.HTTPConnection] = None
        self._connections_opened = 0

        self.last_status: Optional[int] = None
        self.last_headers: Dict[str, str] = {}

    def _open_conn(self) -> http.client.HTTPConnection:
        if self._scheme == "https":
            import ssl

            ctx = ssl._create_unverified_context() if self.insecure else ssl.create_default_context()
            conn: http.client.HTTPConnection = http.client.HTTPSConnection(
                self._host,
                self._port,
                timeout=self.timeout_s,
                context=ctx,
            )
        else:
            conn = http.client.HTTPConnection(
                self._host,
                self._port,
                timeout=self.timeout_s,
            )
        conn.connect()
        if conn.sock is not None:
            try:
                conn.sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            except OSError:
                pass
        self._connections_opened += 1
        return conn

    def _get_conn(self) -> Tuple[http.client.HTTPConnection, bool]:
        if self.keep_alive and self._conn is not None and self._conn.sock is not None:
            return self._conn, True
        conn = self._open_conn()
        if self.keep_alive:
            self._conn = conn
        return conn, False

    def close(self) -> None:
        """Close any cached persistent HTTP/1.1 keep-alive connection."""
        if self._conn is not None:
            try:
                self._conn.close()
            except Exception:
                pass
            self._conn = None

    def __enter__(self) -> "ActoControlClient":
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self.close()

    def save_credentials(self, config_path: Optional[Union[str, Path]] = None) -> Path:
        """Persist active credentials (`api_key`, `tenant_id`, `api_url`, `endpoint_url`, `default_project_id`) with `0o600` permissions."""
        target = config_path if config_path is not None else self.config_path
        data: Dict[str, Any] = {
            "api_key": self.api_key,
            "tenant_id": self.tenant_id,
            "api_url": self.api_url,
            "endpoint_url": self.endpoint_url,
            "default_project_id": self.default_project_id,
        }
        if self.email:
            data["email"] = self.email
        return save_credentials(data, target, merge=True)

    def _request_raw(
        self,
        method: str,
        path: str,
        *,
        payload: Optional[Dict[str, Any]] = None,
        extra_headers: Optional[Mapping[str, str]] = None,
        auth: bool = True,
    ) -> Tuple[int, Dict[str, str], bytes]:
        rel_path = path if path.startswith("/") else f"/{path}"
        full_path = f"{self._base_path}{rel_path}"

        body_bytes: Optional[bytes] = None
        headers: Dict[str, str] = {"Accept": "application/json"}
        if payload is not None:
            body_bytes = json.dumps(payload, separators=(",", ":")).encode("utf-8")
            headers["Content-Type"] = "application/json"
            headers["Content-Length"] = str(len(body_bytes))
        elif method in ("POST", "PUT", "PATCH"):
            headers["Content-Length"] = "0"

        if auth and self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        if not self.keep_alive:
            headers["Connection"] = "close"
        if extra_headers:
            headers.update(extra_headers)
        _validate_http_headers(headers)

        attempt = 0
        while True:
            conn, was_reused = self._get_conn()
            try:
                conn.request(method, full_path, body=body_bytes, headers=headers)
                resp = conn.getresponse()
                raw_body = resp.read()
                resp_headers = {k.lower(): v for k, v in resp.getheaders()}
                status = int(resp.status)
                should_close = (
                    (not self.keep_alive)
                    or bool(resp.will_close)
                    or resp_headers.get("connection", "").lower() == "close"
                )
                if should_close:
                    conn.close()
                    if self._conn is conn:
                        self._conn = None
                self.last_status = status
                self.last_headers = resp_headers
                return status, resp_headers, raw_body
            except (
                http.client.RemoteDisconnected,
                http.client.BadStatusLine,
                http.client.CannotSendRequest,
                BrokenPipeError,
                ConnectionResetError,
                OSError,
            ) as exc:
                try:
                    conn.close()
                except Exception:
                    pass
                if self._conn is conn:
                    self._conn = None
                if was_reused and attempt == 0:
                    attempt += 1
                    continue
                raise ActoClientError(f"Control plane request {method} {full_path} failed: {exc}") from exc

    def _request_json(
        self,
        method: str,
        path: str,
        *,
        payload: Optional[Dict[str, Any]] = None,
        extra_headers: Optional[Mapping[str, str]] = None,
        auth: bool = True,
    ) -> Dict[str, Any]:
        status, resp_headers, raw_body = self._request_raw(
            method,
            path,
            payload=payload,
            extra_headers=extra_headers,
            auth=auth,
        )

        body_obj: Dict[str, Any]
        if not raw_body:
            body_obj = {}
        else:
            try:
                parsed = json.loads(raw_body.decode("utf-8"))
                body_obj = parsed if isinstance(parsed, dict) else {"data": parsed}
            except Exception:
                body_obj = {"raw": raw_body.decode("utf-8", errors="replace")}

        if status == 401:
            detail = str(body_obj.get("detail") or body_obj.get("error") or "unauthorized")
            raise AuthRequiredError(
                f"HTTP 401 Unauthorized on {method} {path}: {detail}",
                www_authenticate=resp_headers.get("www-authenticate"),
                recovery=body_obj.get("recovery"),
                detail=detail,
                body=body_obj,
                headers=resp_headers,
            )

        if status == 402:
            raw_pr = resp_headers.get("payment-required")
            x402_challenge = _decode_b64_json(raw_pr)
            if x402_challenge is None and "accepts" in body_obj:
                x402_challenge = {
                    "x402Version": body_obj.get("x402Version", 1),
                    "accepts": body_obj["accepts"],
                }
            stripe_url = resp_headers.get("x-stripe-checkout-url")
            if not stripe_url and isinstance(body_obj.get("stripe"), dict):
                stripe_url = body_obj["stripe"].get("checkout_url")
            err_code = str(body_obj.get("error") or "payment_required")
            detail = str(body_obj.get("detail") or err_code)
            raise PaymentRequiredError(
                f"HTTP 402 Payment Required on {method} {path}: {detail}",
                x402_challenge=x402_challenge,
                stripe_checkout_url=stripe_url,
                payment_required_header=raw_pr,
                body=body_obj,
                headers=resp_headers,
            )

        if status >= 400:
            err_msg = str(body_obj.get("detail") or body_obj.get("error") or body_obj.get("raw") or f"HTTP {status}")
            raise ActoClientError(
                f"{method} {path} failed ({status}): {err_msg}",
                status_code=status,
                body=body_obj,
                headers=resp_headers,
            )

        receipt = _decode_b64_json(resp_headers.get("x-payment-response"))
        if receipt is not None and "payment_receipt" not in body_obj:
            body_obj["payment_receipt"] = receipt

        return body_obj

    def signup(
        self,
        instant: Optional[bool] = None,
        email: Optional[str] = None,
        tier: str = "starter",
        *,
        org_name: Optional[str] = None,
        project_name: Optional[str] = None,
        region: Optional[str] = None,
        save: bool = False,
    ) -> Dict[str, Any]:
        """1-call instant or email signup (`POST /v1/signup`)."""
        effective_instant = (email is None) if instant is None else bool(instant)
        payload: Dict[str, Any] = {
            "instant": effective_instant,
            "plan_tier": tier,
        }
        if email is not None:
            payload["email"] = email
        if org_name is not None:
            payload["org_name"] = org_name
        if project_name is not None:
            payload["project_name"] = project_name
        if region is not None:
            payload["region"] = region

        res = self._request_json("POST", "/v1/signup", payload=payload, auth=False)
        if res.get("api_key"):
            self.api_key = str(res["api_key"])
        if res.get("tenant_id"):
            self.tenant_id = str(res["tenant_id"])
        ep = res.get("endpoint") or res.get("endpoint_url")
        if ep:
            self.endpoint_url = str(ep)
        if res.get("project_id"):
            self.default_project_id = str(res["project_id"])
        if email:
            self.email = email
        if save:
            self.save_credentials()
        return res

    def verify_auth(self) -> Dict[str, Any]:
        """Verify current bearer API key and return tenant metadata (`GET /v1/auth/verify`)."""
        res = self._request_json("GET", "/v1/auth/verify")
        if res.get("tenant_id"):
            self.tenant_id = str(res["tenant_id"])
        if res.get("endpoint_url"):
            self.endpoint_url = str(res["endpoint_url"])
        return res

    def get_tenant(self, tenant_id: Optional[str] = None) -> Dict[str, Any]:
        """Fetch tenant metadata (`GET /v1/tenants/{tenant_id}`)."""
        tid = tenant_id or self.tenant_id
        if not tid:
            auth_info = self.verify_auth()
            tid = str(auth_info.get("tenant_id") or "")
        if not tid:
            raise ActoClientError("Unable to determine tenant_id for tenant lookup.")
        res = self._request_json("GET", f"/v1/tenants/{quote(tid, safe='')}")
        tenant_obj = res.get("tenant")
        if isinstance(tenant_obj, dict) and tenant_obj.get("email"):
            self.email = str(tenant_obj["email"])
        return res

    def create_project(
        self,
        name: str,
        region: str = "eu-central",
        *,
        schema: Optional[Union[Schema, Dict[str, Any], str, Path]] = None,
    ) -> Dict[str, Any]:
        """Create a new project under the authenticated tenant (`POST /v1/projects`)."""
        payload: Dict[str, Any] = {"name": name, "region": region}
        if schema is not None:
            payload["schema"] = _coerce_schema_dict(schema)
        return self._request_json("POST", "/v1/projects", payload=payload)

    def list_projects(self) -> Dict[str, Any]:
        """List all projects owned by the authenticated tenant (`GET /v1/projects`)."""
        return self._request_json("GET", "/v1/projects")

    def bootstrap_project(
        self,
        project_id: str,
        schema_json: Optional[Union[Schema, Dict[str, Any], str, Path]] = None,
        seed_sql: Optional[Union[str, Dict[str, Any]]] = None,
        query_sql: Optional[str] = None,
        *,
        name: Optional[str] = None,
        region: Optional[str] = None,
        seed_rows: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """1-call atomic project upsert, schema deployment, optional seed, and initial SQL query (`POST /v1/projects/{id}/bootstrap`)."""
        payload: Dict[str, Any] = {}
        if name is not None:
            payload["name"] = name
        if region is not None:
            payload["region"] = region
        if schema_json is not None:
            payload["schema"] = _coerce_schema_dict(schema_json)
        if seed_rows is not None:
            payload["seed_rows"] = seed_rows
        if seed_sql is not None:
            if isinstance(seed_sql, dict):
                payload["seed_rows"] = seed_sql
            elif isinstance(seed_sql, str):
                stripped = seed_sql.strip()
                if stripped.startswith("{"):
                    try:
                        parsed_seed = json.loads(stripped)
                        if isinstance(parsed_seed, dict):
                            payload["seed_rows"] = parsed_seed
                        else:
                            payload["seed_sql"] = seed_sql
                    except json.JSONDecodeError:
                        payload["seed_sql"] = seed_sql
                else:
                    payload["seed_sql"] = seed_sql
        if query_sql is not None:
            payload["initial_query"] = query_sql

        safe_pid = quote(project_id, safe="")
        return self._request_json("POST", f"/v1/projects/{safe_pid}/bootstrap", payload=payload)

    def delete_project(self, project_id: str) -> Dict[str, Any]:
        """Delete a tenant project (`DELETE /v1/projects/{id}`)."""
        safe_pid = quote(project_id, safe="")
        return self._request_json("DELETE", f"/v1/projects/{safe_pid}")

    def rotate_key(
        self,
        *,
        tenant_id: Optional[str] = None,
        save: bool = False,
    ) -> Dict[str, Any]:
        """Rotate the active tenant API key (`POST /v1/keys/rotate`, with `/v1/tenants/{id}/keys/rotate` fallback on 404)."""
        try:
            res = self._request_json("POST", "/v1/keys/rotate", payload={})
        except ActoClientError as exc:
            if exc.status_code != 404:
                raise
            tid = tenant_id or self.tenant_id
            if not tid:
                auth_info = self.verify_auth()
                tid = str(auth_info.get("tenant_id") or "")
            if not tid:
                raise ActoClientError("Unable to determine tenant_id for key rotation.") from exc
            res = self._request_json("POST", f"/v1/tenants/{quote(tid, safe='')}/keys/rotate", payload={})

        if res.get("api_key"):
            self.api_key = str(res["api_key"])
        if res.get("tenant_id"):
            self.tenant_id = str(res["tenant_id"])
        if res.get("endpoint_url"):
            self.endpoint_url = str(res["endpoint_url"])
        if save:
            self.save_credentials()
        return res

    def create_checkout(
        self,
        plan: str = "starter",
        *,
        email: Optional[str] = None,
        org_name: Optional[str] = None,
        success_url: Optional[str] = None,
        cancel_url: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Create a Stripe Checkout session for a plan upgrade (`POST /v1/billing/checkout`)."""
        resolved_email = email or self.email
        resolved_org = org_name
        if not resolved_email and self.api_key:
            try:
                t_info = self.get_tenant()
                t_rec = t_info.get("tenant")
                if isinstance(t_rec, dict):
                    if t_rec.get("email"):
                        resolved_email = str(t_rec["email"])
                    if not resolved_org and t_rec.get("org_name"):
                        resolved_org = str(t_rec["org_name"])
            except ActoClientError as exc:
                if exc.status_code != 404:
                    raise

        payload: Dict[str, Any] = {"plan_tier": plan}
        if resolved_email:
            payload["email"] = resolved_email
        if resolved_org:
            payload["org_name"] = resolved_org
        if success_url:
            payload["success_url"] = success_url
        if cancel_url:
            payload["cancel_url"] = cancel_url
        return self._request_json("POST", "/v1/billing/checkout", payload=payload)

    def billing_portal(
        self,
        *,
        tenant_id: Optional[str] = None,
        stripe_customer_id: Optional[str] = None,
        return_url: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Create a Stripe Billing Portal session (`POST /v1/billing/portal`)."""
        payload: Dict[str, Any] = {}
        tid = tenant_id or self.tenant_id
        if tid:
            payload["tenant_id"] = tid
        if stripe_customer_id:
            payload["stripe_customer_id"] = stripe_customer_id
        if return_url:
            payload["return_url"] = return_url
        return self._request_json("POST", "/v1/billing/portal", payload=payload)

    def settle_x402(
        self,
        path: str,
        payment_header: str,
        method: str = "POST",
        payload: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Retry an HTTP 402 resource in 1 roundtrip with a signed `X-PAYMENT` proof header."""
        return self._request_json(
            method.upper(),
            path,
            payload=payload,
            extra_headers={"X-PAYMENT": payment_header},
        )

    def metered_query(
        self,
        sql: str = "SELECT 1 AS ok;",
        *,
        schema: Optional[Union[Schema, Dict[str, Any], str, Path]] = None,
        payment_header: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Execute a metered query (`POST /v1/metered/query`), raising `PaymentRequiredError` on HTTP 402."""
        payload: Dict[str, Any] = {"sql": sql}
        if schema is not None:
            payload["schema"] = _coerce_schema_dict(schema)
        if payment_header:
            return self.settle_x402("/v1/metered/query", payment_header, method="POST", payload=payload)
        return self._request_json("POST", "/v1/metered/query", payload=payload)


class ActoCloudClient:
    """Public HTTP/3 + ACTOWIRE v1 client speaking the Actobase Cloud API surface.

    Implements the same high-level interface (`ping`, `create_schema`, `ingest_columns`,
    `ingest_wire`, `query`) as `LocalDevShim`, enabling zero-change local-to-cloud promotion.
    """

    def __init__(
        self,
        endpoint: str = DEFAULT_API_URL,
        *,
        api_key: Optional[str] = None,
        transport: str = "auto",  # auto | h3-curl | https
        timeout_s: float = 30.0,
        insecure: bool = False,
    ) -> None:
        self.endpoint = endpoint.rstrip("/")
        self.api_key = api_key
        self.transport = transport
        self.timeout_s = float(timeout_s)
        self.insecure = bool(insecure)
        self.schema: Optional[Schema] = None
        import shutil

        self._curl_bin = shutil.which("curl")
        self._curl_has_h3 = self._detect_curl_h3()

    def _detect_curl_h3(self) -> bool:
        if not self._curl_bin:
            return False
        import subprocess

        try:
            proc = subprocess.run(
                [self._curl_bin, "--version"],
                capture_output=True,
                text=True,
                timeout=3.0,
                check=False,
            )
            return "HTTP3" in proc.stdout or "nghttp3" in proc.stdout
        except Exception:
            return False

    def _use_h3_curl(self) -> bool:
        scheme = urlparse(self.endpoint).scheme.lower()
        if scheme != "https":
            return False
        if self.transport == "h3-curl":
            if not self._curl_has_h3:
                raise ActoClientError(
                    "HTTP/3 requested (`transport='h3-curl'`) but system `curl` lacks HTTP3/nghttp3 support."
                )
            return True
        if self.transport == "https":
            return False
        return self._curl_has_h3

    def _request(
        self,
        method: str,
        path: str,
        *,
        body: bytes = b"",
        content_type: Optional[str] = None,
        accept: Optional[str] = None,
    ) -> tuple[int, bytes, str]:
        url = f"{self.endpoint}{path}"
        headers: Dict[str, str] = {}
        if content_type:
            headers["Content-Type"] = content_type
        if accept:
            headers["Accept"] = accept
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"

        _validate_http_headers(headers)
        if self._use_h3_curl():
            try:
                return self._request_h3_curl(method, url, body=body, headers=headers)
            except ActoClientError:
                if self.transport == "h3-curl":
                    raise
                return self._request_urllib(method, url, body=body, headers=headers)
        return self._request_urllib(method, url, body=body, headers=headers)

    def _request_h3_curl(
        self,
        method: str,
        url: str,
        *,
        body: bytes,
        headers: Mapping[str, str],
    ) -> tuple[int, bytes, str]:
        import subprocess
        import tempfile

        _validate_http_headers(headers)
        assert self._curl_bin is not None
        with tempfile.TemporaryDirectory(prefix="actobase_h3_") as td:
            req_path = Path(td) / "req.bin"
            resp_path = Path(td) / "resp.bin"
            cfg_path = Path(td) / "curl.cfg"
            cmd = [
                self._curl_bin,
                "--silent",
                "--show-error",
                "--http3-only",
                "--max-time",
                str(self.timeout_s),
                "-X",
                method,
                "-o",
                str(resp_path),
                "-w",
                "%{http_code}\t%{http_version}",
            ]
            if self.insecure:
                cmd.append("-k")
            cfg_lines = []
            for k, v in headers.items():
                escaped = f"{k}: {v}".replace("\\", "\\\\").replace('"', '\\"')
                cfg_lines.append(f'header = "{escaped}"')
            if body:
                req_path.write_bytes(body)
                escaped_req = str(req_path).replace("\\", "\\\\").replace('"', '\\"')
                cfg_lines.append(f'data-binary = "@{escaped_req}"')
            open_flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
            fd = os.open(str(cfg_path), open_flags, 0o600)
            with os.fdopen(fd, "wb") as fh:
                try:
                    os.fchmod(fh.fileno(), 0o600)
                except OSError:
                    pass
                fh.write(("\n".join(cfg_lines) + "\n").encode("utf-8"))
                fh.flush()
            os.chmod(cfg_path, 0o600)
            cmd.extend(["-K", str(cfg_path), url])
            proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
            if proc.returncode != 0:
                raise ActoClientError(f"curl HTTP/3 error ({proc.returncode}): {proc.stderr.strip()}")
            parts = proc.stdout.strip().split("\t")
            status = int(parts[0]) if parts and parts[0].isdigit() else 0
            proto = f"h{parts[1]}" if len(parts) > 1 else "h3"
            data = resp_path.read_bytes() if resp_path.exists() else b""
            return status, data, proto

    def _request_urllib(
        self,
        method: str,
        url: str,
        *,
        body: bytes,
        headers: Mapping[str, str],
    ) -> tuple[int, bytes, str]:
        import ssl
        import urllib.error
        import urllib.request

        _validate_http_headers(headers)
        req = urllib.request.Request(
            url,
            data=body if method != "GET" else None,
            headers=dict(headers),
            method=method,
        )
        ctx = ssl._create_unverified_context() if (self.insecure and url.lower().startswith("https://")) else None
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_s, context=ctx) as resp:
                return int(resp.status), resp.read(), "https" if url.lower().startswith("https://") else "http"
        except urllib.error.HTTPError as e:
            return int(e.code), e.read(), "https" if url.lower().startswith("https://") else "http"
        except urllib.error.URLError as e:
            raise ActoClientError(f"Connection failed to {url}: {e.reason}") from e

    def ping(self) -> Dict[str, Any]:
        status, data, proto = self._request("GET", "/ping")
        if status != 200:
            raise ActoClientError(f"GET /ping failed ({status}): {data.decode('utf-8', 'replace')}", status_code=status)
        out = json.loads(data.decode("utf-8"))
        out.setdefault("client_protocol", proto)
        return out

    def create_schema(self, schema: Union["Schema", Dict[str, Any], str]) -> Dict[str, Any]:
        from .schema import Schema

        if isinstance(schema, Schema):
            self.schema = schema
            payload = schema.to_json(indent=0).encode("utf-8")
        elif isinstance(schema, str):
            self.schema = Schema.from_json(schema)
            payload = schema.encode("utf-8")
        else:
            self.schema = Schema.from_dict(schema)
            payload = json.dumps(schema).encode("utf-8")

        status, data, proto = self._request(
            "POST",
            "/v1/schema",
            body=payload,
            content_type="application/json",
        )
        if status == 401:
            raise AuthRequiredError(f"HTTP 401 Unauthorized on POST /v1/schema: {data.decode('utf-8', 'replace')}")
        if status != 200:
            raise ActoClientError(f"POST /v1/schema failed ({status}): {data.decode('utf-8', 'replace')}", status_code=status)
        out = json.loads(data.decode("utf-8"))
        out.setdefault("client_protocol", proto)
        return out

    def ingest_wire(
        self,
        table_name: str,
        frame: bytes,
        *,
        mode: Optional[str] = None,
        content_type: str = "application/x-actowire",
    ) -> Dict[str, Any]:
        safe_table = quote(table_name, safe="")
        path = f"/v1/ingest/{safe_table}"
        if mode:
            path = f"{path}?mode={quote(mode, safe='')}"
        status, data, proto = self._request(
            "POST",
            path,
            body=frame,
            content_type=content_type,
        )
        if status == 401:
            raise AuthRequiredError(f"HTTP 401 Unauthorized on POST {path}: {data.decode('utf-8', 'replace')}")
        if status != 200:
            raise ActoClientError(
                f"POST {path} failed ({status}): {data.decode('utf-8', 'replace')}",
                status_code=status,
            )
        out = json.loads(data.decode("utf-8"))
        out.setdefault("client_protocol", proto)
        return out

    def ingest_columns(
        self,
        table: Union[str, Table],
        columns_data: Mapping[str, Any],
        *,
        dicts: Optional[Mapping[str, Any]] = None,
        valid_masks: Optional[Mapping[str, "np.ndarray"]] = None,
        mode: Optional[str] = None,
        content_type: str = "application/x-actowire",
    ) -> Dict[str, Any]:
        from .wire import encode_columnar

        if isinstance(table, str):
            if self.schema is None:
                raise ActoClientError("Call create_schema() before ingest_columns(table_name, ...).")
            tbl = self.schema.get_table(table)
        else:
            tbl = table
        frame = encode_columnar(
            columns_data,
            tbl,
            dicts=dicts,
            valid_masks=valid_masks,
            include_col_names=True,
        )
        return self.ingest_wire(tbl.name, frame, mode=mode, content_type=content_type)

    def query(
        self,
        sql: str,
        flags: int = 0,
        *,
        content_type: str = "application/x-actowire-query",
    ) -> Dict[str, Any]:
        t0 = time.perf_counter()
        _ = flags
        status, data, proto = self._request(
            "POST",
            "/v1/query",
            body=sql.encode("utf-8"),
            content_type=content_type,
            accept="application/vnd.actobase.wire, application/x-actowire, application/json",
        )
        wall_ms = (time.perf_counter() - t0) * 1000.0
        if status == 401:
            raise AuthRequiredError(f"HTTP 401 Unauthorized on POST /v1/query: {data.decode('utf-8', 'replace')}")
        if status != 200:
            raise ActoClientError(f"POST /v1/query failed ({status}): {data.decode('utf-8', 'replace')}", status_code=status)
        if data[:4] == b"ACW1":
            from .wire import decode_columnar

            batch = decode_columnar(data, copy=False)
            meta = batch.query_meta
            return {
                "status": "ok",
                "protocol": proto,
                "wire_bytes": len(data),
                "n_rows": meta.result_n_rows if meta else batch.n_rows,
                "total_groups": meta.total_groups if meta else batch.n_rows,
                "checksum_f64": meta.checksum_f64 if meta else 0.0,
                "checksum_i64": meta.checksum_i64 if meta else 0,
                "exec_ms": meta.exec_ms if meta else 0.0,
                "compile_ms": meta.compile_ms if meta else 0.0,
                "cache_hit": meta.cache_hit if meta else False,
                "wall_ms": round(wall_ms, 4),
                "batch": batch,
            }
        out = json.loads(data.decode("utf-8"))
        out.setdefault("protocol", proto)
        out.setdefault("wall_ms", round(wall_ms, 4))
        return out
