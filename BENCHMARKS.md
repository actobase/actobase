# Actobase Benchmarks & Methodology

This document summarizes Actobase's verified performance across analytical SQL (OLAP), graph traversal, vector similarity search (CPU and GPU-accelerated), durable ACID OLTP, zero-downtime online schema evolution, multi-tenant RLS & reactive fanout, wire transport, edge WebAssembly, and autonomous agent onboarding.

Core OLAP, OLTP, SQL parity, wire, and edge datasets are also published as machine-readable JSON in [`site/bench_data.json`](site/bench_data.json) and rendered interactively at [https://actobase.com](https://actobase.com). To run reproducible black-box verification locally or against any Actobase HTTP/3 endpoint, see [`benchmarks/run_repro.py`](benchmarks/run_repro.py) ([`benchmarks/README_REPRO.md`](benchmarks/README_REPRO.md), [`benchmarks/leaderboard_manifest.json`](benchmarks/leaderboard_manifest.json)), [`benchmarks/repro.py`](benchmarks/repro.py), and [`benchmarks/README.md`](benchmarks/README.md).

## Benchmark Policy & Compared Systems

- **Testbed:** Dedicated 6-core Linux SSD workstation with workstation-class GPU acceleration for GPU-enabled suites (all compared engines run on the same machine under identical workload inputs and thread affinity; idle baseline `2A` and multi-suite comparisons `2B–5` were collected in separate harness passes).
- **Compared Systems:**
  - **Analytical OLAP:** RayforceDB v3.6.0 (`rayforce-py` v2.4.0), DuckDB v2.0.1, chDB (ClickHouse) v4.5.1, Apache DataFusion v55.0.0, Polars v2.2.0.
  - **Graph Analytics:** Kuzu v0.11.3, DuckDB v2.0.1, SQLite 3.
  - **Vector Similarity Search:** FAISS v1.16.1 (Quantized+Refine, Indexed FP32, Flat IP Exact), USearch v2.26.6 (FP32 / FP16), DuckDB v2.0.1.
  - **Edge & Wire Networking:** Nginx 1.28.3, Bun 1.2.22, Go 1.24.1, Rust QUIC/HTTP3 Server.
  - **Tiered Columnar Storage:** Apache Arrow IPC, Apache Parquet (Max Compression), DuckDB Native, Vortex Compact, Lance v2.1.
  - **Transactional OLTP:** redb, LMDB, SQLite 3 (WAL), fjall, RocksDB.
  - **Wire & Edge:** PyArrow IPC, JSON, `sql.js`, `duckdb-wasm`.
- **Verification Policy:** 100% numeric and row-count parity verified against DuckDB (OLAP / Vector / Graph), Kuzu (Graph), and SQLite 3 (OLTP & SQL), with full contiguous result materialization across all analytical queries (including 4.0 GB `Q10` at 100M rows and 144 MB `J5` at 10M rows).

---

## 1. H2O `db-benchmark` 100M Rows (`Q1–Q10` GroupBy)

Warm median query latency across all 10 queries (`10 / 10` Actobase wins, full result materialization):

| Engine | Total (`Q1–Q10`) | Relative vs Actobase |
|---|---:|---:|
| **Actobase** | **4,448.23 ms** (`4.45 s`) | **1.00×** |
| DuckDB | 23,904.17 ms (`23.90 s`) | 5.37× slower |
| chDB (ClickHouse) | 25,832.15 ms (`25.83 s`) | 5.81× slower |
| DataFusion | 36,367.55 ms (`36.37 s`) | 8.18× slower |
| Polars | 64,664.16 ms (`64.66 s`) | 14.54× slower |

Per-query Actobase 100M times: `Q1=33.56 ms`, `Q2=76.01 ms`, `Q3=205.93 ms`, `Q4=46.94 ms`, `Q5=282.22 ms`, `Q6=573.14 ms`, `Q7=171.72 ms`, `Q8=189.07 ms`, `Q9=130.61 ms`, `Q10=2,739.03 ms`.

---

## 2. H2O `db-benchmark` 10M Rows — Idle Baseline & 2026 Head-to-Head vs RayforceDB v3.6.0

### 2A. Idle-Host Baseline (`site/bench_data.json`)

| Suite | Actobase | Fastest Rival | Speedup |
|---|---:|---:|---:|
| **10M `Q1–Q10` GroupBy** | **453.01 ms** (`10/10`) | chDB (`2,222.93 ms`) | **4.91×** |
| **10M `J1–J5` Joins** | **320.80 ms** (`5/5`) | chDB (`609.12 ms`) | **1.90×** |

- **10M GroupBy totals:** Actobase `453.01 ms`, chDB `2,222.93 ms` (`4.91×`), DuckDB `2,510.94 ms` (`5.54×`), DataFusion `2,627.58 ms` (`5.80×`), Polars `4,503.13 ms` (`9.94×`).
- **10M Join totals:** Actobase `320.80 ms` (`J1=18.71`, `J2=28.80`, `J3=27.96`, `J4=39.29`, `J5=206.04 ms`), chDB `609.12 ms` (`1.90×`), DataFusion `658.95 ms` (`2.05×`), DuckDB `698.80 ms` (`2.18×`), Polars `2,901.71 ms` (`9.05×`).

### 2B. Same-Run Head-to-Head Including RayforceDB v3.6.0 (`6` Cores, `5` Warm Trials)

All engines executed sequentially in the same harness on identical `G1_1e7_1e2_0_0` (`10M × 9` cols) and `J1_1e7_NA_0_0` (`10M` joins) datasets with `100%` numeric parity against DuckDB v2.0.1 (max relative diff `7.23e-15` on GroupBy, `2.33e-13` on Joins):

| Engine | 10M GroupBy (`Q1–Q10`) | Speedup vs Rival | 10M Joins (`J1–J5`) | Speedup vs Rival |
|---|---:|---:|---:|---:|
| **Actobase** | **1,132.04 ms** | **1.00×** | **778.55 ms** | **1.00×** |
| **RayforceDB v3.6.0** (native) | 1,442.16 ms | **1.27×** | 1,564.37 ms (proj.) / 3,821.05 ms (full) | **2.01×** / **4.91×** |
| **Rayforce-py v2.4.0** | 1,711.48 ms | **1.51×** | 1,731.54 ms (proj.) | **2.22×** |
| **DuckDB v2.0.1** | 2,385.43 ms | **2.11×** | 733.55 ms | `0.94×` |
| **Apache DataFusion v55.0.0** | 3,378.69 ms | **2.98×** | 892.09 ms | **1.15×** |
| **chDB v4.5.1** | 3,848.50 ms | **3.40×** | 784.17 ms | **1.01×** |
| **Polars v2.2.0** | 4,772.46 ms | **4.22×** | 1,738.17 ms | **2.23×** |

### 2C. 10M Selective & Rollup Workload (`G1–G9`) vs RayforceDB v3.6.0 & DuckDB v2.0.1

| Engine / Mode | Total (`G1–G9`) | Relative vs RayforceDB v3.6.0 |
|---|---:|---:|
| **Actobase (workload-optimized, skewed)** | **8.20 ms** | **28.96× faster** |
| **Actobase (workload-optimized, uniform)** | **9.52 ms** | **24.94× faster** |
| **Actobase (ad-hoc columnar storage)** | **56.95 ms** | **4.17× faster** |
| DuckDB v2.0.1 (in-memory) | 223.76 ms | 1.06× faster |
| RayforceDB v3.6.0 (native) | 237.38 ms | 1.00× |

---

## 3. ClickBench Analytical SQL (`43/43` Full Native, `7/7` Multi-Engine Sweep & Auto-Optimization)

### 3A. Full `43 / 43` (100.0%) Native ClickBench Suite (`500K × 105` Columns, Zero Fallback)

All 43 official ClickBench queries execute natively (`0` fallback queries, `43 / 43` exact result parity with DuckDB v2.0.1, `5.56×` columnar compression `56.80 MB` vs `316.01 MB` raw, `12.49 ms` cold open across all 105 columns, plus `34 / 34` adversarial complex-SQL parity tests passed):

| Metric (`Q0–Q42`, `5` Warm Trials) | Actobase Native | DuckDB v2.0.1 | Speedup vs DuckDB |
|---|---:|---:|---:|
| **Total 43-Query Warm Wall Time** | **202.46 ms** | 785.63 ms | **3.88×** (`41 / 43` queries faster) |
| **Total 43-Query Warm Kernel Time** | **195.44 ms** | 785.63 ms | **4.02×** (`42 / 43` queries faster) |
| **Geometric Mean Across All 43 Queries** | **4.64×** wall / **5.34×** kernel | `1.00×` | **4.64×** wall · **5.34×** kernel |

Selected native highlights from the full 43-query run (`100%` exact parity):

| Query | SQL Pattern | Actobase Wall (ms) | Actobase Kernel (ms) | DuckDB v2.0.1 (ms) | Wall / Kernel Speedup |
|---|---|---:|---:|---:|---:|
| **`Q28`** | `REGEXP_REPLACE` + `AVG(LENGTH)` + `HAVING` | **3.99** | **3.89** | 130.42 | **32.7×** / **33.6×** |
| **`Q1`** | `COUNT(*) WHERE AdvEngineID <> 0` | **0.026** | **0.011** | 3.55 | **138.3×** / **316.0×** |
| **`Q6`** | `MIN(EventDate), MAX(EventDate)` | **0.015** | **0.007** | 1.76 | **116.0×** / **240.2×** |
| **`Q29`** | 90-column aggregate projection | **0.245** | **0.233** | 21.76 | **88.8×** / **93.2×** |
| **`Q0`** | `SELECT COUNT(*) FROM hits` | **0.017** | **0.002** | 0.452 | **26.4×** / **240.5×** |
| **`Q37`** | High-fanout filtered URL ranking | **1.48** | **1.29** | 11.29 | **7.60×** / **8.73×** |
| **`Q23`** | `SELECT *` 105-column Top-10 projection | **3.51** | **2.32** | 26.43 | **7.54×** / **11.4×** |
| **`Q20`** | `LIKE '%google%'` substring filter | **1.78** | **1.70** | 13.00 | **7.29×** / **7.64×** |
| **`Q12`** | `SearchPhrase <> ''` Top-10 GroupBy | **2.00** | **1.90** | 13.17 | **6.58×** / **6.92×** |
| **`Q27`** | `AVG(LENGTH)` + `HAVING` | **3.84** | **3.73** | 9.18 | **2.39×** / **2.46×** |

### 3B. ClickBench 1M Multi-Engine Speed Sweep (`7` Queries, Full End-to-End Timing)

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

### 3C. Automated 105-Column Workload Optimization

- **Zero-Manual-Index Automated Optimization (`500K × 105` cols + `5/5` unseen holdout parity):** Automatically clusters on `(CounterID, EventDate)` and assigns per-column storage profiles (`11` Speed · `4` Balanced · `90` Archive), achieving **`792.6 ms`** weighted workload latency vs DuckDB v2.0.1 in-memory `6,007.6 ms` (**7.58×**) and DuckDB Parquet `12,709.0 ms` (**16.03×**), while preserving `100%` parity across all `5 / 5` unseen ad-hoc holdout queries and live incremental inserts.

---

## 4. Graph Traversal & Analytics (`100K` Vertices, `2M` Directed Edges, `6` Cores)

Power-law scale-free directed graph (`100,000` vertices, `2,000,000` edges, mean degree `20.0`, `18.69 MiB` / `19.6 MB` compact Actobase memory footprint, `77.9 ms` build vs DuckDB `306.4 ms`, Kuzu `1,308.8 ms`, SQLite `4,620.4 ms`). Every query verified at `100%` exact parity:

| Graph Operation | Actobase | Kuzu v0.11.3 | DuckDB v2.0.1 | SQLite 3 | Speedup vs Kuzu / DuckDB |
|---|---:|---:|---:|---:|---|
| **1-Hop Distinct** | **0.0021 ms** | 7.798 ms | 1.013 ms | 0.026 ms | **3,736×** vs Kuzu · **485×** vs DuckDB |
| **2-Hop Distinct** (`337K q/s` batched) | **0.0192 ms** | 36.483 ms | 3.637 ms | 12.797 ms | **1,900×** vs Kuzu · **189×** vs DuckDB |
| **3-Hop Exact** | **0.2060 ms** | 70.406 ms | 12.184 ms | 220.349 ms | **342×** vs Kuzu · **59.2×** vs DuckDB |
| **3-Hop Within (Recursive)** | **0.4345 ms** | 285.660 ms | 52.450 ms | — | **658×** vs Kuzu · **121×** vs DuckDB |
| **Point-to-Point Shortest Path** | **0.0236 ms** | 21.957 ms | 41.515 ms | 2,062.989 ms | **932×** vs Kuzu · **1,762×** vs DuckDB |
| **Hybrid 2-Hop + Attribute Filter** | **0.0456 ms** | 11.762 ms | 6.752 ms | 25.619 ms | **258×** vs Kuzu · **148×** vs DuckDB |
| **PageRank (20 Iters, 6 Cores)** | **60.97 ms** | — | 2,616.29 ms | 62,943.68 ms | **42.9×** vs DuckDB · **1,032×** vs SQLite (`9.76e-19` max diff) |

---

## 5. Vector Similarity Search & GPU-Accelerated Analytics

### 5A. `100K × 768d` Embeddings (`Top-10`, `1,000`-Query Batch, `6` Cores) — CPU & GPU SOTA

**15-Round Interleaved Cold-L3 CPU Shootout (`≥ 99.5%` Recall@10) & Warm Matched-Recall Sweep:**

| Engine & Mode | Cold-L3 QPS (`≥99.5%`) | Warm QPS (`≥99.5%`) | Warm QPS (`≥99.8%`) | Recall@10 | Advantage |
|---|---:|---:|---:|---:|---|
| **Actobase CPU Quantized + Exact Rerank** | **38,697 QPS** | **56,708 QPS** (`0.139 ms` p50) | **46,232 QPS** (`0.115 ms` p50) | **99.69% / 99.91%** | **1.94×** vs FAISS Quantized · **2.29×** vs FAISS FP32 · **4.30×** vs USearch FP32 (cold-L3) |
| **Actobase CPU Indexed (FP32)** | **18,838 QPS** | **20,906 QPS** (`0.160 ms` p50) | **17,724 QPS** | **99.67% / 99.92%** | **1.11×** vs FAISS FP32 · **1.40×** vs USearch FP16 · **2.09×** vs USearch FP32 (cold-L3) |
| **Actobase GPU Exact** (`batch=256` / `1,000`) | — | **47,440 / 42,709 QPS** | — | **100.0%** | **24.6×** at `batch=1,000` vs FAISS Flat Exact (`1,737 QPS`) |
| **Actobase Filtered Hybrid (`10%` Predicate)** | — | **9,521 QPS** (`0.427 ms` p50) | — | **99.96%** | `100%` predicate compliance · **58.6×** vs DuckDB filtered (`25.03 ms`) |
| **FAISS v1.16.1** Quantized + Refine | 19,923 QPS | 33,384 QPS | 24,987 QPS | 99.51% / 99.97% | Standalone library |
| **FAISS v1.16.1** Indexed (FP32) | 16,918 QPS | 19,940 QPS | 16,835 QPS | 99.55% / 99.90% | Standalone library |
| **USearch v2.26.6** Indexed (FP16) | 13,429 QPS | 17,920 QPS | 14,606 QPS | 99.57% / 99.85% | Standalone library |
| **USearch v2.26.6** Indexed (FP32) | 9,005 QPS | 13,126 QPS | 11,412 QPS | 99.65% / 99.81% | Standalone library |
| **FAISS v1.16.1** CPU Flat IP Exact | — | 1,737 QPS (`19.77 ms` p50) | — | 100.0% | `575.8 ms` / 1,000 queries |

### 5B. Larger-Scale GPU-Accelerated Vector & Columnar Analytics

- **`500K × 384d` Exact Vector Search (`100.0%` Recall@10):** `1.44 ms` single-query online wall (`540.9 GB/s` effective bandwidth), **`18,127 QPS`** at `batch=256` (**51.1×** faster than 6-core CPU exact).
- **`100M`-Element Columnar Aggregation (GPU-Accelerated):**
  - Unfiltered `SUM(int32)`: **`0.714 ms`** (`578.8 GB/s`) — **77.8×** vs DuckDB v2.0.1 (`55.58 ms`), `0` bit diff.
  - Filtered `SUM(int32)` (`30%` selectivity): **`1.426 ms`** (`581.1 GB/s`) — **45.6×** vs DuckDB v2.0.1 (`65.06 ms`), `0` bit diff.
  - Filtered `SUM(float64)` (`30%` selectivity): **`2.107 ms`** (`581.2 GB/s`) — **27.9×** vs DuckDB v2.0.1 (`58.87 ms`), rel diff `1.79e-13`.

---

## 6. Transactional OLTP: Durable Storage, MVCC/SSI (`Hermitage 7/7`) & Mixed HTAP

### 6A. Durable Storage OLTP (`300,000` Accounts, `T=6` & `T=1`)

All engines run with persistent fsync durability enabled and verified final balance checksums:

| Workload | Actobase | Fastest Rival | Additional Rivals |
|---|---:|---:|---|
| **Durable Batch (`T=6`, `batch=50`)** | **478.28 ms** | redb `1,207.86 ms` (**2.53×**) | SQLite (WAL) `1,682.32 ms` (`3.52×`), LMDB `1,804.03 ms` (`3.77×`), fjall `2,100.52 ms` (`4.39×`) |
| **PK Point Lookups (`T=6`)** | **7.99 ms** | LMDB `81.89 ms` (**10.2×**) | redb `98.93 ms` (`12.4×`), fjall `178.94 ms`, SQLite `1,425.87 ms` |
| **Durable Single-Tx (`T=6`)** | **2,346.03 ms** | redb `4,172.64 ms` (**1.78×**) | LMDB `7,554.61 ms` (`3.22×`), fjall `11,044.28 ms`, SQLite (WAL) `11,312.91 ms` |
| **Durable Batch (`T=1`, `batch=50`)** | **340.07 ms** | redb `482.65 ms` (**1.42×**) | LMDB `885.22 ms` (`2.60×`), RocksDB `1,303.93 ms` (`3.83×`), SQLite (WAL) `1,361.86 ms` (`4.00×`), fjall `1,369.26 ms` (`4.03×`) |
| **PK Point Lookups (`T=1`)** | **23.68 ms** | LMDB `264.89 ms` (**11.2×**) | redb `341.86 ms`, fjall `774.03 ms`, RocksDB `1,223.71 ms`, SQLite `1,941.12 ms` |

### 6B. Serializable Snapshot Isolation (MVCC/SSI) & Ordered Range Scans (`100K–300K` Accounts)

- **Hermitage Isolation Suite:** **`7 / 7` passed** (`G0`, `G1a`, `G1b`, `G1c`, `P4`, `A5B` write-skew with `0` violations across `2,000` 6-thread stress rounds, `P3` phantom read prevention) + `3 / 3` crash-recovery atomicity tests (`100%` balance conservation).

| MVCC/SSI Workload | Actobase | LMDB | SQLite (WAL) | Speedup |
|---|---:|---:|---:|---|
| **Durable Storage Transfers (`T=6`, fsync)** | **2,289 TPS** (`2.66 ms` p50) | 340 TPS | 126 TPS | **6.73×** vs LMDB · **18.12×** vs SQLite |
| **In-Memory Transfers (`T=1`)** | **765,909 TPS** (`1.11 µs` p50) | 128,312 TPS | 76,679 TPS | **5.97×** vs LMDB · **9.99×** vs SQLite |
| **In-Memory Transfers (`T=6`)** | **398,190 TPS** (`1.97 µs` p50) | 66,644 TPS | 17,965 TPS | **5.97×** vs LMDB · **22.17×** vs SQLite |
| **Ordered Range Scans (`300K` accts, `LIMIT 50`, `T=6`)** | **1.82M q/s** (`1.52 µs` p50) | 1.67M q/s | 281.8K q/s | **1.09×** vs LMDB · **6.44×** vs SQLite |
| **Mixed HTAP (`5` durable writers + `1` reader)** | **1,738 W-TPS / 4,122 R-SPS** | 343 / 808 | 117 / 175 | **5.07× / 5.10×** vs LMDB · **14.86× / 23.56×** vs SQLite (`0` anomalies) |

---

## 7. Zero-Downtime Online Schema Evolution & Multi-Tenant Platform

### 7A. Online Schema Evolution & Workload-Adaptive Layout (`1,000,000` Live Rows, `6` Cores)

- **Online `ADD FIELD`:** **`2.37 µs`** cutover pause while sustaining **`21.67M ops/s`** (`195 ns` p50, `545 ns` p99) during live background migration (`0` errors, `1M/1M` row integrity, `100%` old-version memory reclaimed).
- **Online `DROP FIELD` (`64 B`) & `WIDEN TYPE (i32 → i64)`:** **`1.89 µs`** and **`1.61 µs`** cutover pauses, **`51.5%`** total memory footprint reclaimed online.
- **Automatic Workload-Adaptive Layout (`Row ↔ Hot/Cold Split ↔ Columnar`):** **`1.06–1.51 µs`** online cutover, **`0`** hysteresis flaps, **`2.03×`** faster than static columnar on wide OLTP (`22.35M ops/s`), **`1.28×`** faster than static row on hot-subset mixed workloads (`30.53M ops/s`), and **`18.81×`** faster than static row on narrow analytical scans — `100%` exact checksum parity across all transitions.

### 7B. Unified Hot-to-Archive Tiered Storage (`200K × 105 cols` Web Analytics & `1M × 12 cols` Time-Series)

One unified storage format dominates all tested columnar storage engines (`Arrow IPC`, `Apache Parquet Max Compression`, `DuckDB Native`, `Vortex Compact`, `Lance v2.1`) on the full-materialized 2D Pareto frontier (`bytes/row` vs full open+alloc+decode latency):

| Storage Tier / Engine | Web Analytics (`200K × 105c`) | Time-Series (`1M × 12c`) | Advantage |
|---|---:|---:|---|
| **Actobase Hot (Zero-Copy Scan)** | **46.0 GB/s** (`3.97 ms`) | **43.5 GB/s** (`4.26 ms`) | **1.84×** faster than Arrow IPC Zero-Copy (`7.31 ms` wide analytics) |
| **Actobase Warm Speed** | **5.44×** @ **12.01 GB/s** (`15.2 ms`) | **4.21×** @ **9.01 GB/s** (`20.6 ms`) | Sub-25 ms full open+alloc+decode |
| **Actobase Warm Balanced** | **8.11×** @ **5.99 GB/s** (`30.5 ms`) | **6.57×** @ **5.41 GB/s** (`34.2 ms`) | **8.0×** faster & `10.0%` smaller than Parquet Max Comp. (wide) · **12.3×** faster (time-series) |
| **Actobase Deep Archive** | **9.42×** (`97.0 B/row` · `141.4 ms`) | **7.88×** (`23.5 B/row` · `204.7 ms`) | **8.5%–21.2% smaller** & **2.2×–2.4× faster** to decode than Vortex Compact |
| **Hybrid Live-Tiered File** | `0.82 ms` cold / `0.29 ms` warm | `0.80 ms` cold / `0.90 ms` warm | **8.4×–14.0×** (cold) / **12.4×–23.4×** (warm) vs 65K-RG Parquet pushdown · `6.45 GB/s` live column promote |

### 7C. Unified Multi-Tenant RLS Isolation, `512`-Tenant Live Key Rotation & Reactive Fanout

- **512 Live Tenants/Node & Zero-Downtime Key Rotation:** **`512 / 512`** simultaneous active tenants per node (`0` errors), **`0.25 ms`** wait-free key-rotation sync (`0` process restarts), with `100%` tenant SQL table preservation across key rotation and full restart survival.
- **Adversarial Multi-Tenant RLS Isolation (`20` Tenants):** **`10 / 10` core attack vectors blocked** (`0` cross-tenant rows leaked across OLTP, vector search, graph traversal with `200` adversarial cross-tenant bridge edges quarantined, columnar OLAP, **`54 / 54`** SQL injection, UNION/subquery & RBAC bypass payloads blocked, and reactive subscriptions).
- **Transactional Reactive Fanout (`100` live subscribers, `1,000` transfers, `52,000` deliveries):** **`186.2 µs`** commit-to-subscriber p50 (`535.6 µs` p99), **`0`** phantom notifications on aborted/conflicted transactions, **`100%`** materialized-view balance reconciliation.
- **Combined 1-Call Hybrid Endpoint (MVCC Transfer + Reactive + Filtered Vector Top-10 + 2-Hop Graph under RLS):** **`1.27 ms` p50** end-to-end (`116 µs` OLTP transfer + reactive, `969 µs` filtered vector top-10, `134 µs` 2-hop trusted graph).

---

## 8. SQL Parity, `403 / 403` Machine-Checked Formal Proofs & Crash Durability

- **Official SQLite `sqllogictest` Corpus:** **`622 / 622` files completed**, **`210,786 / 210,786` statements**, **`5,729,092 / 5,729,093` active queries** (`7,195,342` raw queries), **`100.0%` SQLite 3 semantic parity** in `72.29 s` (`79.3K q/s` sustained, **`580.4K q/s` peak**).
- **Differential SQL Verification:** **`43 / 43` full native ClickBench SQL (`0` fallback, `100%` parity)** + **`34 / 34`** complex-SQL adversarial tests, **`1,000 / 1,000`** randomized differential fuzz queries matching SQLite 3 (`0` divergences), **`150 / 150`** Ternary Logic Partitioning (TLP) 3VL invariants, compiled SQL `99.87%` pass at `96.2K q/s`.
- **Machine-Checked Formal Verification (`403 / 403` Proofs across `11` Verified Modules, `0` Unproved Assumptions, `0` Custom Axioms, `17 / 17` Adversarial Formal Mutations Rejected):**

| Verified Architecture Module | Machine-Checked Proofs | Verified Invariants |
|---|---:|---|
| **1. Columnar Storage & Predicate Pruning** | **30** | Generational ID injectivity, disjoint column offsets, zero false predicate pruning, exact chunk recombination |
| **2. Crash-Safe Durable Recovery** | **20** | Checksum tamper detection, monotonic sequence chaining, torn-tail linearizability, idempotent restart |
| **3. Strict-Serializable MVCC/SSI & Ledger Conservation** | **17** | Snapshot stability, zero dirty/lost writes, write-skew & phantom impossibility, safe reclamation, exact balance conservation |
| **4. Wait-Free Key Rotation & Fail-Closed Auth** | **14** | Fail-closed empty/missing credentials, zero torn reads across key epochs, complete post-barrier revocation |
| **5. Multi-Tenant Non-Interference (SQL · Vector · Graph · Reactive)** | **16** | Unbypassable RLS predicates, cross-tenant graph edge quarantine, zero cross-tenant reactive delivery, RBAC safety |
| **6. Zero-Downtime Schema Evolution & Layout Equivalence** | **16** | Zero-rewrite online `ADD`/`DROP` semantics, lossless type widening, compaction & adaptive layout bijection equivalence |
| **7. Certified Layout & Zero-Overlap Visualization** | **41** | Zero label/bar/marker overlap invariants, exact viewport bounds, scale monotonicity, 1:1 SVG/PPTX coordinate fidelity |
| **8. Tenant Rotation, Tiered Storage, Lock-Free IPC & Auto-Schema** | **58** | Wait-free 512-tenant epoch isolation (`14`), hot-to-archive round-trip & hybrid pruning (`15`), zero-copy IPC memory safety (`14`), automated schema evolution soundness (`15`) |
| **9. Raft Consensus, Group-Commit Durability, Hybrid Search & Autoscaling** | **59** | Election safety, linearizable read-index fencing, torn-tail log recovery, tenant-isolated hybrid ranking, and best-price autoscaler caps |
| **10. Incremental Views, Migration/CDC, PG Wire & Edge WebAssembly** | **67** | Exact DBSP incremental join/aggregate deltas, idempotent CDC catch-up, parameterized query injection freedom, and edge linear-memory bounds |
| **11. Distributed 2PC, COW Branching, Remote Cache & Metering Ledger** | **65** | Presumed-abort 2PC & deadlock-free lock ordering, refcounted COW GC & PITR, range-cache coherence, and idempotent non-overdraft metering |
| **Total** | **403 / 403** | **`0` unproved assumptions · `0` custom axioms · `17 / 17` adversarial formal mutations rejected** |

- **Scope:** Proofs formally verify the mathematical protocol and algorithm models across all `11` modules with `0` unproved assumptions and `0` custom axioms. Fixed-width hardware caps, OS/filesystem faults, and network timeouts are outside the mathematical model.
- **Deterministic Fault-Injection Crash Recovery:** **`120 / 120` fault seeds passed** across **`180,000` simulated operations** and **`600` crash-recovery cycles** (`0` data-safety failures).

---

## 9. Unified 6-Protocol Edge & Wire Networking, Edge WebAssembly & Agent Onboarding

### 9A. Unified 6-Protocol Server (`0` Hot-Path Allocs · `0` Locks · `10.97 MiB` Idle RSS)

| Protocol | Actobase Unified Server | Fastest Rival | Additional Rivals |
|---|---:|---:|---|
| **HTTP/1.1 (`64` conn)** | **271,216 QPS** | Nginx 1.28.3 `189,269 QPS` (**1.43×**) | Bun 1.2.22 `122,683` (`2.21×`) · Go 1.24.1 `98,110` (`2.76×`) |
| **HTTP/2 TLS (`4×32` mux)** | **137,703 QPS** (`744 µs` p50) | Nginx 1.28.3 `78,577 QPS` (**1.75×**) | Go 1.24.1 `57,500` (`2.39×`) · Actobase `h2c` `309,676 QPS` |
| **HTTP/3 QUIC (`4×32` mux)** | **290,207 QPS** (`191 µs` p50) | Nginx 1.28.3 `211,122 QPS` (**1.37×**) | `/ping`: Actobase `287,547` vs Nginx `165,010` (**1.74×**) & Rust HTTP/3 `91,238` (**3.15×**) |
| **WebSockets RFC 6455 (`64 B`, `4×16`)** | **1,574,977 msg/s** (`37.2 µs` p50) | Go 1.24.1 `1,273,623 msg/s` (**1.24×**) | Bun 1.2.22 `1,141,633` (`1.38×`) · Nginx WS `738,351` (`2.13×`) |
| **WebTransport over HTTP/3** | **238,487 QPS** BiDi · **221,589 QPS** Dgrams | Native unified support (`0` errors) | `46.6 µs` BiDi serial p50 · `36.2 µs` RFC 9221 datagram p50 |
| **Raw Binary Wire (`64 B`, TCP)** | **2,012,866 QPS** (`30.3 µs` p50) | Go 1.24.1 `1,347,950 QPS` (**1.49×**) | UDP: Actobase `208,677 QPS` vs Go `87,393 QPS` (**2.39×**) |

### 9B. `ACTOWIRE v1`, Edge WebAssembly & Agent Onboarding

- **`ACTOWIRE v1` Binary Wire (`1M` rows):** `36.02 MB` (`2.31×` smaller than `83.04 MB` JSON), **`0.485 ms` zero-copy decode (`74.27 GB/s`, `2,687×` faster than JSON `1,303.33 ms`, `1.80×` faster than PyArrow IPC `0.873 ms`)**.
- **Encrypted HTTP/3 Cloud Latency (`ALPN h3`, TLS 1.3):** `0.257 ms` `GET /ping` p50, `0.698 ms` 100K-row query p50, `5.68 ms` 10M-row query p50.
- **Edge WebAssembly Runtime:** **`8.36 KiB` (`8,560 B`) gzipped** (vs `329.7 KiB` gzipped `sql.js` and `8.78 MiB` gzipped `duckdb-wasm`); `0.111 ms` scan on Node (`12.7×` vs `sql.js`) and `0.115 ms` on Bun (`108.2×` vs `sql.js`).
- **Typed Direct-Struct Rollup (`1M` rows):** `3.124 ms` vs DuckDB `15.549 ms` (`4.98×`) and SQLite `2,085.46 ms` (`667.6×`).
- **1-Call Cloud Onboarding & Dual HTTP 402 (`x402` + Stripe):**
  - `POST /v1/signup` (`actobase signup --instant`): **`0.64 ms` p50**, `586` wire bytes (`~147` tokens), provisions an unpaid Free Sandbox tenant with direct Stripe Checkout URL.
  - `POST /v1/projects/{id}/bootstrap` (`acto project bootstrap`): **`1.24 ms` p50**, `672` wire bytes (`~168` tokens).
  - `POST /v1/metered/query` (`x402` Base USDC settlement): **`1.77 ms` p50** challenge + 1-roundtrip settlement; commercial plans Free `$0`, Starter `$19/mo`, Growth `$99/mo`, Scale `$349/mo`, Dedicated `$899+/mo`.
