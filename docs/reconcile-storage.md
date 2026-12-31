# Resetting images and history (bringing the database in line after deleting images by hand. ADR-0046)

English | [日本語](reconcile-storage.ja.md)

GAKEI only deletes logically. Even after you delete an image on the screen, the original file and the database row remain (ADR-0003). To reset only images and history while keeping your settings (the OpenAI connection, authentication, the embedding model, prompt sets, and so on), delete the image originals by hand or move them away. Then run the tool that brings the database in line with the storage.

```bash
uv run python -m app.tools.reconcile_storage [--apply] [--yes] [--include-runs-without-outputs]
```

You can also use it after deleting only some of the images. It then deletes from the database only the rows attached to those images and the history that goes with them.

## What it deletes

- **Images (Assets):** images whose original is not in the storage, whether or not they were already logically deleted. When images with the same content share one original file (ADR-0026), they are kept as long as the file is there.
- **Rows attached to those images:** titles and tags, embeddings, perceptual hashes, thumbnail focal points, group membership, share link scopes, records of MCP download URLs, and so on.
- **References from images that remain:** if a remaining image points to a deleted one as the base of a sketch or as the source of an imported PNG, the reference is cleared (the image itself remains).
- **History (runs):**
  - Runs that had outputs, when all of those outputs are deleted.
  - Runs that lose an Edit input but still have an output are kept. The lineage shows them as runs without that input.
  - Runs that never had an output (failed or canceled) are kept by default. They are deleted only with `--include-runs-without-outputs`. Use that option when you reset everything.
  - Rows attached to a deleted run (prompt embeddings, the record of an import from a lineage ZIP) are deleted with it.
- **Share links:** links whose starting image is deleted, and links whose images are all deleted.
- **Derived images (thumbnails, cards, previews):** all versions of the derived images of deleted images are deleted from the storage. They are kept if an image with the same content remains.

It does not delete: settings, users, prompt sets, parameter sets, groups (they remain even when empty), tag names, ComfyUI workflows, tag dictionaries, LLM connections, and avatars. Files in the storage that are not in the database are only counted, not deleted.

It also keeps the following even when the original is missing:

- Locked images and the images they were made from (ADR-0060). The tool only shows how many there are.
- IP materials and the images derived from them, and runs that have a declaration of IP use (ADR-0059)
- Images withheld by a Mod's `deny` verdict (ADR-0051). A missing original is their normal state.

Deleted images and history cannot be recovered, except from a backup.

## Steps

1. **Stop GAKEI.** While it is running, background work (automatic tags, embeddings, and so on) changes rows.
2. **Delete the image originals or move them away.** They are under `DATA_DIR/assets/` in local storage, or under `assets/` in the container (bucket) in object storage. To reset everything, move the whole `assets/` somewhere else. Leave `derived/` (derived images) alone; the tool deletes them.
3. **Check the counts with a dry run.** Without any options, the tool only shows how many items it would delete and changes nothing.

   ```bash
   uv run python -m app.tools.reconcile_storage
   uv run python -m app.tools.reconcile_storage --include-runs-without-outputs   # when resetting everything
   ```

   It shows the number of images, runs, and share links, the number of rows deleted with them (per table), the number of references to clear, examples of keys whose original was missing, and the number of files in the storage that are not in the database. If the numbers are higher than you expect, check that the storage settings (`STORAGE_BACKEND` and so on) and `DATA_DIR` are correct.
4. **Delete with `--apply`.** The tool shows the counts and asks for confirmation, so enter `y` (`--yes` skips the confirmation).

   ```bash
   uv run python -m app.tools.reconcile_storage --apply
   ```

5. Start GAKEI.

## Safety rules

- With **SQLite**, the tool backs up the database automatically before deleting (`gakei.db.bak-<date and time>` in the same folder as the database). To restore it, stop GAKEI and replace `gakei.db` with this file (if `gakei.db-wal` and `gakei.db-shm` exist in the same folder, delete them).
- With **PostgreSQL**, there is no automatic backup. The tool shows a warning before the confirmation, so take a backup first with `pg_dump` or similar ([postgresql.md](postgresql.md)).
- Database changes are made in one transaction. If anything fails partway, the database stays as it was.
- Derived images are deleted after the database changes are committed. Any that could not be deleted do no harm (the tool shows how many). On object storage this needs delete permission (`s3:DeleteObject` on S3, blob deletion on Azure).
- If the storage cannot be read (cannot connect), the tool stops without changing anything.

## Example with Docker

```bash
docker compose stop gakei
# After deleting the image originals or moving them away
docker compose run --rm gakei python -m app.tools.reconcile_storage
docker compose run --rm gakei python -m app.tools.reconcile_storage --apply
docker compose up -d gakei
```
