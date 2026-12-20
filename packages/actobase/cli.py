"""Actobase CLI & Agent AX/DX API.

CLI composing the Actobase Control Plane client (1-command signup, project
management, key rotation, dual HTTP 402 x402+Stripe billing), LocalDevShim,
typed bindings generator, ACTOWIRE v1 binary framing, and HTTP/3 (ALPN "h3")
cloud queries.

Usage:
  actobase signup [--instant | --email EMAIL] [--plan free|starter|growth|scale|dedicated] [--save] [--json]
  acto project <create|list|bootstrap|delete> [options] [--json]
  acto key rotate [--save] [--json]
  acto billing <upgrade|portal|query> [options] [--json]
  acto init <dir> [--name <SchemaName>] [--json]
  acto codegen --schema <schema.json> --out <dir> [--json]
  acto local-run --schema <schema.json> --data <csv|json> --sql <query> [--json]
  acto cloud-query --schema <schema.json> --data <json> --sql <query> [--json]
  acto agent-manifest [--format full|mcp|openapi] [--out <file>]
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
from pathlib import Path
from typing import TYPE_CHECKING, Any, Dict, List, Mapping, Optional, Sequence, Tuple

if TYPE_CHECKING:
    import numpy as np
    from .schema import Column, Schema, Table

CLI_DIR = Path(__file__).resolve().parent

from .client import (
    ActoClientError,
    ActoCloudClient,
    ActoControlClient,
    AuthRequiredError,
    DEFAULT_API_URL,
    PaymentRequiredError,
    load_credentials,
    resolve_config_dir,
    resolve_credentials_path,
    save_credentials,
)

CLI_VERSION = "2.0.0"
MANIFEST_PATH = CLI_DIR / "agent_manifest.json"

_VALID_TARGETS = ("python", "typescript", "c")
_TARGET_EXT = {"python": ".py", "typescript": ".ts", "c": ".h"}
_LEGACY_C_TARGET = "c" + "11"

_STARTER_QUERY = (
    "SELECT tier, SUM(amount) AS total_amount "
    "FROM Ledger "
    "WHERE amount > 0 "
    "GROUP BY tier "
    "ORDER BY total_amount DESC "
    "LIMIT 5"
)

_STARTER_ROWS: List[Dict[str, Any]] = [
    {"id": 1, "tier": 1, "region": "us-east", "amount": 1200, "score": 91.5},
    {"id": 2, "tier": 2, "region": "us-west", "amount": 3400, "score": 88.25},
    {"id": 3, "tier": 1, "region": "eu-west", "amount": -250, "score": 45.0},
    {"id": 4, "tier": 3, "region": "us-east", "amount": 5100, "score": 96.75},
    {"id": 5, "tier": 2, "region": "ap-south", "amount": 1800, "score": 79.5},
    {"id": 6, "tier": 4, "region": "eu-west", "amount": 950, "score": 82.0},
    {"id": 7, "tier": 3, "region": "us-west", "amount": 2700, "score": 93.25},
    {"id": 8, "tier": 1, "region": "us-east", "amount": 4100, "score": 90.0},
    {"id": 9, "tier": 2, "region": "eu-west", "amount": -400, "score": 38.5},
    {"id": 10, "tier": 4, "region": "ap-south", "amount": 2250, "score": 85.5},
    {"id": 11, "tier": 3, "region": "us-east", "amount": 1900, "score": 94.0},
    {"id": 12, "tier": 2, "region": "us-west", "amount": 3100, "score": 87.75},
]


class ActoCliError(RuntimeError):
    """Structured CLI error with machine-readable error code and recovery hint."""

    def __init__(self, message: str, *, code: str = "CLI_ERROR", hint: str = "", exit_code: int = 1) -> None:
        super().__init__(message)
        self.code = code
        self.hint = hint
        self.exit_code = exit_code


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9]+", "_", name).strip("_").lower()
    return slug or "actobase"


def _starter_schema_dict(schema_name: str) -> Dict[str, Any]:
    return {
        "name": schema_name,
        "tables": [
            {
                "name": "Ledger",
                "pk": "id",
                "layout": "columnar",
                "columns": [
                    {"name": "id", "dtype": "u64"},
                    {"name": "tier", "dtype": "u32", "card_hint": 8},
                    {"name": "region", "dtype": "dict_str", "card_hint": 4},
                    {"name": "amount", "dtype": "i64"},
                    {"name": "score", "dtype": "f64"},
                ],
                "indices": [],
            }
        ],
    }


def _resolve_sql(sql: Optional[str], sql_file: Optional[str]) -> str:
    if sql_file:
        p = Path(sql_file)
        if not p.is_file():
            raise ActoCliError(f"SQL file not found: {p}", code="SQL_FILE_NOT_FOUND")
        text = p.read_text(encoding="utf-8").strip()
    elif sql:
        if sql.startswith("@"):
            p = Path(sql[1:])
            if not p.is_file():
                raise ActoCliError(f"SQL file not found: {p}", code="SQL_FILE_NOT_FOUND")
            text = p.read_text(encoding="utf-8").strip()
        else:
            text = sql.strip()
    else:
        raise ActoCliError(
            "Missing SQL query; provide --sql <query> or --sql-file <path>.",
            code="MISSING_SQL",
            hint="Example: --sql \"SELECT COUNT(*) FROM Ledger\"",
        )
    if not text:
        raise ActoCliError("SQL query is empty.", code="EMPTY_SQL")
    return text


def _infer_table_from_sql(schema: Schema, sql_str: str) -> Optional[Table]:
    m = re.search(r"\bFROM\s+([A-Za-z_][A-Za-z0-9_]*)", sql_str, flags=re.IGNORECASE)
    if not m:
        return None
    try:
        return schema.get_table(m.group(1))
    except KeyError:
        return None


def _parse_bool(val: Any) -> int:
    if isinstance(val, bool):
        return 1 if val else 0
    if isinstance(val, int) or type(val).__module__.startswith("numpy"):
        return 1 if int(val) != 0 else 0
    s = str(val).strip().lower()
    if s in ("1", "true", "t", "yes", "y"):
        return 1
    if s in ("0", "false", "f", "no", "n", ""):
        return 0
    raise ActoCliError(f"Invalid boolean value: {val!r}", code="INVALID_DATA")


def _coerce_column(
    col: Column,
    raw_vals: Sequence[Any],
    *,
    is_csv: bool,
    explicit_dict: Optional[Sequence[str]] = None,
) -> Tuple[np.ndarray, Optional[List[str]], Optional[np.ndarray]]:
    import numpy as np
    from .wire import DTYPE_TO_NP

    n = len(raw_vals)
    np_dt = DTYPE_TO_NP.get(col.dtype)
    if np_dt is None:
        raise ActoCliError(f"Unsupported column dtype {col.dtype!r} on column {col.name!r}", code="UNSUPPORTED_DTYPE")

    valid_mask: Optional[np.ndarray] = None
    has_null = False
    if col.nullable:
        null_flags = [v is None or (is_csv and isinstance(v, str) and v.strip() == "") for v in raw_vals]
        if any(null_flags):
            has_null = True
            valid_mask = np.asarray([0 if is_n else 1 for is_n in null_flags], dtype=np.uint8)

    if col.dtype == "dict_str":
        if explicit_dict is not None and (
            n == 0 or all(v is None or isinstance(v, (int, np.integer)) for v in raw_vals)
        ):
            dlist = [str(s) for s in explicit_dict]
            codes = np.asarray([0 if v is None else int(v) for v in raw_vals], dtype=np.uint32)
            return codes, dlist, valid_mask
        str_vals = ["" if (v is None or (is_csv and str(v).strip() == "" and has_null)) else str(v) for v in raw_vals]
        if explicit_dict is not None:
            dlist = [str(s) for s in explicit_dict]
            dmap = {s: idx for idx, s in enumerate(dlist)}
            for sv in str_vals:
                if sv not in dmap:
                    dmap[sv] = len(dlist)
                    dlist.append(sv)
        else:
            dlist = sorted(set(str_vals)) if n > 0 else []
            dmap = {s: idx for idx, s in enumerate(dlist)}
        codes = np.asarray([dmap[sv] for sv in str_vals], dtype=np.uint32)
        return codes, dlist, valid_mask

    if col.dtype == "f64":
        vals_f = [0.0 if (v is None or (is_csv and str(v).strip() == "")) else float(v) for v in raw_vals]
        return np.asarray(vals_f, dtype=np.float64), None, valid_mask

    if col.dtype == "bool":
        vals_b = [0 if v is None else _parse_bool(v) for v in raw_vals]
        return np.asarray(vals_b, dtype=np.uint8), None, valid_mask

    # Integer-like dtypes (i32, i64, u32, u64, date32, rel)
    vals_i = [0 if (v is None or (is_csv and str(v).strip() == "")) else int(v) for v in raw_vals]
    return np.asarray(vals_i, dtype=np_dt), None, valid_mask


def load_table_data(
    schema: Schema,
    data_path: str | Path,
    *,
    table_name: Optional[str] = None,
    sql_str: Optional[str] = None,
) -> Tuple[Table, Dict[str, np.ndarray], Dict[str, List[str]], Dict[str, np.ndarray], int, str]:
    """Load CSV or JSON rows/columns into typed NumPy arrays matching `schema`.

    Returns: (table, columns, dicts, valid_masks, n_rows, data_format)
    """
    p = Path(data_path)
    if not p.is_file():
        raise ActoCliError(f"Data file not found: {p}", code="DATA_FILE_NOT_FOUND")

    ext = p.suffix.lower()
    if ext == ".csv":
        import csv

        data_format = "csv"
        tbl = _select_table(schema, table_name, sql_str, payload_table=None)
        with p.open("r", encoding="utf-8", newline="") as fh:
            reader = csv.DictReader(fh)
            if reader.fieldnames is None:
                raise ActoCliError(f"CSV file has no header row: {p}", code="INVALID_CSV")
            rows = list(reader)
        raw_cols: Dict[str, List[Any]] = {c.name: [] for c in tbl.columns}
        for row in rows:
            for c in tbl.columns:
                if c.name not in row:
                    raise ActoCliError(
                        f"Missing required column {c.name!r} in CSV {p}",
                        code="MISSING_COLUMN",
                        hint=f"Expected columns: {[col.name for col in tbl.columns]}",
                    )
                raw_cols[c.name].append(row[c.name])
        explicit_dicts: Dict[str, Sequence[str]] = {}
        is_csv = True
    elif ext == ".json":
        data_format = "json"
        try:
            payload = json.loads(p.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise ActoCliError(f"Invalid JSON in {p}: {exc}", code="INVALID_JSON") from exc

        payload_table: Optional[str] = None
        explicit_dicts = {}
        raw_cols = {}
        if isinstance(payload, list):
            tbl = _select_table(schema, table_name, sql_str, payload_table=None)
            raw_cols = _rows_to_raw_columns(tbl, payload, p)
        elif isinstance(payload, dict):
            if "table" in payload and isinstance(payload["table"], str):
                payload_table = payload["table"]
            if "dicts" in payload and isinstance(payload["dicts"], dict):
                explicit_dicts = payload["dicts"]

            if "columns" in payload and isinstance(payload["columns"], dict):
                tbl = _select_table(schema, table_name, sql_str, payload_table=payload_table)
                raw_cols = _extract_columnar_dict(tbl, payload["columns"], p)
            elif "rows" in payload and isinstance(payload["rows"], list):
                tbl = _select_table(schema, table_name, sql_str, payload_table=payload_table)
                raw_cols = _rows_to_raw_columns(tbl, payload["rows"], p)
            elif "tables" in payload and isinstance(payload["tables"], dict):
                tbl = _select_table(schema, table_name, sql_str, payload_table=payload_table)
                t_entry = _lookup_ci(payload["tables"], tbl.name)
                if t_entry is None:
                    raise ActoCliError(f"Table {tbl.name!r} not found in JSON 'tables' map", code="MISSING_TABLE_DATA")
                raw_cols = _extract_table_entry(tbl, t_entry, explicit_dicts, p)
            else:
                tbl = _select_table(schema, table_name, sql_str, payload_table=payload_table)
                t_entry = _lookup_ci(payload, tbl.name)
                if t_entry is not None and isinstance(t_entry, (list, dict)):
                    raw_cols = _extract_table_entry(tbl, t_entry, explicit_dicts, p)
                else:
                    # Treat top-level dict as columnar mapping {col_name: [...]}
                    raw_cols = _extract_columnar_dict(tbl, payload, p)
        else:
            raise ActoCliError(
                f"Unsupported JSON root type {type(payload).__name__}; expected list of rows or columnar object.",
                code="INVALID_JSON_SHAPE",
            )
        is_csv = False
    else:
        raise ActoCliError(
            f"Unsupported data file extension {ext!r}; use .csv or .json.",
            code="UNSUPPORTED_DATA_FORMAT",
        )

    columns: Dict[str, np.ndarray] = {}
    dicts: Dict[str, List[str]] = {}
    valid_masks: Dict[str, np.ndarray] = {}
    n_rows: Optional[int] = None
    for col in tbl.columns:
        vals = raw_cols[col.name]
        if n_rows is None:
            n_rows = len(vals)
        elif len(vals) != n_rows:
            raise ActoCliError(
                f"Column {col.name!r} has length {len(vals)}, expected {n_rows}.",
                code="COLUMN_LENGTH_MISMATCH",
            )
        arr, dlist, vmask = _coerce_column(
            col,
            vals,
            is_csv=is_csv,
            explicit_dict=explicit_dicts.get(col.name),
        )
        columns[col.name] = arr
        if dlist is not None:
            dicts[col.name] = dlist
        if vmask is not None:
            valid_masks[col.name] = vmask

    return tbl, columns, dicts, valid_masks, (n_rows or 0), data_format


def _lookup_ci(mapping: Mapping[str, Any], key: str) -> Any:
    if key in mapping:
        return mapping[key]
    low = key.lower()
    for k, v in mapping.items():
        if k.lower() == low:
            return v
    return None


def _select_table(
    schema: Schema,
    explicit_table: Optional[str],
    sql_str: Optional[str],
    *,
    payload_table: Optional[str],
) -> Table:
    if explicit_table:
        try:
            return schema.get_table(explicit_table)
        except KeyError as exc:
            raise ActoCliError(
                f"Unknown table {explicit_table!r} in schema {schema.name!r}.",
                code="UNKNOWN_TABLE",
                hint=f"Available tables: {[t.name for t in schema.tables]}",
            ) from exc
    if payload_table:
        try:
            return schema.get_table(payload_table)
        except KeyError as exc:
            raise ActoCliError(f"Unknown table {payload_table!r} in schema {schema.name!r}.", code="UNKNOWN_TABLE") from exc
    if sql_str:
        inferred = _infer_table_from_sql(schema, sql_str)
        if inferred is not None:
            return inferred
    if not schema.tables:
        raise ActoCliError(f"Schema {schema.name!r} defines no tables.", code="EMPTY_SCHEMA")
    return schema.tables[0]


def _rows_to_raw_columns(tbl: Table, rows: Sequence[Any], src: Path) -> Dict[str, List[Any]]:
    raw_cols: Dict[str, List[Any]] = {c.name: [] for c in tbl.columns}
    for idx, row in enumerate(rows):
        if not isinstance(row, dict):
            raise ActoCliError(f"Row {idx} in {src} must be a JSON object.", code="INVALID_ROW")
        for c in tbl.columns:
            if c.name not in row:
                if c.nullable:
                    raw_cols[c.name].append(None)
                else:
                    raise ActoCliError(
                        f"Missing required column {c.name!r} in row {idx} of {src}.",
                        code="MISSING_COLUMN",
                    )
            else:
                raw_cols[c.name].append(row[c.name])
    return raw_cols


def _extract_columnar_dict(tbl: Table, col_map: Mapping[str, Any], src: Path) -> Dict[str, List[Any]]:
    raw_cols: Dict[str, List[Any]] = {}
    for c in tbl.columns:
        if c.name not in col_map:
            raise ActoCliError(
                f"Missing required column {c.name!r} in columnar JSON {src}.",
                code="MISSING_COLUMN",
            )
        vals = col_map[c.name]
        if not isinstance(vals, list):
            raise ActoCliError(f"Column {c.name!r} in {src} must be a JSON array.", code="INVALID_COLUMN_DATA")
        raw_cols[c.name] = vals
    return raw_cols


def _extract_table_entry(
    tbl: Table,
    entry: Any,
    explicit_dicts: Dict[str, Sequence[str]],
    src: Path,
) -> Dict[str, List[Any]]:
    if isinstance(entry, list):
        return _rows_to_raw_columns(tbl, entry, src)
    if isinstance(entry, dict):
        if "dicts" in entry and isinstance(entry["dicts"], dict):
            explicit_dicts.update(entry["dicts"])
        if "columns" in entry and isinstance(entry["columns"], dict):
            return _extract_columnar_dict(tbl, entry["columns"], src)
        if "rows" in entry and isinstance(entry["rows"], list):
            return _rows_to_raw_columns(tbl, entry["rows"], src)
        return _extract_columnar_dict(tbl, entry, src)
    raise ActoCliError(f"Unsupported table payload for {tbl.name!r} in {src}.", code="INVALID_JSON_SHAPE")


def _infer_select_columns(sql_str: str) -> List[str]:
    from .local_shim import _parse_select_items

    s = " ".join(sql_str.strip().split()).rstrip(";")
    m = re.search(r"\bSELECT\b(.+?)\bFROM\b", s, flags=re.IGNORECASE)
    if not m:
        return []
    items = _parse_select_items(m.group(1).strip())
    labels: List[str] = []
    for idx, (op, cname, alias) in enumerate(items):
        if alias != f"c{idx}":
            labels.append(alias)
        elif op == "count_star":
            labels.append("COUNT(*)")
        elif op == "col":
            labels.append(cname or alias)
        else:
            labels.append(f"{op.upper()}({cname})")
    return labels


def _format_cell(val: Any) -> str:
    if isinstance(val, float):
        if val.is_integer() and abs(val) < 1e15:
            return f"{val:.1f}"
        return f"{val:.4f}".rstrip("0").rstrip(".")
    return str(val)


def format_ascii_table(headers: Sequence[str], rows: Sequence[Sequence[Any]]) -> str:
    """Format rows into a clean compact ASCII table."""
    if not rows:
        return "(no materialized rows)"
    n_cols = len(rows[0])
    hdrs = list(headers[:n_cols]) if len(headers) >= n_cols else [f"c{i}" for i in range(n_cols)]
    str_rows = [[_format_cell(cell) for cell in row] for row in rows]
    widths = [max(len(hdrs[c]), *(len(r[c]) for r in str_rows)) for c in range(n_cols)]
    right_align = [all(isinstance(r[c], (int, float)) for r in rows) for c in range(n_cols)]

    def _fmt_row(cells: Sequence[str], align_right: Sequence[bool]) -> str:
        parts = [
            cell.rjust(widths[i]) if align_right[i] else cell.ljust(widths[i])
            for i, cell in enumerate(cells)
        ]
        return " | ".join(parts)

    lines = [
        _fmt_row(hdrs, [False] * n_cols),
        "-+-".join("-" * w for w in widths),
    ]
    for sr in str_rows:
        lines.append(_fmt_row(sr, right_align))
    return "\n".join(lines)


def _compare_rows(
    cloud_rows: Optional[List[List[Any]]],
    shim_rows: Optional[List[List[Any]]],
) -> Optional[bool]:
    if cloud_rows is None and shim_rows is None:
        return True
    if cloud_rows is not None and shim_rows is None:
        return False
    if cloud_rows is None and shim_rows is not None:
        return None
    assert cloud_rows is not None and shim_rows is not None
    if len(cloud_rows) != len(shim_rows):
        return False
    for ra, rb in zip(cloud_rows, shim_rows):
        if len(ra) != len(rb):
            return False
        for va, vb in zip(ra, rb):
            if isinstance(va, int) and not isinstance(va, bool) and isinstance(vb, int) and not isinstance(vb, bool):
                if va != vb:
                    return False
            else:
                fa, fb = float(va), float(vb)
                if abs(fa - fb) > 1e-6 * max(1.0, abs(fb)):
                    return False
    return True


# ---------------------------------------------------------------------------
# Programmatic API (shared by CLI subcommands and Python agents)
# ---------------------------------------------------------------------------


def init_project(target_dir: str | Path, *, schema_name: str = "ActoStarter", force: bool = False) -> Dict[str, Any]:
    """Scaffold `acto.schema.json`, `starter_query.sql`, `acto.bindings.json`, and sample data."""
    out_dir = Path(target_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    schema_path = out_dir / "acto.schema.json"
    query_path = out_dir / "starter_query.sql"
    bindings_cfg_path = out_dir / "acto.bindings.json"
    sample_json_path = out_dir / "sample_data.json"
    sample_csv_path = out_dir / "sample_data.csv"

    target_files = [schema_path, query_path, bindings_cfg_path, sample_json_path, sample_csv_path]
    existing = [str(p.name) for p in target_files if p.exists()]
    if existing and not force:
        raise ActoCliError(
            f"Target directory already contains scaffold files: {', '.join(existing)}",
            code="FILES_EXIST",
            hint="Pass --force to overwrite existing scaffold files.",
        )

    schema_dict = _starter_schema_dict(schema_name)
    schema_path.write_text(json.dumps(schema_dict, indent=2) + "\n", encoding="utf-8")
    query_path.write_text(_STARTER_QUERY + ";\n", encoding="utf-8")

    bindings_cfg = {
        "schema": "acto.schema.json",
        "out_dir": "generated",
        "targets": list(_VALID_TARGETS),
        "wire_protocol": "ACTOWIRE v1",
        "default_query": "starter_query.sql",
        "sample_data": {
            "json": "sample_data.json",
            "csv": "sample_data.csv",
        },
    }
    bindings_cfg_path.write_text(json.dumps(bindings_cfg, indent=2) + "\n", encoding="utf-8")
    sample_json_path.write_text(json.dumps(_STARTER_ROWS, indent=2) + "\n", encoding="utf-8")

    import csv

    fieldnames = ["id", "tier", "region", "amount", "score"]
    with sample_csv_path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(_STARTER_ROWS)

    return {
        "status": "ok",
        "project_dir": str(out_dir),
        "schema_name": schema_name,
        "files": {
            "schema": str(schema_path),
            "starter_query": str(query_path),
            "bindings_config": str(bindings_cfg_path),
            "sample_json": str(sample_json_path),
            "sample_csv": str(sample_csv_path),
        },
        "next_commands": [
            f"acto codegen --schema {schema_path} --out {out_dir / 'generated'} --json",
            f"acto local-run --schema {schema_path} --data {sample_csv_path} --sql @{query_path} --json",
            f"acto cloud-query --schema {schema_path} --data {sample_json_path} --sql @{query_path} --json",
        ],
    }


def run_codegen(
    schema_path: str | Path,
    out_dir: str | Path,
    *,
    targets: Sequence[str] = _VALID_TARGETS,
) -> Dict[str, Any]:
    """Generate public Python, TypeScript, and C typed bindings via `actobase.bindings_gen`."""
    sp = Path(schema_path)
    if not sp.is_file():
        raise ActoCliError(f"Schema file not found: {sp}", code="SCHEMA_NOT_FOUND")

    normalized_targets: List[str] = []
    for raw_t in targets:
        t = raw_t.strip().lower()
        if not t:
            continue
        if t == _LEGACY_C_TARGET:
            t = "c"
        if t not in normalized_targets:
            normalized_targets.append(t)
    invalid = [t for t in normalized_targets if t not in _VALID_TARGETS]
    if invalid:
        raise ActoCliError(
            f"Unsupported codegen target(s): {', '.join(invalid)}",
            code="INVALID_TARGET",
            hint=f"Valid targets: {', '.join(_VALID_TARGETS)}",
        )
    if not normalized_targets:
        normalized_targets = list(_VALID_TARGETS)

    from .bindings_gen import generate_all_bindings
    from .schema import Schema

    schema = Schema.from_json_file(sp)
    all_sdks = generate_all_bindings(schema)

    out_path = Path(out_dir).resolve()
    out_path.mkdir(parents=True, exist_ok=True)
    slug = _slugify(schema.name)

    emitted: Dict[str, Dict[str, Any]] = {}
    for lang in normalized_targets:
        code = all_sdks[lang]
        fname = f"{slug}_client{_TARGET_EXT[lang]}"
        fpath = out_path / fname
        fpath.write_text(code, encoding="utf-8")
        emitted[lang] = {
            "path": str(fpath),
            "filename": fname,
            "loc": len(code.splitlines()),
            "bytes": len(code.encode("utf-8")),
        }

    from .wire import schema_hash

    table_hashes = {tbl.name: f"0x{schema_hash(tbl):016x}" for tbl in schema.tables}
    manifest = {
        "status": "ok",
        "schema": schema.name,
        "schema_path": str(sp.resolve()),
        "out_dir": str(out_path),
        "wire_protocol": "ACTOWIRE v1",
        "tables": [t.name for t in schema.tables],
        "table_hashes": table_hashes,
        "files": emitted,
    }
    manifest_path = out_path / "codegen_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    manifest["manifest_path"] = str(manifest_path)
    return manifest


def run_local(
    schema_path: str | Path,
    data_path: str | Path,
    sql_str: str,
    *,
    table_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Execute SQL locally on `LocalDevShim` with identical query semantics to Actobase Cloud."""
    sp = Path(schema_path)
    if not sp.is_file():
        raise ActoCliError(f"Schema file not found: {sp}", code="SCHEMA_NOT_FOUND")

    from .schema import Schema

    schema = Schema.from_json_file(sp)
    tbl, columns, dicts, valid_masks, n_rows, data_format = load_table_data(
        schema,
        data_path,
        table_name=table_name,
        sql_str=sql_str,
    )

    from .local_shim import LocalDevShim

    shim = LocalDevShim()
    shim.create_schema(schema)
    shim.ingest_columns(
        tbl.name,
        columns,
        dicts=dicts or None,
        valid_masks=valid_masks or None,
    )
    res = shim.query(sql_str)
    col_labels = _infer_select_columns(sql_str)

    result_obj: Dict[str, Any] = {
        "n_rows": int(res["n_rows"]),
        "total_groups": int(res["total_groups"]),
        "checksum_i64": int(res["checksum_i64"]),
        "checksum_f64": float(res["checksum_f64"]),
        "exec_ms": round(float(res["exec_ms"]), 4),
        "wall_ms": round(float(res["wall_ms"]), 4),
        "wire_bytes": len(res.get("wire_frame", b"")),
        "columns": col_labels,
    }
    if "rows" in res:
        result_obj["rows"] = res["rows"]

    return {
        "status": "ok",
        "mode": "local_shim",
        "schema": schema.name,
        "table": tbl.name,
        "data_format": data_format,
        "ingested_rows": n_rows,
        "sql": sql_str,
        "result": result_obj,
    }


