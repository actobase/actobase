# Autonomous AI-Agent Onboarding & Dual HTTP 402 (`x402` + Stripe) Example

This standalone example walks through Actobase's zero-friction autonomous agent lifecycle using the zero-dependency `ActoControlClient` against an in-process HTTP/1.1 keep-alive mock server (zero network calls, zero secrets):

1. **HTTP 401 Self-Discovery** — catches `AuthRequiredError` and reads `WWW-Authenticate` plus `recovery.endpoint` (`POST /v1/signup`).
2. **1-Call Instant Signup** — provisions a Free Sandbox tenant (`plan: "free"`, `billing_state: "unpaid"`) and saves credentials atomically with `0o600` permissions.
3. **1-Call Atomic Project Bootstrap** — registers a typed schema and runs an initial smoke query in one HTTP roundtrip.
4. **Dual HTTP 402 Payment Handling** — catches `PaymentRequiredError` exposing both the `x402` Base USDC `PAYMENT-REQUIRED` challenge and the `X-Stripe-Checkout-Url` upgrade rail.
5. **1-Roundtrip `x402` Settlement + Replay Protection** — retries with `X-PAYMENT`, validates the `X-PAYMENT-RESPONSE` receipt, and confirms single-use nonce replay rejection.
6. **Stripe Checkout & Key Rotation** — generates a Growth plan Stripe Checkout URL (legacy `pro` backend alias also accepted), rotates the bearer API key in 1 roundtrip, and verifies single-socket HTTP/1.1 keep-alive reuse.

## Run Locally (Zero Network / Zero Secrets)

```bash
python3 examples/x402_autonomous_agent/run_agent_billing.py
```

Structured JSON output:

```bash
python3 examples/x402_autonomous_agent/run_agent_billing.py --json
```

## Equivalent Live CLI Flow (`https://api.actobase.com`)

```bash
actobase signup --instant --save --json
acto billing query --sql "SELECT 42 AS answer;" --json
acto billing upgrade --plan starter --x402-payment "$X402_PROOF" --query "SELECT 42 AS answer;" --json
actobase billing upgrade --plan growth --json  # legacy backend alias: --plan pro
acto key rotate --save --json
```
