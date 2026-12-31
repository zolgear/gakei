# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What we are building

GAKEI is a self-hosted web tool for OpenAI's image API (Generate / Edit). It has generation and editing forms, a 4K viewer, masks and sketches, run history, lineage, prompt sets, optional OIDC authentication with an admin role, and a Docker image (GHCR). It consists of `backend/` (FastAPI + SQLAlchemy. Metadata is in SQLite by default; `DATABASE_URL` switches to PostgreSQL. ADR-0027, `docs/postgresql.md`. Images are on the local FS under `data/` by default; `STORAGE_BACKEND` switches to Azure Blob or S3-compatible storage. ADR-0028, `docs/object-storage.md`) and `frontend/` (a React + TypeScript + Vite SPA whose build output is served by FastAPI). The name is GAKEI (uppercase when displayed; identifiers such as package names and localStorage keys use lowercase `gakei`).

Design decisions are in `docs/adr/`. Before starting work, read `docs/adr/README.md` (the index) and the ADRs related to the task. Hosting for organizations on Azure (ADR-0002 to 0007) is designed but not started.

## Language

English is the primary language of this repository (ADR-0015, amended 2026-12-31).

- **Commit messages, PR titles, and PR descriptions:** English. Keep the type prefixes (`feat:`, `fix:`, `docs:`, `chore:`).
- **Code comments and docstrings, including tests:** write new ones in English.
- **Docs, including ADRs:** English.
- **Existing Japanese comments are migrated gradually.** When you change a comment, rewrite that comment in English. Do not mass-translate unrelated files as part of another change. The documents are done: outside `docs/ja/`, every document is in English.
- **User guides in `docs/` come in pairs:** `docs/<name>.md` (English, the source) and `docs/ja/<name>.md` (Japanese). The README works the same way (`README.md` and `docs/ja/README.md`). When you change one, change the other in the same PR. Write the Japanese in the polite style (です・ます). Keep the README short: what GAKEI is for, who it is for, and links. Setup steps, feature details, and development rules go in `docs/`. `docs/development.md`, `docs/release.md`, `docs/localization.md`, and `docs/adr/` are English only: do not add Japanese versions.
- **UI strings and server messages** are not affected: they stay in Japanese and English, with Japanese as the source (see "Structure").

## Commands

Starting GAKEI as a user would (from the repository root. ADR-0012):

```bash
./run.sh [--port P] [--data-dir DIR] [--no-browser]   # run.bat on Windows. Sets up uv; backend/app/launch.py builds the frontend only when needed, then starts the server
FAKE_PROVIDER=1 DATA_DIR=$(mktemp -d) PORT=8792 ./run.sh --no-browser   # for checking (no charges, does not touch real data)
```

Backend (`backend/`, managed with uv, Python 3.12):

