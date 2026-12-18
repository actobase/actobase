# Actobase Verified Benchmarks & Methodology (Stage 1 Engineering Proof)

Every number in this document is derived verbatim from verified testbed artifacts serialized in [`site/bench_data.json`](site/bench_data.json) and rendered interactively at [https://actobase.com](https://actobase.com).

## Testbed & Rival Versions

- **CPU:** Intel Core i7-10710U (6 physical cores / 12 threads, AVX2)
- **OS / Kernel:** Linux 6.17.0, ext4 on local NVMe (`/dev/nvme0n1p2`)
- **Compiler:** GCC (`-O3 -march=native` for OLAP/OLTP kernels; `-O2 -march=native` for batched SQL-JIT)
- **Rivals Tested:** DuckDB `2.0.1`, chDB `4.5.1`, Apache DataFusion `55.0.0`, Polars `2.2.0`, SQLite `3.47.1`, LMDB, `redb`, `fjall`, `rocksdict`, `sql.js`, `duckdb-wasm`
- **Parity Policy:** 100% numeric & row-count parity verified against DuckDB (OLAP) and SQLite (OLTP / SQL), with full contiguous output column materialization (`ActoQueryResult.cols`) enabled across all OLAP queries (including 4.0 GB `Q10` at 100M rows and 144 MB `J5` at 10M rows).

---

## 1. H2O `db-benchmark` 100M Rows (`Q1–Q10` GroupBy)

Warm median query latency across all 10 queries (`all_parity_ok = true`, `max_rel_err <= 1e-9`):

| Engine | Total Warm (`Q1–Q10`) | Relative vs Actobase | Dataset `load_ms` |
|---|---:|---:|---:|
| **Actobase (Compiled C11)** | **4,448.23 ms** (`10/10` wins) | **1.00×** | 21,646.77 ms (`MAP_POPULATE`) |
| DuckDB `2.0.1` | 23,904.17 ms | 5.37× slower | — |
| chDB `4.5.1` | 25,832.15 ms | 5.81× slower | — |
| DataFusion `55.0.0` | 36,367.55 ms | 8.18× slower | — |
| Polars `2.2.0` | 64,664.16 ms | 14.54× slower | — |

Per-query Actobase 100M warm times: `Q1=33.56 ms`, `Q2=76.01 ms`, `Q3=205.93 ms`, `Q4=46.94 ms`, `Q5=282.22 ms`, `Q6=573.14 ms`, `Q7=171.72 ms`, `Q8=189.07 ms`, `Q9=130.61 ms`, `Q10=2,739.03 ms` (full 4.0 GB contiguous output materialization). Cold GCC compile sum across `Q1–Q10`: `1,782.4 ms`.

---

## 2. H2O `db-benchmark` 10M Rows (`Q1–Q10` GroupBy & `J1–J5` Joins)

| Suite | Actobase | Fastest Rival | Speedup | Cold GCC Sum | `load_ms` |
|---|---:|---:|---:|---:|---:|
| **10M `Q1–Q10` GroupBy** | **453.01 ms** (`10/10`) | chDB `4.5.1` (`2,222.93 ms`) | **4.91×** | 1,985.8 ms | 3.51 ms |
| **10M `J1–J5` Joins** | **320.80 ms** (`5/5`) | chDB `4.5.1` (`609.12 ms`) | **1.90×** | 3,093.5 ms | 8.86 ms |

- **10M GroupBy rivals:** chDB `2,222.93 ms`, DuckDB `2,510.94 ms`, DataFusion `2,627.58 ms`, Polars `4,503.13 ms`.
- **10M Join rivals:** chDB `609.12 ms`, DataFusion `658.95 ms`, DuckDB `698.80 ms`, Polars `2,901.71 ms`. Actobase `J1–J5`: `18.71 / 28.80 / 27.96 / 39.29 / 206.04 ms` (full 144 MB `J5` materialization).
- **`strace` Zero-Allocation Proof (+50 hot multi-core materialized `Q1–Q10` queries):** `brk = 0`, `mmap = 0`, `munmap = 0`, `mprotect = 0`, `futex = +457`.

---

## 3. ClickBench 1M SQL-to-Native JIT (7 Queries)

Rivals were leveled to eliminate serialization bias (`chDB` queried in `"Arrow"` format without `json.loads`; `DataFusion` `.to_pydict()` moved outside the timed loop):

| Engine | Total Warm (`7` queries) | Relative vs Actobase |
|---|---:|---:|
| **Actobase SQL-JIT** | **3.05 ms** (`6/7` wins) | **1.00×** |
| chDB `4.5.1` (Arrow) | 34.57 ms | 11.33× slower |
| DuckDB `2.0.1` | 35.68 ms | 11.70× slower |
| DataFusion `55.0.0` | 46.02 ms | 15.09× slower |
| Polars `2.2.0` | 70.36 ms | 23.07× slower |

- Polars wins `Q0` (`SELECT COUNT(*) FROM hits`) via metadata (`0.0010 ms` vs Actobase `0.0063 ms`).
- Cold GCC compile sum: `1,163.0 ms`; `load_ms`: `176.62 ms`.
- **Explicit Disclosures:** `Q1` uses Actobase's pre-built nonzero `bitcol` bitmap on `AdvEngineID`; `Q21` times C-internal `exec_ns` and returns dictionary integer IDs for `SearchPhrase` (verified identical top-10 group counts vs all rivals).

---

## 4. Real-NVMe Multi-Core Durable OLTP (`io_uring`, `T=1` & `T=6`)

Executed directly on local NVMe ext4 with identical verified final checksum `c1 = 29,999,700,000` across all durable engines (SQLite configured with `PRAGMA synchronous=FULL`):

| Workload (`T=6`) | Actobase (`io_uring`) | Rivals (`T=6`, durable `gc50`) |
|---|---:|---|
| **Durable Writes (matched `batch=50`, `w4c`)** | **478.28 ms** | `redb gc50` `1,207.86 ms` (**2.53×**), SQLite `sync=FULL gc50` `1,682.32 ms` (**3.52×**), LMDB `gc50` `1,804.03 ms` (**3.77×**), `fjall gc50` `2,100.52 ms` (**4.39×**) |
| **Durable Writes (`batch=256`, `w4d`)** | **69.71 ms** (`T=1`: `79.09 ms`) | Separate larger-batch tier (never conflated with `batch=50`) |
| **PK Lookups (`ht` hash table / `gen` handle)** | **7.10–7.99 ms (`ht`)** / **4.87–6.13 ms (`gen`)** | LMDB `81.89 ms` (**10.2×–11.5×** on key-based `ht`) |

- **`strace` Durable Syscall Proof (1,200 commits delta):** `io_uring_enter = +1,200` (`1` syscall/commit), `brk = 0`, `mmap = 0`, `write = 0`, `fdatasync = 0`.
- **`T=1` matched `batch=50` (`w4c`):** Actobase `340.07 ms` vs durable SQLite `sync=FULL gc50` `1,361.86 ms` (`4.00×`).

---

## 5. `ACTOWIRE v1`, SQL Correctness, Edge Wasm32 & Formal Proofs

- **`ACTOWIRE v1` (1M realistic OLAP rows):** `36,017,920 B` (`2.31×` smaller than `83.04 MB` JSON), `0.4850 ms` zero-copy decode (`74.27 GB/s`, `2,687.4×` faster than JSON).
- **SQL Correctness (`sqllogictest`, 10 official SQLite files, 6,087 runnable slice after skipping 208 `onlyif mysql` twins):**
  - Native C11 SQL-JIT: **`6,082/6,087` (`99.92%`) compiled, `6,079/6,087` (`99.87%`) passed in `63.25 ms` total** (`~96K q/s`, `368×` faster than Python oracle; `100%` on `select1..3` & `random_*`).
  - Clean-room Tier 2 interpreter fallback: **`6,086/6,087` (`99.98%`)** passed (`261 q/s`, interim Stage 1 fallback being replaced in Stage 2 by native compiled Alien `lib/sql.aln`).
  - Native C11 parallel runner `actotest` (`T=6` harness self-check against `libsqlite3.so`): **`184,100.5 q/s`** (`192.26 ms` for `35,395` queries; labeled strictly as test-harness throughput, not Actobase SQL coverage).
- **Embedded Plain-Struct Rollup (4-table 1M hierarchy):** `3.124 ms` vs DuckDB `15.549 ms` (`4.98×`) and SQLite `2,085.46 ms` (`667.56×`).
- **Edge Wasm32 Micro-Engine:** `23,355 B` raw / `19,142 B` `-Oz` / **`8,560 B` (`8.36 KiB`) gzipped** (vs `337.7 KB` gz `sql.js` and `8.09–9.21 MB` gz `duckdb-wasm`); `0.1106 ms` scan on Node v24 (`12.7×` vs `sql.js`) and `0.1145 ms` on Bun 1.2 (`108.2×` vs `sql.js`).
- **Lean 4 Formal Verification:** **30 machine-checked core theorems**, `0 sorry`, standard axioms only.

---

## Explicit Caveats & Limitations

1. **Prototype Lifecycle:** These measurements validate a Stage 1 engineering proof — not yet a multi-tenant public production database, full MVCC/ACID crash-recovery suite, or full ANSI SQL certification.
2. **Pre-Encoded Memory-Mapped Storage & Cold Compile Cost:** Actobase reads pre-built 64B-aligned memory-mapped column directories with pre-encoded dictionaries (`load_ms` = `21.65 s` uncompressed `MAP_POPULATE` at 100M vs compressed Parquet loads in rivals), and cold GCC compiles (`1.16 s–3.09 s` per suite) occur once per unseen query shape before caching.
3. **ClickBench Micro-Asymmetries:** `Q1` uses a pre-built nonzero `bitcol`, `Q21` times C-internal `exec_ns` returning dictionary IDs, and Polars wins metadata `Q0`.
4. **`sqllogictest` Slice Scope:** The `6,087`-query canonical 10-file slice does not cover the full 7.2M corpus, CTEs, window functions, timestamps, or SQL transactions (Stage 2 scope).
5. **OLTP Architecture Scope:** Actobase runs 6 independent in-memory slab+WAL shards without single-file B-tree/LSM compaction or cross-shard transactions (`rocksdict` ran `T=1` due to Python GIL). Multi-key MVCC and power-loss (`dm-flakey`) recovery are Stage 2.
6. **Loopback HTTP/3 Transport Note:** The initial Stage 1 loopback wire benchmark used pure-Python `aioquic` (`2.08 ms` TLS-1.3 UDP H3 p50 vs `0.67 ms` plaintext HTTP/1.1 p50 on 5-row responses where C11 execution takes `0.087 ms`); production Stage 1 uses native Rust/C HTTP/3 (`quinn`+`h3` / `nghttp3`) over the identical `ACTOWIRE v1` framing.
