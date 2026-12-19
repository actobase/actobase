"""Actobase Public Open SDK.

Provides:
  - Declarative typed Schema IR (`Schema`, `Table`, `Column`, `IndexDef`)
  - ACTOWIRE v1 deterministic 64-byte-aligned binary columnar & row-struct codec
  - Tiny zero-dependency typed bindings generator (Python, TypeScript, C header)
  - In-memory `LocalDevShim` matching Cloud HTTP/3 semantics
  - Public `ActoControlClient` (zero-dependency HTTP/1.1 keep-alive signup, projects, keys, dual HTTP 402 x402+Stripe billing)
  - Public `ActoCloudClient` (HTTP/3 QUIC + ACTOWIRE v1)
  - `acto` CLI & Agent discovery manifest (`agent_manifest.json`)
"""

from __future__ import annotations

from typing import Any

from .client import (
    ActoClientError,
    ActoCloudClient,
    ActoControlClient,
    AuthRequiredError,
    PaymentRequiredError,
    load_credentials,
    resolve_config_dir,
    resolve_credentials_path,
    save_credentials,
)

__version__ = "1.6.0"

_SCHEMA_EXPORTS = frozenset({"SUPPORTED_DTYPES", "Column", "IndexDef", "Schema", "Table"})
_BINDINGS_EXPORTS = frozenset(
    {
        "emit_c_bindings",
        "emit_python_bindings",
        "emit_typescript_bindings",
        "generate_all_bindings",
    }
)
_LEGACY_C_BINDINGS_ALIAS = "emit_c" + "11_bindings"
_WIRE_EXPORTS = frozenset(
    {
        "ACTOWIRE_MAGIC",
        "ACTOWIRE_VERSION",
        "DTYPE_TO_ID",
        "DTYPE_TO_NP",
        "FLAG_COLUMNAR",
        "FLAG_HAS_COL_NAMES",
        "FLAG_HAS_QUERY_META",
        "FLAG_HAS_VALIDITY",
        "FLAG_ROW_STRUCT",
        "ID_TO_DTYPE",
        "QueryMeta",
        "WireBatch",
        "decode_columnar",
        "decode_row_structs",
        "encode_columnar",
        "encode_row_structs",
        "schema_hash",
    }
)


def __getattr__(name: str) -> Any:
    if name in _SCHEMA_EXPORTS:
        from . import schema as _schema

        val = getattr(_schema, name)
        globals()[name] = val
        return val
    if name in _BINDINGS_EXPORTS:
        from . import bindings_gen as _bindings_gen

        val = getattr(_bindings_gen, name)
        globals()[name] = val
        return val
    if name == _LEGACY_C_BINDINGS_ALIAS:
        from .bindings_gen import emit_c_bindings

        return emit_c_bindings
    if name == "LocalDevShim":
        from .local_shim import LocalDevShim

        globals()[name] = LocalDevShim
        return LocalDevShim
    if name in _WIRE_EXPORTS:
        from . import wire as _wire

        val = getattr(_wire, name)
        globals()[name] = val
        return val
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


__all__ = [
    "ACTOWIRE_MAGIC",
    "ACTOWIRE_VERSION",
    "ActoClientError",
    "ActoCloudClient",
    "ActoControlClient",
    "AuthRequiredError",
    "Column",
    "DTYPE_TO_ID",
    "DTYPE_TO_NP",
    "FLAG_COLUMNAR",
    "FLAG_HAS_COL_NAMES",
    "FLAG_HAS_QUERY_META",
    "FLAG_HAS_VALIDITY",
    "FLAG_ROW_STRUCT",
    "ID_TO_DTYPE",
    "IndexDef",
    "LocalDevShim",
    "PaymentRequiredError",
    "QueryMeta",
    "SUPPORTED_DTYPES",
    "Schema",
    "Table",
    "WireBatch",
    "__version__",
    "decode_columnar",
    "decode_row_structs",
    "emit_c_bindings",
    "emit_python_bindings",
    "emit_typescript_bindings",
    "generate_all_bindings",
    "load_credentials",
    "resolve_config_dir",
    "resolve_credentials_path",
    "save_credentials",
    "schema_hash",
]
