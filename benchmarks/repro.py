#!/usr/bin/env python3
"""Actobase Public Black-Box Benchmark & SQL Parity Harness.

Reproducible, zero-lock-in benchmark driver speaking strictly public SQL and the
open `ACTOWIRE v1` binary protocol (`spec/ACTOWIRE_V1.md`) over HTTP/3 (`ALPN h3`)
or HTTPS — plus an instant `--local-smoke` mode against `LocalDevShim` so anyone
cloning this repository can verify dataset generation, wire framing, and SQL
parity in under one second with zero external setup.

Usage:
  # 1) Instant zero-setup local verification (LocalDevShim + ACTOWIRE v1 + SQL parity):
  python3 benchmarks/repro.py --local-smoke

  # 2) Against Actobase Cloud or a local HTTP/3 endpoint:
  python3 benchmarks/repro.py --url https://api.actobase.com --api-key "$ACTOBASE_API_KEY" --verify-parity

  # 3) Against a SHA256-verified local Actobase runner binary:
  python3 benchmarks/repro.py --binary ./actobase-bench-runner --binary-sha256 "<sha256>" --verify-duckdb

  # 4) Custom SQL suite (e.g., ClickBench queries):
  python3 benchmarks/repro.py --suite custom-sql --sql-file queries.sql --url https://127.0.0.1:4433 --insecure
"""

from __future__ import annotations

import argparse
import array
import hashlib
import json
import os
import shutil
import signal
import socket
import sqlite3
import statistics
import struct
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

try:
    import numpy as np  # type: ignore[import-not-found]

    _HAS_NUMPY = True
except ImportError:
    np = None  # type: ignore[assignment]
    _HAS_NUMPY = False

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
PKG_DIR = REPO_ROOT / "packages"

# ---------------------------------------------------------------------------
# Public ACTOWIRE v1 Framing Codec (spec/ACTOWIRE_V1.md)
# ---------------------------------------------------------------------------
ACTOWIRE_MAGIC = b"ACW1"
ACTOWIRE_VERSION = 1
FLAG_HAS_COL_NAMES = 0x04
FLAG_HAS_QUERY_META = 0x08

DTYPE_I32 = 0
DTYPE_I64 = 1
DTYPE_U32 = 2
DTYPE_U64 = 3
DTYPE_F64 = 4
DTYPE_BOOL = 5
DTYPE_DATE32 = 6
DTYPE_DICT_STR = 7

DTYPE_NAME_TO_TAG: Dict[str, int] = {
    "i32": DTYPE_I32,
    "i64": DTYPE_I64,
    "u32": DTYPE_U32,
    "u64": DTYPE_U64,
    "f64": DTYPE_F64,
    "bool": DTYPE_BOOL,
    "date32": DTYPE_DATE32,
    "dict_str": DTYPE_DICT_STR,
}
TAG_TO_STRUCT_FMT: Dict[int, str] = {
    DTYPE_I32: "i",
    DTYPE_I64: "q",
    DTYPE_U32: "I",
    DTYPE_U64: "Q",
    DTYPE_F64: "d",
    DTYPE_BOOL: "B",
    DTYPE_DATE32: "i",
    DTYPE_DICT_STR: "I",
}
TAG_WIDTH: Dict[int, int] = {
    DTYPE_I32: 4,
    DTYPE_I64: 8,
    DTYPE_U32: 4,
    DTYPE_U64: 8,
    DTYPE_F64: 8,
    DTYPE_BOOL: 1,
    DTYPE_DATE32: 4,
    DTYPE_DICT_STR: 4,
}


def _align64(n: int) -> int:
    return (n + 63) & ~63


def _compute_schema_hash(table_name: str, col_specs: Sequence[Tuple[str, str]]) -> int:
    h = hashlib.blake2b(digest_size=8)
    h.update(f"T:{table_name}:".encode("utf-8"))
    for name, dt in col_specs:
        h.update(f"{name}:{dt}:0;".encode("utf-8"))
    return struct.unpack("<Q", h.digest())[0]


def _pack_column_raw(tag: int, values: Any) -> bytes:
    if _HAS_NUMPY and isinstance(values, np.ndarray):
        np_map = {
            DTYPE_I32: "<i4",
            DTYPE_I64: "<i8",
            DTYPE_U32: "<u4",
            DTYPE_U64: "<u8",
            DTYPE_F64: "<f8",
            DTYPE_BOOL: "u1",
            DTYPE_DATE32: "<i4",
            DTYPE_DICT_STR: "<u4",
        }
        return np.ascontiguousarray(values, dtype=np.dtype(np_map[tag])).tobytes()
    fmt = TAG_TO_STRUCT_FMT[tag]
    n = len(values)
    return struct.pack(f"<{n}{fmt}", *values) if n else b""


def _unpack_column_list(tag: int, buf: bytes, offset: int, n_rows: int) -> List[Any]:
    if n_rows == 0:
        return []
    if _HAS_NUMPY:
        np_map = {
            DTYPE_I32: "<i4",
            DTYPE_I64: "<i8",
            DTYPE_U32: "<u4",
            DTYPE_U64: "<u8",
            DTYPE_F64: "<f8",
            DTYPE_BOOL: "u1",
            DTYPE_DATE32: "<i4",
            DTYPE_DICT_STR: "<u4",
        }
        return np.frombuffer(buf, dtype=np.dtype(np_map[tag]), count=n_rows, offset=offset).tolist()
    fmt = TAG_TO_STRUCT_FMT[tag]
    return list(struct.unpack_from(f"<{n_rows}{fmt}", buf, offset))


