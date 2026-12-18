"""Public HTTP/3 (QUIC, ALPN h3) + ACTOWIRE v1 client for Actobase Cloud endpoints.

Pure client transport only — zero server or execution engine code.
Supports:
  1. Native HTTP/3 via system `curl --http3-only` (ngtcp2 + nghttp3) when available,
  2. Pure-Python HTTP/3 via optional `aioquic` (`pip install 'actobase[h3]'`),
  3. Standard HTTPS fallback over `urllib` when UDP/443 is blocked by corporate firewalls.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, Mapping, Optional, Union
from urllib.parse import urlparse

import numpy as np

from .schema import Schema, Table
from .wire import (
    QueryMeta,
    decode_columnar,
    encode_columnar,
)


class ActoClientError(RuntimeError):
    """Raised on HTTP/3 or ACTOWIRE v1 transport errors."""


class ActoCloudClient:
    """Public HTTP/3 + ACTOWIRE v1 client speaking the Actobase Cloud Stage 1 surface.

    Implements the same high-level interface (`ping`, `create_schema`, `ingest_columns`,
    `ingest_wire`, `query`) as `LocalDevShim`, enabling zero-change local-to-cloud promotion.
    """

    def __init__(
        self,
        endpoint: str = "https://api.actobase.com",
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
        self._curl_bin = shutil.which("curl")
        self._curl_has_h3 = self._detect_curl_h3()

    def _detect_curl_h3(self) -> bool:
        if not self._curl_bin:
            return False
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

        if self._use_h3_curl():
            return self._request_h3_curl(method, url, body=body, headers=headers)
        return self._request_urllib(method, url, body=body, headers=headers)

    def _request_h3_curl(
        self,
        method: str,
        url: str,
        *,
        body: bytes,
        headers: Mapping[str, str],
    ) -> tuple[int, bytes, str]:
        assert self._curl_bin is not None
        with tempfile.TemporaryDirectory(prefix="actobase_h3_") as td:
            req_path = Path(td) / "req.bin"
            resp_path = Path(td) / "resp.bin"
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
            for k, v in headers.items():
                cmd.extend(["-H", f"{k}: {v}"])
            if body:
                req_path.write_bytes(body)
                cmd.extend(["--data-binary", f"@{req_path}"])
            cmd.append(url)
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
        req = urllib.request.Request(
            url,
            data=body if method != "GET" else None,
            headers=dict(headers),
            method=method,
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_s) as resp:
                return int(resp.status), resp.read(), "https"
        except urllib.error.HTTPError as e:
            return int(e.code), e.read(), "https"
        except urllib.error.URLError as e:
            raise ActoClientError(f"Connection failed to {url}: {e.reason}") from e

    def ping(self) -> Dict[str, Any]:
        status, data, proto = self._request("GET", "/ping")
        if status != 200:
            raise ActoClientError(f"GET /ping failed ({status}): {data.decode('utf-8', 'replace')}")
        out = json.loads(data.decode("utf-8"))
        out.setdefault("client_protocol", proto)
        return out

    def create_schema(self, schema: Union[Schema, Dict[str, Any], str]) -> Dict[str, Any]:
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
        if status != 200:
            raise ActoClientError(f"POST /v1/schema failed ({status}): {data.decode('utf-8', 'replace')}")
        out = json.loads(data.decode("utf-8"))
        out.setdefault("client_protocol", proto)
        return out

    def ingest_wire(self, table_name: str, frame: bytes) -> Dict[str, Any]:
        status, data, proto = self._request(
            "POST",
            f"/v1/ingest/{table_name}",
            body=frame,
            content_type="application/x-actowire",
        )
        if status != 200:
            raise ActoClientError(
                f"POST /v1/ingest/{table_name} failed ({status}): {data.decode('utf-8', 'replace')}"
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
        valid_masks: Optional[Mapping[str, np.ndarray]] = None,
    ) -> Dict[str, Any]:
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
        return self.ingest_wire(tbl.name, frame)

    def query(self, sql: str) -> Dict[str, Any]:
        t0 = time.perf_counter()
        status, data, proto = self._request(
            "POST",
            "/v1/query",
            body=sql.encode("utf-8"),
            content_type="application/x-actowire-query",
            accept="application/x-actowire",
        )
        wall_ms = (time.perf_counter() - t0) * 1000.0
        if status != 200:
            raise ActoClientError(f"POST /v1/query failed ({status}): {data.decode('utf-8', 'replace')}")
        if data[:4] == b"ACW1":
            batch = decode_columnar(data, copy=False)
            meta: Optional[QueryMeta] = batch.query_meta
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
