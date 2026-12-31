# ADR-0008: Local MVP (OpenAI API directly / local FS + SQLite)

**Status:** Proposed
**Date:** 2026-09-21

## Context

The main track (ADR-0002 to 0007) assumes Azure OpenAI, Entra ID, Blob Storage, PostgreSQL, and a worker in a separate process. A setup that cannot generate a single image until all of these are in place is too heavy for checking how the UI and the API behave. Open questions also remain (such as whether the service is available in the Japan regions).

So a local MVP that runs with only an OpenAI API token is built first. The purpose is to get the following working early, in a form that can actually be used: Generate with every parameter of gpt-image-2.5, 4K preview, and the flow of reusing a result in Edit (including drawing masks).

This MVP is not disposable; it becomes the foundation of the main track.

## Decision

The data model of ADR-0003 (`asset` / `run` / `run_input`) and the `ImageProvider` of ADR-0005 are used from the start. Only the mechanisms for storage, authentication, and job execution are simplified, and the points to be swapped are contained behind interfaces.

| Item | Main track (ADR) | Local MVP | How to return to the main track |
|---|---|---|---|
| Provider | Azure OpenAI + managed identity (ADR-0005, 0006) | OpenAI API + API key (`.env` or the settings on screen; server side only; ADR-0012) | Add an implementation of `ImageProvider`. Everything except creating the client is shared |
| Image storage | Azure Blob (ADR-0004) | Local FS. The key rule `assets/{first 2 characters of sha256}/{sha256}.{extension}` is the same (note 2026-09-30: ADR-0026 changed the key rule, and with ADR-0028, `STORAGE_BACKEND` can also select Azure Blob Storage / S3-compatible storage; the default when unspecified is still the local FS) | Swap the implementation of `AssetStore` |
| DB | PostgreSQL / JSONB (ADR-0002) | SQLite (WAL). SQLAlchemy's `JSON` / `Uuid` types support both (note 2026-09-29: with ADR-0027, specifying `DATABASE_URL` can also select PostgreSQL; the default when unspecified is still SQLite) | Change the connection URL and run Alembic again on PostgreSQL |
| Job execution | Worker in a separate process + `SKIP LOCKED` (ADR-0005) | asyncio tasks in the api process. The `run` rows are the queue, the same as in the main track | Split the runner out into a separate command |
| Progress notification | `LISTEN/NOTIFY` → SSE | In-process pub/sub → SSE. The interface seen from the browser is the same | Swap the pub/sub implementation |
| Interrupted `running` | Return to `queued` at startup | Set to `failed` + `error_code = interrupted` at startup | Switch with a setting |
| Rate limiting | Token bucket per deployment | Not built. 429s are left to the SDK's retries (note 2026-12-31: ADR-0065 added concurrency and per-minute limits) | Add on the worker side |
| Authentication and audit records | Easy Auth, `audit_event`, DB role restrictions (ADR-0006) | None. Listens only on `127.0.0.1` by default | Implement ADR-0006 |

Not built in the MVP: projects, `created_by`, pick/reject (`asset_mark`), tags, audit events. All of these can be added later (adding columns and tables is enough).

### Deletion (added 2026-09-22)

Following rule 2 of ADR-0003 (only soft deletion with `deleted_at`), deletion is provided in the following scope.

- **Deleting an Asset:** sets `asset.deleted_at`. It disappears from the stock and lists and can no longer be used as input for new Runs. The original and derived files are not deleted (because they appear in the provenance of other Runs). It can still be referred to from the Run details and the lineage graph as "Deleted".
- **Deleting a Run:** `run.deleted_at` is added and set. The Run disappears from the history. Its output Assets are soft-deleted at the same time (to match what people expect from "delete generation history"). Other columns of `run` / `run_input` do not change. Only Runs in a final state (succeeded / failed / canceled) can be deleted. Running and waiting Runs must be canceled first.
  - **The only entry is the history list (added 2026-09-23):** a Run cannot be deleted from the Generated details (the page, or the inspector of the lineage graph). Deleting while the image is not visible invites mistakes, and deleting the middle of a lineage graph goes against the purpose of this app (keeping provenance). A Run whose outputs are used as inputs of other Runs can also be deleted, but the confirmation dialog warns with the number of such Runs.
- **Restoring an Asset (added 2026-09-22):** a soft-deleted Asset can be restored by clearing `deleted_at`. However, it cannot be restored if the Run that produced it has been deleted (deleting a Run removes its outputs together, so this keeps things consistent). Restoring a Run is not built.
- Physical deletion and recording in audit events are handled in the main track (ADR-0006).

What the MVP also observes:
- Base64 is not passed to the browser and not put in the DB (ADR-0004).
- Originals are immutable. Derived images (512px thumbnail and 2048px preview in WebP) are made separately (ADR-0004).
- Serving has a single path, `GET /api/assets/{id}/content?variant=thumb|preview|original` (ADR-0004).
- Runs are append-only. Re-running and changing parameters create a new Run (ADR-0003).
- `run.params` stores the values sent to the API as they are (ADR-0003).
- Failed Runs are also kept. A content refusal is `failed` + `error_code = contentFilter` (ADR-0005).
- Partial images do not become Assets (ADR-0005).

## Options Considered

| Option | Evaluation |
|---|---|
| A: FastAPI + local FS + SQLite (adopted) | The only thing needed to start is the API key in `.env`. Most of the code carries over to the main track |
| B: Browser only (IndexedDB, calling OpenAI directly) | The lightest, but the API key is in the browser. Almost nothing carries over to the main track (FastAPI) |
| C: FastAPI + local FS + PostgreSQL (Docker) | The easiest DB migration, but the MVP has more startup steps and parts |
| D: A disposable prototype (no data model) | Fast, but cannot verify the central part, recording the lineage |

## Trade-off Analysis

The differences between SQLite and PostgreSQL (`JSONB`, `SKIP LOCKED`, `LISTEN/NOTIFY`) do not matter in the MVP, which has a single process and a single user. The places where they show are confined to `db.py`, `worker/`, and `domain/storage.py`, and do not leak into the domain and API layers.

Interrupted `running` Runs are not returned to `queued` because development restarts often with `--reload`. If they were executed again automatically, charges would occur without anyone noticing. Re-running from the UI as a new Run is enough, and it is consistent with the rules of ADR-0003.

The lack of authentication is compensated for by listening only on `127.0.0.1` by default. To use it from another device, use SSH port forwarding or change `HOST` explicitly.

## Consequences

- Just putting an API key in `.env` is enough to try everything from Generate to Edit.
- The audit requirements (ADR-0006) are not met. Use in production or shared environments comes after the main track is implemented.
- No procedure is provided for migrating the MVP's data (SQLite and `data/`) to the main track. It will be considered when it becomes necessary.
- Model names and parameters may differ between OpenAI and Azure OpenAI. Differences are contained in `capabilities()`.

## Action Items

1. [ ] Check against the real API whether `stream` and `n > 1` can be combined, `partial_images` in Edit, and the actual error code on a content refusal
2. [ ] Measure the actual size and generation time of a 4K PNG (also covers Action Item 1 of ADR-0004)
3. [ ] When moving to the main track, mark this ADR as Superseded