def encode_actowire_columnar(
    table_name: str,
    col_specs: Sequence[Tuple[str, str]],
    columns_data: Dict[str, Any],
    dicts: Optional[Dict[str, List[str]]] = None,
) -> bytes:
    """Encode columnar arrays into a 64-byte-aligned ACTOWIRE v1 frame."""
    dicts = dicts or {}
    n_cols = len(col_specs)
    first_col = next(iter(columns_data.values())) if columns_data else []
    n_rows = int(len(first_col))
    sig_hash = _compute_schema_hash(table_name, col_specs)

    name_blobs = [n.encode("utf-8") for n, _ in col_specs]
    meta_entries: List[bytes] = []
    payload_chunks: List[bytes] = []

    for (cname, ctype), nbytes in zip(col_specs, name_blobs):
        tag = DTYPE_NAME_TO_TAG[ctype]
        raw = _pack_column_raw(tag, columns_data[cname])
        dict_len = 0
        dict_blob = b""
        if tag == DTYPE_DICT_STR:
            vocab = dicts[cname]
            dict_len = len(vocab)
            enc_strs = [s.encode("utf-8") for s in vocab]
            offs = [0]
            for eb in enc_strs:
                offs.append(offs[-1] + len(eb))
            off_bytes = struct.pack(f"<{len(offs)}I", *offs)
            dict_blob = off_bytes + b"".join(enc_strs)
        meta_entries.append(struct.pack("<BBHIQ", tag, 0, len(nbytes), dict_len, len(raw)))
        payload_chunks.append(raw + b"\x00" * (_align64(len(raw)) - len(raw)))
        if dict_len > 0:
            payload_chunks.append(dict_blob + b"\x00" * (_align64(len(dict_blob)) - len(dict_blob)))

    header = struct.pack(
        "<4sBBHQQII",
        ACTOWIRE_MAGIC,
        ACTOWIRE_VERSION,
        FLAG_HAS_COL_NAMES,
        0,
        sig_hash,
        n_rows,
        n_cols,
        0,
    )
    prefix = header + b"".join(meta_entries) + b"".join(name_blobs)
    pad_prefix = b"\x00" * (_align64(len(prefix)) - len(prefix))
    return prefix + pad_prefix + b"".join(payload_chunks)


def decode_actowire_columnar(frame: bytes) -> Dict[str, Any]:
    """Decode an ACTOWIRE v1 columnar response frame and optional QueryMeta."""
    if len(frame) < 32 or frame[:4] != ACTOWIRE_MAGIC:
        raise ValueError("Invalid ACTOWIRE v1 frame magic")
    _magic, ver, flags, _res, _sh, n_rows, n_cols, meta_len = struct.unpack_from("<4sBBHQQII", frame, 0)
    if ver != ACTOWIRE_VERSION:
        raise ValueError(f"Unsupported ACTOWIRE version: {ver}")

    pos = 32
    metas = []
    for _ in range(n_cols):
        metas.append(struct.unpack_from("<BBHIQ", frame, pos))
        pos += 16

    col_names: List[str] = []
    if flags & FLAG_HAS_COL_NAMES:
        for _tag, _cf, name_len, _dl, _bl in metas:
            col_names.append(frame[pos : pos + name_len].decode("utf-8"))
            pos += name_len
    else:
        col_names = [f"c{i}" for i in range(n_cols)]

    query_meta: Optional[Dict[str, Any]] = None
    if (flags & FLAG_HAS_QUERY_META) and meta_len >= 64:
        tg, nr, c_f64, c_i64, ex_ms, w_ms, cp_ms, ch, st = struct.unpack_from("<QQdqdddBB6x", frame, pos)
        query_meta = {
            "total_groups": int(tg),
            "result_n_rows": int(nr),
            "checksum_f64": float(c_f64),
            "checksum_i64": int(c_i64),
            "exec_ms": float(ex_ms),
            "wall_ms": float(w_ms),
            "compile_ms": float(cp_ms),
            "cache_hit": bool(ch),
            "status": int(st),
        }
        pos += meta_len

    pos = _align64(pos)
    columns: Dict[str, List[Any]] = {}
    for cname, (tag, cflags, _nl, dict_len, byte_len) in zip(col_names, metas):
        vals = _unpack_column_list(tag, frame, pos, n_rows)
        pos += _align64(byte_len)
        if tag == DTYPE_DICT_STR and dict_len > 0:
            offs = struct.unpack_from(f"<{dict_len + 1}I", frame, pos)
            str_base = pos + (dict_len + 1) * 4
            vocab = [
                frame[str_base + offs[i] : str_base + offs[i + 1]].decode("utf-8")
                for i in range(dict_len)
            ]
            total_dict_bytes = (dict_len + 1) * 4 + offs[dict_len]
            pos += _align64(total_dict_bytes)
            columns[cname] = [vocab[int(code)] if int(code) < len(vocab) else "" for code in vals]
        else:
            columns[cname] = vals
        if cflags & 0x01:
            vm_bytes = (n_rows + 7) // 8
            pos += _align64(vm_bytes)

    return {
        "n_rows": int(n_rows),
        "n_cols": int(n_cols),
        "col_names": col_names,
        "columns": columns,
        "query_meta": query_meta,
    }


