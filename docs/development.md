# Development

GAKEI is built with AI agents in [Claude Code](https://claude.com/claude-code), and we recommend Claude Code for making changes as well. [CLAUDE.md](../CLAUDE.md) at the repository root describes the commands, structure, and working rules; agents read it before starting work. If you make changes by hand, read it first too.

New code comments and documents are written in English. The guides in `docs/` are available in English and Japanese. The design records under `docs/adr/` are in English. Most existing code comments are still in Japanese and are being translated gradually. The UI, the messages the server returns, and the launcher's output are available in both languages.

## Running locally

```bash
cd frontend && npm ci && npm run build        # build the UI (the backend serves dist/)
cd ../backend && FAKE_PROVIDER=1 DATA_DIR=$(mktemp -d) uv run python -m app   # no billing, throwaway data
```

To work on the UI with live reload, keep the backend running and run `npm run dev` in `frontend/` (`/api` is proxied to `127.0.0.1:8000`). Without `FAKE_PROVIDER` and `DATA_DIR`, the server uses your real API key and `data/`.

## Tests and lint

```bash
cd backend && uv run pytest -q && uv run ruff check . && uv run ruff format --check .
cd frontend && npm test && npm run lint && npm run build
```

After changing the API, run `npm run gen:api` in `frontend/` to regenerate the TypeScript types.

CI runners sometimes stall for several seconds, so write tests whose result does not depend on speed:

- **Do not assert that something finished within N seconds.** Check the state instead. For example, to show that a call does not wait for a server, hold the fake server's response and check that the call returned while it was still held (`backend/tests/test_capabilities_nonblocking.py`).
- **When waiting for background work, poll for the exact thing you check next,** with a limit of 30 seconds. A worker may still have steps left after it records `succeeded`.

## Localization

UI strings are not written in code; they live in one JSON file per language (`frontend/src/i18n/locales/` for the UI, `backend/app/locales/` for the server). See [localization.md](localization.md) for how to add strings, fix translations, and add a language.
