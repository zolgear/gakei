# ADR-0063: Set the default LLM and VLM targets in one place, as an external and a local pair

**Status:** Proposed
**Date:** 2026-11-06

On 2026-11-06, the user decided how to proceed with #238. The default targets for LLMs and VLMs (connection and model name) are set in one place, as two sets: external and local (the user's word was "internal"). If the model that made the target image is local, the local default is used; if it is external, the external default is used. The words on screen follow the connection types in ADR-0051 section 3 (external / local). The built-in default model becomes `gpt-6-luna`.

## Context

- LLM and VLM model names are entered per feature (automatic titles and tags, the generation assistant, region detection, group name suggestions, and the SVG author model). Every time a new model comes out, the administrator re-enters the same name in several places.
- The built-in default model name (`gpt-5.6-luna`) is hard-coded in 5 places in the code. It became outdated when the gpt-6 family came out.
- Only automatic titles and tags have two pairs, "Default" and "ComfyUI images" (ADR-0024 section 8). This was built so that images made locally can be sent to a local VLM, but it tells them apart by whether the provider is `comfyui`, which is separate from the connection type (`locality` in ADR-0051 section 3).
- The type of an image generation (external / local) is already defined in ADR-0051 section 3 (`ip_usage.run_locality`: the value of the provider's connection; for ComfyUI, the value of the workflow takes precedence).

## Decision

### 1. Default targets (two sets)

- Place "Default targets" on the "LLM connections" screen in the admin settings.
  - **External default:** connection and model name. If nothing is saved, the built-in connection (OpenAI settings) and `gpt-6-luna`.
  - **Local default:** connection and model name. If nothing is saved, the external default is used (the same treatment as today's "ComfyUI images" pair, where null means the same as the default).
- They are stored in `app_setting` as `llm_defaults.external` / `llm_defaults.local` (`{connection_id, model}`). The API is `PUT /api/settings/llm-connections/defaults` (administrators), and `defaults` in the list response `GET /api/settings/llm-connections` returns the current values. The connections that the default targets use (for external, the built-in connection if nothing is saved) are reported as "in use" through `register_usage` (they cannot be deleted).
- The built-in default model name is kept in one place only, `llm_connections.BUILTIN_DEFAULT_MODEL`.

### 2. The type of an image

- The type of an image is the type of the Run that made the Asset (`ip_usage.run_locality`).
- Assets without a Run (uploads, sketches, composites) are treated as external.
- The queue of automatic titles and tags skips the rows of a pair that has reached its hourly limit (ADR-0024 section 8). For this, the type is also expressed as an SQL condition (`llm_defaults.local_run_condition`, built from the value of the provider's connection and the ComfyUI workflow value that overrides it).

### 3. Each feature

The target of each feature defaults to the "Default target", and each feature can also choose a different connection and model name (an override). An override applies to all images of that feature.

| Feature | How the default target is chosen |
|---|---|
| Automatic titles and tags (LLM and VLM) | The type of the target image. Today's "Default" and "ComfyUI images" pairs become overrides for "External images" and "Local images" (per purpose; null means the default target) |
| Region detection | The type of the target image |
| Group name suggestions | Local if the cluster to be named contains even one local image, otherwise external |
| Generation assistant | External (not tied to an image) |
| SVG author model | If the connection of the external default is the built-in connection, its model name; otherwise `BUILTIN_DEFAULT_MODEL`. This is because the OpenAI image API calls the author model |

### 4. Migration

- Model names and connections already saved per feature stay as overrides (they can be set back to "Default target" on the screen). For the assistant, region detection, and group name suggestions, if only the model name (or only the connection) was saved, the other half is filled in with the former default (the built-in connection, the built-in default model). An override is saved with the connection and model name together (sending null for either one deletes the override).
- Items never saved for a feature follow the default targets. Where `gpt-5.6-luna` was used until now, it changes to `gpt-6-luna`.
- The pairs of automatic titles and tags (`annotation.profiles`) are converted when they are read. "Default" (`default`) becomes the override for "External images" (`external`), and "ComfyUI images" (`comfyui`) becomes the override for "Local images" (`local`). A null for "ComfyUI images" (same as the default) is filled in with the "Default" pair so that the target does not change. The new form is written the next time the settings are saved.
- Images are now told apart by type instead of by provider. A ComfyUI connection is external by default (ADR-0051 section 3), so unless the ComfyUI connection is set to "Local", ComfyUI images use the "External images" cells. The type also affects decisions made under ADR-0051, so the migration does not change it on its own (the explanation for users is in `docs/auto-tags.md`). Images from an OpenAI-compatible image provider whose connection is set to local also go to the local side.

### 5. Out of scope

- Image models (`gpt-image-*`) are chosen from the list in `openai_spec`, so they are out of scope.
- Image embeddings (ADR-0033) use a different kind of model from text models, so they are out of scope.
- Unit prices (`openai_pricing.SVG_AUTHOR_PRICES`) stay as they are. The SVG author model is the only place where an LLM cost is shown, so prices are not tied to this registration.

## Options Considered

- **Give each connection a default model:** a feature chooses only a connection. To use external and local separately, each feature would still have to choose two connections, so the number of places to re-enter does not go down.
- **One default model for everything:** it would send a gpt name to a local connection (such as Ollama).
- **Register a list of models per connection and choose from it:** this needs the largest screen changes, and is not needed for the goal of changing the model name in one place.

## Consequences

- To switch to a new model, only the default targets need to be changed, in one place.
- Once a local default is set, images made locally are sent to the local connection in every feature.
- The pairs of automatic titles and tags are told apart by type instead of by provider.

## Action Items

- [x] Default targets and `BUILTIN_DEFAULT_MODEL` (`app/domain/llm_defaults.py`), API
- [x] Make the override in each feature optional, and choose the default target by the type of the image
- [x] Match the per-pair pausing in the queue of automatic titles and tags to the type
- [x] Screens (the default targets in "LLM connections", and "Default target" in the connection choice of each feature)
- [x] Notes in ADR-0024 section 8, ADR-0032, ADR-0048, ADR-0053, ADR-0056, and ADR-0062
