# ADR-0028: Make Azure Blob Storage and S3-compatible storage selectable for images

**Status:** Proposed
**Date:** 2026-09-30

On 2026-09-30 the user approved the content of this ADR. The user also decided that the dependency packages go in the normal dependencies (section 5) and that a migration tool is made (section 6).

Amended 2026-10-01: following review findings on PR #37, additions were made to section 2 (startup checks, SDK exceptions, timeouts) and section 6 (size differences in derived images) (approved by the user).

## Context

The local MVP (ADR-0008) saves originals and derived images (thumbnails and previews) on the local FS under `DATA_DIR` (`LocalFsStore`. The key rule is in ADR-0026). The design of the main track (ADR-0004) assumes Azure Blob Storage and expects the implementation of `AssetStore` to be swapped.

For running on a server (Docker, ADR-0016; PostgreSQL, ADR-0027), metadata can now be put in PostgreSQL, but images are still in the container's volume. If images can also be put in managed storage, capacity concerns and backups (soft delete, versioning, redundancy) can be left to the storage side.

Besides Azure Blob Storage, S3-compatible storage (AWS S3, Cloudflare R2, and so on) is also wanted. S3 uses a different protocol from Azure Blob, so it needs its own implementation. The maintainer does not have an AWS environment but does have an account for Cloudflare R2, which is S3-compatible.

The current storage abstraction has one place that assumes the local FS. `AssetStore.content_path()` returns a `Path`, and delivery (`FileResponse`), checking whether a file exists, `get_image` in MCP, and the tagger use it directly.