def run_cloud_query(
    schema_path: str | Path,
    data_path: str | Path,
    sql_str: str,
    *,
    endpoint: str = "https://api.actobase.com",
    api_key: Optional[str] = None,
    transport: str = "auto",
    table_name: Optional[str] = None,
    verify_local_parity: bool = False,
    insecure: bool = False,
) -> Dict[str, Any]:
    """Push schema + ACTOWIRE v1 batch and execute SQL against a remote Actobase Cloud HTTP/3 endpoint."""
    sp = Path(schema_path)
    if not sp.is_file():
        raise ActoCliError(f"Schema file not found: {sp}", code="SCHEMA_NOT_FOUND")

    from .schema import Schema

    schema = Schema.from_json_file(sp)
    tbl, columns, dicts, valid_masks, n_rows, data_format = load_table_data(
        schema,
        data_path,
        table_name=table_name,
        sql_str=sql_str,
    )
    from .wire import encode_columnar

    wire_frame = encode_columnar(
        columns,
        tbl,
        dicts=dicts or None,
        valid_masks=valid_masks or None,
        include_col_names=True,
    )

    client = ActoCloudClient(
        endpoint=endpoint,
        api_key=api_key,
        transport=transport,
        insecure=insecure,
    )
    ping_res = client.ping()
    client.create_schema(schema)
    ingest_res = client.ingest_wire(tbl.name, wire_frame)
    cloud_res = client.query(sql_str)

    out: Dict[str, Any] = {
        "status": "ok",
        "mode": "cloud_query",
        "endpoint": endpoint,
        "transport": {
            "protocol": cloud_res.get("protocol", ping_res.get("client_protocol", "h3")),
            "wire_protocol": "ACTOWIRE v1",
            "ingest_wire_bytes": len(wire_frame),
            "query_wire_bytes": int(cloud_res.get("wire_bytes", 0)),
        },
        "schema": schema.name,
        "table": tbl.name,
        "data_format": data_format,
        "ingested_rows": int(ingest_res.get("n_rows", n_rows)),
        "sql": sql_str,
        "cloud_result": {
            "n_rows": int(cloud_res["n_rows"]),
            "total_groups": int(cloud_res["total_groups"]),
            "checksum_i64": int(cloud_res["checksum_i64"]),
            "checksum_f64": float(cloud_res["checksum_f64"]),
            "exec_ms": round(float(cloud_res["exec_ms"]), 4),
            "wall_ms": round(float(cloud_res["wall_ms"]), 4),
            "compile_ms": round(float(cloud_res.get("compile_ms", 0.0)), 4),
            "cache_hit": bool(cloud_res.get("cache_hit", False)),
            "columns": _infer_select_columns(sql_str),
        },
    }

    if verify_local_parity:
        from .local_shim import LocalDevShim

        shim = LocalDevShim()
        shim.create_schema(schema)
        shim.ingest_wire(tbl.name, wire_frame)
        shim_res = shim.query(sql_str)
        f64_diff = abs(float(cloud_res["checksum_f64"]) - float(shim_res["checksum_f64"]))
        f64_tol = 1e-6 * max(1.0, abs(float(shim_res["checksum_f64"])))
        passed = (
            int(cloud_res["n_rows"]) == int(shim_res["n_rows"])
            and int(cloud_res["total_groups"]) == int(shim_res["total_groups"])
            and int(cloud_res["checksum_i64"]) == int(shim_res["checksum_i64"])
            and f64_diff <= f64_tol
        )
        out["parity"] = {
            "passed": passed,
            "checksum_f64_abs_diff": f64_diff,
        }
        if not passed:
            out["status"] = "parity_mismatch"

    return out

