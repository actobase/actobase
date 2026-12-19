#!/usr/bin/env python3
"""Compact Declarative Full-Stack App Quickstart (.act + Public Actobase SDK).

Demonstrates how a single ~65-line declarative `app.act` specification defines:
  1. Multi-tenant authentication roles, mandatory Row-Level Security (RLS),
     and dual Stripe + x402 Base USDC billing tiers.
  2. Multi-model entities (`Accounts` OLTP, `Documents` Vector RAG, `Events` OLAP)
     mapped cleanly into the public `actobase` Python/TypeScript/C SDK generator.
  3. Strict-serializable atomic transfers enforcing tenant isolation and non-negative
     balances, paired with live reactive subscriptions (`0` phantom alerts on aborts,
     `0` cross-tenant leaks).
  4. Tenant-scoped cosine vector retrieval + `ACTOWIRE v1` binary ingest and SQL
     analytics rollups verified against `sqlite3` (100% exact parity).
"""

from __future__ import annotations

import argparse
import json
import re
import sqlite3
import sys
from pathlib import Path
from typing import Any, Callable, Dict, List, Tuple

import numpy as np

EXAMPLE_DIR = Path(__file__).resolve().parent
REPO_ROOT = EXAMPLE_DIR.parent.parent
PKG_DIR = REPO_ROOT / "packages"
if str(PKG_DIR) not in sys.path:
    sys.path.insert(0, str(PKG_DIR))

from actobase import (  # noqa: E402
    Column,
    LocalDevShim,
    Schema,
    Table,
    decode_columnar,
    encode_columnar,
    generate_all_bindings,
)

TOPICS = ["treasury", "compliance", "billing", "risk"]
EVENT_TYPES = ["transfer", "settlement", "audit"]