# ---------------------------------------------------------------------------
# Pure-Python Deterministic PCG64 Fallback (when NumPy is absent)
# ---------------------------------------------------------------------------
class _StdlibPCG64:
    """Deterministic 128-bit PCG64-XSL-RR generator requiring zero third-party packages."""

    _MASK128 = (1 << 128) - 1
    _MASK64 = (1 << 64) - 1
    _MULT = 0x2360ED051FC65DA44385DF649FCCF645

    def __init__(self, seed: int) -> None:
        self._inc = ((seed << 1) | 1) & self._MASK128
        self._state = 0
        self.next_u64()
        self._state = (self._state + seed) & self._MASK128
        self.next_u64()

    def next_u64(self) -> int:
        self._state = (self._state * self._MULT + self._inc) & self._MASK128
        x = ((self._state >> 64) ^ self._state) & self._MASK64
        rot = self._state >> 122
        return ((x >> rot) | (x << ((-rot) & 63))) & self._MASK64

    def randint(self, lo: int, hi_excl: int) -> int:
        return lo + (self.next_u64() % (hi_excl - lo))

    def uniform(self, lo: float, hi: float) -> float:
        u = (self.next_u64() >> 11) * (1.0 / (1 << 53))
        return lo + (hi - lo) * u


# ---------------------------------------------------------------------------
# Deterministic Analytical Benchmark Dataset & Queries
# ---------------------------------------------------------------------------
REGIONS = [
    "us-east",
    "us-west",
    "eu-central",
    "ap-south",
    "sa-east",
    "me-central",
    "af-south",
    "ap-northeast",
]

BENCHMARK_QUERIES: List[Tuple[str, str]] = [
    (
        "Q1_region_rollup",
        "SELECT region, SUM(amount) AS total_amt FROM Events GROUP BY region ORDER BY total_amt DESC LIMIT 8",
    ),
    (
        "Q2_tier_rollup",
        "SELECT tier, SUM(amount) AS total_amt, AVG(score) AS avg_score FROM Events GROUP BY tier ORDER BY tier ASC",
    ),
    (
        "Q3_filtered_agg",
        "SELECT COUNT(*) AS cnt, SUM(amount) AS total_amt FROM Events WHERE amount >= 25000 AND tier <= 8",
    ),
    (
        "Q4_topk_region_tier",
        "SELECT region, tier, SUM(amount) AS total_amt FROM Events WHERE score >= 50.0 GROUP BY region, tier ORDER BY total_amt DESC, region ASC, tier ASC LIMIT 10",
    ),
    (
        "Q5_high_card_acct",
        "SELECT acct, SUM(amount) AS total_amt FROM Events GROUP BY acct ORDER BY total_amt DESC, acct ASC LIMIT 20",
    ),
]


def generate_analytical_dataset(
    n_rows: int = 20_000,
    seed: int = 20261218,
) -> Tuple[Dict[str, Any], Dict[str, Any], Dict[str, List[str]], str, str]:
    """Generate a reproducible PCG64 benchmark dataset with SHA256 fingerprint."""
    if _HAS_NUMPY:
        rng = np.random.Generator(np.random.PCG64(seed))
        region_codes: Any = rng.integers(0, len(REGIONS), size=n_rows, dtype=np.uint32)
        tier_vals: Any = rng.integers(1, 17, size=n_rows, dtype=np.int64)
        acct_vals: Any = rng.integers(1, 1001, size=n_rows, dtype=np.int64)
        amount_vals: Any = rng.integers(10, 50_000, size=n_rows, dtype=np.int64)
        score_vals: Any = np.round(rng.uniform(0.0, 100.0, size=n_rows), 4).astype(np.float64)
        h = hashlib.sha256()
        for arr in (region_codes, tier_vals, acct_vals, amount_vals, score_vals):
            h.update(arr.tobytes())
        gen_name = "numpy.PCG64"
    else:
        rng_py = _StdlibPCG64(seed)
        region_codes = array.array("I", (rng_py.randint(0, len(REGIONS)) for _ in range(n_rows)))
        tier_vals = array.array("q", (rng_py.randint(1, 17) for _ in range(n_rows)))
        acct_vals = array.array("q", (rng_py.randint(1, 1001) for _ in range(n_rows)))
        amount_vals = array.array("q", (rng_py.randint(10, 50_000) for _ in range(n_rows)))
        score_vals = array.array("d", (round(rng_py.uniform(0.0, 100.0), 4) for _ in range(n_rows)))
        h = hashlib.sha256()
        for arr in (region_codes, tier_vals, acct_vals, amount_vals, score_vals):
            h.update(arr.tobytes())
        gen_name = "stdlib.PCG64"

    schema = {
        "name": "AnalyticalBench",
        "tables": [
            {
                "name": "Events",
                "layout": "columnar",
                "columns": [
                    {"name": "region", "dtype": "dict_str", "card_hint": len(REGIONS)},
                    {"name": "tier", "dtype": "i64", "card_hint": 16},
                    {"name": "acct", "dtype": "i64", "card_hint": 1000},
                    {"name": "amount", "dtype": "i64"},
                    {"name": "score", "dtype": "f64"},
                ],
                "indices": [],
            }
        ],
    }
    cols = {
        "region": region_codes,
        "tier": tier_vals,
        "acct": acct_vals,
        "amount": amount_vals,
        "score": score_vals,
    }
    dicts = {"region": list(REGIONS)}
    return schema, cols, dicts, h.hexdigest(), gen_name