```bash
uv run pytest -q                          # all tests (-n auto to parallelize)
uv run pytest -q tests/test_lineage.py    # one file
uv run pytest -q -k cancel                # filter by name
uv run ruff check . && uv run ruff format --check .
uv run python -m app                      # start (uses HOST / PORT / OPENAI_BASE_URL etc. from .env. Default 127.0.0.1:8000)
FAKE_PROVIDER=1 DATA_DIR=$(mktemp -d) uv run python -m app   # start without charges (dummy images)
uv run python -m app.tools.export_openapi <output path>        # write the OpenAPI schema without starting the server
uv run python -m app.tools.export_mod_schema <output path|->  # write the JSON Schema of the Mod contract (ADR-0051. docs/mods.md)
uv run python -m app.tools.third_party_notices <output path|->  # write the third-party license notices (ADR-0021)
uv run python -m app.tools.backfill_embedded_meta --dry-run   # backfill embedded generation metadata for existing upload Assets (ADR-0018. With the server stopped)
uv run python -m app.tools.migrate_to_postgres --to postgresql://... --dry-run   # migrate SQLite to PostgreSQL (ADR-0027. docs/postgresql.md)
GAKEI_TEST_DATABASE_URL=postgresql://... uv run pytest -q   # run the same tests on PostgreSQL (the default stays SQLite)
uv run python -m app.tools.migrate_storage --to azure_blob|s3 --dry-run   # move local images to object storage (ADR-0028. docs/object-storage.md)
uv run python -m app.tools.regenerate_derivatives --dry-run [--prune]   # pre-build derived images of the current version, remove old versions (ADR-0036. Without stopping the server. docs/object-storage.md)
uv run python -m app.tools.backfill_focal_points --dry-run [--limit N] [--recompute]   # compute thumbnail focal points (face positions) for existing Assets (ADR-0043. Without stopping the server. docs/thumbnail-focal-point.md)
uv run python -m app.tools.reconcile_storage [--apply] [--yes] [--include-runs-without-outputs]   # bring the DB in line with originals deleted by hand (dry run by default. Removes Assets with no original and their rows, Runs, and derivatives. ADR-0046. With the server stopped. docs/reconcile-storage.md)
GAKEI_TEST_LY_SPIECE=<path to spiece.model> uv run pytest -q tests/test_embedding_tokenization.py   # also check the LY clip-japanese-base tokenizer against the real spiece.model (ADR-0033. Skipped by default)
GAKEI_TEST_AZURE_BLOB_CONNECTION_STRING=... uv run pytest -q tests/test_object_storage.py   # also run the storage tests on Azure Blob (Azurite). S3 runs on moto by default; GAKEI_TEST_S3_* connects to a real one
```

Frontend (`frontend/`, Node 24):

```bash
npm run dev       # dev server. Proxies /api to 127.0.0.1:8000
npm run build     # tsc -b && vite build → dist/ (finally also creates dist/third-party-notices.txt)
npm run lint      # oxlint
npm test          # vitest
npm run gen:api   # regenerate src/api/schema.d.ts from the backend's OpenAPI (always run after changing the API)
```

Docker (ADR-0016, ADR-0021, ADR-0027):

```bash
POSTGRES_PASSWORD=x docker compose up -d --build          # for people who clone and build (http://127.0.0.1:8000). Bundles PostgreSQL; POSTGRES_PASSWORD is required (docs/postgresql.md)
docker build -t gakei:test . && docker run --rm -e FAKE_PROVIDER=1 -p 127.0.0.1:8792:8000 gakei:test   # for checking (no charges. Does not read .env or create volumes. Stays on SQLite)
```

The published image is `ghcr.io/zolgear/gakei`. For releases, see `docs/release.md` (the source of truth for the version is `version` in `backend/pyproject.toml`; check it with `GET /api/about` or "About GAKEI" in Settings).

### Runtime cautions

