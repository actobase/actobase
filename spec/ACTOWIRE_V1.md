# ACTOWIRE v1 Binary Wire Protocol Specification

`ACTOWIRE v1` is Actobase's deterministic, little-endian, 64-byte-aligned binary framing protocol for columnar analytical batches and packed C11-aligned row-struct batches over HTTP/3 (QUIC, ALPN `h3`).

## Media Types

| Purpose | Content-Type |
|---|---|
| Columnar or row-struct ingest & result frames | `application/x-actowire` |
| SQL query request (UTF-8 SQL body or JSON envelope) | `application/x-actowire-query` |
| Schema registration JSON | `application/json` |

## Frame Layout (Little-Endian)

```text
+---------------------------------------------------------------+
| Header (32 bytes)                                             |
+---------------------------------------------------------------+
| Column Metadata Table (n_cols * 16 bytes)                     |
+---------------------------------------------------------------+
| Optional Column Names UTF-8 Table (if FLAG_HAS_COL_NAMES)     |
+---------------------------------------------------------------+
| Optional Binary QueryMeta (64 bytes, if FLAG_HAS_QUERY_META)  |
+---------------------------------------------------------------+
| Zero Padding to 64-byte alignment                             |
+---------------------------------------------------------------+
| 64-byte Aligned Columnar or Packed Row-Struct Payloads        |
+---------------------------------------------------------------+
```

### 1. Header (`<4sBBHQQII`, 32 bytes)

| Offset | Type | Field | Value / Description |
|---:|---|---|---|
| 0 | `char[4]` | `magic` | ASCII `"ACW1"` (`0x41 0x43 0x57 0x31`) |
| 4 | `uint8` | `version` | `1` |
| 5 | `uint8` | `flags` | Bitmask: `0x01` `ROW_STRUCT`, `0x02` `HAS_VALIDITY`, `0x04` `HAS_COL_NAMES`, `0x08` `HAS_QUERY_META` |
| 6 | `uint16` | `reserved` | `0` |
| 8 | `uint64` | `schema_hash_u64` | Deterministic 64-bit schema/table layout hash |
| 16 | `uint64` | `n_rows` | Row count |
| 24 | `uint32` | `n_cols` | Column count |
| 28 | `uint32` | `meta_len_u32` | `0` or `64` (bytes of optional `QueryMeta`) |

### 2. Column Metadata Entry (`<BBHIQ`, 16 bytes per column)

| Offset | Type | Field | Description |
|---:|---|---|---|
| 0 | `uint8` | `dtype_u8` | Type tag (see table below) |
| 1 | `uint8` | `col_flags_u8` | `0x01` = validity bitmap present |
| 2 | `uint16` | `name_len_u16` | UTF-8 length of column name (`0` when `FLAG_HAS_COL_NAMES` unset) |
| 4 | `uint32` | `dict_len_u32` | Dictionary cardinality (`>0` for `dict_str`) |
| 8 | `uint64` | `byte_len_u64` | Payload byte length of column buffer (or field offset/width metadata in row-struct mode) |

### 3. Type Tags (`dtype_u8`)

| ID | Name | Wire Element Type | Width (bytes) |
|---:|---|---|---:|
| `0` | `i32` | `int32_t` | 4 |
| `1` | `i64` | `int64_t` | 8 |
| `2` | `u32` | `uint32_t` | 4 |
| `3` | `u64` | `uint64_t` | 8 |
| `4` | `f64` | `double` (IEEE 754) | 8 |
| `5` | `bool` | `uint8_t` (`0` / `1`) | 1 |
| `6` | `date32` | `int32_t` (days since epoch) | 4 |
| `7` | `dict_str` | `uint32_t` dictionary code + trailing dictionary table | 4 |
| `8` | `rel` | `uint32_t` target row ID | 4 |
| `9` | `bitcol` | `uint64_t` packed 64-bit word | 8 |

### 4. Optional `QueryMeta` (`<QQdqdddBB6x`, 64 bytes)

Attached to `/v1/query` responses when `FLAG_HAS_QUERY_META` (`0x08`) is set:
`total_groups (u64)`, `result_n_rows (u64)`, `checksum_f64 (f64)`, `checksum_i64 (i64)`, `exec_ms (f64)`, `wall_ms (f64)`, `compile_ms (f64)`, `cache_hit (u8)`, `status (u8)`, `pad (6 bytes)`.

### 5. Payloads

- **Columnar Mode (`FLAG_ROW_STRUCT == 0`):** Each column payload begins on a 64-byte boundary so clients can construct zero-copy typed views (`numpy.frombuffer`, `DataView`/`TypedArray`, or C11 pointers) directly over the received buffer.
  - For `dict_str` (`dict_len > 0`): followed on an 8-byte boundary by `uint32_t offsets[dict_len + 1]` and raw concatenated UTF-8 bytes, then padded to 64 bytes.
  - When `col_flags_u8 & 0x01`: followed by a bit-packed LSB-first validity bitmap of `ceil(n_rows / 8)` bytes, padded to 64 bytes.
- **Row-Struct Mode (`FLAG_ROW_STRUCT == 1`):** Single 64-byte-aligned C11-aligned packed row-struct buffer (`n_rows * row_stride` bytes), followed by any trailing dictionary tables and validity bitmaps.
