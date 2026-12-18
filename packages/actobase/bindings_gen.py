"""Tiny Open Typed Bindings Generator (Public IP-Safe).

Generates clean, zero-dependency, IP-safe public client SDKs from any Schema:
  - Python typed dataclasses + ActoClient speaking ACTOWIRE v1 over HTTP/3 or LocalDevShim
  - TypeScript typed interfaces + compact ACTOWIRE v1 DataView codec
  - C11 packed/aligned plain struct header + ACTOWIRE v1 wire helpers

Clean-room public SDK generator using standard typed interfaces and ACTOWIRE v1.
"""

from __future__ import annotations

import pprint
from typing import Any, Dict

from .schema import Schema

_PY_TYPES = {
    "i32": "int",
    "i64": "int",
    "u32": "int",
    "u64": "int",
    "f64": "float",
    "bool": "bool",
    "date32": "int",
    "dict_str": "str",
    "str": "str",
    "rel": "int",
    "bitcol": "int",
}

_TS_TYPES = {
    "i32": "number",
    "i64": "bigint",
    "u32": "number",
    "u64": "bigint",
    "f64": "number",
    "bool": "boolean",
    "date32": "number",
    "dict_str": "string",
    "str": "string",
    "rel": "number",
    "bitcol": "bigint",
}

_TS_BATCH_TYPES = {
    "i32": "Int32Array",
    "i64": "BigInt64Array",
    "u32": "Uint32Array",
    "u64": "BigUint64Array",
    "f64": "Float64Array",
    "bool": "Uint8Array",
    "date32": "Int32Array",
    "dict_str": "string[]",
    "str": "string[]",
    "rel": "Uint32Array",
    "bitcol": "BigUint64Array",
}

_C11_TYPES = {
    "i32": "int32_t",
    "i64": "int64_t",
    "u32": "uint32_t",
    "u64": "uint64_t",
    "f64": "double",
    "bool": "uint8_t",
    "date32": "int32_t",
    "dict_str": "uint32_t",
    "str": "uint32_t",
    "rel": "uint32_t",
    "bitcol": "uint64_t",
}

_WIRE_DTYPE_IDS = {
    "i32": 0,
    "i64": 1,
    "u32": 2,
    "u64": 3,
    "f64": 4,
    "bool": 5,
    "date32": 6,
    "dict_str": 7,
    "rel": 8,
    "bitcol": 9,
}


