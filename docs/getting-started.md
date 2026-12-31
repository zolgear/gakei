# Getting started

English | [日本語](ja/getting-started.md)

How to install GAKEI on your own PC and start it. To run it on a server or a NAS that is always on, see [docker.md](docker.md).

## Requirements

- [Git](https://git-scm.com/)
- [Node.js](https://nodejs.org/) 22.12 or later (24 LTS recommended), used to build the UI
- An OpenAI API key with access to the image APIs

Python and [uv](https://docs.astral.sh/uv/) are set up by the launcher script (if uv is missing, it asks before installing it). Tested on Windows and Linux.

## Install and start

```bash
git clone https://github.com/zolgear/gakei.git
cd gakei
./run.sh          # On Windows use run.bat (double-clicking it from Explorer also works)
```

The first run takes a few minutes to fetch dependencies and build the UI. Once started, a browser opens at `http://127.0.0.1:8000`. Register your OpenAI API key from the gear icon (Settings) in the top right to start generating and editing.

- **Updating:** run `git pull`, then `./run.sh` (`run.bat`) again. The UI is rebuilt automatically if its source has changed.
- **Startup options:** `--port 8001`, `--data-dir <absolute path>`, `--no-browser` (don't open a browser), `--host`.
- **Data:** generated images, SQLite, and the API key saved from Settings (`secrets.json`) live under `data/`. Back up or delete that directory as a whole. Don't delete or move image files inside it directly, or the images will stop displaying. Delete images from the UI instead ([configuration.md](configuration.md)).

Configuration through environment variables (API key, base URL, data directory, timeouts, and so on) is described in [configuration.md](configuration.md). It is not usually needed.

## Notes

- **There is no authentication by default.** GAKEI listens only on `127.0.0.1`, so it can be opened only from the same machine. For multiple users, set up the OIDC connection (e.g. Google or Keycloak) and the admin emails in the admin settings under "Authentication", and enable authentication after a test sign-in succeeds; login is then required (no restart needed). Only the people listed in the admin emails can change admin settings such as the API key. These can also be set in `.env`, and if nobody can sign in, write `AUTH_MODE=none` in `.env` and restart to disable authentication temporarily. See [auth.md](auth.md).
- **To use it from another machine, use an SSH port forward.** For example: `ssh -L 8000:127.0.0.1:8000 <server>`. If you expose it on the LAN with `--host 0.0.0.0`, anyone on the same network can generate images with your key or replace the key.
- **The API key is stored in plain text in `data/secrets.json`.** Don't share `data/` with others.
- **ComfyUI Desktop also uses port 8000 by default.** When running both, start GAKEI with something like `--port 8792`.
