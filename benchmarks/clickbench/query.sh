#!/usr/bin/env bash
# Black-box ClickBench SQL query driver for Actobase over HTTP/3 (ALPN h3).
#
# Modes:
#   1) Single query from stdin:
#        echo "SELECT COUNT(*) FROM hits;" | ./query.sh
#   2) Batch ClickBench queries.sql (runs 3 trials per query, reports warm seconds):
#        ./query.sh --queries queries.sql [--url https://127.0.0.1:4433]
#
# Environment variables:
#   ACTOBASE_URL       Target endpoint (default: https://127.0.0.1:4433)
#   ACTOBASE_API_KEY   Optional Bearer key (written to a 0600 temp curl config, never argv)
#   ACTOBASE_INSECURE  Set to 1 to pass -k for loopback self-signed TLS (default: 1 for 127.0.0.1)
set -euo pipefail

ENDPOINT="${ACTOBASE_URL:-https://127.0.0.1:4433}"
QUERIES_FILE=""
TRIALS=3
ACCEPT_MIME="application/json"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --url)
      ENDPOINT="$2"
      shift 2
      ;;
    --queries)
      QUERIES_FILE="$2"
      shift 2
      ;;
    --trials)
      TRIALS="$2"
      shift 2
      ;;
    --wire)
      ACCEPT_MIME="application/x-actowire"
      shift 1
      ;;
    -h|--help)
      sed -n '2,13p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

ENDPOINT="${ENDPOINT%/}"
CURL_FLAGS=(--silent --show-error --fail --http3-only -X POST "${ENDPOINT}/v1/query")

if [ "${ACTOBASE_INSECURE:-}" = "1" ] || [[ "$ENDPOINT" == https://127.0.0.1* ]] || [[ "$ENDPOINT" == https://localhost* ]]; then
  CURL_FLAGS+=(-k)
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
CFG_FILE="${TMP_DIR}/curl.cfg"
umask 077
{
  printf 'header = "Content-Type: application/x-actowire-query"\n'
  printf 'header = "Accept: %s"\n' "$ACCEPT_MIME"
  if [ -n "${ACTOBASE_API_KEY:-}" ]; then
    printf 'header = "Authorization: Bearer %s"\n' "$ACTOBASE_API_KEY"
  fi
} > "$CFG_FILE"
chmod 600 "$CFG_FILE"

if [ -z "$QUERIES_FILE" ]; then
  curl "${CURL_FLAGS[@]}" -K "$CFG_FILE" --data-binary @-
  exit $?
fi

if [ ! -f "$QUERIES_FILE" ]; then
  echo "Queries file not found: $QUERIES_FILE" >&2
  exit 1
fi

QNUM=0
while IFS= read -r SQL || [ -n "$SQL" ]; do
  [ -z "$SQL" ] && continue
  [[ "$SQL" == --* ]] && continue
  TIMES=()
  for _ in $(seq 1 "$TRIALS"); do
    T_SEC="$(printf '%s' "$SQL" | curl "${CURL_FLAGS[@]}" -K "$CFG_FILE" --data-binary @- -o /dev/null -w '%{time_total}')"
    TIMES+=("$T_SEC")
  done
  printf '{"query_index":%d,"trials_s":[%s]}\n' "$QNUM" "$(IFS=,; echo "${TIMES[*]}")"
  QNUM=$((QNUM + 1))
done < "$QUERIES_FILE"
