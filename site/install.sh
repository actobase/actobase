#!/bin/sh
# Actobase CLI installer — https://actobase.com/install.sh
# Strict POSIX sh · zero root · zero prompts · instant PATH · fail-closed SHA256.
set -eu

BASE_URL="${ACTOBASE_INSTALL_BASE_URL:-${ACTOBASE_BASE_URL:-https://actobase.com}}"
BASE_URL="${BASE_URL%/}"
NO_ALIAS="${ACTOBASE_NO_ALIAS:-0}"
NO_MODIFY_PATH="${ACTOBASE_NO_MODIFY_PATH:-0}"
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
        "  ACTOBASE_INSTALL_BASE_URL  Mirror base URL (default: https://actobase.com)" \
        "  ACTOBASE_NO_ALIAS=1        Skip creating the short 'act' alias" \
        "  ACTOBASE_NO_MODIFY_PATH=1  Skip updating shell rc files if no PATH dir is writable"
      exit 0
      ;;
    *)
      printf '%s\n' "Error: unknown option '$1' (use --help or --uninstall)" >&2
      exit 2
      ;;
  esac
  shift
done

normalize_dir() {
  _nd="$1"
  while [ "$_nd" != "/" ] && [ "${_nd%/}" != "$_nd" ]; do
    _nd="${_nd%/}"
  done
  printf '%s' "$_nd"
}

HOME_NORM=""
if [ -n "${HOME:-}" ] && [ "$HOME" != "/" ]; then
  HOME_NORM="$(normalize_dir "$HOME")"
fi

if [ "${ACTOBASE_INSTALL_DIR+set}" = "set" ]; then
  INSTALL_DIR="$ACTOBASE_INSTALL_DIR"
else
  if [ -z "$HOME_NORM" ]; then
    printf '%s\n' "Error: HOME is unset or invalid; set HOME or ACTOBASE_INSTALL_DIR." >&2
    exit 1
  fi
  INSTALL_DIR="${HOME_NORM}/.actobase/bin"
fi

INSTALL_DIR="$(normalize_dir "$INSTALL_DIR")"

_nl='
'
_cr="$(printf '\r')"
case "$INSTALL_DIR" in
  *"$_nl"*|*"$_cr"*|*":"*)
    printf '%s\n' "Error: refusing unsafe install directory containing newline, carriage return, or ':'." >&2
    exit 1
    ;;
esac

if [ -z "$INSTALL_DIR" ] || [ "$INSTALL_DIR" = "/" ]; then
  printf '%s\n' "Error: refusing unsafe install directory '${INSTALL_DIR}'." >&2
  exit 1
fi

