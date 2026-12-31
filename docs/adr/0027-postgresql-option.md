# ADR-0027: Make PostgreSQL selectable as the metadata DB

**Status:** Proposed
**Date:** 2026-09-29

On 2026-09-29 the user decided these three points.

- This time, only make the DB selectable. Jobs are still executed inside the api process as now, and there is still one container. Separating the worker and running on several machines go in a separate Issue.
- Provide a tool that moves current SQLite data to PostgreSQL.
- Keep a single Docker Compose file and change it to a setup that bundles PostgreSQL. Commenting parts out must bring back SQLite (the original plan was to add a separate file, but on the same day the user decided on one file).

After the handling of string columns (section 2) was added, the user approved the content of this ADR on the same day.

## Context

The local MVP (ADR-0008) saves metadata in `DATA_DIR/gakei.db` (SQLite, WAL). This is enough for an individual's PC. But when it runs on a server for several people (Docker, ADR-0016; OIDC authentication, ADR-0019), PostgreSQL becomes desirable for these reasons.

- Admins can take backups with tools they know (`pg_dump`, automatic backups in managed services).
- As the number of people writing at the same time grows, lock waits do not affect the whole DB.
- The design of the main track (ADR-0002) assumes PostgreSQL, and we can confirm ahead of time that the app works on both.

The code has been written with both in mind from the start (the `Uuid` type, `UtcDateTime` for tz-aware datetimes, `batch_alter_table` in migrations). The only dependencies on SQLite are roughly how connections are made (`db.py`, `main.py`, `backfill_embedded_meta`) and `json_extract` used in search (`domain/search.py`).

