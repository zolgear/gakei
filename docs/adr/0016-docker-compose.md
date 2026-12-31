# ADR-0016: Provide a Docker image and a Compose file

**Status:** Proposed
**Date:** 2026-09-26

## Context

ADR-0012 adopted `git clone` and a start script as the distribution method for individuals. It did not adopt Docker, because it "requires Docker Desktop, which is a high barrier on a personal PC". For personal PCs, this judgment does not change.

On the other hand, Docker is easier for people who want to put GAKEI on an always-on home server, a NAS, or a Linux server at work. There is no need to install Node or uv, updating is just rebuilding the image, and the data location can be stated explicitly as a volume.

The main track (ADR-0002) also assumes "one container image", so being able to build an image at the local MVP stage does not conflict with the main track either.

## Decision

1. **Put `Dockerfile`, `compose.yaml`, and `.dockerignore` at the repository root.** The start script (ADR-0012) remains the main way to set up, and Docker is an additional choice for people who want to run it on a server.
2. **The image is made with a multi-stage build.**
   - Stage 1 runs `npm ci` and `npm run build` on Node 24 and produces `frontend/dist`.
   - Stage 2 installs the dependencies with uv into a Python 3.12 slim image (excluding development ones, exactly as in `uv.lock`), and copies the backend and the `dist` from stage 1. The layout is the same as in the repository (`backend/` and `frontend/dist`), so the app's path resolution does not change. Node is not included in the image.
   - It runs as a non-root user.
   - The defaults are `HOST=0.0.0.0`, `PORT=8000`, and `DATA_DIR=/data`. The start command is `python -m app` (not the launcher, since neither a build nor a browser is needed).
   - It must build on both `amd64` and `arm64` (it is enough that the base images support both; ~~no multi-architecture build for publication~~). (Amended 2026-09-27: ADR-0021 decided to do a multi-architecture build and push it to GHCR at release time. The check build in CI (`ci.yml`) remains single-architecture.)
3. **Compose has only one service.** No other parts (DB, reverse proxy, ComfyUI) are bundled. (Note 2026-09-29: ADR-0027 changed this to a setup that bundles PostgreSQL. Commenting it out restores the original SQLite-only setup.)
   - For data, a named volume is mounted at `/data`. SQLite, the images, and the API key saved on the screen go here.
   - The default published address on the host is `127.0.0.1:8000`. Inside the container it listens on `0.0.0.0`, but it is not exposed outside the host. Variables (`GAKEI_BIND`, `GAKEI_PORT`) can change this.
   - It reads `.env` at the repository root if there is one (it starts without it too). However, `HOST`, `PORT`, and `DATA_DIR` are overridden with values for the container, so that a `.env` made for running locally can be used as is.
   - `host.docker.internal` points to the host, so that ComfyUI running on the host can be reached. Set the connection to `http://host.docker.internal:8188` in the settings screen.
4. **Only one replica.** The local MVP executes jobs inside the api process, and the DB is SQLite, so several containers must not share the same volume. (Note 2026-09-29: ADR-0027 made PostgreSQL selectable, but jobs are still executed inside the api process, so this constraint is the same with PostgreSQL.)
5. **There is still no authentication.** To expose it to a LAN or the internet, the user puts something in front, such as a reverse proxy with authentication. State this clearly in the README, and do not expose it by default in Compose.
6. ~~**The image is not published to a registry.** Users clone and build with `docker compose up -d --build`. Publishing will be considered again after the OSS release (ADR-0011).~~ (Amended 2026-09-27: ADR-0021 decided to publish the image to GHCR (`ghcr.io/zolgear/gakei`). ADR-0021 replaces this item. `compose.yaml` stays as it is, for people who clone and build.)
7. **CI checks that the image builds and starts.** On Linux, run `docker build`, start it with `FAKE_PROVIDER=1` (ADR-0017), and check that `/api/capabilities` responds. (Added 2026-09-30, Issue #43: waiting for startup uses `GET /api/health`, which needs no sign-in, and `/api/capabilities` is checked after that. The image's `HEALTHCHECK` also uses `/api/health`.)

## Options Considered

| Option | Assessment |
|---|---|
| A: Start script only (current state) | Works on a server too, but Node and uv must be installed, and users have to provide their own way to keep it running (such as systemd) |
| B: Bundle a Dockerfile and Compose file, and let users build (adopted) | With Docker, nothing else is needed. `restart: unless-stopped` keeps it running |
| C: B plus publishing the image to GHCR | Even cloning becomes unnecessary, but it needs a release process and license notices for the bundled dependencies (ADR-0011) |

| Data location | Assessment |
|---|---|
| A: Named volume (adopted) | No permission problems. Backups go through `docker run`, which is a little more work |
| B: Bind mount (`./data`) | Directly visible from the host, but writes can fail when the user in the container does not match the file owner on the host. The README shows how to switch |

## Consequences

- People who run it on a server need only Docker.
- Because `.env` is read, an API key in `.env` at the repository root is also passed to the container.
- Seen from the container, the ComfyUI connection is not a loopback address, so the startup warning (ADR-0013) appears.
- CI gains a Docker build and takes a little longer.
- Option C (Docker) in the Options Considered of ADR-0012 remains not adopted for personal PCs. This ADR is an additional means for servers.

## Action Items

1. [x] `Dockerfile`, `.dockerignore`, `compose.yaml`
2. [x] Add a CI job that builds the image and checks that it starts
3. [x] Add starting with Docker and its cautions to the README (Japanese and English), with supplementary notes in `docs/configuration.md`
4. [x] Add Docker to the commands in CLAUDE.md