def load_agent_manifest(*, fmt: str = "full") -> Dict[str, Any]:
    """Load the Actobase Agent AX/DX manifest (`agent_manifest.json`)."""
    if not MANIFEST_PATH.is_file():
        raise ActoCliError(f"Agent manifest not found at {MANIFEST_PATH}", code="MANIFEST_NOT_FOUND")
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    if fmt == "full":
        return manifest
    if fmt == "mcp":
        return {
            "name": manifest["name"],
            "version": manifest["version"],
            "cli_entrypoint": manifest["cli_entrypoint"],
            "wire_protocol": manifest["wire_protocol"],
            "mcp_tools": manifest["mcp_tools"],
        }
    if fmt == "openapi":
        return manifest["openapi"]
    raise ActoCliError(f"Unsupported manifest format: {fmt!r}", code="INVALID_FORMAT", hint="Use full, mcp, or openapi.")


def _resolve_optional_sql(sql: Optional[str]) -> Optional[str]:
    if sql is None:
        return None
    if sql.startswith("@"):
        p = Path(sql[1:])
        if not p.is_file():
            raise ActoCliError(f"SQL file not found: {p}", code="SQL_FILE_NOT_FOUND")
        text = p.read_text(encoding="utf-8").strip()
    else:
        text = sql.strip()
    return text or None


def _resolve_optional_json_dict(raw: Optional[str], *, label: str) -> Optional[Dict[str, Any]]:
    if raw is None:
        return None
    text = raw.strip()
    if not text:
        return None
    if text.startswith("{"):
        try:
            parsed = json.loads(text)
        except json.JSONDecodeError as exc:
            raise ActoCliError(f"Invalid JSON for {label}: {exc}", code="INVALID_JSON") from exc
    else:
        p = Path(text)
        if not p.is_file():
            raise ActoCliError(f"{label} file not found: {p}", code="FILE_NOT_FOUND")
        try:
            parsed = json.loads(p.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise ActoCliError(f"Invalid JSON in {p}: {exc}", code="INVALID_JSON") from exc
    if not isinstance(parsed, dict):
        raise ActoCliError(f"{label} must decode to a JSON object.", code="INVALID_JSON_SHAPE")
    return parsed


def _make_control_client(
    args: argparse.Namespace,
    *,
    auto_load_credentials: bool = True,
) -> ActoControlClient:
    return ActoControlClient(
        api_url=getattr(args, "api_url", None),
        api_key=getattr(args, "api_key", None),
        config_path=getattr(args, "config_path", None),
        auto_load_credentials=auto_load_credentials,
        insecure=bool(getattr(args, "insecure", False)),
    )


def _sanitize_ident(raw: str, fallback: str = "data") -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_]+", "_", raw.strip()).strip("_")
    if not cleaned:
        cleaned = fallback
    if cleaned[0].isdigit():
        cleaned = f"t_{cleaned}"
    return cleaned[:128]


def _dedupe_column_names(raw_cols: Sequence[str]) -> List[str]:
    col_names: List[str] = []
    seen: set[str] = set()
    for raw_c in raw_cols:
        base = _sanitize_ident(raw_c, fallback="col")
        cand = base
        suffix = 1
        while cand.lower() in seen:
            cand = f"{base}_{suffix}"
            suffix += 1
        seen.add(cand.lower())
        col_names.append(cand)
    return col_names


def _is_readonly_select(sql_str: str) -> bool:
    s = sql_str.strip()
    while s:
        if s.startswith("--"):
            nl = s.find("\n")
            s = "" if nl == -1 else s[nl + 1 :].lstrip()
        elif s.startswith("/*"):
            end = s.find("*/")
            if end == -1:
                return False
            s = s[end + 2 :].lstrip()
        else:
            break
    if not s:
        return False
    in_sq = False
    in_dq = False
    i = 0
    semi_pos: List[int] = []
    while i < len(s):
        ch = s[i]
        if ch == "'" and not in_dq:
            if in_sq and i + 1 < len(s) and s[i + 1] == "'":
                i += 2
                continue
            in_sq = not in_sq
        elif ch == '"' and not in_sq:
            in_dq = not in_dq
        elif ch == ";" and not in_sq and not in_dq:
            semi_pos.append(i)
        i += 1
    if len(semi_pos) > 1 or (len(semi_pos) == 1 and s[semi_pos[0] + 1 :].strip()):
        return False
    m = re.match(r"^([A-Za-z]+)\b", s)
    if not m:
        return False
    kw = m.group(1).upper()
    if kw in ("SELECT", "VALUES"):
        return True
    if kw == "WITH":
        return re.search(r"\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|REPLACE)\b", s, re.IGNORECASE) is None
    return False


def _resolve_data_plane_url(
    args: argparse.Namespace,
    creds: Mapping[str, Any],
    control_api_url: str,
) -> Optional[str]:
    env_ep = os.environ.get("ACTOBASE_ENDPOINT_URL", "").strip().rstrip("/")
    if env_ep and env_ep.startswith(("http://", "https://")) and env_ep != control_api_url.rstrip("/"):
        return env_ep
    explicit_url = getattr(args, "api_url", None)
    saved_api_url = str(creds.get("api_url") or "").rstrip("/")
    if explicit_url and saved_api_url and explicit_url.rstrip("/") != saved_api_url:
        return None
    ep = str(creds.get("endpoint_url") or "").strip().rstrip("/")
    if ep and ep.startswith(("http://", "https://")) and ep != control_api_url.rstrip("/"):
        return ep
    return None


