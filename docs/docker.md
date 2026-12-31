# Docker

English | [日本語](ja/docker.md)

If you want to run GAKEI on a machine that is always on (a home server, a NAS, or an internal Linux server), you can use Docker. For a personal PC, we recommend the steps in [getting-started.md](getting-started.md). With Docker you don't even need to clone the repo, or install Node or uv.

## Run the published image (no clone needed)

```bash
docker run -d --name gakei --restart unless-stopped \
  -p 127.0.0.1:8000:8000 \
  -v gakei-data:/data \
  -e OPENAI_API_KEY=sk-... \
  ghcr.io/zolgear/gakei:latest
```

You can leave out `-e OPENAI_API_KEY=...` and register the key from Settings after it starts instead. If you keep your settings in a `.env` file, pass `--env-file .env`.

For Compose, write your own minimal `compose.yaml` like this (the one in the repository is for people who clone and build; it's a different file):

```yaml
services:
  gakei:
    image: ghcr.io/zolgear/gakei:latest
    restart: unless-stopped
    ports:
      - "127.0.0.1:8000:8000"
    volumes:
      - gakei-data:/data
volumes:
  gakei-data:
```

- **Updating:** `docker pull ghcr.io/zolgear/gakei:latest`, then recreate the container (`docker rm -f gakei`, then run the `docker run` command again). With Compose, `docker compose pull && docker compose up -d`. **Back up `data/` before updating**: startup runs a database migration automatically, and you'll need a backup to roll back (see the backup example below).
- **Rolling back:** when you go back to an older image tag, also restore `data/` (and the database, if you use PostgreSQL) from the backup taken before updating. If you start an older version on a database already used by a newer one, it stops with "has been used by a newer version of GAKEI" and leaves the database unchanged (a database can't be migrated back to an older version).
- **Tags:** `latest` (the newest stable release), plus `0.y` and `0.y.z`. See the full list under [Releases](https://github.com/zolgear/gakei/releases) on GitHub.

## Build it yourself (if you want to make changes)

```bash
git clone https://github.com/zolgear/gakei.git
cd gakei
echo "POSTGRES_PASSWORD=your-password" >> .env
docker compose up -d --build
```

Once it's running, open `http://127.0.0.1:8000`. A `.env` at the repository root is read if present (`HOST`/`PORT`/`DATA_DIR` are overridden with the container's values).

- **PostgreSQL is bundled (ADR-0027).** Without `POSTGRES_PASSWORD` in `.env`, it won't start. To keep using SQLite instead, comment out the PostgreSQL-related settings following the comments inside `compose.yaml`. Usage and migration: [postgresql.md](postgresql.md).
- **Updating:** `git pull && docker compose up -d --build`

## Common notes

- **Data:** stored in a named volume. The volume is called `gakei-data` in the `docker run` example above, or `gakei_gakei-data` with the repository's `compose.yaml` (prefixed with the Compose project name, which defaults to the directory name). Backup example (adjust the volume name):
  ```bash
  docker run --rm -v gakei-data:/data -v "$PWD":/backup busybox tar czf /backup/gakei-data.tgz -C /data .
  ```
- **Exposure:** defaults to `127.0.0.1` only. With `docker run`, change the `-p` mapping; with the repository's `compose.yaml`, use `GAKEI_BIND=0.0.0.0` (and `GAKEI_PORT`) to expose it to the LAN or the internet. Either way, there is no authentication by default, so if you expose it, enable OIDC authentication in the admin settings under "Authentication" ([auth.md](auth.md)) or put an authenticating reverse proxy in front.
- **ComfyUI:** connect to ComfyUI running on the same host at `http://host.docker.internal:8188` (Settings → ComfyUI). With plain `docker run`, add `--add-host=host.docker.internal:host-gateway` for this to resolve (the repository's `compose.yaml` already sets this up).
- **Images can be stored in Azure Blob Storage or S3-compatible storage (ADR-0028).** Switch with `STORAGE_BACKEND` and related environment variables. The volume (`DATA_DIR`) is still needed for avatars and `secrets.json`. Settings and migration: [object-storage.md](object-storage.md).
- **Run only one replica.** Jobs run inside the api process, so whether the DB is SQLite or PostgreSQL, don't share the same DB / volume across multiple containers.

The version you're running is shown in Settings under "About GAKEI". See [Releases](https://github.com/zolgear/gakei/releases) on GitHub for the full list (release process: [release.md](release.md)).
