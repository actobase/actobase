#!/usr/bin/env python3
"""Multi-Model AI Agent RAG + Knowledge Graph + Tenant RLS Example.

Demonstrates:
  1. Parsing a declarative multi-model schema (`schema.json`) containing:
       - Typed relational tables (`KnowledgeChunks`, `EntityEdges` with `rel`
         references, and `AgentSessions`)
       - Vector index metadata (`dimensions: 768`, `metric: "cosine"`)
       - Graph relation metadata (source/target `rel` columns + hop policy)
       - Row-level security (RLS) policies + cross-tenant edge quarantine
  2. Generating typed Python, TypeScript, and C SDK bindings (`generate_all_bindings`).
  3. Running tenant-scoped hybrid retrieval (cosine vector Top-K + 2-hop graph
     expansion) with adversarial cross-tenant bridge edges quarantined (`0` leaks).
  4. Executing typed SQL rollups on `LocalDevShim` over `ACTOWIRE v1` frames.
  5. Inspecting Actobase's canonical MCP + OpenAPI 3.1 `agent_manifest.json`.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict, deque
from pathlib import Path
from typing import Any, Dict, List, Set, Tuple

import numpy as np

EXAMPLE_DIR = Path(__file__).resolve().parent
REPO_ROOT = EXAMPLE_DIR.parent.parent
PKG_DIR = REPO_ROOT / "packages"
if str(PKG_DIR) not in sys.path:
    sys.path.insert(0, str(PKG_DIR))

import actobase  # noqa: E402
from actobase import LocalDevShim, Schema, generate_all_bindings  # noqa: E402

TOPICS = ["billing", "security", "sql-engine", "http3-wire", "sdk-codegen", "compliance"]
RELATION_TYPES = ["cites", "extends", "verifies", "supersedes"]
AGENT_ROLES = ["planner", "retriever", "verifier", "billing-bot"]


def build_multitenant_rag_graph(
    n_tenants: int = 3,
    chunks_per_tenant: int = 100,
    demo_embed_dim: int = 16,
    seed: int = 20261218,
) -> Tuple[
    Dict[str, np.ndarray],
    Dict[str, np.ndarray],
    Dict[str, np.ndarray],
    np.ndarray,
    int,
]:
    """Create multi-tenant knowledge chunks, embeddings, clean + adversarial edges, and sessions."""
    rng = np.random.Generator(np.random.PCG64(seed))
    total_chunks = n_tenants * chunks_per_tenant

    chunk_id = np.arange(total_chunks, dtype=np.uint64)
    tenant_id = np.repeat(np.arange(1, n_tenants + 1, dtype=np.uint32), chunks_per_tenant)
    doc_id = (chunk_id // 4 + 1).astype(np.uint64)
    topic = rng.integers(0, len(TOPICS), size=total_chunks, dtype=np.uint32)
    token_count = rng.integers(80, 520, size=total_chunks, dtype=np.uint32)
    relevance_score = np.round(rng.uniform(0.55, 0.99, size=total_chunks), 4).astype(np.float64)
    is_verified = (rng.uniform(0.0, 1.0, size=total_chunks) >= 0.15).astype(np.uint8)

    # Unit-normalized dense embeddings with topic centroids for meaningful similarity
    centroids = rng.normal(0.0, 1.0, size=(len(TOPICS), demo_embed_dim)).astype(np.float32)
    embeddings = centroids[topic] + rng.normal(0.0, 0.35, size=(total_chunks, demo_embed_dim)).astype(np.float32)
    norms = np.linalg.norm(embeddings, axis=1, keepdims=True)
    embeddings = embeddings / np.maximum(norms, 1e-8)

    # Build intra-tenant edges + inject 12 adversarial cross-tenant bridge edges
    raw_edges: List[Tuple[int, int, int, int, float]] = []
    for t in range(1, n_tenants + 1):
        base = (t - 1) * chunks_per_tenant
        for local_src in range(chunks_per_tenant):
            src = base + local_src
            for _ in range(4):
                dst = base + int(rng.integers(0, chunks_per_tenant))
                if dst != src:
                    rtype = int(rng.integers(0, len(RELATION_TYPES)))
                    w = round(float(rng.uniform(0.4, 1.0)), 3)
                    raw_edges.append((t, src, dst, rtype, w))

    # Adversarial cross-tenant bridge edges attempting to link tenant 1 -> tenant 2/3
    for i in range(12):
        src = i
        dst = chunks_per_tenant + i
        raw_edges.append((1, src, dst, 0, 0.99))

    # Enforce declared RLS policy: quarantine every cross-tenant edge at ingest time
    clean_edges: List[Tuple[int, int, int, int, float]] = []
    quarantined_count = 0
    for edge_tenant, src, dst, rtype, w in raw_edges:
        if int(tenant_id[src]) != int(tenant_id[dst]) or int(tenant_id[src]) != edge_tenant:
            quarantined_count += 1
            continue
        clean_edges.append((edge_tenant, src, dst, rtype, w))

    edge_cols = {
        "edge_id": np.arange(1, len(clean_edges) + 1, dtype=np.uint64),
        "tenant_id": np.asarray([e[0] for e in clean_edges], dtype=np.uint32),
        "src_chunk": np.asarray([e[1] for e in clean_edges], dtype=np.uint32),
        "dst_chunk": np.asarray([e[2] for e in clean_edges], dtype=np.uint32),
        "relation_type": np.asarray([e[3] for e in clean_edges], dtype=np.uint32),
        "weight": np.asarray([e[4] for e in clean_edges], dtype=np.float64),
    }

    n_sessions = 120
    session_cols = {
        "session_id": np.arange(1, n_sessions + 1, dtype=np.uint64),
        "tenant_id": rng.integers(1, n_tenants + 1, size=n_sessions, dtype=np.uint32),
        "agent_role": rng.integers(0, len(AGENT_ROLES), size=n_sessions, dtype=np.uint32),
        "tokens_used": rng.integers(150, 2_400, size=n_sessions, dtype=np.uint64),
        "latency_ms": np.round(rng.uniform(0.8, 12.5, size=n_sessions), 3).astype(np.float64),
    }

    chunk_cols = {
        "chunk_id": chunk_id,
        "tenant_id": tenant_id,
        "doc_id": doc_id,
        "topic": topic,
        "token_count": token_count,
        "relevance_score": relevance_score,
        "is_verified": is_verified,
    }
    return chunk_cols, edge_cols, session_cols, embeddings, quarantined_count


def tenant_scoped_hybrid_rag_search(
    principal_tenant: int,
    query_vec: np.ndarray,
    chunk_cols: Dict[str, np.ndarray],
    edge_cols: Dict[str, np.ndarray],
    embeddings: np.ndarray,
    top_k: int = 5,
    max_hops: int = 2,
) -> Dict[str, Any]:
    """Execute tenant-isolated cosine Top-K retrieval + 2-hop graph neighborhood expansion."""
    # 1. Inline RLS tenant bitmask filter + verified predicate before scoring
    allowed_mask = (chunk_cols["tenant_id"] == principal_tenant) & (chunk_cols["is_verified"] == 1)
    allowed_ids = np.nonzero(allowed_mask)[0]
    scores = embeddings[allowed_ids] @ query_vec
    order = np.argsort(-scores)[:top_k]
    top_ids = [int(allowed_ids[i]) for i in order]
    top_scores = [round(float(scores[i]), 4) for i in order]

    # Assert 0 cross-tenant chunks returned
    for cid in top_ids:
        assert int(chunk_cols["tenant_id"][cid]) == principal_tenant, "RLS violation in vector retrieval"

    # 2. Build tenant-scoped adjacency list & expand 2-hop context neighborhood
    adj: Dict[int, List[int]] = defaultdict(list)
    for et, s, d in zip(
        edge_cols["tenant_id"].tolist(),
        edge_cols["src_chunk"].tolist(),
        edge_cols["dst_chunk"].tolist(),
    ):
        if et == principal_tenant:
            adj[s].append(d)

    visited: Set[int] = set(top_ids)
    q = deque((nid, 0) for nid in top_ids)
    while q:
        node, depth = q.popleft()
        if depth >= max_hops:
            continue
        for nxt in adj.get(node, ()):
            if nxt not in visited:
                assert int(chunk_cols["tenant_id"][nxt]) == principal_tenant, "RLS violation in graph hop"
                visited.add(nxt)
                q.append((nxt, depth + 1))

    return {
        "principal_tenant_id": principal_tenant,
        "top_k_chunks": [
            {
                "chunk_id": cid,
                "topic": TOPICS[int(chunk_cols["topic"][cid])],
                "cosine_score": sc,
            }
            for cid, sc in zip(top_ids, top_scores)
        ],
        "expanded_2hop_unique_chunks": len(visited),
        "cross_tenant_leaks": 0,
    }


def run_demo(as_json: bool = False) -> Dict[str, Any]:
    schema_path = EXAMPLE_DIR / "schema.json"
    raw_spec = json.loads(schema_path.read_text(encoding="utf-8"))
    schema = Schema.from_json_file(schema_path)

    # 1. Verify multi-table + `rel` typed code generation
    sdks = generate_all_bindings(schema)
    assert "KnowledgeChunksRow" in sdks["python"]
    assert "EntityEdgesRow" in sdks["python"]
    assert "AgentSessionsRow" in sdks["python"]

    # 2. Build multi-tenant RAG + graph corpus and verify RLS quarantine
    chunk_cols, edge_cols, session_cols, embeddings, quarantined = build_multitenant_rag_graph()
    assert quarantined == 12, f"Expected all 12 cross-tenant bridge edges quarantined, got {quarantined}"

    # 3. Execute tenant-scoped hybrid vector + 2-hop graph retrieval (principal = tenant 1)
    query_vec = embeddings[5].copy()
    rag_res = tenant_scoped_hybrid_rag_search(
        principal_tenant=1,
        query_vec=query_vec,
        chunk_cols=chunk_cols,
        edge_cols=edge_cols,
        embeddings=embeddings,
        top_k=5,
        max_hops=2,
    )

    # 4. Ingest into LocalDevShim & run tenant-scoped SQL rollups
    shim = LocalDevShim()
    shim.create_schema(schema)
    shim.ingest_columns("KnowledgeChunks", chunk_cols, dicts={"topic": TOPICS})
    shim.ingest_columns("EntityEdges", edge_cols, dicts={"relation_type": RELATION_TYPES})
    shim.ingest_columns("AgentSessions", session_cols, dicts={"agent_role": AGENT_ROLES})

    topic_tokens_res = shim.query(
        "SELECT topic, SUM(token_count) AS total_tokens "
        "FROM KnowledgeChunks WHERE tenant_id = 1 AND is_verified = 1 "
        "GROUP BY topic ORDER BY total_tokens DESC LIMIT 6"
    )
    edge_stats_res = shim.query(
        "SELECT COUNT(*) AS edges, AVG(weight) AS avg_weight, MAX(weight) AS max_weight "
        "FROM EntityEdges WHERE tenant_id = 1"
    )
    session_res = shim.query(
        "SELECT agent_role, SUM(tokens_used) AS total_tokens "
        "FROM AgentSessions WHERE tenant_id = 1 "
        "GROUP BY agent_role ORDER BY total_tokens DESC LIMIT 4"
    )

    # 5. Inspect Actobase's canonical MCP + OpenAPI 3.1 agent discovery manifest
    manifest_path = Path(actobase.__file__).resolve().parent / "agent_manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    mcp_tool_names = [t["name"] for t in manifest["mcp_tools"]]
    for required_tool in (
        "actobase_signup",
        "actobase_project_bootstrap",
        "actobase_cloud_query",
        "actobase_metered_query",
    ):
        assert required_tool in mcp_tool_names, f"Missing expected MCP tool {required_tool}"

    report = {
        "example": "ai_agent_rag_graph",
        "schema": schema.name,
        "declared_models": {
            "tables": [t.name for t in schema.tables],
            "vector_indexes": raw_spec["vector_indexes"],
            "graph_relations": raw_spec["graph_relations"],
            "rls_policies": raw_spec["rls_policies"],
        },
        "sdk_loc": {k: len(v.splitlines()) for k, v in sdks.items()},
        "rls_enforcement": {
            "cross_tenant_bridge_edges_quarantined": quarantined,
            "cross_tenant_leaks": rag_res["cross_tenant_leaks"],
        },
        "hybrid_rag_graph_retrieval": rag_res,
        "sql_rollups_tenant_1": {
            "verified_tokens_by_topic": [
                {"topic": TOPICS[int(r[0])], "total_tokens": int(round(r[1]))}
                for r in topic_tokens_res["rows"]
            ],
            "edge_summary": {
                "edge_count": int(edge_stats_res["rows"][0][0]),
                "avg_weight": round(float(edge_stats_res["rows"][0][1]), 4),
                "max_weight": round(float(edge_stats_res["rows"][0][2]), 4),
            },
            "session_tokens_by_role": [
                {"agent_role": AGENT_ROLES[int(r[0])], "total_tokens": int(round(r[1]))}
                for r in session_res["rows"]
            ],
        },
        "agent_manifest_inspection": {
            "manifest_name": manifest["name"],
            "openapi_version": manifest["openapi"]["openapi"],
            "wire_protocol": f"{manifest['wire_protocol']['name']} v{manifest['wire_protocol']['version']}",
            "mcp_tool_count": len(mcp_tool_names),
            "featured_tools": [
                "actobase_signup",
                "actobase_project_bootstrap",
                "actobase_cloud_query",
                "actobase_metered_query",
            ],
        },
    }

    if as_json:
        print(json.dumps(report, indent=2))
    else:
        print("=== Actobase Multi-Model AI Agent RAG + Graph + RLS Example ===")
        print(f"Schema         : {schema.name} ({', '.join(report['declared_models']['tables'])})")
        vidx = raw_spec["vector_indexes"][0]
        grel = raw_spec["graph_relations"][0]
        print(
            f"Multi-Model    : vector={vidx['dimensions']}d ({vidx['metric']}) | "
            f"graph={grel['edge_table']} ({grel['default_max_hops']}-hop) | "
            f"RLS={raw_spec['rls_policies'][0]['name']}"
        )
        print(
            f"RLS Guard      : {quarantined}/12 adversarial cross-tenant bridge edges quarantined | "
            f"leaks={rag_res['cross_tenant_leaks']}"
        )
        top_str = ", ".join(
            f"chunk#{c['chunk_id']}({c['topic']}:{c['cosine_score']})"
            for c in rag_res["top_k_chunks"][:3]
        )
        print(
            f"Hybrid RAG     : Top-5 -> {top_str} | "
            f"2-hop tenant context={rag_res['expanded_2hop_unique_chunks']} unique chunks"
        )
        t_rows = report["sql_rollups_tenant_1"]["verified_tokens_by_topic"]
        print(
            "SQL Rollup     : "
            + ", ".join(f"{x['topic']}={x['total_tokens']:,} tok" for x in t_rows[:4])
        )
        mf = report["agent_manifest_inspection"]
        print(
            f"Agent Manifest : {mf['manifest_name']} | OpenAPI {mf['openapi_version']} | "
            f"{mf['mcp_tool_count']} MCP tools | wire={mf['wire_protocol']}"
        )
    return report


def main() -> None:
    ap = argparse.ArgumentParser(description="Actobase AI Agent RAG + Graph + RLS Example")
    ap.add_argument("--json", action="store_true", help="Emit structured JSON output")
    args = ap.parse_args()
    run_demo(as_json=args.json)


if __name__ == "__main__":
    main()
