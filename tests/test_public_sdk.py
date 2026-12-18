"""Standalone test suite for the public IP-safe Actobase SDK, ACTOWIRE v1 codec, CLI, and site."""

from __future__ import annotations

import importlib.util
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

REPO_ROOT = Path(__file__).resolve().parent.parent
PKG_PARENT = REPO_ROOT / "packages"
if str(PKG_PARENT) not in sys.path:
    sys.path.insert(0, str(PKG_PARENT))

from actobase import (
    ACTOWIRE_MAGIC,
    Column,
    LocalDevShim,
    QueryMeta,
    Schema,
    Table,
    decode_columnar,
    decode_row_structs,
    encode_columnar,
    encode_row_structs,
    generate_all_bindings,
    schema_hash,
)
from actobase.cli import main as cli_main


def _sample_schema() -> Schema:
    return Schema(
        name="LedgerDemo",
        tables=[
            Table(
                name="Ledger",
                pk="id",
                columns=[
                    Column("id", "u64"),
                    Column("tier", "u32", card_hint=8),
                    Column("region", "dict_str", card_hint=4),
                    Column("amount", "i64"),
                    Column("score", "f64", nullable=True),
                ],
            )
        ],
    )


def test_actowire_columnar_and_row_struct_roundtrip() -> None:
    sc = _sample_schema()
    tbl = sc.get_table("Ledger")
    cols = {
        "id": np.array([1, 2, 3, 4], dtype=np.uint64),
        "tier": np.array([1, 2, 1, 3], dtype=np.uint32),
        "region": np.array([0, 1, 0, 2], dtype=np.uint32),
        "amount": np.array([100, 250, -50, 400], dtype=np.int64),
        "score": np.array([90.5, 88.0, 0.0, 95.25], dtype=np.float64),
    }
    dicts = {"region": ["us-east", "eu-west", "ap-south"]}
    valid = {"score": np.array([True, True, False, True], dtype=np.bool_)}
    qmeta = QueryMeta(total_groups=3, result_n_rows=3, checksum_f64=700.0, checksum_i64=700, exec_ms=0.12)

    frame = encode_columnar(cols, tbl, dicts=dicts, valid_masks=valid, query_meta=qmeta)
    assert frame[:4] == ACTOWIRE_MAGIC
    assert schema_hash(tbl) != 0

    batch = decode_columnar(frame, copy=False)
    meta_dec = batch.query_meta
    assert meta_dec is not None
    assert meta_dec.total_groups == 3
    assert abs(meta_dec.checksum_f64 - 700.0) < 1e-9

    assert batch.n_rows == 4
    assert np.array_equal(batch.columns["amount"], cols["amount"])
    assert batch.dicts["region"] == dicts["region"]
    assert np.array_equal(batch.valid_masks["score"], valid["score"])

    row_frame = encode_row_structs(cols, tbl, dicts=dicts, valid_masks=valid)
    row_batch = decode_row_structs(row_frame, copy=False)
    assert row_batch.n_rows == 4
    assert np.array_equal(row_batch.columns["id"], cols["id"])
    assert np.array_equal(row_batch.columns["amount"], cols["amount"])


def test_bindings_codegen_and_syntax() -> None:
    sc = _sample_schema()
    files = generate_all_bindings(sc)
    assert set(files.keys()) == {"python", "typescript", "c11"}

    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        py_p = tmp / "ledger_bindings.py"
        ts_p = tmp / "ledger_bindings.ts"
        c_p = tmp / "ledger_bindings.h"
        py_p.write_text(files["python"], encoding="utf-8")
        ts_p.write_text(files["typescript"], encoding="utf-8")
        c_p.write_text(files["c11"], encoding="utf-8")

        # Import generated Python bindings cleanly
        spec = importlib.util.spec_from_file_location("ledger_bindings", py_p)
        assert spec and spec.loader
        mod = importlib.util.module_from_spec(spec)
        sys.modules["ledger_bindings"] = mod
        spec.loader.exec_module(mod)
        assert hasattr(mod, "LedgerRow")
        assert hasattr(mod, "ActoClient")

        # Verify generated ActoClient.query() signature matches ActoCloudClient.query()
        import inspect
        from actobase import ActoCloudClient

        sig = inspect.signature(ActoCloudClient.query)
        assert "flags" in sig.parameters, "ActoCloudClient.query must accept flags kwarg"
        assert "flags" in files["python"]
        assert "m.colFlags & 0x01" in files["typescript"]

        # Validate C11 header syntax when gcc is available
        if shutil.which("gcc"):
            c_src = tmp / "check.c"
            c_src.write_text('#include "ledger_bindings.h"\nint main(void) { return 0; }\n', encoding="utf-8")
            proc = subprocess.run(
                ["gcc", "-std=c11", "-Wall", "-Wextra", "-fsyntax-only", "-I", str(tmp), str(c_src)],
                capture_output=True,
                text=True,
                check=False,
            )
            assert proc.returncode == 0, f"Generated C11 header failed syntax check: {proc.stderr}"


