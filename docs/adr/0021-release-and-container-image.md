# ADR-0021: Releases (versions and tags) and publishing the container image

**Status:** Proposed
**Date:** 2026-09-27

## Context

- ADR-0011 decided to publish the source under Apache-2.0, and preparations are under way. After publication, users and developers need to be able to say in the same words "which point in time am I using" (for bug reports, update notices, and "merged" marks in ADRs). At present there are neither versions nor tags, and `0.1.0` in `backend/pyproject.toml` and `0.0.0` in `frontend/package.json` refer to nothing.
- ADR-0016 set the policy that the Docker image is not published to a registry, and users clone and build. Decision 6 said that "publishing will be considered again after the OSS release". If the image is published, people who run it on a server no longer need to clone or to have Node or uv, and can start it with a single `docker run`.
- To release the image as a distributable, license notices for the bundled third-party libraries are needed (ADR-0011 Consequences, Action Item 4). Python wheels go into the image with their license documents inside `dist-info`, but the frontend bundle (`frontend/dist`) does not contain the libraries' license documents.
- The public repository will be newly created (ADR-0011 Decision 2). So we want to prepare and try the release mechanism while still in the private repository, so that after publication it works just by pushing the first tag.

## Decision

### 1. Versions and tags

- **Versions follow SemVer.** While GAKEI is a local MVP, they are `0.y.z`. `0.y` goes up for added features that users can see and for incompatible changes (when the meaning of a setting name or the DB changes), and `z` for fixes and small improvements. It becomes `1.0.0` not when work on the main track (Azure) starts, but when the user judges it "complete as a local MVP".
- **The source of truth for the version is one place, `version` in `backend/pyproject.toml`.** `version` in `frontend/package.json` is not used (it is a package with `"private": true` that is not published to npm, so it stays `0.0.0`). The server reads `pyproject.toml` at startup and shows the version on the screen and in the API (section 3).
- **Tags are `vX.Y.Z`** (starting with `v`). Prereleases are `vX.Y.Z-rc.N`. Tags are put only on commits on main.
- **There are two branches, `dev` and `main`** (added 2026-09-27). Development is gathered in `dev` through PRs, and a `dev` → `main` PR is made only for a release. `main` always points to a released state and is also the default branch (what users get when they clone is a released state. The PR target is set to `dev` explicitly). Rulesets enforce PR-only changes, required CI, and no force push on both, and forbid deleting or overwriting `v*` tags.
- **Release steps:** (1) On `dev`, make a PR that raises the version in `pyproject.toml`, and merge it. (2) Merge the `dev` → `main` PR. (3) On main, `git tag vX.Y.Z && git push origin vX.Y.Z`. (4) The rest is automatic (section 2). The steps are written in `docs/release.md`.
- **Release notes use GitHub's automatic generation** (a list of merged PRs) and are not written by hand. If there is something to add, edit the body of the GitHub Release afterward.
- No CHANGELOG file is made. Follow the background of changes in the ADRs and GitHub Releases.

### 2. Release automation (GitHub Actions `release.yml`)

It runs when a `v*` tag is pushed. The steps are as follows, and it stops at any step that fails.

