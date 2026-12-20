# Actobase

**One database & app platform for analytics, ACID transactions, vector search, graphs, built-in `$0/viewer` BI, instant database branches, and AI agents** — with drop-in Postgres client compatibility (`libpq v18`, Bun SQL), zero-dependency SDKs (Python, JavaScript/TypeScript, Rust, Go, C), and a 10-second `curl | sh` quickstart.

[![Website](https://img.shields.io/badge/site-actobase.com-ff4d1c)](https://actobase.com)
[![Docs](https://img.shields.io/badge/docs-actobase.com%2Fdocs-18181f)](https://actobase.com/docs)
[![Benchmarks](https://img.shields.io/badge/benchmarks-reproducible-34d399)](https://actobase.com/benchmarks)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

- **Site & Calculators:** [actobase.com](https://actobase.com) · [Cloud Stack Calculator](https://actobase.com/calculator) · [Built-In BI Calculator](https://actobase.com/calculator/bi)
- **Comparisons, Use Cases & Guides:** [Compare (`/vs/`)](https://actobase.com/vs/) · [Use Cases (`/use-cases/`)](https://actobase.com/use-cases/) · [Migration Guides (`/guides/`)](https://actobase.com/guides/)
- **Documentation:** [Quickstart](https://actobase.com/docs/quickstart) · [Postgres & SQL](https://actobase.com/docs/postgres-and-sql) · [SDKs & Edge](https://actobase.com/docs/sdks) · [Console & BI](https://actobase.com/docs/console-and-bi) · [Migrate & Branch](https://actobase.com/docs/migrate) · [Security](https://actobase.com/docs/security)
- **Live Pricing & Data APIs:** [`GET /v1/pricing/comparisons`](https://api.actobase.com/v1/pricing/comparisons) · `POST /v1/pricing/estimate` · [`/bench_data.json`](https://actobase.com/bench_data.json)
- **AI-Agent Discovery:** [`llms.txt`](https://actobase.com/llms.txt) · [`openapi.json`](https://actobase.com/openapi.json) · [`agent-manifest.json`](https://actobase.com/.well-known/agent-manifest.json) · [Wire Spec (`ACTOWIRE v1`)](spec/ACTOWIRE_V1.md)

---

## 10-Second Quickstart

Zero venvs, zero package-manager conflicts, zero web forms — from a cold terminal to live SQL in 3 commands:

```sh
curl -fsSL https://actobase.com/install.sh | sh
actobase init
actobase sql "SELECT 42 AS answer"
```

- **Instant PATH & polite `act` alias:** Links into a user-writable `$PATH` directory (such as `~/.local/bin`) with fail-closed SHA256 verification and adds a short `act` alias only when no existing `act` is on `$PATH` (opt out with `ACTOBASE_NO_ALIAS=1` or `ACTOBASE_NO_MODIFY_PATH=1`).
- **Offline CSV sandbox:** `actobase init --local && actobase load data.csv --table items && actobase sql "SELECT COUNT(*) FROM items"`
- **Lifecycle & clean uninstall:** `actobase status` · `actobase doctor` · `curl -fsSL https://actobase.com/install.sh | sh -s -- --uninstall`

---

## Install & SDK Matrix (Zero External Dependencies)

Registry packages are staged in `packages/` under MIT license; install directly from GitHub or use the local source directories below:

| Language / Surface | Install / Use Today | Directory |
|---|---|---|
| **CLI (`curl \| sh`, default)** | `curl -fsSL https://actobase.com/install.sh \| sh` | [`site/install.sh`](site/install.sh) |
| **Python SDK + CLI** | `uvx --from git+https://github.com/actobase/actobase.git actobase init` · `uv pip install git+https://github.com/actobase/actobase.git` | [`packages/actobase/`](packages/actobase/) |
| **JavaScript / TypeScript (`@actobase/sdk`)** | `import { ActobaseClient } from "./packages/actobase-js/index.mjs"` (Node >= 20, Bun >= 1.2) | [`packages/actobase-js/`](packages/actobase-js/) |
| **Rust (`actobase` crate)** | `actobase = { git = "https://github.com/actobase/actobase.git", package = "actobase" }` | [`packages/actobase-rs/`](packages/actobase-rs/) |
| **Go (`actobase-go`)** | `packages/actobase-go` (`go test ./...`; standalone `github.com/actobase/actobase-go` mirror pending) | [`packages/actobase-go/`](packages/actobase-go/) |
| **Docker (CLI & SDK)** | `docker build -f Dockerfile.client -t ghcr.io/actobase/actobase:2.1.2 .` | [`Dockerfile.client`](Dockerfile.client) |
| **Postgres Wire v3.0** | Connect directly with `libpq v18` or `Bun 1.2.22` native SQL (TLS 1.3, SCRAM-SHA-256, streaming `COPY`) | [Docs](https://actobase.com/docs/postgres-and-sql) |
| **Zero-Install Agent HTTP/3** | `curl --http3 -X POST https://api.actobase.com/v1/signup -H "Content-Type: application/json" -d '{"instant":true}'` | `0.64 ms` p50 · `586 B` (`~147` tokens) |

---

## Why Teams Consolidate onto Actobase

- **Lower monthly bills (2025/2026 published list rates, open JSON API):**
  - **Growing B2B SaaS** (`100K` users, `40 GB`, `300 QPS`, Multi-AZ HA, `1.5 TB` egress): **`$221.42/mo`** (`3.4 ms` for 10 sequential DB queries/page) vs Supabase `$603.00` (`69 ms`), Vercel Pro + Supabase `$900.32` (`100 ms`), Vercel Pro + Neon `$1,181.62` (`110 ms`).
  - **Built-in zero-copy BI (`$0/viewer`, `$0` ETL, editable PowerPoint export):** Preview **`$0/mo`**, Pro **`$49/mo`** (15 editors, 100 viewers, 100 dashboards), Enterprise & Embedded **`$249/mo`** (unlimited viewers). On a 100-person team: **`$49/mo`** vs Power BI `$2,043`, Metabase `$2,043`, Preset `$2,543`, Tableau `$2,746`, Looker `$8,693`.
  - **AI RAG + graph** (`5M x 768d` vectors): **`$162.53/mo`** vs Vercel + Neon + Pinecone `$1,490.43`.
  - **Real-time analytics** (`5.5 TB`, `2,500 QPS`): **`$2,355.65/mo`** vs ClickHouse Cloud + Aurora + app `$14,724.77`, Snowflake + Aurora + app `$26,990.12`.
  - **Where rivals are cheaper (published plainly):** At tiny hobby scale, Supabase (`$25.00`) and Railway (`$37.95`) beat our `$41.73` preset. Self-managed bare-metal DIY is cheaper on raw infra for 5.5 TB analytics (`$2,038.87` vs `$2,355.65`), Marketplace (`$1,721.31` vs `$1,760.64`), and Global Enterprise (`$86,660` vs `$91,209.68`).
- **One engine instead of five boxes:** Analytics, strict-serializable transactions, vector search, graph lookups, live updating views (`5.97 µs`/event on `5M` joined rows), instant copy-on-write database branches (`5.3 ms` on `256 MiB`, `1.00×` idle space across 100 branches), and zero-import Edge WebAssembly (`29.3 KiB` raw / `12.36 KiB` gzipped; minimal runtime `8.36 KiB` gzipped vs `329.7 KiB` `sql.js` and `8.78 MiB` `duckdb-wasm`).
- **Built-in AI-agent onboarding & dual billing:** `0.64 ms` instant signup, `POST /v1/metered/query` dual `HTTP 402` (`x402` Base USDC `1.77 ms` settle + Stripe Checkout), and live `/llms.txt` + OpenAPI 3.1 + MCP manifests. Commercial DB plans: Free `$0`, Starter `$19/mo`, Growth `$99/mo`, Scale `$349/mo`, Dedicated `$899+/mo` ($0/viewer).

---

## Verified Benchmarks (Wins & Losses Shown Plainly)

Measured on a dedicated 6-core Linux SSD workstation with full result materialization and exact parity checks against DuckDB v2.0.1, SQLite 3, Kuzu v0.11.3, FAISS v1.16.1, and USearch v2.26.6. See [`BENCHMARKS.md`](BENCHMARKS.md) for full per-query breakdowns and methodology.

| Workload | Actobase | Compared Engines | Notes & Parity |
|---|---:|---:|---|
| **100M-row GroupBy (`Q1–Q10`)** | **4.45 s** (`10/10`) | DuckDB `23.90 s` · chDB `25.83 s` · DataFusion `36.37 s` · Polars `64.66 s` | **5.37×** vs DuckDB · **14.54×** vs Polars (`100%` parity) |
| **43 web-traffic analytics queries (`ClickBench`, `500K × 105` cols)** | **202.46 ms** wall (`0` fallback) | DuckDB v2.0.1 `785.63 ms` | **3.88×** wall (**41/43** wins; losses `Q39 0.99×`, `Q41 0.51×`); `500K` rows, not `100M` hits |
| **Same-run 10M H2O (6 engines, 5 warm trials)** | **1,132 ms** GroupBy / **779 ms** Joins | RayforceDB v3.6.0 `1,442 ms` · DuckDB v2.0.1 `2,385 ms` / `734 ms` | **1.27×** GroupBy vs RayforceDB · **DuckDB wins joins (`0.94×`)** |
| **Durable transactions (fsync, Hermitage 7/7)** | **2,289 TPS** | LMDB `340 TPS` · SQLite (WAL) `126 TPS` | **6.73×** vs LMDB · **18.12×** vs SQLite (`0` anomalies in `2,000` rounds) |
| **Vector search (`100K × 768d`, Top-10, `≥99.5%` recall)** | **38,697 QPS** cold-L3 / **56,708** warm | FAISS v1.16.1 `19,923 QPS` · USearch v2.26.6 `9,005 QPS` | **1.94×–4.30×** cold-L3 · Filtered `10%` `9,521 QPS` (**58.6×** vs DuckDB) |
| **Graph traversal (`100K` nodes, `2M` edges)** | **0.019 ms** 2-hop / **0.024 ms** shortest path | Kuzu v0.11.3 `36.48 ms` / `21.96 ms` · DuckDB `3.64 ms` / `41.52 ms` | **1,900×** 2-hop & **932×** shortest path vs Kuzu (`100%` parity) |
| **Live updating views (`5M` joined rows)** | **5.97 µs**/event (`142K` events/s) | — | Exact DuckDB 2.0.1 parity on inserts, updates & deletes |
| **Instant copy-on-write branching (`256 MiB` / `917K` keys)** | **5.3 ms** p50 branch & PITR | — | `1.00×` idle space across `100` branches |
| **Binary wire (`ACTOWIRE v1`, `1M` rows)** | **36.02 MB** / **0.485 ms** (`74.3 GB/s`) | JSON `83.04 MB` / `1,303 ms` · PyArrow IPC `0.873 ms` | **2,687×** faster than JSON · **1.80×** faster than PyArrow IPC |
| **6-protocol server (`10.97 MiB` idle RSS)** | **271K** H1 · **138K** H2 · **290K** H3 · **1.57M** WS · **238K** WT · **2.01M** TCP | Nginx 1.28.3 · Bun 1.2.22 · Go 1.24.1 · Rust H3 | `1.24×–3.15×` faster across tested protocols |
| **Correctness & verification** | **403 / 403** proofs · **622 / 622** `sqllogictest` | `11` modules · `17 / 17` mutations rejected · `120 / 120` crash seeds | **`100.0%`** SQLite parity (`5.73M` queries) · `600` recoveries / `0` failures |

*Note on formal proofs:* Machine-checked proofs verify modeled protocol and algorithm invariants (`0` unproved assumptions, `0` custom axioms). Fixed-width hardware caps, OS/filesystem faults, and network timeouts are outside the mathematical model—which is why proofs sit alongside fuzzing and crash-recovery fault injection.

### Benchmark Hardware & Methodology

- **Local development workstation:** Intel Core i7-5820K (`6 cores / 12 threads`), `121 GiB` RAM, NVMe storage, Linux (`schedutil` governor, unpinned). Clearly distinguished from standardized quiet cloud runs.
- **Methodology:** Same-host symmetric interleaved A/B trials (`A, B, B, A`) reporting `min`, `median`, `IQR`, and `CV%` with explicit contention/variance flagging and exact result parity checks.
- **Standardized cloud reference profiles:** `AWS c6a.4xlarge` (official ClickBench comparability standard: 16 vCPU, 32 GiB RAM, 500 GiB gp3 NVMe), `Hetzner AX42` (bare-metal cost/performance reference: 8c/16t, 64 GiB DDR5), and `OVHcloud RISE-1` (EU SOC 2 / ISO 27001 bare-metal reference).

---

## Reproduce Benchmarks Locally

```sh
# 5-track SHA-256-verified public reproduction suite (offline with zero network calls)
python3 benchmarks/run_repro.py --quick --out-json quick_report.json --out-md quick_report.md

# Local smoke test (deterministic data + ACTOWIRE v1 + SQL parity in <1 s)
python3 benchmarks/repro.py --local-smoke

# Hosted Actobase Cloud or local HTTP/3 endpoint with DuckDB parity check
python3 benchmarks/repro.py --url https://api.actobase.com --api-key "$ACTOBASE_API_KEY" --verify-duckdb --out bench.json
```

See [`benchmarks/README_REPRO.md`](benchmarks/README_REPRO.md), [`benchmarks/leaderboard_manifest.json`](benchmarks/leaderboard_manifest.json), and [`benchmarks/clickbench/`](benchmarks/clickbench/README.md).

---

## Runnable Examples & Open vs Closed

Every example runs standalone with zero external services or secrets:

- [`examples/declarative_app_quickstart/run_demo.py`](examples/declarative_app_quickstart/README.md) — declarative schema, RLS, dual Stripe + `x402`, typed codegen & `sqlite3` parity
- [`examples/realtime_analytics/run_analytics.py`](examples/realtime_analytics/README.md) — columnar analytics, `ACTOWIRE v1` vs JSON & SQL parity
- [`examples/fintech_ledger_oltp/run_ledger.py`](examples/fintech_ledger_oltp/README.md) — multi-tenant atomic transfers & balance conservation
- [`examples/ai_agent_rag_graph/run_rag_graph.py`](examples/ai_agent_rag_graph/README.md) — multi-model RAG + graph + tenant RLS + MCP manifest
- [`examples/x402_autonomous_agent/run_agent_billing.py`](examples/x402_autonomous_agent/README.md) — `401`/`402` `x402` + Stripe autonomous agent flow
- [`examples/ledger_quickstart/`](examples/ledger_quickstart/acto.schema.json) — CLI scaffold with generated Python, TypeScript, and C SDKs

**Open vs closed:** The database server engine is proprietary. Everything in this repository — the Python, JS/TS, Rust, and Go SDKs, CLI, `ACTOWIRE v1` wire spec, bindings generator, `LocalDevShim`, examples, black-box benchmark harnesses, and cost calculator code/datasets — is **MIT-licensed** ([`LICENSE`](LICENSE)).

---

## Run Tests Locally

```sh
python3 tests/test_public_sdk.py
node tests/test_pricing_calc.mjs
cd packages/actobase-rs && cargo test --offline
cd packages/actobase-go && go test ./...
```