- `.env` at the repository root contains a real `OPENAI_API_KEY`. When starting a server for checking, always set `FAKE_PROVIDER=1` and a temporary `DATA_DIR` explicitly. Without `DATA_DIR`, it writes to `data/` at the repository root (the user's real data).
- Automated tests never call the real API. `backend/tests/conftest.py` isolates the tests from `.env` and `frontend/dist`; do not remove those two autouse fixtures.
- The backend runs Alembic `upgrade head` automatically at startup. Do not start it against real data while a migration is unfinished.
- Stop processes you started by PID or port. Broad patterns such as `pkill -f "python -m app"` also hit the server the user is using.
- The backend reads `frontend/dist` at request time. Once `npm run build` succeeds, the new UI is served without restarting the server. Vite outputs to `static/` (the default `assets/` collides with the SPA route `/assets/:id`).
- The default is personal mode (`AUTH_MODE=none`, no authentication), listening on `127.0.0.1`. Expose it to the LAN only when the user explicitly asks. Authentication (OIDC) is enabled from "Authentication" in the admin settings (`/settings/authentication`), after a test sign-in succeeds and without a restart (ADR-0019, ADR-0034, `docs/auth.md`). `AUTH_MODE` in `.env`, when set explicitly, takes precedence over the UI (to disable authentication in an emergency, restart with `AUTH_MODE=none`). The other authentication variables are initial values for fields not yet saved in the UI. If the effective mode is oidc but the issuer, client ID, or `PUBLIC_BASE_URL` is missing (from both the UI and `.env`), startup is aborted.

## Structure

- `backend/app/api/`: routers (health, capabilities, assets and lineage, runs, events (SSE), prompt_sets, asset_groups (groups. ADR-0022), search, embeddings (search by text, similar images, duplicates, map. ADR-0033), pricing, settings, comfyui, auth, users, about). Every router except `/api/auth/*` and the liveness check `GET /api/health` (Issue #43) has `require_user`; only the updating endpoints of the admin settings have `require_admin`.
- `backend/app/domain/`: models, schemas, size validation, `AssetStore` (the local FS in `storage.py`, and Azure Blob / S3 in `object_storage.py`. ADR-0028. Serving goes through `content_exists` / `open_content` and never exposes local paths), derived images (`derivatives.py`. When you bump `DERIVED_VERSION`, the version of how they are made, update the frontend's `assetUrl.ts` too. Always go through `ensure_derived` to read a derivative. ADR-0036), `ingest`, Run validation, lineage graph traversal, `embedded_meta.py` (embeds lineage in downloaded PNGs. ADR-0014), `generation_meta.py` (reads generation metadata embedded by other tools. ADR-0018), `avatars.py` (ADR-0020), `third_party.py` (ADR-0021), `asset_groups.py` (groups. Not provenance records, so they can be updated and soft-deleted. ADR-0022), `llm_connections.py` (LLM / VLM connections. Consumers such as automatic titles and tags report whether they use one through `register_usage`. The API is `/api/settings/llm-connections`. ADR-0032), `llm_defaults.py` (default LLM / VLM targets. Two sets, external and local; each feature without an override uses the set that matches the image's classification. The built-in default model names live only here. ADR-0063), `auth_settings.py` (where authentication settings come from and their precedence, plus records of drafts and test sign-ins. The API is `/api/settings/auth`. ADR-0034).
- `backend/app/providers/`: `ImageProvider`, `registry.py` (the registry), `openai_images.py`, `fake.py`, `comfyui/` (local ComfyUI. ADR-0013. Experimental for users). Parameter definitions are consolidated in `openai_spec.py`, and the form is built from them. The primary provider is always `openai` (`fake` only when `FAKE_PROVIDER=1`, which is not listed in the user-facing settings docs). The endpoint can be changed with `OPENAI_BASE_URL` or in Settings (ADR-0017).
- `backend/app/mcp/` (ADR-0023): the MCP server. Hosts `/mcp` (Streamable HTTP, stateless) inside FastAPI. Off by default; enabled in the admin settings. Tools do not call REST; they call the same domain functions as REST directly (`domain/run_create.py` for creating Runs). In authentication mode it accepts only a Bearer `api_token` (an access token issued in the user settings). Runs created through MCP have `run.origin = 'mcp'`. Do not add tools that delete or change settings.
- `backend/app/worker/`: the runner that works inside the api process (`run` rows are the queue) and the in-process pub/sub for SSE. Only the OpenAI lane executes Runs in parallel, within the limits in `domain/run_limits.py` (concurrency, and RPM / IPM per model); on a 429, `rate_gate.py` pauses that model and the runner resends (ADR-0065).
- `backend/app/auth/` (ADR-0019, ADR-0034): `runtime.py` (`AuthRuntime`. Holds the effective authentication settings and the OIDC client in the process and rebuilds them when settings are saved. Read the mode and admin emails from here, not from `Settings`), `identity.py` (`CurrentUser`. In none mode, an implicit admin), `sessions.py` (`app_user` / `auth_session`), `oidc.py` (a wrapper around Authlib. Tests replace `get_oidc_client`; for the test sign-in, `get_oidc_client_factory`), `deps.py` (`require_user` / `require_admin`). Runs and Assets record `created_by_user_id`.
- Share links (ADR-0029, `docs/sharing.md`): `/s/{token}`, no sign-in required. `domain/shares.py` (the scope is computed with `build_asset_lineage` at creation, fixed, and saved in `share_asset`. Runs are not saved; they are looked up from `produced_by_run_id`. Whether something may be shown publicly is decided in one place, `resolve_public_share`), `domain/share_settings.py` (off by default), `api/shares.py` (`/api/shares` for the owner, and `/api/public/shares`, which has no `require_user`). The frontend is `features/share/` (`main.tsx` renders the share page outside `AuthGate`). `tests/test_shares.py` enumerates the routes that respond without authentication.
- Titles and tags (ADR-0024, `docs/auto-tags.md`): `domain/annotations.py` (the rules that give human edits priority), `domain/annotation_settings.py`, `backend/app/annotation/` (LLM, VLM, and WD Tagger ONNX engines, and model downloads), `worker/annotator.py` (an in-process worker that uses `asset_annotation.auto_status='queued'` as its queue). With `FAKE_PROVIDER=1`, a dummy engine is used.
- Image embeddings (ADR-0033, `docs/embeddings.md`): search by text, similar images, duplicate candidates, and the map. Not provenance, so nothing is written to provenance columns. `backend/app/embedding/` (`EmbeddingEngine`; the local ONNX engine (models and revisions in `catalog.py`), the remote engine (Infinity format. Connections per ADR-0032), and the fake engine; preprocessing and tokenizers), `backend/app/model_store/` (the downloader shared with WD Tagger, onnxruntime sessions and free-memory checks, and `residency.py`, which keeps it from being loaded at the same time as WD Tagger), `domain/embedding_settings.py`, `domain/embeddings.py` (the `asset_embedding` queue. Stored per `(asset_id, model_key)`; only the one the admin selected is used), `domain/embedding_index.py` (the pgvector column and partial HNSW indexes), `domain/vector_index.py` (nearest-neighbor search. The same interface and the same tests for numpy and pgvector), `domain/semantic_search.py` (search, similar images, duplicates, and map source data, used by REST and MCP), `domain/perceptual_hash.py` (perceptual hashes used alongside embeddings to detect duplicates), `worker/embedder.py` (an in-process worker that uses `asset_embedding.status='queued'` as its queue). The API is `api/embeddings.py` (`/api/search/semantic`, `/api/assets/{id}/similar`, `/api/embeddings/*`) and `/api/settings/embeddings` in `api/settings.py`. The frontend is `features/embeddings/`, `features/map/` (UMAP runs in a Web Worker in the browser), `pages/DuplicatesPage.tsx`, and `pages/MapPage.tsx`. With `FAKE_PROVIDER=1`, a dummy engine is used and `model_key` is prefixed with `fake:`.
- Group suggestions (ADR-0056): clusters image embeddings with HDBSCAN (scikit-learn) and proposes groups. Nothing is saved automatically; a person accepts them. `domain/group_suggestions.py` (clustering, characteristic tags and works, overlap with existing groups, an in-process LRU), `api/group_suggestions.py` (`GET /api/asset-groups/suggestions`, `POST /api/asset-groups/suggestions/accept`). The frontend is `pages/GroupSuggestionsPage.tsx` (`/stock/group-suggestions`, opened from "⋯" in the stock) and `features/group-suggestions/`.
- Tag dictionaries (ADR-0041, `docs/tag-dictionary.md`): CSVs (or zips) of tags and translations registered by an admin. `domain/tag_dictionaries.py` (format detection, prefix matching on a search column, looking up suggestions and translations), `worker/tag_dictionary_importer.py` (imports in an in-process thread. At startup, marks any import left in progress as failed), `api/tag_dictionaries.py` (`/api/settings/tag-dictionaries`. Admins only. Uploads are not kept). `GET /api/tags/suggestions` answers from the dictionary when one is enabled, and `POST /api/tags/translations` returns translations. Translations of automatic tags (ADR-0024 section 6) use the dictionary's translation first.
- Mods and hooks (ADR-0051, `docs/mods.md`): call webhooks and Python Mods before sending to an external AI (`ai.before_send`), after ingestion (`asset.ingested`), and after a Run (`run.finished`). `backend/app/mods/`: `api.py` (the contract types. The public module shown to Python Mods as `gakei_mod`. Versions are `SCHEMA_VERSION` and `API_VERSION`), `events.py` (builds the `subject` from DB rows), `runtime.py` (`ModRuntime`. Active subscriptions, calls, records, and the effect of verdicts), `config.py` (saves the admin settings. Secrets go to `secrets.json`), `loader.py` (the `gakei-mod.toml` manifest and imports. `MODS_DIR` and the bundled `builtin/`), `webhook.py` (signatures and multipart), `gate.py` (subscriptions that wait for a verdict. Called before the original is written), `builtin/local_export/` (the bundled "Save to a local folder" Mod. Uses only `gakei_mod`). `worker/mod_delivery.py` (asynchronous delivery that uses `mod_delivery` as its queue), `domain/content_withholding.py` (keeps no image when the verdict is `deny`. Propagates to identical content; covers the paths that return images), `domain/locality.py` (where a connection goes: external or local). The API is `api/mods.py` (`/api/settings/mods`. Admins only) and `api/mod_verdicts.py` (receives verdicts at `POST /api/mods/{mod_id}/verdicts`. Authenticated by signature, without `require_user`). Any new code that calls an external AI must go through one of the `ai.before_send` entry points (the five `purpose` values).
- `frontend/src/shell/`: the app bar, icon rail, sidebar, and user menu. `features/` contains run-form, run-status, run-detail, history, search, viewer, compare, mask, sketch, stock, prompt-sets, lineage, comfyui-workflows, crop, auth, settings, workspace, favicon, share, embeddings, map, prompt-tags, parameter-sets, sdwebui, tag-dictionary, and group-suggestions. The settings screen is split into user settings and admin settings (OpenAI, generation, ComfyUI, authentication, and so on. Shown only to admins).
- UI strings are in Japanese and English (ADR-0015). Do not write them in code; keep one JSON file per language: `frontend/src/i18n/locales/{ja,en}.json` for the frontend and `backend/app/locales/{ja,en}.json` for the server. Japanese is the source. The frontend uses `t` from `useI18n()` (`msg()` outside React) and `fmt()`; the server uses `t("key", count=...)` (`console_t` in the launcher). Missing keys fail the tests (and `tsc` for the frontend). `run.bat` must be ASCII only.
- The UI design standard is ADR-0009. Everything must be usable on narrow screens (under 768px). Avoid unnecessary secondary labels and explanations; let the layout explain.
- Third-party license notices (ADR-0021): `frontend/scripts/third-party-notices.mjs` creates `frontend/dist/third-party-notices.txt` at the end of `npm run build`, and `backend/app/domain/third_party.py` concatenates it with the Python dependencies and serves it at `GET /api/about/third-party-notices`.

## Key design points (details in each ADR)

- **Data model (ADR-0003):** a bipartite graph of `asset` (an image) and `run` (one API execution) (`asset → run_input → run → asset`). Edit takes multiple inputs, so it is a DAG. `run`, `run_input`, and the provenance columns of `asset` are append-only; only state transitions such as `run.status` may be updated. Re-running always creates a new Run. Deletion is a soft delete with `deleted_at`. `run.params` stores the values sent to the API as they are. The lineage display follows only the primary parent, `position = 0`. Groups (`asset_group`, ADR-0022) are the user's own classification, not provenance, so names and members can be changed freely.
- **Jobs (ADR-0005):** the queue is the `run` table itself. `queued → running → succeeded | failed | canceled`. Failures are kept as provenance too. Progress is sent over SSE. Partial images do not become Assets.
- **Providers (ADR-0005, 0013):** only `ImageProvider` (`capabilities()` and `execute()`) is shared. Parameters are not unified; the UI builds the form from `capabilities()`.
- **Images (ADR-0004):** never pass base64 to the browser or the DB. Originals are saved by sha256 and are immutable; derivatives (thumb 512px / preview 2048px WebP) are generated, and serving goes through the API (`GET /api/assets/{id}/content?variant=`). The viewer is an `<img>` with pan and zoom. ADR-0026 changed the keys of originals on the local FS to `assets/{provider}/{model}/{YYYY-MM}/{datetime}_{short ID}.{extension}` (uploads and the like go to `assets/uploads/` etc.). For identical content, `ingest` looks up the sha256 in the DB and shares the existing file; Assets with old keys (`assets/{2 characters}/{sha256}`) can still be read as they are.
- **Authentication (ADR-0019):** none by default. OIDC uses the BFF pattern (Authorization Code + PKCE on the server, server-side sessions + HttpOnly cookies). Roles are `user` / `admin`; admins are determined by the admin emails (the UI setting, or `AUTH_ADMIN_EMAILS` if there is none). For authentication settings the UI takes precedence; only `AUTH_MODE` in `.env`, when set explicitly, takes precedence over the UI (ADR-0034).

## Working rules

- **Branches:** the default branch is `main` (so that users who clone get the released state). Development happens on `dev`. Cut working branches from `origin/dev`, and always open PRs against `dev` with `--base dev` (GitHub's PR page defaults to `main`, so be careful). `main` points only to released states and is updated only by a `dev` → `main` PR (ADR-0021, `docs/release.md`). `main` and `dev` accept changes only through PRs with CI required; direct pushes are not possible.
- **When in doubt, don't build it.** Non-goals are listed in ADR-0001. To add one, propose an ADR update before implementing.
- Do not implement anything that contradicts an ADR. If you want to change it, update the ADR first. Check an ADR's status in the file itself and in `docs/adr/README.md`.
- API specifications (model names, size limits, Edit input limits, rate limits, and so on) change often. Check OpenAI's official documentation again when implementing.
- When adding tests where the OS makes a difference (startup and the launcher, file I/O, SQLite and migrations, local time, character encodings), add the pytest marker `windows` to the file (`pytestmark = pytest.mark.windows`). Windows CI on pushes to `dev` runs only these (ADR-0012).

## How to work (harness-driven)

The main session reads, fixes, and runs the tests itself. Run the edit → test → fix loop in a single context, and leave verification to the harness (hooks and tests).

- After every edit, a hook (PostToolUse in `.claude/settings.json`, `.claude/hooks/lint-edited.sh`) runs `ruff format` / `ruff check` (backend) or `oxlint` (frontend) on that file only. Failures are returned as they are; fix them on the spot.
- The full test suite is not in the hooks. Before finishing, run the tests and lint related to the change yourself (including `tsc -b` for the frontend) and report the results as they are. Run only one full test suite at a time.
- Use subagents only in the following cases. In the brief, state the target, the related ADRs, the files to change, and the completion criteria; verify the report against the diff and the tests before accepting it.
  - Large, mutually independent pieces of work done in parallel (e.g. backend and frontend separately).
  - Exploration across many files where only the conclusion is needed (`Explore`).
  - A review that is not swayed by your own reading (`/code-review`).
- Use a Workflow with many agents only when the user explicitly asks for it.
- To wait for CI or long tests, run `gh pr checks --watch` or similar in the background. Do not start an agent to poll.
- Do not switch the main session's model on your own. Do not downgrade implementation to Sonnet (on 2026-09-27, Sonnet's implementation led to rework in UI details).
