# Real-Time Web & Product Analytics Example

This standalone example demonstrates an end-to-end analytical telemetry pipeline on Actobase:

1. **Declarative Columnar Schema (`schema.json`)** — defines a typed `WebEvents` table (`u64`, `u32`, `dict_str`, `i64`, `f64`, `bool`) with cardinality hints and secondary index metadata.
2. **Typed SDK Generation** — emits zero-dependency Python, TypeScript, and C client bindings directly from `schema.json`.
3. **`ACTOWIRE v1` Binary Framing** — encodes 25,000 events into a single 64-byte-aligned columnar binary frame, verifies zero-copy decode, and compares wire size against JSON.
4. **Multi-Group SQL Rollups + Parity Check** — ingests the binary frame into `LocalDevShim`, runs KPI, tier-revenue, regional latency, and 2D `(region, event_type)` rollups, decodes binary `QueryMeta`, and verifies 100% numeric parity against `sqlite3`.

## Run Locally (Zero Setup)

```bash
python3 examples/realtime_analytics/run_analytics.py
```

Emit structured JSON or persist generated Python/TypeScript/C bindings to disk:

```bash
python3 examples/realtime_analytics/run_analytics.py --rows 50000 --emit-sdk /tmp/analytics_sdk --json
```

## Promote to Actobase Cloud (HTTP/3 + `ACTOWIRE v1`)

```bash
# 1. Provision an instant sandbox key (0.64 ms)
actobase signup --instant --save --json

# 2. Generate typed bindings via CLI
acto codegen --schema examples/realtime_analytics/schema.json --out ./sdk --json

# 3. Run the exact same script against Actobase Cloud over HTTP/3
python3 examples/realtime_analytics/run_analytics.py \
  --endpoint https://api.actobase.com \
  --api-key "$ACTOBASE_API_KEY"
```