# ---------------------------------------------------------------------------
# Black-Box HTTP/3 + HTTPS Transport Client
# ---------------------------------------------------------------------------
class BlackBoxActobaseClient:
    """Pure black-box client speaking only public HTTP/3 (ALPN h3) or HTTPS."""

    def __init__(
        self,
        endpoint: str,
        api_key: Optional[str] = None,
        insecure: bool = False,
        timeout_s: float = 30.0,
    ) -> None:
        self.endpoint = endpoint.rstrip("/")
        self.api_key = api_key
        self.insecure = insecure
        self.timeout_s = timeout_s
        self._curl = shutil.which("curl")
        self._has_h3 = self._detect_h3()

    def _detect_h3(self) -> bool:
        if not self._curl:
            return False
        try:
            proc = subprocess.run([self._curl, "--version"], capture_output=True, text=True, timeout=3, check=False)
            return "HTTP3" in proc.stdout or "nghttp3" in proc.stdout
        except Exception:
            return False

    def request(
        self,
        method: str,
        path: str,
        body: bytes = b"",
        content_type: Optional[str] = None,
        accept: Optional[str] = None,
    ) -> Tuple[int, bytes, str, float]:
        url = f"{self.endpoint}{path}"
        headers: Dict[str, str] = {}
        if content_type:
            headers["Content-Type"] = content_type
        if accept:
            headers["Accept"] = accept
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"

        t0 = time.perf_counter()
        if self._has_h3 and url.startswith("https://"):
            with tempfile.TemporaryDirectory(prefix="acto_repro_") as td:
                req_p = Path(td) / "req.bin"
                resp_p = Path(td) / "resp.bin"
                cfg_p = Path(td) / "curl.cfg"
                cfg_lines = []
                for k, v in headers.items():
                    esc = f"{k}: {v}".replace("\\", "\\\\").replace('"', '\\"')
                    cfg_lines.append(f'header = "{esc}"')
                if body:
                    req_p.write_bytes(body)
                    esc_p = str(req_p).replace("\\", "\\\\").replace('"', '\\"')
                    cfg_lines.append(f'data-binary = "@{esc_p}"')
                fd = os.open(str(cfg_p), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                try:
                    os.write(fd, ("\n".join(cfg_lines) + "\n").encode("utf-8"))
                finally:
                    os.close(fd)
                cmd = [
                    str(self._curl),
                    "--silent",
                    "--show-error",
                    "--http3-only",
                    "--max-time",
                    str(self.timeout_s),
                    "-X",
                    method,
                    "-o",
                    str(resp_p),
                    "-w",
                    "%{http_code}\t%{http_version}",
                    "-K",
                    str(cfg_p),
                ]
                if self.insecure:
                    cmd.append("-k")
                cmd.append(url)
                proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
                dt_ms = (time.perf_counter() - t0) * 1000.0
                if proc.returncode != 0:
                    raise RuntimeError(f"HTTP/3 request failed ({proc.returncode}): {proc.stderr.strip()}")
                parts = proc.stdout.strip().split("\t")
                status = int(parts[0]) if parts and parts[0].isdigit() else 0
                proto = f"h{parts[1]}" if len(parts) > 1 else "h3"
                return status, resp_p.read_bytes() if resp_p.exists() else b"", proto, dt_ms

        import ssl

        req = urllib.request.Request(url, data=body if method != "GET" else None, headers=headers, method=method)
        ctx = ssl._create_unverified_context() if (self.insecure and url.startswith("https://")) else None
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_s, context=ctx) as resp:
                return int(resp.status), resp.read(), "https", (time.perf_counter() - t0) * 1000.0
        except urllib.error.HTTPError as exc:
            return int(exc.code), exc.read(), "https", (time.perf_counter() - t0) * 1000.0

    def ping(self) -> Dict[str, Any]:
        st, data, proto, dt_ms = self.request("GET", "/ping")
        if st != 200:
            raise RuntimeError(f"GET /ping failed ({st}): {data.decode('utf-8', 'replace')}")
        out = json.loads(data.decode("utf-8"))
        out["client_protocol"] = proto
        out["rtt_ms"] = round(dt_ms, 3)
        return out

    def create_schema(self, schema_dict: Dict[str, Any]) -> Dict[str, Any]:
        st, data, _proto, _ms = self.request(
            "POST",
            "/v1/schema",
            body=json.dumps(schema_dict, separators=(",", ":")).encode("utf-8"),
            content_type="application/json",
        )
        if st != 200:
            raise RuntimeError(f"POST /v1/schema failed ({st}): {data.decode('utf-8', 'replace')}")
        return json.loads(data.decode("utf-8"))

    def ingest_wire(self, table_name: str, frame: bytes) -> Dict[str, Any]:
        st, data, _proto, dt_ms = self.request(
            "POST",
            f"/v1/ingest/{table_name}",
            body=frame,
            content_type="application/x-actowire",
        )
        if st != 200:
            raise RuntimeError(f"POST /v1/ingest/{table_name} failed ({st}): {data.decode('utf-8', 'replace')}")
        out = json.loads(data.decode("utf-8"))
        out["wire_bytes"] = len(frame)
        out["ingest_rtt_ms"] = round(dt_ms, 3)
        return out

    def query(self, sql: str) -> Dict[str, Any]:
        st, data, proto, dt_ms = self.request(
            "POST",
            "/v1/query",
            body=sql.encode("utf-8"),
            content_type="application/x-actowire-query",
            accept="application/x-actowire",
        )
        if st != 200:
            raise RuntimeError(f"POST /v1/query failed ({st}): {data.decode('utf-8', 'replace')}")
        dec = decode_actowire_columnar(data)
        dec["protocol"] = proto
        dec["wire_bytes"] = len(data)
        dec["client_rtt_ms"] = round(dt_ms, 3)
        return dec


