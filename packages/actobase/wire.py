"""ACTOWIRE v1: Deterministic compact little-endian binary columnar & packed row-struct wire format.

Frame Layout (all fields little-endian):
  [Header: 32 bytes]
    - magic:           4s   = b"ACW1"
    - version:         u8   = 1
    - flags:           u8   (bit0=ROW_STRUCT, bit1=HAS_VALIDITY, bit2=HAS_COL_NAMES, bit3=HAS_QUERY_META)
    - reserved:        u16  = 0
    - schema_hash_u64: u64  deterministic 64-bit hash of schema/table layout
    - n_rows:          u64
    - n_cols:          u32
    - meta_len_u32:    u32  size of optional binary QueryMeta (0 or 64)

  [Column Metadata Table: n_cols * 16 bytes]
    - dtype_u8:        u8   (0=i32, 1=i64, 2=u32, 3=u64, 4=f64, 5=bool, 6=date32, 7=dict_str, 8=rel, 9=bitcol)
    - col_flags_u8:    u8   (bit0=has_validity_bitmap)
    - name_len_u16:    u16  UTF-8 byte length of column name (0 if FLAG_HAS_COL_NAMES unset)
    - dict_len_u32:    u32  dictionary cardinality (>0 for dict_str)
    - byte_len_u64:    u64  payload byte length of column buffer (or field offset/width info in row mode)

  [Optional Column Names Table: sum(name_len_u16) bytes if FLAG_HAS_COL_NAMES]
  [Optional Binary QueryMeta: 64 bytes if FLAG_HAS_QUERY_META]
  [Padding to 64-byte alignment]

  [Payloads]
    Columnar mode (FLAG_ROW_STRUCT == 0):
      For each column i (each sub-buffer padded to 64B / 8B alignment):
        - raw aligned NumPy buffer (byte_len_u64 bytes)
        - if dict_str and dict_len > 0:
            [u32 offsets[dict_len + 1]][utf8_blob]
        - if col_flags & 0x01:
            bit-packed validity bitmap ((n_rows + 7) // 8 bytes, little bitorder)

    Row-struct mode (FLAG_ROW_STRUCT == 1):
      - single 64B-aligned C11-aligned packed row-struct buffer (n_rows * row_stride bytes)
      - trailing dict_str dictionary tables & optional validity bitmaps per column
"""

from __future__ import annotations

import hashlib
import json
import struct
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple, Union

import numpy as np

from .schema import Column, Schema, Table

ACTOWIRE_MAGIC = b"ACW1"
ACTOWIRE_VERSION = 1

FLAG_COLUMNAR = 0x00
FLAG_ROW_STRUCT = 0x01
FLAG_HAS_VALIDITY = 0x02
FLAG_HAS_COL_NAMES = 0x04
FLAG_HAS_QUERY_META = 0x08

COL_FLAG_VALIDITY = 0x01

HEADER_STRUCT = struct.Struct("<4sBBHQQII")       # 32 bytes
COL_META_STRUCT = struct.Struct("<BBHIQ")         # 16 bytes
QUERY_META_STRUCT = struct.Struct("<QQdqdddBB6x") # 64 bytes

