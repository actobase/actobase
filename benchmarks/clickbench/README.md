# Actobase ClickBench Black-Box Submission Template

This directory contains the black-box ClickBench driver and metadata template for Actobase (`template.json` + `query.sh`). It follows the standard ClickBench model for proprietary analytical database systems:

- **Zero engine source exposure:** evaluators benchmark Actobase strictly through standard SQL over HTTP/3 (`ALPN h3`) against either a hosted endpoint or a SHA256-pinned release executable.
- **Untuned defaults (`tuned: no`):** standard SQL queries run without per-query hint overrides and with full deterministic result output.
- **Verified parity:** all `43 / 43` verbatim ClickBench SQL queries are verified at `100%` semantic parity.

## Files

| File | Purpose |
|---|---|
| `template.json` | ClickBench system metadata (`proprietary: yes`, `hardware: cpu`, `tuned: no`, `tags: ["column-oriented", "HTTP/3", "SQL"]`) |
| `query.sh` | Executable HTTP/3 SQL query driver reading stdin or iterating a `queries.sql` file with `0600` credential config handling |

## Usage

### Single Query over HTTP/3

```bash
echo "SELECT COUNT(*) FROM hits;" | ./query.sh
```

### Full ClickBench `queries.sql` Sweep (3 Trials per Query)

```bash
./query.sh --url https://127.0.0.1:4433 --queries queries.sql --trials 3
```

### Automated Parity Verification

Use [`../repro.py`](../repro.py) to run deterministic datasets with automated DuckDB or `sqlite3` parity checking:

```bash
python3 ../repro.py --local-smoke
python3 ../repro.py --suite custom-sql --sql-file queries.sql --url https://127.0.0.1:4433 --insecure
```
