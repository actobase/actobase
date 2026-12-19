# AI Agent RAG + Knowledge Graph + Tenant RLS Example

This standalone example shows how to model a multi-tenant AI application in one declarative Actobase schema combining relational entities, typed graph links (`rel`), vector index metadata, and strict row-level security (RLS):

1. **Declarative Multi-Model Schema (`schema.json`)** — defines `KnowledgeChunks`, `EntityEdges` (`src_chunk` / `dst_chunk` typed `rel` links), `AgentSessions`, plus `vector_indexes` (`768d` cosine), `graph_relations`, and `rls_policies`.
2. **Typed Multi-Table Bindings** — generates Python, TypeScript, and C bindings directly from `schema.json`.
3. **Tenant-Isolated Hybrid Retrieval** — quarantines adversarial cross-tenant bridge edges, executes tenant-scoped Top-K cosine retrieval + 2-hop graph expansion, and verifies `0` cross-tenant leaks.
4. **SQL Analytics + Agent Manifest Discovery** — ingests tables into `LocalDevShim`, runs per-tenant SQL rollups, and inspects Actobase's canonical MCP + OpenAPI 3.1 `agent_manifest.json`.

## Run Locally

```bash
python3 examples/ai_agent_rag_graph/run_rag_graph.py
```

Structured JSON output:

```bash
python3 examples/ai_agent_rag_graph/run_rag_graph.py --json
```

## Export MCP & OpenAPI Manifest via CLI

```bash
acto agent-manifest --format mcp --compact
acto codegen --schema examples/ai_agent_rag_graph/schema.json --out ./rag_sdk --json
```
