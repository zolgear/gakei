# ADR-0012: Easy local self-hosting for individuals

**Status:** Proposed
**Date:** 2026-09-23

## Context

Before publishing the source (ADR-0011), we want the local MVP (ADR-0008) to be something an individual can easily run on their own PC, like ComfyUI or Stable Diffusion WebUI. The current setup procedure has these problems.

- `npm install` stops on a peer dependency conflict (`openapi-typescript` 7.13.0 requires TypeScript 5.x, and this repository uses 6.x).
- Users have to run each step themselves, in order: uv, Node, creating `.env`, building the frontend, and starting the server.
- The default in `backend/.env.example` is `PROVIDER=fake`, so if you only fill in the key as the README says, you get nothing but dummy images.
- The API key can be set only by editing `.env` by hand. Without a key, a server with `PROVIDER=openai` does not start.
- Operation on Windows has not been checked.

## Decision

1. **Setup is `git clone` plus a start script.** Put `run.sh` (Linux) and `run.bat` (Windows) at the repository root. The user's procedure is only "clone and run the start script". To update, `git pull` and run the start script again.
2. **The start script sets up uv and leaves the rest to a Python launcher.**
   - If uv is missing, it asks whether to install it (`[Y/n]`) and then runs the official installer. uv provides Python itself.
   - The launcher (`backend/app/launch.py`) handles the OS-independent work: checking the Node version, deciding whether the frontend needs a build and building it, starting the server, and opening the browser.
3. **The frontend is built with Node on the user's PC.** Node.js 22.12 or later is required (24 recommended). The launcher records a hash of the frontend source and lock file in `frontend/dist`, and runs `npm ci` and `npm run build` only when it has changed. Even without Node, GAKEI can start if the built dist is up to date.
4. **The API key can also be entered in the settings screen.**
   - It is saved in `secrets.json` in the data directory. On POSIX the file permissions are set to 0600. On Windows we rely on the access control of the user profile.
   - A key in an environment variable or `.env` takes precedence over one saved on the screen. In that case it cannot be changed from the screen.
   - The key is never returned to the browser. The screen shows only whether it is configured and where it comes from, and no part of the key (such as the last characters) (amended 2026-09-30. Originally the last 4 characters were shown). When saving, GAKEI checks that the key is valid by calling a free OpenAI API (the model list). Only an authentication error (401) is rejected; insufficient permission (403) is accepted. This is because a restricted key with only image permissions cannot read the model list, but the key itself is valid (added 2026-09-23).
   - The server starts even without a key. Trying to create a run without a key returns an error and does not create a Run.
5. **The supported OSes are Windows and Linux.** GitHub Actions runs the tests, the build, and a launcher startup check on both. macOS is expected to work but is not guaranteed.
   - The backend tests run on Windows are narrowed down to those where the OS makes a difference (amended 2026-10-04). They cover startup and the launcher, file I/O (storage keys and paths, originals and derived images, `secrets.json`, avatars, the model download location), the SQLite file and migrations at startup, local time, and character encodings and locale. These test files get the pytest marker `windows`, and on a push to `dev`, Windows runs only `pytest -m windows`. The build and the launcher startup check still run every time, as before.
   - The full test suite runs on Windows too for release PRs (`dev` → `main`), pushes to `main`, a weekly scheduled run (against `dev`), and manual runs. These catch forgotten markers.
   - Reason: on GitHub's Windows runners the full test suite takes 25 to 80 minutes (about 4 minutes on Linux). The 13 failures that happened only on Windows between 2026-09-29 and 10-04 were all portability problems in the tests (APIs that exist only on Unix, error messages that vary by OS, concurrent writes during test collection), not defects that affect Windows users. For the way Windows users run GAKEI (personal mode started with `run.bat`, SQLite, local storage), the area where the OS makes a difference is limited.
6. **The npm peer dependency conflict is resolved with `overrides` in `package.json`.** `npm ci` and `npm install` must succeed without flags.

We add "individuals can easily self-host locally" to the goals in ADR-0001. The policy for the main track (Azure, Entra ID, audit trail) does not change. The local version still has no authentication or audit trail, and by default listens only on `127.0.0.1`.

## Options Considered

| Distribution method | Assessment |
|---|---|
| A: `git clone` and a start script (adopted) | The same as ComfyUI and SD WebUI, so users are familiar with it. Updating is just `git pull` |
| B: PyPI (`uvx gakei`) | Starts with one line, but requires renaming the Python package (`app` → `gakei`) and running a PyPI publishing process |
| C: Docker | Requires Docker Desktop, which is a high barrier on a personal PC |

| How to deliver the frontend | Assessment |
|---|---|
| A: Build locally with Node (adopted) | The mechanism is simple. Users need Node |
| B: Put a prebuilt version on GitHub Releases | Users do not need Node, but it adds release CI and download handling |
| C: Commit dist | Cloning is all that is needed, but every change produces a large diff |

## Consequences

- Users need only Git and Node.js (22.12 or later). The start script provides uv and Python.
- The API key is stored in plain text in the data directory. The README must say that the data directory needs to be handled with care.
- When exposed to the LAN (`HOST=0.0.0.0`), anyone on the same network can replace the key. They cannot read out the full key.
- Adding Windows CI may turn up Windows-specific defects, such as path handling and file locking. If so, fix them within the scope of this ADR.
- On Windows, only marked tests run on each push to `dev`, so if an unmarked test breaks only on Windows, we notice at the release PR or the weekly scheduled run. When adding a test where the OS makes a difference, add the marker (added 2026-10-04).

## Action Items

1. [x] `run.sh`, `run.bat`, `backend/app/launch.py`
2. [x] The settings API for the API key (`/api/settings/openai-key`), and a provider that starts without a key
3. [x] The settings screen, and guidance when no key is set
4. [x] npm `overrides`, and `.env.example` at the root
5. [x] GitHub Actions (Windows and Linux)
   - [x] Narrow the Windows tests with the `windows` marker (2026-10-04)
6. [x] Quick start in the README
