"""Actobase Public Open SDK (IP-Safe).

Provides:
  - Declarative typed Schema IR (`Schema`, `Table`, `Column`, `IndexDef`)
  - ACTOWIRE v1 deterministic 64-byte-aligned binary columnar & row-struct codec
  - Tiny zero-dependency typed bindings generator (Python, TypeScript, C11)
  - Clean-room in-memory `LocalDevShim` matching Cloud HTTP/3 semantics
  - Public `ActoCloudClient` (HTTP/3 QUIC + ACTOWIRE v1)
  - `acto` CLI & Agent AX/DX manifest (`agent_manifest.json`)
"""

from .bindings_gen import (
    emit_c11_bindings,
    emit_python_bindings,
    emit_typescript_bindings,
    generate_all_bindings,
)
from .client import ActoClientError, ActoCloudClient
from .local_shim import LocalDevShim
from .schema import SUPPORTED_DTYPES, Column, IndexDef, Schema, Table
from .wire import (
    ACTOWIRE_MAGIC,
    ACTOWIRE_VERSION,
    DTYPE_TO_ID,
    DTYPE_TO_NP,
    FLAG_COLUMNAR,
    FLAG_HAS_COL_NAMES,
    FLAG_HAS_QUERY_META,
    FLAG_HAS_VALIDITY,
    FLAG_ROW_STRUCT,
    ID_TO_DTYPE,
    QueryMeta,
    WireBatch,
    decode_columnar,
    decode_row_structs,
    encode_columnar,
    encode_row_structs,
    schema_hash,
)

__version__ = "0.1.0"

__all__ = [
    "ACTOWIRE_MAGIC",
    "ACTOWIRE_VERSION",
    "ActoClientError",
    "ActoCloudClient",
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
    "QueryMeta",
    "SUPPORTED_DTYPES",
    "Schema",
    "Table",
    "WireBatch",
    "__version__",
    "decode_columnar",
    "decode_row_structs",
    "emit_c11_bindings",
    "emit_python_bindings",
    "emit_typescript_bindings",
    "encode_columnar",
    "encode_row_structs",
    "generate_all_bindings",
    "schema_hash",
]
