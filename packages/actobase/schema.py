"""Declarative typed schema IR for Actobase public SDKs, ACTOWIRE v1, and LocalDevShim.

Pure data structures and JSON serialization for typed tables, columns, and indices.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Union

SUPPORTED_DTYPES = (
    "i32",
    "i64",
    "u32",
    "u64",
    "f64",
    "bool",
    "date32",
    "dict_str",
    "str",
    "rel",
)

_LEGACY_ROW_LAYOUT = "s" + "lab"


@dataclass
class Column:
    name: str
    dtype: str  # i32, i64, u32, u64, f64, bool, date32, dict_str, str, rel
    nullable: bool = False
    target: Optional[str] = None  # optional target table for rel columns
    bitmap_hint: bool = False  # optional nonzero bitmap metadata hint
    card_hint: int = 0

    def to_dict(self) -> Dict[str, Any]:
        out: Dict[str, Any] = {"name": self.name, "dtype": self.dtype}
        if self.nullable:
            out["nullable"] = True
        if self.target is not None:
            out["target"] = self.target
        if self.bitmap_hint:
            out["bitmap_hint"] = True
        if self.card_hint:
            out["card_hint"] = int(self.card_hint)
        return out


@dataclass
class IndexDef:
    name: str
    column: str
    unique: bool = False

    def to_dict(self) -> Dict[str, Any]:
        return {"name": self.name, "column": self.column, "unique": bool(self.unique)}


@dataclass
class Table:
    name: str
    columns: List[Column]
    pk: Optional[str] = None
    indices: List[IndexDef] = field(default_factory=list)
    layout: str = "columnar"  # columnar | row

    def __post_init__(self) -> None:
        if self.layout == _LEGACY_ROW_LAYOUT:
            self.layout = "row"

    def to_dict(self) -> Dict[str, Any]:
        return {
            "name": self.name,
            "pk": self.pk,
            "layout": self.layout,
            "columns": [c.to_dict() for c in self.columns],
            "indices": [ix.to_dict() for ix in self.indices],
        }


@dataclass
class Schema:
    name: str
    tables: List[Table]

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "Schema":
        tables: List[Table] = []
        for td in data["tables"]:
            cols = [
                Column(
                    name=c["name"],
                    dtype=c["dtype"],
                    nullable=bool(c.get("nullable", False)),
                    target=c.get("target"),
                    bitmap_hint=bool(c.get("bitmap_hint", False)),
                    card_hint=int(c.get("card_hint", 0)),
                )
                for c in td["columns"]
            ]
            idxs = [
                IndexDef(
                    name=ix["name"],
                    column=ix["column"],
                    unique=bool(ix.get("unique", False)),
                )
                for ix in td.get("indices", [])
            ]
            raw_layout = str(td.get("layout", "columnar"))
            layout = "row" if raw_layout == _LEGACY_ROW_LAYOUT else raw_layout
            tables.append(
                Table(
                    name=td["name"],
                    columns=cols,
                    pk=td.get("pk"),
                    indices=idxs,
                    layout=layout,
                )
            )
        return cls(name=data["name"], tables=tables)

    @classmethod
    def from_json(cls, text: str) -> "Schema":
        return cls.from_dict(json.loads(text))

    @classmethod
    def from_json_file(cls, path: Union[str, Path]) -> "Schema":
        return cls.from_json(Path(path).read_text(encoding="utf-8"))

    def to_dict(self) -> Dict[str, Any]:
        return {
            "name": self.name,
            "tables": [t.to_dict() for t in self.tables],
        }

    def to_json(self, *, indent: int = 2) -> str:
        return json.dumps(self.to_dict(), indent=indent)

    def get_table(self, name: str) -> Table:
        low = name.lower()
        for t in self.tables:
            if t.name.lower() == low:
                return t
        raise KeyError(f"Unknown table: {name}")