# ---------------------------------------------------------------------------
# Reference SQL Parity Verification (DuckDB when installed, or stdlib sqlite3)
# ---------------------------------------------------------------------------
def _to_list(v: Any) -> List[Any]:
    return v.tolist() if hasattr(v, "tolist") else list(v)


def _strip_limit(sql: str) -> str:
    idx = sql.upper().rfind(" LIMIT ")
    return sql[:idx] if idx != -1 else sql


def _execute_reference_queries(
    cols: Dict[str, Any],
    dicts: Dict[str, List[str]],
    queries: Sequence[Tuple[str, str]],
    *,
    require_duckdb: bool = False,
) -> Tuple[str, Dict[str, Dict[str, Any]]]:
    reg_vocab = dicts["region"]
    region_strs = [reg_vocab[int(c)] for c in _to_list(cols["region"])]
    tiers = _to_list(cols["tier"])
    accts = _to_list(cols["acct"])
    amounts = _to_list(cols["amount"])
    scores = _to_list(cols["score"])

    use_duckdb = False
    duckdb_mod: Any = None
    try:
        import duckdb as _duckdb  # type: ignore[import-not-found]

        duckdb_mod = _duckdb
        use_duckdb = True
    except ImportError:
        if require_duckdb:
            raise RuntimeError(
                "DuckDB is not installed in this Python environment. "
                "Install it (`pip install duckdb`) or run with `--verify-parity` to use stdlib sqlite3."
            )

    ref_map: Dict[str, Dict[str, Any]] = {}
    if use_duckdb:
        con = duckdb_mod.connect(":memory:")
        try:
            import pyarrow as pa  # type: ignore[import-not-found]

            pa_tbl = pa.table(
                {
                    "region": pa.array(region_strs, type=pa.string()),
                    "tier": pa.array(tiers, type=pa.int64()),
                    "acct": pa.array(accts, type=pa.int64()),
                    "amount": pa.array(amounts, type=pa.int64()),
                    "score": pa.array(scores, type=pa.float64()),
                }
            )
            con.register("events_src", pa_tbl)
            con.execute("CREATE TABLE Events AS SELECT * FROM events_src")
        except ImportError:
            con.execute(
                "CREATE TABLE Events (region VARCHAR, tier BIGINT, acct BIGINT, amount BIGINT, score DOUBLE)"
            )
            con.executemany(
                "INSERT INTO Events VALUES (?, ?, ?, ?, ?)",
                list(zip(region_strs, tiers, accts, amounts, scores)),
            )

        for qname, sql in queries:
            limited_rows = con.execute(sql).fetchall()
            full_rows = con.execute(_strip_limit(sql)).fetchall()
            ref_map[qname] = {"rows": limited_rows, "full_rows": full_rows}
        con.close()
        return f"duckdb {duckdb_mod.__version__}", ref_map

    con_sq = sqlite3.connect(":memory:")
    con_sq.execute(
        "CREATE TABLE Events (region TEXT, tier INTEGER, acct INTEGER, amount INTEGER, score REAL)"
    )
    con_sq.executemany(
        "INSERT INTO Events VALUES (?, ?, ?, ?, ?)",
        zip(region_strs, tiers, accts, amounts, scores),
    )
    for qname, sql in queries:
        limited_rows = con_sq.execute(sql).fetchall()
        full_rows = con_sq.execute(_strip_limit(sql)).fetchall()
        ref_map[qname] = {"rows": limited_rows, "full_rows": full_rows}
    con_sq.close()
    return f"sqlite3 {sqlite3.sqlite_version}", ref_map


def _compare_row_lists(
    ref_rows: Sequence[Sequence[Any]],
    got_rows: Sequence[Sequence[Any]],
) -> Tuple[bool, float]:
    if len(ref_rows) != len(got_rows):
        return False, float("inf")
    max_rel_err = 0.0
    for rr, gr in zip(ref_rows, got_rows):
        if len(rr) != len(gr):
            return False, float("inf")
        for rv, gv in zip(rr, gr):
            if isinstance(rv, (int, float)) and isinstance(gv, (int, float)):
                err = abs(float(rv) - float(gv)) / max(1.0, abs(float(rv)))
                max_rel_err = max(max_rel_err, err)
                if err > 1e-6:
                    return False, max_rel_err
            elif str(rv) != str(gv):
                return False, float("inf")
    return True, max_rel_err


