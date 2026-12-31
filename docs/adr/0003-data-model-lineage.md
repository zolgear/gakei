# ADR-0003: Data model: a generation graph of Assets and Runs

**Status:** Proposed
**Date:** 2026-09-21

## Context

The core of this tool is the record of what was made from what. The requirements are:

- Keep track of the source images used in an Edit (uploaded images, past results, masks).
- One run can output several images (`n` from 1 to 10).
- An Edit can take up to 16 input images. So there is not always a single parent, and **the generations form a directed acyclic graph (DAG), not a tree**.
- The records serve as an audit trail and must not be rewritten later.
- Runs on other providers, such as ComfyUI, should be recorded in the same form in the future.

## Decision

Build a bipartite graph from two kinds of nodes: **Asset**, which is an image itself, and **Run**, which is one API execution.

```
Asset (input) ──RunInput──▶ Run ──produced_by──▶ Asset (output)
```

### Tables (outline)

| Table | Main columns | Notes |
|---|---|---|
| `project` | id, name, owner_id, created_at | Unit of organization |
| `asset` | id, project_id, kind (`upload` / `generated` / `mask` / `sketch`), sha256, blob_key, mime, width, height, bytes, produced_by_run_id (nullable), output_index, source_asset_id (nullable. The base of a sketch drawn over an image. ADR-0010), created_by, created_at, deleted_at | The binary is immutable. Assets with the same sha256 share a blob |
| `run` | id, project_id, batch_id (nullable), provider, model, deployment, operation (`generate` / `edit`), prompt, params (JSONB), status, error_code, error_message, usage (JSONB), provider_request_id, created_by, queued_at, started_at, finished_at | The full record of an execution. Failures are kept too |
| `run_input` | run_id, asset_id, role (`image` / `mask` / `reference`), position | The `image` at position 0 is the "primary parent" |
| `asset_mark` | asset_id, user_id, flag (`pick` / `reject`), rating, note | Picked or rejected. Not part of the audit trail, so it can be updated |
| `tag`, `asset_tag` | | Free-form labels |
| `audit_event` | See ADR-0006 | |

### Rules

1. `run`, `run_input`, and the provenance columns of `asset` are **append-only**. The only UPDATEs are transitions of the execution state, such as `run.status`. The final prompt from ComfyUI (`run.text_outputs`) is included in this exception, as a result written exactly once on completion (added 2026-09-30. ADR-0030).
2. Deletion is only a soft delete with `deleted_at`. If an Asset is an input of another Run, its blob is not deleted either.
3. Trying again with a different prompt creates **a new Run**; it does not update the existing one. "Re-run" and "run with changed parameters" in the UI always create new Runs.
4. `params` stores the values sent to the API as they are. Provider-specific items do not become columns.
5. The generation tree view follows only the parent at `run_input.position = 0` and draws a tree. Other inputs are shown separately as "references".
6. A derived image made inside the app without going through the API (a sketch drawn over an image) points to its base Asset with `asset.source_asset_id`. The lineage graph draws it as an edge from the base to the derived Asset, and follows it like a primary parent (added 2026-09-23. ADR-0010).
7. If an uploaded PNG has GAKEI lineage embedded in it and matches an Asset in the same instance by content, the existing Asset is used and no new row is created. If it does not match, a new `upload` Asset is created, and the append-only columns `origin_asset_id` (nullable) and `origin_meta` (the content that was read; self-declared) record it. The lineage graph draws the edge from `origin_asset_id` as "unverified" (added 2026-09-24. ADR-0014).
8. Generation metadata embedded in an image by other image generation tools (Stable Diffusion WebUI, ComfyUI, NovelAI, and so on) or by C2PA is read when an `upload` is imported and recorded in the append-only column `embedded_meta` (nullable; self-declared). It is not written to `run` / `run_input`, and the screen only shows it as "unverified" (added 2026-09-26. ADR-0018).
9. A Run imported from a lineage ZIP (ADR-0037) is not a record that this GAKEI called the API. It is created as a new row with `run.origin = 'import'` (the status is the one at export time, nothing is executed, and `created_by_user_id` is the user who imported it). The original Run's ID, the display name of who ran it, and its dates go in the append-only table `run_import`. The screen shows an "Imported" mark and an "unverified" explanation, and these Runs are not counted in totals such as cost (added 2026-10-07. ADR-0037).
10. An input image made by arranging several images inside the app (`kind = composite`, ADR-0050) points to its source Assets with `asset_composition_source` (append-only). The lineage graph draws edges from the sources to the arranged result and follows the source at `position = 0` as the primary parent. The other sources are drawn as references.

### Query that traces generations (example)

```sql
WITH RECURSIVE lineage AS (
  SELECT a.id, a.produced_by_run_id, 0 AS depth FROM asset a WHERE a.id = :asset_id
  UNION ALL
  SELECT p.id, p.produced_by_run_id, l.depth + 1
  FROM lineage l
  JOIN run_input ri ON ri.run_id = l.produced_by_run_id AND ri.role = 'image'
  JOIN asset p ON p.id = ri.asset_id
)
SELECT * FROM lineage;
```

## Options Considered

### Option A: Give the image table a `parent_id` (adjacency list)
**Pros:** The simplest. Showing a tree is easy.
**Cons:** Cannot represent multiple inputs. Hard to express that several images from one execution belong to the same execution. Prompts and parameters are duplicated on every image. Failed executions (no output) cannot be recorded.

### Option B: A bipartite graph of Assets and Runs (adopted)
**Pros:** Represents multiple inputs, multiple outputs, and failed executions naturally. The Run becomes the unit of the audit trail.
**Cons:** More tables. The tree view needs the "primary parent" convention.

### Option C: A graph database (Neo4j, Cosmos DB Gremlin)
**Pros:** Path queries are easy to write.
**Cons:** Adds a part. At this scale, recursive CTEs in PostgreSQL are enough.

## Trade-off Analysis

A is easy at first, but soon breaks down on Edit's multiple inputs and the audit trail requirement. Migrating later would mean rebuilding the provenance data, which is expensive. B takes a little more work from the start, but the shape of the model matches how the API really works (one request = multiple inputs and multiple outputs).

We do not create a separate concept of a "version". The versions of an image are its siblings from the same parent and their descendants, and they can be derived from the graph.

## Consequences

- The Run alone is enough to read the audit trail.
- Mass production is bundled with `batch_id` (Phase 2). The model does not need to change.
- Storage keeps growing. A retention policy is needed separately (an open question).
- When ComfyUI is supported, putting the workflow JSON in `params` records it in the same form.

## Action Items

1. [ ] Create the initial Alembic migration
2. [ ] Consider whether to restrict UPDATE / DELETE on `run` / `run_input` with DB privileges or triggers
