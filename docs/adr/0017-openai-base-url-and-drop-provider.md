# ADR-0017: Make the OpenAI endpoint (base URL) configurable and drop the `PROVIDER` setting

**Status:** Proposed
**Date:** 2026-09-26

## Context

- **`PROVIDER` has less to do.** ADR-0013 introduced the provider registry, so OpenAI and ComfyUI can be used at the same time. The only thing `PROVIDER` still decides is whether the primary provider is `openai` or `fake`. `fake` is an implementation for development and tests that returns dummy images; it is not something users choose. Even so, `PROVIDER` appears in the user-facing settings docs (`docs/configuration.md`, `.env.example`, and the README).
- **We want to go through OpenAI-compatible proxies.** With a proxy such as LiteLLM, an organization can manage keys centrally, collect usage figures, and set limits per user. Today the endpoint is fixed to OpenAI itself, so a proxy cannot be used.

## Decision

### 1. Drop `PROVIDER` and demote `fake` to a development flag

- OpenAI is always the primary provider (registry key `openai`).
- Only when the environment variable `FAKE_PROVIDER=1` is set, `fake` is registered as the primary provider instead of OpenAI (registry key `fake`. The `provider` column of a Run also records `fake`, so dummy Runs can be told apart). This flag is for development, CI, and checking. It is not listed in the user-facing settings docs (`docs/configuration.md`, `.env.example`, and the quick start in the README). It is documented only in the "Development" section of the README and in CLAUDE.md.
- Automated tests do not go through the environment variable. They use `fake` by passing settings to `create_app` (replacing the existing fixture in `conftest.py`).
- **Safeguard for migration:** if GAKEI is started with `PROVIDER` still set:
  - `PROVIDER=openai`: ignore it and show a warning (same behavior as before).
  - Anything else (such as `fake`): abort startup and tell the user to use `FAKE_PROVIDER=1`. GAKEI does not silently start with OpenAI, to prevent someone who meant `PROVIDER=fake` from being charged by the real API.

### 2. Make the OpenAI base URL configurable

- It can be set with the environment variable `OPENAI_BASE_URL` or on the settings screen. It is handled the same way as the API key (ADR-0012 Decision 4).
  - Precedence: environment variable / `.env` > value saved on the screen > not set (OpenAI itself).
  - While it is set by an environment variable, it cannot be changed or deleted on the screen (409).
  - A value saved on the screen goes into `DATA_DIR/secrets.json`, the same file as the key (this keeps the key and endpoint pair in one place. The URL can contain internal host names, so it is protected with the same permissions as the key).
- The value is passed as is to `base_url` of the OpenAI SDK (normally including `/v1`. Example: `http://127.0.0.1:4000/v1`). Only `http` / `https` are accepted, and a value that contains user information (`user:pass@`), a query, or a fragment is rejected. A trailing `/` is removed.
- When the base URL is saved on the screen and a key is in effect, the key is checked against that URL (list of models; as in ADR-0012, only 401 is rejected). Without a key, only the format is checked before saving. Conversely, the check done when saving a key uses the base URL in effect at that time.
- The screen shows the base URL in full (it is not a secret).
- If `http` (without TLS) to anything other than loopback is set, a warning is logged at startup and on saving, because the key and images travel in plain text (the same treatment as the ComfyUI warning; ADR-0013).
- The base URL is not recorded in the Run (neither is the key. `params` in ADR-0003 holds the values sent to the API, which do not include the endpoint).
- The model names on the proxy must be the same as the ones GAKEI sends (defined in `openai_spec.py`). GAKEI does not map model names (aliases). Estimated costs (pricing) stay at OpenAI's prices, so through a proxy they may not match the actual bill.

### 3. Screen

- In the OpenAI section of the settings screen, place "Base URL" next to the API key. Indicate that OpenAI itself is used when it is empty. When it is set by an environment variable, show it read-only with its source, as for the key.
- Following ADR-0015, the strings go into the Japanese and English JSON files.

### 4. Remove models the endpoint cannot use from the choices (added 2026-12-17)

The model definitions (`openai_spec.py`) are fixed, and all of them appeared as choices whatever the endpoint was. If the endpoint (an OpenAI-compatible proxy, Azure OpenAI, and so on) has only some of the models, some choices can be selected but always fail. Two mechanisms are combined to remove unusable models from the choices and from Run validation.