Issue [#35](https://github.com/zolgear/gakei/issues/35).

## Decision

### 1. Scope

- Only the storage location of originals and derived images (`assets/`, `derived/`) becomes selectable.
- Avatars (`DATA_DIR/avatars/`. ADR-0020), `secrets.json`, the ONNX models, the SQLite DB, and temporary files stay in `DATA_DIR` as before. So `DATA_DIR` is needed even when object storage is used.
- The constraint that there is only one GAKEI process (container) (ADR-0027 section 3) does not change.

### 2. Settings

The environment variable `STORAGE_BACKEND` selects it. If it is not set, it is `local` (as before). It cannot be changed from the settings screen (like `DATABASE_URL`, because it changes where the data is).

| `STORAGE_BACKEND` | Environment variables used |
|---|---|
| `local` (default) | None (`DATA_DIR`) |
| `azure_blob` | `AZURE_STORAGE_CONTAINER` (required). For the connection, either `AZURE_STORAGE_CONNECTION_STRING` or `AZURE_STORAGE_ACCOUNT_URL`. The latter authenticates with `DefaultAzureCredential` (managed identity, Azure CLI sign-in, and so on) |
| `s3` | `S3_BUCKET` (required), `S3_REGION`, `S3_ENDPOINT_URL` (for compatible storage other than AWS), `S3_FORCE_PATH_STYLE` (for compatible storage that accepts only path-style URLs). Credentials are left to boto3's standard lookup (`AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`, IAM roles, and so on) |

- At startup, check that the container (bucket) can be reached and is readable and writable. If not, abort startup with a clear message (Japanese and English).
- GAKEI does not create the container (bucket). The admin creates it beforehand (so that GAKEI does not hold permission to create one).
- Connection strings and secret keys are not shown in logs or on the screen.
- Places that show the storage location, such as "About GAKEI" in the settings screen, show only the kind and the container (bucket) name.

**Amended 2026-10-01 (startup checks, SDK exceptions, timeouts):**

- **Handling of 403, and `s3:ListBucket`.** Without the `s3:ListBucket` permission, AWS S3 returns 403 AccessDenied, not 404, to `HeadObject` / `GetObject` for a key that does not exist. Treating a 403 as "does not exist" would hide a permission mistake, so it is not treated that way. It becomes an exception whose message makes clear that `s3:ListBucket` is needed. Add `s3:ListBucket` on the bucket to the IAM policy in `docs/object-storage.md`. The startup check queries a missing key (`.gakei/startup-check-absent`) once, and on a 403 aborts startup with the same message. Azure Blob Storage returns 404 for a missing key if there is read permission, so this check is done only for S3.
- **Checking conditional writes (S3).** At startup, write to the already existing `.gakei/startup-check` with `If-None-Match: *`. A 412 means conditional writes are supported. If the write succeeds (the condition was ignored and the object overwritten), log a warning and continue startup, as section 3 allows. Any other 4xx / 5xx (400, 501, and so on) would mean that every save of an original fails (the Run becomes failed after the charge), so abort startup. Azure Blob Storage is implemented only by Azure itself and the official emulator (Azurite), and both support conditional writes, so this check is not done for it.
- **Wrap SDK exceptions in `OSError`.** SDK exceptions (botocore's `ClientError` / `BotoCoreError`, and derivatives of Azure's `AzureError`) do not derive from `OSError`, so callers that have degraded gracefully with `except OSError` since the local FS days (MCP thumbnails, transparency detection, and so on) would fail with an error. In each store method, once meaningful decisions such as 404 / 412 / 409 have been made, the remaining SDK exceptions are rewrapped as `StorageIOError` (derived from `OSError`). The message is only the exception type and one redacted line, and the original exception is not chained (so that keys or the full endpoint do not appear in tracebacks. The same goes for `StorageUnavailableError` at startup).
- **Timeouts.** With the SDK defaults (300 seconds for both connect and read on Azure, 60 seconds in boto3), delivery and saving results hang for minutes when the storage does not respond. Set connect to 5 seconds and read (a gap in the response) to 30 seconds, and limit boto3 to 3 attempts including the first.

### 3. Key rule

- Object storage uses the same keys as the local FS (ADR-0026 section 1. Example: `assets/openai/gpt-image-2.5-sunburst/2026-09/20260929-093015_1a2b3c4d.png`). Derived images also stay `derived/{sha256}/thumb.webp` (note 2026-10-06: with [ADR-0036](0036-derived-image-version.md), derived images of version 2 and later are `thumb.v{N}.webp`. The key is the same in every store). This ADR settles what ADR-0004 left as "the blob key rule for the main track will be decided when work on the main track starts".
- Because the keys are the same, moving from the local FS does not require rewriting `asset.blob_key` (section 6). Assets with old keys (`assets/{2 characters}/{sha256}.{extension}`) can also be read with those keys as they are.
- Sharing originals with identical content (ADR-0026 section 3) works in every store with the current mechanism of looking in the DB.
- Sequence numbers for equal names (`-2`, `-3`) are secured with conditional writes that do not overwrite: `If-None-Match: *` (`overwrite=False`) on Azure Blob, and `If-None-Match: *` on `PutObject` on S3. With S3-compatible storage that does not support conditional writes, an overwrite could happen, but the key contains the first 8 characters of the Asset's id, so equal names are very unlikely in practice.

### 4. Storage abstraction (`AssetStore`)

- Drop `content_path()` (which returns a `Path`) and replace it with these two.
  - `content_exists(blob_key, sha256, variant) -> bool`
  - `open_content(blob_key, sha256, variant) -> StoredContent | None`. `StoredContent` has the size and an iterator that returns the chunks in order. If there is no content, it is `None`.
- On the local FS, delivery still returns a `FileResponse` as before (Range requests are answered too). On object storage, the chunks are passed through as they are read with a `StreamingResponse`, with `Content-Length` set. Range is not answered (the viewer reads whole originals, so it is not needed).
- `read()` (returns all the bytes at once) is still used as before where images are processed: embedding lineage, the tagger, Edit inputs, and so on.
- Delivery still goes through the API as before (ADR-0004 section 5, A). Redirects to signed URLs (SAS, presigned URLs) are not used. This way the storage does not have to be opened to the outside, and authorization and the audit trail stay in one place.

### 5. Dependency packages

- Add `azure-storage-blob`, `azure-identity`, and `boto3` to the normal dependencies. As with psycopg (ADR-0027), they are installed even for people who do not use them. They are imported only when used (to save startup time and avoid failures when not in use).

### 6. Migration tool from the local FS

```bash
uv run python -m app.tools.migrate_storage --to azure_blob|s3 [--dry-run]
```

- The connection to the target is specified with the environment variables in section 2. Use it with GAKEI stopped.
- It copies the originals in `asset.blob_key` in the DB and the derived images in `derived/` under the same keys. It does not rewrite the DB.
- If the same key exists in the target, it compares sizes, skips it if they are equal, and aborts if they differ (it does not overwrite). If it stops partway, running it again continues from where it left off.
- Amended 2026-10-01: derived images (`derived/...`) can be regenerated from the originals, so a size difference does not abort; it shows a warning and overwrites (a size difference in an original still aborts, as before). When the storage fails during copying or a size check, it aborts with a message (that contains no keys), not a traceback.
- Local files are not deleted. To go back, remove `STORAGE_BACKEND` and it works in its original state (images added after the migration are not in local storage).
- No tool for going back from object storage to the local FS is made.

### 7. Tests and CI

- The common behavior of the stores (writing, sequence numbers for equal names, reading, existence checks, derived images, old keys) is gathered in one set of tests and run on the local FS, Azure Blob, and S3.
- **S3** is checked with moto (a Python library that imitates the AWS API and also supports conditional writes with `If-None-Match`), started as a server inside the tests. It does not need Docker, so it runs in the default `uv run pytest` and in all CI jobs, including Windows.
- **Azure Blob** is checked with Azurite (Microsoft's official emulator). It runs only when the environment variable `GAKEI_TEST_AZURE_BLOB_CONNECTION_STRING` is set, and is skipped otherwise. Add a CI job that starts Azurite in `services` (Ubuntu, also run on PRs).
- For people who want to check with real S3-compatible storage, if `GAKEI_TEST_S3_ENDPOINT_URL` and related variables (bucket, credentials) are set, the tests can connect there instead of to moto.
- On real services, Azure Blob Storage and Cloudflare R2 (S3-compatible) are checked in the maintainer's environment. R2 is connected with the `GAKEI_TEST_S3_*` variables above. AWS S3 itself cannot be checked, so `docs/` says "S3 was checked with moto and Cloudflare R2".
- Amended 2026-10-10: Cloudflare R2 requires a payment method to be registered when it is enabled, even to use only the free tier, and one could not be registered in the maintainer's environment, so checking on real R2 is put off. `docs/` says "S3 was checked with moto. It has not been checked with Cloudflare R2 or AWS S3 itself". The mechanism for connecting to a real service with `GAKEI_TEST_S3_*` stays as it is.
- MinIO is not used. The community edition went into maintenance mode in 2025-12, and its repository was archived in 2026-02. Vulnerabilities found since then are not fixed, and the official container images can no longer be obtained.

### 8. Backups and cautions

- The DB and the image storage must be restored as a pair (the same as ADR-0027 section 7).
- We recommend enabling soft delete and versioning on the object storage side (Consequences of ADR-0004).
- Do not delete or move objects in the container (bucket) directly (the same as ADR-0026 section 5).
- Keep the container (bucket) private. GAKEI delivers through the API, so public access is not needed.

## Options Considered

### Delivery

| Option | Assessment |
|---|---|
| A: Stream through the API (adopted) | Keeps the decision of ADR-0004. The storage does not have to be opened to the outside, and authorization and the audit trail stay in one place |
| B: Redirect to signed URLs | Reduces load on the API, but needs a path from the browser to the storage. The URL can be taken elsewhere while it is valid. Behavior diverges from the local FS |

### S3 implementation

| Option | Assessment |
|---|---|
| A: boto3 (adopted) | The de facto standard, and the instructions for compatible storage (such as Cloudflare R2) are often written with it in mind. Supports conditional writes |
| B: Unify on the S3 compatibility of Azure Blob or an S3-compatible gateway | Azure Blob has no S3-compatible API, and putting a gateway in between adds a part |
| C: An abstraction library such as fsspec / obstore | One API handles both, but conditional writes and detailed authentication options tend to fall outside the abstraction. We use only a few operations, so writing them directly is easier to follow |

### How to install the dependency packages

| Option | Assessment |
|---|---|
| A: Add them to the normal dependencies (adopted) | The start script and the way the Docker image is built do not have to change. Handled the same as psycopg |
| B: Make them extras (`uv sync --extra s3` and so on) | Saves space for people who do not use them, but the start script and Docker would have to install different sets |

## Trade-off Analysis

Only people who run GAKEI on a server use object storage, and we do not want to disturb the default on personal PCs (local FS, no configuration). So nothing changes when `STORAGE_BACKEND` is absent, and the differences are confined to the `AssetStore` implementations and how delivery responses are made. Because the keys are the same as on the local FS, migration is "just copy under the same key", and it is possible to go back without touching the DB. S3 cannot be tried on the real service, but running moto, which imitates the API, inside the tests can check the range of operations we use.

## Consequences

- Images can be put in managed storage, and they no longer pile up in the container's volume (`DATA_DIR` is still needed).
- `azure-storage-blob`, `azure-identity`, and `boto3` are added to the dependencies.
- With object storage, delivery of originals does not answer Range requests.
- One CI job is added.
- Add notes pointing to this ADR to the blob key rule in ADR-0004 and to the image storage row in the comparison table of ADR-0008.

## Action Items

1. [x] Replace `content_path` in `AssetStore` with `content_exists` / `open_content`, and rewrite delivery, download, MCP, and the tagger (the behavior on the local FS does not change)
2. [x] Settings (`STORAGE_BACKEND` and others) and the startup checks
3. [x] `AzureBlobStore` and `S3Store` (sequence numbers through conditional writes)
4. [x] Common tests for the stores (S3 on moto, Azure Blob on Azurite), and the Azurite CI job
5. [x] The migration tool `app.tools.migrate_storage`
6. [x] `docs/configuration.md`, `docs/` (using object storage, migration, backups), README, CLAUDE.md, and notes in ADR-0004 / 0008
