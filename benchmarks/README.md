# Actobase Public Benchmark Reproduction Kit

Reproduce Actobase analytical benchmarks and verify 100% SQL numeric parity from any machine using only standard SQL and the open [`ACTOWIRE v1`](../spec/ACTOWIRE_V1.md) wire protocol over HTTP/3 (`ALPN h3`) or HTTPS — no proprietary server source code required.

## 1. Instant Zero-Setup Smoke Test (< 1 Second)

Verify deterministic PCG64 data generation, `ACTOWIRE v1` columnar encoding/decoding, query execution on `LocalDevShim`, and exact SQL parity (DuckDB when installed, or Python stdlib `sqlite3`):

```bash
python3 benchmarks/repro.py --local-smoke
```

Save structured JSON output for CI or third-party auditing:

```bash
python3 benchmarks/repro.py --local-smoke --rows 20000 --trials 5 --out smoke_report.json
```

## 2. Benchmark Any Live Actobase HTTP/3 Endpoint

Target Actobase Cloud (`https://api.actobase.com`) or a local encrypted HTTP/3 instance (`https://127.0.0.1:4433`) with exact DuckDB parity verification:

```bash
# Hosted Actobase Cloud
python3 benchmarks/repro.py \
  --url https://api.actobase.com \
  --api-key "$ACTOBASE_API_KEY" \
  --rows 100000 \
  --trials 5 \
  --verify-duckdb \
  --out cloud_bench.json

# Local loopback endpoint (self-signed TLS)
python3 benchmarks/repro.py \
  --url https://127.0.0.1:4433 \
  --insecure \
  --verify-parity
```

API keys are passed exclusively via a `0o600` temporary `curl -K` config file — never exposed in process command-line arguments.

## 3. Benchmark a SHA256-Pinned Opaque Local Runner

For air-gapped or third-party benchmark harnesses, `repro.py` can launch a SHA256-verified opaque runner executable on loopback UDP/QUIC and refuse execution if the digest mismatches:

```bash
python3 benchmarks/repro.py \
  --binary ./actobase-bench-runner \
  --binary-sha256 "<expected-sha256-hex>" \
  --rows 50000 \
  --trials 5 \
  --verify-duckdb
```

## 4. Custom SQL & ClickBench Driver

Run any newline-separated SQL workload file:

```bash
python3 benchmarks/repro.py \
  --suite custom-sql \
  --sql-file path/to/queries.sql \
  --url https://127.0.0.1:4433 \
  --insecure
```

See [`clickbench/`](clickbench/README.md) for the drop-in ClickBench black-box submission template (`template.json`, `query.sh`, and `README.md`).

## Full Reference Results

Complete multi-model benchmark tables and methodology are published in [`BENCHMARKS.md`](../BENCHMARKS.md), [`site/bench_data.json`](../site/bench_data.json), and interactively at [https://actobase.com](https://actobase.com).
