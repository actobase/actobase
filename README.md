# Actobase

**Schema-Compiled & SQL-to-Native Cloud OLAP over HTTP/3 (QUIC) + `ACTOWIRE v1`** — with tiny open typed SDKs, a clean-room `LocalDevShim`, and an AI-agent-first CLI (`acto`).

- **Website & Interactive Verified Benchmarks:** [https://actobase.com](https://actobase.com)
- **Raw Verified Telemetry JSON:** [https://actobase.com/bench_data.json](https://actobase.com/bench_data.json)
- **Agent Discovery (`llms.txt` / OpenAPI 3.1 / MCP):** [https://actobase.com/llms.txt](https://actobase.com/llms.txt) · [https://actobase.com/.well-known/agent-manifest.json](https://actobase.com/.well-known/agent-manifest.json)

---

## Architecture & IP Boundary

Modern AI decompilers make precompiled native client binaries trivial to reverse-engineer. Actobase separates **open, zero-friction developer & agent ergonomics** from **cloud-hosted native execution**:

| Layer | Visibility | What Lives Here |
|---|---|---|
| **Public Open Monorepo (this repo, MIT)** | Public | Declarative schema IR (`actobase.schema`), `ACTOWIRE v1` binary columnar & packed row-struct spec/codec (`actobase.wire`), tiny zero-dependency typed bindings generator for Python / TypeScript / C11 (`actobase.bindings_gen`), clean-room in-memory `LocalDevShim` (`actobase.local_shim`), public HTTP/3 client (`actobase.client`), `acto` CLI & MCP/OpenAPI manifest, and the `actobase.com` benchmark showcase (`site/`). |
| **Actobase Cloud Core (`api.actobase.com`)** | Proprietary · Server-Side Only | Schema-to-C11 & SQL-to-Native SIMD JIT compilation, pre-allocated zero-syscall memory arenas, pinned shared-nothing worker pools, and raw Linux `io_uring` pre-allocated WAL storage. Zero proprietary engine code or binaries are shipped to clients. |

Develop and test locally with `LocalDevShim` + generated plain-struct bindings, then point the exact same client code at Actobase Cloud over HTTP/3 (QUIC, ALPN `h3`) + `ACTOWIRE v1`.

---

## Verified Headline Benchmarks (Stage 1 Engineering Proof)

All figures below are deterministically extracted from verified testbed artifacts ([`BENCHMARKS.md`](BENCHMARKS.md) · [`site/bench_data.json`](site/bench_data.json)) on a single 6-core Intel Core i7-5820K (6C/12T) Linux 7.0.0-38 NVMe machine with 100% numeric parity verified against DuckDB / SQLite:

| Benchmark Suite | Actobase | Fastest Rival | Speedup | Key Evidence |
|---|---:|---:|---:|---|
| **db-benchmark 100M (`Q1–Q10`)** | **4,448.23 ms** | DuckDB 2.0.1 (`23,904.17 ms`) | **5.37×** | `10/10` wins; full contiguous materialization incl. 4.0 GB `Q10`; `5.81×` vs chDB, `8.18×` vs DataFusion, `14.54×` vs Polars |
| **db-benchmark 10M (`Q1–Q10`)** | **453.01 ms** | chDB 4.5.1 (`2,222.93 ms`) | **4.91×** | `10/10` wins; `strace` delta over +50 hot materialized queries: **`0` `brk`/`mmap`/`munmap`/`mprotect`** |
| **db-benchmark 10M (`J1–J5` Joins)** | **320.80 ms** | chDB 4.5.1 (`609.12 ms`) | **1.90×** | `5/5` wins; full 144 MB `J5` contiguous output materialization |
| **ClickBench 1M SQL-JIT (`7` queries)** | **3.375 ms** | chDB 4.5.1 Arrow (`33.566 ms`) | **9.95×** | **`7/7` sweep** (outer Python wall time for all 5 engines; `Q0` `0.0084 ms` wall / `24 ns` C11 vs Polars `0.0608 ms`; `11.98×` vs DataFusion, `12.19×` vs DuckDB, `13.17×` vs Polars) |
| **Native HTTP/3 Cloud Server (`quinn`+`h3`+C11 FFI)** | **0.257 ms ping · 0.698 ms 100K Q1** | Python `aioquic` H3 (`1.104 / 2.083 ms`) | **4.30× / 2.99×** | TLS-1.3 encrypted QUIC UDP (`curl --http3-only` verified); 10M-row `Q1` over encrypted H3+`ACW1` in **`5.680 ms`** (`5.266 ms` C11 exec) |
| **Native Alien SQL Executor (`lib/sql.aln`)** | **70,984 q/s (`253K q/s` full)** | `libsqlite3.so` (`184,100 q/s`) | **1.37× full / 271.6× vs Py** | Zero Python, zero `libsqlite3`: `6,049/6,087` (`99.38%`) canonical slice & `34,374/35,395` (`97.12%`) full 10-file corpus |
| **SQLancer TLP + 3-Way Differential Fuzzer** | **1,000/1,000 (`0` bugs)** | `sqlite3 3.47.1` oracle | **100.0% agree** | `150/150` TLP 3VL invariant, `960/960` native C11 JIT == SQLite, `1,000/1,000` DualTier == SQLite (caught & fixed 2 real bugs) |
| **C11 Deterministic Simulation Testing (`DST`)** | **180,000 ops · 600 recoveries** | 120 seeds · 480 fault injections | **120/120 core-safe** | `ActoSlab` ABA, `ActoFlatIdx`, torn-tail, & payload CRC32C `91/91` pass; caught 3 WAL header/reopen/ring-wrap bugs tracked for Stage 2 |
| **Real-NVMe Durable OLTP (`T=6`, `io_uring`, `batch=50`)** | **478.28 ms** | redb `gc50` (`1,207.86 ms`) | **2.53×** | `3.52×` vs durable SQLite `sync=FULL`, `3.77×` vs LMDB, `4.39×` vs fjall; `1` `io_uring_enter`/tx, `0` `brk`/`mmap`/`write`/`fdatasync` |
| **`ACTOWIRE v1` Binary Wire (1M rows)** | **36.02 MB · 0.485 ms** | JSON (`83.04 MB · 1,303 ms`) | **2,687× decode** | `74.27 GB/s` zero-copy columnar decode; `2.31×` smaller than JSON; 64B-aligned native arrays |
| **SQL Correctness (`sqllogictest` 10-file slice)** | **99.87% C11 JIT** | 6,087 runnable queries | **63.25 ms total** | `6,079/6,087` pure native C11 (`~96K q/s`); `6,086/6,087` (`99.98%`) clean-room fallback |
| **Edge Wasm32 Micro-Engine** | **8.36 KiB gz** | `sql.js` (`329.7 KiB gz`) | **12.7× Node / 108.2× Bun** | `23,355 B` raw / `19,142 B` `-Oz` / `8,560 B` gz (vs `7.71–8.78 MiB` gz `duckdb-wasm`) |
| **Formal Verification (Lean 4)** | **30 theorems** | `0 sorry` | **Machine-checked** | Standard axioms only (`propext`, `Classical.choice`, `Quot.sound`) |

> **Scope Honesty:** Full cold-compile latencies, `load_ms` (`MAP_POPULATE` vs Parquet), ClickBench micro-asymmetries (`Q1` `bitcol`, `Q21` dict IDs), OLTP batching separation (`batch=50` vs `batch=256`), and prototype lifecycle caveats are disclosed verbatim in [`BENCHMARKS.md`](BENCHMARKS.md) and on [actobase.com/#methodology](https://actobase.com/#methodology).

---

## Quickstart (`acto` CLI & Open SDK)

### Install

```bash
pip install git+https://github.com/actobase/actobase.git
```

### 1. Scaffold a Typed Schema & Sample Data

```bash
acto init my_app
```

Creates `acto.schema.json`, `starter_query.sql`, `acto.bindings.json`, `sample_data.json`, and `sample_data.csv`.

### 2. Generate Tiny Zero-Dependency Typed Bindings (Python, TypeScript, C11)

```bash
acto codegen --schema my_app/acto.schema.json --out my_app/generated
```

Emits compact plain-struct client SDKs (~74 LOC Python, ~115 LOC TypeScript, ~75 LOC C11 header) speaking `ACTOWIRE v1` with zero proprietary runtime code.

### 3. Run Locally on the IP-Safe `LocalDevShim`

```bash
acto local-run \
  --schema my_app/acto.schema.json \
  --data my_app/sample_data.json \
  --sql @my_app/starter_query.sql
```

### 4. AI Agent Integration (MCP + OpenAPI 3.1)

Every command supports `--json` for structured machine output and error hints. Export the full MCP + OpenAPI 3.1 manifest in one call:

```bash
acto agent-manifest --format full
acto agent-manifest --format mcp
acto agent-manifest --format openapi
```

### 5. Promote to Actobase Cloud (HTTP/3 + `ACTOWIRE v1`, Stage 1 Private Beta)

```bash
acto cloud-query \
  --endpoint https://api.actobase.com \
  --api-key "$ACTOBASE_API_KEY" \
  --schema my_app/acto.schema.json \
  --data my_app/sample_data.json \
  --sql @my_app/starter_query.sql \
  --verify-local-parity
```

---

## Repository Layout

```text
actobase/
├── packages/actobase/          # Installable Python SDK & `acto` CLI (MIT, zero core IP)
│   ├── schema.py               # Declarative Schema / Table / Column / IndexDef JSON IR
│   ├── wire.py                 # ACTOWIRE v1 64-byte-aligned binary columnar & row-struct codec
│   ├── bindings_gen.py         # Tiny Python / TypeScript / C11 typed bindings generator
│   ├── local_shim.py           # Clean-room Python/NumPy LocalDevShim
│   ├── client.py               # Public HTTP/3 (curl --http3-only) & HTTPS ACTOWIRE v1 client
│   ├── cli.py                  # `acto` CLI entrypoint
│   └── agent_manifest.json     # MCP + OpenAPI 3.1 discovery manifest
├── spec/ACTOWIRE_V1.md         # Formal binary wire layout specification
├── examples/ledger_quickstart/ # Ready-to-run starter project + generated Python/TS/C11 SDKs
├── tests/test_public_sdk.py    # Standalone test suite + automated IP/path-leak guard
├── site/                       # Static showcase deployed to https://actobase.com
├── BENCHMARKS.md               # Full verified benchmark report, methodology & explicit caveats
└── LICENSE                     # MIT License
```

---

## Run Tests Locally

```bash
python tests/test_public_sdk.py
```

Verifies `ACTOWIRE v1` columnar + row-struct roundtrip, `QueryMeta`, Python/TypeScript/C11 (`gcc -std=c11 -Wall -Wextra -fsyntax-only`) codegen, `LocalDevShim` parity, `acto` CLI commands, and zero internal path/IP leaks.

---

## Roadmap

1. **Stage 1 (Active Proof / Private Beta):** Cloud-Only OLAP over native HTTP/3 (QUIC) + `ACTOWIRE v1`, open typed SDKs + `LocalDevShim`, AI-agent CLI & MCP/OpenAPI manifest, verified `actobase.com` showcase.
2. **Stage 2 (Post-MVP):** Native compiled SQL fallback replacing interim prototype interpreter, full 7.2M `sqllogictest` + SQLancer TLP/NoREC differential fuzzing + deterministic simulation testing (DST), and hardened multi-core `io_uring` MVCC/ACID OLTP.
3. **Stage 3 (Verified Full Stack):** Progressive migration of planner, pruning, allocator, and WAL/MVCC state machines into formally verified Alien → Lean 4 proofs (`0 sorry`).