case "$INSTALL_DIR" in
  /*)
    ;;
  .)
    INSTALL_DIR="$(pwd)"
    ;;
  ./*)
    INSTALL_DIR="$(pwd)/${INSTALL_DIR#./}"
    ;;
  *)
    INSTALL_DIR="$(pwd)/${INSTALL_DIR}"
    ;;
esac
INSTALL_DIR="$(normalize_dir "$INSTALL_DIR")"
if [ -d "$INSTALL_DIR" ]; then
  INSTALL_DIR="$(cd -- "$INSTALL_DIR" && pwd -P)"
  INSTALL_DIR="$(normalize_dir "$INSTALL_DIR")"
fi

case "$INSTALL_DIR" in
  ""|"/"|*"$_nl"*|*"$_cr"*|*":"*)
    printf '%s\n' "Error: refusing unsafe install directory '${INSTALL_DIR}'." >&2
    exit 1
    ;;
esac

TARGET_BIN="${INSTALL_DIR}/actobase"

sh_single_quote_escape() {
  printf '%s' "$1" | sed "s/'/'\\\\''/g"
}

fish_single_quote_escape() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e "s/'/\\\\'/g"
}

read_symlink_target() {
  _rl_p="$1"
  if command -v readlink >/dev/null 2>&1; then
    readlink "$_rl_p" 2>/dev/null || true
  elif command -v python3 >/dev/null 2>&1; then
    python3 -B -c 'import os, sys; print(os.readlink(sys.argv[1]))' "$_rl_p" 2>/dev/null || true
  else
    printf ''
  fi
}

is_our_symlink() {
  _sym="$1"
  _want="$2"
  [ -L "$_sym" ] || return 1
  _got="$(read_symlink_target "$_sym")"
  [ "$_got" = "$_want" ]
}

is_our_act_path() {
  _ap="$1"
  [ -n "$_ap" ] || return 1
  if is_our_symlink "$_ap" "$TARGET_BIN"; then
    return 0
  fi
  if [ "$(normalize_dir "$(dirname "$_ap")")" = "$INSTALL_DIR" ] && is_our_symlink "$_ap" "actobase"; then
    return 0
  fi
  return 1
}

path_contains_dir() {
  _needle="$(normalize_dir "$1")"
  _rest="${PATH:-}"
  while [ -n "$_rest" ]; do
    case "$_rest" in
      *:*)
        _entry="${_rest%%:*}"
        _rest="${_rest#*:}"
        ;;
      *)
        _entry="$_rest"
        _rest=""
        ;;
    esac
    [ -n "$_entry" ] || continue
    if [ "$(normalize_dir "$_entry")" = "$_needle" ]; then
      return 0
    fi
  done
  return 1
}

can_link_slot() {
  _slot="$1"
  _want="$2"
  if [ ! -e "$_slot" ] && [ ! -L "$_slot" ]; then
    return 0
  fi
  is_our_symlink "$_slot" "$_want"
}

if [ "$ACTION" = "uninstall" ]; then
  REMOVED=0
  if [ -e "$TARGET_BIN" ] || [ -L "$TARGET_BIN" ]; then
    rm -f "$TARGET_BIN"
    REMOVED=1
  fi
  for _name in acto act; do
    _p="${INSTALL_DIR}/${_name}"
    if is_our_symlink "$_p" "actobase" || is_our_symlink "$_p" "$TARGET_BIN"; then
      rm -f "$_p"
      REMOVED=1
    fi
  done

  _scan_dirs="${PATH:-}"
  if [ -n "$HOME_NORM" ]; then
    _scan_dirs="${_scan_dirs}:${HOME_NORM}/.local/bin:${HOME_NORM}/bin:${HOME_NORM}/.bin"
  fi
  _scan_dirs="${_scan_dirs}:/usr/local/bin:/opt/homebrew/bin"
  _rest="$_scan_dirs"
  while [ -n "$_rest" ]; do
    case "$_rest" in
      *:*)
        _d="${_rest%%:*}"
        _rest="${_rest#*:}"
        ;;
      *)
        _d="$_rest"
        _rest=""
        ;;
    esac
    [ -n "$_d" ] || continue
    _d="$(normalize_dir "$_d")"
    [ -d "$_d" ] || continue
    for _lname in actobase act; do
      _lp="${_d}/${_lname}"
      if is_our_symlink "$_lp" "$TARGET_BIN"; then
        rm -f "$_lp" 2>/dev/null && REMOVED=1 || true
      fi
    done
  done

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

case "$BASE_URL" in
  https://*)
    ;;
  http://127.0.0.1|http://127.0.0.1:*|http://127.0.0.1/*|http://localhost|http://localhost:*|http://localhost/*|http://\[::1\]|http://\[::1\]:*|http://\[::1\]/*)
    ;;
  *)
    printf '%s\n' "Error: refusing insecure base URL '${BASE_URL}' (HTTPS required; http:// is only allowed on loopback)." >&2
    exit 1
    ;;
esac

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

atomic_symlink() {
  _src="$1"
  _dst="$2"
  _dst_dir="$(dirname "$_dst")"
  _dst_base="$(basename "$_dst")"
  STAGE_LINK_DIR="$(mktemp -d "${_dst_dir}/.actobase-link.XXXXXX")"
  ln -s "$_src" "${STAGE_LINK_DIR}/${_dst_base}"
  mv -f "${STAGE_LINK_DIR}/${_dst_base}" "$_dst"
  rmdir "$STAGE_LINK_DIR" 2>/dev/null || true
  STAGE_LINK_DIR=""
}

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
INSTALL_DIR="$(cd -- "$INSTALL_DIR" && pwd -P)"
INSTALL_DIR="$(normalize_dir "$INSTALL_DIR")"
case "$INSTALL_DIR" in
  ""|"/"|*"$_nl"*|*"$_cr"*|*":"*)
    printf '%s\n' "Error: refusing unsafe install directory '${INSTALL_DIR}'." >&2
    exit 1
    ;;
esac
TARGET_BIN="${INSTALL_DIR}/actobase"

STAGE_BIN="$(mktemp "${INSTALL_DIR}/.actobase.XXXXXX")"
cat "$BIN_TMP" > "$STAGE_BIN"
chmod 0755 "$STAGE_BIN"
mv -f "$STAGE_BIN" "$TARGET_BIN"
STAGE_BIN=""

if can_link_slot "${INSTALL_DIR}/acto" "actobase"; then
  atomic_symlink "actobase" "${INSTALL_DIR}/acto"
fi

# Step A: Determine if actobase is already on PATH or can be symlinked into a writable PATH dir.
ON_PATH_NOW=0
LINK_DIR=""
ACT_ALIAS_READY=0
ACT_CONFLICT_PATH=""

if path_contains_dir "$INSTALL_DIR"; then
  ON_PATH_NOW=1
else
  # Priority 1: Preferred user/system bin dirs already on PATH, existing, and writable.
  _pref_dirs=""
  if [ -n "$HOME_NORM" ]; then
    _pref_dirs="${HOME_NORM}/.local/bin:${HOME_NORM}/bin:${HOME_NORM}/.bin:/usr/local/bin:/opt/homebrew/bin"
  else
    _pref_dirs="/usr/local/bin:/opt/homebrew/bin"
  fi
  _rest="$_pref_dirs"
  while [ -n "$_rest" ]; do
    case "$_rest" in
      *:*)
        _cand="${_rest%%:*}"
        _rest="${_rest#*:}"
        ;;
      *)
        _cand="$_rest"
        _rest=""
        ;;
    esac
    [ -n "$_cand" ] || continue
    _cand="$(normalize_dir "$_cand")"
    if [ "$_cand" != "$INSTALL_DIR" ] && [ -d "$_cand" ] && [ -w "$_cand" ] && path_contains_dir "$_cand"; then
      if can_link_slot "${_cand}/actobase" "$TARGET_BIN"; then
        LINK_DIR="$_cand"
        break
      fi
    fi
  done

  # Priority 2: Any other existing, writable dir strictly under $HOME/ already on PATH (excluding /tmp & $INSTALL_DIR).
  if [ -z "$LINK_DIR" ] && [ -n "$HOME_NORM" ]; then
    _rest="${PATH:-}"
    while [ -n "$_rest" ]; do
      case "$_rest" in
        *:*)
          _cand="${_rest%%:*}"
          _rest="${_rest#*:}"
          ;;
        *)
          _cand="$_rest"
          _rest=""
          ;;
      esac
      [ -n "$_cand" ] || continue
      _cand="$(normalize_dir "$_cand")"
      case "$_cand" in
        /tmp|/var/tmp)
          continue
          ;;
        "${HOME_NORM}/"*)
          if [ "$_cand" != "$INSTALL_DIR" ] && [ -d "$_cand" ] && [ -w "$_cand" ]; then
            if can_link_slot "${_cand}/actobase" "$TARGET_BIN"; then
              LINK_DIR="$_cand"
              break
            fi
          fi
          ;;
      esac
    done
  fi

  if [ -n "$LINK_DIR" ]; then
    atomic_symlink "$TARGET_BIN" "${LINK_DIR}/actobase"
    ON_PATH_NOW=1
  fi
fi

# Step B: Polite short alias 'act' (respects ACTOBASE_NO_ALIAS=1 and never clobbers or shadows an existing 'act').
if [ "$NO_ALIAS" != "1" ]; then
  _existing_act="$(command -v act 2>/dev/null || true)"
  if [ -z "$_existing_act" ] || is_our_act_path "$_existing_act"; then
    if [ -n "$LINK_DIR" ]; then
      if can_link_slot "${INSTALL_DIR}/act" "actobase"; then
        atomic_symlink "actobase" "${INSTALL_DIR}/act"
      fi
      if can_link_slot "${LINK_DIR}/act" "$TARGET_BIN"; then
        atomic_symlink "$TARGET_BIN" "${LINK_DIR}/act"
        ACT_ALIAS_READY=1
      else
        ACT_CONFLICT_PATH="${LINK_DIR}/act"
      fi
    elif [ "$ON_PATH_NOW" -eq 1 ]; then
      if can_link_slot "${INSTALL_DIR}/act" "actobase"; then
        atomic_symlink "actobase" "${INSTALL_DIR}/act"
        ACT_ALIAS_READY=1
      else
        ACT_CONFLICT_PATH="${INSTALL_DIR}/act"
      fi
    else
      if can_link_slot "${INSTALL_DIR}/act" "actobase"; then
        atomic_symlink "actobase" "${INSTALL_DIR}/act"
      else
        ACT_CONFLICT_PATH="${INSTALL_DIR}/act"
      fi
    fi
  else
    ACT_CONFLICT_PATH="$_existing_act"
  fi
fi

# Step C: Fallback ONLY if no PATH directory is writable — idempotently update shell rc unless ACTOBASE_NO_MODIFY_PATH=1.
RC_UPDATED=""
if [ "$ON_PATH_NOW" -eq 0 ] && [ "$NO_MODIFY_PATH" != "1" ] && [ -n "$HOME_NORM" ]; then
  _shell_name="$(basename "${SHELL:-sh}")"
  RC_KIND="posix"
  case "$_shell_name" in
    zsh)
      RC_FILE="${ZDOTDIR:-$HOME_NORM}/.zshrc"
      ;;
    bash)
      if [ -f "${HOME_NORM}/.bashrc" ]; then
        RC_FILE="${HOME_NORM}/.bashrc"
      elif [ -f "${HOME_NORM}/.bash_profile" ]; then
        RC_FILE="${HOME_NORM}/.bash_profile"
      else
        RC_FILE="${HOME_NORM}/.bashrc"
      fi
      ;;
    fish)
      RC_FILE="${HOME_NORM}/.config/fish/conf.d/actobase.fish"
      RC_KIND="fish"
      ;;
    *)
      RC_FILE="${HOME_NORM}/.profile"
      ;;
  esac

  _rc_dir="$(dirname "$RC_FILE")"
  if mkdir -p "$_rc_dir" 2>/dev/null && [ -w "$_rc_dir" ]; then
    if [ -f "$RC_FILE" ] && { grep -F -- '# Actobase CLI' "$RC_FILE" >/dev/null 2>&1 || grep -F -- "$INSTALL_DIR" "$RC_FILE" >/dev/null 2>&1; }; then
      RC_UPDATED="$RC_FILE"
    elif [ ! -e "$RC_FILE" ] || [ -w "$RC_FILE" ]; then
      if [ "$RC_KIND" = "fish" ]; then
        _esc_fish="$(fish_single_quote_escape "$INSTALL_DIR")"
        printf "\n# Actobase CLI\nfish_add_path -g '%s'\n" "$_esc_fish" >> "$RC_FILE"
      elif [ "$INSTALL_DIR" = "${HOME_NORM}/.actobase/bin" ]; then
        printf '\n# Actobase CLI\nexport PATH="$HOME/.actobase/bin:$PATH"\n' >> "$RC_FILE"
      else
        _esc_posix="$(sh_single_quote_escape "$INSTALL_DIR")"
        printf "\n# Actobase CLI\nexport PATH='%s':\"\$PATH\"\n" "$_esc_posix" >> "$RC_FILE"
      fi
      RC_UPDATED="$RC_FILE"
    fi
  fi
fi

printf '%s\n' "Installed actobase -> ${TARGET_BIN} (SHA256 verified)"
if [ -n "$LINK_DIR" ]; then
  if [ "$ACT_ALIAS_READY" -eq 1 ]; then
    printf '%s\n' "Linked on PATH -> ${LINK_DIR}/actobase (alias: ${LINK_DIR}/act)"
  else
    printf '%s\n' "Linked on PATH -> ${LINK_DIR}/actobase"
  fi
fi
if [ -n "$ACT_CONFLICT_PATH" ]; then
  printf '%s\n' "Kept existing 'act' at ${ACT_CONFLICT_PATH}; use 'actobase'"
fi

if [ "$ON_PATH_NOW" -eq 1 ]; then
  if [ "$ACT_ALIAS_READY" -eq 1 ]; then
    printf '%s\n' "Ready now: actobase init && actobase sql \"SELECT 42 AS answer\" (alias: act)"
  else
    printf '%s\n' "Ready now: actobase init && actobase sql \"SELECT 42 AS answer\""
  fi
else
  if [ -n "$RC_UPDATED" ]; then
    printf '%s\n' "Added PATH entry in ${RC_UPDATED} (for new shells)."
  fi
  _hint_posix="$(sh_single_quote_escape "$INSTALL_DIR")"
  printf '%s\n' "For this shell: export PATH='${_hint_posix}':\"\$PATH\""
  printf '%s\n' "Next: actobase init && actobase sql \"SELECT 42 AS answer\""
fi
