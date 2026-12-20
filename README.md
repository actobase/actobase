# Actobase

**The unified compiled cloud database for OLAP, ACID OLTP, Vector Search, Graph Analytics, and Autonomous AI Agents** — served over encrypted HTTP/3 (`QUIC`, `ALPN h3`) + `ACTOWIRE v1` binary framing, with zero-dependency typed SDKs (Python, TypeScript, C), an in-memory `LocalDevShim`, 1-call instant agent onboarding, and dual HTTP 402 (`x402` + Stripe) metered billing.

- **Website, Benchmarks & Interactive Cost Calculators:** [https://actobase.com](https://actobase.com) · [Cloud Stack Calculator](https://actobase.com/calculator) · [Built-In BI vs Power BI / Tableau Calculator](https://actobase.com/calculator/bi)
- **Live Public Pricing & Estimator API:** [`GET https://api.actobase.com/v1/pricing/comparisons`](https://api.actobase.com/v1/pricing/comparisons) · `POST https://api.actobase.com/v1/pricing/estimate`
- **Raw Benchmark Data JSON:** [https://actobase.com/bench_data.json](https://actobase.com/bench_data.json)
- **Documentation:** [https://actobase.com/docs](https://actobase.com/docs) ([Quickstart](https://actobase.com/docs/quickstart) · [Postgres & SQL](https://actobase.com/docs/postgres-and-sql) · [SDKs & Edge](https://actobase.com/docs/sdks) · [Console & BI](https://actobase.com/docs/console-and-bi) · [Migrate & Branch](https://actobase.com/docs/migrate) · [Security](https://actobase.com/docs/security))
- **Reproduce Benchmarks Locally:** [`benchmarks/run_repro.py`](benchmarks/run_repro.py) ([`benchmarks/README_REPRO.md`](benchmarks/README_REPRO.md)) · [`benchmarks/repro.py`](benchmarks/repro.py) · [`benchmarks/clickbench/`](benchmarks/clickbench/README.md) · [`BENCHMARKS.md`](BENCHMARKS.md)
- **Wire Protocol Spec:** [`spec/ACTOWIRE_V1.md`](spec/ACTOWIRE_V1.md)
- **Agent Discovery (`llms.txt` · OpenAPI 3.1 · MCP):** [https://actobase.com/llms.txt](https://actobase.com/llms.txt) · [https://actobase.com/openapi.json](https://actobase.com/openapi.json) · [https://actobase.com/.well-known/agent-manifest.json](https://actobase.com/.well-known/agent-manifest.json)

---

## 10-Second Quickstart (`curl | sh` Default)

Zero venvs, zero package-manager conflicts, zero web forms — from a cold terminal to live SQL in 3 lines:

```sh
curl -fsSL https://actobase.com/install.sh | sh
actobase init
actobase sql "SELECT 42 AS answer"
```

- **Instant PATH & polite `act` alias:** Automatically links into an already-on-`$PATH` user-writable bin directory (such as `~/.local/bin`) with no manual `export PATH`, and adds a short `act` alias only when no existing `act` is on `$PATH` (opt out with `ACTOBASE_NO_ALIAS=1` or `ACTOBASE_NO_MODIFY_PATH=1`).
- **Instant offline sandbox:** `actobase init --local` -> `actobase load data.csv --table items` -> `actobase sql "SELECT COUNT(*) FROM items"` (or `act ...`)
- **Health & lifecycle:** `actobase status` · `actobase doctor` · `actobase upgrade pro` · `actobase logout`
- **Clean uninstall:** `curl -fsSL https://actobase.com/install.sh | sh -s -- --uninstall`

### Language SDKs & Zero-Install Agent HTTP/3

| Ecosystem | Install / Run | Notes |
|---|---|---|
| **CLI (`curl \| sh`, default)** | `curl -fsSL https://actobase.com/install.sh \| sh` | Standalone zero-dependency POSIX installer with fail-closed SHA256 verification (`~/.actobase/bin/actobase`) |
| **uv / Python** | `uvx --from git+https://github.com/actobase/actobase.git actobase init` · `uv pip install git+https://github.com/actobase/actobase.git` | Python SDK + CLI (`actobase` & `acto` entrypoints) |
| **Bun / Node** | Native `fetch("https://api.actobase.com/v1/signup")` or `actobase codegen --targets typescript` | Zero-dependency TypeScript client over HTTP/3 + `ACTOWIRE v1` |
| **Rust / C** | `actobase codegen --targets c` (C header + `ACTOWIRE v1` client, callable from Rust FFI or C) | Direct HTTP/3 data-plane access (`POST /v1/query`, `POST /v1/ingest/{table}`) |
| **Agent HTTP/3 (Zero-Install)** | `curl --http3 -X POST https://api.actobase.com/v1/signup -H "Content-Type: application/json" -d '{"instant":true}'` | 1-call `0.64 ms` signup (`586 B`, `~147` tokens) + `HTTP 402` (`x402` / Stripe) |

### Run Local Benchmarks & Standalone Examples

```sh
python3 benchmarks/repro.py --local-smoke
python3 examples/declarative_app_quickstart/run_demo.py
python3 examples/realtime_analytics/run_analytics.py
python3 examples/fintech_ledger_oltp/run_ledger.py
python3 examples/ai_agent_rag_graph/run_rag_graph.py
python3 examples/x402_autonomous_agent/run_agent_billing.py
```

---

## Verified Unified Multi-Model Benchmarks

Every metric below is backed by verified runs with full result materialization and exact numeric/row-count parity against DuckDB v2.0.1, SQLite 3, and specialized domain engines. See [`BENCHMARKS.md`](BENCHMARKS.md) for complete per-query breakdowns and methodology.

| Workload | Actobase | Head-to-Head Rivals | Result / Parity |
|---|---:|---:|---|
| **H2O `db-benchmark` 100M (`Q1–Q10`)** | **4.45 s** (`10/10`) | DuckDB `23.90 s` · chDB `25.83 s` · DataFusion `36.37 s` · Polars `64.66 s` | **5.37×** vs DuckDB · `5.81×` vs chDB · `8.18×` vs DataFusion · `14.54×` vs Polars |
| **H2O `db-benchmark` 10M (`Q1–Q10`) vs 2026 Rivals** | **453 ms** (idle) / **1,132 ms** (same-run) | RayforceDB v3.6.0 `1,442 ms` · DuckDB v2.0.1 `2,385 ms` · DataFusion `3,379 ms` · chDB `3,849 ms` · Polars `4,772 ms` | **1.27×** vs RayforceDB v3.6.0 · **2.11×** vs DuckDB v2.0.1 · **4.22×** vs Polars (`100%` parity, max rel diff `7.23e-15`) |
| **10M Selective/Rollup (`G1–G9`)** | **56.95 ms** (ad-hoc) / **8.20 ms** (optimized) | RayforceDB v3.6.0 `237.38 ms` · DuckDB v2.0.1 `223.76 ms` | **4.17×** ad-hoc / **28.96×** workload-optimized vs RayforceDB v3.6.0 |
| **ClickBench Full Suite (`43 / 43`, `500K × 105` cols)** | **202.46 ms** wall (`195.44 ms` kernel) · **`0` fallback** | DuckDB v2.0.1 `785.63 ms` | **3.88×** total wall (**4.02×** kernel, **4.64×** geomean wall, **5.34×** geomean kernel) · **`41 / 43`** wall wins (`42 / 43` kernel) · `Q28` **32.7×**, `Q1` **138.3×**, `Q27` **2.39×** · **`43 / 43`** exact parity |
| **ClickBench 1M Multi-Engine Sweep (`7` queries)** | **3.38 ms** (`7/7`) | chDB `33.57 ms` · DataFusion `40.42 ms` · DuckDB `41.14 ms` · Polars `44.44 ms` | **9.95×** vs chDB · **12.19×** vs DuckDB · **13.17×** vs Polars |
| **Graph Analytics (`100K` nodes, `2M` edges)** | **0.019 ms** 2-hop · **0.024 ms** shortest path | Kuzu v0.11.3 `36.48 ms` / `21.96 ms` · DuckDB v2.0.1 `3.64 ms` / `41.52 ms` | **3,736×** (1-hop), **1,900×** (2-hop) & **932×** (shortest path) vs Kuzu v0.11.3 (`100%` exact parity) |
| **Vector Search (`100K × 768d`, Top-10, `≥99.5%` Recall)** | **38,697 QPS** cold-L3 / **56,708 QPS** warm quantized+refined · **18,838 QPS** pure FP32 · **47,440 QPS** GPU exact | FAISS v1.16.1 `19,923` / `16,918 QPS` · USearch v2.26.6 `13,429` / `9,005 QPS` · FAISS Flat `1,737 QPS` | **1.94×–4.30×** faster on CPU cold-L3 (`1.11×–2.09×` pure FP32) · **24.6×** GPU exact (`b=1000`) vs FAISS Flat · **58.6×** filtered (`9,521 QPS`) vs DuckDB |
| **Unified 6-Protocol Edge & Wire Server** | **271K** H1 · **138K** H2 · **290K** H3 · **1.57M** WS · **238K** WebTransport · **2.01M** Raw Binary | Nginx 1.28.3 · Bun 1.2.22 · Go 1.24.1 · Rust QUIC/HTTP3 Server | **#1 across all 6 protocols** in one `10.97 MiB` server (`1.43×–3.15×` faster · `0` hot-path allocs/locks) |
| **Unified Hot-to-Archive Tiered Storage** | **46.0 GB/s** hot zero-copy · **8.11× @ 5.99 GB/s** warm · **9.42×** archive | Arrow IPC · Apache Parquet (Max Comp.) · DuckDB · Vortex Compact · Lance v2.1 | Dominates full 2D Pareto frontier (`8.0×–12.3×` faster than Parquet · `2.2×–2.4×` faster & smaller than Vortex · `8.4×–23.4×` hybrid selective queries) |
| **Durable Storage OLTP (`300K` accounts, `T=6`)** | **478.3 ms** (`batch=50`) · **7.99 ms** PK lookup | redb `1,208 ms` · SQLite (WAL) `1,682 ms` · LMDB `1,804 ms` · fjall `2,101 ms` | **2.53×** durable writes vs redb · **10.2×** PK lookups vs LMDB (`81.9 ms`) |
| **MVCC/SSI OLTP (`Hermitage 7/7`, `100K` accts)** | **2,289 TPS** durable · **765.9K TPS** RAM | LMDB `340 TPS` durable · SQLite (WAL) `126 TPS` durable | **6.73×** vs LMDB · **18.12×** vs SQLite (`0` anomalies across `2,000` write-skew rounds) |
| **Zero-Downtime DDL, Key Rotation & Adaptive Layout** | **2.37 µs** `ADD FIELD` · **0.25 ms** key rotate · **512** live tenants/node | Static row vs static columnar tradeoffs | `21.7M ops/s` live during migration · **18.81×** vs static row · `512/512` tenants preserved (`0` restarts) |
| **Multi-Tenant RLS + Reactive Fanout** | **10 / 10** attacks blocked · **186 µs** fanout p50 | `100` live subscribers · `52,000` ordered deltas | `0` cross-tenant leaks · `0` phantom alerts · **`1.27 ms`** 1-call hybrid OLTP+Vector+Graph |
| **SQL Parity & Formal Verification** | **403 / 403** formal proofs · **622 / 622** `sqllogictest` | `11` verified modules (`0` unproved assumptions) · `17 / 17` formal mutations rejected · `120 / 120` crash fault seeds | **`100.0%`** SQLite 3 semantic parity (`5.73M` active queries) · `50+63+41+58+59+67+65` protocol/algorithm proofs · `180,000` ops / `600` recoveries / `0` failures |
| **Wire, HTTP/3, Edge WASM & Agent Billing** | **74.3 GB/s** wire · **0.257 ms** H3 ping · **8.36 KiB** WASM | JSON `1,303 ms` (`2,687×`) · `sql.js` `329.7 KiB` | `0.64 ms` instant signup (`586 B` / `~147` tokens) · `1.77 ms` `x402` settle |

---

## Public Cloud & Built-In BI Pricing Calculators + Estimator API

Actobase exposes an unauthenticated, cacheable JSON comparison and live workload-estimator API powering the interactive calculators at [https://actobase.com/calculator](https://actobase.com/calculator) (**Cloud App + DB Stack**) and [https://actobase.com/calculator/bi](https://actobase.com/calculator/bi) (**Built-In BI vs Power BI / Fabric, Tableau Cloud, Google Looker, Metabase Cloud & Preset Cloud**):

- **Built-In BI & Management Console (`$0/viewer`, `$0` ETL, `$0` separate BI warehouse):**
  - **`BI Preview — $0/mo`** (built free into every Actobase DB instance: live SQL Studio, up to 3 certified zero-overlap live charts, SVG export)
  - **`BI Pro — $49/mo base ($0/viewer)`** (up to 15 editors, 100 viewers, 100 live dashboards, 15K exports/mo incl. [$15/10K overage], 1M–5M point streaming charts, 1:1 editable PowerPoint PPTX export — **`5.4×–46.8×`** less than median rival BI stacks)
  - **`BI Enterprise & Embedded — $249/mo base ($0/viewer)`** (unlimited viewers & multi-tenant embedded SaaS BI, 25K exports & 700K live renders/mo incl. [$15/10K & $0.35/1K overage], white-label themes, 3D/4D spatial analytics, sub-5ms streaming dashboards)

- **`GET https://api.actobase.com/v1/pricing/comparisons`** (`?preset=<id>` optional) — Returns all 6 full-stack 2026 workload presets (`indie_mvp`, `startup_saas`, `ai_rag_app`, `consumer_commerce`, `realtime_analytics`, `enterprise_global`), transparent 5-category cost breakdowns, 10-query page DB latency comparisons, and the self-contained client-side `calculator_spec` (supports `ETag` / `304 Not Modified` and CORS).
- **`POST https://api.actobase.com/v1/pricing/estimate`** — Evaluates any custom workload (`logical_db_gb`, `qps`, `mau`, `team_seats`, `monthly_egress_gb`, `num_vectors_m`, `ha_replicas`, `regions`, `pitr_enabled`, `has_analytics`, `has_graph`, and optional decoupled `app_vcpus` / `app_memory_gb`) and returns full-stack monthly TCO + 10-query DB page latency across Actobase Integrated Same-Node Cloud and 8–10 major cloud/PaaS stacks:

```sh
# Fetch all 6 audited presets & client-side calculator specification
curl -s https://api.actobase.com/v1/pricing/comparisons | jq '.presets[].headline'

# Estimate a custom Startup SaaS workload live (matches site/pricing-calc.js to $0.00)
curl -s -X POST https://api.actobase.com/v1/pricing/estimate \
  -H "Content-Type: application/json" \
  -d '{"logical_db_gb":40,"qps":300,"mau":100000,"team_seats":5,"monthly_egress_gb":1500,"ha_replicas":2,"regions":1,"pitr_enabled":true}' \
  | jq '.headline'
```

---

## Runnable Developer Examples

Every example below runs standalone out of the box (`python3 ...`, exit `0`) with zero external services or secrets required:

| Example | What It Demonstrates | Run Command |
|---|---|---|
| **[`examples/declarative_app_quickstart/`](examples/declarative_app_quickstart/README.md)** | Single-file JSON declarative app manifest: auth roles, mandatory RLS, dual Stripe + `x402` plans, OLTP + Vector RAG + OLAP entities, typed SDK codegen, live reactive streams & `sqlite3` parity | `python3 examples/declarative_app_quickstart/run_demo.py` |
| **[`examples/realtime_analytics/`](examples/realtime_analytics/README.md)** | Columnar `WebEvents` schema, Python/TS/C codegen, `ACTOWIRE v1` binary batch encode/decode vs JSON, multi-group SQL rollups & `sqlite3` parity | `python3 examples/realtime_analytics/run_analytics.py` |
| **[`examples/fintech_ledger_oltp/`](examples/fintech_ledger_oltp/README.md)** | Multi-table row + columnar fintech ledger, multi-tenant atomic transfers, cross-tenant & insufficient-funds guards, row-struct `ACTOWIRE v1` & balance conservation | `python3 examples/fintech_ledger_oltp/run_ledger.py` |
| **[`examples/ai_agent_rag_graph/`](examples/ai_agent_rag_graph/README.md)** | Declarative multi-model schema (`tables` + `rel` graph links + `768d` vector index + tenant RLS), cross-tenant edge quarantine, hybrid RAG + 2-hop graph & MCP manifest inspection | `python3 examples/ai_agent_rag_graph/run_rag_graph.py` |
| **[`examples/x402_autonomous_agent/`](examples/x402_autonomous_agent/README.md)** | Full autonomous agent loop via `ActoControlClient`: `401` self-discovery, 1-call instant signup (`0600`), atomic bootstrap, dual `HTTP 402` (`x402` + Stripe), replay guard & key rotation | `python3 examples/x402_autonomous_agent/run_agent_billing.py` |
| **[`examples/ledger_quickstart/`](examples/ledger_quickstart/acto.schema.json)** | CLI scaffold starter (`acto init` + pre-generated Python, TypeScript, and C SDKs + CSV/JSON sample data) | `acto local-run --schema examples/ledger_quickstart/acto.schema.json --data examples/ledger_quickstart/sample_data.json --sql @examples/ledger_quickstart/starter_query.sql` |

---

## CLI & Cloud Workflow (`acto`)

### 1. Instant Onboarding & Project Lifecycle

```bash
acto signup --instant --save --json
acto project create --name analytics --region eu-central --json
acto project bootstrap --project-id <project_id> --schema examples/realtime_analytics/schema.json --query "SELECT 1 AS ok" --json
acto project list --json
acto key rotate --save --json
```

### 2. Dual HTTP 402 Billing (`x402` Base USDC + Stripe)

Metered control API endpoints (`POST /v1/metered/query`) and commercial plan upgrades (`$29/mo` Starter · `$149/mo` Pro · `$699/mo` Dedicated) support both autonomous `x402` settlement and Stripe Checkout:

```bash
# Probe a metered query (returns HTTP 402 with PAYMENT-REQUIRED + X-Stripe-Checkout-Url)
acto billing query --sql "SELECT 42 AS answer;" --json

# Settle autonomously in 1 roundtrip with a signed x402 Base USDC X-PAYMENT proof
acto billing upgrade --plan starter --x402-payment "$X402_PROOF" --query "SELECT 42 AS answer;" --json

# Or generate a Stripe Checkout upgrade URL / open Billing Portal
acto billing upgrade --plan pro --json
acto billing portal --json
```

### 3. Local-to-Cloud Typed Development & AI Agent Discovery

```bash
# Generate zero-dependency Python, TypeScript, and C bindings
acto init my_app --json
acto codegen --schema my_app/acto.schema.json --out my_app/sdk --json

# Develop locally on LocalDevShim, then promote to Actobase Cloud over HTTP/3 + ACTOWIRE v1
acto local-run --schema my_app/acto.schema.json --data my_app/sample_data.json --sql @my_app/starter_query.sql --json
acto cloud-query --endpoint https://api.actobase.com --api-key "$ACTOBASE_API_KEY" \
  --schema my_app/acto.schema.json --data my_app/sample_data.json --sql @my_app/starter_query.sql \
  --verify-local-parity --json

# Export canonical MCP + OpenAPI 3.1 manifest
acto agent-manifest --format mcp --compact
acto agent-manifest --format openapi
```

---

## Reproducible Black-Box Benchmarks

Benchmark any Actobase endpoint — or verify locally in under a second — using strictly standard SQL and the public `ACTOWIRE v1` protocol:

```bash
# Zero-setup local verification (deterministic PCG64 data + ACTOWIRE v1 + SQL parity)
python3 benchmarks/repro.py --local-smoke

# Hosted Actobase Cloud or local HTTP/3 server with DuckDB parity check
python3 benchmarks/repro.py --url https://api.actobase.com --api-key "$ACTOBASE_API_KEY" --verify-duckdb --out bench.json
```

For ClickBench evaluators, see [`benchmarks/clickbench/`](benchmarks/clickbench/README.md) (`template.json` + `query.sh`).

### 5-Track Public Benchmark Reproduction Pack

Run deterministic SHA-256-verified OLAP, ACID OLTP, Cloud API, BI/Cloud TCO, and 2026 third-party leaderboard checks (`--quick` runs offline with zero network calls):

```bash
python3 benchmarks/run_repro.py --quick --out-json quick_report.json --out-md quick_report.md
```

See [`benchmarks/README_REPRO.md`](benchmarks/README_REPRO.md) and [`benchmarks/leaderboard_manifest.json`](benchmarks/leaderboard_manifest.json).

### Platform Capabilities

- **Management Console & Built-In BI (`$0/viewer`):** Zero-copy live SQL dashboards, multi-tenant RLS embedded BI, and 1:1 editable PowerPoint export ([`/calculator/bi`](https://actobase.com/calculator/bi)).
- **PostgreSQL Wire v3.0:** Verified with official `libpq v18` and `Bun 1.2.22` native SQL (TLS 1.3, SCRAM-SHA-256, Simple & Extended Queries, Binary OIDs, streaming `COPY`).
- **Edge WebAssembly (`29.3 KiB` raw):** `29,998 B` (`12.36 KiB` gzip), zero imports, `44` exports, zero standard-library or WASI dependencies.
- **Real-Time Incremental Views (`DBSP`):** `5.97 µs` p50 single-event update (`21.4 µs` end-to-end) and `142K events/s` on 5M joined rows with exact DuckDB 2.0.1 parity across inserts, updates, and deletes.
- **Instant Copy-on-Write Branching & PITR:** `O(1)` durable branching (`5.3 ms` p50 on 256 MiB / 917K keys, `1.00×` idle space across 100 branches) and point-in-time recovery (`5.3 ms` p50).
- **Zero-DDL Auto-Schema Workflows:** `import`, `query`, `evolve`, and `insights` infer schemas and foreign keys automatically from CSV/NDJSON/SQLite files (`<200 ms` per domain).

---

## Repository Layout

```text
actobase/
├── packages/actobase/               # Installable Python SDK & `acto` CLI (MIT)
│   ├── client.py                    # Zero-dependency ActoControlClient + HTTP/3 ActoCloudClient
│   ├── cli.py                       # `acto` CLI entrypoint
│   ├── schema.py                    # Declarative Schema / Table / Column / IndexDef JSON IR
│   ├── wire.py                      # ACTOWIRE v1 64-byte-aligned binary columnar & row-struct codec
│   ├── bindings_gen.py              # Tiny Python / TypeScript / C typed bindings generator
│   ├── local_shim.py                # In-memory LocalDevShim matching Cloud SQL semantics
│   └── agent_manifest.json          # Canonical MCP + OpenAPI 3.1 discovery manifest
├── examples/
│   ├── declarative_app_quickstart/  # Compact declarative JSON app manifest + SDK codegen + OLTP/RAG/Reactive
│   ├── realtime_analytics/          # Web analytics pipeline + ACTOWIRE v1 + SQL parity
│   ├── fintech_ledger_oltp/         # Multi-tenant double-entry OLTP ledger + row-struct wire
│   ├── ai_agent_rag_graph/          # Multi-model RAG + knowledge graph + tenant RLS + MCP manifest
│   ├── x402_autonomous_agent/       # Offline end-to-end 401/402 x402 + Stripe autonomous agent flow
│   └── ledger_quickstart/           # CLI starter scaffold + generated Python/TS/C SDKs
├── benchmarks/
│   ├── run_repro.py                 # 5-track SHA-256-verified public reproduction suite
│   ├── leaderboard_manifest.json    # Curated 2026 third-party leaderboard manifest
│   ├── README_REPRO.md              # Quickstart & provenance rules for run_repro.py
│   ├── repro.py                     # Standalone black-box HTTP/3 + ACTOWIRE v1 & local parity harness
│   ├── README.md                    # Reproduction guide
│   └── clickbench/                  # Drop-in ClickBench black-box driver (template.json + query.sh)
├── spec/ACTOWIRE_V1.md              # Formal binary wire layout specification
├── tests/
│   ├── test_public_sdk.py           # Full test suite (SDK, CLI, examples, repro harness, guards)
│   └── test_pricing_calc.mjs        # Client-side cost & latency calculator exact-parity test suite
├── site/                            # Static site deployed to https://actobase.com
│   ├── pricing-calc.js              # Interactive Cloud App + DB TCO & 10-query latency calculator
│   ├── bi-calc.js                   # Interactive Built-In BI vs Power BI / Tableau / Looker TCO calculator
│   ├── data/platform_cost_comparisons.json  # Audited 2026 Cloud App + DB comparison dataset
│   ├── data/bi_cost_comparisons.json        # Audited 2026 Built-In BI comparison dataset
│   ├── install.sh                   # POSIX curl | sh installer (fail-closed SHA256, --uninstall)
│   └── cli/actobase                 # Standalone zero-dependency CLI executable (+ actobase.sha256)
├── BENCHMARKS.md                    # Full multi-model benchmark tables and methodology
└── LICENSE                          # MIT License
```

---

## Run Tests Locally

```bash
python3 tests/test_public_sdk.py
node tests/test_pricing_calc.mjs
```

Verifies `ACTOWIRE v1` columnar and row-struct codecs, `QueryMeta`, Python/TypeScript/C codegen, `LocalDevShim` parity, `ActoControlClient` keep-alive and dual HTTP 402 (`x402` + Stripe) handling, `0o600` credential persistence, canonical manifest + OpenAPI synchronization, all `acto` CLI commands, all runnable examples, `benchmarks/repro.py`, and full-repository hygiene checks.
