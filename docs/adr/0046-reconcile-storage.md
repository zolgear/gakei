# ADR-0046: A maintenance tool that brings the DB in line after images are deleted by hand

**Status:** Proposed
**Date:** 2026-10-11

## Context

Deletion in GAKEI is soft delete only. Neither the original files nor the DB rows are removed (ADR-0003, section 2). This is so that they remain as provenance, and this policy does not change.

On the other hand, there are times when someone wants to reset only the images and the history while keeping the settings (the OpenAI endpoint, authentication, embedding models, prompt sets, and so on). There is no way to do this today. If the image files are deleted or moved out of the data directory, the DB is left with Assets and Runs that have no originals. Thumbnails in lists break, and bulk runs of embeddings and automatic tags fail on images they cannot read.

On 2026-10-11 the user decided to provide this not as a feature on screen, but as a sync script that the user runs after deleting or moving images by hand.

## Decision

### 1. Scope

- Build the command-line tool `python -m app.tools.reconcile_storage`. It is not exposed on screen or in the API.
- Usage: the user deletes or moves the original images out of the data directory (or object storage), then stops the server and runs this tool. It removes from the DB the Assets whose originals are gone, and the rows that go with them.
- The default is the same as `--dry-run`: it only shows how many items would be deleted. It actually deletes only with `--apply`.
- "Append-only" and "soft delete only" in ADR-0003 are rules for the app's features, and this tool is an exception to them. It is a means of maintenance for bringing the DB in line with the files after the user has decided to delete files, and it cannot be called from the screen.

### 2. What is deleted

- **Assets:** Assets whose original (`blob_key`) is not in the storage, whether or not they are soft-deleted. Whether the original exists is checked with `AssetStore.content_exists` (the same for the local FS, Azure Blob, and S3). Assets that share the same content (ADR-0026) are checked per key.
- **Rows attached to an Asset:** titles and tags, embeddings, perceptual hashes, focal points, group members, share scopes, and any other rows that point to the Asset. Share links whose scope becomes empty are deleted too.
- **Share links:** besides those whose scope becomes empty, those whose starting Asset is deleted are also deleted (the starting point is a required reference).
- **What is kept (even if it no longer points to any Asset):** tag spellings, and groups (even if they become empty). For upload tickets, the row is kept and its reference to the Asset is set to null. For download tickets, the row is deleted.
- **Derived images:** not deleted if an Asset that uses the same content (sha256) remains.
- **References from other rows:** if `source_asset_id` (the base of a sketch) or `origin_asset_id` (the source of an import) of a remaining Asset points to an Asset being deleted, it is set to null.
- **Runs:**
  - A Run that had outputs, all of which are gone, is deleted (even if its inputs remain).
  - `run_input` rows that point to an Asset being deleted are deleted. A Run with remaining outputs is kept, and the lineage shows it as a Run without that input.
  - A Run that never had any output (failed or canceled) is not deleted by default. It is deleted only with `--include-runs-without-outputs`, which is for resetting everything. This deletes every Run that never had any output, including those whose inputs remain.
  - Rows attached to a Run (prompt embeddings, import records, and so on) are deleted with it.
- **Derived image files:** the derived images (thumb / preview, all versions) of deleted Assets are removed from the storage.
- With object storage, removing derived images needs delete permission (GAKEI itself does not delete, so this is only for this tool).
- The following are not deleted: settings, users, prompt sets, parameter sets, ComfyUI workflows, tag dictionaries, LLM connections, avatars, and files in the storage that are not in the DB (only their number is shown).

### 3. Safety rules

- Run it with the server stopped (because the workers rewrite rows). The docs and the tool's own description say so.
- With SQLite, the DB is backed up automatically before `--apply` (`gakei.db.bak-<date and time>`). With PostgreSQL, a message urges the user to make a backup (`pg_dump` or similar).
- Even with `--apply`, it shows how many items will be deleted and then asks for confirmation. `--yes` skips the confirmation.
- DB changes are made in one transaction. Derived image files are deleted after the DB is committed (it does no harm if files are left over).
- Output: the number of Assets, Runs, and other rows, examples of keys whose originals were missing, and the number of files in the storage that are not in the DB.

### 4. Embeddings when an Asset is restored

As a separate fix from this ADR, when a soft-deleted Asset is restored and has no vector for the model in use, it is put in the embedding queue (under the same conditions as the automatic run on import in ADR-0033, section 5).

## Options Considered

| Option | Assessment |
|---|---|
| A. Add "Empty trash" to the screen | Provenance could then be deleted from the screen. This does not fit the policy of ADR-0003 |
| B. A tool that brings the DB in line after images are deleted by hand (adopted) | Provenance is deleted only after an explicit action by the user, deleting the files. The policy for the screen does not change |
| C. Recreate the whole DB | The settings are lost too. This does not meet the request to keep them |

## Consequences

- By deleting or moving image files, users can reset images and history while keeping the settings.
- Deleted Assets and Runs cannot be restored (the only way is to restore from a backup).
- When a table is added, this tool must also delete its rows that point to an Asset or a Run (a test lists the foreign keys to check this).

## Action Items

1. `app/tools/reconcile_storage.py` (dry run by default, `--apply`, `--yes`, `--include-runs-without-outputs`, automatic backup for SQLite).
2. List the foreign keys that point to Assets and Runs, and make a test fail if any is missed.
3. Tests with SQLite and PostgreSQL, and with the local FS and object storage (moto). Add the `windows` marker, because files are involved.
4. Write the reset procedure in `docs/`, and add the command to the list in `CLAUDE.md`.
5. (Separate fix) Embeddings when an Asset is restored.