def verify_remote_parity(
    cols: Dict[str, Any],
    dicts: Dict[str, List[str]],
    queries: Sequence[Tuple[str, str]],
    decoded_by_name: Dict[str, Dict[str, Any]],
    *,
    require_duckdb: bool = False,
) -> Dict[str, Any]:
    """Verify row-by-row parity of remote ACTOWIRE responses against DuckDB or sqlite3."""
    engine_label, ref_map = _execute_reference_queries(cols, dicts, queries, require_duckdb=require_duckdb)
    parity: Dict[str, Any] = {"reference_engine": engine_label, "all_passed": True, "queries": {}}
    for qname, _sql in queries:
        ref_rows = ref_map[qname]["rows"]
        got = decoded_by_name[qname]
        got_n = got["n_rows"]
        col_names = got["col_names"]
        got_cols = got["columns"]
        got_rows = [tuple(got_cols[c][i] for c in col_names) for i in range(got_n)]
        ok, max_rel_err = _compare_row_lists(ref_rows, got_rows)
        if not ok:
            parity["all_passed"] = False
        parity["queries"][qname] = {
            "ref_rows": len(ref_rows),
            "got_rows": len(got_rows),
            "max_rel_err": float(f"{max_rel_err:.3e}") if max_rel_err != float("inf") else None,
            "passed": ok,
        }
    return parity


def _ref_group_checksums(sql: str, full_rows: Sequence[Sequence[Any]]) -> Tuple[int, int, float]:
    """Compute (total_groups, checksum_i64, checksum_f64) matching LocalDevShim's aggregate definition."""
    upper = sql.upper()
    if "GROUP BY" not in upper:
        gb_count = 0
    else:
        gb_part = upper.split("GROUP BY", 1)[1]
        for kw in ("ORDER BY", "LIMIT"):
            if kw in gb_part:
                gb_part = gb_part.split(kw, 1)[0]
        gb_count = len([x for x in gb_part.split(",") if x.strip()])

    csum_i64 = 0
    csum_f64 = 0.0
    for row in full_rows:
        for val in row[gb_count:]:
            if isinstance(val, int) and not isinstance(val, bool):
                csum_i64 += int(val)
                csum_f64 += float(val)
            else:
                csum_f64 += float(val)
    return len(full_rows), csum_i64, csum_f64


def run_local_smoke(
    n_rows: int,
    seed: int,
    trials: int,
    *,
    require_duckdb: bool = False,
) -> Dict[str, Any]:
    """Zero-setup local verification against LocalDevShim + ACTOWIRE v1 + SQL parity."""
    if str(PKG_DIR) not in sys.path:
        sys.path.insert(0, str(PKG_DIR))
    from actobase import LocalDevShim, Schema  # noqa: E402

    schema_dict, cols, dicts, data_sha256, gen_name = generate_analytical_dataset(n_rows=n_rows, seed=seed)
    col_specs = [(c["name"], c["dtype"]) for c in schema_dict["tables"][0]["columns"]]

    t_enc0 = time.perf_counter()
    wire_frame = encode_actowire_columnar("Events", col_specs, cols, dicts=dicts)
    encode_ms = (time.perf_counter() - t_enc0) * 1000.0

    # Verify standalone ACTOWIRE v1 roundtrip before ingesting
    roundtrip = decode_actowire_columnar(wire_frame)
    assert roundtrip["n_rows"] == n_rows

    shim = LocalDevShim()
    shim.create_schema(Schema.from_dict(schema_dict))
    t_ing0 = time.perf_counter()
    shim.ingest_wire("Events", wire_frame)
    ingest_ms = (time.perf_counter() - t_ing0) * 1000.0

    engine_label, ref_map = _execute_reference_queries(
        cols,
        dicts,
        BENCHMARK_QUERIES,
        require_duckdb=require_duckdb,
    )

    query_results: Dict[str, Any] = {}
    parity_queries: Dict[str, Any] = {}
    all_passed = True

    for qname, sql in BENCHMARK_QUERIES:
        warm = shim.query(sql)
        exec_times: List[float] = []
        last = warm
        for _ in range(trials):
            last = shim.query(sql)
            exec_times.append(float(last["exec_ms"]))

        # Decode returned ACTOWIRE v1 QueryMeta
        dec_resp = decode_actowire_columnar(last["wire_frame"])
        assert dec_resp["query_meta"] is not None
        assert dec_resp["query_meta"]["total_groups"] == int(last["total_groups"])

        ref_rows = ref_map[qname]["rows"]
        ref_full = ref_map[qname]["full_rows"]
        ref_groups, ref_i64, ref_f64 = _ref_group_checksums(sql, ref_full)

        groups_ok = int(last["total_groups"]) == ref_groups and int(last["n_rows"]) == len(ref_rows)
        i64_ok = int(last["checksum_i64"]) == ref_i64
        f64_rel = abs(float(last["checksum_f64"]) - ref_f64) / max(1.0, abs(ref_f64))
        f64_ok = f64_rel <= 1e-6

        rows_ok = True
        row_rel_err = f64_rel
        if "rows" in last:
            got_rows: List[Tuple[Any, ...]] = []
            for r in last["rows"]:
                if qname == "Q1_region_rollup":
                    got_rows.append((dicts["region"][int(r[0])], float(r[1])))
                else:
                    got_rows.append(tuple(r))
            rows_ok, r_err = _compare_row_lists(ref_rows, got_rows)
            row_rel_err = max(row_rel_err, r_err)

        q_ok = bool(groups_ok and i64_ok and f64_ok and rows_ok)
        if not q_ok:
            all_passed = False

        query_results[qname] = {
            "sql": sql,
            "n_rows": int(last["n_rows"]),
            "total_groups": int(last["total_groups"]),
            "exec_median_ms": round(statistics.median(exec_times), 4),
            "wire_bytes": len(last["wire_frame"]),
            "checksum_i64": int(last["checksum_i64"]),
            "checksum_f64": round(float(last["checksum_f64"]), 6),
        }
        parity_queries[qname] = {
            "ref_rows": len(ref_rows),
            "got_rows": int(last["n_rows"]),
            "ref_total_groups": ref_groups,
            "got_total_groups": int(last["total_groups"]),
            "max_rel_err": float(f"{row_rel_err:.3e}"),
            "passed": q_ok,
        }

    return {
        "mode": "local_smoke",
        "suite": "analytical-rollup",
        "protocol": "local_shim",
        "wire_format": "ACTOWIRE-v1",
        "generator": gen_name,
        "seed": seed,
        "rows": n_rows,
        "dataset_sha256": data_sha256,
        "encode_ms": round(encode_ms, 3),
        "ingest_ms": round(ingest_ms, 3),
        "ingest_wire_bytes": len(wire_frame),
        "queries": query_results,
        "parity": {
            "reference_engine": engine_label,
            "all_passed": all_passed,
            "queries": parity_queries,
        },
    }