def _wire_batch_to_rows(batch: Any) -> Tuple[List[str], List[List[Any]]]:
    cols = list(batch.col_names)
    n_rows = int(batch.n_rows)
    if n_rows == 0 or not cols:
        return cols, []
    col_lists: List[List[Any]] = []
    for cname, dt in zip(cols, batch.col_dtypes):
        arr = batch.columns[cname]
        vm = batch.valid_masks.get(cname)
        if dt == "dict_str":
            dlist = batch.dicts.get(cname, [])
            vals: List[Any] = [dlist[int(c)] if int(c) < len(dlist) else "" for c in arr.tolist()]
        elif dt == "bool":
            vals = [bool(v) for v in arr.tolist()]
        else:
            vals = arr.tolist()
        if vm is not None:
            vm_list = vm.tolist()
            for ri in range(n_rows):
                if not vm_list[ri]:
                    vals[ri] = None
        col_lists.append(vals)
    rows = [[col_lists[ci][ri] for ci in range(len(cols))] for ri in range(n_rows)]
    return cols, rows


def _encode_load_wire_frame(
    table_name: str,
    schema_cols: Sequence[Mapping[str, Any]],
    coerced_cols: Mapping[str, Sequence[Any]],
) -> bytes:
    import numpy as np
    from .schema import Column, Table
    from .wire import encode_columnar

    tbl = Table(
        name=table_name,
        layout="columnar",
        columns=[
            Column(name=str(c["name"]), dtype=str(c["dtype"]), nullable=bool(c.get("nullable", False)))
            for c in schema_cols
        ],
    )
    cols_np: Dict[str, Any] = {}
    dicts_map: Dict[str, List[str]] = {}
    valid_masks: Dict[str, np.ndarray] = {}
    for c in schema_cols:
        cname = str(c["name"])
        dt = str(c["dtype"])
        vals = list(coerced_cols[cname])
        has_null = any(v is None for v in vals)
        if has_null:
            valid_masks[cname] = np.asarray([0 if v is None else 1 for v in vals], dtype=np.uint8)
        if dt == "dict_str":
            str_to_id: Dict[str, int] = {}
            dlist: List[str] = []
            codes: List[int] = []
            for v in vals:
                if v is None:
                    codes.append(0)
                    continue
                sv = str(v)
                cid = str_to_id.get(sv)
                if cid is None:
                    cid = len(dlist)
                    str_to_id[sv] = cid
                    dlist.append(sv)
                codes.append(cid)
            cols_np[cname] = np.asarray(codes, dtype=np.dtype("<u4"))
            dicts_map[cname] = dlist
        elif dt == "f64":
            cols_np[cname] = np.asarray([0.0 if v is None else float(v) for v in vals], dtype=np.dtype("<f8"))
        elif dt == "bool":
            cols_np[cname] = np.asarray([0 if v is None else (1 if bool(v) else 0) for v in vals], dtype=np.uint8)
        else:
            cols_np[cname] = np.asarray([0 if v is None else int(v) for v in vals], dtype=np.dtype("<i8"))
    return encode_columnar(
        cols_np,
        tbl,
        dicts=dicts_map or None,
        valid_masks=valid_masks or None,
        include_col_names=True,
    )


def _infer_dtype_and_coerce(raw_vals: Sequence[Any], *, is_csv: bool) -> Tuple[str, str, List[Any]]:
    """Infer `(actobase_dtype, sqlite_type, coerced_values)` from raw column values."""
    non_empty = [
        v
        for v in raw_vals
        if v is not None and not (is_csv and isinstance(v, str) and v.strip() == "")
    ]
    if not non_empty:
        return (
            "dict_str",
            "TEXT",
            [None if (v is None or (is_csv and isinstance(v, str) and v.strip() == "")) else str(v) for v in raw_vals],
        )

    if all(isinstance(v, bool) for v in non_empty):
        return "bool", "INTEGER", [None if v is None else (1 if v else 0) for v in raw_vals]

    if is_csv:
        all_int = True
        all_float = True
        for v in non_empty:
            s = str(v).strip()
            try:
                iv = int(s)
                if iv < -(1 << 63) or iv > (1 << 63) - 1:
                    all_int = False
            except ValueError:
                all_int = False
            try:
                fv = float(s)
                if not math.isfinite(fv):
                    all_float = False
            except ValueError:
                all_float = False
        if all_int:
            return (
                "i64",
                "INTEGER",
                [None if (v is None or str(v).strip() == "") else int(str(v).strip()) for v in raw_vals],
            )
        if all_float:
            return (
                "f64",
                "REAL",
                [None if (v is None or str(v).strip() == "") else float(str(v).strip()) for v in raw_vals],
            )
        return (
            "dict_str",
            "TEXT",
            [None if (v is None or str(v).strip() == "") else str(v) for v in raw_vals],
        )

    if all(isinstance(v, int) and not isinstance(v, bool) and -(1 << 63) <= v <= (1 << 63) - 1 for v in non_empty):
        return "i64", "INTEGER", [None if v is None else int(v) for v in raw_vals]
    if all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v)) for v in non_empty):
        return "f64", "REAL", [None if v is None else float(v) for v in raw_vals]
    return "dict_str", "TEXT", [None if v is None else str(v) for v in raw_vals]


def _read_load_records(file_path: Path) -> Tuple[List[str], List[List[Any]], bool]:
    """Read `.csv`, `.ndjson`/`.jsonl`, or `.json` into `(col_names, col_values_by_index, is_csv)`."""
    if not file_path.is_file():
        raise ActoCliError(f"Data file not found: {file_path}", code="DATA_FILE_NOT_FOUND")
    ext = file_path.suffix.lower()
    if ext == ".csv":
        import csv

        with file_path.open("r", encoding="utf-8", newline="") as fh:
            reader = csv.reader(fh)
            header = next(reader, None)
            if not header:
                raise ActoCliError(f"CSV file has no header row: {file_path}", code="INVALID_CSV")
            col_positions = [(i, h.strip()) for i, h in enumerate(header) if h is not None and h.strip()]
            if not col_positions:
                raise ActoCliError(f"CSV file has no usable header columns: {file_path}", code="INVALID_CSV")
            cols = [name for _, name in col_positions]
            col_lists: List[List[Any]] = [[] for _ in col_positions]
            for row in reader:
                if not row or all(cell == "" for cell in row):
                    continue
                for ci, (pos, _name) in enumerate(col_positions):
                    col_lists[ci].append(row[pos] if pos < len(row) else None)
        return cols, col_lists, True

    if ext in (".ndjson", ".jsonl"):
        rows_nd: List[Dict[str, Any]] = []
        col_order: List[str] = []
        seen: set[str] = set()
        for lineno, line in enumerate(file_path.read_text(encoding="utf-8").splitlines(), 1):
            text = line.strip()
            if not text:
                continue
            try:
                obj = json.loads(text)
            except json.JSONDecodeError as exc:
                raise ActoCliError(f"Invalid NDJSON on line {lineno} of {file_path}: {exc}", code="INVALID_JSON") from exc
            if not isinstance(obj, dict):
                raise ActoCliError(f"NDJSON line {lineno} must be a JSON object.", code="INVALID_ROW")
            for k in obj.keys():
                if k not in seen:
                    seen.add(k)
                    col_order.append(str(k))
            rows_nd.append(obj)
        if not col_order:
            raise ActoCliError(f"NDJSON file contains no records: {file_path}", code="EMPTY_DATA")
        return col_order, [[r.get(c) for r in rows_nd] for c in col_order], False

    if ext == ".json":
        try:
            payload = json.loads(file_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise ActoCliError(f"Invalid JSON in {file_path}: {exc}", code="INVALID_JSON") from exc
        if isinstance(payload, dict) and isinstance(payload.get("rows"), list):
            payload = payload["rows"]
        elif isinstance(payload, dict) and isinstance(payload.get("columns"), dict):
            col_map = payload["columns"]
            cols = [str(k) for k in col_map.keys()]
            if not cols:
                raise ActoCliError(f"JSON file contains no columns: {file_path}", code="EMPTY_DATA")
            return cols, [list(col_map[c]) for c in cols], False
        if not isinstance(payload, list):
            raise ActoCliError(
                f"Expected JSON array of row objects in {file_path}.",
                code="INVALID_JSON_SHAPE",
            )
        col_order = []
        seen = set()
        for idx, row in enumerate(payload):
            if not isinstance(row, dict):
                raise ActoCliError(f"Row {idx} in {file_path} must be a JSON object.", code="INVALID_ROW")
            for k in row.keys():
                if k not in seen:
                    seen.add(k)
                    col_order.append(str(k))
        if not col_order:
            raise ActoCliError(f"JSON file contains no rows: {file_path}", code="EMPTY_DATA")
        return col_order, [[r.get(c) for r in payload] for c in col_order], False

    raise ActoCliError(
        f"Unsupported data file extension {ext!r}; use .csv, .ndjson, .jsonl, or .json.",
        code="UNSUPPORTED_DATA_FORMAT",
    )


def _ensure_local_db(db_path: Path) -> None:
    import sqlite3

    db_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(db_path.parent, 0o700)
    except OSError:
        pass
    if not db_path.exists():
        open_flags = os.O_CREAT | os.O_WRONLY | getattr(os, "O_NOFOLLOW", 0)
        fd = os.open(str(db_path), open_flags, 0o600)
        try:
            try:
                os.fchmod(fd, 0o600)
            except OSError:
                pass
        finally:
            os.close(fd)
    else:
        try:
            os.chmod(db_path, 0o600)
        except OSError:
            pass
    conn = sqlite3.connect(str(db_path))
    try:
        conn.execute("SELECT 1").fetchone()
    finally:
        conn.close()
    try:
        os.chmod(db_path, 0o600)
    except OSError:
        pass


def _exec_local_sql(db_path: Path, sql_str: str) -> Dict[str, Any]:
    import sqlite3
    import time

    t0 = time.perf_counter()
    conn = sqlite3.connect(str(db_path))
    try:
        cur = conn.execute(sql_str)
        if cur.description:
            cols = [d[0] for d in cur.description]
            rows = [list(r) for r in cur.fetchall()]
        else:
            conn.commit()
            cols = ["rows_affected"]
            rows = [[max(0, int(cur.rowcount))]]
        cur.close()
    finally:
        conn.close()
    latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)
    return {
        "columns": cols,
        "rows": rows,
        "row_count": len(rows),
        "latency_ms": latency_ms,
    }


def _run_quick_init(
    args: argparse.Namespace,
    *,
    local: bool,
) -> Dict[str, Any]:
    import os
    import stat
    import time

    cfg_path = resolve_credentials_path(getattr(args, "config_path", None))
    cfg_dir = resolve_config_dir(getattr(args, "config_path", None))

    if local:
        db_path = cfg_dir / "local.db"
        _ensure_local_db(db_path)
        probe = _exec_local_sql(db_path, "SELECT 1 AS ok")
        endpoint_str = f"local://{db_path}"
        save_credentials(
            {
                "mode": "local",
                "endpoint_url": endpoint_str,
                "local_db": str(db_path),
                "plan": "local",
                "billing_state": "local",
            },
            cfg_path,
            merge=False,
        )
        mode_oct = oct(stat.S_IMODE(os.stat(cfg_path).st_mode))
        return {
            "status": "ok",
            "mode": "local",
            "endpoint": endpoint_str,
            "local_db": str(db_path),
            "plan": "local",
            "credentials_path": str(cfg_path),
            "credentials_mode": mode_oct,
            "latency_ms": probe["latency_ms"],
            "verified_select_1": probe["rows"] == [[1]],
        }

    with _make_control_client(args, auto_load_credentials=False) as client:
        su = client.signup(instant=True, tier=args.plan, save=False)
        dp_ep = str(su.get("endpoint") or su.get("endpoint_url") or "").strip().rstrip("/") or None
        save_credentials(
            {
                "mode": "cloud",
                "api_key": su.get("api_key"),
                "tenant_id": su.get("tenant_id"),
                "api_url": client.api_url,
                "endpoint_url": dp_ep,
                "default_project_id": su.get("project_id"),
                "plan": su.get("plan", "free"),
                "billing_state": su.get("billing_state", "unpaid"),
                "stripe_checkout_url": su.get("stripe_checkout_url"),
            },
            cfg_path,
            merge=False,
        )
        t0 = time.perf_counter()
        verified = False
        if dp_ep and dp_ep.startswith(("http://", "https://")) and dp_ep != client.api_url.rstrip("/"):
            try:
                dp_client = ActoCloudClient(
                    endpoint=dp_ep,
                    api_key=str(su.get("api_key") or ""),
                    transport="auto",
                    insecure=bool(getattr(args, "insecure", False)),
                )
                dp_res = dp_client.query("SELECT 1 AS ok", content_type="text/plain; charset=utf-8")
                if "batch" in dp_res:
                    _c, _r = _wire_batch_to_rows(dp_res["batch"])
                    verified = bool(_r)
                else:
                    verified = bool(dp_res.get("rows") or (dp_res.get("query_result") or {}).get("rows"))
            except ActoClientError as exc:
                if exc.status_code is not None:
                    raise
        if not verified:
            pid = su.get("project_id")
            if pid:
                try:
                    boot = client.bootstrap_project(str(pid), query_sql="SELECT 1 AS ok")
                    qr = boot.get("query_result") or {}
                    verified = bool(qr.get("rows"))
                except ActoClientError as exc:
                    if exc.status_code == 404:
                        client.verify_auth()
                        verified = True
                    else:
                        raise
            else:
                client.verify_auth()
                verified = True
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)
        mode_oct = oct(stat.S_IMODE(os.stat(cfg_path).st_mode))
        return {
            "status": "ok",
            "mode": "cloud",
            "api_url": client.api_url,
            "endpoint": dp_ep or client.api_url,
            "tenant_id": su.get("tenant_id"),
            "project_id": su.get("project_id"),
            "plan": su.get("plan", "free"),
            "billing_state": su.get("billing_state", "unpaid"),
            "requested_plan_tier": su.get("requested_plan_tier", args.plan),
            "stripe_checkout_url": su.get("stripe_checkout_url"),
            "credentials_path": str(cfg_path),
            "credentials_mode": mode_oct,
            "latency_ms": latency_ms,
            "verified_select_1": verified,
        }