def emit_python_bindings(schema: Schema) -> str:
    """Emit zero-dependency typed Python dataclasses + ActoClient for ACTOWIRE v1."""
    schema_dict = {
        "name": schema.name,
        "tables": [
            {
                "name": t.name,
                "pk": t.pk,
                "layout": t.layout,
                "columns": [
                    {
                        "name": c.name,
                        "dtype": c.dtype,
                        "nullable": c.nullable,
                        "card_hint": c.card_hint,
                    }
                    for c in t.columns
                ],
            }
            for t in schema.tables
        ],
    }

    lines = [
        f'"""Auto-generated public typed Python SDK for schema `{schema.name}` (ACTOWIRE v1)."""',
        "",
        "from __future__ import annotations",
        "",
        "import struct",
        "from dataclasses import dataclass",
        "from typing import Any, Dict, List, Mapping, Optional, Protocol, Sequence, Tuple",
        "",
        'ACTOWIRE_MAGIC = b"ACW1"',
        "ACTOWIRE_VERSION = 1",
        "_HDR_STRUCT = struct.Struct(\"<4sBBHQQII\")",
        "_COL_STRUCT = struct.Struct(\"<BBHIQ\")",
        "",
        f"SCHEMA_DEF: Dict[str, Any] = {pprint.pformat(schema_dict, sort_dicts=False)}",
        "",
        "class ActoTransport(Protocol):",
        "    def create_schema(self, schema: Any) -> Dict[str, Any]: ...",
        "    def ingest_wire(self, table_name: str, frame_bytes: bytes) -> Dict[str, Any]: ...",
        "    def query(self, sql_str: str, flags: int = 0) -> Dict[str, Any]: ...",
        "",
    ]

    for tbl in schema.tables:
        lines.append("@dataclass(slots=True)")
        lines.append(f"class {tbl.name}Row:")
        for col in tbl.columns:
            pt = _PY_TYPES.get(col.dtype, "Any")
            if col.nullable:
                lines.append(f"    {col.name}: Optional[{pt}] = None")
            else:
                lines.append(f"    {col.name}: {pt}")
        lines.append("")
        lines.append(
            f"    COLUMNS: Tuple[Tuple[str, str], ...] = ("
            + ", ".join(f"({c.name!r}, {c.dtype!r})" for c in tbl.columns)
            + ",)"
        )
        lines.append("")

    lines.extend([
        "class ActoClient:",
        f'    """Typed public client for `{schema.name}` speaking ACTOWIRE v1 over HTTP/3 or LocalDevShim."""',
        "",
        "    def __init__(self, transport: ActoTransport, auto_init_schema: bool = True) -> None:",
        "        self.transport = transport",
        "        if auto_init_schema:",
        "            self.transport.create_schema(SCHEMA_DEF)",
        "",
        "    def query(self, sql_str: str, flags: int = 0) -> Dict[str, Any]:",
        "        return self.transport.query(sql_str, flags=flags)",
        "",
        "    def ingest_wire(self, table_name: str, frame_bytes: bytes) -> Dict[str, Any]:",
        "        return self.transport.ingest_wire(table_name, frame_bytes)",
        "",
    ])

    for tbl in schema.tables:
        tlow = tbl.name.lower()
        lines.extend([
            f"    def ingest_{tlow}_columns(",
            "        self,",
            "        columns: Mapping[str, Any],",
            "        dicts: Optional[Mapping[str, Sequence[str]]] = None,",
            "    ) -> Dict[str, Any]:",
            f"        return self.transport.ingest_columns({tbl.name!r}, columns, dicts=dicts)  # type: ignore[attr-defined]",
            "",
        ])

    return "\n".join(lines) + "\n"


