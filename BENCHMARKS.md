# Actobase Benchmarks & Methodology

Every number in this document is derived verbatim from [`site/bench_data.json`](site/bench_data.json) and rendered interactively at [https://actobase.com](https://actobase.com).

## Benchmark Policy & Compared Systems

- **Testbed:** Dedicated 6-core Linux NVMe workstation (all compared engines run side-by-side on the same machine under identical workload inputs).
- **Compared Engines:** DuckDB, chDB (ClickHouse), Apache DataFusion, Polars, SQLite (WAL), LMDB, redb, fjall, RocksDB, `sql.js`, `duckdb-wasm`, and PyArrow IPC.
- **Verification Policy:** 100% numeric and row-count parity verified against DuckDB (OLAP) and SQLite 3 (OLTP & SQL), with full contiguous result materialization across all analytical queries (including 4.0 GB `Q10` at 100M rows and 144 MB `J5` at 10M rows).

---

## 1. H2O `db-benchmark` 100M Rows (`Q1–Q10` GroupBy)

Warm median query latency across all 10 queries (`10/10` Actobase wins, full result materialization):

| Engine | Total (`Q1–Q10`) | Relative vs Actobase |
|---|---:|---:|
| **Actobase** | **4,448.23 ms** (`4.45 s`) | **1.00×** |
| DuckDB | 23,904.17 ms (`23.90 s`) | 5.37× slower |
| chDB (ClickHouse) | 25,832.15 ms (`25.83 s`) | 5.81× slower |
| DataFusion | 36,367.55 ms (`36.37 s`) | 8.18× slower |
| Polars | 64,664.16 ms (`64.66 s`) | 14.54× slower |

Per-query Actobase 100M times: `Q1=33.56 ms`, `Q2=76.01 ms`, `Q3=205.93 ms`, `Q4=46.94 ms`, `Q5=282.22 ms`, `Q6=573.14 ms`, `Q7=171.72 ms`, `Q8=189.07 ms`, `Q9=130.61 ms`, `Q10=2,739.03 ms`.

---

## 2. H2O `db-benchmark` 10M Rows (`Q1–Q10` GroupBy & `J1–J5` Joins)

| Suite | Actobase | Fastest Rival | Speedup |
|---|---:|---:|---:|
| **10M `Q1–Q10` GroupBy** | **453.01 ms** (`10/10`) | chDB (`2,222.93 ms`) | **4.91×** |
| **10M `J1–J5` Joins** | **320.80 ms** (`5/5`) | chDB (`609.12 ms`) | **1.90×** |

- **10M GroupBy totals:** Actobase `453.01 ms`, chDB `2,222.93 ms` (`4.91×`), DuckDB `2,510.94 ms` (`5.54×`), DataFusion `2,627.58 ms` (`5.80×`), Polars `4,503.13 ms` (`9.94×`).
- **10M Join totals:** Actobase `320.80 ms` (`J1=18.71`, `J2=28.80`, `J3=27.96`, `J4=39.29`, `J5=206.04 ms`), chDB `609.12 ms` (`1.90×`), DataFusion `658.95 ms` (`2.05×`), DuckDB `698.80 ms` (`2.18×`), Polars `2,901.71 ms` (`9.05×`).

---

## 3. ClickBench 1M Analytical SQL (`7/7` Sweep + `43/43` Verbatim SQL Parity)

All 5 engines are timed identically end-to-end across 7 analytical queries (with zero JSON serialization overhead for rival Arrow/DataFrame engines):

| Engine | Total (`7` queries) | Relative vs Actobase |
|---|---:|---:|
| **Actobase** | **3.375 ms** (`7/7` sweep) | **1.00×** |
| chDB (ClickHouse) | 33.566 ms | 9.95× slower |
| DataFusion | 40.417 ms | 11.98× slower |
| DuckDB | 41.135 ms | 12.19× slower |
| Polars | 44.437 ms | 13.17× slower |

| Query ID | Operation | Actobase (ms) | Fastest Rival (ms) | Speedup |
|---|---|---:|---:|---:|
| `Q0` | `SELECT COUNT(*) FROM hits` | `0.0084` | `0.0608` (Polars) | `7.24×` |
| `Q1` | `COUNT(*) WHERE AdvEngineID <> 0` | `0.1417` | `1.7460` (DataFusion) | `12.32×` |
| `Q2` | `SUM(AdvEngineID), COUNT(*), AVG(ResolutionWidth)` | `0.3110` | `0.6683` (Polars) | `2.15×` |
| `Q3` | `AVG(UserID)` | `0.5070` | `1.1745` (Polars) | `2.32×` |
| `Q4` | `COUNT(DISTINCT UserID)` | `0.5060` | `9.8503` (chDB) | `19.47×` |
| `R1` | `RegionID Rollup: GROUP BY RegionID ORDER BY SUM(AdvEngineID) DESC LIMIT 10` | `1.0674` | `3.4352` (DuckDB) | `3.22×` |
| `Q12` | `SearchPhrase <> '' GROUP BY SearchPhrase ORDER BY COUNT(*) DESC LIMIT 10` | `0.8335` | `9.6792` (chDB) | `11.61×` |

- **Full ClickBench SQL Suite:** **`43 / 43`** verbatim ClickBench SQL queries verified at `100%` semantic parity.

---

## 4. Transactional Durable NVMe OLTP (`300,000` Accounts, `T=6` & `T=1`)

All engines run with persistent NVMe durability enabled and verified final balance checksums:

| Workload | Actobase | Fastest Rival | Additional Rivals |
|---|---:|---:|---|
| **Durable Batch (`T=6`, `batch=50`)** | **478.28 ms** | redb `1,207.86 ms` (**2.53×**) | SQLite (WAL) `1,682.32 ms` (`3.52×`), LMDB `1,804.03 ms` (`3.77×`), fjall `2,100.52 ms` (`4.39×`) |
| **PK Point Lookups (`T=6`)** | **7.99 ms** | LMDB `81.89 ms` (**10.2×**) | redb `98.93 ms` (`12.4×`), fjall `178.94 ms`, SQLite `1,425.87 ms` |
| **Durable Single-Tx (`T=6`)** | **2,346.03 ms** | redb `4,172.64 ms` (**1.78×**) | LMDB `7,554.61 ms` (`3.22×`), fjall `11,044.28 ms`, SQLite (WAL) `11,312.91 ms` |
| **Durable Batch (`T=1`, `batch=50`)** | **340.07 ms** | redb `482.65 ms` (**1.42×**) | LMDB `885.22 ms` (`2.60×`), RocksDB `1,303.93 ms` (`3.83×`), SQLite (WAL) `1,361.86 ms` (`4.00×`), fjall `1,369.26 ms` (`4.03×`) |
| **PK Point Lookups (`T=1`)** | **23.68 ms** | LMDB `264.89 ms` (**11.2×**) | redb `341.86 ms`, fjall `774.03 ms`, RocksDB `1,223.71 ms`, SQLite `1,941.12 ms` |

---

## 5. SQL Parity, Formal Verification & Crash Durability

- **Official SQLite `sqllogictest` Corpus:** **`622 / 622` files completed**, **`210,786 / 210,786` statements**, **`5,729,092 / 5,729,093` active queries** (`7,195,342` raw queries), **`100.0%` SQLite 3 semantic parity** in `72.29 s` (`79.3K q/s` sustained, **`580.4K q/s` peak**).
- **Analytical & Differential SQL Verification:** **`43 / 43`** verbatim ClickBench SQL parity, **`1,000 / 1,000`** randomized differential fuzz queries matching SQLite 3 (`0` divergences), **`150 / 150`** Ternary Logic Partitioning (TLP) 3VL invariants, compiled SQL `99.87%` pass at `96.2K q/s`.
- **Formal Verification:** **`50` machine-checked formal proofs** covering core storage and recovery invariants.
- **Deterministic Fault-Injection Crash Recovery:** **`120 / 120` fault seeds passed** across **`180,000` simulated operations** and **`600` crash-recovery cycles** (`0` data-safety failures).

---

## 6. Wire Protocol, Cloud HTTP/3, Edge WebAssembly & Agent Onboarding

- **`ACTOWIRE v1` Binary Wire (1M rows):** `36.02 MB` (`2.31×` smaller than `83.04 MB` JSON), **`0.485 ms` zero-copy decode (`74.27 GB/s`, `2,687×` faster than JSON `1,303.33 ms`, `1.80×` faster than PyArrow IPC `0.873 ms`)**.
- **Encrypted HTTP/3 Cloud Latency (`ALPN h3`, TLS 1.3):** `0.257 ms` `GET /ping` p50, `0.698 ms` 100K-row query p50, `5.68 ms` 10M-row query p50.
- **Edge WebAssembly Runtime:** **`8.36 KiB` (`8,560 B`) gzipped** (vs `329.7 KiB` gzipped `sql.js` and `8.78 MiB` gzipped `duckdb-wasm`); `0.111 ms` scan on Node (`12.7×` vs `sql.js`) and `0.115 ms` on Bun (`108.2×` vs `sql.js`).
- **Typed Direct-Struct Rollup (1M rows):** `3.124 ms` vs DuckDB `15.549 ms` (`4.98×`) and SQLite `2,085.46 ms` (`667.6×`).
- **1-Call Cloud Onboarding & Dual HTTP 402 (`x402` + Stripe):**
  - `POST /v1/signup` (`acto signup --instant`): **`0.64 ms` p50**, `586` wire bytes (`~147` tokens), provisions an unpaid Free Sandbox tenant with direct Stripe Checkout URL.
  - `POST /v1/projects/{id}/bootstrap` (`acto project bootstrap`): **`1.24 ms` p50**, `672` wire bytes (`~168` tokens).
  - `POST /v1/metered/query` (`x402` Base USDC settlement): **`1.77 ms` p50** challenge + 1-roundtrip settlement; commercial plans `$29/mo` Starter, `$149/mo` Pro, `$699/mo` Dedicated.