def _run_quick_sql(args: argparse.Namespace, sql_str: str) -> Dict[str, Any]:
    import time

    cfg_path = resolve_credentials_path(getattr(args, "config_path", None))
    creds = load_credentials(cfg_path)
    explicit_url = getattr(args, "api_url", None)
    explicit_key = getattr(args, "api_key", None)

    if creds.get("mode") == "local" and not explicit_url and not explicit_key:
        db_path = Path(str(creds.get("local_db") or (resolve_config_dir(getattr(args, "config_path", None)) / "local.db")))
        if not db_path.is_file():
            raise ActoCliError(
                f"Local sandbox database not found at {db_path}.",
                code="LOCAL_DB_NOT_FOUND",
                hint="Run: actobase init --local",
            )
        qres = _exec_local_sql(db_path, sql_str)
        return {
            "status": "ok",
            "mode": "local",
            "sql": sql_str,
            **qres,
        }

    if not creds and not explicit_key and not explicit_url and not os.environ.get("ACTOBASE_ENDPOINT_URL"):
        raise ActoCliError(
            "No Actobase credentials found.",
            code="NOT_INITIALIZED",
            hint="Run `actobase init` (cloud) or `actobase init --local` (offline sandbox).",
        )

    with _make_control_client(args, auto_load_credentials=True) as client:
        dp_url = _resolve_data_plane_url(args, creds, client.api_url)
        if dp_url:
            dp_client = ActoCloudClient(
                endpoint=dp_url,
                api_key=client.api_key,
                transport="auto",
                insecure=bool(getattr(args, "insecure", False)),
            )
            dp_res = dp_client.query(sql_str, content_type="text/plain; charset=utf-8")
            if "batch" in dp_res:
                cols, rows = _wire_batch_to_rows(dp_res["batch"])
                out: Dict[str, Any] = {
                    "status": "ok",
                    "mode": "cloud",
                    "endpoint": dp_url,
                    "protocol": dp_res.get("protocol"),
                    "wire_bytes": int(dp_res.get("wire_bytes", 0)),
                    "sql": sql_str,
                    "columns": cols,
                    "rows": rows,
                    "row_count": len(rows),
                    "latency_ms": round(float(dp_res.get("wall_ms", 0.0)), 3),
                }
                if dp_res.get("exec_ms") is not None:
                    out["exec_ms"] = round(float(dp_res["exec_ms"]), 4)
                return out
            qobj = dp_res.get("query_result") if isinstance(dp_res.get("query_result"), dict) else dp_res
            cols = list(qobj.get("columns", [])) if isinstance(qobj, dict) else []
            rows = list(qobj.get("rows", [])) if isinstance(qobj, dict) else []
            return {
                "status": "ok",
                "mode": "cloud",
                "endpoint": dp_url,
                "protocol": dp_res.get("protocol"),
                "sql": sql_str,
                "columns": cols,
                "rows": rows,
                "row_count": int(qobj.get("row_count", len(rows))) if isinstance(qobj, dict) else len(rows),
                "latency_ms": round(float(dp_res.get("wall_ms", 0.0)), 3),
            }

        if not _is_readonly_select(sql_str):
            raise ActoCliError(
                "DDL/DML SQL statements require a provisioned data-plane endpoint_url.",
                code="DATA_PLANE_REQUIRED",
                hint="Run `actobase init` against a cluster with a provisioned data plane, set ACTOBASE_ENDPOINT_URL, or use `actobase init --local`.",
            )

        t0 = time.perf_counter()
        pid = client.default_project_id
        qres_obj: Optional[Dict[str, Any]] = None
        if pid:
            try:
                boot = client.bootstrap_project(pid, query_sql=sql_str)
                qres_obj = boot.get("query_result")
            except ActoClientError as exc:
                if exc.status_code != 404:
                    raise
        if qres_obj is None:
            resp = client._request_json("POST", "/v1/query", payload={"sql": sql_str})
            qres_obj = resp.get("query_result") if isinstance(resp.get("query_result"), dict) else resp
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)
        cols = list(qres_obj.get("columns", [])) if isinstance(qres_obj, dict) else []
        rows = list(qres_obj.get("rows", [])) if isinstance(qres_obj, dict) else []
        return {
            "status": "ok",
            "mode": "cloud",
            "endpoint": client.api_url,
            "sql": sql_str,
            "columns": cols,
            "rows": rows,
            "row_count": int(qres_obj.get("row_count", len(rows))) if isinstance(qres_obj, dict) else len(rows),
            "latency_ms": latency_ms,
        }


def _run_quick_load(args: argparse.Namespace) -> Dict[str, Any]:
    import sqlite3
    import time

    t0 = time.perf_counter()
    data_path = Path(args.file)
    raw_cols, raw_col_lists, is_csv = _read_load_records(data_path)
    table_name = _sanitize_ident(args.table or data_path.stem)
    col_names = _dedupe_column_names(raw_cols)

    coerced_cols: Dict[str, List[Any]] = {}
    schema_cols: List[Dict[str, Any]] = []
    sqlite_defs: List[str] = []
    for col_vals, safe_c in zip(raw_col_lists, col_names):
        acto_dt, sql_dt, coerced = _infer_dtype_and_coerce(col_vals, is_csv=is_csv)
        coerced_cols[safe_c] = coerced
        schema_cols.append({"name": safe_c, "dtype": acto_dt, "nullable": any(v is None for v in coerced)})
        sqlite_defs.append(f'"{safe_c}" {sql_dt}')

    n_rows = len(raw_col_lists[0]) if raw_col_lists else 0
    schema_dict = {
        "name": table_name,
        "tables": [{"name": table_name, "layout": "columnar", "columns": schema_cols}],
    }

    cfg_path = resolve_credentials_path(getattr(args, "config_path", None))
    creds = load_credentials(cfg_path)
    explicit_url = getattr(args, "api_url", None)
    explicit_key = getattr(args, "api_key", None)

    if creds.get("mode") == "local" and not explicit_url and not explicit_key:
        db_path = Path(str(creds.get("local_db") or (resolve_config_dir(getattr(args, "config_path", None)) / "local.db")))
        _ensure_local_db(db_path)
        conn = sqlite3.connect(str(db_path))
        try:
            conn.execute(f'DROP TABLE IF EXISTS "{table_name}"')
            conn.execute(f'CREATE TABLE "{table_name}" ({", ".join(sqlite_defs)})')
            if n_rows > 0:
                q_cols = ", ".join(f'"{c}"' for c in col_names)
                placeholders = ", ".join("?" for _ in col_names)
                conn.executemany(
                    f'INSERT INTO "{table_name}" ({q_cols}) VALUES ({placeholders})',
                    [tuple(coerced_cols[c][ri] for c in col_names) for ri in range(n_rows)],
                )
            conn.commit()
        finally:
            conn.close()
        return {
            "status": "ok",
            "mode": "local",
            "table": table_name,
            "rows_loaded": n_rows,
            "columns": schema_cols,
            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 3),
        }

    if not creds and not explicit_key and not explicit_url and not os.environ.get("ACTOBASE_ENDPOINT_URL"):
        raise ActoCliError(
            "No Actobase credentials found.",
            code="NOT_INITIALIZED",
            hint="Run `actobase init` (cloud) or `actobase init --local` (offline sandbox).",
        )

    with _make_control_client(args, auto_load_credentials=True) as client:
        dp_url = _resolve_data_plane_url(args, creds, client.api_url)
        if not dp_url:
            raise ActoCliError(
                "Cloud data loading requires a provisioned data-plane endpoint_url (control bootstrap is stateless and cannot persist loaded tables).",
                code="DATA_PLANE_REQUIRED",
                hint="Run `actobase init` against a cluster with a provisioned data plane, set ACTOBASE_ENDPOINT_URL, or use `actobase init --local`.",
            )
        wire_frame = _encode_load_wire_frame(table_name, schema_cols, coerced_cols)
        dp_client = ActoCloudClient(
            endpoint=dp_url,
            api_key=client.api_key,
            transport="auto",
            insecure=bool(getattr(args, "insecure", False)),
        )
        dp_client.create_schema(schema_dict)
        ing = dp_client.ingest_wire(
            table_name,
            wire_frame,
            mode="replace",
            content_type="application/vnd.actobase.wire",
        )
        return {
            "status": "ok",
            "mode": "cloud",
            "endpoint": dp_url,
            "protocol": ing.get("client_protocol"),
            "table": table_name,
            "rows_loaded": n_rows,
            "wire_bytes": len(wire_frame),
            "columns": schema_cols,
            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 3),
        }


def _run_status(args: argparse.Namespace) -> Dict[str, Any]:
    import os
    import sqlite3
    import stat
    import time

    cfg_path = resolve_credentials_path(getattr(args, "config_path", None))
    creds = load_credentials(cfg_path)
    if not creds and not getattr(args, "api_key", None):
        return {
            "status": "ok",
            "authenticated": False,
            "mode": "unconfigured",
            "credentials_path": str(cfg_path),
            "hint": "Run `actobase init` (cloud) or `actobase init --local` (offline).",
        }

    mode_oct = oct(stat.S_IMODE(os.stat(cfg_path).st_mode)) if cfg_path.is_file() else None
    if creds.get("mode") == "local" and not getattr(args, "api_url", None) and not getattr(args, "api_key", None):
        db_path = Path(str(creds.get("local_db") or (resolve_config_dir(getattr(args, "config_path", None)) / "local.db")))
        if not db_path.is_file():
            return {
                "status": "error",
                "authenticated": False,
                "mode": "local",
                "endpoint": creds.get("endpoint_url"),
                "hint": "Local DB missing; run `actobase init --local`.",
            }
        probe = _exec_local_sql(db_path, "SELECT 1 AS ok")
        conn = sqlite3.connect(str(db_path))
        try:
            tables = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").fetchall()]
        finally:
            conn.close()
        return {
            "status": "ok",
            "authenticated": True,
            "mode": "local",
            "plan": "local",
            "endpoint": f"local://{db_path}",
            "tables": tables,
            "credentials_mode": mode_oct,
            "latency_ms": probe["latency_ms"],
        }

    with _make_control_client(args, auto_load_credentials=True) as client:
        t0 = time.perf_counter()
        info = client.verify_auth()
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)
        return {
            "status": "ok",
            "authenticated": bool(info.get("authenticated", True)),
            "mode": "cloud",
            "api_url": client.api_url,
            "endpoint": info.get("endpoint_url") or client.endpoint_url or client.api_url,
            "tenant_id": info.get("tenant_id") or client.tenant_id,
            "project_id": client.default_project_id,
            "plan": info.get("plan_tier") or creds.get("plan", "free"),
            "billing_state": info.get("billing_state") or creds.get("billing_state", "unpaid"),
            "credentials_mode": mode_oct,
            "latency_ms": latency_ms,
        }