def _pick_free_udp_port() -> int:
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.bind(("127.0.0.1", 0))
    port = int(s.getsockname()[1])
    s.close()
    return port


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _load_sql_file(path: str) -> List[Tuple[str, str]]:
    p = Path(path)
    if not p.is_file():
        raise FileNotFoundError(f"SQL file not found: {p}")
    out: List[Tuple[str, str]] = []
    for idx, line in enumerate(p.read_text(encoding="utf-8").splitlines()):
        q = line.strip()
        if not q or q.startswith("--"):
            continue
        out.append((f"Q{idx}", q.rstrip(";")))
    if not out:
        raise ValueError(f"No SQL queries found in {p}")
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description="Actobase Public Black-Box Benchmark & Parity Harness")
    ap.add_argument("--suite", choices=["analytical-rollup", "custom-sql"], default="analytical-rollup")
    ap.add_argument("--url", "--target", dest="url", type=str, default=None, help="Actobase HTTP/3 or HTTPS endpoint URL")
    ap.add_argument("--binary", type=str, default=None, help="SHA256-verified opaque local Actobase runner binary")
    ap.add_argument("--binary-sha256", type=str, default=None, help="Required SHA256 digest of --binary")
    ap.add_argument(
        "--local-smoke",
        "--self-test-local",
        dest="local_smoke",
        action="store_true",
        help="Run zero-setup local benchmark & parity check against LocalDevShim",
    )
    ap.add_argument("--sql-file", type=str, default=None, help="Newline-separated SQL file for --suite custom-sql")
    ap.add_argument("--api-key", type=str, default=os.environ.get("ACTOBASE_API_KEY"))
    ap.add_argument("--insecure", action="store_true", help="Allow self-signed TLS on loopback endpoints")
    ap.add_argument("--rows", type=int, default=None, help="Row count for deterministic dataset (default: 5000 local, 20000 remote)")
    ap.add_argument("--seed", type=int, default=20261218, help="Deterministic PCG64 seed")
    ap.add_argument("--trials", type=int, default=None, help="Warm measured trials per query (default: 3 local, 5 remote)")
    ap.add_argument("--verify-duckdb", action="store_true", help="Require exact SQL parity verification against DuckDB")
    ap.add_argument("--verify-parity", action="store_true", help="Verify exact SQL parity (DuckDB if installed, else sqlite3)")
    ap.add_argument("--out", type=str, default=None, help="Write structured JSON report to path")
    args = ap.parse_args()

    if args.local_smoke:
        rows = args.rows if args.rows is not None else 5_000
        trials = args.trials if args.trials is not None else 3
        report = run_local_smoke(
            n_rows=rows,
            seed=args.seed,
            trials=trials,
            require_duckdb=args.verify_duckdb,
        )
        js = json.dumps(report, indent=2)
        if args.out:
            Path(args.out).write_text(js + "\n", encoding="utf-8")
        print(js)
        if not report["parity"]["all_passed"]:
            sys.exit(1)
        return

    rows = args.rows if args.rows is not None else 20_000
    trials = args.trials if args.trials is not None else 5

    proc = None
    try:
        endpoint = args.url
        if args.binary:
            bpath = Path(args.binary)
            if not bpath.is_file():
                raise FileNotFoundError(f"Runner binary not found: {bpath}")
            actual_sha = _sha256_file(bpath)
            if args.binary_sha256 and actual_sha.lower() != args.binary_sha256.lower():
                raise RuntimeError(f"Binary SHA256 mismatch: expected {args.binary_sha256}, got {actual_sha}")
            port = _pick_free_udp_port()
            cmd = [str(bpath), "--bind", f"127.0.0.1:{port}", "--workers", "4"]
            if args.api_key:
                cmd += ["--api-key", args.api_key, "--require-auth"]
            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                start_new_session=True,
            )
            assert proc.stdout is not None
            banner = proc.stdout.readline().strip()
            if not banner:
                err = proc.stderr.read() if proc.stderr else ""
                raise RuntimeError(f"Runner exited early: {err}")
            time.sleep(0.15)
            endpoint = f"https://127.0.0.1:{port}"
            args.insecure = True

        if not endpoint:
            ap.error("Specify --local-smoke, --url https://..., or --binary ./actobase-bench-runner")

        client = BlackBoxActobaseClient(endpoint, api_key=args.api_key, insecure=args.insecure)
        ping_res = client.ping()

        if args.suite == "custom-sql":
            if not args.sql_file:
                ap.error("--sql-file is required when --suite custom-sql is selected")
            queries = _load_sql_file(args.sql_file)
            query_results: Dict[str, Any] = {}
            for qname, sql in queries:
                warm = client.query(sql)
                rtts, srv_execs = [], []
                last = warm
                for _ in range(trials):
                    last = client.query(sql)
                    rtts.append(last["client_rtt_ms"])
                    if last.get("query_meta"):
                        srv_execs.append(last["query_meta"]["exec_ms"])
                query_results[qname] = {
                    "sql": sql,
                    "n_rows": last["n_rows"],
                    "protocol": last["protocol"],
                    "wire_bytes": last["wire_bytes"],
                    "client_rtt_median_ms": round(statistics.median(rtts), 3),
                    "server_exec_median_ms": round(statistics.median(srv_execs), 4) if srv_execs else None,
                }
            report = {
                "mode": "remote_blackbox",
                "suite": "custom-sql",
                "endpoint": endpoint,
                "protocol": ping_res.get("client_protocol"),
                "wire_format": ping_res.get("wire_format", "ACTOWIRE-v1"),
                "queries": query_results,
            }
        else:
            schema, cols, dicts, data_sha256, gen_name = generate_analytical_dataset(n_rows=rows, seed=args.seed)
            col_specs = [(c["name"], c["dtype"]) for c in schema["tables"][0]["columns"]]

            client.create_schema(schema)

            chunk_rows = 10_000
            total_wire_bytes = 0
            t_ing0 = time.perf_counter()
            for start in range(0, rows, chunk_rows):
                end = min(start + chunk_rows, rows)
                sub_cols = {k: v[start:end] for k, v in cols.items()}
                frame = encode_actowire_columnar("Events", col_specs, sub_cols, dicts=dicts)
                total_wire_bytes += len(frame)
                client.ingest_wire("Events", frame)
            ingest_ms = (time.perf_counter() - t_ing0) * 1000.0

            query_results = {}
            decoded_for_parity: Dict[str, Dict[str, Any]] = {}
            for qname, sql in BENCHMARK_QUERIES:
                warm = client.query(sql)
                rtts, srv_execs = [], []
                last = warm
                for _ in range(trials):
                    last = client.query(sql)
                    rtts.append(last["client_rtt_ms"])
                    if last.get("query_meta"):
                        srv_execs.append(last["query_meta"]["exec_ms"])
                query_results[qname] = {
                    "sql": sql,
                    "n_rows": last["n_rows"],
                    "protocol": last["protocol"],
                    "wire_bytes": last["wire_bytes"],
                    "client_rtt_median_ms": round(statistics.median(rtts), 3),
                    "server_exec_median_ms": round(statistics.median(srv_execs), 4) if srv_execs else None,
                    "checksum_i64": last["query_meta"]["checksum_i64"] if last.get("query_meta") else None,
                    "checksum_f64": last["query_meta"]["checksum_f64"] if last.get("query_meta") else None,
                }
                decoded_for_parity[qname] = last

            report = {
                "mode": "remote_blackbox",
                "suite": "analytical-rollup",
                "endpoint": endpoint,
                "protocol": ping_res.get("client_protocol"),
                "wire_format": ping_res.get("wire_format", "ACTOWIRE-v1"),
                "generator": gen_name,
                "seed": args.seed,
                "rows": rows,
                "dataset_sha256": data_sha256,
                "ingest_ms": round(ingest_ms, 2),
                "ingest_wire_bytes": total_wire_bytes,
                "queries": query_results,
            }
            if args.verify_duckdb or args.verify_parity:
                report["parity"] = verify_remote_parity(
                    cols,
                    dicts,
                    BENCHMARK_QUERIES,
                    decoded_for_parity,
                    require_duckdb=args.verify_duckdb,
                )

        js = json.dumps(report, indent=2)
        if args.out:
            Path(args.out).write_text(js + "\n", encoding="utf-8")
        print(js)
        if "parity" in report and not report["parity"]["all_passed"]:
            sys.exit(1)
    finally:
        if proc is not None and proc.poll() is None:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
                proc.wait(timeout=3)
            except Exception:
                proc.kill()


if __name__ == "__main__":
    main()