def emit_typescript_bindings(schema: Schema) -> str:
    """Emit zero-dependency TypeScript interfaces + ACTOWIRE v1 DataView codec."""
    lines = [
        f"// Auto-generated public TypeScript SDK for schema `{schema.name}` (ACTOWIRE v1).",
        "// Zero external dependencies — standard DataView + TextEncoder/TextDecoder.",
        "",
        "export const ACTOWIRE_MAGIC = 0x31574341; // 'ACW1' little-endian",
        "export const ACTOWIRE_VERSION = 1;",
        "export const FLAG_ROW_STRUCT = 0x01;",
        "export const FLAG_HAS_COL_NAMES = 0x04;",
        "export const FLAG_HAS_QUERY_META = 0x08;",
        "",
        "export enum ActoDtype {",
        "  i32 = 0, i64 = 1, u32 = 2, u64 = 3, f64 = 4,",
        "  bool = 5, date32 = 6, dict_str = 7, rel = 8, bitcol = 9,",
        "}",
        "",
    ]

    for tbl in schema.tables:
        lines.append(f"export interface {tbl.name}Row {{")
        for col in tbl.columns:
            tst = _TS_TYPES.get(col.dtype, "unknown")
            opt = "?" if col.nullable else ""
            lines.append(f"  {col.name}{opt}: {tst};")
        lines.append("}")
        lines.append("")
        lines.append(f"export interface {tbl.name}ColumnBatch {{")
        for col in tbl.columns:
            bt = _TS_BATCH_TYPES.get(col.dtype, "Uint8Array")
            lines.append(f"  {col.name}: {bt};")
        lines.append("}")
        lines.append("")

    lines.extend([
        "export interface ActoWireColumnMeta {",
        "  dtype: ActoDtype;",
        "  colFlags: number;",
        "  nameLen: number;",
        "  dictLen: number;",
        "  byteLen: number;",
        "  name: string;",
        "}",
        "",
        "export interface DecodedActoWireFrame {",
        "  version: number;",
        "  flags: number;",
        "  schemaHash: bigint;",
        "  nRows: number;",
        "  nCols: number;",
        "  columns: Record<string, ArrayBufferView | string[]>;",
        "  metas: ActoWireColumnMeta[];",
        "}",
        "",
        "const align64 = (n: number): number => (n + 63) & ~63;",
        "",
        "export function decodeActoWireV1(buf: ArrayBuffer): DecodedActoWireFrame {",
        "  const dv = new DataView(buf);",
        "  const magic = dv.getUint32(0, true);",
        "  if (magic !== ACTOWIRE_MAGIC) throw new Error('Invalid ACTOWIRE magic');",
        "  const version = dv.getUint8(4);",
        "  const flags = dv.getUint8(5);",
        "  const schemaHash = dv.getBigUint64(8, true);",
        "  const nRows = Number(dv.getBigUint64(16, true));",
        "  const nCols = dv.getUint32(24, true);",
        "  const metaLen = dv.getUint32(28, true);",
        "  const td = new TextDecoder('utf-8');",
        "  let pos = 32;",
        "  const rawMetas: Array<{ dtype: number; colFlags: number; nameLen: number; dictLen: number; byteLen: number }> = [];",
        "  for (let i = 0; i < nCols; i++) {",
        "    rawMetas.push({",
        "      dtype: dv.getUint8(pos),",
        "      colFlags: dv.getUint8(pos + 1),",
        "      nameLen: dv.getUint16(pos + 2, true),",
        "      dictLen: dv.getUint32(pos + 4, true),",
        "      byteLen: Number(dv.getBigUint64(pos + 8, true)),",
        "    });",
        "    pos += 16;",
        "  }",
        "  const metas: ActoWireColumnMeta[] = rawMetas.map((m, i) => {",
        "    let name = `c${i}`;",
        "    if ((flags & FLAG_HAS_COL_NAMES) && m.nameLen > 0) {",
        "      name = td.decode(new Uint8Array(buf, pos, m.nameLen));",
        "      pos += m.nameLen;",
        "    }",
        "    return { ...m, name };",
        "  });",
        "  pos += metaLen;",
        "  let off = align64(pos);",
        "  const columns: Record<string, ArrayBufferView | string[]> = {};",
        "  for (const m of metas) {",
        "    if (m.dtype === ActoDtype.i32 || m.dtype === ActoDtype.date32) {",
        "      columns[m.name] = new Int32Array(buf, off, nRows);",
        "    } else if (m.dtype === ActoDtype.i64) {",
        "      columns[m.name] = new BigInt64Array(buf, off, nRows);",
        "    } else if (m.dtype === ActoDtype.u32 || m.dtype === ActoDtype.rel || m.dtype === ActoDtype.dict_str) {",
        "      columns[m.name] = new Uint32Array(buf, off, nRows);",
        "    } else if (m.dtype === ActoDtype.u64 || m.dtype === ActoDtype.bitcol) {",
        "      columns[m.name] = new BigUint64Array(buf, off, nRows);",
        "    } else if (m.dtype === ActoDtype.f64) {",
        "      columns[m.name] = new Float64Array(buf, off, nRows);",
        "    } else {",
        "      columns[m.name] = new Uint8Array(buf, off, nRows);",
        "    }",
        "    off = align64(off + m.byteLen);",
        "    if (m.dtype === ActoDtype.dict_str && m.dictLen > 0) {",
        "      const dictOffs = new Uint32Array(buf, off, m.dictLen + 1);",
        "      const blobOff = off + (m.dictLen + 1) * 4;",
        "      const dictStrs: string[] = [];",
        "      for (let d = 0; d < m.dictLen; d++) {",
        "        dictStrs.push(td.decode(new Uint8Array(buf, blobOff + dictOffs[d], dictOffs[d + 1] - dictOffs[d])));",
        "      }",
        "      const codes = columns[m.name] as Uint32Array;",
        "      columns[m.name] = Array.from(codes, (c) => dictStrs[c]);",
        "      off = align64(blobOff + dictOffs[m.dictLen]);",
        "    }",
        "    if ((m.colFlags & 0x01) !== 0) {",
        "      off = align64(off + Math.ceil(nRows / 8));",
        "    }",
        "  }",
        "  return { version, flags, schemaHash, nRows, nCols, columns, metas };",
        "}",
        "",
    ])
    return "\n".join(lines) + "\n"