1. **Check that the tag and the version match.** It fails unless `version` in `pyproject.toml` is `X.Y.Z` and the tag is `vX.Y.Z` (this prevents mistyped tags and tags where the version was not raised). A prerelease `vX.Y.Z-rc.N` is "a candidate for the upcoming `X.Y.Z`", so only `vX.Y.Z` before the `-` is compared (PEP 440 does not allow the `-rc.N` form in `pyproject.toml`, and we do not want to rewrite the version for every candidate).
2. **Build the image for `linux/amd64` and check that it starts.** As in the docker job in CI, start it with `FAKE_PROVIDER=1` and check `/api/capabilities` and `/` (`<title>GAKEI</title>`). This happens before the push, so a broken image is not published. (Added 2026-09-30, Issue #43: waiting for startup uses the liveness check `GET /api/health`, which needs no sign-in, and `/api/capabilities` and `/` are checked after that. The image's `HEALTHCHECK` also calls `/api/health`. In oidc mode `/api/capabilities` needs a sign-in, so the health check would get a 401 and become unhealthy.)
3. **Build multi-architecture for `linux/amd64` and `linux/arm64` and push to GHCR.** The image name is `ghcr.io/<owner>/gakei` (taken from `github.repository`. In the public repository it is `ghcr.io/zolgear/gakei`).
   - Tags: `X.Y.Z`, `X.Y`, `latest`. A prerelease (such as `-rc.N`) gets only `X.Y.Z-rc.N`, and `X.Y` and `latest` do not move.
   - Add OCI labels (`org.opencontainers.image.source` / `version` / `revision` / `licenses`). `source` links the GHCR package to the repository, and the README appears on the package page.
   - The frontend build stage (Node) runs only once, on the build machine's architecture with `--platform=$BUILDPLATFORM`, and the resulting `dist` is copied to both runtime stages (running `npm ci` and `vite build` on QEMU is several times slower with the same result).
   - `GAKEI_COMMIT` (the commit SHA) is passed as a build argument and becomes an environment variable of the image (section 3).
4. **Extract the third-party license notices (section 4) from the image.**
5. **Create a GitHub Release.** The body is the automatically generated release notes. The only attachment is the one file of third-party license notices. If the tag contains `-`, it is marked as a Pre-release. No binaries are distributed (users clone, or pull the image).

Other points:

- The workflow's permissions are only `contents: write` (creating the Release) and `packages: write` (GHCR). `GITHUB_TOKEN` is enough; no personal token or secret is needed.
- The visibility of the GHCR package follows the repository. Pushing from Actions in a public repository makes it public automatically (confirmed with `v0.1.0` on 2026-09-27. We had expected to switch it by hand, but that was not needed). Only when pushing from a private repository, make it public by hand on the settings screen (`docs/release.md`).
- While still in the private repository, run it once with a prerelease tag such as `v0.1.0-rc.1` to check it. Delete the package and Release created at that time before the first release in the public repository (the name is the same, `ghcr.io/zolgear/gakei`, and a leftover package linked to the old repository would cause confusion).
- The docker job in CI (`ci.yml`) does not change (still a single-architecture build and a startup check). A multi-architecture build takes time, so it is done only at release.

### 2a. Dev images (added 2026-10-01)

To try the pre-release state of dev on a server, dev images are published too (the user's decision).

- **They are made only when we decide to make one** (`.github/workflows/dev-image.yml`). They are not made on every push to dev or every PR (because a multi-architecture build takes time). There are two triggers.
  - A push to the `dev-image` branch (`git push -f origin origin/dev:dev-image`). This branch is used only as a trigger, not for development. If the pushed commit is not contained in dev, it fails (changes that have not been reviewed are not published).
  - A manual run (`workflow_dispatch`). It fails if run on any branch other than dev. However, `workflow_dispatch` can be run only if the workflow file is on the default branch (`main`). `main` moves only at a release, so the push is what we mainly use.
- The steps are the same as 2 and 3 of section 2 (check startup on `linux/amd64`, then push for `linux/amd64` and `linux/arm64`). `GAKEI_COMMIT` is passed, so `/api/about` and "About GAKEI" in the settings screen show the commit.
- The tags are `dev` (the latest dev image. It moves on every run) and `dev-<first 7 characters of the commit SHA>`. `latest`, `X.Y.Z`, and `X.Y` do not move, and no GitHub Release is created.
- The package is public, so anyone can pull the dev images too. They are not listed in the user-facing guidance (README), only in `docs/release.md`. A dev image is a pre-release state. If `upgrade head` at startup (ADR-0008) moves the DB ahead, going back to a released version needs a DB backup.
- Old `dev-<SHA>` tags are not deleted automatically. If there are too many, delete them on the GHCR package screen.

### 3. Show the version and third-party license notices on the screen and in the API

- **`GET /api/about`** → `{ "version": "0.1.0", "commit": "abc1234..." | null }`. `version` comes from `pyproject.toml` and `commit` from the environment variable `GAKEI_COMMIT` (`null` if not set. It is null when running with the start script. We do not call git to fill it in). Like the other APIs, it requires sign-in (ADR-0019).
- **"About GAKEI" in the settings screen** (ADR-0011) shows the version below the copyright notice (with the first 7 characters of the commit in parentheses, if there is one), and gets a link to the third-party license notices.
- **`GET /api/about/third-party-notices`** → the list (section 4) as `text/plain; charset=utf-8`.

### 4. Third-party license notices (ADR-0011 Action Item 4)

The name, version, license, URL, and license text of each bundled third-party library are gathered in one text. Generation has two stages.

- **Frontend:** `frontend/scripts/third-party-notices.mjs` runs at the end of `npm run build` and creates `frontend/dist/third-party-notices.txt`. It covers the entries in `packages` of `package-lock.json` that are not `dev: true` (excluding the root). The license name is `license` in each package's `package.json`, and the text is `LICENSE*` / `LICENCE*` / `COPYING*` in `node_modules/<name>/` (if there is none, it says "no text"). Because it goes into `dist`, it is at the same place (`/third-party-notices.txt`) with the start script and with Docker.
- **Server:** `app/domain/third_party.py` collects the name, version, license (in the order `License-Expression` → `License` → `Classifier: License ::`), URL, and the text of `License-File` from the distributions in the running Python environment (`importlib.metadata`), and appends the frontend's `third-party-notices.txt` at the end. Development dependencies (pytest, ruff, and so on) are not in the Docker image but are in the environment run with the start script. Listing them does no harm, so no exclusion mechanism is made.
- **Attaching to distributables:** `python -m app.tools.third_party_notices <output path>` (`-` for standard output) writes out the same content. The release workflow runs this in the image it built, extracts `THIRD_PARTY_NOTICES.txt`, and attaches it to the GitHub Release. Inside the image it can be read through the API (section 3).
- GAKEI's own LICENSE and NOTICE are copied to `/app/` in the image.

### 5. `compose.yaml` and the README

- **`compose.yaml` does not change** (it stays for people who clone and build). If `image:` were the GHCR name, a local image built with `--build` would have the same name as the published image, and it would be confusing when to use `pull` and when `up --build`.
- In the Docker section of the README, put **an example of starting from the published image without cloning** (`docker run` and its Compose equivalent) first, and move the clone-and-build steps later as "if you want to make your own changes". To update, use `docker compose pull && docker compose up -d` (published image) or `git pull && docker compose up -d --build` (your own build).
- Add one line to the README on where to find versions and releases (GitHub Releases, and "About GAKEI" in the settings screen).

## Options Considered

| Source of truth for the version | Assessment |
|---|---|
| A: One place, `backend/pyproject.toml` (adopted) | One place to change. Python just reads it with `tomllib`. The frontend receives it from the API |
| B: Keep `pyproject.toml` and `package.json` in sync | Needs a test that the two match. Nobody uses the version in `package.json` |
| C: Derive it from the tag (embed at build time) | When running with the start script, the tag may not exist locally (for example, when downloaded as a zip). Having it written in a file is more reliable |

| How to make the third-party license notices | Assessment |
|---|---|
| A: Generate at build time, serve through the API, attach to the Release (adopted) | Follows dependency changes automatically. No extra tool such as `license-checker` is needed (`package-lock.json` and `importlib.metadata` are enough) |
| B: Keep a handwritten list in the repository | It gets forgotten when a dependency is added. The same problem as the list that ADR-0011 made once and threw away (2026-09-25) |
| C: Do nothing (only Python's dist-info) | No notices for the frontend bundle, so the conditions of Apache-2.0 / MIT are not met |

| `image:` in `compose.yaml` | Assessment |
|---|---|
| A: Keep the name of the local build (adopted) | The existing steps do not change. The published image is covered by the `docker run` / Compose examples in the README |
| B: Use the GHCR name and keep `build:` too | `up -d` builds if there is no image and uses it if there is one, so it is hard to tell which one is running |

## Trade-off Analysis

- A published image makes setup easier, but every release runs a build of ~10 minutes (for the arm64 Python dependencies, `uv sync` runs on QEMU. Wheels are available, so it is almost entirely copying). This happens only as often as we tag, so we accept it.
- Moving `latest` means that `docker compose pull` can move to a new version without notice. The local MVP automatically runs `upgrade head` on the DB at startup (ADR-0008), so going back after moving up needs a DB backup. Add "before updating" to the backup guidance in the README.
- The third-party license notices are generated automatically, so packages without `license` in `package.json`, or that do not bundle a license document, appear as "unknown" or "no text". We do not hide this. We look at the output and deal with individual cases if something stands out.

## Consequences

- Users can put it on a server just by pulling `ghcr.io/zolgear/gakei:latest` (or `0.y`).
- ADR-0016 Decision 6 (not publishing the image) is replaced by this ADR. ADR-0011 Action Item 4 (third-party license notices) is met by section 4.
- When dependencies are added, they appear in the notices without any extra work.
- `docs/release.md` holds the release steps (the PR that raises the version → tag → checks → what to do on failure, how to make GHCR public, and the rehearsal in the private repository).
- The version appears in the settings screen in developer environments (`run.sh`) too, so people can include it in bug reports.
- (Added 2026-09-30, Issue #43) The image's `HEALTHCHECK` and the wait for startup in CI use `GET /api/health` (no sign-in needed. Returns only `{"status":"ok"}`). The container becomes healthy even with `AUTH_MODE=oidc`.

## Action Items

1. [x] `GET /api/about`, `GET /api/about/third-party-notices`, `app/version.py`, `app/domain/third_party.py`, `app.tools.third_party_notices`
2. [x] `frontend/scripts/third-party-notices.mjs` and adding it to `npm run build`, and the version and a link to the notices in "About GAKEI"
3. [x] `Dockerfile` (`$BUILDPLATFORM`, `GAKEI_COMMIT`, copying LICENSE / NOTICE, OCI labels), `.github/workflows/release.yml`
4. [x] `docs/release.md`, the Docker section of the README (Japanese and English), `docs/configuration.md` (`GAKEI_COMMIT` is not something users set, so it is not listed), CLAUDE.md, and additions to ADR-0016 / ADR-0011
5. [x] Push `v0.1.0-rc.1` in the private repository to run the workflow once, then delete the package and Release (2026-09-27. `v0.1.0` was released publicly on the same day)
6. [x] Dev images (section 2a. `dev-image.yml`, `docs/release.md`. 2026-10-01)
