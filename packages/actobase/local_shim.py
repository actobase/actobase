"""Minimal Public Local Dev Runtime (IP-Safe).

Clean-room in-memory Python/NumPy local dev shim implementing the exact same
client interface (create_schema, ingest_columns, ingest_wire, query) as
ActoCloudClient so developers can test schemas & SQL queries locally with identical
semantics and deploy seamlessly to Cloud HTTP/3.

Clean-room public dev implementation using standard Python and NumPy only.
"""

from __future__ import annotations

import json
import re
import time
from typing import Any, Dict, List, Mapping, Optional, Sequence, Tuple, Union

import numpy as np

from .schema import Column, IndexDef, Schema, Table
from .wire import (
    FLAG_ROW_STRUCT,
    QueryMeta,
    decode_columnar,
    decode_row_structs,
    encode_columnar,
)


def _split_top_level(s: str, sep: str = ",") -> List[str]:
    parts: List[str] = []
    cur: List[str] = []
    depth = 0
    in_sq = False
    i = 0
    while i < len(s):
        ch = s[i]
        if ch == "'" and (i == 0 or s[i - 1] != "\\"):
            in_sq = not in_sq
            cur.append(ch)
        elif not in_sq:
            if ch == "(":
                depth += 1
                cur.append(ch)
            elif ch == ")":
                depth -= 1
                cur.append(ch)
            elif depth == 0 and s[i : i + len(sep)] == sep:
                parts.append("".join(cur).strip())
                cur = []
                i += len(sep)
                continue
            else:
                cur.append(ch)
        else:
            cur.append(ch)
        i += 1
    if cur:
        parts.append("".join(cur).strip())
    return [p for p in parts if p]


def _split_bool_kw(s: str, kw: str) -> List[str]:
    parts: List[str] = []
    cur: List[str] = []
    depth = 0
    in_sq = False
    i = 0
    n = len(s)
    kw_len = len(kw)
    u = s.upper()
    while i < n:
        ch = s[i]
        if ch == "'" and (i == 0 or s[i - 1] != "\\"):
            in_sq = not in_sq
            cur.append(ch)
            i += 1
            continue
        if not in_sq:
            if ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
            elif depth == 0 and u[i : i + kw_len] == kw:
                prev_ok = i == 0 or not (s[i - 1].isalnum() or s[i - 1] == "_")
                next_ok = i + kw_len == n or not (s[i + kw_len].isalnum() or s[i + kw_len] == "_")
                if prev_ok and next_ok:
                    parts.append("".join(cur).strip())
                    cur = []
                    i += kw_len
                    continue
        cur.append(ch)
        i += 1
    if cur:
        parts.append("".join(cur).strip())
    return [p for p in parts if p]


def _parse_select_items(sel_clause: str) -> List[Tuple[str, Optional[str], str]]:
    """Return list of (op, col_name, alias)."""
    items: List[Tuple[str, Optional[str], str]] = []
    for idx, raw in enumerate(_split_top_level(sel_clause)):
        m_as = re.match(r"^(.+?)\s+AS\s+([A-Za-z_][A-Za-z0-9_]*)$", raw, flags=re.IGNORECASE)
        expr = m_as.group(1).strip() if m_as else raw.strip()
        alias = m_as.group(2).strip() if m_as else f"c{idx}"
        u = expr.upper().replace(" ", "")
        if u == "COUNT(*)":
            items.append(("count_star", None, alias))
            continue
        m_fn = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*([^)]+)\s*\)$", expr)
        if m_fn:
            fn = m_fn.group(1).upper()
            arg = m_fn.group(2).strip().split(".")[-1]
            fn_map = {"COUNT": "count", "SUM": "sum", "AVG": "avg", "MEAN": "avg", "MIN": "min", "MAX": "max"}
            if fn in fn_map:
                items.append((fn_map[fn], arg, alias))
                continue
        items.append(("col", expr.split(".")[-1], alias))
    return items