def test_local_shim_and_cli_workflow(capsys=None) -> None:
    with tempfile.TemporaryDirectory() as td:
        proj = Path(td) / "demo"
        out_dir = proj / "generated"

        assert cli_main(["init", str(proj), "--name", "ActoPublicDemo", "--json"]) == 0
        schema_p = proj / "acto.schema.json"
        data_p = proj / "sample_data.json"
        sql_p = proj / "starter_query.sql"
        assert schema_p.is_file() and data_p.is_file() and sql_p.is_file()

        assert cli_main(["codegen", "--schema", str(schema_p), "--out", str(out_dir), "--json"]) == 0
        assert any(out_dir.glob("*.py"))
        assert any(out_dir.glob("*.ts"))
        assert any(out_dir.glob("*.h"))

        assert (
            cli_main(
                [
                    "local-run",
                    "--schema",
                    str(schema_p),
                    "--data",
                    str(data_p),
                    "--sql-file",
                    str(sql_p),
                    "--json",
                ]
            )
            == 0
        )

        mf_out = proj / "manifest.json"
        assert cli_main(["agent-manifest", "--format", "full", "--out", str(mf_out)]) == 0
        mf = json.loads(mf_out.read_text(encoding="utf-8"))
        assert len(mf["mcp_tools"]) >= 5
        assert mf["openapi"]["openapi"].startswith("3.1")
        tool_map = {t["name"]: t for t in mf["mcp_tools"]}
        assert "actobase_cloud_query" in tool_map
        assert "actobase_cloud_roundtrip" not in tool_map
        cq = tool_map["actobase_cloud_query"]
        assert cq["ip_safe"] is True
        assert cq["outputSchema"]["properties"]["mode"]["const"] == "cloud_query"
        assert "nthreads" not in cq["inputSchema"]["properties"]

        # Direct LocalDevShim check
        shim = LocalDevShim()
        sc = Schema.from_json_file(schema_p)
        shim.create_schema(sc)
        rows = json.loads(data_p.read_text(encoding="utf-8"))
        reg_vals = sorted({r["region"] for r in rows})
        reg_map = {v: i for i, v in enumerate(reg_vals)}
        shim.ingest_columns(
            "Ledger",
            {
                "id": np.array([r["id"] for r in rows], dtype=np.uint64),
                "tier": np.array([r["tier"] for r in rows], dtype=np.uint32),
                "region": np.array([reg_map[r["region"]] for r in rows], dtype=np.uint32),
                "amount": np.array([r["amount"] for r in rows], dtype=np.int64),
                "score": np.array([r["score"] for r in rows], dtype=np.float64),
            },
            dicts={"region": reg_vals},
        )
        res = shim.query(sql_p.read_text(encoding="utf-8").strip())
        assert res["n_rows"] == 4
        assert res["total_groups"] == 4


def test_zero_internal_ip_or_local_path_leaks() -> None:
    forbidden_patterns = [
        r"/home/[a-zA-Z0-9_-]+/",
        r"/mnt/backup26",
        r"actoc\.schema_ir",
        r"actoc\.sql_jit",
        r"cloud\.h3_server",
        r"actobase_rt\.c",
        r"submission/db-benchmark",
        r"workgraph",
    ]
    rx = re.compile("|".join(forbidden_patterns))
    skip_dirs = {".git", "__pycache__", ".pytest_cache"}
    for p in REPO_ROOT.rglob("*"):
        if any(part in skip_dirs for part in p.parts):
            continue
        if p.is_file() and p.suffix in {".py", ".ts", ".h", ".c", ".md", ".json", ".html", ".css", ".js", ".txt", ".toml"}:
            if p.name == "test_public_sdk.py":
                continue
            txt = p.read_text(encoding="utf-8", errors="ignore")
            m = rx.search(txt)
            assert m is None, f"Forbidden internal pattern {m.group(0)!r} leaked in {p.relative_to(REPO_ROOT)}"


if __name__ == "__main__":
    test_actowire_columnar_and_row_struct_roundtrip()
    test_bindings_codegen_and_syntax()
    test_local_shim_and_cli_workflow()
    test_zero_internal_ip_or_local_path_leaks()
    print("PUBLIC_SDK_TESTS_OK")