def _run_doctor(args: argparse.Namespace) -> Dict[str, Any]:
    import os
    import shutil
    import stat
    import subprocess
    import time

    checks: List[Dict[str, Any]] = []
    checks.append(
        {
            "name": "cli_version",
            "ok": True,
            "detail": f"actobase {CLI_VERSION} (Python {sys.version.split()[0]})",
        }
    )

    curl_bin = shutil.which("curl")
    h3_ok = False
    curl_detail = "curl not found (using Python stdlib HTTPS fallback)"
    if curl_bin:
        try:
            proc = subprocess.run([curl_bin, "--version"], capture_output=True, text=True, timeout=3.0, check=False)
            h3_ok = "HTTP3" in proc.stdout or "nghttp3" in proc.stdout
            first_line = proc.stdout.splitlines()[0] if proc.stdout else curl_bin
            curl_detail = f"{first_line} ({'HTTP/3 enabled' if h3_ok else 'HTTPS fallback'})"
        except Exception as exc:
            curl_detail = f"curl check failed: {exc}"
    checks.append({"name": "curl_http3", "ok": bool(curl_bin), "http3": h3_ok, "detail": curl_detail})

    cfg_path = resolve_credentials_path(getattr(args, "config_path", None))
    creds = load_credentials(cfg_path)
    if cfg_path.is_file():
        perm = stat.S_IMODE(os.stat(cfg_path).st_mode)
        perm_ok = perm == 0o600
        checks.append(
            {
                "name": "credentials",
                "ok": perm_ok,
                "mode": oct(perm),
                "detail": f"{cfg_path} (mode {oct(perm)})" + ("" if perm_ok else " — expected 0o600"),
            }
        )
    else:
        checks.append(
            {
                "name": "credentials",
                "ok": True,
                "mode": None,
                "detail": "not initialized yet (run `actobase init` or `actobase init --local`)",
            }
        )

    explicit_url = getattr(args, "api_url", None)
    explicit_key = getattr(args, "api_key", None)
    if creds.get("mode") == "local" and not explicit_url and not explicit_key:
        db_path = Path(str(creds.get("local_db") or (resolve_config_dir(getattr(args, "config_path", None)) / "local.db")))
        if db_path.is_file():
            probe = _exec_local_sql(db_path, "SELECT 1 AS ok")
            checks.append(
                {
                    "name": "endpoint",
                    "ok": probe["rows"] == [[1]],
                    "latency_ms": probe["latency_ms"],
                    "detail": f"local://{db_path} reachable ({probe['latency_ms']:.2f} ms)",
                }
            )
        else:
            checks.append({"name": "endpoint", "ok": False, "detail": f"local DB missing: {db_path}"})
    elif explicit_url or explicit_key or creds.get("api_url"):
        try:
            with _make_control_client(args, auto_load_credentials=True) as client:
                t0 = time.perf_counter()
                client.verify_auth()
                lat = round((time.perf_counter() - t0) * 1000.0, 3)
                checks.append(
                    {
                        "name": "endpoint",
                        "ok": True,
                        "latency_ms": lat,
                        "detail": f"{client.api_url} authenticated ({lat:.2f} ms)",
                    }
                )
        except Exception as exc:
            checks.append({"name": "endpoint", "ok": False, "detail": f"unreachable: {exc}"})
    else:
        checks.append({"name": "endpoint", "ok": True, "detail": f"default {DEFAULT_API_URL} (not yet initialized)"})

    return {
        "status": "ok" if all(c["ok"] for c in checks) else "warn",
        "version": CLI_VERSION,
        "checks": checks,
    }


def _run_logout(args: argparse.Namespace) -> Dict[str, Any]:
    cfg_path = resolve_credentials_path(getattr(args, "config_path", None))
    removed = False
    if cfg_path.is_file():
        cfg_path.unlink()
        removed = True
    return {
        "status": "ok",
        "removed": removed,
        "credentials_path": str(cfg_path),
    }


# ---------------------------------------------------------------------------
# CLI Argument Parsing & Formatting
# ---------------------------------------------------------------------------


def _resolve_prog_name() -> str:
    raw = Path(sys.argv[0]).name if sys.argv else ""
    if raw in ("act", "acto", "actobase"):
        return raw
    return "actobase"


