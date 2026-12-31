# ADR-0064: Add Gemini (Nano Banana 3) as a provider

**Status:** Proposed
**Date:** 2026-12-12

## Context

On 2026-12-08, Google released the image model Nano Banana 3 (model ID `gemini-nano-banana-3`). It is available on the paid tier of the Gemini API (a Google AI Studio API key) and on Gemini for business (a Google Cloud project, `location="global"` only). There is no free tier for image generation. The plan is in Issue #251.

GAKEI currently uses OpenAI as its only external image API (the others are a local ComfyUI and SD WebUI, ADR-0013 and ADR-0038). ADR-0001 lists "support for other providers" as a non-goal (Phase 3), so this ADR amends it.

What is available (checked on 2026-12-12 against the official announcement, the developer guide, and the types of `google-genai` 3.9.0):

- There are two ways to call it: the new Interactions API (`client.interactions.create`) and the existing `generateContent` (`client.models.generate_content`). The guide documents the new features (SVG, layers) on the Interactions side.
- `ImageConfig` of `generateContent`: `aspect_ratio` (1:1, 2:3, 3:2, 3:4, 4:3, 4:5, 5:4, 9:16, 16:9, 21:9, 1:4, 4:1, 1:8, 8:1), `image_size` (`512` / `1K` / `2K` / `4K` / `8K`; the model default when omitted), and `person_generation` (`ALLOW_ALL` / `ALLOW_ADULT` / `ALLOW_NONE`). The type's description says `output_mime_type` is "not supported in the Gemini API".
- Thinking: `ThinkingConfig.thinking_level` (the guide lists `MINIMAL` / `MEDIUM` (default) / `HIGH`).
- Editing: several input images can be passed as reference images (the guide's example uses six; no limit is stated). A masked edit passes the source image and a mask (white marks the area to edit) as a pair.
- Outputs carry a SynthID watermark and C2PA Content Credentials.

## Decision

### 1. Scope

- The provider ID is `gemini` and its display name is "Gemini". It has one model, `gemini-nano-banana-3` (display name "Nano Banana 3").
- **Off by default.** An admin turns it on under Settings → Gemini (section 4). It can be on at the same time as OpenAI, ComfyUI, and SD WebUI, and is chosen per Run (ADR-0013 section 2). Lineage connects across providers.
- It is shown to users as an **experimental feature**.
- The only connection is the **Gemini API (API key)**. Gemini for business (a Google Cloud project and a service account) is decided separately once someone needs it.
- The work ships in stages, one PR each (Issue #251). Stage 1 goes in the same PR as this ADR.
  - **Stage 1:** Generate, and Edit with reference images.
  - **Stage 2:** masked edits and transparent backgrounds.
  - **Stage 3:** estimated prices.
  - **Stage 4:** SVG, upscaling, and splitting into layers (starting with whether to build them).

### 2. How to call it: `generateContent` in the SDK

- Use `client.aio.models.generate_content` of `google-genai` (Python 3.11 or later).
- Do not use the Interactions API. The exception types of the SDK's Interactions exist only in a private module (`_interactions_errors`), which is likely to break on upgrades. `generateContent` has public exceptions (`google.genai.errors.APIError`, `ClientError`, `ServerError`) and public types. If stage 4 needs features that only Interactions has, decide again then.
- Do not call REST directly with `httpx` (we would have to maintain the request shape ourselves). The SDK adds six dependencies, such as `google-auth` and `tenacity`, which is light.

### 3. Model and parameters in stage 1

- **Generate:** sends the prompt only. **Edit:** sends the prompt and the input images in position order. Inputs are limited to 14 images (the official limit is unconfirmed; check it with the real API and adjust). Masks are not accepted (stage 2).
- Parameters are stored in `run.params` with the API's field names and spelling (ADR-0003). Fields that are not set are not sent (the model's default applies).
  - `image_size`: `512` / `1K` / `2K` / `4K` (shown default: 1K). `8K` is upscaled and costs much more, so decide on it after estimated prices (stage 3) are in.
  - `aspect_ratio`: the 14 values above. No default (the model decides).
  - `thinking_level`: `MINIMAL` / `MEDIUM` / `HIGH` (shown default: MEDIUM). `LOW` and `XHIGH`, which are in the SDK's type, are not offered because the guide does not list them.
  - `person_generation`: `ALLOW_ALL` / `ALLOW_ADULT` / `ALLOW_NONE`. No default.
- The output format (PNG or JPEG) is not selectable, because the Gemini API cannot set it. Outputs are saved with the MIME type returned.
- **One image per run.** GAKEI's count `n` is not offered (capabilities `n_min` = `n_max` = 1). More images are made with the repeat count (ADR-0042). There is no seed, and no intermediate images (`partial_images`).
- Images in the response that are part of thinking (`part.thought`) are not outputs. A response with text but no image is a failure, and the text (up to 300 characters, with key-like strings masked) goes into the error message.
- `usage` keeps `usage_metadata` as returned. `provider_request_id` is `response_id`.
- Error categories follow OpenAI's: 429 is `rateLimited`; 401, 403, and a 400 that mentions "API key" are `authError`; timeouts and connection failures are `connectionError`; safety blocks (the prompt's `block_reason`, or an image `finish_reason` of `SAFETY` / `IMAGE_SAFETY` / `PROHIBITED_CONTENT` and similar) are `contentFilter`. Everything else is `providerError`, keeping the API's message with only key-like strings masked.
- 429 and 5xx are retried by the SDK, up to 3 attempts. The timeout is `GEMINI_TIMEOUT_SECONDS` (600 seconds by default).

