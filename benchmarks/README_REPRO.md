# Actobase Public Benchmark Reproduction Suite

Ultra-friendly, black-box reproduction harness for verifying Actobase OLAP
analytics, durable ACID OLTP transfers, cloud HTTP SQL latency, public 2026
BI/cloud TCO calculator determinism, and published third-party 2026 leaderboards
with exact SHA256 result checksum verification and zero proprietary server
source required.

## 3-Line Quickstart

```bash
act init
python3 run_repro.py --all --out-json bench_report.json --out-md bench_report.md
python3 -c "import json; r=json.load(open('bench_report.json')); assert r['all_checks_passed']; print('ALL CHECKSUMS VERIFIED')"
```

## Fast Offline Smoke Verification (Zero Network Calls)

Run all 5 tracks locally in a few seconds using deterministic seeded datasets
(50,000 OLAP rows, 400 durable SQLite WAL transfers, local `127.0.0.1` loopback
reference harness, public TCO calculator determinism check, and 2026 leaderboard
manifest validation):

```bash
python3 run_repro.py --quick --out-json quick_report.json --out-md quick_report.md
```

## Benchmark Any Live Actobase Cloud or Local Endpoint

Point `run_repro.py` at Actobase Cloud or your own local black-box endpoint via
environment variables (API keys are sent only in HTTP `Authorization` headers
and are never logged or written to JSON/Markdown outputs):

```bash
export ACTOBASE_ENDPOINT="https://api.actobase.com"
export ACTOBASE_API_KEY="your-api-key"
python3 run_repro.py --all --health-path /healthz --out-json cloud_report.json --out-md cloud_report.md
```
Note: Track 1/3 remote parity queries expect the deterministic `events` table to be preloaded on the target endpoint; `--api-key` refuses plain `http://` to non-loopback hosts and disables redirect following so bearer headers cannot leak across origins.

## What Each Track Verifies

| Track | Scope | Verification Invariant | Provenance Class |
|---|---|---|---|
| **Track 1 — OLAP** | ClickBench-style deterministic dataset (`1M` full / `50K` quick), 6 aggregate/group-by/distinct/having SQL queries | 100% exact canonical SHA256 row checksum parity across DuckDB, SQLite 3, and configured endpoint | `same_host_verified_local` |
| **Track 2 — OLTP** | Durable ledger debit/credit transfers + point lookups in SQLite 3 WAL mode (`synchronous=FULL`) | Exact ACID balance sum conservation, zero negative balances, exact ledger row count | `same_host_verified_local` |
| **Track 3 — Cloud API** | `/healthz` + 20 warm SQL HTTP round-trips | Exact SHA256 checksum parity vs direct SQL reference (`p50`/`p95`/`p99` ms + QPS) | `live_cloud_api` or `local_loopback_reference_harness` |
| **Track 4 — BI & Cloud TCO** | Actobase Built-In BI vs Power BI, Tableau, Looker, Metabase, Preset on 2026 published list rates | Exact `$0.00` calculator determinism across repeated runs + `$0.00` external ETL/warehouse tax on Actobase | `public_list_rate_card_calculator` |
| **Track 5 — SOTA Leaderboards** | Curated 2026 reference manifest (`leaderboard_manifest.json`): ClickBench (`EC2 c6a.4xlarge`), H2Oai/DuckDB `db-benchmark`, RayforceDB published bench, OLTP public anchors | Strict hardware-class separation (`no_cross_hardware_mixing: true`); never divides timings across different hardware classes | `published_third_party_reference` |

## Provenance & Fairness Rules

1. **No Cross-Hardware Speedup Mixing:** Published third-party leaderboard
   numbers (`ClickBench EC2 c6a.4xlarge`, `db-benchmark`, `RayforceDB` bench) are
   labeled `published_third_party_reference` with exact source URLs, dates, and
   hardware classes — never mixed into speedup ratios against local developer
   runs.
2. **Cold vs Warm Transparency:** Track 1 reports both cold uncached first-run
   timings and warm median timings separately, alongside host `cpu_count`,
   `memory_total_gib`, and `load_avg_1m_5m_15m`.
3. **Deterministic Reproducibility:** Every synthetic dataset uses a pinned
   SplitMix64 generator (`--seed 20261219`), producing bit-for-bit identical rows
   and SHA256 dataset digests across Python and NumPy environments.

## Running the Automated Verification Suite

```bash
python3 -B -m unittest -v test_public_bench_pack.py
```
