#!/bin/sh
# Actobase CLI installer — https://actobase.com/install.sh
# Strict POSIX sh · zero root · zero package manager conflicts · fail-closed SHA256.
set -eu

BASE_URL="${ACTOBASE_INSTALL_BASE_URL:-https://actobase.com}"
BASE_URL="${BASE_URL%/}"
ACTION="install"

while [ $# -gt 0 ]; do
  case "$1" in
    --uninstall)
      ACTION="uninstall"
      ;;
    -h|--help)
      printf '%s\n' \
        "Actobase CLI installer" \
        "" \
        "Usage:" \
        "  curl -fsSL https://actobase.com/install.sh | sh" \
        "  curl -fsSL https://actobase.com/install.sh | sh -s -- --uninstall" \
        "" \
        "Environment:" \
        "  ACTOBASE_INSTALL_DIR       Install directory (default: \$HOME/.actobase/bin)" \
        "  ACTOBASE_INSTALL_BASE_URL  Mirror base URL (default: https://actobase.com)"
      exit 0
      ;;
    *)
      printf '%s\n' "Error: unknown option '$1' (use --help or --uninstall)" >&2
      exit 2
      ;;
  esac
  shift
done

if [ "${ACTOBASE_INSTALL_DIR+set}" = "set" ]; then
  INSTALL_DIR="$ACTOBASE_INSTALL_DIR"
else
  if [ -z "${HOME:-}" ] || [ "$HOME" = "/" ]; then
    printf '%s\n' "Error: HOME is unset or invalid; set HOME or ACTOBASE_INSTALL_DIR." >&2
    exit 1
  fi
  INSTALL_DIR="${HOME%/}/.actobase/bin"
fi

while [ "$INSTALL_DIR" != "/" ] && [ "${INSTALL_DIR%/}" != "$INSTALL_DIR" ]; do
  INSTALL_DIR="${INSTALL_DIR%/}"
done

if [ -z "$INSTALL_DIR" ] || [ "$INSTALL_DIR" = "/" ]; then
  printf '%s\n' "Error: refusing unsafe install directory '${INSTALL_DIR}'." >&2
  exit 1
fi

if [ "$ACTION" = "uninstall" ]; then
  REMOVED=0
  if [ -e "${INSTALL_DIR}/actobase" ] || [ -L "${INSTALL_DIR}/actobase" ]; then
    rm -f "${INSTALL_DIR}/actobase"
    REMOVED=1
  fi
  if [ -e "${INSTALL_DIR}/acto" ] || [ -L "${INSTALL_DIR}/acto" ]; then
    rm -f "${INSTALL_DIR}/acto"
    REMOVED=1
  fi
  if [ -d "$INSTALL_DIR" ]; then
    rmdir "$INSTALL_DIR" 2>/dev/null || true
  fi
  if [ "$REMOVED" -eq 1 ]; then
    printf '%s\n' "Uninstalled actobase from ${INSTALL_DIR}"
  else
    printf '%s\n' "actobase is not installed in ${INSTALL_DIR}"
  fi
  exit 0
fi

if ! command -v python3 >/dev/null 2>&1; then
  printf '%s\n' "Error: python3 is required to run the standalone actobase CLI." >&2
  exit 1
fi

download_file() {
  _url="$1"
  _dest="$2"
  if command -v curl >/dev/null 2>&1; then
    case "$_url" in
      https://*)
        curl -fsSL --proto '=https' --tlsv1.2 "$_url" -o "$_dest"
        ;;
      *)
        curl -fsSL "$_url" -o "$_dest"
        ;;
    esac
  elif command -v wget >/dev/null 2>&1; then
    case "$_url" in
      https://*)
        wget --https-only --secure-protocol=TLSv1_2 -qO "$_dest" "$_url"
        ;;
      *)
        wget -qO "$_dest" "$_url"
        ;;
    esac
  else
    printf '%s\n' "Error: curl or wget is required to download actobase." >&2
    return 1
  fi
}

