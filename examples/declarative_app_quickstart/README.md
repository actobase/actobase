# Declarative Full-Stack App Quickstart (JSON Manifest + Typed SDKs)

This standalone example demonstrates how concisely an entire multi-tenant Fintech + AI RAG + Live Reactive Stream application can be declared in [`app.manifest.json`](app.manifest.json) and consumed through the open `actobase` Python, TypeScript, and C SDKs:

1. **Single-File App Manifest (`app.manifest.json`)** — declares JWT roles, mandatory tenant Row-Level Security (`tenant_id == auth.tenant`), dual Stripe + `x402` Base USDC billing plans, multi-model entities (`Accounts` OLTP, `Documents` Vector RAG, `Events` OLAP), typed read/write operations with zero manual indexes, and live zero-polling reactive subscriptions.
2. **Typed Multi-Language SDK Codegen** — maps declared entities into `actobase.Schema` and generates zero-dependency Python, TypeScript, and C typed bindings (`generate_all_bindings`).
3. **Strict-Serializable OLTP + Live Reactive Streams** — executes atomic multi-tenant transfers with exact per-tenant balance conservation while blocking cross-tenant and negative-balance mutations (`0` phantom alerts on aborts, `0` cross-tenant leaks).
4. **Tenant-Isolated Vector RAG + `ACTOWIRE v1` Analytics** — runs cosine Top-5 retrieval strictly scoped to the authenticated tenant (`0` leaks), frames committed events over `ACTOWIRE v1`, and verifies SQL analytics rollups against `sqlite3` (`100%` exact parity).

## Run Locally

```bash
python3 examples/declarative_app_quickstart/run_demo.py
```

Structured JSON mode:

```bash
python3 examples/declarative_app_quickstart/run_demo.py --json
```

## Instant Cloud Provisioning

```bash
actobase init
actobase sql "SELECT 42 AS answer"
```