DTYPE_TO_ID: Dict[str, int] = {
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

ID_TO_DTYPE: Dict[int, str] = {v: k for k, v in DTYPE_TO_ID.items()}

DTYPE_TO_NP: Dict[str, np.dtype] = {
    "i32": np.dtype("<i4"),
    "i64": np.dtype("<i8"),
    "u32": np.dtype("<u4"),
    "u64": np.dtype("<u8"),
    "f64": np.dtype("<f8"),
    "bool": np.dtype("u1"),
    "date32": np.dtype("<i4"),
    "dict_str": np.dtype("<u4"),
    "rel": np.dtype("<u4"),
    "bitcol": np.dtype("<u8"),
}


def _align64(x: int) -> int:
    return (x + 63) & ~63


def _align8(x: int) -> int:
    return (x + 7) & ~7


@dataclass
class QueryMeta:
    """Fixed-size 64-byte binary metadata attached to /v1/query ACTOWIRE responses."""

    total_groups: int = 0
    result_n_rows: int = 0
    checksum_f64: float = 0.0
    checksum_i64: int = 0
    exec_ms: float = 0.0
    wall_ms: float = 0.0
    compile_ms: float = 0.0
    cache_hit: bool = False
    status: int = 0

    def pack(self) -> bytes:
        return QUERY_META_STRUCT.pack(
            int(self.total_groups),
            int(self.result_n_rows),
            float(self.checksum_f64),
            int(self.checksum_i64),
            float(self.exec_ms),
            float(self.wall_ms),
            float(self.compile_ms),
            1 if self.cache_hit else 0,
            int(self.status) & 0xFF,
        )

    @classmethod
    def unpack(cls, buf: bytes | memoryview) -> "QueryMeta":
        tg, nr, cf, ci, em, wm, cm, ch, st = QUERY_META_STRUCT.unpack(buf)
        return cls(
            total_groups=tg,
            result_n_rows=nr,
            checksum_f64=cf,
            checksum_i64=ci,
            exec_ms=em,
            wall_ms=wm,
            compile_ms=cm,
            cache_hit=bool(ch),
            status=st,
        )


@dataclass
class WireBatch:
    """Decoded ACTOWIRE v1 batch (zero-copy NumPy views when copy=False)."""

    schema_hash: int
    n_rows: int
    n_cols: int
    flags: int
    col_names: List[str]
    col_dtypes: List[str]
    columns: Dict[str, np.ndarray]
    dicts: Dict[str, List[str]] = field(default_factory=dict)
    valid_masks: Dict[str, np.ndarray] = field(default_factory=dict)
    query_meta: Optional[QueryMeta] = None
    row_struct_array: Optional[np.ndarray] = None


def schema_hash(obj: Union[Schema, Table, Sequence[Tuple[str, str]]]) -> int:
    """Compute deterministic 64-bit hash for a Schema, Table, or [(name, dtype), ...]."""
    h = hashlib.blake2b(digest_size=8)
    if isinstance(obj, Schema):
        h.update(f"S:{obj.name}:".encode("utf-8"))
        for tbl in obj.tables:
            h.update(f"T:{tbl.name}:".encode("utf-8"))
            for c in tbl.columns:
                h.update(f"{c.name}:{c.dtype}:{int(c.nullable)};".encode("utf-8"))
    elif isinstance(obj, Table):
        h.update(f"T:{obj.name}:".encode("utf-8"))
        for c in obj.columns:
            h.update(f"{c.name}:{c.dtype}:{int(c.nullable)};".encode("utf-8"))
    else:
        for name, dt in obj:
            h.update(f"{name}:{dt};".encode("utf-8"))
    return struct.unpack("<Q", h.digest())[0]


def _normalize_col_specs(
    table_or_specs: Union[Table, Sequence[Tuple[str, str]], Mapping[str, str], None],
    columns: Mapping[str, Any],
) -> List[Tuple[str, str]]:
    if isinstance(table_or_specs, Table):
        return [(c.name, c.dtype) for c in table_or_specs.columns]
    if isinstance(table_or_specs, Mapping):
        return list(table_or_specs.items())
    if table_or_specs is not None:
        return list(table_or_specs)

    specs: List[Tuple[str, str]] = []
    for name, val in columns.items():
        if isinstance(val, tuple) and len(val) == 2:
            specs.append((name, "dict_str"))
        elif isinstance(val, np.ndarray):
            dt = val.dtype
            if dt == np.int32:
                specs.append((name, "i32"))
            elif dt == np.int64:
                specs.append((name, "i64"))
            elif dt == np.uint32:
                specs.append((name, "u32"))
            elif dt == np.uint64:
                specs.append((name, "u64"))
            elif dt == np.float64:
                specs.append((name, "f64"))
            elif dt == np.uint8 or dt == np.bool_:
                specs.append((name, "bool"))
            elif dt.kind in ("U", "S", "O"):
                specs.append((name, "dict_str"))
            else:
                raise TypeError(f"Unsupported NumPy dtype for column {name}: {dt}")
        elif isinstance(val, list) and val and isinstance(val[0], str):
            specs.append((name, "dict_str"))
        else:
            arr = np.asarray(val)
            specs.append((name, "f64" if arr.dtype.kind == "f" else "i64"))
    return specs


def _factorize_strings(vals: Any) -> Tuple[np.ndarray, List[str]]:
    """Factorize string sequence/array into (uint32 codes, dict_list)."""
    if isinstance(vals, np.ndarray) and vals.dtype.kind in ("U", "S"):
        uniq, inv = np.unique(vals, return_inverse=True)
        return inv.astype(np.uint32, copy=False), [str(x) for x in uniq.tolist()]
    str_to_id: Dict[str, int] = {}
    dict_list: List[str] = []
    codes = np.empty(len(vals), dtype=np.uint32)
    for i, s in enumerate(vals):
        sv = str(s)
        idx = str_to_id.get(sv)
        if idx is None:
            idx = len(dict_list)
            str_to_id[sv] = idx
            dict_list.append(sv)
        codes[i] = idx
    return codes, dict_list


def _pack_dict_table(dict_list: Sequence[str]) -> bytes:
    """Pack dict strings into [u32 offsets[D+1]][utf8_blob]."""
    dlen = len(dict_list)
    if dlen == 0:
        return struct.pack("<I", 0)
    enc = [s.encode("utf-8") for s in dict_list]
    offs = np.empty(dlen + 1, dtype=np.dtype("<u4"))
    offs[0] = 0
    pos = 0
    for i, b in enumerate(enc):
        pos += len(b)
        offs[i + 1] = pos
    return offs.tobytes() + b"".join(enc)


def _unpack_dict_table(mv: memoryview, offset: int, dict_len: int) -> Tuple[List[str], int]:
    """Unpack [u32 offsets[dict_len+1]][utf8_blob] -> (list[str], byte_size)."""
    if dict_len == 0:
        return [], 4
    offs_bytes = (dict_len + 1) * 4
    offs = np.frombuffer(mv, dtype=np.dtype("<u4"), count=dict_len + 1, offset=offset)
    blob_len = int(offs[-1])
    blob_start = offset + offs_bytes
    blob = bytes(mv[blob_start : blob_start + blob_len])
    out = [blob[int(offs[i]) : int(offs[i + 1])].decode("utf-8") for i in range(dict_len)]
    return out, offs_bytes + blob_len


def _pack_validity(mask: Any, n_rows: int) -> bytes:
    arr = np.asarray(mask, dtype=np.uint8)
    if arr.shape[0] != n_rows:
        raise ValueError(f"Validity mask length {arr.shape[0]} != n_rows {n_rows}")
    bits = (arr != 0).astype(np.uint8, copy=False)
    return np.packbits(bits, bitorder="little").tobytes()


def _unpack_validity(mv: memoryview, offset: int, n_rows: int) -> Tuple[np.ndarray, int]:
    n_bytes = (n_rows + 7) // 8
    packed = np.frombuffer(mv, dtype=np.uint8, count=n_bytes, offset=offset)
    unpacked = np.unpackbits(packed, bitorder="little")[:n_rows]
    return unpacked, n_bytes


def encode_columnar(
    columns: Mapping[str, Any],
    table_or_specs: Union[Table, Sequence[Tuple[str, str]], Mapping[str, str], None] = None,
    *,
    dicts: Optional[Mapping[str, Sequence[str]]] = None,
    valid_masks: Optional[Mapping[str, Any]] = None,
    include_col_names: bool = True,
    query_meta: Optional[QueryMeta] = None,
    schema_id: Optional[int] = None,
) -> bytes:
    """Encode columnar NumPy/array batches into a single aligned ACTOWIRE v1 frame."""
    dicts = dicts or {}
    valid_masks = valid_masks or {}
    specs = _normalize_col_specs(table_or_specs, columns)
    n_cols = len(specs)

    if schema_id is None:
        sh = schema_hash(table_or_specs if table_or_specs is not None else specs)
    else:
        sh = int(schema_id)

    n_rows: Optional[int] = None
    prepared: List[Tuple[str, str, np.ndarray, bytes, Optional[bytes]]] = []

    for name, dt in specs:
        if dt not in DTYPE_TO_ID:
            raise ValueError(f"Unsupported ACTOWIRE dtype: {dt}")
        raw = columns[name]
        np_dt = DTYPE_TO_NP[dt]
        dict_blob = b""

        if dt == "dict_str":
            if isinstance(raw, tuple) and len(raw) == 2:
                codes = np.ascontiguousarray(raw[0], dtype=np_dt)
                dlist = raw[1]
            elif name in dicts:
                codes = np.ascontiguousarray(raw, dtype=np_dt)
                dlist = dicts[name]
            else:
                codes, dlist = _factorize_strings(raw)
            arr = codes
            dict_blob = _pack_dict_table(dlist)
            dict_len = len(dlist)
        else:
            arr = np.ascontiguousarray(raw, dtype=np_dt)
            dict_len = 0

        if dt == "bitcol":
            col_rows = arr.shape[0]
        else:
            col_rows = int(arr.shape[0])

        if n_rows is None:
            n_rows = col_rows
        elif col_rows != n_rows:
            raise ValueError(f"Column {name} row count {col_rows} != {n_rows}")

        vbytes: Optional[bytes] = None
        if name in valid_masks and valid_masks[name] is not None:
            vbytes = _pack_validity(valid_masks[name], n_rows)

        prepared.append((name, dt, arr, dict_blob, vbytes, dict_len))  # type: ignore[arg-type]

    if n_rows is None:
        n_rows = 0

    flags = FLAG_COLUMNAR
    if include_col_names:
        flags |= FLAG_HAS_COL_NAMES
    if any(item[4] is not None for item in prepared):
        flags |= FLAG_HAS_VALIDITY
    meta_bytes = query_meta.pack() if query_meta is not None else b""
    if query_meta is not None:
        flags |= FLAG_HAS_QUERY_META

    name_bytes_list = [name.encode("utf-8") if include_col_names else b"" for name, *_ in prepared]
    names_total = sum(len(b) for b in name_bytes_list)

    hdr_end = HEADER_STRUCT.size + n_cols * COL_META_STRUCT.size + names_total + len(meta_bytes)
    cur_off = _align64(hdr_end)

    col_metas = bytearray()
    layout: List[Tuple[int, np.ndarray, int, bytes, int, Optional[bytes]]] = []

    for idx, (name, dt, arr, dict_blob, vbytes, dict_len) in enumerate(prepared):
        col_flags = COL_FLAG_VALIDITY if vbytes is not None else 0
        raw_nbytes = arr.nbytes
        col_metas.extend(
            COL_META_STRUCT.pack(
                DTYPE_TO_ID[dt],
                col_flags,
                len(name_bytes_list[idx]),
                dict_len,
                raw_nbytes,
            )
        )
        data_off = cur_off
        cur_off = _align64(data_off + raw_nbytes)
        dict_off = cur_off if dict_blob else 0
        if dict_blob:
            cur_off = _align64(dict_off + len(dict_blob))
        val_off = cur_off if vbytes is not None else 0
        if vbytes is not None:
            cur_off = _align64(val_off + len(vbytes))
        layout.append((data_off, arr, dict_off, dict_blob, val_off, vbytes))

    out = bytearray(cur_off)
    mv = memoryview(out)

    # Header + col metas + col names + query meta
    HEADER_STRUCT.pack_into(
        out,
        0,
        ACTOWIRE_MAGIC,
        ACTOWIRE_VERSION,
        flags,
        0,
        sh,
        n_rows,
        n_cols,
        len(meta_bytes),
    )
    pos = HEADER_STRUCT.size
    out[pos : pos + len(col_metas)] = col_metas
    pos += len(col_metas)
    if include_col_names and names_total:
        for nb in name_bytes_list:
            out[pos : pos + len(nb)] = nb
            pos += len(nb)
    if meta_bytes:
        out[pos : pos + len(meta_bytes)] = meta_bytes

    # Aligned payloads
    for data_off, arr, dict_off, dict_blob, val_off, vbytes in layout:
        if arr.nbytes:
            dst = np.frombuffer(mv, dtype=np.uint8, count=arr.nbytes, offset=data_off)
            dst[:] = arr.view(np.uint8).ravel()
        if dict_blob:
            out[dict_off : dict_off + len(dict_blob)] = dict_blob
        if vbytes is not None:
            out[val_off : val_off + len(vbytes)] = vbytes

    return bytes(out)


def decode_columnar(buf: Union[bytes, bytearray, memoryview], copy: bool = False) -> WireBatch:
    """Decode an ACTOWIRE v1 columnar frame with zero-copy NumPy buffer views by default."""
    mv = buf if isinstance(buf, memoryview) else memoryview(buf)
    magic, version, flags, _res, sh, n_rows, n_cols, meta_len = HEADER_STRUCT.unpack_from(mv, 0)
    if magic != ACTOWIRE_MAGIC:
        raise ValueError(f"Invalid ACTOWIRE magic: {magic!r}")
    if version != ACTOWIRE_VERSION:
        raise ValueError(f"Unsupported ACTOWIRE version: {version}")
    if flags & FLAG_ROW_STRUCT:
        raise ValueError("Frame is row-struct encoded; call decode_row_structs()")

    pos = HEADER_STRUCT.size
    col_specs: List[Tuple[int, int, int, int, int]] = []
    for _ in range(n_cols):
        col_specs.append(COL_META_STRUCT.unpack_from(mv, pos))
        pos += COL_META_STRUCT.size

    col_names: List[str] = []
    has_names = bool(flags & FLAG_HAS_COL_NAMES)
    for idx, (_dt_id, _cf, nlen, _dl, _bl) in enumerate(col_specs):
        if has_names and nlen > 0:
            col_names.append(bytes(mv[pos : pos + nlen]).decode("utf-8"))
            pos += nlen
        else:
            col_names.append(f"c{idx}")

    qmeta: Optional[QueryMeta] = None
    if (flags & FLAG_HAS_QUERY_META) and meta_len == QUERY_META_STRUCT.size:
        qmeta = QueryMeta.unpack(mv[pos : pos + meta_len])
        pos += meta_len
    elif meta_len:
        pos += meta_len

    cur_off = _align64(pos)
    columns: Dict[str, np.ndarray] = {}
    dicts: Dict[str, List[str]] = {}
    valid_masks: Dict[str, np.ndarray] = {}
    col_dtypes: List[str] = []

    for idx, (dt_id, col_flags, _nlen, dict_len, byte_len) in enumerate(col_specs):
        dt = ID_TO_DTYPE[dt_id]
        col_dtypes.append(dt)
        name = col_names[idx]
        np_dt = DTYPE_TO_NP[dt]

        arr = np.frombuffer(mv, dtype=np_dt, count=n_rows, offset=cur_off)
        if copy:
            arr = arr.copy()
        columns[name] = arr
        cur_off = _align64(cur_off + byte_len)

        if dt == "dict_str" and dict_len > 0:
            dlist, dbytes = _unpack_dict_table(mv, cur_off, dict_len)
            dicts[name] = dlist
            cur_off = _align64(cur_off + dbytes)
        elif dt == "dict_str":
            dicts[name] = []

        if col_flags & COL_FLAG_VALIDITY:
            vm, vbytes = _unpack_validity(mv, cur_off, n_rows)
            if copy:
                vm = vm.copy()
            valid_masks[name] = vm
            cur_off = _align64(cur_off + vbytes)

    return WireBatch(
        schema_hash=sh,
        n_rows=n_rows,
        n_cols=n_cols,
        flags=flags,
        col_names=col_names,
        col_dtypes=col_dtypes,
        columns=columns,
        dicts=dicts,
        valid_masks=valid_masks,
        query_meta=qmeta,
    )


def build_row_struct_dtype(specs: Sequence[Tuple[str, str]]) -> np.dtype:
    """Build C11-aligned NumPy structured dtype for packed row-struct batches."""
    fields = [(name, DTYPE_TO_NP[dt]) for name, dt in specs]
    return np.dtype(fields, align=True)


def encode_row_structs(
    rows_or_cols: Union[np.ndarray, Sequence[Tuple[Any, ...]], Mapping[str, Any]],
    table_or_specs: Union[Table, Sequence[Tuple[str, str]], Mapping[str, str]],
    *,
    dicts: Optional[Mapping[str, Sequence[str]]] = None,
    valid_masks: Optional[Mapping[str, Any]] = None,
    include_col_names: bool = True,
    schema_id: Optional[int] = None,
) -> bytes:
    """Encode packed C11-aligned row-struct batches into ACTOWIRE v1."""
    dicts = dicts or {}
    valid_masks = valid_masks or {}
    specs = _normalize_col_specs(table_or_specs, {})
    row_dt = build_row_struct_dtype(specs)
    n_cols = len(specs)
    sh = int(schema_id) if schema_id is not None else schema_hash(table_or_specs)

    dict_blobs: List[Tuple[int, bytes]] = []
    if isinstance(rows_or_cols, np.ndarray) and rows_or_cols.dtype == row_dt:
        struct_arr = np.ascontiguousarray(rows_or_cols)
        n_rows = int(struct_arr.shape[0])
        for name, dt in specs:
            if dt == "dict_str":
                dlist = dicts.get(name, [])
                dict_blobs.append((len(dlist), _pack_dict_table(dlist)))
            else:
                dict_blobs.append((0, b""))
    elif isinstance(rows_or_cols, Mapping):
        first = next(iter(rows_or_cols.values())) if rows_or_cols else []
        n_rows = len(first)
        struct_arr = np.empty(n_rows, dtype=row_dt)
        for name, dt in specs:
            raw = rows_or_cols[name]
            if dt == "dict_str":
                if isinstance(raw, tuple) and len(raw) == 2:
                    codes, dlist = np.asarray(raw[0], dtype=np.uint32), raw[1]
                elif name in dicts:
                    codes, dlist = np.asarray(raw, dtype=np.uint32), dicts[name]
                else:
                    codes, dlist = _factorize_strings(raw)
                struct_arr[name] = codes
                dict_blobs.append((len(dlist), _pack_dict_table(dlist)))
            else:
                struct_arr[name] = np.asarray(raw, dtype=DTYPE_TO_NP[dt])
                dict_blobs.append((0, b""))
    else:
        rows = list(rows_or_cols)
        n_rows = len(rows)
        struct_arr = np.empty(n_rows, dtype=row_dt)
        for c_idx, (name, dt) in enumerate(specs):
            col_vals = [r[c_idx] for r in rows]
            if dt == "dict_str":
                if name in dicts:
                    codes = np.asarray(col_vals, dtype=np.uint32)
                    dlist = dicts[name]
                else:
                    codes, dlist = _factorize_strings(col_vals)
                struct_arr[name] = codes
                dict_blobs.append((len(dlist), _pack_dict_table(dlist)))
            else:
                struct_arr[name] = np.asarray(col_vals, dtype=DTYPE_TO_NP[dt])
                dict_blobs.append((0, b""))

    val_blobs: List[Optional[bytes]] = []
    for name, _dt in specs:
        if name in valid_masks and valid_masks[name] is not None:
            val_blobs.append(_pack_validity(valid_masks[name], n_rows))
        else:
            val_blobs.append(None)

    flags = FLAG_ROW_STRUCT
    if include_col_names:
        flags |= FLAG_HAS_COL_NAMES
    if any(vb is not None for vb in val_blobs):
        flags |= FLAG_HAS_VALIDITY

    name_bytes = [name.encode("utf-8") if include_col_names else b"" for name, _ in specs]
    names_total = sum(len(nb) for nb in name_bytes)
    hdr_end = HEADER_STRUCT.size + n_cols * COL_META_STRUCT.size + names_total

    col_metas = bytearray()
    for idx, (name, dt) in enumerate(specs):
        cf = COL_FLAG_VALIDITY if val_blobs[idx] is not None else 0
        dlen, _ = dict_blobs[idx]
        elem_sz = DTYPE_TO_NP[dt].itemsize
        col_metas.extend(
            COL_META_STRUCT.pack(DTYPE_TO_ID[dt], cf, len(name_bytes[idx]), dlen, n_rows * elem_sz)
        )

    struct_off = _align64(hdr_end)
    cur_off = _align64(struct_off + struct_arr.nbytes)

    extra_layout: List[Tuple[int, bytes]] = []
    for idx in range(n_cols):
        dlen, dblob = dict_blobs[idx]
        if specs[idx][1] == "dict_str" and dlen > 0:
            extra_layout.append((cur_off, dblob))
            cur_off = _align64(cur_off + len(dblob))
        vb = val_blobs[idx]
        if vb is not None:
            extra_layout.append((cur_off, vb))
            cur_off = _align64(cur_off + len(vb))

    out = bytearray(cur_off)
    mv = memoryview(out)
    HEADER_STRUCT.pack_into(out, 0, ACTOWIRE_MAGIC, ACTOWIRE_VERSION, flags, row_dt.itemsize, sh, n_rows, n_cols, 0)
    pos = HEADER_STRUCT.size
    out[pos : pos + len(col_metas)] = col_metas
    pos += len(col_metas)
    if include_col_names and names_total:
        for nb in name_bytes:
            out[pos : pos + len(nb)] = nb
            pos += len(nb)

    if struct_arr.nbytes:
        dst = np.frombuffer(mv, dtype=np.uint8, count=struct_arr.nbytes, offset=struct_off)
        dst[:] = struct_arr.view(np.uint8).ravel()
    for off, blob in extra_layout:
        out[off : off + len(blob)] = blob

    return bytes(out)


def decode_row_structs(buf: Union[bytes, bytearray, memoryview], copy: bool = False) -> WireBatch:
    """Decode an ACTOWIRE v1 packed row-struct frame into zero-copy structured array + columns."""
    mv = buf if isinstance(buf, memoryview) else memoryview(buf)
    magic, version, flags, row_stride, sh, n_rows, n_cols, meta_len = HEADER_STRUCT.unpack_from(mv, 0)
    if magic != ACTOWIRE_MAGIC:
        raise ValueError(f"Invalid ACTOWIRE magic: {magic!r}")
    if version != ACTOWIRE_VERSION:
        raise ValueError(f"Unsupported ACTOWIRE version: {version}")
    if not (flags & FLAG_ROW_STRUCT):
        raise ValueError("Frame is columnar; call decode_columnar()")

    pos = HEADER_STRUCT.size
    col_specs = []
    for _ in range(n_cols):
        col_specs.append(COL_META_STRUCT.unpack_from(mv, pos))
        pos += COL_META_STRUCT.size

    col_names: List[str] = []
    has_names = bool(flags & FLAG_HAS_COL_NAMES)
    for idx, (_dt_id, _cf, nlen, _dl, _bl) in enumerate(col_specs):
        if has_names and nlen > 0:
            col_names.append(bytes(mv[pos : pos + nlen]).decode("utf-8"))
            pos += nlen
        else:
            col_names.append(f"c{idx}")
    pos += meta_len

    specs = [(col_names[i], ID_TO_DTYPE[col_specs[i][0]]) for i in range(n_cols)]
    row_dt = build_row_struct_dtype(specs)
    if row_stride and row_stride != row_dt.itemsize:
        raise ValueError(f"Row stride mismatch: wire={row_stride} vs local={row_dt.itemsize}")

    struct_off = _align64(pos)
    struct_arr = np.frombuffer(mv, dtype=row_dt, count=n_rows, offset=struct_off)
    if copy:
        struct_arr = struct_arr.copy()

    cur_off = _align64(struct_off + n_rows * row_dt.itemsize)
    columns: Dict[str, np.ndarray] = {}
    dicts: Dict[str, List[str]] = {}
    valid_masks: Dict[str, np.ndarray] = {}
    col_dtypes: List[str] = []

    for idx, (dt_id, cf, _nlen, dict_len, _bl) in enumerate(col_specs):
        dt = ID_TO_DTYPE[dt_id]
        col_dtypes.append(dt)
        name = col_names[idx]
        columns[name] = struct_arr[name]
        if dt == "dict_str":
            if dict_len > 0:
                dlist, dbytes = _unpack_dict_table(mv, cur_off, dict_len)
                dicts[name] = dlist
                cur_off = _align64(cur_off + dbytes)
            else:
                dicts[name] = []
        if cf & COL_FLAG_VALIDITY:
            vm, vbytes = _unpack_validity(mv, cur_off, n_rows)
            if copy:
                vm = vm.copy()
            valid_masks[name] = vm
            cur_off = _align64(cur_off + vbytes)

    return WireBatch(
        schema_hash=sh,
        n_rows=n_rows,
        n_cols=n_cols,
        flags=flags,
        col_names=col_names,
        col_dtypes=col_dtypes,
        columns=columns,
        dicts=dicts,
        valid_masks=valid_masks,
        row_struct_array=struct_arr,
    )


def benchmark_wire(n_rows_list: Sequence[int] = (100_000, 1_000_000)) -> Dict[str, Any]:
    """Benchmark ACTOWIRE v1 vs JSON vs PyArrow IPC on 100K and 1M realistic OLAP rows."""
    import pyarrow as pa
    import pyarrow.ipc as ipc

    results: Dict[str, Any] = {}
    rng = np.random.default_rng(42)

    for n in n_rows_list:
        label = f"{n // 1000}K" if n < 1_000_000 else f"{n // 1_000_000}M"
        # 2 ints, 2 floats, 2 low/med cardinality strings
        c_i64 = rng.integers(0, 1_000_000, size=n, dtype=np.int64)
        c_i32 = rng.integers(-50_000, 50_000, size=n, dtype=np.int32)
        c_f1 = rng.uniform(0.0, 10000.0, size=n).astype(np.float64)
        c_f2 = rng.normal(100.0, 15.0, size=n).astype(np.float64)
        d_low = [f"region_{i}" for i in range(16)]
        c_s1_codes = rng.integers(0, len(d_low), size=n, dtype=np.uint32)
        d_med = [f"merchant_{i:04d}" for i in range(1024)]
        c_s2_codes = rng.integers(0, len(d_med), size=n, dtype=np.uint32)

        cols_data = {
            "id": c_i64,
            "qty": c_i32,
            "price": c_f1,
            "tax": c_f2,
            "region": c_s1_codes,
            "merchant": c_s2_codes,
        }
        specs = [
            ("id", "i64"),
            ("qty", "i32"),
            ("price", "f64"),
            ("tax", "f64"),
            ("region", "dict_str"),
            ("merchant", "dict_str"),
        ]
        dicts = {"region": d_low, "merchant": d_med}

        # 1. ACTOWIRE v1 (warm up once, then time)
        _ = encode_columnar(cols_data, specs, dicts=dicts)
        t0 = time.perf_counter()
        acw_bytes = encode_columnar(cols_data, specs, dicts=dicts)
        acw_enc_ms = (time.perf_counter() - t0) * 1000.0

        _ = decode_columnar(acw_bytes, copy=False)
        t0 = time.perf_counter()
        dec_zc = decode_columnar(acw_bytes, copy=False)
        acw_dec_zc_ms = (time.perf_counter() - t0) * 1000.0
        assert int(dec_zc.columns["id"][-1]) == int(c_i64[-1])

        t0 = time.perf_counter()
        _ = decode_columnar(acw_bytes, copy=True)
        acw_dec_copy_ms = (time.perf_counter() - t0) * 1000.0

        zc_gbps = (len(acw_bytes) / 1e9) / max(acw_dec_zc_ms / 1000.0, 1e-9)

        # 2. PyArrow IPC Stream (with dictionary-encoded strings for fair comparison)
        pa_s1 = pa.DictionaryArray.from_arrays(pa.array(c_s1_codes, type=pa.uint32()), pa.array(d_low))
        pa_s2 = pa.DictionaryArray.from_arrays(pa.array(c_s2_codes, type=pa.uint32()), pa.array(d_med))
        batch = pa.record_batch(
            [pa.array(c_i64), pa.array(c_i32), pa.array(c_f1), pa.array(c_f2), pa_s1, pa_s2],
            names=["id", "qty", "price", "tax", "region", "merchant"],
        )
        t0 = time.perf_counter()
        sink = pa.BufferOutputStream()
        with ipc.new_stream(sink, batch.schema) as writer:
            writer.write_batch(batch)
        arrow_bytes = sink.getvalue().to_pybytes()
        arrow_enc_ms = (time.perf_counter() - t0) * 1000.0

        t0 = time.perf_counter()
        with ipc.open_stream(arrow_bytes) as reader:
            _ = reader.read_all()
        arrow_dec_ms = (time.perf_counter() - t0) * 1000.0

        # 3. JSON (columnar JSON arrays with materialized strings)
        s1_arr = np.array(d_low, dtype=object)[c_s1_codes].tolist()
        s2_arr = np.array(d_med, dtype=object)[c_s2_codes].tolist()
        json_obj = {
            "id": c_i64.tolist(),
            "qty": c_i32.tolist(),
            "price": c_f1.tolist(),
            "tax": c_f2.tolist(),
            "region": s1_arr,
            "merchant": s2_arr,
        }
        t0 = time.perf_counter()
        json_str = json.dumps(json_obj)
        json_enc_ms = (time.perf_counter() - t0) * 1000.0
        json_bytes_len = len(json_str.encode("utf-8"))

        t0 = time.perf_counter()
        _ = json.loads(json_str)
        json_dec_ms = (time.perf_counter() - t0) * 1000.0

        results[label] = {
            "n_rows": n,
            "actowire_v1": {
                "bytes": len(acw_bytes),
                "encode_ms": round(acw_enc_ms, 3),
                "decode_zerocopy_ms": round(acw_dec_zc_ms, 4),
                "decode_copy_ms": round(acw_dec_copy_ms, 3),
                "zerocopy_gbps": round(zc_gbps, 2),
            },
            "pyarrow_ipc": {
                "bytes": len(arrow_bytes),
                "encode_ms": round(arrow_enc_ms, 3),
                "decode_ms": round(arrow_dec_ms, 3),
            },
            "json": {
                "bytes": json_bytes_len,
                "encode_ms": round(json_enc_ms, 3),
                "decode_ms": round(json_dec_ms, 3),
            },
            "vs_json_size_ratio": round(json_bytes_len / len(acw_bytes), 2),
            "vs_arrow_size_ratio": round(len(arrow_bytes) / len(acw_bytes), 4),
            "vs_json_decode_speedup": round(json_dec_ms / max(acw_dec_zc_ms, 1e-6), 1),
        }

    return results