### 4. Settings and the API key

- The API key comes from the environment variable `GEMINI_API_KEY` or from the value saved on the screen (`gemini_api_key` in `DATA_DIR/secrets.json`). The environment variable takes precedence, and while it is set the key cannot be changed or deleted from the screen (as with OpenAI, ADR-0012 and ADR-0017). No part of the key appears in responses, logs, or exception messages.
- Before saving, the key is checked with one call to a free API (the model list). An invalid key is not saved.
- On/off is stored in `app_setting` as `gemini.enabled`. If it was never saved, it is off. Entering a key does not turn it on by itself (so that sending data outside and being billed start only after an admin decides).
- Turning it on or off takes effect without a restart (the registry and the execution lane, as in ADR-0013 section 7 and ADR-0038 section 6). If it is on but there is no key, Runs are refused with 409 before they are created (`availability`).
- While a Gemini Run is `queued` or `running`, the key and on/off cannot be changed (409).
- The API is `/api/gemini/status` (GET, signed-in users), `/api/gemini/key` (PUT and DELETE), and `/api/gemini/enabled` (PUT). Changes are admin-only.

### 5. Destination and data handling

- ADR-0001 assumes processing "in Japan", but the Gemini API cannot limit where it processes data to Japan (Gemini for business is `global` only too). So it is off by default, and admins decide whether to turn it on. The settings screen says that data is sent outside (to Google) and that runs are billed.
- The destination category (`locality` in ADR-0051) is external (left at the default; not changeable on the screen). The Mod `target.host` is `generativelanguage.googleapis.com`. `ai.before_send` goes through the current runner unchanged.
- Originals are stored under `assets/gemini/{model}/...` (ADR-0026). GAKEI does not remove the SynthID and C2PA in the outputs (originals are not changed, ADR-0004).
- Tests do not call the Gemini API (the SDK client is replaced with a fake).

## Options Considered

| How to call it | Assessment |
|---|---|
| A: `generateContent` in the SDK (chosen) | Public, stable exceptions and types. Has everything stage 1 needs |
| B: the Interactions API in the SDK | Has the new features, but its exception types exist only in a private module |
| C: REST directly with `httpx` | No new dependencies, but we maintain the request shape and response parsing ourselves |

| How to turn it on | Assessment |
|---|---|
| A: an admin turns it on in the screen (chosen) | Sending data outside and billing start only after an admin decides |
| B: on whenever a key exists | One step fewer, but putting a key in `.env` alone starts sending data outside |

## Trade-off Analysis

Stage 1 leaves out some of Nano Banana 3's headline features (masked edits, SVG, layers). In return, it adds the ADR, the settings, and the execution base in a small step, and lets us check limits and rate limits with the real API before going further. Because we chose `generateContent`, stage 4 will need a decision to switch to (or also use) Interactions if it needs features only Interactions has.

## Consequences

- The ADR-0001 non-goal "support for other providers" gains a note that Gemini (Nano Banana 3) is in scope as an experiment.
- `google-genai` is added as a dependency.
- `.env.example` gains `GEMINI_API_KEY` and `GEMINI_TIMEOUT_SECONDS` (empty values).
- The user's form gains the provider "Gemini" and its parameters (built from capabilities, so the form has no Gemini-specific parts).

## Action Items

1. [x] The provider (`app/providers/gemini.py`) and settings (`app/domain/gemini_settings.py`, `app/api/gemini.py`)
2. [x] Tests (with the SDK replaced by a fake)
3. [x] The settings screen (Japanese and English)
4. [ ] Check with the real API (within 1K): the limit on reference images and the error when it is exceeded, whether `person_generation` works on the Gemini API, rate limits, and what `usage_metadata` contains
5. [ ] Stages 2 to 4 (Issue #251)
