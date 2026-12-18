"""Actobase CLI & Agent AX/DX API.

CLI composing the Actobase Control Plane client (1-command signup, project
management, key rotation, dual HTTP 402 x402+Stripe billing), LocalDevShim,
typed bindings generator, ACTOWIRE v1 binary framing, and HTTP/3 (ALPN "h3")
cloud queries.

Usage:
  acto signup [--instant | --email EMAIL] [--plan starter|pro|dedicated] [--save] [--json]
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
    PaymentRequiredError,
)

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


# ---------------------------------------------------------------------------
# CLI Argument Parsing & Formatting
# ---------------------------------------------------------------------------


def _build_parser() -> argparse.ArgumentParser:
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
        prog="acto",
        description="Actobase CLI & Agent AX/DX API (cloud onboarding + local dev + HTTP/3 ACTOWIRE v1).",
        parents=[cp_common],
    )
    sub = parser.add_subparsers(dest="command", required=True)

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
        choices=("starter", "pro", "dedicated"),
        default="starter",
        help="Plan tier (default: starter).",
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
        choices=("starter", "pro", "dedicated"),
        default="starter",
        help="Target plan tier (default: starter).",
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

    # init
    p_init = sub.add_parser(
        "init",
        parents=[common],
        help="Scaffold acto.schema.json, starter query, typed bindings config, and sample data.",
    )
    p_init.add_argument("dir", help="Target directory to initialize.")
    p_init.add_argument("--name", default="ActoStarter", help="Schema name (default: ActoStarter).")
    p_init.add_argument("--force", action="store_true", help="Overwrite existing scaffold files.")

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
                            hint="Pass --project-id <id> or run `acto signup --instant --save` first.",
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