compute_sha256() {
  _target="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$_target" | awk '{print $1}' | tr 'A-F' 'a-f'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$_target" | awk '{print $1}' | tr 'A-F' 'a-f'
  else
    printf '%s\n' "Error: sha256sum or shasum is required for SHA256 verification." >&2
    return 1
  fi
}

TMPDIR_WORK=""
STAGE_BIN=""
STAGE_LINK_DIR=""

cleanup() {
  if [ -n "$STAGE_BIN" ]; then
    rm -f "$STAGE_BIN" 2>/dev/null || true
  fi
  if [ -n "$STAGE_LINK_DIR" ]; then
    rm -rf "$STAGE_LINK_DIR" 2>/dev/null || true
  fi
  if [ -n "$TMPDIR_WORK" ]; then
    rm -rf "$TMPDIR_WORK" 2>/dev/null || true
  fi
}

trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM
trap 'cleanup; exit 129' HUP

TMPDIR_WORK="$(mktemp -d 2>/dev/null || mktemp -d -t actobase-install)"
BIN_TMP="${TMPDIR_WORK}/actobase"
SHA_TMP="${TMPDIR_WORK}/actobase.sha256"

if ! download_file "${BASE_URL}/cli/actobase" "$BIN_TMP"; then
  printf '%s\n' "Error: failed to download ${BASE_URL}/cli/actobase" >&2
  exit 1
fi

if ! download_file "${BASE_URL}/cli/actobase.sha256" "$SHA_TMP"; then
  printf '%s\n' "Error: failed to download ${BASE_URL}/cli/actobase.sha256" >&2
  exit 1
fi

EXPECTED_SHA="$(tr -d '\r' < "$SHA_TMP" | awk 'NR==1 {print $1}' | tr 'A-F' 'a-f')"
case "$EXPECTED_SHA" in
  ''|*[!0-9a-f]*)
    printf '%s\n' "Error: malformed SHA256 checksum file from ${BASE_URL}/cli/actobase.sha256" >&2
    exit 1
    ;;
esac
if [ "${#EXPECTED_SHA}" -ne 64 ]; then
  printf '%s\n' "Error: invalid SHA256 digest length (${#EXPECTED_SHA}, expected 64)." >&2
  exit 1
fi

ACTUAL_SHA="$(compute_sha256 "$BIN_TMP")"
if [ "$ACTUAL_SHA" != "$EXPECTED_SHA" ]; then
  printf '%s\n' "Error: SHA256 checksum mismatch (expected ${EXPECTED_SHA}, got ${ACTUAL_SHA}). Aborting install." >&2
  exit 1
fi

mkdir -p "$INSTALL_DIR"
STAGE_BIN="$(mktemp "${INSTALL_DIR}/.actobase.XXXXXX")"
cat "$BIN_TMP" > "$STAGE_BIN"
chmod 0755 "$STAGE_BIN"
mv -f "$STAGE_BIN" "${INSTALL_DIR}/actobase"
STAGE_BIN=""

STAGE_LINK_DIR="$(mktemp -d "${INSTALL_DIR}/.acto.XXXXXX")"
ln -s actobase "${STAGE_LINK_DIR}/acto"
mv -f "${STAGE_LINK_DIR}/acto" "${INSTALL_DIR}/acto"
rmdir "$STAGE_LINK_DIR" 2>/dev/null || true
STAGE_LINK_DIR=""

printf '%s\n' "Installed actobase -> ${INSTALL_DIR}/actobase (SHA256 verified)"
case ":${PATH:-}:" in
  *":${INSTALL_DIR}:"*)
    printf '%s\n' "Run: actobase init"
    printf '%s\n' "Try: actobase sql \"SELECT 42 AS answer\""
    ;;
  *)
    printf '%s\n' "Add to PATH: export PATH=\"${INSTALL_DIR}:\$PATH\""
    printf '%s\n' "Next: actobase init && actobase sql \"SELECT 42 AS answer\""
    ;;
esac
