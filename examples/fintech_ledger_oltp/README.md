# Multi-Tenant Fintech Ledger OLTP Example

This standalone example models a multi-tenant financial ledger combining transactional row storage (`Accounts`) with analytical columnar settlement logs (`Transfers`):

1. **Multi-Table Typed Schema (`schema.json`)** — defines `Accounts` (`layout: "row"`, secondary indices on `tenant_id` and `balance_cents`) and `Transfers` (`layout: "columnar"`).
2. **Atomic Double-Entry Invariants** — executes 2,000 transfers across 4 tenants (1,000 accounts), blocking cross-tenant transfer attempts and insufficient-funds debits while proving exact per-tenant conservation of funds (`sum(before) == sum(after)`).
3. **Dual `ACTOWIRE v1` Modes** — encodes `Accounts` in packed **row-struct** mode (`encode_row_structs`) and `Transfers` in **columnar** mode (`encode_columnar`), ingesting both directly via `ingest_wire`.
4. **Live SQL Reconciliation** — runs balance conservation, per-currency settlement volume, and high-value transfer SQL queries on `LocalDevShim` and verifies 100% numeric agreement against `sqlite3`.

## Run Locally

```bash
python3 examples/fintech_ledger_oltp/run_ledger.py
```

Structured JSON mode:

```bash
python3 examples/fintech_ledger_oltp/run_ledger.py --json
```

## Deploy to Actobase Cloud

```bash
actobase signup --instant --save --json
acto project create --name fintech-ledger --region eu-central --json
acto project bootstrap \
  --project-id <project_id> \
  --schema examples/fintech_ledger_oltp/schema.json \
  --query "SELECT 1 AS ok" --json
acto codegen --schema examples/fintech_ledger_oltp/schema.json --out ./ledger_sdk --json
```
