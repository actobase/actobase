#!/usr/bin/env python3
"""Real-Time Web & Product Analytics Example (Actobase Open SDK).

Demonstrates:
  1. Loading a declarative columnar schema (`schema.json`) and emitting typed
     Python, TypeScript, and C bindings (`generate_all_bindings`).
  2. Encoding a deterministic batch of web telemetry events into a 64-byte-aligned
     `ACTOWIRE v1` binary frame (`encode_columnar`) and verifying zero-copy decode
     (`decode_columnar(..., copy=False)`) vs JSON payload size.
  3. Ingesting the binary `ACTOWIRE v1` batch into `LocalDevShim` (or remotely
     into Actobase Cloud over HTTP/3 when `--endpoint` is passed).
  4. Executing multi-group analytical SQL rollups and verifying 100% numeric
     parity against Python stdlib `sqlite3`.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import sqlite3
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List, Tuple

import numpy as np

EXAMPLE_DIR = Path(__file__).resolve().parent
REPO_ROOT = EXAMPLE_DIR.parent.parent
PKG_DIR = REPO_ROOT / "packages"
if str(PKG_DIR) not in sys.path:
    sys.path.insert(0, str(PKG_DIR))

from actobase import (  # noqa: E402
    ACTOWIRE_MAGIC,
    ActoCloudClient,
    LocalDevShim,
    Schema,
    decode_columnar,
    encode_columnar,
    generate_all_bindings,
    schema_hash,
)

REGIONS = [
    "us-east",
    "us-west",
    "eu-central",
    "eu-west",
    "ap-south",
    "ap-northeast",
    "sa-east",
    "me-central",
]
EVENT_TYPES = ["pageview", "signup", "checkout", "api_call", "upgrade", "search"]
STATUS_CODES = np.array([200, 200, 200, 200, 201, 204, 400, 429, 500], dtype=np.uint32)


def generate_web_events(
    n_rows: int = 25_000,
    seed: int = 20261218,
) -> Tuple[Dict[str, np.ndarray], Dict[str, List[str]]]:
    """Generate a reproducible columnar batch of web telemetry events."""
    rng = np.random.Generator(np.random.PCG64(seed))
    event_id = np.arange(1, n_rows + 1, dtype=np.uint64)
    tenant_id = rng.integers(1, 17, size=n_rows, dtype=np.uint32)
    region = rng.integers(0, len(REGIONS), size=n_rows, dtype=np.uint32)
    event_type = rng.integers(0, len(EVENT_TYPES), size=n_rows, dtype=np.uint32)
    plan_tier = rng.choice(np.array([1, 2, 3, 4], dtype=np.uint32), size=n_rows, p=[0.45, 0.30, 0.18, 0.07])
    status_code = rng.choice(STATUS_CODES, size=n_rows)
    is_converted = ((event_type == 2) | (event_type == 4)).astype(np.uint8)
    base_rev = rng.integers(500, 49_900, size=n_rows, dtype=np.int64) * plan_tier.astype(np.int64)
    revenue_cents = np.where((is_converted == 1) & (status_code < 400), base_rev, 0).astype(np.int64)
    latency_ms = np.round(rng.gamma(shape=2.4, scale=18.5, size=n_rows), 3).astype(np.float64)

    cols = {
        "event_id": event_id,
        "tenant_id": tenant_id,
        "region": region,
        "event_type": event_type,
        "plan_tier": plan_tier,
        "status_code": status_code,
        "revenue_cents": revenue_cents,
        "latency_ms": latency_ms,
        "is_converted": is_converted,
    }
    dicts = {"region": REGIONS, "event_type": EVENT_TYPES}
    return cols, dicts


def verify_sqlite_parity(
    cols: Dict[str, np.ndarray],
    dicts: Dict[str, List[str]],
    kpi_res: Dict[str, Any],
    tier_res: Dict[str, Any],
    multi_res: Dict[str, Any],
) -> Dict[str, Any]:
    """Cross-check LocalDevShim analytical results against stdlib sqlite3."""
    con = sqlite3.connect(":memory:")
    con.execute(
        """
        CREATE TABLE WebEvents (
            event_id INTEGER,
            tenant_id INTEGER,
            region TEXT,
            event_type TEXT,
            plan_tier INTEGER,
            status_code INTEGER,
            revenue_cents INTEGER,
            latency_ms REAL,
            is_converted INTEGER
        )
        """
    )
    reg_v = dicts["region"]
    evt_v = dicts["event_type"]
    rows_iter = zip(
        cols["event_id"].tolist(),
        cols["tenant_id"].tolist(),
        (reg_v[i] for i in cols["region"].tolist()),
        (evt_v[i] for i in cols["event_type"].tolist()),
        cols["plan_tier"].tolist(),
        cols["status_code"].tolist(),
        cols["revenue_cents"].tolist(),
        cols["latency_ms"].tolist(),
        cols["is_converted"].tolist(),
    )
    con.executemany("INSERT INTO WebEvents VALUES (?,?,?,?,?,?,?,?,?)", rows_iter)

    # 1. Global KPI check
    ref_kpi = con.execute(
        "SELECT COUNT(*), SUM(revenue_cents), AVG(latency_ms), MAX(latency_ms) "
        "FROM WebEvents WHERE status_code = 200"
    ).fetchone()
    got_kpi = kpi_res["rows"][0]
    kpi_ok = (
        int(got_kpi[0]) == int(ref_kpi[0])
        and int(got_kpi[1]) == int(ref_kpi[1])
        and abs(float(got_kpi[2]) - float(ref_kpi[2])) <= 1e-6 * max(1.0, abs(float(ref_kpi[2])))
        and abs(float(got_kpi[3]) - float(ref_kpi[3])) <= 1e-6 * max(1.0, abs(float(ref_kpi[3])))
    )

    # 2. Tier revenue leaderboard check
    ref_tiers = con.execute(
        "SELECT plan_tier, SUM(revenue_cents) AS rev "
        "FROM WebEvents WHERE is_converted = 1 "
        "GROUP BY plan_tier ORDER BY rev DESC LIMIT 5"
    ).fetchall()
    got_tiers = [(int(r[0]), int(round(r[1]))) for r in tier_res["rows"]]
    tiers_ok = got_tiers == [(int(r[0]), int(r[1])) for r in ref_tiers]

    # 3. Multi-column (region, event_type) rollup checksum check
    ref_multi = con.execute(
        "SELECT region, event_type, COUNT(*), SUM(revenue_cents), AVG(latency_ms) "
        "FROM WebEvents WHERE status_code = 200 GROUP BY region, event_type"
    ).fetchall()
    ref_groups = len(ref_multi)
    ref_csum_i64 = sum(int(r[2]) + int(r[3]) for r in ref_multi)
    ref_csum_f64 = sum(float(r[2]) + float(r[3]) + float(r[4]) for r in ref_multi)
    multi_ok = (
        int(multi_res["total_groups"]) == ref_groups
        and int(multi_res["checksum_i64"]) == ref_csum_i64
        and abs(float(multi_res["checksum_f64"]) - ref_csum_f64) <= 1e-6 * max(1.0, abs(ref_csum_f64))
    )

    con.close()
    return {
        "oracle": f"sqlite3 {sqlite3.sqlite_version}",
        "kpi_exact": kpi_ok,
        "tier_leaderboard_exact": tiers_ok,
        "multi_group_rollup_exact": multi_ok,
        "all_passed": bool(kpi_ok and tiers_ok and multi_ok),
    }


def run_demo(
    n_rows: int = 25_000,
    emit_sdk_dir: str | None = None,
    endpoint: str | None = None,
    api_key: str | None = None,
    as_json: bool = False,
) -> Dict[str, Any]:
    schema_path = EXAMPLE_DIR / "schema.json"
    schema = Schema.from_json_file(schema_path)
    tbl = schema.get_table("WebEvents")
    sig_hash = schema_hash(tbl)

    # 1. Generate zero-dependency typed Python, TypeScript, and C client bindings
    bindings = generate_all_bindings(schema)
    sdk_summary: Dict[str, Dict[str, int]] = {}
    with tempfile.TemporaryDirectory(prefix="acto_analytics_sdk_") as td:
        out_dir = Path(emit_sdk_dir).resolve() if emit_sdk_dir else Path(td)
        out_dir.mkdir(parents=True, exist_ok=True)
        ext_map = {"python": ".py", "typescript": ".ts", "c": ".h"}
        for lang, code in bindings.items():
            fpath = out_dir / f"realtime_analytics_client{ext_map[lang]}"
            fpath.write_text(code, encoding="utf-8")
            sdk_summary[lang] = {"loc": len(code.splitlines()), "bytes": len(code.encode("utf-8"))}

        # Smoke-import the generated Python SDK module to confirm typed Row & ActoClient symbols
        py_path = out_dir / "realtime_analytics_client.py"
        spec = importlib.util.spec_from_file_location("realtime_analytics_client", py_path)
        assert spec is not None and spec.loader is not None
        gen_mod = importlib.util.module_from_spec(spec)
        sys.modules["realtime_analytics_client"] = gen_mod
        spec.loader.exec_module(gen_mod)
        assert hasattr(gen_mod, "WebEventsRow") and hasattr(gen_mod, "ActoClient")

    # 2. Build deterministic columnar batch & ACTOWIRE v1 binary frame
    cols, dicts = generate_web_events(n_rows=n_rows)
    t_enc0 = time.perf_counter()
    wire_frame = encode_columnar(cols, tbl, dicts=dicts, include_col_names=True)
    encode_ms = (time.perf_counter() - t_enc0) * 1000.0
    assert wire_frame[:4] == ACTOWIRE_MAGIC

    t_dec0 = time.perf_counter()
    decoded = decode_columnar(wire_frame, copy=False)
    decode_ms = (time.perf_counter() - t_dec0) * 1000.0
    assert decoded.n_rows == n_rows
    assert np.array_equal(decoded.columns["revenue_cents"], cols["revenue_cents"])
    assert decoded.dicts["region"] == REGIONS

    # Measure JSON footprint on a 1,000-row sample to compute payload compression ratio
    sample_n = min(1_000, n_rows)
    sample_rows = [
        {
            "event_id": int(cols["event_id"][i]),
            "tenant_id": int(cols["tenant_id"][i]),
            "region": REGIONS[int(cols["region"][i])],
            "event_type": EVENT_TYPES[int(cols["event_type"][i])],
            "plan_tier": int(cols["plan_tier"][i]),
            "status_code": int(cols["status_code"][i]),
            "revenue_cents": int(cols["revenue_cents"][i]),
            "latency_ms": float(cols["latency_ms"][i]),
            "is_converted": bool(cols["is_converted"][i]),
        }
        for i in range(sample_n)
    ]
    est_json_bytes = int(len(json.dumps(sample_rows, separators=(",", ":")).encode("utf-8")) * (n_rows / sample_n))

    # 3. Execute on LocalDevShim (or remote Actobase Cloud over HTTP/3 when --endpoint is set)
    if endpoint:
        transport: Any = ActoCloudClient(endpoint, api_key=api_key)
        runtime_mode = "cloud_http3"
    else:
        transport = LocalDevShim()
        runtime_mode = "local_shim"

    transport.create_schema(schema)
    ingest_res = transport.ingest_wire("WebEvents", wire_frame)

    sql_kpi = (
        "SELECT COUNT(*) AS ok_events, SUM(revenue_cents) AS total_rev_cents, "
        "AVG(latency_ms) AS avg_latency_ms, MAX(latency_ms) AS max_latency_ms "
        "FROM WebEvents WHERE status_code = 200"
    )
    sql_tier = (
        "SELECT plan_tier, SUM(revenue_cents) AS rev_cents "
        "FROM WebEvents WHERE is_converted = 1 "
        "GROUP BY plan_tier ORDER BY rev_cents DESC LIMIT 5"
    )
    sql_region = (
        "SELECT region, COUNT(*) AS fast_hits "
        "FROM WebEvents WHERE latency_ms <= 250.0 "
        "GROUP BY region ORDER BY fast_hits DESC LIMIT 8"
    )
    sql_multi = (
        "SELECT region, event_type, COUNT(*) AS events, "
        "SUM(revenue_cents) AS rev_cents, AVG(latency_ms) AS avg_ms "
        "FROM WebEvents WHERE status_code = 200 "
        "GROUP BY region, event_type"
    )

    kpi_res = transport.query(sql_kpi)
    tier_res = transport.query(sql_tier)
    region_res = transport.query(sql_region)
    multi_res = transport.query(sql_multi)

    # Decode binary QueryMeta returned by the query response frame
    tier_wire_batch = decode_columnar(tier_res["wire_frame"], copy=False)
    assert tier_wire_batch.query_meta is not None
    assert tier_wire_batch.query_meta.total_groups == int(tier_res["total_groups"])

    parity = verify_sqlite_parity(cols, dicts, kpi_res, tier_res, multi_res)
    assert parity["all_passed"], f"Parity mismatch: {parity}"

    region_leaderboard = [
        {"region": REGIONS[int(r[0])], "fast_hits": int(round(r[1]))}
        for r in region_res.get("rows", [])
    ]
    tier_leaderboard = [
        {"plan_tier": int(r[0]), "revenue_usd": round(float(r[1]) / 100.0, 2)}
        for r in tier_res.get("rows", [])
    ]

    summary = {
        "example": "realtime_analytics",
        "runtime": runtime_mode,
        "schema": schema.name,
        "table": tbl.name,
        "schema_hash": f"0x{sig_hash:016x}",
        "generated_sdks": sdk_summary,
        "batch": {
            "rows": int(ingest_res["n_rows"]),
            "actowire_bytes": len(wire_frame),
            "estimated_json_bytes": est_json_bytes,
            "wire_vs_json_ratio": round(est_json_bytes / max(1, len(wire_frame)), 2),
            "encode_ms": round(encode_ms, 3),
            "zero_copy_decode_ms": round(decode_ms, 4),
        },
        "queries": {
            "kpi_http_200": {
                "ok_events": int(kpi_res["rows"][0][0]),
                "total_revenue_usd": round(float(kpi_res["rows"][0][1]) / 100.0, 2),
                "avg_latency_ms": round(float(kpi_res["rows"][0][2]), 3),
                "max_latency_ms": round(float(kpi_res["rows"][0][3]), 3),
                "exec_ms": round(float(kpi_res["exec_ms"]), 3),
            },
            "revenue_by_plan_tier": tier_leaderboard,
            "fast_hits_by_region": region_leaderboard,
            "region_x_event_type_rollup": {
                "total_groups": int(multi_res["total_groups"]),
                "checksum_i64": int(multi_res["checksum_i64"]),
                "exec_ms": round(float(multi_res["exec_ms"]), 3),
            },
        },
        "parity": parity,
    }

    if as_json:
        print(json.dumps(summary, indent=2))
    else:
        b = summary["batch"]
        k = summary["queries"]["kpi_http_200"]
        print(f"=== Actobase Real-Time Analytics Example ({runtime_mode}) ===")
        print(f"Schema       : {schema.name}.{tbl.name} (hash={summary['schema_hash']})")
        print(
            "Typed SDKs   : "
            + ", ".join(f"{lang} ({info['loc']} LOC)" for lang, info in sdk_summary.items())
        )
        print(
            f"ACTOWIRE v1  : {b['rows']:,} rows -> {b['actowire_bytes']:,} B "
            f"({b['wire_vs_json_ratio']}x smaller than JSON, zero-copy decode {b['zero_copy_decode_ms']:.4f} ms)"
        )
        print(
            f"HTTP 200 KPI : {k['ok_events']:,} events | ${k['total_revenue_usd']:,.2f} revenue | "
            f"avg {k['avg_latency_ms']} ms | max {k['max_latency_ms']} ms"
        )
        print("Top Tiers    : " + ", ".join(f"tier {t['plan_tier']}=${t['revenue_usd']:,.2f}" for t in tier_leaderboard))
        print(
            "Top Regions  : "
            + ", ".join(f"{r['region']}={r['fast_hits']:,}" for r in region_leaderboard[:4])
        )
        print(
            f"Multi-Group  : {summary['queries']['region_x_event_type_rollup']['total_groups']} "
            f"(region x event_type) groups verified"
        )
        print(f"SQL Parity   : PASS ({parity['oracle']})")
    return summary


def main() -> None:
    ap = argparse.ArgumentParser(description="Actobase Real-Time Analytics Example")
    ap.add_argument("--rows", type=int, default=25_000, help="Number of web events to generate")
    ap.add_argument("--emit-sdk", type=str, default=None, help="Optional directory to write generated Python/TS/C SDKs")
    ap.add_argument("--endpoint", type=str, default=None, help="Optional Actobase Cloud HTTP/3 endpoint")
    ap.add_argument("--api-key", type=str, default=None, help="Optional Bearer API key for cloud execution")
    ap.add_argument("--json", action="store_true", help="Emit structured JSON output")
    args = ap.parse_args()
    run_demo(
        n_rows=args.rows,
        emit_sdk_dir=args.emit_sdk,
        endpoint=args.endpoint,
        api_key=args.api_key,
        as_json=args.json,
    )


if __name__ == "__main__":
    main()