def emit_c11_bindings(schema: Schema) -> str:
    """Emit public C11 packed/aligned plain struct header + ACTOWIRE v1 wire helper."""
    guard = f"ACTO_PUBLIC_{schema.name.upper()}_H"
    lines = [
        f"#ifndef {guard}",
        f"#define {guard}",
        "",
        "/* Auto-generated public IP-safe C11 header for ACTOWIRE v1 client payloads. */",
        "#include <stdbool.h>",
        "#include <stddef.h>",
        "#include <stdint.h>",
        "#include <string.h>",
        "",
        "#ifdef __cplusplus",
        'extern "C" {',
        "#endif",
        "",
        "#define ACTOWIRE_MAGIC_LE   0x31574341U /* \"ACW1\" */",
        "#define ACTOWIRE_VERSION_1  1U",
        "#define ACTOWIRE_FLAG_ROW   0x01U",
        "#define ACTOWIRE_FLAG_NAMES 0x04U",
        "",
        "typedef enum {",
        "    ACTO_DTYPE_I32 = 0,",
        "    ACTO_DTYPE_I64 = 1,",
        "    ACTO_DTYPE_U32 = 2,",
        "    ACTO_DTYPE_U64 = 3,",
        "    ACTO_DTYPE_F64 = 4,",
        "    ACTO_DTYPE_BOOL = 5,",
        "    ACTO_DTYPE_DATE32 = 6,",
        "    ACTO_DTYPE_DICT_STR = 7,",
        "    ACTO_DTYPE_REL = 8,",
        "    ACTO_DTYPE_BITCOL = 9",
        "} ActoWireDtype;",
        "",
        "typedef struct {",
        "    uint32_t magic;",
        "    uint8_t  version;",
        "    uint8_t  flags;",
        "    uint16_t reserved;",
        "    uint64_t schema_hash;",
        "    uint64_t n_rows;",
        "    uint32_t n_cols;",
        "    uint32_t meta_len;",
        "} ActoWireHeader;",
        "",
        "typedef struct {",
        "    uint8_t  dtype;",
        "    uint8_t  col_flags;",
        "    uint16_t name_len;",
        "    uint32_t dict_len;",
        "    uint64_t byte_len;",
        "} ActoWireColMeta;",
        "",
        "static inline int actowire_parse_header(const void *buf, size_t len, ActoWireHeader *out) {",
        "    if (!buf || !out || len < sizeof(ActoWireHeader)) return -1;",
        "    memcpy(out, buf, sizeof(ActoWireHeader));",
        "    if (out->magic != ACTOWIRE_MAGIC_LE || out->version != ACTOWIRE_VERSION_1) return -2;",
        "    if (len < sizeof(ActoWireHeader) + (size_t)out->n_cols * sizeof(ActoWireColMeta)) return -3;",
        "    return 0;",
        "}",
        "",
        "static inline const ActoWireColMeta *actowire_col_metas(const void *buf) {",
        "    return (const ActoWireColMeta *)((const uint8_t *)buf + sizeof(ActoWireHeader));",
        "}",
        "",
    ]

    for tbl in schema.tables:
        lines.append("typedef struct {")
        for col in tbl.columns:
            ct = _C11_TYPES.get(col.dtype, "int64_t")
            lines.append(f"    {ct} {col.name};")
        lines.append(f"}} {tbl.name}_Row;")
        lines.append("")

    lines.extend([
        "#ifdef __cplusplus",
        "}",
        "#endif",
        "",
        f"#endif /* {guard} */",
    ])
    return "\n".join(lines) + "\n"


def generate_all_bindings(schema: Schema) -> Dict[str, str]:
    """Generate Python, TypeScript, and C11 public bindings for a Schema."""
    return {
        "python": emit_python_bindings(schema),
        "typescript": emit_typescript_bindings(schema),
        "c11": emit_c11_bindings(schema),
    }