class LocalDevShim:
    """In-memory clean-room Python/NumPy local dev shim matching ActoCloudClient API."""

    def __init__(self) -> None:
        self.schema: Optional[Schema] = None
        self._tables: Dict[str, Dict[str, np.ndarray]] = {}
        self._dicts: Dict[str, Dict[str, List[str]]] = {}
        self._valid: Dict[str, Dict[str, np.ndarray]] = {}
        self._row_counts: Dict[str, int] = {}

    def ping(self) -> Dict[str, Any]:
        return {"status": "ok", "backend": "local_shim"}

    def create_schema(self, schema: Union[Schema, Dict[str, Any], str]) -> Dict[str, Any]:
        if isinstance(schema, Schema):
            sc = schema
        else:
            data = json.loads(schema) if isinstance(schema, str) else schema
            tables = [
                Table(
                    name=td["name"],
                    pk=td.get("pk"),
                    layout=td.get("layout", "columnar"),
                    columns=[
                        Column(
                            name=c["name"],
                            dtype=c["dtype"],
                            nullable=c.get("nullable", False),
                            target=c.get("target"),
                            bitcol_nonzero=c.get("bitcol_nonzero", False),
                            card_hint=c.get("card_hint", 0),
                        )
                        for c in td["columns"]
                    ],
                    indices=[
                        IndexDef(name=ix["name"], column=ix["column"], unique=ix.get("unique", False))
                        for ix in td.get("indices", [])
                    ],
                )
                for td in data["tables"]
            ]
            sc = Schema(name=data["name"], tables=tables)

        self.schema = sc
        self._tables.clear()
        self._dicts.clear()
        self._valid.clear()
        self._row_counts.clear()
        return {"status": "ok", "schema": sc.name, "tables": [t.name for t in sc.tables]}

    def ingest_columns(
        self,
        table_name: str,
        columns: Mapping[str, Any],
        dicts: Optional[Mapping[str, Sequence[str]]] = None,
        valid_masks: Optional[Mapping[str, Any]] = None,
    ) -> Dict[str, Any]:
        if self.schema is None:
            raise RuntimeError("Schema not initialized; call create_schema() first")
        tbl = self.schema.get_table(table_name)
        frame = encode_columnar(
            columns,
            tbl,
            dicts=dicts,
            valid_masks=valid_masks,
            include_col_names=True,
        )
        return self.ingest_wire(tbl.name, frame)

    def ingest_wire(self, table_name: str, frame_bytes: Union[bytes, bytearray, memoryview]) -> Dict[str, Any]:
        if self.schema is None:
            raise RuntimeError("Schema not initialized; call create_schema() first")
        tbl = self.schema.get_table(table_name)
        mv = frame_bytes if isinstance(frame_bytes, memoryview) else memoryview(frame_bytes)
        batch = decode_row_structs(mv, copy=True) if (mv[5] & FLAG_ROW_STRUCT) else decode_columnar(mv, copy=True)
        self._tables[tbl.name] = {k: np.ascontiguousarray(v) for k, v in batch.columns.items()}
        self._dicts[tbl.name] = {k: list(v) for k, v in batch.dicts.items()}
        self._valid[tbl.name] = dict(batch.valid_masks)
        self._row_counts[tbl.name] = batch.n_rows
        return {"status": "ok", "table": tbl.name, "n_rows": batch.n_rows}

    def _eval_where(self, tbl: Table, where_sql: Optional[str]) -> np.ndarray:
        n_rows = self._row_counts[tbl.name]
        if not where_sql:
            return np.ones(n_rows, dtype=bool)
        cols = self._tables[tbl.name]
        dicts = self._dicts[tbl.name]
        col_map = {c.name.lower(): c for c in tbl.columns}

        def eval_or(expr: str) -> np.ndarray:
            parts = _split_bool_kw(expr, "OR")
            if len(parts) > 1:
                acc = eval_and(parts[0])
                for p in parts[1:]:
                    acc = acc | eval_and(p)
                return acc
            return eval_and(parts[0])

        def eval_and(expr: str) -> np.ndarray:
            parts = _split_bool_kw(expr, "AND")
            if len(parts) > 1:
                acc = eval_atom(parts[0])
                for p in parts[1:]:
                    acc = acc & eval_atom(p)
                return acc
            return eval_atom(parts[0])

        def eval_atom(expr: str) -> np.ndarray:
            s = expr.strip()
            if s.startswith("(") and s.endswith(")"):
                # Verify balanced outer parens
                d = 0
                in_sq = False
                outer = True
                for i, ch in enumerate(s):
                    if ch == "'":
                        in_sq = not in_sq
                    elif not in_sq:
                        if ch == "(":
                            d += 1
                        elif ch == ")":
                            d -= 1
                            if d == 0 and i < len(s) - 1:
                                outer = False
                                break
                if outer:
                    return eval_or(s[1:-1])

            m_like = re.match(r"^([A-Za-z0-9_.]+)\s+(NOT\s+)?LIKE\s+'([^']*)'$", s, flags=re.IGNORECASE)
            if m_like:
                cname = m_like.group(1).split(".")[-1]
                neg = bool(m_like.group(2))
                pat = m_like.group(3)
                col = col_map[cname.lower()]
                rx = re.compile("^" + re.escape(pat).replace("%", ".*").replace("_", ".") + "$")
                dlist = dicts[col.name]
                hit_ids = [idx for idx, sv in enumerate(dlist) if rx.match(sv)]
                res = np.isin(cols[col.name], np.asarray(hit_ids, dtype=np.uint32))
                return ~res if neg else res

            m_btw = re.match(r"^([A-Za-z0-9_.]+)\s+BETWEEN\s+([^\s]+)\s+AND\s+([^\s]+)$", s, flags=re.IGNORECASE)
            if m_btw:
                cname = m_btw.group(1).split(".")[-1]
                col = col_map[cname.lower()]
                lo = float(m_btw.group(2)) if col.dtype == "f64" else int(m_btw.group(2))
                hi = float(m_btw.group(3)) if col.dtype == "f64" else int(m_btw.group(3))
                arr = cols[col.name]
                return (arr >= lo) & (arr <= hi)

            m_in = re.match(r"^([A-Za-z0-9_.]+)\s+IN\s*\(([^)]+)\)$", s, flags=re.IGNORECASE)
            if m_in:
                cname = m_in.group(1).split(".")[-1]
                col = col_map[cname.lower()]
                raw_vals = [v.strip() for v in m_in.group(2).split(",")]
                if col.dtype == "dict_str":
                    dmap = {sv: i for i, sv in enumerate(dicts[col.name])}
                    ids = [dmap[v.strip("'")] for v in raw_vals if v.strip("'") in dmap]
                    return np.isin(cols[col.name], np.asarray(ids, dtype=np.uint32))
                vals = [float(v) if col.dtype == "f64" else int(v) for v in raw_vals]
                return np.isin(cols[col.name], vals)

            m_cmp = re.match(r"^([A-Za-z0-9_.]+)\s*(=|<>|!=|<=|>=|<|>)\s*(.+)$", s)
            if not m_cmp:
                raise ValueError(f"LocalDevShim unsupported predicate: {s}")
            cname, op, rhs = m_cmp.group(1).split(".")[-1], m_cmp.group(2), m_cmp.group(3).strip()
            col = col_map[cname.lower()]
            arr = cols[col.name]
            if col.dtype == "dict_str" and rhs.startswith("'") and rhs.endswith("'"):
                sv = rhs[1:-1]
                dlist = dicts[col.name]
                try:
                    code = dlist.index(sv)
                except ValueError:
                    return np.ones(n_rows, dtype=bool) if op in ("<>", "!=") else np.zeros(n_rows, dtype=bool)
                return arr == code if op == "=" else arr != code

            val = float(rhs) if col.dtype == "f64" else int(rhs)
            if op == "=":
                return arr == val
            if op in ("<>", "!="):
                return arr != val
            if op == "<":
                return arr < val
            if op == "<=":
                return arr <= val
            if op == ">":
                return arr > val
            return arr >= val

        return eval_or(where_sql)

    def query(self, sql_str: str, flags: int = 0) -> Dict[str, Any]:
        """Execute SQL query over loaded in-memory NumPy tables with ActoSession-compatible output."""
        if self.schema is None:
            raise RuntimeError("Schema not initialized")
        t_wall0 = time.perf_counter()

        s = " ".join(sql_str.strip().split()).rstrip(";")
        u = s.upper()
        kws = ["SELECT", "FROM", "WHERE", "GROUP BY", "ORDER BY", "LIMIT"]
        found: List[Tuple[int, str]] = []
        for kw in kws:
            m = re.search(rf"\b{kw}\b", u)
            if m:
                found.append((m.start(), kw))
        found.sort()

        def slice_kw(name: str) -> Optional[str]:
            for idx, (st, kw) in enumerate(found):
                if kw == name:
                    end = found[idx + 1][0] if idx + 1 < len(found) else len(s)
                    return s[st + len(kw) : end].strip()
            return None

        sel_clause = slice_kw("SELECT") or ""
        from_clause = slice_kw("FROM") or ""
        where_clause = slice_kw("WHERE")
        gb_clause = slice_kw("GROUP BY")
        ob_clause = slice_kw("ORDER BY")
        lim_clause = slice_kw("LIMIT")

        tbl_name = from_clause.split()[0]
        tbl = self.schema.get_table(tbl_name)
        col_map = {c.name.lower(): c for c in tbl.columns}
        cols = self._tables[tbl.name]
        select_items = _parse_select_items(sel_clause)
        group_by = [g.strip().split(".")[-1] for g in _split_top_level(gb_clause)] if gb_clause else []
        order_by: List[Tuple[str, bool]] = []
        if ob_clause:
            for ob in _split_top_level(ob_clause):
                parts = ob.split()
                order_by.append((parts[0], len(parts) > 1 and parts[-1].upper() == "DESC"))
        limit = int(lim_clause.split()[0]) if lim_clause else None

        t_exec0 = time.perf_counter()
        mask = self._eval_where(tbl, where_clause)
        filtered_cnt = int(np.count_nonzero(mask))

        if not group_by:
            row_vals: List[Any] = []
            csum_i = 0
            csum_f = 0.0
            res_cols: Dict[str, np.ndarray] = {}
            res_specs: List[Tuple[str, str]] = []
            for op, cname, alias in select_items:
                if op == "count_star":
                    val_i = filtered_cnt
                    row_vals.append(val_i)
                    csum_i += val_i
                    csum_f += float(val_i)
                    res_cols[alias] = np.array([val_i], dtype=np.int64)
                    res_specs.append((alias, "i64"))
                else:
                    col = col_map[cname.lower()]
                    arr = cols[col.name][mask]
                    is_flt = col.dtype == "f64"
                    if op == "count":
                        v = int(arr.shape[0])
                        row_vals.append(v)
                        csum_i += v
                        csum_f += float(v)
                        res_cols[alias] = np.array([v], dtype=np.int64)
                        res_specs.append((alias, "i64"))
                    elif op == "sum":
                        if is_flt:
                            vf = float(arr.sum(dtype=np.float64)) if arr.size else 0.0
                            row_vals.append(vf)
                            csum_f += vf
                            res_cols[alias] = np.array([vf], dtype=np.float64)
                            res_specs.append((alias, "f64"))
                        else:
                            vi = int(arr.sum(dtype=np.int64)) if arr.size else 0
                            row_vals.append(vi)
                            csum_i += vi
                            csum_f += float(vi)
                            res_cols[alias] = np.array([vi], dtype=np.int64)
                            res_specs.append((alias, "i64"))
                    elif op == "avg":
                        vf = float(arr.mean(dtype=np.float64)) if arr.size else 0.0
                        row_vals.append(vf)
                        csum_f += vf
                        res_cols[alias] = np.array([vf], dtype=np.float64)
                        res_specs.append((alias, "f64"))
                    elif op == "min":
                        if is_flt:
                            vf = float(arr.min()) if arr.size else 0.0
                            row_vals.append(vf)
                            csum_f += vf
                            res_cols[alias] = np.array([vf], dtype=np.float64)
                            res_specs.append((alias, "f64"))
                        else:
                            vi = int(arr.min()) if arr.size else 0
                            row_vals.append(vi)
                            csum_i += vi
                            csum_f += float(vi)
                            res_cols[alias] = np.array([vi], dtype=np.int64)
                            res_specs.append((alias, "i64"))
                    elif op == "max":
                        if is_flt:
                            vf = float(arr.max()) if arr.size else 0.0
                            row_vals.append(vf)
                            csum_f += vf
                            res_cols[alias] = np.array([vf], dtype=np.float64)
                            res_specs.append((alias, "f64"))
                        else:
                            vi = int(arr.max()) if arr.size else 0
                            row_vals.append(vi)
                            csum_i += vi
                            csum_f += float(vi)
                            res_cols[alias] = np.array([vi], dtype=np.int64)
                            res_specs.append((alias, "i64"))
            exec_ms = (time.perf_counter() - t_exec0) * 1000.0
            wall_ms = (time.perf_counter() - t_wall0) * 1000.0
            qmeta = QueryMeta(
                total_groups=1,
                result_n_rows=1,
                checksum_f64=csum_f,
                checksum_i64=csum_i,
                exec_ms=exec_ms,
                wall_ms=wall_ms,
                compile_ms=0.0,
                cache_hit=True,
                status=0,
            )
            return {
                "n_rows": 1,
                "total_groups": 1,
                "checksum_f64": csum_f,
                "checksum_i64": csum_i,
                "exec_ms": exec_ms,
                "wall_ms": wall_ms,
                "rows": [row_vals],
                "wire_frame": encode_columnar(res_cols, res_specs, query_meta=qmeta),
            }

        # GROUP BY execution using plain NumPy
        gk_cols = [col_map[g.lower()] for g in group_by]
        aggs = [it for it in select_items if it[0] != "col"]
        gk_arrays = [cols[c.name][mask] for c in gk_cols]

        if len(gk_cols) == 1:
            g_arr = gk_arrays[0]
            uniq_keys, inv, counts = np.unique(g_arr, return_inverse=True, return_counts=True)
            live = len(uniq_keys)
            key_tuples = [(int(k),) for k in uniq_keys.tolist()]
        else:
            stacked = np.column_stack(gk_arrays)
            uniq_rows, inv, counts = np.unique(stacked, axis=0, return_inverse=True, return_counts=True)
            live = len(uniq_rows)
            key_tuples = [tuple(int(x) for x in row) for row in uniq_rows.tolist()]

        agg_results: List[np.ndarray] = []
        agg_is_int: List[bool] = []
        csum_f = 0.0
        csum_i = 0

        for op, cname, _alias in aggs:
            if op in ("count_star", "count"):
                vals = counts.astype(np.int64)
                agg_results.append(vals)
                agg_is_int.append(True)
                csum_i += int(vals.sum())
                csum_f += float(vals.sum())
            else:
                col = col_map[cname.lower()]
                v_arr = cols[col.name][mask]
                is_flt = col.dtype == "f64"
                if op == "sum":
                    sums = np.bincount(inv, weights=v_arr.astype(np.float64), minlength=live)
                    if is_flt:
                        agg_results.append(sums)
                        agg_is_int.append(False)
                        csum_f += float(sums.sum())
                    else:
                        isums = np.zeros(live, dtype=np.int64)
                        np.add.at(isums, inv, v_arr.astype(np.int64))
                        agg_results.append(isums)
                        agg_is_int.append(True)
                        csum_i += int(isums.sum())
                        csum_f += float(isums.sum())
                elif op == "avg":
                    sums = np.bincount(inv, weights=v_arr.astype(np.float64), minlength=live)
                    avgs = sums / np.maximum(counts, 1)
                    agg_results.append(avgs)
                    agg_is_int.append(False)
                    csum_f += float(avgs.sum())
                elif op == "min":
                    if is_flt:
                        mins = np.full(live, np.inf, dtype=np.float64)
                        np.minimum.at(mins, inv, v_arr.astype(np.float64))
                        agg_results.append(mins)
                        agg_is_int.append(False)
                        csum_f += float(mins.sum())
                    else:
                        mins_i = np.full(live, np.iinfo(np.int64).max, dtype=np.int64)
                        np.minimum.at(mins_i, inv, v_arr.astype(np.int64))
                        agg_results.append(mins_i)
                        agg_is_int.append(True)
                        csum_i += int(mins_i.sum())
                        csum_f += float(mins_i.sum())
                elif op == "max":
                    if is_flt:
                        maxs = np.full(live, -np.inf, dtype=np.float64)
                        np.maximum.at(maxs, inv, v_arr.astype(np.float64))
                        agg_results.append(maxs)
                        agg_is_int.append(False)
                        csum_f += float(maxs.sum())
                    else:
                        maxs_i = np.full(live, np.iinfo(np.int64).min, dtype=np.int64)
                        np.maximum.at(maxs_i, inv, v_arr.astype(np.int64))
                        agg_results.append(maxs_i)
                        agg_is_int.append(True)
                        csum_i += int(maxs_i.sum())
                        csum_f += float(maxs_i.sum())

        # Materialize ordered / limited rows if requested
        order_idx = list(range(live))
        if order_by and len(gk_cols) == 1 and len(aggs) == 1:
            desc = order_by[0][1]
            vcol = agg_results[0]
            if desc:
                order_idx.sort(key=lambda i: (-float(vcol[i]), key_tuples[i][0]))
            else:
                order_idx.sort(key=lambda i: (float(vcol[i]), key_tuples[i][0]))

        keep = min(live, limit) if limit is not None else live
        kept_idx = order_idx[:keep]

        rows_out: List[List[Any]] = []
        if keep <= 64 and len(gk_cols) == 1 and len(aggs) == 1:
            for i in kept_idx:
                val = float(agg_results[0][i])
                rows_out.append([key_tuples[i][0], val])

        exec_ms = (time.perf_counter() - t_exec0) * 1000.0
        wall_ms = (time.perf_counter() - t_wall0) * 1000.0

        res_cols: Dict[str, np.ndarray] = {}
        res_specs: List[Tuple[str, str]] = []
        if len(gk_cols) == 1 and len(aggs) == 1 and limit is not None:
            k_arr = np.array([key_tuples[i][0] for i in kept_idx], dtype=np.int64)
            v_arr = np.array([float(agg_results[0][i]) for i in kept_idx], dtype=np.float64)
            res_cols[gk_cols[0].name] = k_arr
            res_cols[aggs[0][2]] = v_arr
            res_specs = [(gk_cols[0].name, "i64"), (aggs[0][2], "f64")]

        qmeta = QueryMeta(
            total_groups=live,
            result_n_rows=keep,
            checksum_f64=csum_f,
            checksum_i64=csum_i,
            exec_ms=exec_ms,
            wall_ms=wall_ms,
            compile_ms=0.0,
            cache_hit=True,
            status=0,
        )
        out_dict: Dict[str, Any] = {
            "n_rows": keep,
            "total_groups": live,
            "checksum_f64": csum_f,
            "checksum_i64": csum_i,
            "exec_ms": exec_ms,
            "wall_ms": wall_ms,
            "wire_frame": encode_columnar(res_cols, res_specs, query_meta=qmeta),
        }
        if rows_out:
            out_dict["rows"] = rows_out
        return out_dict
