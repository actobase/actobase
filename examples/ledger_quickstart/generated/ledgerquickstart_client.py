"""Auto-generated public typed Python SDK for schema `LedgerQuickstart` (ACTOWIRE v1)."""

from __future__ import annotations

import struct
from dataclasses import dataclass
from typing import Any, Dict, List, Mapping, Optional, Protocol, Sequence, Tuple

ACTOWIRE_MAGIC = b"ACW1"
ACTOWIRE_VERSION = 1
_HDR_STRUCT = struct.Struct("<4sBBHQQII")
_COL_STRUCT = struct.Struct("<BBHIQ")

SCHEMA_DEF: Dict[str, Any] = {'name': 'LedgerQuickstart',
 'tables': [{'name': 'Ledger',
             'pk': 'id',
             'layout': 'columnar',
             'columns': [{'name': 'id',
                          'dtype': 'u64',
                          'nullable': False,
                          'card_hint': 0},
                         {'name': 'tier',
                          'dtype': 'u32',
                          'nullable': False,
                          'card_hint': 8},
                         {'name': 'region',
                          'dtype': 'dict_str',
                          'nullable': False,
                          'card_hint': 4},
                         {'name': 'amount',
                          'dtype': 'i64',
                          'nullable': False,
                          'card_hint': 0},
                         {'name': 'score',
                          'dtype': 'f64',
                          'nullable': False,
                          'card_hint': 0}]}]}

class ActoTransport(Protocol):
    def create_schema(self, schema: Any) -> Dict[str, Any]: ...
    def ingest_wire(self, table_name: str, frame_bytes: bytes) -> Dict[str, Any]: ...
    def query(self, sql_str: str, flags: int = 0) -> Dict[str, Any]: ...

@dataclass(slots=True)
class LedgerRow:
    id: int
    tier: int
    region: str
    amount: int
    score: float

    COLUMNS: Tuple[Tuple[str, str], ...] = (('id', 'u64'), ('tier', 'u32'), ('region', 'dict_str'), ('amount', 'i64'), ('score', 'f64'),)

class ActoClient:
    """Typed public client for `LedgerQuickstart` speaking ACTOWIRE v1 over HTTP/3 or LocalDevShim."""

    def __init__(self, transport: ActoTransport, auto_init_schema: bool = True) -> None:
        self.transport = transport
        if auto_init_schema:
            self.transport.create_schema(SCHEMA_DEF)

    def query(self, sql_str: str, flags: int = 0) -> Dict[str, Any]:
        return self.transport.query(sql_str, flags=flags)

    def ingest_wire(self, table_name: str, frame_bytes: bytes) -> Dict[str, Any]:
        return self.transport.ingest_wire(table_name, frame_bytes)

    def ingest_ledger_columns(
        self,
        columns: Mapping[str, Any],
        dicts: Optional[Mapping[str, Sequence[str]]] = None,
    ) -> Dict[str, Any]:
        return self.transport.ingest_columns('Ledger', columns, dicts=dicts)  # type: ignore[attr-defined]

