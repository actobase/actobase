# Actobase Verified Benchmarks & Methodology (Stage 1 Engineering Proof)

Every number in this document is derived verbatim from verified testbed artifacts serialized in [`site/bench_data.json`](site/bench_data.json) and rendered interactively at [https://actobase.com](https://actobase.com).

## Testbed & Rival Versions

- **CPU:** Intel Core i7-5820K @ 3.30GHz (6 physical cores / 12 threads, AVX2)
- **OS / Kernel:** Linux 7.0.0-38-generic, ext4 on local NVMe (`/dev/nvme0n1p2`)
- **Compiler:** GCC 15.2.0 (`-O3 -march=native` for OLAP/OLTP kernels; `-O2 -march=native` for batched SQL-JIT)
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

## 3. ClickBench 1M SQL-to-Native JIT (7 Queries — Decisive `7/7` Sweep)

All 5 engines are timed identically via outer Python `time.perf_counter()` (rivals leveled to eliminate serialization bias: `chDB` queried in `"Arrow"` format without `json.loads`; `DataFusion` `.to_pydict()` moved outside the timed loop; Polars `Q0` uses `df.select(pl.len()).item()` matching its DataFrame query path):

| Engine | Total Warm (`7` queries) | Relative vs Actobase |
|---|---:|---:|
| **Actobase SQL-JIT** | **3.375 ms** (`7/7` sweep; C11 sum `3.123 ms`) | **1.00×** |
| chDB `4.5.1` (Arrow) | 33.566 ms | 9.95× slower |
| DataFusion `55.0.0` | 40.417 ms | 11.98× slower |
| DuckDB `2.0.1` | 41.135 ms | 12.19× slower |
| Polars `2.2.0` | 44.437 ms | 13.17× slower |

- Per-query Actobase outer wall times (`7` trials median): `Q0=0.0084 ms` (C11 kernel `24 ns`, `7.24×` faster than Polars `0.0608 ms` and `75×` faster than DuckDB `0.6279 ms`), `Q1=0.1417 ms`, `Q2=0.3110 ms`, `Q3=0.5070 ms`, `Q7=0.5060 ms`, `Q8=1.0674 ms`, `Q21=0.8335 ms`.
- Cold GCC compile sum: `1,201.44 ms`; hot-cache `load_ms`: `2.30 ms`.
- **Explicit Disclosures:** `Q1` uses Actobase's pre-built nonzero `bitcol` bitmap on `AdvEngineID`; `Q21` returns dictionary integer IDs for `SearchPhrase` (verified identical top-10 group counts vs all rivals).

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
- **Edge Wasm32 Micro-Engine:** `23,355 B` raw / `19,142 B` `-Oz` / **`8,560 B` (`8.36 KiB`) gzipped** (vs `329.7 KiB` gz `sql.js` and `7.71–8.78 MiB` gz `duckdb-wasm`); `0.1106 ms` scan on Node v24 (`12.7×` vs `sql.js`) and `0.1145 ms` on Bun 1.2 (`108.2×` vs `sql.js`).
- **Native HTTP/3 Cloud Server (`actobase-h3d`, Rust `quinn`+`h3`+direct C11 FFI, TLS 1.3 QUIC, verified with `curl --http3-only`):** `GET /ping` `0.2568 ms` p50 (`4.30×` faster than Python `aioquic` H3 `1.1044 ms`, `1.23×` faster than plaintext HTTP/1.1 `TCP_NODELAY` `0.3156 ms`); 100K-row C11 SQL-JIT `Q1` `0.6976 ms` p50 (`2.99×` faster than Python `aioquic` `2.0826 ms`); 10M-row `Q1` over encrypted H3 + `ACTOWIRE v1` in **`5.6804 ms` p50** (`5.266 ms` C11 exec, `0.41 ms` total transport+wire overhead).
- **Native Alien `lib/sql.aln` Executor (`actotest_alien`, pure C11 + Alien `.so`, zero Python, zero `libsqlite3`):**
  - Canonical 6,087-query slice: **`6,049/6,087` (`99.38%`)** passed (`100%` on `select1..3` & `random_select_0`) in `85.75 ms` at `T=6` (**`70,984 q/s`**, `271.6×` faster than Python interpreter, within `1.36×` of precompiled C11 SQL-JIT with zero compile cost).
  - Full uncapped 10-file corpus (`35,395` active queries): **`34,374/35,395` (`97.12%`)** in `139.86 ms` at `T=6` (**`253,078 q/s`**, peak `261,168 q/s` — **`1.37×` faster than `libsqlite3.so`** `184,100 q/s`).
  - Only 5 explicit Stage 2 gap categories remain on the canonical slice (38 queries / 10 stmts): aggregate `ALL` quantifier (`26`), `NOT INDEXED` (`6`), `REPLACE INTO` (`4+4`), `CREATE/DROP VIEW` (`6+1`), and 1 `sum` overflow test.
- **SQLancer TLP + 3-Way Differential Fuzzing (1,000 randomized nullable queries):** Caught 2 real bugs (INT/REAL hash-equality contract in JIT `GROUP BY`/`DISTINCT`, and `ORDER BY` aggregate collection in the Python fallback); after patching both, re-run achieved **`150/150` (`100%`) TLP 3VL**, **`960/960` (`100%`) JIT==SQLite**, **`1,000/1,000` (`100%`) DualTier==SQLite**, **0 bugs**.
- **Pure-C11 Deterministic Simulation Testing (`DST`, 120 seeds × 1,500 ops = `180,000` ops, `600` real-NVMe WAL recoveries, `480` fault injections):** **`120/120` seeds core-data-safe** (`ActoSlab` ABA `63,725` checks, `ActoFlatIdx` PK `78,447` checks, torn-tail `120/120`, payload CRC32C bit-flips `91/91`, garbage/zero tails `120/120`). DST also discovered 3 genuine WAL edge-case bugs (header `lsn_first` not covered by page CRC32C, in-place reopen without tail scan/truncation, and ring-wrap recovery starting at `expected_lsn=1`), which are honestly disclosed and queued for Stage 2 OLTP hardening.
- **Lean 4 Formal Verification:** **30 machine-checked core theorems**, `0 sorry`, standard axioms only.

---

## Explicit Caveats & Limitations

1. **Prototype Lifecycle:** These measurements validate a Stage 1 engineering proof — not yet a multi-tenant public production database, full MVCC/ACID crash-recovery suite, or full ANSI SQL certification.
2. **Pre-Encoded Memory-Mapped Storage & Cold Compile Cost:** Actobase reads pre-built 64B-aligned memory-mapped column directories with pre-encoded dictionaries (`load_ms` = `21.65 s` uncompressed `MAP_POPULATE` at 100M vs compressed Parquet loads in rivals), and cold GCC compiles (`1.20 s–3.09 s` per suite) occur once per unseen query shape before caching.
3. **ClickBench Micro-Asymmetries:** All 5 engines are timed identically via outer Python wall time (`7/7` Actobase sweep); `Q1` uses a pre-built nonzero `bitcol`, and `Q21` returns dictionary integer IDs (with identical top-10 group counts vs all rivals).
4. **`sqllogictest` Slice Scope:** The `6,087`-query canonical 10-file slice does not cover the full 7.2M corpus, CTEs, window functions, timestamps, or SQL transactions (Stage 2 scope).
5. **OLTP Architecture Scope:** Actobase runs 6 independent in-memory slab+WAL shards without single-file B-tree/LSM compaction or cross-shard transactions (`rocksdict` ran `T=1` due to Python GIL). Multi-key MVCC and power-loss (`dm-flakey`) recovery are Stage 2.
6. **HTTP/3 Transport & WAL Hardening:** The initial Stage 1 loopback wire benchmark used pure-Python `aioquic` (`2.08 ms` p50); the native Rust `quinn`+`h3` server (`actobase-h3d`) cuts this to `0.2568 ms` ping / `0.6976 ms` 100K-row query over encrypted TLS 1.3 QUIC (`curl --http3-only` verified). The 3 WAL bugs caught by our C11 DST harness (header `lsn_first` CRC coverage, in-place reopen tail-seek/epoch, and ring-wrap recovery) are explicitly tracked for Stage 2 OLTP hardening before any transactional production release.