def _build_parser() -> argparse.ArgumentParser:
    prog_name = _resolve_prog_name()
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument(
        "--json",
        dest="as_json",
        action="store_const",
        const=True,
        default=argparse.SUPPRESS,
        help="Emit machine-readable structured JSON output (compact single-line for control-plane commands).",
    )

    cp_common = argparse.ArgumentParser(add_help=False, parents=[common])
    cp_common.add_argument(
        "--api-url",
        dest="api_url",
        default=argparse.SUPPRESS,
        help="Actobase Control Plane base URL (default: saved credentials or https://api.actobase.com).",
    )
    cp_common.add_argument(
        "--api-key",
        dest="api_key",
        default=argparse.SUPPRESS,
        help="Bearer API key (default: ACTOBASE_API_KEY env or saved credentials).",
    )
    cp_common.add_argument(
        "--config-path",
        dest="config_path",
        default=argparse.SUPPRESS,
        help="Path to 0o600 credentials cache (default: ~/.config/actobase/credentials.json).",
    )
    cp_common.add_argument(
        "--insecure",
        dest="insecure",
        action="store_const",
        const=True,
        default=argparse.SUPPRESS,
        help="Skip TLS cert verification (dev/staging only).",
    )

    parser = argparse.ArgumentParser(
        prog=prog_name,
        description="Actobase CLI — 1-command database onboarding, SQL, data loading, and HTTP/3 SDK.",
        parents=[cp_common],
    )
    parser.add_argument(
        "-V",
        "--version",
        action="version",
        version=f"actobase {CLI_VERSION}",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    # sql (alias: query)
    p_sql = sub.add_parser(
        "sql",
        aliases=["query"],
        parents=[cp_common],
        help="Run a SQL query using saved 0600 credentials (cloud or local sandbox).",
    )
    p_sql.add_argument("sql", nargs="?", default=None, help="SQL query string, @file.sql, or '-' for stdin.")
    p_sql.add_argument("--sql-file", default=None, help="Path to SQL query file.")

    # load
    p_load = sub.add_parser(
        "load",
        parents=[cp_common],
        help="Auto-create schema and load a .csv, .ndjson, or .json file into a table.",
    )
    p_load.add_argument("file", help="Path to .csv, .ndjson, .jsonl, or .json file.")
    p_load.add_argument("--table", default=None, help="Target table name (defaults to file stem).")

    # status (alias: whoami)
    sub.add_parser(
        "status",
        aliases=["whoami"],
        parents=[cp_common],
        help="Show active endpoint, plan/tier, auth health, and latency.",
    )

    # doctor
    sub.add_parser(
        "doctor",
        parents=[cp_common],
        help="Check CLI version, curl HTTP/3 support, 0600 credentials, and endpoint reachability.",
    )

    # upgrade
    p_upg = sub.add_parser(
        "upgrade",
        parents=[cp_common],
        help="Open/print Stripe Checkout upgrade URL or settle via x402 payment proof.",
    )
    p_upg.add_argument(
        "tier",
        nargs="?",
        choices=("starter", "growth", "scale", "dedicated", "pro"),
        default=None,
        help="Target plan tier (starter, growth, scale, dedicated; `pro` legacy backend alias).",
    )
    p_upg.add_argument(
        "--plan",
        choices=("starter", "growth", "scale", "dedicated", "pro"),
        default=None,
        help="Target plan tier (alias for positional tier; `pro` legacy backend alias).",
    )
    p_upg.add_argument("--email", default=None, help="Optional billing email.")
    p_upg.add_argument("--x402-payment", default=None, help="Optional x402 X-PAYMENT proof header.")
    p_upg.add_argument("--query", default=None, help="Optional SQL query when settling via --x402-payment.")

    # logout
    sub.add_parser(
        "logout",
        parents=[cp_common],
        help="Remove saved credentials cleanly.",
    )

    # signup
    p_signup = sub.add_parser(
        "signup",
        parents=[cp_common],
        help="1-command instant or email signup returning API key, tenant, default project, and Stripe checkout URL.",
    )
    signup_mode = p_signup.add_mutually_exclusive_group()
    signup_mode.add_argument(
        "--instant",
        action="store_true",
        help="Zero-friction instant agent signup without requiring an email (default if --email omitted).",
    )
    signup_mode.add_argument(
        "--email",
        default=None,
        help="Developer email address for signup.",
    )
    p_signup.add_argument(
        "--plan",
        choices=("free", "starter", "growth", "scale", "dedicated", "pro"),
        default="free",
        help="Plan tier (default: free; `pro` legacy backend alias).",
    )
    p_signup.add_argument("--org-name", default=None, help="Optional organization name.")
    p_signup.add_argument("--project-name", default=None, help="Optional initial project name.")
    p_signup.add_argument("--region", default=None, help="Optional initial project region.")
    p_signup.add_argument(
        "--save",
        action="store_true",
        help="Persist credentials (api_key, tenant_id, api_url, endpoint_url, default_project_id) with 0o600 permissions.",
    )

    # project (alias: projects)
    p_proj = sub.add_parser(
        "project",
        aliases=["projects"],
        parents=[cp_common],
        help="Create, list, bootstrap, and delete Actobase projects.",
    )
    proj_sub = p_proj.add_subparsers(dest="project_action", required=True)

    p_proj_create = proj_sub.add_parser("create", parents=[cp_common], help="Create a new project.")
    p_proj_create.add_argument("--name", required=True, help="Project name.")
    p_proj_create.add_argument("--region", default="eu-central", help="Target region (default: eu-central).")
    p_proj_create.add_argument("--schema", default=None, help="Optional path to schema JSON file.")

    proj_sub.add_parser("list", parents=[cp_common], help="List projects for the authenticated tenant.")

    p_proj_boot = proj_sub.add_parser(
        "bootstrap",
        parents=[cp_common],
        help="1-call atomic project upsert, schema deployment, optional seed, and initial SQL query.",
    )
    p_proj_boot.add_argument(
        "--project-id",
        default=None,
        help="Project ID (defaults to saved default_project_id if omitted).",
    )
    p_proj_boot.add_argument("--schema", default=None, help="Path to schema JSON file or inline JSON object.")
    p_proj_boot.add_argument("--seed-rows", default=None, help="Path to seed rows JSON file or inline JSON object.")
    p_proj_boot.add_argument("--seed-sql", default=None, help="Optional seed SQL or JSON payload.")
    p_proj_boot.add_argument("--query", default=None, help="Optional initial SQL query (or @path/to/query.sql).")
    p_proj_boot.add_argument("--name", default=None, help="Optional project display name.")
    p_proj_boot.add_argument("--region", default=None, help="Optional region override.")

    p_proj_del = proj_sub.add_parser("delete", parents=[cp_common], help="Delete a project.")
    p_proj_del.add_argument("--project-id", required=True, help="Project ID to delete.")

    # key (alias: keys)
    p_key = sub.add_parser(
        "key",
        aliases=["keys"],
        parents=[cp_common],
        help="Manage Actobase tenant API keys.",
    )
    key_sub = p_key.add_subparsers(dest="key_action", required=True)

    p_key_rot = key_sub.add_parser(
        "rotate",
        parents=[cp_common],
        help="Rotate the active tenant API key and revoke prior keys.",
    )
    p_key_rot.add_argument("--tenant-id", default=None, help="Optional explicit tenant ID.")
    p_key_rot.add_argument(
        "--save",
        action="store_true",
        help="Update cached credentials file with the newly rotated API key (0o600).",
    )

    # billing
    p_bill = sub.add_parser(
        "billing",
        parents=[cp_common],
        help="Manage Stripe subscriptions, Billing Portal, and x402 HTTP 402 micropayments.",
    )
    bill_sub = p_bill.add_subparsers(dest="billing_action", required=True)

    p_bill_upg = bill_sub.add_parser(
        "upgrade",
        parents=[cp_common],
        help="Create a Stripe Checkout upgrade URL or settle an HTTP 402 resource via --x402-payment.",
    )
    p_bill_upg.add_argument(
        "--plan",
        choices=("starter", "growth", "scale", "dedicated", "pro"),
        default="starter",
        help="Target plan tier (default: starter; `pro` legacy backend alias).",
    )
    p_bill_upg.add_argument("--email", default=None, help="Billing email (auto-resolved from tenant if omitted).")
    p_bill_upg.add_argument("--org-name", default=None, help="Optional organization name.")
    p_bill_upg.add_argument(
        "--x402-payment",
        default=None,
        help="Base64-encoded x402 X-PAYMENT proof header to settle a metered HTTP 402 endpoint in 1 roundtrip.",
    )
    p_bill_upg.add_argument(
        "--x402-path",
        default="/v1/metered/query",
        help="Resource path for x402 settlement (default: /v1/metered/query).",
    )
    p_bill_upg.add_argument(
        "--query",
        default=None,
        help="Optional SQL query payload when settling /v1/metered/query via --x402-payment.",
    )

    p_bill_portal = bill_sub.add_parser(
        "portal",
        parents=[cp_common],
        help="Create a Stripe Billing Portal session URL.",
    )
    p_bill_portal.add_argument("--tenant-id", default=None, help="Optional explicit tenant ID.")
    p_bill_portal.add_argument("--stripe-customer-id", default=None, help="Optional Stripe customer ID.")
    p_bill_portal.add_argument("--return-url", default=None, help="Optional return URL after closing portal.")

    p_bill_query = bill_sub.add_parser(
        "query",
        parents=[cp_common],
        help="Run a metered SQL query (surfaces dual HTTP 402 x402+Stripe challenge or settles with --x402-payment).",
    )
    p_bill_query.add_argument("--sql", default="SELECT 1 AS ok;", help="SQL query string (or @path/to/query.sql).")
    p_bill_query.add_argument("--sql-file", default=None, help="Path to SQL query file.")
    p_bill_query.add_argument("--schema", default=None, help="Optional path to schema JSON file.")
    p_bill_query.add_argument("--x402-payment", default=None, help="Optional base64 X-PAYMENT proof header.")

    # init (1-command cloud/local setup when dir omitted; project scaffold when dir provided)
    p_init = sub.add_parser(
        "init",
        parents=[cp_common],
        help="1-command instant cloud (or --local offline) DB setup, or scaffold a project when <dir> is given.",
    )
    p_init.add_argument("dir", nargs="?", default=None, help="Optional target directory to scaffold starter files.")
    p_init.add_argument("--local", action="store_true", help="Initialize an instant offline local SQL sandbox.")
    p_init.add_argument(
        "--plan",
        choices=("starter", "growth", "scale", "dedicated", "pro"),
        default="starter",
        help="Target upgrade plan metadata for instant cloud signup (default: starter; `pro` legacy backend alias).",
    )
    p_init.add_argument("--name", default="ActoStarter", help="Schema name when scaffolding <dir> (default: ActoStarter).")
    p_init.add_argument("--force", action="store_true", help="Overwrite existing scaffold files when scaffolding <dir>.")

    # codegen
    p_cg = sub.add_parser(
        "codegen",
        parents=[common],
        help="Emit zero-dependency Python, TypeScript, and C typed bindings.",
    )
    p_cg.add_argument("--schema", required=True, help="Path to acto.schema.json.")
    p_cg.add_argument("--out", required=True, help="Output directory for generated client SDKs.")
    p_cg.add_argument(
        "--targets",
        default="python,typescript,c",
        help="Comma-separated targets from {python,typescript,c} (default: all).",
    )

    # local-run (alias: local-query)
    p_loc = sub.add_parser(
        "local-run",
        aliases=["local-query"],
        parents=[common],
        help="Execute SQL locally on LocalDevShim (CSV or JSON input).",
    )
    p_loc.add_argument("--schema", required=True, help="Path to acto.schema.json.")
    p_loc.add_argument("--data", required=True, help="Path to CSV or JSON data file.")
    p_loc.add_argument("--sql", default=None, help="SQL query string (or @path/to/query.sql).")
    p_loc.add_argument("--sql-file", default=None, help="Path to SQL query file.")
    p_loc.add_argument("--table", default=None, help="Target table name (inferred from SQL FROM if omitted).")

    # cloud-query
    p_rt = sub.add_parser(
        "cloud-query",
        parents=[common],
        help="Send schema + ACTOWIRE v1 ingest + SQL query over HTTP/3 to a remote Actobase Cloud endpoint.",
    )
    p_rt.add_argument("--endpoint", default="https://api.actobase.com", help="Actobase Cloud base URL.")
    p_rt.add_argument("--api-key", dest="api_key", default=argparse.SUPPRESS, help="Optional bearer API key.")
    p_rt.add_argument("--transport", choices=("auto", "h3-curl", "https"), default="auto", help="Client transport.")
    p_rt.add_argument("--schema", required=True, help="Path to acto.schema.json.")
    p_rt.add_argument("--data", required=True, help="Path to JSON (or CSV) data file.")
    p_rt.add_argument("--sql", default=None, help="SQL query string (or @path/to/query.sql).")
    p_rt.add_argument("--sql-file", default=None, help="Path to SQL query file.")
    p_rt.add_argument("--table", default=None, help="Target table name (inferred from SQL FROM if omitted).")
    p_rt.add_argument("--verify-local-parity", action="store_true", help="Cross-check cloud result against LocalDevShim.")
    p_rt.add_argument(
        "--insecure",
        dest="insecure",
        action="store_const",
        const=True,
        default=argparse.SUPPRESS,
        help="Skip TLS cert verification (dev/staging only).",
    )

    # agent-manifest (alias: manifest)
    p_mf = sub.add_parser(
        "agent-manifest",
        aliases=["manifest"],
        parents=[common],
        help="Output MCP / OpenAPI-style agent_manifest.json for 1-call AI coding agent integration.",
    )
    p_mf.add_argument(
        "--format",
        choices=("full", "mcp", "openapi"),
        default="full",
        help="Manifest view to output (default: full).",
    )
    p_mf.add_argument("--out", default=None, help="Optional file path to also write the manifest JSON.")
    p_mf.add_argument("--compact", action="store_true", help="Emit single-line compact JSON.")

    return parser


def _print_json(data: Any, *, compact: bool = False) -> None:
    if compact:
        print(json.dumps(data, separators=(",", ":")))
    else:
        print(json.dumps(data, indent=2))


def main(argv: Optional[Sequence[str]] = None) -> int:
    raw_argv = list(sys.argv[1:] if argv is None else argv)
    want_json_on_err = "--json" in raw_argv
    parser = _build_parser()
    try:
        args = parser.parse_args(raw_argv)
        as_json = bool(getattr(args, "as_json", False))

        if args.command == "signup":
            with _make_control_client(args, auto_load_credentials=False) as client:
                use_instant = False if args.email else True
                res = client.signup(
                    instant=use_instant,
                    email=args.email,
                    tier=args.plan,
                    org_name=args.org_name,
                    project_name=args.project_name,
                    region=args.region,
                    save=args.save,
                )
            if args.save:
                res = {**res, "credentials_saved": True}
            if as_json:
                _print_json(res, compact=True)
            else:
                print(
                    f"Signed up tenant={res.get('tenant_id')} project={res.get('project_id')} "
                    f"plan={res.get('plan')} endpoint={res.get('endpoint')}"
                )
                print(f"  api_key : {res.get('api_key')}")
                if res.get("stripe_checkout_url"):
                    print(f"  checkout: {res['stripe_checkout_url']}")
                if args.save:
                    print("  saved   : credentials persisted (0600)")
            return 0

        if args.command in ("project", "projects"):
            with _make_control_client(args, auto_load_credentials=True) as client:
                if args.project_action == "create":
                    schema_arg = _resolve_optional_json_dict(args.schema, label="schema")
                    res = client.create_project(args.name, region=args.region, schema=schema_arg)
                    if as_json:
                        _print_json(res, compact=True)
                    else:
                        print(
                            f"Created project={res.get('project_id')} name={res.get('name')} "
                            f"region={res.get('region')} endpoint={res.get('endpoint')}"
                        )
                    return 0

                if args.project_action == "list":
                    res = client.list_projects()
                    if as_json:
                        _print_json(res, compact=True)
                    else:
                        projs = res.get("projects", [])
                        rows = [
                            [p.get("project_id"), p.get("name"), p.get("region"), p.get("status"), p.get("schema_version")]
                            for p in projs
                        ]
                        print(format_ascii_table(["project_id", "name", "region", "status", "schema_v"], rows))
                    return 0

                if args.project_action == "bootstrap":
                    pid = args.project_id or client.default_project_id
                    if not pid:
                        raise ActoCliError(
                            "Missing --project-id (and no default_project_id found in credentials).",
                            code="MISSING_PROJECT_ID",
                            hint="Pass --project-id <id> or run `actobase signup --instant --save` first.",
                        )
                    schema_arg = _resolve_optional_json_dict(args.schema, label="schema")
                    seed_rows_arg = _resolve_optional_json_dict(args.seed_rows, label="seed_rows")
                    query_sql = _resolve_optional_sql(args.query)
                    res = client.bootstrap_project(
                        pid,
                        schema_json=schema_arg,
                        seed_sql=args.seed_sql,
                        query_sql=query_sql,
                        name=args.name,
                        region=args.region,
                        seed_rows=seed_rows_arg,
                    )
                    if as_json:
                        _print_json(res, compact=True)
                    else:
                        print(
                            f"Bootstrapped project={res.get('project_id')} created={res.get('created')} "
                            f"schema_v={res.get('schema_version')} endpoint={res.get('endpoint')}"
                        )
                        qr = res.get("query_result")
                        if isinstance(qr, dict) and qr.get("rows") is not None:
                            print(format_ascii_table(qr.get("columns", []), qr.get("rows", [])))
                    return 0

                if args.project_action == "delete":
                    res = client.delete_project(args.project_id)
                    if as_json:
                        _print_json(res, compact=True)
                    else:
                        print(f"Deleted project={res.get('project_id')} deleted={res.get('deleted')}")
                    return 0

            raise ActoCliError(f"Unknown project action: {args.project_action}", code="UNKNOWN_COMMAND")

        if args.command in ("key", "keys"):
            with _make_control_client(args, auto_load_credentials=True) as client:
                if args.key_action == "rotate":
                    res = client.rotate_key(tenant_id=args.tenant_id, save=args.save)
                    if args.save:
                        res = {**res, "credentials_saved": True}
                    if as_json:
                        _print_json(res, compact=True)
                    else:
                        print(
                            f"Rotated API key for tenant={res.get('tenant_id')} "
                            f"prefix={res.get('key_prefix')} api_key={res.get('api_key')}"
                        )
                    return 0
            raise ActoCliError(f"Unknown key action: {args.key_action}", code="UNKNOWN_COMMAND")

        if args.command == "billing":
            with _make_control_client(args, auto_load_credentials=True) as client:
                if args.billing_action == "upgrade":
                    if args.x402_payment:
                        payload: Dict[str, Any] = {
                            "sql": _resolve_optional_sql(args.query) or "SELECT 1 AS ok;",
                        }
                        res = client.settle_x402(
                            args.x402_path,
                            args.x402_payment,
                            method="POST",
                            payload=payload,
                        )
                    else:
                        res = client.create_checkout(
                            plan=args.plan,
                            email=args.email,
                            org_name=args.org_name,
                        )
                    if as_json:
                        _print_json(res, compact=True)
                    else:
                        if res.get("url"):
                            print(f"Checkout ({res.get('plan_tier', args.plan)}): {res['url']}")
                        else:
                            print(
                                f"Settled via {res.get('billed_via', 'x402')} ok={res.get('ok')} "
                                f"tx={res.get('tx_hash')}"
                            )
                    return 0

                if args.billing_action == "portal":
                    res = client.billing_portal(
                        tenant_id=args.tenant_id,
                        stripe_customer_id=args.stripe_customer_id,
                        return_url=args.return_url,
                    )
                    if as_json:
                        _print_json(res, compact=True)
                    else:
                        print(f"Billing portal: {res.get('url')}")
                    return 0

                if args.billing_action == "query":
                    sql_str = _resolve_sql(args.sql, args.sql_file)
                    schema_arg = _resolve_optional_json_dict(args.schema, label="schema")
                    res = client.metered_query(
                        sql=sql_str,
                        schema=schema_arg,
                        payment_header=args.x402_payment,
                    )
                    if as_json:
                        _print_json(res, compact=True)
                    else:
                        qr = res.get("query_result") or {}
                        if qr.get("rows") is not None:
                            print(format_ascii_table(qr.get("columns", []), qr.get("rows", [])))
                        print(f"billed_via={res.get('billed_via')} tx={res.get('tx_hash')}")
                    return 0
            raise ActoCliError(f"Unknown billing action: {args.billing_action}", code="UNKNOWN_COMMAND")

        if args.command == "init":
            if args.dir is not None and not args.local:
                res = init_project(args.dir, schema_name=args.name, force=args.force)
                if as_json:
                    _print_json(res)
                else:
                    print(f"Initialized Actobase project `{res['schema_name']}` in {res['project_dir']}")
                    for label, path in res["files"].items():
                        print(f"  - {label:16s}: {path}")
                    print("Next steps:")
                    for cmd in res["next_commands"]:
                        print(f"  $ {cmd}")
                return 0
            res = _run_quick_init(args, local=bool(args.local))
            if as_json:
                _print_json(res, compact=True)
            else:
                prog_name = _resolve_prog_name()
                print(f"Endpoint    : {res['endpoint']}")
                print(f"Credentials : {res['credentials_path']} ({res['credentials_mode']}, plan={res['plan']})")
                print(f"Latency     : {res['latency_ms']:.2f} ms (SELECT 1 verified)")
                print(f'Try         : {prog_name} sql "SELECT 42 AS answer"')
            return 0

        if args.command in ("sql", "query"):
            raw_sql = args.sql
            if raw_sql == "-":
                raw_sql = sys.stdin.read()
            sql_str = _resolve_sql(raw_sql, args.sql_file)
            res = _run_quick_sql(args, sql_str)
            if as_json:
                _print_json(res, compact=True)
            else:
                if res["rows"]:
                    print(format_ascii_table(res["columns"], res["rows"]))
                else:
                    print("(0 rows)")
                print(f"({res['row_count']} rows · {res['latency_ms']:.2f} ms · {res['mode']})")
            return 0

        if args.command == "load":
            res = _run_quick_load(args)
            if as_json:
                _print_json(res, compact=True)
            else:
                print(
                    f"Loaded {res['rows_loaded']} rows into {res['table']} "
                    f"({len(res['columns'])} columns · {res['latency_ms']:.2f} ms · {res['mode']})"
                )
            return 0

        if args.command in ("status", "whoami"):
            res = _run_status(args)
            if as_json:
                _print_json(res, compact=True)
            else:
                if res.get("status") == "error":
                    print(f"Status: error ({res.get('hint', 'local DB missing')})")
                elif not res.get("authenticated"):
                    print(f"Status: not initialized ({res.get('hint', 'run actobase init')})")
                else:
                    print(f"Mode     : {res['mode']}")
                    print(f"Endpoint : {res.get('endpoint')}")
                    print(f"Plan     : {res.get('plan')} ({res.get('billing_state', 'ok')})")
                    print(f"Health   : ok ({res['latency_ms']:.2f} ms)")
            return 1 if res.get("status") == "error" else 0

        if args.command == "doctor":
            res = _run_doctor(args)
            if as_json:
                _print_json(res, compact=True)
            else:
                for chk in res["checks"]:
                    tag = "OK" if chk["ok"] else "WARN"
                    print(f"[{tag:4s}] {chk['name']:12s}: {chk['detail']}")
            return 0 if res["status"] == "ok" else 1

        if args.command == "upgrade":
            plan = args.tier or args.plan or "starter"
            cfg_path = resolve_credentials_path(getattr(args, "config_path", None))
            creds = load_credentials(cfg_path)
            if args.x402_payment:
                with _make_control_client(args, auto_load_credentials=True) as client:
                    payload = {"sql": _resolve_optional_sql(args.query) or "SELECT 1 AS ok;"}
                    res = client.settle_x402("/v1/metered/query", args.x402_payment, method="POST", payload=payload)
            elif creds.get("mode") == "local" and not getattr(args, "api_key", None) and not getattr(args, "api_url", None):
                res = {
                    "status": "ok",
                    "plan_tier": plan,
                    "tiers_usd_monthly": {"free": 0, "starter": 19, "growth": 99, "scale": 349, "dedicated": 899},
                    "stripe_hint": f"actobase init && actobase upgrade {plan}",
                    "x402": {
                        "protocol": "HTTP 402 (Base USDC exact scheme)",
                        "header": "X-PAYMENT",
                        "endpoint": f"{DEFAULT_API_URL}/v1/metered/query",
                    },
                }
            else:
                with _make_control_client(args, auto_load_credentials=True) as client:
                    res = client.create_checkout(plan=plan, email=args.email)
            if as_json:
                _print_json(res, compact=True)
            else:
                if res.get("url"):
                    print(f"Stripe Checkout ({res.get('plan_tier', plan)}): {res['url']}")
                    print("Autonomous x402 : pass X-PAYMENT (Base USDC) on HTTP 402 metered requests")
                elif res.get("tx_hash"):
                    print(f"Settled via x402 ok={res.get('ok')} tx={res['tx_hash']}")
                else:
                    print(f"Plans: Free $0 · Starter $19/mo · Growth $99/mo · Scale $349/mo · Dedicated $899+/mo")
                    print(f"Cloud Stripe upgrade: {res.get('stripe_hint')}")
                    print("Autonomous x402     : pass signed X-PAYMENT (Base USDC) on HTTP 402 metered endpoints")
            return 0

        if args.command == "logout":
            res = _run_logout(args)
            if as_json:
                _print_json(res, compact=True)
            else:
                if res["removed"]:
                    print(f"Removed credentials: {res['credentials_path']}")
                else:
                    print(f"No credentials present at {res['credentials_path']}")
            return 0

        if args.command == "codegen":
            targets = [t.strip() for t in args.targets.split(",") if t.strip()]
            res = run_codegen(args.schema, args.out, targets=targets)
            if as_json:
                _print_json(res)
            else:
                print(f"Generated ACTOWIRE v1 bindings for `{res['schema']}` -> {res['out_dir']}")
                rows = [
                    [lang, info["filename"], info["loc"], info["bytes"]]
                    for lang, info in res["files"].items()
                ]
                print(format_ascii_table(["target", "file", "loc", "bytes"], rows))
            return 0

        if args.command in ("local-run", "local-query"):
            sql_str = _resolve_sql(args.sql, args.sql_file)
            res = run_local(args.schema, args.data, sql_str, table_name=args.table)
            if as_json:
                _print_json(res)
            else:
                r = res["result"]
                if "rows" in r:
                    print(format_ascii_table(r["columns"], r["rows"]))
                print(
                    f"[local] table={res['table']} ingested={res['ingested_rows']} "
                    f"rows={r['n_rows']} groups={r['total_groups']} "
                    f"checksum_i64={r['checksum_i64']} checksum_f64={r['checksum_f64']:.6f} "
                    f"exec_ms={r['exec_ms']:.4f}"
                )
            return 0

        if args.command == "cloud-query":
            sql_str = _resolve_sql(args.sql, args.sql_file)
            res = run_cloud_query(
                args.schema,
                args.data,
                sql_str,
                endpoint=args.endpoint,
                api_key=getattr(args, "api_key", None),
                transport=args.transport,
                table_name=args.table,
                verify_local_parity=args.verify_local_parity,
                insecure=bool(getattr(args, "insecure", False)),
            )
            if as_json:
                _print_json(res)
            else:
                cr = res["cloud_result"]
                tr = res["transport"]
                print(
                    f"[cloud_query:{res['status']}] proto={tr['protocol']} wire={tr['wire_protocol']} "
                    f"ingest={tr['ingest_wire_bytes']}B query_resp={tr['query_wire_bytes']}B "
                    f"rows={cr['n_rows']} groups={cr['total_groups']} "
                    f"checksum_i64={cr['checksum_i64']} checksum_f64={cr['checksum_f64']:.6f} "
                    f"exec_ms={cr['exec_ms']:.4f}"
                )
            return 0 if res["status"] == "ok" else 2

        if args.command in ("agent-manifest", "manifest"):
            manifest = load_agent_manifest(fmt=args.format)
            rendered = (
                json.dumps(manifest, separators=(",", ":"))
                if args.compact
                else json.dumps(manifest, indent=2)
            )
            if args.out:
                out_p = Path(args.out)
                out_p.parent.mkdir(parents=True, exist_ok=True)
                out_p.write_text(rendered + "\n", encoding="utf-8")
            print(rendered)
            return 0

        raise ActoCliError(f"Unknown command: {args.command}", code="UNKNOWN_COMMAND")

    except PaymentRequiredError as exc:
        if want_json_on_err:
            err_obj = exc.to_dict()
            err_obj["hint"] = (
                "Retry in 1 roundtrip with --x402-payment <proof> or upgrade via Stripe Checkout URL."
            )
            print(json.dumps(err_obj, separators=(",", ":")), file=sys.stderr)
        else:
            print(f"Error [PAYMENT_REQUIRED 402]: {exc}", file=sys.stderr)
            if exc.stripe_checkout_url:
                print(f"  Stripe Checkout: {exc.stripe_checkout_url}", file=sys.stderr)
            if exc.x402_challenge:
                accepts = exc.x402_challenge.get("accepts") or []
                if accepts:
                    req0 = accepts[0]
                    print(
                        f"  x402 Challenge : {req0.get('maxAmountRequired')} {req0.get('asset')} "
                        f"on {req0.get('network')} -> {req0.get('payTo')}",
                        file=sys.stderr,
                    )
        return 2
    except AuthRequiredError as exc:
        if want_json_on_err:
            err_obj = exc.to_dict()
            if isinstance(exc.recovery, dict) and exc.recovery.get("cli"):
                err_obj["hint"] = str(exc.recovery["cli"])
            print(json.dumps(err_obj, separators=(",", ":")), file=sys.stderr)
        else:
            print(f"Error [AUTH_REQUIRED 401]: {exc}", file=sys.stderr)
            if isinstance(exc.recovery, dict) and exc.recovery.get("cli"):
                print(f"Hint: {exc.recovery['cli']}", file=sys.stderr)
        return 1
    except ActoClientError as exc:
        if want_json_on_err:
            err_obj: Dict[str, Any] = {
                "status": "error",
                "code": "API_ERROR",
                "error": str(exc),
            }
            if exc.status_code is not None:
                err_obj["http_status"] = exc.status_code
            if exc.body:
                err_obj["body"] = exc.body
            print(json.dumps(err_obj, separators=(",", ":")), file=sys.stderr)
        else:
            print(f"Error [API_ERROR]: {exc}", file=sys.stderr)
        return 1
    except ActoCliError as exc:
        if want_json_on_err:
            err_obj = {"status": "error", "code": exc.code, "error": str(exc)}
            if exc.hint:
                err_obj["hint"] = exc.hint
            print(json.dumps(err_obj, separators=(",", ":")), file=sys.stderr)
        else:
            msg = f"Error [{exc.code}]: {exc}"
            if exc.hint:
                msg += f"\nHint: {exc.hint}"
            print(msg, file=sys.stderr)
        return exc.exit_code
    except Exception as exc:
        if want_json_on_err:
            print(json.dumps({"status": "error", "code": "INTERNAL_ERROR", "error": str(exc)}, separators=(",", ":")), file=sys.stderr)
        else:
            print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