Issue [#4](https://github.com/zolgear/gakei/issues/4).

## Decision

### 1. Specifying the connection

- Add the environment variable `DATABASE_URL`. If it is not set, `DATA_DIR/gakei.db` (SQLite) is used as before. The default on personal PCs (`run.sh` / `run.bat`) does not change.
- PostgreSQL is specified in the form `postgresql://user:pass@host:5432/gakei`. The driver is psycopg 3 (`psycopg[binary]`), and `postgresql://` and `postgres://` are converted internally to `postgresql+psycopg://`.
- PostgreSQL 15 or later is supported (CI runs on 17).
- `DATA_DIR` is needed even when `DATABASE_URL` is used. Images (`assets/`, `derived/`), avatars, `secrets.json`, and the ONNX models stay in `DATA_DIR` as before.
- The connection string is not shown in logs or on the screen. If it must be shown, the password is masked (`render_as_string(hide_password=True)`).
- If PostgreSQL cannot be reached at startup, startup is aborted with a clear message (Japanese and English).
- Added 2026-10-06 (Issue #84): at startup, check whether the DB's current revision (`alembic_version`) is among the migrations of this version. If it is not (a DB migrated by a newer version of GAKEI was opened with an older one, for example after moving the image tag back), abort startup without running `upgrade head` and without touching the DB, with a clear message (Japanese and English. It shows the DB's revision and this version's number, and advises starting with the newer version or restoring from a backup made before the update). This applies to both SQLite and PostgreSQL. The check is inside `run_migrations`, and `backfill_embedded_meta` stops in the same way. `migrate_to_postgres` aborts if the source is a DB from a newer version, and `regenerate_derivatives` aborts too (so that `--prune` does not delete derived images from a newer version). `migrate_storage` only reads `blob_key` from the DB and copies, so it is not stopped.
- It cannot be changed from the settings screen (only `.env` and environment variables), because changing the DB changes where the data is.

### 2. Types and how to write them

- JSON columns are `JSONB` on PostgreSQL. The models define one type, `JSON().with_variant(JSONB(), "postgresql")`, and use it for every column, and migration `0020` changes existing PostgreSQL columns to `JSONB` (it does nothing on SQLite). This is because the `json` type cannot be compared for equality and fails in `DISTINCT` and duplicate checks.
- String columns are divided as follows. PostgreSQL rejects values longer than `VARCHAR(n)`, while SQLite ignores the length and lets them through. Until now, SQLite has in effect run with "no length limit", so we want to avoid failures only on PostgreSQL for values that come from users or outside.
  - **Strings that come from users or outside** (titles, tags, names, prompts, error messages, email addresses, workflow names, and so on) are `TEXT`. In the models they are `String` / `Text` without a length, and migration `0020` changes existing PostgreSQL columns to `TEXT` (it does nothing on SQLite). Where a length limit is needed, API input validation (`max_length` in Pydantic) rejects the value.
  - **Values determined by the code** (`status`, `kind`, `role`, `origin`, sha256, and so on) stay `VARCHAR(n)`. Their length is fixed, so it is better to notice an excess as a bug.
  - In PostgreSQL, `TEXT` and `VARCHAR(n)` are the same in storage and performance; the only difference is the length check. Indexes and unique constraints can be placed on them as they are.
- `json_extract` in search is rewritten as SQLAlchemy's `Asset.embedded_meta["prompt"].as_string()`. It becomes `json_extract` on SQLite and `->>` on PostgreSQL, so one form works on both.
- Migrations 0001 to 0019 are not rewritten. Tests check that they pass on PostgreSQL as they are.
- The following differences are reviewed across the whole code and made consistent during implementation.
  - **Transactions after a failure:** on PostgreSQL, after a unique constraint violation or similar, the same transaction cannot be used until it is rolled back. Places that catch an exception and continue are wrapped in `begin_nested()` (SAVEPOINT).
  - **Sort order:** the position of `NULL` (first in ascending order on SQLite, last on PostgreSQL) and string collation differ. Where the order shown on the screen would change, state it explicitly with `nulls_last()` or similar, or define how ties are ordered, by id for example.
  - **Case:** partial matching stays as the current `lower(...) LIKE ... ESCAPE '\'` (it gives the same result on both).
- **NUL characters (added 2026-10-01):** PostgreSQL cannot store strings containing NUL (`\u0000`) in `TEXT` / `JSONB`, and fails even when one is in a query parameter (SQLite lets it through). To make both DBs behave the same, it is handled at the entrance as follows (the shared functions are in `domain/text_safety.py`).
  - **User requests** (REST body, path, query, and form; MCP tool arguments) are rejected with a 422 (a tool error in MCP) if any string contains NUL, including nested values and dict keys. Removing it silently would save a value different from what the user sent (ComfyUI templates are not rewritten. ADR-0013). For REST, an app-wide dependency (`api/request_text.py`) applies this to every route, and it is not written in individual schemas.
  - **Text that comes from outside** (metadata embedded in uploaded images, provider responses and errors, results and errors of automatic titles and tags, IdP claims) is saved after removing NUL and replacing characters that cannot be made into UTF-8 (unpaired surrogates). Rejecting it would make recording a Run or an import fail.

### 3. Job execution

This does not change this time. The runner works inside the api process. It selects a row with `status = 'queued'`, updates it to `running` with `WHERE status = 'queued'`, and gives up if it could not take it. This way of taking a job is correct on PostgreSQL too. `SELECT ... FOR UPDATE SKIP LOCKED` and `LISTEN/NOTIFY` (ADR-0005) come in when the worker is separated.

So even with PostgreSQL, there must be only one GAKEI process (container). If two GAKEIs connect to the same DB, SSE notifications do not arrive, and the startup step that "recovers Runs left in the running state" damages the other's Runs. This constraint is written in `docs/`.

### 4. Migration tool from SQLite to PostgreSQL

```bash
uv run python -m app.tools.migrate_to_postgres --to postgresql://user:pass@host/gakei [--dry-run]
```

- The source is `DATA_DIR/gakei.db` (it can be changed with `--from`). Use it with GAKEI stopped.
- The target must be an empty DB (it aborts if there is even one GAKEI table). It creates the latest schema in the target with Alembic, copies all tables in foreign key order, and finally compares row counts. If it fails partway, everything is rolled back.
- It aborts if the source schema is not the latest (starting the current version of GAKEI once first brings it up to date).
- Image files (`DATA_DIR`) are not moved. The same `DATA_DIR` is used after the migration.
- `--dry-run` only connects to both and shows the number of rows per table.
- The original SQLite file is not deleted. To go back, remove `DATABASE_URL` and it works in its original state (data added on the PostgreSQL side after the migration does not come back).
- No tool for going back from PostgreSQL to SQLite is made.

### 5. Docker Compose

- Change `compose.yaml` to a setup that bundles a `postgres:17` service (with the named volume `gakei-pg` and a health check). Set `DATABASE_URL` for GAKEI, and make it start after PostgreSQL is up (`condition: service_healthy` in `depends_on`).
- To use SQLite, comment out the PostgreSQL service, `depends_on`, and the `DATABASE_URL` line. Comments in the file say which parts to remove.
- The DB password is set with `POSTGRES_PASSWORD` in `.env`. If it is not set, it does not start (`${POSTGRES_PASSWORD:?...}` in Compose).
- The PostgreSQL port is not published to the host.
- **Effect on people who have been using Compose:** running `docker compose up` as is after updating connects to an empty PostgreSQL, and existing data is no longer visible (the SQLite file remains in the volume `gakei-data` and is not deleted). Move it with the migration tool (section 4), or comment out the parts to keep using SQLite. We expect that almost no users run the repository's Compose file as is, so this notice goes only in the release notes (the user's decision on the same day).
- The README's `docker run` example that uses the GHCR image stays on SQLite. To connect to an external PostgreSQL, just pass `DATABASE_URL`.
- Added 2026-10-03 (ADR-0033): to use pgvector for searching image embeddings, the bundled image is replaced with `pgvector/pgvector:pg17`. It is the same major version, so existing volumes can be used as they are. GAKEI also works with an external PostgreSQL where the `vector` extension is not available (embedding search then compares everything with numpy).

### 6. Tests and CI

- If the environment variable `GAKEI_TEST_DATABASE_URL` (a connection to a PostgreSQL server) is set, tests run on PostgreSQL, creating a temporary DB for each test. Otherwise they run on SQLite as before. The default `uv run pytest` does not change.
- Add a PostgreSQL job to CI (Ubuntu, `postgres:17` in `services`, also run on PRs). It runs all backend tests on PostgreSQL.
  - Added 2026-10-03 (ADR-0033): replace the image in `services` with `pgvector/pgvector:pg17`. Tests also check that it switches to numpy when the extension is not available.
- Migration tests run `upgrade head` and `downgrade` on both DBs.

### 7. Backups

- SQLite: back up the whole `DATA_DIR`, as before.
- PostgreSQL: back up the DB with `pg_dump` or similar, and also `DATA_DIR` for the images. The DB and `DATA_DIR` must be restored as a pair. Examples go in `docs/`.

## Options Considered

### Scope

| Option | Assessment |
|---|---|
| A: Only make the DB selectable (adopted) | Changes stay within connections, types, the migration tool, and CI. The current one-container setup can be used as is |
| B: Also separate the worker (`SKIP LOCKED`, `LISTEN/NOTIFY`) | Allows several machines, but SSE delivery and the design of the runner must change, which is a large piece of work. It goes in a separate Issue |

### Driver

| Option | Assessment |
|---|---|
| A: psycopg 3 (adopted) | Works as is with synchronous SQLAlchemy (the policy in `db.py`). Prebuilt packages exist for Linux (including arm64), Windows, and macOS |
| B: psycopg2 | Mainly in maintenance, and not recommended for new use |
| C: asyncpg | Async only, so it does not fit the current synchronous sessions |

### Migration tool

| Option | Assessment |
|---|---|
| A: A tool that copies rows using GAKEI's models (adopted) | Type conversion (UUID, datetime, JSON) can be left to SQLAlchemy. Alembic creates the schema, so the result is the same as a DB created by hand |
| B: Only document the steps for an external tool (such as pgloader) | Users have to work out the type mapping. The Alembic version record is needed separately too |
| C: Provide nothing | People who have been using SQLite on a server cannot move. This is needed all the more because the Compose default becomes PostgreSQL |

## Trade-off Analysis

Only people who run GAKEI on a server use PostgreSQL, and we do not want to disturb the default on personal PCs (SQLite, no configuration). So nothing changes when `DATABASE_URL` is absent, and the differences are confined to how connections are made and to forms that work on both. The worker is not separated, so even with PostgreSQL only one GAKEI can run at a time, but this alone brings the benefits for backups and concurrent writes.

## Consequences

- `psycopg[binary]` is added to the dependencies (it is installed on personal PCs even if not used).
- Tests run on both DBs, so CI takes longer (there is only one PostgreSQL job, on Ubuntu).
- From now on, CI confirms that migrations pass on both DBs. Forms that pass only on SQLite no longer get in.
- The default DB in Compose changes from SQLite to PostgreSQL. Existing users need to migrate or comment parts out (section 5. Announced in the release notes).
- Add notes pointing to this ADR to the DB row in the comparison table of ADR-0008, and to the statements "one service" and "the DB is SQLite" in ADR-0016.
- The "PostgreSQL" of ADR-0002 becomes selectable in the self-hosted version ahead of the main track. Of the main track's JSONB, `SKIP LOCKED`, and `LISTEN/NOTIFY`, only JSONB comes in this time.

## Action Items

1. [ ] `DATABASE_URL` and how connections are made (SQLite PRAGMAs only on SQLite), and the connection check at startup
2. [ ] Switching JSON types to `JSONB` and strings from users or outside to `TEXT` (models and migration 0020), and rewriting `json_extract` in search
3. [ ] Review of missing input validation for columns changed to `TEXT`, transactions after a failure, and sort order
4. [ ] The migration tool `app.tools.migrate_to_postgres`
5. [ ] Bundling PostgreSQL in `compose.yaml` (SQLite by commenting out). The notice for existing users goes in the release notes
6. [ ] Switching the test DB (`GAKEI_TEST_DATABASE_URL`) and the PostgreSQL job in CI
7. [ ] `docs/configuration.md`, `docs/` (using PostgreSQL, backups, migration), README, CLAUDE.md, and notes in ADR-0008 / 0016
