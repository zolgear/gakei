# Using PostgreSQL (ADR-0027)

English | [日本語](postgresql.ja.md)

By default GAKEI stores its metadata in `DATA_DIR/gakei.db` (SQLite). That is enough on a personal PC. For a server shared by several people, you can switch to PostgreSQL by setting `DATABASE_URL`.

GAKEI supports **PostgreSQL 15 and later** (CI tests with 17). Even with `DATABASE_URL` set, files such as images and avatars stay in `DATA_DIR` (they do not move).

This only lets you choose the metadata database. How jobs run does not change. **Run only one GAKEI process (container), with PostgreSQL too.** If you connect two GAKEI instances to the same database, progress updates (SSE) may not arrive, and the startup step that recovers runs stuck in the running state can break the other instance's runs.

## Using it with Compose

The repository's `compose.yaml` includes PostgreSQL. All you need is to set `POSTGRES_PASSWORD` in `.env` (without it, Compose refuses to start). The password is embedded in `DATABASE_URL`, so use only letters and digits (symbols such as `@` `/` `:` `#` break the connection).

```dotenv
POSTGRES_PASSWORD=<your password>
```

```bash
docker compose up -d --build
```

To keep using SQLite, follow the comments in `compose.yaml` marked "SQLite で使う場合" ("when using SQLite"): comment out the `postgres` service, the `depends_on` and `DATABASE_URL` of `gakei`, and the `gakei-pg` volume.

**Note for existing Compose users:** if you simply run `docker compose up` after updating, GAKEI connects to an empty PostgreSQL, and your existing data (history and lineage) is no longer visible. The image files themselves are still in the `gakei-data` volume and are not deleted. Either move the data as described in "Moving from SQLite to PostgreSQL" below, or keep using SQLite by commenting out the parts above.

## pgvector (index for image embeddings)

If you use image embeddings (ADR-0033) and the `vector` extension ([pgvector](https://github.com/pgvector/pgvector)) is available in PostgreSQL, similarity search uses an index (HNSW). The bundled Compose setup uses `pgvector/pgvector:pg17`, an image that includes the extension.

- If you switch from the earlier `postgres:17`, the major version is the same, so the data in the `gakei-pg` volume works as it is.
- GAKEI creates the extension at startup (in a migration) with `CREATE EXTENSION IF NOT EXISTS vector`. If it cannot, because the extension is not installed or the user lacks permission, GAKEI works without it (vectors are stored in the database, and a search compares against all of them inside the GAKEI process).
- With an external PostgreSQL, install pgvector on the server, and either allow GAKEI's database user to create extensions or have an administrator run `CREATE EXTENSION vector;` first. If you install it later, the next startup adds the column and fills it from the saved vectors.
- To see which method is in use, check `index_backend` (`pgvector` or `numpy`) in `GET /api/settings/embeddings`.

## Connecting to an external PostgreSQL

With `run.sh` / `run.bat` or with Docker, set `DATABASE_URL` to connect to an external PostgreSQL such as a managed service.

```dotenv
DATABASE_URL=postgresql://user:pass@host:5432/gakei
```

Both `postgresql://` and `postgres://` work. The driver is psycopg 3. If GAKEI cannot connect, it shows a clear message and refuses to start. The connection string is not written to the log or shown on the screen (where it does appear, the password is masked).

If you `docker run` the published GHCR image (`ghcr.io/zolgear/gakei`), just pass `-e DATABASE_URL=...`.

PostgreSQL cannot store the NUL character (`\u0000`). So regardless of the database, GAKEI rejects requests that contain NUL with 422, and removes NUL that comes from metadata embedded in uploaded images, provider responses, and so on before saving (ADR-0027, section 2).

## Moving from SQLite to PostgreSQL

If you already use GAKEI with SQLite, this tool moves your data to PostgreSQL.

```bash
uv run python -m app.tools.migrate_to_postgres --to postgresql://user:pass@host/gakei [--from PATH] [--dry-run]
```

- **Stop GAKEI** first. If it is running during the move, anything written in the meantime is missed.
- The source is `DATA_DIR/gakei.db` by default. If it is somewhere else, specify it with `--from`.
- The tool stops if the schema of the source is not up to date. Start the current version of GAKEI once first, and its migrations bring the schema up to date.
- **The destination must be an empty database.** If it has even one GAKEI table, the tool stops. The tool creates the latest schema in the destination with Alembic, copies all tables in foreign key order, and finally compares the row counts. If anything fails partway, everything is rolled back.
- With `--dry-run`, the tool writes nothing. It connects to both databases and only shows the number of rows in each table.
- **Image files (`DATA_DIR`) are not moved.** Keep using the same `DATA_DIR` afterward.
- **The original SQLite file is not deleted.** To go back, remove `DATABASE_URL` from `.env` (or wherever you set it), and GAKEI returns to the original SQLite state (as of the move). Data added only on the PostgreSQL side after the move does not come back with it.
- There is no tool for the reverse direction (PostgreSQL → SQLite).

### Example with Docker

Leave the Compose containers running and run the tool in a separate temporary container (stop GAKEI itself first).

```bash
docker compose stop gakei
docker compose run --rm gakei python -m app.tools.migrate_to_postgres \
  --from /data/gakei.db --to "$DATABASE_URL"
docker compose up -d gakei
```

Build `$DATABASE_URL` from `POSTGRES_PASSWORD` in `.env` (`postgresql://gakei:${POSTGRES_PASSWORD}@postgres:5432/gakei`). `/data/gakei.db` is the SQLite file you have been using, inside the `gakei-data` volume.

## Backups

- **With SQLite:** back up the whole `DATA_DIR`, as before.
- **With PostgreSQL:** back up the database separately, with `pg_dump` for example, and also back up `DATA_DIR` for the images. **The database and `DATA_DIR` must be restored as a pair.** If you restore only one of them to an older state, the provenance records no longer match the actual files.

Example with the PostgreSQL bundled in Compose:

```bash
# Database
docker compose exec postgres pg_dump -U gakei gakei | gzip > gakei-db.sql.gz

# Images, secrets.json, and so on (DATA_DIR)
docker run --rm -v gakei-data:/data -v "$PWD":/backup busybox \
  tar czf /backup/gakei-data.tgz -C /data .
```

When you restore, use a pair of backups taken at the same time. If you go back to an earlier version of GAKEI (an earlier image tag), also restore the backups taken before the update. If you start an older version with a database that a newer version has migrated, GAKEI reports that the database "has been used by a newer version of GAKEI" and refuses to start, without changing the database (Issue #84).

```bash
docker compose stop gakei
gunzip -c gakei-db.sql.gz | docker compose exec -T postgres psql -U gakei gakei
docker run --rm -v gakei-data:/data -v "$PWD":/backup busybox \
  sh -c "rm -rf /data/* && tar xzf /backup/gakei-data.tgz -C /data"
docker compose up -d gakei
```
