# GAKEI

English | [日本語](docs/ja/README.md)

**A self-hosted studio for AI images that records how each one was made, and shows you.**

![A 30-second tour: asking for an edit, comparing the result, following the lineage graph, reading the recorded prompt, and finding images again](docs/images/demo-en.webp)

## It starts with a café

You ask an AI for a picture of a café, and get a bright room with plants along the shelves. It's close to what you had in mind, so you keep going. You try it in autumn. You try a rainy evening, and that's the one. You add a calico cat asleep on the counter, then see how it all looks as an illustration.

A month later, someone points at the cat and asks, "How did you make this?"

The image is in your downloads folder, next to forty others that look almost the same. The prompt was in a text box you have since cleared. You no longer remember which evening it started from.

## Every attempt is written down

In GAKEI, pressing Generate also makes the record: the prompt, the exact parameters, the input images, the model, the time, and the result. There is nothing to remember to save.

Failures and cancellations are recorded too, because knowing what didn't work saves you from trying it twice. Running something again adds a new entry and leaves the old one as it was.

## The attempts connect

When you edit an image, GAKEI links the new one to the image it came from. The café becomes a graph you can read from top to bottom:

![A lineage graph: the daytime café branches into an autumn version and a rainy evening](docs/images/lineage-branch-en.webp)

The autumn version you left behind is still there. Open it, see what you asked for, and carry on from that point.

As the collection grows, you can also look for an image by describing it, or open a map where similar images sit close together.

## The record goes with the image

When the cat picture leaves your hands, its history can go too. Export it as a ZIP with every original and every prompt along the way. A client can open the record in a browser without installing anything. A colleague can import it into their own GAKEI and make the next edit.

## It stays with you

GAKEI runs on your own computer or server. Images are saved to a local folder and the records to a SQLite database next to it. Your prompts and input images go to the image model you choose: OpenAI by default, or a ComfyUI or Stable Diffusion WebUI that you run yourself.

So the next time someone asks about the cat, you open the picture and show them.

**[See the full feature list →](docs/features.md)**

## Requirements

