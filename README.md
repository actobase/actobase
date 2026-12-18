# Actobase

**The compiled cloud database over HTTP/3 (QUIC) + `ACTOWIRE v1`** — with zero-dependency typed SDKs (Python, TypeScript, C), an in-memory `LocalDevShim`, 1-call autonomous agent onboarding, and dual HTTP 402 (`x402` + Stripe) metered billing.

- **Website & Interactive Benchmarks:** [https://actobase.com](https://actobase.com)
- **Raw Benchmark Data JSON:** [https://actobase.com/bench_data.json](https://actobase.com/bench_data.json)
- **Agent Discovery (`llms.txt` · OpenAPI 3.1 · MCP):** [https://actobase.com/llms.txt](https://actobase.com/llms.txt) · [https://actobase.com/openapi.json](https://actobase.com/openapi.json) · [https://actobase.com/.well-known/agent-manifest.json](https://actobase.com/.well-known/agent-manifest.json)

---

## Verified Headline Benchmarks

All figures below match [`site/bench_data.json`](site/bench_data.json) and [`BENCHMARKS.md`](BENCHMARKS.md), verified with full result materialization and numeric parity checks against DuckDB and SQLite 3:

| Benchmark Suite | Actobase | Fastest Rival | Speedup / Parity |
|---|---:|---:|---|
| **H2O db-benchmark 100M (`Q1–Q10`)** | **4.45 s** (`10/10`) | DuckDB (`23.90 s`) | **5.37×** vs DuckDB · `5.81×` vs chDB · `8.18×` vs DataFusion · `14.54×` vs Polars |
| **H2O db-benchmark 10M (`Q1–Q10`)** | **453 ms** (`10/10`) | chDB (`2,223 ms`) | **4.91×** vs chDB · `5.54×` vs DuckDB · `5.80×` vs DataFusion · `9.94×` vs Polars |
| **H2O db-benchmark 10M (`J1–J5` Joins)** | **321 ms** (`5/5`) | chDB (`609 ms`) | **1.90×** vs chDB · `2.05×` vs DataFusion · `2.18×` vs DuckDB · `9.05×` vs Polars |
| **ClickBench 1M (`Q0–Q4`, `R1`, `Q12`)** | **3.38 ms** (`7/7`) | chDB (`33.57 ms`) | **9.95×** vs chDB · `11.98×` vs DataFusion · `12.19×` vs DuckDB · `13.17×` vs Polars + **`43/43`** verbatim SQL parity |
| **Durable NVMe OLTP (`6` cores, `batch=50`)** | **478.3 ms** | redb (`1,207.9 ms`) | **2.53×** vs redb · `3.52×` vs SQLite (WAL) · `3.77×` vs LMDB · `4.39×` vs fjall |
| **Primary-Key Point Lookups (`6` cores)** | **7.99 ms** | LMDB (`81.89 ms`) | **10.2×** vs LMDB (`300,000` accounts) |
| **SQLite 3 `sqllogictest` Corpus** | **622 / 622 files** | SQLite 3 oracle | **`100.0%` semantic parity** (`210,786/210,786` stmts · `5,729,092/5,729,093` active queries · `79.3K q/s` sustained / `580.4K q/s` peak) |
| **Differential Fuzzing & 3VL Invariants** | **1,000 / 1,000** | SQLite 3 oracle | **`100%` agreement** + `150 / 150` TLP 3VL invariant |
| **Formal Proofs & Crash Durability** | **50 formal proofs** | `120 / 120` fault seeds | `180,000` simulated ops · `600` crash recoveries · `0` data-safety failures |
| **`ACTOWIRE v1` Binary Wire (1M rows)** | **74.3 GB/s** (`0.485 ms`) | JSON (`1,303 ms`) | **`2,687×`** faster decode · `2.31×` smaller (`36.02 MB` vs `83.04 MB`) |
| **Encrypted HTTP/3 Cloud Latency** | **0.257 ms ping** | — | `0.698 ms` 100K-row query · `5.68 ms` 10M-row query (`ALPN h3`, TLS 1.3) |
| **Edge WebAssembly Runtime** | **8.36 KiB gz** | `sql.js` (`329.7 KiB`) | `12.7×` scan speedup on Node · `108.2×` on Bun (`8.78 MiB` `duckdb-wasm`) |
| **1-Call Agent Onboarding & HTTP 402** | **0.64 ms signup** | — | `586 B` (`~147` tokens) instant signup · `1.24 ms` (`672 B` / `~168` tokens) atomic project bootstrap · `1.77 ms` `x402` settle |

---

## Quickstart (`acto` CLI & Open SDK)

### Install

```bash
pip install git+https://github.com/actobase/actobase.git
```

### 1. 1-Call Instant Signup & Project Bootstrap

Provision a Free Sandbox tenant (`plan: "free"`, `billing_state: "unpaid"`), default project, bearer API key, HTTP/3 endpoint, and Stripe upgrade URL in one command — persisted locally with strict `0600` permissions:

```bash
acto signup --instant --save --json
acto project create --name analytics --region eu-central --json
acto project bootstrap --project-id <project_id> --schema my_app/acto.schema.json --query "SELECT 1 AS ok" --json
acto project list --json
acto key rotate --save --json
```

### 2. Dual HTTP 402 Billing (`x402` Base USDC + Stripe)

Metered control-plane endpoints (`POST /v1/metered/query`) and billed plan upgrades (`$29/mo` Starter · `$149/mo` Pro · `$699/mo` Dedicated) support both autonomous `x402` settlement and Stripe Checkout:

```bash
# Probe a metered query (returns HTTP 402 with PAYMENT-REQUIRED + X-Stripe-Checkout-Url)
acto billing query --sql "SELECT 42 AS answer;" --json

# Settle autonomously in 1 roundtrip with a signed x402 Base USDC X-PAYMENT proof
acto billing upgrade --plan starter --x402-payment "$X402_PROOF" --query "SELECT 42 AS answer;" --json

# Or generate a Stripe Checkout upgrade URL / open Billing Portal
acto billing upgrade --plan pro --json
acto billing portal --json
```

### 3. Local Development & Typed Client Bindings (Python, TypeScript, C)

Scaffold a starter project, emit zero-dependency typed bindings (`Python`, `TypeScript`, `C`), and run queries locally on `LocalDevShim` with identical SQL semantics to Actobase Cloud:

```bash
acto init my_app --json
acto codegen --schema my_app/acto.schema.json --out my_app/sdk --json
acto local-run \
  --schema my_app/acto.schema.json \
  --data my_app/sample_data.json \
  --sql @my_app/starter_query.sql --json
```

### 4. Promote to Actobase Cloud over HTTP/3 + `ACTOWIRE v1`

```bash
acto cloud-query \
  --endpoint https://api.actobase.com \
  --api-key "$ACTOBASE_API_KEY" \
  --schema my_app/acto.schema.json \
  --data my_app/sample_data.json \
  --sql @my_app/starter_query.sql \
  --verify-local-parity --json
```

### 5. AI Agent Integration (MCP + OpenAPI 3.1)

Every control-plane subcommand emits compact single-line JSON when `--json` is passed. Export the canonical MCP + OpenAPI 3.1 manifest directly:

```bash
acto agent-manifest --format full
acto agent-manifest --format mcp --compact
acto agent-manifest --format openapi
```

---

## Repository Layout

```text
actobase/
├── packages/actobase/          # Installable Python SDK & `acto` CLI (MIT)
│   ├── client.py               # Zero-dependency ActoControlClient + HTTP/3 ActoCloudClient
│   ├── cli.py                  # `acto` CLI entrypoint
│   ├── schema.py               # Declarative Schema / Table / Column / IndexDef JSON IR
│   ├── wire.py                 # ACTOWIRE v1 64-byte-aligned binary columnar & row-struct codec
│   ├── bindings_gen.py         # Tiny Python / TypeScript / C typed bindings generator
│   ├── local_shim.py           # In-memory Python/NumPy LocalDevShim
│   └── agent_manifest.json     # Canonical MCP + OpenAPI 3.1 discovery manifest
├── spec/ACTOWIRE_V1.md         # Formal binary wire layout specification
├── examples/ledger_quickstart/ # Ready-to-run starter project + generated Python/TS/C SDKs
├── tests/test_public_sdk.py    # Standalone test suite (SDK, CLI, manifest sync, codec, guards)
├── site/                       # Static site deployed to https://actobase.com
├── BENCHMARKS.md               # Full benchmark tables and methodology
└── LICENSE                     # MIT License
```

---

## Run Tests Locally

```bash
python3 tests/test_public_sdk.py
```

Verifies `ACTOWIRE v1` columnar and row-struct roundtrips, `QueryMeta`, Python/TypeScript/C codegen, `LocalDevShim` parity, `ActoControlClient` keep-alive and dual HTTP 402 (`x402` + Stripe) handling, `0o600` credential persistence, canonical manifest + OpenAPI synchronization, and all `acto` CLI commands.