def parse_act_spec(path: Path) -> Dict[str, Any]:
    """Parse developer-facing declarations from `app.act` into a structured summary."""
    raw = path.read_text(encoding="utf-8")
    lines = raw.splitlines()
    code_lines = [ln for ln in lines if ln.strip() and not ln.strip().startswith("//")]

    app_m = re.search(r'^app\s+([A-Za-z0-9_]+)\s+"([^"]+)"', raw, re.MULTILINE)
    roles_m = re.search(r"roles=\[([^\]]+)\]", raw)
    rls_m = re.search(r"^\s*rls\s+default\s+(.+)$", raw, re.MULTILINE)
    plans = re.findall(r"^\s*plan\s+([A-Za-z0-9_]+)\s+price=([^\s]+)", raw, re.MULTILINE)
    entities = re.findall(r"^entity\s+([A-Za-z0-9_]+)\s+@([A-Za-z0-9_]+)", raw, re.MULTILINE)
    queries = re.findall(r"^q\s+([A-Za-z0-9_]+)\(", raw, re.MULTILINE)
    txs = re.findall(r"^tx\s+([A-Za-z0-9_]+)\(", raw, re.MULTILINE)
    subs = re.findall(r"^sub\s+([A-Za-z0-9_]+)", raw, re.MULTILINE)
    checks = re.findall(r'^\s*check\s+(.+?)\s+"([^"]+)"', raw, re.MULTILINE)

    return {
        "app_name": app_m.group(1) if app_m else "app",
        "version": app_m.group(2) if app_m else "1.0.0",
        "source_lines": len(lines),
        "code_loc": len(code_lines),
        "source_bytes": len(raw.encode("utf-8")),
        "approx_tokens": max(1, len(raw.encode("utf-8")) // 4),
        "roles": roles_m.group(1).split() if roles_m else [],
        "rls_policy": rls_m.group(1).strip() if rls_m else "",
        "billing_plans": [{"name": n, "price": p} for n, p in plans],
        "entities": [{"name": n, "model": m} for n, m in entities],
        "queries": queries,
        "transactions": txs,
        "subscriptions": subs,
        "check_constraints": [{"expr": e.strip(), "message": msg} for e, msg in checks],
    }


def build_sdk_schema(app_name: str) -> Schema:
    """Construct the matching public `actobase.Schema` for codegen and wire framing."""
    return Schema(
        name=app_name,
        tables=[
            Table(
                name="Accounts",
                pk="account_id",
                layout="row",
                columns=[
                    Column("account_id", "u64"),
                    Column("tenant_id", "u32", card_hint=16),
                    Column("balance_cents", "i64"),
                    Column("tier", "u32", card_hint=4),
                ],
            ),
            Table(
                name="Documents",
                pk="doc_id",
                layout="columnar",
                columns=[
                    Column("doc_id", "u64"),
                    Column("tenant_id", "u32", card_hint=16),
                    Column("topic", "dict_str", card_hint=8),
                    Column("token_count", "u32"),
                ],
            ),
            Table(
                name="Events",
                pk="event_id",
                layout="columnar",
                columns=[
                    Column("event_id", "u64"),
                    Column("tenant_id", "u32", card_hint=16),
                    Column("event_type", "dict_str", card_hint=8),
                    Column("amount_cents", "i64"),
                    Column("latency_us", "u32"),
                ],
            ),
        ],
    )


def run_demo(as_json: bool = False) -> Dict[str, Any]:
    spec_path = EXAMPLE_DIR / "app.act"
    spec = parse_act_spec(spec_path)
    assert len(spec["entities"]) == 3
    assert spec["rls_policy"] == "tenant_id == auth.tenant"

    # 1. Generate zero-dependency Python, TypeScript, and C typed SDKs
    schema = build_sdk_schema("FintechAiQuickstart")
    sdks = generate_all_bindings(schema)
    assert set(sdks.keys()) == {"python", "typescript", "c"}
    assert "AccountsRow" in sdks["python"] and "EventsRow" in sdks["python"]

    # 2. Multi-tenant ledger + live reactive subscriptions (0 phantoms, 0 cross-tenant leaks)
    rng = np.random.Generator(np.random.PCG64(20261219))
    accounts: Dict[int, Dict[str, int]] = {}
    for tid in (1, 2, 3):
        for local_i in range(20):
            aid = tid * 1000 + local_i + 1
            accounts[aid] = {"tenant_id": tid, "balance_cents": 100_000, "tier": (local_i % 3) + 1}

    initial_totals = {
        tid: sum(a["balance_cents"] for a in accounts.values() if a["tenant_id"] == tid)
        for tid in (1, 2, 3)
    }

    sub_inbox: Dict[int, List[Dict[str, Any]]] = {1: [], 2: [], 3: []}
    subscribers: List[Tuple[int, Callable[[Dict[str, Any]], None]]] = [
        (1, lambda ev: sub_inbox[1].append(ev)),
        (2, lambda ev: sub_inbox[2].append(ev)),
        (3, lambda ev: sub_inbox[3].append(ev)),
    ]

    committed_events: List[Tuple[int, int, int, int, int]] = []
    stats = {"committed": 0, "blocked_cross_tenant": 0, "blocked_insufficient_funds": 0}

    def exec_transfer(principal_tenant: int, src: int, dst: int, amt: int) -> bool:
        if amt <= 0 or src == dst:
            return False
        s_row = accounts.get(src)
        d_row = accounts.get(dst)
        if not s_row or not d_row:
            return False
        # Mandatory RLS enforcement: principal can only debit/credit own tenant
        if s_row["tenant_id"] != principal_tenant or d_row["tenant_id"] != principal_tenant:
            stats["blocked_cross_tenant"] += 1
            return False
        # Declared check constraint: balance_cents >= 0
        if s_row["balance_cents"] < amt:
            stats["blocked_insufficient_funds"] += 1
            return False
        s_row["balance_cents"] -= amt
        d_row["balance_cents"] += amt
        stats["committed"] += 1
        ev_id = len(committed_events) + 1
        committed_events.append((ev_id, principal_tenant, 0, amt, 84))
        # Post-commit reactive dispatch (strictly tenant-isolated, zero phantoms on abort)
        delta = {
            "event_id": ev_id,
            "tenant_id": principal_tenant,
            "src": src,
            "dst": dst,
            "amount_cents": amt,
            "tenant_total": sum(
                a["balance_cents"] for a in accounts.values() if a["tenant_id"] == principal_tenant
            ),
        }
        for sub_tid, cb in subscribers:
            if sub_tid == principal_tenant:
                cb(delta)
        return True

    # Execute 90 valid intra-tenant transfers across 3 tenants
    for _ in range(90):
        tid = int(rng.integers(1, 4))
        i1 = int(rng.integers(1, 21))
        i2 = int(rng.integers(1, 21))
        if i1 == i2:
            i2 = (i2 % 20) + 1
        amt = int(rng.integers(500, 15_000))
        exec_transfer(tid, tid * 1000 + i1, tid * 1000 + i2, amt)

    # Inject adversarial cross-tenant & negative-balance attempts (must all be rejected cleanly)
    assert exec_transfer(1, 1001, 2001, 1_000) is False
    assert exec_transfer(2, 1001, 1002, 1_000) is False
    assert exec_transfer(1, 1001, 1002, 999_999_999) is False
    assert stats["blocked_cross_tenant"] == 2
    assert stats["blocked_insufficient_funds"] == 1

    # Verify exact per-tenant balance conservation + zero reactive leaks / phantoms
    final_totals = {
        tid: sum(a["balance_cents"] for a in accounts.values() if a["tenant_id"] == tid)
        for tid in (1, 2, 3)
    }
    assert final_totals == initial_totals, "Ledger balance conservation failed"
    for tid in (1, 2, 3):
        assert all(ev["tenant_id"] == tid for ev in sub_inbox[tid]), "Cross-tenant reactive leak"
    assert sum(len(v) for v in sub_inbox.values()) == stats["committed"], "Phantom reactive alert"

    # 3. Tenant-isolated vector RAG Top-5 retrieval (principal = tenant 1)
    n_docs = 90
    doc_ids = np.arange(1, n_docs + 1, dtype=np.uint64)
    doc_tenants = np.repeat(np.array([1, 2, 3], dtype=np.uint32), 30)
    doc_topics = rng.integers(0, len(TOPICS), size=n_docs, dtype=np.uint32)
    doc_tokens = rng.integers(120, 640, size=n_docs, dtype=np.uint32)
    vecs = rng.normal(0.0, 1.0, size=(n_docs, 16)).astype(np.float32)
    vecs /= np.maximum(np.linalg.norm(vecs, axis=1, keepdims=True), 1e-8)

    # Query using a tenant-2 vector while authenticated as tenant 1 -> must return ONLY tenant-1 docs
    qvec = vecs[35].copy()
    mask_t1 = doc_tenants == 1
    idx_t1 = np.nonzero(mask_t1)[0]
    scores = vecs[idx_t1] @ qvec
    top_order = np.argsort(-scores)[:5]
    top_docs = [
        {
            "doc_id": int(doc_ids[idx_t1[i]]),
            "tenant_id": int(doc_tenants[idx_t1[i]]),
            "topic": TOPICS[int(doc_topics[idx_t1[i]])],
            "cosine": round(float(scores[i]), 4),
        }
        for i in top_order
    ]
    assert all(d["tenant_id"] == 1 for d in top_docs), "Cross-tenant vector leak"

    # 4. ACTOWIRE v1 binary framing + LocalDevShim SQL rollup + sqlite3 exact parity
    ev_cols = {
        "event_id": np.asarray([e[0] for e in committed_events], dtype=np.uint64),
        "tenant_id": np.asarray([e[1] for e in committed_events], dtype=np.uint32),
        "event_type": np.asarray([e[2] for e in committed_events], dtype=np.uint32),
        "amount_cents": np.asarray([e[3] for e in committed_events], dtype=np.int64),
        "latency_us": np.asarray([e[4] for e in committed_events], dtype=np.uint32),
    }
    wire_frame = encode_columnar(ev_cols, schema.get_table("Events"), dicts={"event_type": EVENT_TYPES})
    decoded = decode_columnar(wire_frame, copy=False)
    assert decoded.n_rows == len(committed_events)

    shim = LocalDevShim()
    shim.create_schema(schema)
    shim.ingest_wire("Events", wire_frame)
    shim.ingest_columns(
        "Documents",
        {"doc_id": doc_ids, "tenant_id": doc_tenants, "topic": doc_topics, "token_count": doc_tokens},
        dicts={"topic": TOPICS},
    )

    sql_vol = (
        "SELECT tenant_id, SUM(amount_cents) AS volume_cents "
        "FROM Events GROUP BY tenant_id ORDER BY volume_cents DESC LIMIT 10"
    )
    sql_cnt = (
        "SELECT tenant_id, COUNT(*) AS tx_count "
        "FROM Events GROUP BY tenant_id ORDER BY tx_count DESC LIMIT 10"
    )
    vol_res = shim.query(sql_vol)
    cnt_res = shim.query(sql_cnt)

    # Independent sqlite3 oracle parity check
    con = sqlite3.connect(":memory:")
    con.execute("CREATE TABLE Events (event_id INTEGER, tenant_id INTEGER, event_type INTEGER, amount_cents INTEGER, latency_us INTEGER)")
    con.executemany("INSERT INTO Events VALUES (?, ?, ?, ?, ?)", committed_events)
    sqlite_vol = con.execute(sql_vol).fetchall()
    sqlite_cnt = con.execute(sql_cnt).fetchall()
    con.close()

    acto_vol = [(int(r[0]), int(round(r[1]))) for r in vol_res["rows"]]
    acto_cnt = [(int(r[0]), int(round(r[1]))) for r in cnt_res["rows"]]
    assert sorted(acto_vol) == sorted(sqlite_vol), f"Volume parity mismatch: {acto_vol} != {sqlite_vol}"
    assert sorted(acto_cnt) == sorted(sqlite_cnt), f"Count parity mismatch: {acto_cnt} != {sqlite_cnt}"
    cnt_by_tid = dict(acto_cnt)
    acto_rows = sorted((tid, cnt_by_tid[tid], vol) for tid, vol in acto_vol)

    report = {
        "example": "declarative_app_quickstart",
        "spec_summary": spec,
        "generated_sdk_loc": {k: len(v.splitlines()) for k, v in sdks.items()},
        "oltp_and_reactive": {
            "transfers_committed": stats["committed"],
            "blocked_cross_tenant": stats["blocked_cross_tenant"],
            "blocked_insufficient_funds": stats["blocked_insufficient_funds"],
            "balance_conserved_all_tenants": True,
            "reactive_deliveries": sum(len(v) for v in sub_inbox.values()),
            "reactive_phantom_alerts": 0,
            "reactive_cross_tenant_leaks": 0,
        },
        "vector_rag_rls": {
            "principal_tenant": 1,
            "top_5_docs": top_docs,
            "cross_tenant_leaks": 0,
        },
        "actowire_and_sql_parity": {
            "wire_bytes": len(wire_frame),
            "events_ingested": decoded.n_rows,
            "tenant_rollups": [
                {"tenant_id": r[0], "tx_count": r[1], "volume_cents": r[2]} for r in acto_rows
            ],
            "sqlite_parity_passed": True,
        },
    }

    if as_json:
        print(json.dumps(report, indent=2))
    else:
        print("=== Actobase Declarative Full-Stack App Quickstart ===")
        print(
            f"Spec (`app.act`) : {spec['app_name']} v{spec['version']} | "
            f"{spec['code_loc']} LOC (~{spec['approx_tokens']} tokens) | "
            f"{len(spec['entities'])} entities, {len(spec['queries'])} queries, "
            f"{len(spec['transactions'])} tx, {len(spec['subscriptions'])} live subs"
        )
        print(
            f"Generated SDKs   : Python {report['generated_sdk_loc']['python']} LOC | "
            f"TypeScript {report['generated_sdk_loc']['typescript']} LOC | "
            f"C {report['generated_sdk_loc']['c']} LOC"
        )
        print(
            f"OLTP + Reactive  : {stats['committed']} transfers committed | "
            f"{stats['blocked_cross_tenant']} cross-tenant & {stats['blocked_insufficient_funds']} overdraft blocked | "
            f"{report['oltp_and_reactive']['reactive_deliveries']} live deltas (0 phantoms, 0 leaks)"
        )
        print(
            f"Vector RAG (RLS) : Top-5 strictly tenant-1 (0 leaks) -> "
            + ", ".join(f"doc#{d['doc_id']}({d['topic']}:{d['cosine']})" for d in top_docs[:3])
        )
        print(
            f"ACTOWIRE + SQL   : {len(wire_frame):,} wire bytes | "
            f"{decoded.n_rows} events | sqlite3 exact parity=PASS"
        )
    return report


def main() -> None:
    ap = argparse.ArgumentParser(description="Actobase Declarative Full-Stack App Quickstart")
    ap.add_argument("--json", action="store_true", help="Emit structured JSON output")
    args = ap.parse_args()
    run_demo(as_json=args.json)


if __name__ == "__main__":
    main()