- [Git](https://git-scm.com/)
- [Node.js](https://nodejs.org/) 22.12 or later (24 LTS recommended), used to build the UI
- An OpenAI API key with access to the image APIs

Python and [uv](https://docs.astral.sh/uv/) are set up by the launcher script (if uv is missing, it asks before installing it). Tested on Windows and Linux.

## Quick start

```bash
git clone https://github.com/zolgear/gakei.git
cd gakei
./run.sh          # On Windows use run.bat (double-clicking it from Explorer also works)
```

The first run takes a few minutes to fetch dependencies and build the UI. Once started, a browser opens at `http://127.0.0.1:8000`. Register your OpenAI API key from the gear icon (Settings) in the top right to start generating and editing.

- **Updating:** run `git pull`, then `./run.sh` (`run.bat`) again. The UI is rebuilt automatically if its source has changed.
- **Startup options:** `--port 8001`, `--data-dir <absolute path>`, `--no-browser` (don't open a browser), `--host`.
- **Data:** generated images, SQLite, and the API key saved from Settings (`secrets.json`) live under `data/`. Back up or delete that directory as a whole. Don't delete or move image files inside it directly — the images will stop displaying. Delete images from the UI instead ([docs/configuration.md](docs/configuration.md)).

Configuration through environment variables (API key, base URL, data directory, timeouts, and so on) is described in [docs/configuration.md](docs/configuration.md). It is not usually needed.

## Docker

If you want to run GAKEI on a machine that's always on — a home server, a NAS, an internal Linux box — Docker is also an option (for a personal PC, the quick start above is still recommended). With Docker you don't even need to clone the repo, or install Node or uv.

### Run the published image (no clone needed)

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

- **Updating:** `docker pull ghcr.io/zolgear/gakei:latest`, then recreate the container (`docker rm -f gakei`, then run the `docker run` command again). With Compose, `docker compose pull && docker compose up -d`. **Back up `data/` before updating** — startup runs a database migration automatically, and you'll need a backup to roll back (see the backup example below).
- **Rolling back:** when you go back to an older image tag, also restore `data/` (and the database, if you use PostgreSQL) from the backup taken before updating. If you start an older version on a database already used by a newer one, it stops with "has been used by a newer version of GAKEI" and leaves the database unchanged (a database can't be migrated back to an older version).
- **Tags:** `latest` (the newest stable release), plus `0.y` and `0.y.z`. See the full list under [Releases](https://github.com/zolgear/gakei/releases) on GitHub.

### Build it yourself (if you want to make changes)

```bash
git clone https://github.com/zolgear/gakei.git
cd gakei
echo "POSTGRES_PASSWORD=your-password" >> .env
docker compose up -d --build
```

Once it's running, open `http://127.0.0.1:8000`. A `.env` at the repository root is read if present (`HOST`/`PORT`/`DATA_DIR` are overridden with the container's values).

- **PostgreSQL is bundled (ADR-0027).** Without `POSTGRES_PASSWORD` in `.env`, it won't start. To keep using SQLite instead, comment out the PostgreSQL-related settings following the comments inside `compose.yaml`. Usage and migration: [docs/postgresql.md](docs/postgresql.md).
- **Updating:** `git pull && docker compose up -d --build`

### Common notes

- **Data:** stored in a named volume. The volume is called `gakei-data` in the `docker run` example above, or `gakei_gakei-data` with the repository's `compose.yaml` (prefixed with the Compose project name, which defaults to the directory name). Backup example (adjust the volume name):
  ```bash
  docker run --rm -v gakei-data:/data -v "$PWD":/backup busybox tar czf /backup/gakei-data.tgz -C /data .
  ```
- **Exposure:** defaults to `127.0.0.1` only. With `docker run`, change the `-p` mapping; with the repository's `compose.yaml`, use `GAKEI_BIND=0.0.0.0` (and `GAKEI_PORT`) to expose it to the LAN or the internet. Either way, there is no authentication by default, so if you expose it, enable OIDC authentication in the admin settings under "Authentication" ([docs/auth.md](docs/auth.md)) or put an authenticating reverse proxy in front.
- **ComfyUI:** connect to ComfyUI running on the same host at `http://host.docker.internal:8188` (Settings → ComfyUI). With plain `docker run`, add `--add-host=host.docker.internal:host-gateway` for this to resolve (the repository's `compose.yaml` already sets this up).
- **Images can be stored in Azure Blob Storage or S3-compatible storage (ADR-0028).** Switch with `STORAGE_BACKEND` and related environment variables. The volume (`DATA_DIR`) is still needed for avatars and `secrets.json`. Settings and migration: [docs/object-storage.md](docs/object-storage.md).
- **Run only one replica.** Jobs run inside the api process, so whether the DB is SQLite or PostgreSQL, don't share the same DB / volume across multiple containers.

The version you're running is shown in Settings under "About GAKEI". See [Releases](https://github.com/zolgear/gakei/releases) on GitHub for the full list (release process: [docs/release.md](docs/release.md)).

## Notes

- **There is no authentication by default.** GAKEI listens only on `127.0.0.1`, so it can be opened only from the same machine. For multiple users, set up the OIDC connection (e.g. Google or Keycloak) and the admin emails in the admin settings under "Authentication", and enable authentication after a test sign-in succeeds; login is then required (no restart needed). Only the people listed in the admin emails can change admin settings such as the API key. These can also be set in `.env`, and if nobody can sign in, write `AUTH_MODE=none` in `.env` and restart to disable authentication temporarily. See [docs/auth.md](docs/auth.md).
- **To use it from another machine, use an SSH port forward.** For example: `ssh -L 8000:127.0.0.1:8000 <server>`. If you expose it on the LAN with `--host 0.0.0.0`, anyone on the same network can generate images with your key or replace the key.
- **The API key is stored in plain text in `data/secrets.json`.** Don't share `data/` with others.
- **ComfyUI Desktop also uses port 8000 by default.** When running both, start GAKEI with something like `--port 8792`.

## Development

GAKEI is built with AI agents in [Claude Code](https://claude.com/claude-code), and we recommend Claude Code for making changes as well. [CLAUDE.md](CLAUDE.md) at the repository root describes the commands, structure, and working rules; agents read it before starting work. If you make changes by hand, read it first too.

New code comments and documents are written in English. The guides in `docs/` are available in English and Japanese. The design records under `docs/adr/` are in English. Most existing code comments are still in Japanese and are being translated gradually. The UI, the messages the server returns, and the launcher's output are available in both languages.

### Running locally

```bash
cd frontend && npm ci && npm run build        # build the UI (the backend serves dist/)
cd ../backend && FAKE_PROVIDER=1 DATA_DIR=$(mktemp -d) uv run python -m app   # no billing, throwaway data
```

To work on the UI with live reload, keep the backend running and run `npm run dev` in `frontend/` (`/api` is proxied to `127.0.0.1:8000`). Without `FAKE_PROVIDER` and `DATA_DIR`, the server uses your real API key and `data/`.

### Tests and lint

```bash
cd backend && uv run pytest -q && uv run ruff check . && uv run ruff format --check .
cd frontend && npm test && npm run lint && npm run build
```

After changing the API, run `npm run gen:api` in `frontend/` to regenerate the TypeScript types.

### Localization

UI strings are not written in code; they live in one JSON file per language (`frontend/src/i18n/locales/` for the UI, `backend/app/locales/` for the server). See [docs/localization.md](docs/localization.md) for how to add strings, fix translations, and add a language.

## License

[Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for copyright notices.