- **Remove by the endpoint's model list (enabled by default):** remove models that are not in the endpoint's model list (`GET /models`, the same free API used to check the key).
  - If the list cannot be fetched (403 for a key without permission to list, an endpoint that does not support listing, or no connection), nothing is removed.
  - If the list contains none of the models GAKEI knows, nothing is removed either (the endpoint is assumed not to list image models. It is better to keep showing them as before than to remove everything and make GAKEI unusable).
  - Names in the list that contain `*` are matched as wildcards (some proxies register model names with wildcards and list them as they are).
  - The list is fetched in the background and remembered for a short time (60 seconds) per pair of key and endpoint. `GET /api/capabilities` and Run creation are not kept waiting. If the list has never been fetched, the first request waits only briefly (0.2 seconds); if the fetch is not done by then, the response is returned unfiltered with `checking: true` (the frontend reloads it a little later, as in ADR-0013 section 6).
  - Models that are listed but cannot be used remain (the Azure OpenAI list returns the models available to the resource, not the ones that are deployed). These are removed with the next setting.
- **Remove by the administrator:** in "Models to use" in the OpenAI admin settings, choose the models to leave out of the choices. Not all of them can be removed.
- Filtering by the list can be turned off in the admin settings (for endpoints whose list does not match reality).
- If the default model is removed, the first of the remaining models becomes the default. If none remain, OpenAI is reported as "unavailable" with the reason.
- The settings are stored in `app_setting` (they are not secret). The API is `GET` / `PATCH /api/settings/openai-models` (only administrators can update). `GET` returns, for each model, whether it is in the list (null if that cannot be determined).
- Past Runs, prompt sets, and estimated costs do not change (Runs of removed models can still be viewed).

## Options Considered

| How to keep `fake` | Assessment |
|---|---|
| A: A development flag, `FAKE_PROVIDER=1` (chosen) | It can be removed from the user-facing settings. A way to start without a real key and check the screens remains, and so does the CI startup check |
| B: Tests only | The simplest, but leaves no way to start the server and check it without a real key |
| C: Build an OpenAI-compatible dummy server and point the base URL at it | Exercises the real path, but it would have to imitate streaming and partial images too, which is a lot of work |

| Where to set the base URL | Assessment |
|---|---|
| A: Environment variable and settings screen (chosen) | Consistent with the key. With Docker (ADR-0016), it can also be set without touching `.env` |
| B: Environment variable only | A small change, but it stays confusing: the key can be set on the screen while the endpoint is in `.env` |

| How to remove unusable models (2026-12-17) | Assessment |
|---|---|
| A: By the endpoint's model list | Needs no setup. If an endpoint's list does not match reality, it may remove too many or too few |
| B: By hand, by an administrator | Reliable. Has to be corrected by hand each time the endpoint changes |
| C: Both (chosen) | Most endpoints work without setup, and the ones that do not can be corrected by hand |

## Consequences

- `PROVIDER` disappears from `docs/configuration.md`, `.env.example`, and the README, and `OPENAI_BASE_URL` is added.
- `PROVIDER=fake` in CLAUDE.md, `docs/localization.md`, and CI is replaced by `FAKE_PROVIDER=1`. The Docker CI job of ADR-0016 (PR #24) is replaced the same way after it is merged.
- "Primary provider (the `PROVIDER` setting)" in ADR-0013 is to be read as "primary provider (OpenAI, or fake when `FAKE_PROVIDER=1`)". The text of ADR-0013 is not changed; this ADR overrides it.
- When going through a proxy, the key, prompts, and images are handed to the proxy. Whether the proxy can be trusted is the user's responsibility.
- This is separate from how the main track (Azure OpenAI; ADR-0005) handles its endpoint, and the plan for the main track does not change.

## Action Items

1. [x] Drop `PROVIDER`, introduce `FAKE_PROVIDER`, and add the migration check at startup
2. [x] Change how tests (`conftest.py`) select fake, from the environment variable to injected settings
3. [x] `OPENAI_BASE_URL`, saving to `secrets.json`, the settings API, and using the base URL for the key check
4. [x] Settings screen (Japanese and English)
5. [x] Docs (`docs/configuration.md`, `.env.example`, README, `docs/localization.md`, CLAUDE.md) and CI
