#!/usr/bin/env python3
"""Multi-Tenant Fintech Ledger OLTP + Rollups Example (Actobase Open SDK).

Demonstrates:
  1. Multi-table typed OLTP/HTAP schema (`Accounts` in row layout + `Transfers`
     in columnar layout) and multi-language SDK codegen (Python, TypeScript, C).
  2. Multi-tenant double-entry ledger transfers enforcing:
       - Strict tenant isolation (cross-tenant transfers are rejected)
       - Non-negative balance / insufficient-funds checks
       - Exact conservation of money per tenant (sum before == sum after)
  3. `ACTOWIRE v1` row-struct framing (`encode_row_structs` / `decode_row_structs`)
     for `Accounts` and columnar framing (`encode_columnar`) for `Transfers`.
  4. SQL balance and settlement rollups on `LocalDevShim` with 100% parity
     verified against Python stdlib `sqlite3`, plus ready-to-run cloud CLI steps.
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from pathlib import Path
from typing import Any, Dict, List, Tuple

import numpy as np

EXAMPLE_DIR = Path(__file__).resolve().parent
REPO_ROOT = EXAMPLE_DIR.parent.parent
PKG_DIR = REPO_ROOT / "packages"
if str(PKG_DIR) not in sys.path:
    sys.path.insert(0, str(PKG_DIR))

from actobase import (  # noqa: E402
    FLAG_ROW_STRUCT,
    LocalDevShim,
    Schema,
    decode_row_structs,
    encode_columnar,
    encode_row_structs,
    generate_all_bindings,
)

CURRENCIES = ["USD", "EUR", "GBP", "USDC"]


def build_multi_tenant_ledger(
    n_tenants: int = 4,
    accounts_per_tenant: int = 250,
    n_transfers: int = 2_000,
    seed: int = 20261218,
) -> Tuple[Dict[str, np.ndarray], Dict[str, np.ndarray], Dict[int, int], Dict[str, int]]:
    """Initialize multi-tenant accounts and execute audited double-entry transfers."""
    rng = np.random.Generator(np.random.PCG64(seed))
    total_accounts = n_tenants * accounts_per_tenant

    account_id = np.arange(1, total_accounts + 1, dtype=np.uint64)
    tenant_id = np.repeat(np.arange(1, n_tenants + 1, dtype=np.uint32), accounts_per_tenant)
    currency = rng.integers(0, len(CURRENCIES), size=total_accounts, dtype=np.uint32)
    account_tier = rng.integers(1, 5, size=total_accounts, dtype=np.uint32)
    balances = rng.integers(50_000, 500_000, size=total_accounts, dtype=np.int64)
    risk_score = np.round(rng.uniform(0.01, 0.35, size=total_accounts), 4).astype(np.float64)

    initial_sum_by_tenant: Dict[int, int] = {
        t: int(balances[tenant_id == t].sum()) for t in range(1, n_tenants + 1)
    }

    tx_ids: List[int] = []
    tx_tenants: List[int] = []
    tx_from: List[int] = []
    tx_to: List[int] = []
    tx_curr: List[int] = []
    tx_amt: List[int] = []
    tx_settled: List[int] = []

    stats = {
        "attempted": 0,
        "committed": 0,
        "rejected_cross_tenant": 0,
        "rejected_insufficient_funds": 0,
    }

    for tx_seq in range(1, n_transfers + 1):
        stats["attempted"] += 1
        t = int(rng.integers(1, n_tenants + 1))
        base = (t - 1) * accounts_per_tenant
        src_idx = base + int(rng.integers(0, accounts_per_tenant))

        # Inject 2% adversarial cross-tenant transfer attempts to prove tenant isolation
        if tx_seq % 50 == 0:
            other_t = (t % n_tenants) + 1
            other_base = (other_t - 1) * accounts_per_tenant
            dst_idx = other_base + int(rng.integers(0, accounts_per_tenant))
        else:
            dst_offset = int(rng.integers(0, accounts_per_tenant - 1))
            dst_idx = base + dst_offset
            if dst_idx == src_idx:
                dst_idx = base + accounts_per_tenant - 1

        # Inject occasional oversized transfers to test insufficient-funds rollback
        if tx_seq % 40 == 0:
            amt = int(balances[src_idx]) + 25_000
        else:
            amt = int(rng.integers(1_000, 80_000))

        # Enforce strict multi-tenant & balance invariants atomically
        if int(tenant_id[src_idx]) != int(tenant_id[dst_idx]):
            stats["rejected_cross_tenant"] += 1
            settled = 0
        elif int(balances[src_idx]) < amt:
            stats["rejected_insufficient_funds"] += 1
            settled = 0
        else:
            balances[src_idx] -= amt
            balances[dst_idx] += amt
            stats["committed"] += 1
            settled = 1

        tx_ids.append(tx_seq)
        tx_tenants.append(t)
        tx_from.append(int(account_id[src_idx]))
        tx_to.append(int(account_id[dst_idx]))
        tx_curr.append(int(currency[src_idx]))
        tx_amt.append(amt)
        tx_settled.append(settled)

    # Verify exact conservation of funds per tenant
    for t in range(1, n_tenants + 1):
        after_sum = int(balances[tenant_id == t].sum())
        assert after_sum == initial_sum_by_tenant[t], (
            f"Conservation violation on tenant {t}: before={initial_sum_by_tenant[t]} after={after_sum}"
        )

    account_cols = {
        "account_id": account_id,
        "tenant_id": tenant_id,
        "currency": currency,
        "account_tier": account_tier,
        "balance_cents": balances,
        "risk_score": risk_score,
    }
    transfer_cols = {
        "tx_id": np.asarray(tx_ids, dtype=np.uint64),
        "tenant_id": np.asarray(tx_tenants, dtype=np.uint32),
        "from_account": np.asarray(tx_from, dtype=np.uint64),
        "to_account": np.asarray(tx_to, dtype=np.uint64),
        "currency": np.asarray(tx_curr, dtype=np.uint32),
        "amount_cents": np.asarray(tx_amt, dtype=np.int64),
        "settled": np.asarray(tx_settled, dtype=np.uint8),
    }
    return account_cols, transfer_cols, initial_sum_by_tenant, stats


def verify_ledger_sqlite(
    account_cols: Dict[str, np.ndarray],
    transfer_cols: Dict[str, np.ndarray],
    tenant_bal_res: Dict[str, Any],
    currency_vol_res: Dict[str, Any],
    high_val_res: Dict[str, Any],
) -> bool:
    """Verify exact SQL balance and settlement rollups against sqlite3."""
    con = sqlite3.connect(":memory:")
    con.execute(
        "CREATE TABLE Accounts (account_id INTEGER, tenant_id INTEGER, currency TEXT, "
        "account_tier INTEGER, balance_cents INTEGER, risk_score REAL)"
    )
    con.execute(
        "CREATE TABLE Transfers (tx_id INTEGER, tenant_id INTEGER, from_account INTEGER, "
        "to_account INTEGER, currency TEXT, amount_cents INTEGER, settled INTEGER)"
    )
    con.executemany(
        "INSERT INTO Accounts VALUES (?,?,?,?,?,?)",
        zip(
            account_cols["account_id"].tolist(),
            account_cols["tenant_id"].tolist(),
            (CURRENCIES[i] for i in account_cols["currency"].tolist()),
            account_cols["account_tier"].tolist(),
            account_cols["balance_cents"].tolist(),
            account_cols["risk_score"].tolist(),
        ),
    )
    con.executemany(
        "INSERT INTO Transfers VALUES (?,?,?,?,?,?,?)",
        zip(
            transfer_cols["tx_id"].tolist(),
            transfer_cols["tenant_id"].tolist(),
            transfer_cols["from_account"].tolist(),
            transfer_cols["to_account"].tolist(),
            (CURRENCIES[i] for i in transfer_cols["currency"].tolist()),
            transfer_cols["amount_cents"].tolist(),
            transfer_cols["settled"].tolist(),
        ),
    )

    ref_tbal = con.execute(
        "SELECT tenant_id, SUM(balance_cents) AS total_bal "
        "FROM Accounts GROUP BY tenant_id ORDER BY total_bal DESC LIMIT 10"
    ).fetchall()
    got_tbal = [(int(r[0]), int(round(r[1]))) for r in tenant_bal_res["rows"]]
    assert got_tbal == [(int(r[0]), int(r[1])) for r in ref_tbal]

    ref_cvol = con.execute(
        "SELECT currency, SUM(amount_cents) AS vol "
        "FROM Transfers WHERE settled = 1 GROUP BY currency ORDER BY vol DESC LIMIT 5"
    ).fetchall()
    got_cvol = [(CURRENCIES[int(r[0])], int(round(r[1]))) for r in currency_vol_res["rows"]]
    assert got_cvol == [(str(r[0]), int(r[1])) for r in ref_cvol]

    ref_hv = con.execute(
        "SELECT COUNT(*), SUM(amount_cents), MAX(amount_cents) "
        "FROM Transfers WHERE settled = 1 AND amount_cents >= 50000"
    ).fetchone()
    got_hv = high_val_res["rows"][0]
    assert [int(x) for x in got_hv] == [int(x) for x in ref_hv]

    con.close()
    return True


def run_demo(as_json: bool = False) -> Dict[str, Any]:
    schema = Schema.from_json_file(EXAMPLE_DIR / "schema.json")
    accounts_tbl = schema.get_table("Accounts")
    transfers_tbl = schema.get_table("Transfers")

    # 1. Emit typed multi-table bindings (Python, TypeScript, C)
    sdks = generate_all_bindings(schema)
    assert "AccountsRow" in sdks["python"] and "TransfersRow" in sdks["python"]
    assert "Accounts_Row" in sdks["c"] and "Transfers_Row" in sdks["c"]

    # 2. Simulate multi-tenant double-entry OLTP ledger
    account_cols, transfer_cols, conserved_sums, tx_stats = build_multi_tenant_ledger()

    # 3. Encode Accounts via row-struct ACTOWIRE v1 and Transfers via columnar ACTOWIRE v1
    accounts_row_frame = encode_row_structs(
        account_cols,
        accounts_tbl,
        dicts={"currency": CURRENCIES},
        include_col_names=True,
    )
    assert accounts_row_frame[5] & FLAG_ROW_STRUCT
    dec_acc = decode_row_structs(accounts_row_frame, copy=False)
    assert dec_acc.n_rows == len(account_cols["account_id"])
    assert np.array_equal(dec_acc.columns["balance_cents"], account_cols["balance_cents"])

    transfers_col_frame = encode_columnar(
        transfer_cols,
        transfers_tbl,
        dicts={"currency": CURRENCIES},
        include_col_names=True,
    )

    # 4. Ingest both wire frames into LocalDevShim and verify SQL rollups
    shim = LocalDevShim()
    shim.create_schema(schema)
    shim.ingest_wire("Accounts", accounts_row_frame)
    shim.ingest_wire("Transfers", transfers_col_frame)

    tenant_bal_res = shim.query(
        "SELECT tenant_id, SUM(balance_cents) AS total_balance_cents "
        "FROM Accounts GROUP BY tenant_id ORDER BY total_balance_cents DESC LIMIT 10"
    )
    currency_vol_res = shim.query(
        "SELECT currency, SUM(amount_cents) AS settled_volume_cents "
        "FROM Transfers WHERE settled = 1 GROUP BY currency ORDER BY settled_volume_cents DESC LIMIT 5"
    )
    high_val_res = shim.query(
        "SELECT COUNT(*) AS high_value_txs, SUM(amount_cents) AS total_cents, MAX(amount_cents) AS max_cents "
        "FROM Transfers WHERE settled = 1 AND amount_cents >= 50000"
    )

    # Assert SQL per-tenant sums match the pre-transfer conservation invariant exactly
    for tid_raw, sum_raw in tenant_bal_res["rows"]:
        tid = int(tid_raw)
        assert int(round(sum_raw)) == conserved_sums[tid], f"SQL conservation mismatch for tenant {tid}"

    parity_ok = verify_ledger_sqlite(account_cols, transfer_cols, tenant_bal_res, currency_vol_res, high_val_res)

    cloud_cli_commands = [
        "actobase signup --instant --save --json",
        "acto project create --name fintech-ledger --region eu-central --json",
        "acto project bootstrap --project-id <project_id> --schema examples/fintech_ledger_oltp/schema.json --query \"SELECT 1 AS ok\" --json",
        "acto codegen --schema examples/fintech_ledger_oltp/schema.json --out ./ledger_sdk --json",
    ]

    report = {
        "example": "fintech_ledger_oltp",
        "schema": schema.name,
        "tables": [t.name for t in schema.tables],
        "sdk_loc": {k: len(v.splitlines()) for k, v in sdks.items()},
        "transfers": tx_stats,
        "wire_frames": {
            "accounts_row_struct_bytes": len(accounts_row_frame),
            "transfers_columnar_bytes": len(transfers_col_frame),
        },
        "tenant_balances_conserved": [
            {"tenant_id": int(r[0]), "total_balance_usd": round(float(r[1]) / 100.0, 2)}
            for r in tenant_bal_res["rows"]
        ],
        "settled_volume_by_currency": [
            {"currency": CURRENCIES[int(r[0])], "volume_usd": round(float(r[1]) / 100.0, 2)}
            for r in currency_vol_res["rows"]
        ],
        "high_value_settled_transfers": {
            "count": int(high_val_res["rows"][0][0]),
            "total_usd": round(float(high_val_res["rows"][0][1]) / 100.0, 2),
            "max_usd": round(float(high_val_res["rows"][0][2]) / 100.0, 2),
        },
        "sqlite_parity_passed": parity_ok,
        "cloud_deploy_commands": cloud_cli_commands,
    }

    if as_json:
        print(json.dumps(report, indent=2))
    else:
        print("=== Actobase Multi-Tenant Fintech Ledger OLTP Example ===")
        print(f"Schema         : {schema.name} ({', '.join(report['tables'])})")
        print(
            f"Transfers      : {tx_stats['committed']:,} committed | "
            f"{tx_stats['rejected_cross_tenant']} cross-tenant blocked | "
            f"{tx_stats['rejected_insufficient_funds']} insufficient-funds rolled back"
        )
        print(
            f"ACTOWIRE v1    : Accounts row-struct={len(accounts_row_frame):,} B | "
            f"Transfers columnar={len(transfers_col_frame):,} B"
        )
        print(
            "Conserved Bal  : "
            + ", ".join(
                f"tenant_{t['tenant_id']}=${t['total_balance_usd']:,.2f}"
                for t in report["tenant_balances_conserved"]
            )
        )
        print(
            "Settled Volume : "
            + ", ".join(
                f"{c['currency']}=${c['volume_usd']:,.2f}"
                for c in report["settled_volume_by_currency"]
            )
        )
        hv = report["high_value_settled_transfers"]
        print(f"High-Value Txs : {hv['count']:,} txs >= $500 | total=${hv['total_usd']:,.2f} | max=${hv['max_usd']:,.2f}")
        print("SQL Parity     : PASS (100% balance conservation & sqlite3 agreement)")
        print("Cloud Deploy   :")
        for cmd in cloud_cli_commands:
            print(f"  $ {cmd}")
    return report


def main() -> None:
    ap = argparse.ArgumentParser(description="Actobase Fintech Ledger OLTP Example")
    ap.add_argument("--json", action="store_true", help="Emit structured JSON output")
    args = ap.parse_args()
    run_demo(as_json=args.json)


if __name__ == "__main__":
    main()
