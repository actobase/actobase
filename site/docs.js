/* ==========================================================================
   Actobase Documentation Hub (/docs/*)
   History-API routed, searchable, zero-CDN, light/dark theme compatible.
   ========================================================================== */
(function (root) {
  "use strict";

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  const DOC_PAGES = [
    {
      path: "/docs",
      group: "Start Here",
      navLabel: "Overview",
      title: "Actobase Documentation",
      summary: "One fast database and app platform replacing Postgres, separate analytics warehouses, vector & graph stores, app hosting, and Power BI.",
      keywords: "overview intro architecture postgres analytics bi vector graph pricing",
      sections: [
        {
          heading: "What Actobase Replaces",
          body: `
            <p>Most production apps stitch together five or six billed services: a transactional database, a separate analytics warehouse, an ETL sync pipeline, a vector database, a hosting platform, and a per-seat BI tool. Every network hop adds latency and every extra vendor multiplies your bill.</p>
            <p>Actobase puts them inside one self-tuning engine and runs your app on the same server right beside your data:</p>
            <div class="docs-grid">
              <a class="doc-card" href="/docs/quickstart">
                <div class="doc-card-k">10-Second Start</div>
                <h4>Quickstart</h4>
                <p>Install the CLI, create a database, run SQL, and import a CSV with zero manual schema setup.</p>
              </a>
              <a class="doc-card" href="/docs/postgres-and-sql">
                <div class="doc-card-k">Drop-In SQL</div>
                <h4>Postgres &amp; Analytics</h4>
                <p>Connect with psql, libpq, or Bun SQL. Run transactions, analytics, window functions, and live views.</p>
              </a>
              <a class="doc-card" href="/docs/sdks">
                <div class="doc-card-k">Every Language</div>
                <h4>SDKs, Edge &amp; Agents</h4>
                <p>Python, TypeScript, Rust, Go, C, standalone 29.3 KiB Edge WebAssembly, and HTTP 402 agent billing.</p>
              </a>
              <a class="doc-card" href="/docs/console-and-bi">
                <div class="doc-card-k">$0 / Viewer</div>
                <h4>Console &amp; Built-In BI</h4>
                <p>Live SQL dashboards, multi-tenant embedded BI, and 1:1 editable PowerPoint exports with zero ETL.</p>
              </a>
              <a class="doc-card" href="/docs/migrate">
                <div class="doc-card-k">Zero Downtime</div>
                <h4>Migrate &amp; Branch</h4>
                <p>Import CSV/NDJSON/SQLite without CREATE TABLE, create instant copy-on-write branches, and recover to any point in time.</p>
              </a>
              <a class="doc-card" href="/docs/security">
                <div class="doc-card-k">Verified Core</div>
                <h4>Security &amp; Verification</h4>
                <p>TLS 1.3, SCRAM-SHA-256, per-customer isolation, 2,069 machine-checked protocol checks, and reproducible benchmarks.</p>
              </a>
            </div>`,
        },
        {
          heading: "Measured Highlights",
          body: `
            <div class="doc-table-wrap">
              <table class="doc-table">
                <thead>
                  <tr><th>Workload</th><th>What It Means for Your App</th><th>Measured Result</th></tr>
                </thead>
                <tbody>
                  <tr><td><strong>10-query page load</strong></td><td>App and database live on the same node instead of crossing the cloud network.</td><td><code>3.4 ms</code> vs <code>15–110 ms</code> networked stacks</td></tr>
                  <tr><td><strong>Web-traffic analytics</strong></td><td>43 real-world analytics queries run natively with zero fallback to another engine.</td><td><code>3.88×</code> faster overall than DuckDB 2.0.1 (up to <code>32.7×</code> on heavy queries)</td></tr>
                  <tr><td><strong>AI &amp; semantic search</strong></td><td>Search 100K 768-dim vectors at 99.7% recall inside your main database.</td><td><code>38.7K–56.7K QPS</code> CPU · <code>47.4K QPS</code> GPU exact</td></tr>
                  <tr><td><strong>Built-in BI</strong></td><td>Live dashboards &amp; editable PowerPoint decks straight from live SQL.</td><td><code>$0/viewer</code> · <code>$0 ETL</code> · <code>$0</code> separate warehouse</td></tr>
                  <tr><td><strong>Edge WebAssembly</strong></td><td>Embed a standalone zero-import query engine in browsers or edge workers.</td><td><code>29.3 KiB</code> raw (<code>12.36 KiB</code> gzip), <code>0</code> imports</td></tr>
                  <tr><td><strong>Safety verification</strong></td><td>Mathematical checks over core storage, recovery, transactions, and isolation models.</td><td><code>2,069 / 2,069</code> checks across <code>37</code> modules (<code>0</code> unproved)</td></tr>
                </tbody>
              </table>
            </div>`,
        },
      ],
    },
    {
      path: "/docs/quickstart",
      group: "Start Here",
      navLabel: "10-Second Quickstart",
      title: "10-Second Quickstart",
      summary: "Install once, create a database in one command, run your first query, or import data with zero manual DDL.",
      keywords: "install curl cli init sql import quickstart python typescript node bun postgres",
      sections: [
        {
          heading: "1. Install the CLI & Create a Database",
          body: `
            <p>One line installs the standalone CLI with zero package-manager conflicts or virtual environments:</p>`,
          code: {
            lang: "bash",
            label: "Terminal",
            text: `curl -fsSL https://actobase.com/install.sh | sh
actobase init
actobase sql "SELECT 42 AS answer"`,
          },
        },
        {
          heading: "2. Import Real Data Without Writing CREATE TABLE",
          body: `
            <p>Drop any CSV, NDJSON, or SQLite file. Actobase automatically infers column types and foreign-key relationships, loads the rows, and generates starter KPIs and charts:</p>`,
          code: {
            lang: "bash",
            label: "Zero-DDL Import",
            text: `actobase load customers.csv
actobase load orders.csv
actobase insights
actobase query "SELECT customer_id, SUM(amount) AS total FROM orders GROUP BY customer_id"`,
          },
        },
        {
          heading: "3. Connect From Your Language",
          body: `
            <p>Every SDK shares the same SQL, vector, graph, and row-isolation semantics locally and in the cloud:</p>`,
          code: {
            lang: "python",
            label: "Python",
            text: `from actobase import ActobaseClient

client = ActobaseClient.from_env()  # uses ACTOBASE_ENDPOINT + ACTOBASE_API_KEY
res = client.query("SELECT 42 AS answer")
print(res.rows)  # [[42]]`,
          },
        },
        {
          heading: "4. Connect From TypeScript (Node or Bun)",
          body: `
            <p>Use the zero-dependency TypeScript client for cloud queries or local development parity:</p>`,
          code: {
            lang: "typescript",
            label: "TypeScript (Bun / Node 24)",
            text: `import { ActobaseClient } from "actobase";

const db = ActobaseClient.fromEnv();
const result = await db.query("SELECT 42 AS answer");
console.log(result.rows);`,
          },
        },
        {
          heading: "5. Estimate Your Cloud & BI Bill",
          body: `
            <p>Compare exact monthly bills side by side using our live, audited 2026 calculators—no signup required:</p>
            <ul>
              <li><a href="/calculator">Cloud App + Database Stack Calculator</a> (vs Vercel, Supabase, Neon, Pinecone, Fly.io, Render, Railway, AWS, ClickHouse, Snowflake)</li>
              <li><a href="/calculator/bi">Built-In BI Calculator</a> (vs Power BI / Fabric, Tableau Cloud, Google Looker, Metabase, Preset)</li>
            </ul>`,
        },
      ],
    },
    {
      path: "/docs/postgres-and-sql",
      group: "Core Platform",
      navLabel: "Postgres & SQL",
      title: "Postgres Compatibility & SQL Guide",
      summary: "Keep your existing Postgres drivers, run fast analytics and window queries on the same data, and maintain real-time views.",
      keywords: "postgres pgwire libpq psql bun sql transactions mvcc ssi window asof ohlcv dbsp incremental views copy scram",
      sections: [
        {
          heading: "Drop-In PostgreSQL Wire v3.0",
          body: `
            <p>Actobase speaks standard PostgreSQL wire protocol v3.0 with TLS 1.3 and SCRAM-SHA-256 authentication. Official <code>libpq v18</code> and <code>Bun 1.2.22</code> native SQL drivers are verified end-to-end across Simple Queries, Extended Queries, prepared statements, Binary OIDs, parameterized safety, and streaming <code>COPY</code> (CSV/TSV).</p>`,
          code: {
            lang: "bash",
            label: "psql / libpq",
            text: `psql "postgresql://tenant:\${ACTOBASE_API_KEY}@api.actobase.com:5432/main?sslmode=require"
\copy events(id, user_id, amount) FROM 'events.csv' WITH (FORMAT csv, HEADER true);`,
          },
        },
        {
          heading: "Strict-Serializable Transactions (Zero Lost Updates)",
          body: `
            <p>Every transactional write uses strict-serializable MVCC isolation (verified across all 7 Hermitage isolation tests and 2,000 adversarial write-skew rounds with zero anomalies). Your balances, inventory counts, and multi-row workflows stay exact under concurrent load—while analytical queries run live against the same dataset.</p>`,
          code: {
            lang: "sql",
            label: "Atomic Transfer",
            text: `BEGIN;
UPDATE accounts SET balance = balance - 100 WHERE id = 1 AND balance >= 100;
UPDATE accounts SET balance = balance + 100 WHERE id = 2;
COMMIT;`,
          },
        },
        {
          heading: "Analytics, Window Functions & Time-Series",
          body: `
            <p>Run rollups, joins, top-K leaderboards, and time-series queries directly on your operational data—no separate warehouse or nightly ETL sync:</p>
            <ul>
              <li><strong>43 real-world web-traffic analytics queries</strong> execute natively in <code>202.46 ms</code> total vs DuckDB 2.0.1's <code>785.63 ms</code> (<code>3.88×</code> faster wall time, up to <code>32.7×</code> on heavy aggregations, zero fallback).</li>
              <li><strong>Vectorized SQL windows &amp; time-series:</strong> <code>ROW_NUMBER</code>, <code>LAG</code>/<code>LEAD</code>, rolling <code>ROWS</code> and <code>RANGE</code> frames, <code>PERCENTILE_CONT</code>, <code>ASOF JOIN</code>, and OHLCV gap-fill buckets.</li>
              <li><strong>Built-in AI vector &amp; graph queries:</strong> Combine SQL filters with 768-dim vector similarity search and multi-hop graph traversals in one roundtrip.</li>
            </ul>`,
        },
        {
          heading: "Real-Time Incremental Views",
          body: `
            <p>Instead of recomputing heavy dashboard queries from scratch on every refresh, incremental views maintain joined aggregates, min/max, and top-K results as rows arrive—measured at <code>5.97 µs</code> p50 single-event update (<code>21.4 µs</code> end-to-end) and <code>142K events/s</code> on 5M joined rows with exact DuckDB 2.0.1 parity across inserts, updates, and deletes.</p>`,
        },
      ],
    },
    {
      path: "/docs/sdks",
      group: "Developers",
      navLabel: "SDKs, Edge & Agents",
      title: "SDKs, Edge WebAssembly & AI Agents",
      summary: "Zero-dependency client libraries, a 29.3 KiB standalone WebAssembly engine, and 0.64 ms autonomous agent onboarding with HTTP 402.",
      keywords: "sdk python typescript node bun rust go c wasm webassembly edge agent http 402 x402 stripe openapi manifest",
      sections: [
        {
          heading: "Language SDKs & Wire Performance",
          body: `
            <p>Actobase supports standard JSON APIs, PostgreSQL drivers, and a zero-copy binary columnar wire format that decodes <strong>2,687× faster than JSON</strong> (<code>74.3 GB/s</code>) and cuts payload size by <code>2.31×</code>.</p>
            <div class="doc-table-wrap">
              <table class="doc-table">
                <thead>
                  <tr><th>Runtime</th><th>Package / Entry</th><th>Best For</th></tr>
                </thead>
                <tbody>
                  <tr><td><strong>Python</strong></td><td><code>packages/actobase/</code></td><td>APIs, notebooks, data pipelines, CLI workflows</td></tr>
                  <tr><td><strong>TypeScript / Bun / Node</strong></td><td><code>packages/actobase-ts/</code></td><td>Full-stack web apps, serverless handlers, edge workers</td></tr>
                  <tr><td><strong>Rust / C</strong></td><td>OpenAPI + binary wire</td><td>Ultra-low-latency services and embedded systems</td></tr>
                  <tr><td><strong>Postgres Drivers</strong></td><td><code>libpq</code>, <code>psql</code>, Bun SQL</td><td>Existing ORMs, BI tools, zero-rewrite migrations</td></tr>
                </tbody>
              </table>
            </div>`,
        },
        {
          heading: "Standalone 29.3 KiB Edge WebAssembly",
          body: `
            <p>Run queries directly in browsers, desktop apps, or edge workers with zero network dependency:</p>
            <ul>
              <li><strong>Zero-import full edge runtime:</strong> <code>29,998 B</code> raw (<code>29.3 KiB</code>, <code>12.36 KiB</code> gzip), <code>0</code> imports, <code>44</code> exports, zero standard-library or WASI dependencies.</li>
              <li><strong>Micro embedded runtime:</strong> <code>8.36 KiB</code> gzipped (vs <code>329.7 KiB</code> for <code>sql.js</code> and <code>8.78 MiB</code> for DuckDB-WASM).</li>
            </ul>`,
        },
        {
          heading: "Autonomous AI Agents & HTTP 402 Dual Settlement",
          body: `
            <p>AI agents can discover Actobase, provision an isolated tenant, run hybrid SQL + vector + graph queries, and settle metered usage without human signup forms:</p>
            <ul>
              <li><strong>Instant signup:</strong> <code>0.64 ms</code> provisioning returning a <code>586 B</code> (~147-token) JSON response with tenant ID and API key.</li>
              <li><strong>Machine-readable specs:</strong> <a href="/openapi.json"><code>/openapi.json</code></a> · <a href="/.well-known/agent-manifest.json"><code>/.well-known/agent-manifest.json</code></a> · <a href="/llms.txt"><code>/llms.txt</code></a>.</li>
              <li><strong>HTTP 402 billing:</strong> Metered endpoints return <code>PAYMENT-REQUIRED</code> and <code>X-Stripe-Checkout-Url</code> headers supporting both <code>x402</code> (Base USDC, <code>1.77 ms</code> p50) and Stripe.</li>
            </ul>`,
          code: {
            lang: "bash",
            label: "Agent 1-Call Provisioning",
            text: `curl -sS -X POST https://api.actobase.com/v1/signup | jq .
curl -sS https://actobase.com/.well-known/agent-manifest.json | jq .version`,
          },
        },
      ],
    },
    {
      path: "/docs/console-and-bi",
      group: "Analytics & BI",
      navLabel: "Console & Built-In BI",
      title: "Management Console & $0/Viewer Built-In BI",
      summary: "Replace Power BI, Tableau, Looker, Metabase, and separate ETL connectors with live SQL dashboards and editable PowerPoint exports.",
      keywords: "bi dashboards powerpoint pptx svg console embedded rls white label pricing overage power bi tableau looker metabase preset",
      sections: [
        {
          heading: "Three Clear Tiers — Always $0/Viewer",
          body: `
            <p>Standalone BI tools charge per viewer seat, plus an ETL connector to copy data out of your database, plus a separate warehouse to query stale extracts. Actobase renders live SQL dashboards directly inside your database with zero viewer fees and zero ETL:</p>
            <div class="doc-table-wrap">
              <table class="doc-table">
                <thead>
                  <tr><th>Tier</th><th>Base Price</th><th>Included Capacity</th><th>Key Capabilities</th></tr>
                </thead>
                <tbody>
                  <tr><td><strong>BI Preview</strong></td><td><code>$0 / forever</code></td><td>Unlimited preview viewers · up to 3 live charts</td><td>Instant SQL Studio, management console, SVG export</td></tr>
                  <tr><td><strong>BI Pro</strong></td><td><code>$49 / mo base</code></td><td>15 editors · 100 viewers · 100 dashboards · 15K exports/mo (<code>$15/10K</code> overage)</td><td>Live streaming charts, 1:1 editable PowerPoint (<code>.pptx</code>) export, scheduled snapshots</td></tr>
                  <tr><td><strong>BI Enterprise &amp; Embedded</strong></td><td><code>$249 / mo base</code></td><td>Unlimited viewers · 25K exports/mo (<code>$15/10K</code>) · 700K live renders/mo (<code>$0.35/1K</code>)</td><td>White-label themes, multi-tenant RLS embedded SaaS BI, 3D/4D spatial charts</td></tr>
                </tbody>
              </table>
            </div>
            <p>Explore interactive sample dashboards with zero login in the <a href="/bi/">Live BI Preview</a>, or model your exact team size in the <a href="/calculator/bi">Built-In BI Calculator</a>.</p>`,
        },
        {
          heading: "Public Pricing & Live Estimator API",
          body: `
            <p>Every calculator number comes from public, unauthenticated JSON endpoints backed by audited 2026 published list rates:</p>`,
          code: {
            lang: "bash",
            label: "Public Pricing API",
            text: `curl -sS https://api.actobase.com/v1/pricing/comparisons | jq '.presets | length'
curl -sS https://api.actobase.com/v1/pricing/bi | jq '.presets[].workload.preset_id'
curl -sS -X POST https://api.actobase.com/v1/pricing/bi/estimate \\
  -H "Content-Type: application/json" \\
  -d '{"editors":15,"viewers":85,"dashboards":80,"monthly_exports":8000}'`,
          },
        },
        {
          heading: "Zero-DDL Auto-Import in the Console",
          body: `
            <p>Upload CSV or NDJSON directly through the authenticated console endpoint to infer schemas and foreign keys, ingest rows over HTTP/3, and immediately render certified zero-overlap SVG preview dashboards:</p>`,
          code: {
            lang: "bash",
            label: "Console Auto-Import API",
            text: `curl -sS -X POST "https://api.actobase.com/console/api/\${PROJECT_ID}/auto-import" \\
  -H "Authorization: Bearer \${SESSION_TOKEN}" \\
  -H "Content-Type: application/json" \\
  -d '{"mode":"merge","tables":{"customers":"id,name\\n1,Ada\\n","orders":"id,customer_id,total\\n10,1,49.0\\n"}}'`,
          },
        },
      ],
    },
    {
      path: "/docs/migrate",
      group: "Operations",
      navLabel: "Migrate & Branch",
      title: "Migrate Without Downtime & Branch Instantly",
      summary: "Move from Postgres, Supabase, Vercel, or Power BI smoothly using zero-DDL imports, instant copy-on-write branches, and point-in-time recovery.",
      keywords: "migrate import evolve insights supabase vercel postgres branching pitr copy-on-write schema zero downtime",
      sections: [
        {
          heading: "Zero-DDL Import, Evolve & Insights",
          body: `
            <p>The workflow commands eliminate boilerplate schema migrations when onboarding new datasets:</p>
            <ul>
              <li><code>import &lt;files&gt;</code> — infers tables, column types, and foreign keys automatically, loads data, and verifies SHA-256 row checksums.</li>
              <li><code>query &lt;sql&gt; --auto-schema</code> — runs queries against new or evolving tables without manual <code>CREATE TABLE</code> DDL.</li>
              <li><code>evolve --from &lt;data&gt; --dry-run|--apply</code> — applies non-blocking additive columns and lossless type widenings with automatic rollback on conflicts.</li>
              <li><code>insights</code> — generates starter KPIs, top join queries, and chart specs derived directly from the discovered schema.</li>
            </ul>`,
        },
        {
          heading: "Instant Copy-on-Write Branching & PITR",
          body: `
            <p>Test migrations, preview pull requests, or investigate past bugs without duplicating terabytes of data:</p>
            <ul>
              <li><strong>O(1) branching:</strong> measured at <code>5.3 ms</code> p50 durable sync on a <code>256 MiB</code> (<code>917K</code>-key) database.</li>
              <li><strong>Zero idle bloat:</strong> <code>100</code> idle branches share the exact same base pages (<code>1.00×</code> idle footprint vs <code>100×</code> for full copies).</li>
              <li><strong>Point-in-time recovery:</strong> restore or branch from any prior sequence position in <code>5.3 ms</code> p50.</li>
            </ul>`,
        },
        {
          heading: "Zero-Downtime Online Schema Changes",
          body: `
            <p>Online column additions (<code>2.37 µs</code>), drops (<code>1.89 µs</code>, freeing <code>51.5%</code> RAM in the background), and type widenings (<code>1.61 µs</code>) run without locking live reads or writes—verified at <code>21.7M ops/s</code> concurrent traffic with zero errors.</p>`,
        },
        {
          heading: "Migration Checklist",
          body: `
            <ol>
              <li>Export existing data as CSV, NDJSON, SQLite, or PostgreSQL dump (<code>COPY</code>).</li>
              <li>Run <code>actobase load</code> into a fresh database branch and confirm SHA-256 row parity.</li>
              <li>Point your Postgres driver or SDK to Actobase over TLS 1.3 and verify queries against your staging branch.</li>
              <li>Replace separate dashboard/ETL jobs with built-in BI dashboards and <code>.pptx</code> exports.</li>
            </ol>`,
        },
      ],
    },
    {
      path: "/docs/hosting",
      group: "Platform",
      navLabel: "App Hosting & Edge",
      title: "Single-Node App Hosting, Same-Node DB & Edge HTTP/3",
      summary: "Run multi-tenant apps right beside your database with zero-code-change IPC/PGWire bindings, a built-in HTTP/3 reverse proxy, and unified monitoring.",
      keywords: "hosting multi-tenant same-node ipc pgwire edge http3 quic reverse proxy sni websocket monitoring prometheus traceparent slo",
      sections: [
        {
          heading: "Multi-Tenant App Hosting on One Node",
          body: `
            <p>Host multiple production applications on a single isolated host without a separate orchestrator or external PaaS fees:</p>
            <ul>
              <li><strong>Arbitrary runtimes:</strong> native binaries, Bun/Node, Python, and container workloads share the same declarative lifecycle.</li>
              <li><strong>Per-tenant isolation:</strong> dedicated OS user boundaries, explicit memory/CPU/task quotas, health probes, and atomic symlink release swaps with fast rollback.</li>
              <li><strong>No hidden seat or egress hops:</strong> app traffic stays on the same machine as your data, eliminating cross-vendor internal RTT and double billing.</li>
            </ul>`,
        },
        {
          heading: "Zero-Code-Change Same-Node Database",
          body: `
            <p>Every hosted app automatically receives an isolated tenant database namespace and environment bindings—zero manual DSN wrangling:</p>
            <div class="doc-table-wrap">
              <table class="doc-table">
                <thead><tr><th>Transport</th><th>Measured Local Latency</th><th>Best For</th></tr></thead>
                <tbody>
                  <tr><td><strong>Local IPC</strong></td><td><code>13.45 &mu;s</code> p50</td><td>Latency-critical app handlers and live dashboards on the same host</td></tr>
                  <tr><td><strong>Postgres Wire v3.0</strong></td><td><code>52.9K QPS</code> local</td><td>Drop-in existing ORMs, drivers, and migrations with zero code changes</td></tr>
                  <tr><td><strong>HTTP/3 SQL API</strong></td><td><code>323.64 &mu;s</code> loopback</td><td>Remote services, edge workers, and autonomous agents</td></tr>
                </tbody>
              </table>
            </div>`,
        },
        {
          heading: "Built-In Edge HTTP/3 Reverse Proxy",
          body: `
            <ul>
              <li><strong>HTTP/1.1, HTTP/2 &amp; HTTP/3 (QUIC):</strong> native termination with hybrid post-quantum TLS&nbsp;1.3 (<code>X25519MLKEM768</code>) and zero extra proxy hops.</li>
              <li><strong>Multi-domain SNI routing:</strong> serve exact and wildcard virtual hosts, longest-prefix routes, redirects, safe prefix rewrites, and static assets from one binary.</li>
              <li><strong>Full-duplex &amp; streaming ready:</strong> bidirectional WebSocket tunneling, unbuffered SSE streams, per-route body caps, rate limiting, and atomic reload.</li>
            </ul>`,
        },
        {
          heading: "Unified Monitoring &amp; SLOs",
          body: `
            <ul>
              <li><strong>End-to-end tracing:</strong> W3C <code>traceparent</code> propagation flows from the edge proxy through your app to database metrics.</li>
              <li><strong>Prometheus &amp; error budgets:</strong> token-gated <code>/metrics</code> endpoints feed unified uptime checks, error-budget tracking, and <strong>$0/viewer</strong> live BI dashboards.</li>
            </ul>`,
          code: {
            lang: "bash",
            label: "Scaffold a Local Service in <200 ms",
            text: `actobase new my-billing --template invoice-api
# Emits app.py (SQLite WAL, integer cents, Bearer auth, /metrics), .env.example, README.md`,
          },
        },
      ],
    },
    {
      path: "/docs/migration",
      group: "Operations",
      navLabel: "Proxy & App Migration",
      title: "Zero-Downtime Reverse-Proxy & App Migration",
      summary: "Move existing reverse-proxy routes and multi-tenant apps onto Actobase using fail-closed config audits, shadow parity checks, and atomic rollback.",
      keywords: "migration nginx reverse proxy shadow parity cutover rollback zero downtime pre-flight validation sni websocket",
      sections: [
        {
          heading: "4-Step Zero-Downtime Cutover",
          body: `
            <p>Migrate existing web apps and reverse-proxy configurations without blind rewrites or risky big-bang cutovers:</p>
            <ol>
              <li><strong>Audit &amp; compile read-only:</strong> convert existing virtual hosts, TLS certificates, locations, redirects, rewrites, WebSocket routes, body limits, and rate limits into a declarative v2 routing manifest. Any unsupported semantic directive is recorded explicitly in a fail-closed audit report—never silently dropped.</li>
              <li><strong>Run pre-flight validation:</strong> execute automated manifest validators that reject duplicate hostnames (case-insensitive), duplicate JSON keys, unpaired certificates or auth files, path-traversal segments, invalid redirect codes, and out-of-range body limits before touching live traffic.</li>
              <li><strong>Verify shadow parity:</strong> replay golden checks against a shadow listener comparing HTTP status codes, key response headers, body SHA-256 checksums, TLS SNI certificates, and WebSocket echo responses side by side with your existing proxy.</li>
              <li><strong>Swap atomically with fast rollback:</strong> switch releases or listeners atomically only after all probes pass, keeping the previous release and config ready for instant rollback if any post-cutover health probe fails.</li>
            </ol>`,
        },
        {
          heading: "What Migrates Cleanly Today",
          body: `
            <div class="doc-table-wrap">
              <table class="doc-table">
                <thead><tr><th>Capability</th><th>Handling</th><th>Pre-Flight Check</th></tr></thead>
                <tbody>
                  <tr><td><strong>Multi-domain TLS SNI</strong></td><td>Exact and wildcard certificates per host (HTTP/1.1, HTTP/2 &amp; HTTP/3)</td><td>Cert/key pair &amp; hostname collision check</td></tr>
                  <tr><td><strong>Routing &amp; static files</strong></td><td>Longest-prefix &amp; exact routes, static roots/aliases, safe redirects/rewrites</td><td>Traversal guard &amp; redirect code allowlist</td></tr>
                  <tr><td><strong>Streaming &amp; protection</strong></td><td>Bidirectional WebSockets, unbuffered SSE, body caps, basic auth, rate limits</td><td>Max body cap &amp; paired auth validation</td></tr>
                  <tr><td><strong>Unsupported directives</strong></td><td>Flagged in audit ledger (never silently ignored)</td><td>Strict mode exits non-zero until resolved</td></tr>
                </tbody>
              </table>
            </div>
            <p class="doc-callout"><strong>Honest scope:</strong> Complex custom scripting, external subrequest auth flows, or dynamic per-request regex logic should be reviewed explicitly from the compatibility audit ledger before scheduling a live cutover. See <a href="/docs/hosting">App Hosting &amp; Edge</a> for runtime isolation details and <a href="/docs/security">Security &amp; Verification</a> for pre-flight validation scope.</p>`,
          code: {
            lang: "bash",
            label: "Dry-Run Safe Migration Workflow",
            text: `# 1. Compile existing config read-only & fail closed on unsupported directives
# 2. Validate manifest pre-flight before reload
# 3. Verify shadow parity (status, headers, body SHA-256, TLS SNI, WebSocket echo)
# 4. Run cutover in --dry-run mode first, then apply with automatic rollback on failure`,
          },
        },
      ],
    },
    {
      path: "/docs/security",
      group: "Trust & Verification",
      navLabel: "Security & Proofs",
      title: "Security, Isolation & Reproducible Benchmarks",
      summary: "Per-customer row isolation, TLS 1.3 + SCRAM-SHA-256, 2,069 machine-checked protocol checks, and black-box reproduction scripts.",
      keywords: "security rls isolation tls scram key rotation formal proofs verification 2069 benchmarks repro sha256",
      sections: [
        {
          heading: "Multi-Tenant Isolation & Auth",
          body: `
            <ul>
              <li><strong>Row-level security everywhere:</strong> mandatory tenant isolation enforced across SQL, OLAP, Vector, Graph, and live reactive streams—<strong>10/10</strong> adversarial cross-tenant attack vectors blocked with zero leaked rows.</li>
              <li><strong>Encrypted transport &amp; strong auth:</strong> TLS 1.3, SCRAM-SHA-256 for Postgres wire connections, constant-time bearer verification, and fail-closed missing/empty credential handling.</li>
              <li><strong>Wait-free live key rotation:</strong> rotate API keys across up to <strong>512 active tenants per node</strong> in <code>0.25 ms</code> with zero restarts and 100% table preservation.</li>
            </ul>`,
        },
        {
          heading: "2,069 Machine-Checked Protocol Checks",
          body: `
            <p>Core protocol and algorithm models across <strong>37 verified modules</strong> are mathematically machine-checked with <strong>0 unproved assumptions</strong> and <strong>0 custom axioms</strong>—covering the original 11 core storage, recovery, MVCC/SSI, auth, RLS, schema evolution, certified layout, consensus, streaming, 2PC, and metering pillars (403 checks, 17/17 mutations rejected) plus 26 extended platform, security, SQL, routing, and governance modules (1,666 additional checks, 0 unproved).</p>
            <p class="doc-callout"><strong>Model scope:</strong> These proofs verify the mathematical protocol and algorithm models. Fixed-width hardware caps, OS/filesystem faults, and network timeouts are outside the mathematical model and are tested separately with deterministic fault injection (<code>120/120</code> seeds, <code>600</code> crash recoveries, <code>0</code> failures).</p>`,
        },
        {
          heading: "Continuous Executable Verification",
          body: `
            <p>In addition to machine-checked protocol models, Actobase ships automated <strong>executable pre-flight validators</strong> that run directly on real configuration and billing artifacts before changes take effect:</p>
            <ul>
              <li><strong>Routing manifest validation:</strong> parses real v2 routing manifests and fails closed on duplicate JSON keys, case-insensitive hostname collisions, missing certificate pairs, path-traversal segments, invalid redirect codes, and out-of-range body limits—protecting live edge reloads before traffic shifts.</li>
              <li><strong>Billing &amp; SLA math validation:</strong> checks invoice payloads against exact 8-SKU overage rules, tier volume discounts, and the unified SLA credit schedule (<code>&ge;99.90% &rarr; 0%</code>, <code>99.50%&ndash;&lt;99.90% &rarr; 10%</code>, <code>99.00%&ndash;&lt;99.50% &rarr; 25%</code>, <code>&lt;99.00% &rarr; 50%</code> cap), verifying non-overflowing totals and exact credit conservation.</li>
            </ul>
            <p class="doc-callout"><strong>Honest scope:</strong> Pre-flight validators verify parsed manifest and invoice records before deployment. Runtime TLS handshakes, kernel socket routing, filesystem faults, and third-party network behavior remain outside the validator model and are covered by separate end-to-end tests and fault injection.</p>`,
        },
        {
          heading: "Benchmark Hardware & Methodology",
          body: `
            <p>All published development benchmarks explicitly separate local workstation runs from standardized quiet cloud hardware so comparisons stay apples-to-apples:</p>
            <ul>
              <li><strong>Local workstation:</strong> Intel Core i7-5820K (6 cores / 12 threads), 121 GiB RAM, NVMe storage, Linux with the <code>schedutil</code> CPU governor (unpinned). These numbers are directional local comparisons, not official standardized cloud runs.</li>
              <li><strong>Interleaved A/B methodology:</strong> Actobase and baseline engines run in symmetric same-host interleaved order (<code>A, B, B, A</code>) so both share identical thermal and scheduler conditions. Reports publish <code>min</code>, <code>median</code>, <code>IQR</code>, and <code>CV%</code> and flag contended or high-variance hosts explicitly.</li>
              <li><strong>Standardized cloud references:</strong> <strong>AWS c6a.4xlarge</strong> (16 vCPU, 32 GiB RAM, 500 GiB gp3 NVMe) serves as the official ClickBench comparability standard; <strong>Hetzner AX42</strong> (8c/16t, 64 GiB DDR5) and <strong>OVHcloud RISE-1</strong> (EU SOC 2 / ISO 27001) serve as bare-metal price/performance references.</li>
            </ul>`,
        },
        {
          heading: "Reproduce Benchmarks Yourself",
          body: `
            <p>Explore the <a href="/security/">Trust Center</a> for honest Stage-0 compliance status, subprocessor certifications, GDPR DPA terms, and our 20-control CAIQ-Lite self-assessment. Run the public 5-track benchmark suite locally (offline smoke test with zero network calls) or against any live endpoint using SHA-256 result checksums:</p>`,
          code: {
            lang: "bash",
            label: "5-Track Repro Suite",
            text: `git clone https://github.com/actobase/actobase.git
cd actobase/benchmarks
python3 run_repro.py --quick --out-json quick_report.json --out-md quick_report.md`,
          },
        },
      ],
    },
  ];

  const PAGE_MAP = new Map(DOC_PAGES.map((p, i) => [p.path, { page: p, idx: i }]));

  function isDocsRoute(pathname) {
    return pathname === "/docs" || pathname.startsWith("/docs/");
  }

  function resolveDocPath(pathname) {
    const clean = (pathname || "/docs").replace(/\/+$/, "") || "/docs";
    return PAGE_MAP.has(clean) ? clean : "/docs";
  }

  function getDocTitle(pathname) {
    const entry = PAGE_MAP.get(resolveDocPath(pathname));
    return entry ? `${entry.page.title} — Actobase Docs` : "Actobase Documentation";
  }

  function renderDocsView(rootEl, rawPath, onNavigate) {
    if (!rootEl) return;
    const activePath = resolveDocPath(rawPath);
    const { page, idx } = PAGE_MAP.get(activePath);
    const prev = idx > 0 ? DOC_PAGES[idx - 1] : null;
    const next = idx < DOC_PAGES.length - 1 ? DOC_PAGES[idx + 1] : null;

    // Group sidebar entries
    const groups = [];
    for (const p of DOC_PAGES) {
      let g = groups.find((x) => x.name === p.group);
      if (!g) {
        g = { name: p.group, items: [] };
        groups.push(g);
      }
      g.items.push(p);
    }

    const navHtml = groups
      .map(
        (g) => `
        <div class="docs-nav-group">
          <div class="docs-nav-label">${esc(g.name)}</div>
          ${g.items
            .map(
              (item) => `
            <a class="docs-nav-link ${item.path === activePath ? "is-active" : ""}" href="${esc(item.path)}" data-doc-link="${esc(item.path)}" data-doc-search="${esc((item.title + " " + item.summary + " " + item.keywords).toLowerCase())}">
              ${esc(item.navLabel)}
            </a>`
            )
            .join("")}
        </div>`
      )
      .join("");

    const sectionsHtml = page.sections
      .map(
        (s, si) => `
        <section class="docs-section">
          <h2>${esc(s.heading)}</h2>
          ${s.body || ""}
          ${
            s.code
              ? `
            <div class="docs-code-card">
              <div class="docs-code-head">
                <span class="docs-code-label">${esc(s.code.label || s.code.lang || "Code")}</span>
                <button class="btn btn-ghost btn-sm docs-copy-btn" type="button" data-copy-idx="${si}">Copy</button>
              </div>
              <pre class="docs-pre"><code>${esc(s.code.text)}</code></pre>
            </div>`
              : ""
          }
        </section>`
      )
      .join("");

    rootEl.innerHTML = `
      <div class="container docs-shell">
        <aside class="docs-sidebar" id="docs-sidebar" aria-label="Documentation navigation">
          <div class="docs-side-top">
            <label class="docs-search-wrap" for="docs-search-input">
              <span class="sr-only">Search documentation</span>
              <input id="docs-search-input" class="docs-search" type="search" placeholder="Search docs..." autocomplete="off" />
            </label>
            <button type="button" class="btn btn-ghost btn-sm docs-mobile-close" id="docs-mobile-close" aria-label="Close docs menu">Close</button>
          </div>
          <nav class="docs-nav" id="docs-nav">${navHtml}</nav>
          <div class="docs-empty-search" id="docs-empty-search" hidden>No matching pages.</div>
          <div class="docs-side-foot">
            <a class="docs-side-ext" href="/">← Back to Home</a>
            <a class="docs-side-ext" href="/playground/">SQL Playground</a>
            <a class="docs-side-ext" href="/showcase/">Live App Showcase</a>
            <a class="docs-side-ext" href="/bi/">Live BI Preview</a>
            <a class="docs-side-ext" href="/for/">Solutions by Role</a>
            <a class="docs-side-ext" href="/security/">Trust Center</a>
            <a class="docs-side-ext" href="/calculator">Unified Calculator</a>
            <a class="docs-side-ext" href="https://github.com/actobase/actobase" target="_blank" rel="noopener">GitHub →</a>
          </div>
        </aside>

        <article class="docs-article">
          <div class="docs-mobile-bar">
            <button type="button" class="btn btn-outline btn-sm" id="docs-mobile-toggle" aria-expanded="false" aria-controls="docs-sidebar">Docs Menu</button>
            <a class="btn btn-ghost btn-sm" href="/">← Home</a>
          </div>

          <header class="docs-head">
            <div class="eyebrow">${esc(page.group)}</div>
            <h1 class="docs-title">${esc(page.title)}</h1>
            <p class="docs-lead">${esc(page.summary)}</p>
          </header>

          ${sectionsHtml}

          <nav class="docs-pager" aria-label="Documentation pagination">
            ${
              prev
                ? `<a class="docs-pager-card" href="${esc(prev.path)}" data-doc-link="${esc(prev.path)}"><span class="docs-pager-k">← Previous</span><strong>${esc(prev.navLabel)}</strong></a>`
                : `<div></div>`
            }
            ${
              next
                ? `<a class="docs-pager-card is-next" href="${esc(next.path)}" data-doc-link="${esc(next.path)}"><span class="docs-pager-k">Next →</span><strong>${esc(next.navLabel)}</strong></a>`
                : `<div></div>`
            }
          </nav>
        </article>
      </div>`;

    // Bind sidebar filter
    const searchInput = rootEl.querySelector("#docs-search-input");
    const emptyMsg = rootEl.querySelector("#docs-empty-search");
    if (searchInput) {
      searchInput.addEventListener("input", () => {
        const q = searchInput.value.trim().toLowerCase();
        let shown = 0;
        rootEl.querySelectorAll(".docs-nav-group").forEach((grp) => {
          let grpShown = 0;
          grp.querySelectorAll("[data-doc-link]").forEach((a) => {
            const hay = a.getAttribute("data-doc-search") || "";
            const match = !q || hay.includes(q);
            a.hidden = !match;
            if (match) {
              grpShown++;
              shown++;
            }
          });
          grp.hidden = grpShown === 0;
        });
        if (emptyMsg) emptyMsg.hidden = shown > 0;
      });
    }

    // Bind copy buttons
    rootEl.querySelectorAll(".docs-copy-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const si = Number(btn.getAttribute("data-copy-idx"));
        const txt = page.sections[si]?.code?.text || "";
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(txt);
          } else {
            const ta = document.createElement("textarea");
            ta.value = txt;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            ta.remove();
          }
          btn.textContent = "Copied";
          setTimeout(() => {
            btn.textContent = "Copy";
          }, 1400);
        } catch {
          btn.textContent = "Copy failed";
        }
      });
    });

    // Bind mobile drawer toggle
    const side = rootEl.querySelector("#docs-sidebar");
    const tog = rootEl.querySelector("#docs-mobile-toggle");
    const cls = rootEl.querySelector("#docs-mobile-close");
    if (tog && side) {
      tog.addEventListener("click", () => {
        const open = side.classList.toggle("is-open");
        tog.setAttribute("aria-expanded", String(open));
      });
    }
    if (cls && side && tog) {
      cls.addEventListener("click", () => {
        side.classList.remove("is-open");
        tog.setAttribute("aria-expanded", "false");
      });
    }

    // Optional navigation hook (main app router handles <a> clicks globally too)
    if (typeof onNavigate === "function") {
      rootEl.querySelectorAll("[data-doc-link]").forEach((a) => {
        a.addEventListener("click", (e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          onNavigate(a.getAttribute("data-doc-link"));
        });
      });
    }
  }

  root.ActobaseDocs = {
    DOC_PAGES,
    isDocsRoute,
    resolveDocPath,
    getDocTitle,
    renderDocsView,
  };
})(typeof window !== "undefined" ? window : globalThis);
