# ADR-0032: Separate LLM connections from automatic titles and tags

**Status:** Proposed
**Date:** 2026-10-01

On 2026-10-01, the user gave the following instructions.

- Take the LLM connection settings out of automatic titles and tags and make them settings of their own.
- Reason: LLM connections will also be the foundation for features to be built later, such as prompt assistance.

On the same day, the user also decided the following two points.

- How far to separate: separate the screen and the API. Do not change the key names in storage.
- Page name: "LLM connections".

## Context

The LLM / VLM connections (name, base URL, key, API style) were built as part of automatic titles and tags in ADR-0024 section 8. The implementation is therefore tied to automatic titles and tags.

| Layer | Current location |
|---|---|
| API | `/api/settings/annotation/connections*` |
| Domain | `domain/annotation_settings.py` |
| Storage (list) | `annotation.connections` in `app_setting` |
| Storage (keys) | `annotation_connection_key.<id>` in `secrets.json` |
| Screen | A section of the "Auto titles and tags" page in Settings |

If this stays as it is, every new feature that uses an LLM has to go through the settings of automatic titles and tags. It is also hard to tell from the screen which feature a connection belongs to.

## Decision

### 1. Screen

- Add an "LLM connections" page (`/settings/llm-connections`) to the admin settings. It goes right after "OpenAI".
- The page type is "Connection" in ADR-0031 section 2. Connections are shown as cards; adding, editing, and setting or deleting a key are done in dialogs.
- The description says that VLMs (models that read images) use these connections too.
- The built-in connection "OpenAI settings" stays as it is. It uses the key and base URL of ADR-0017, only its API style can be changed, and it cannot be deleted.
- Each card shows which features use the connection. For now, that is only "Auto titles and tags".
- A connection in use cannot be deleted, as before.
- Remove the connections section from the automatic titles and tags page. Keep the fields for choosing a connection in the usage table, and take the choices from the list of LLM connections.
  - Place a link to the "LLM connections" page, for when a connection is missing.
- The hourly limit remains a setting of automatic titles and tags. Calls are counted per connection (ADR-0024 section 8). The limit is a rule of each feature, so connections do not hold it.

### 2. API

- Move the connections API to `/api/settings/llm-connections`.

  | Method and path | Description |
  |---|---|
  | `GET` | List. Includes the built-in connection, and returns whether a key is set and which features use the connection |
  | `POST` | Add |
  | `PATCH /{id}` | Change |
  | `DELETE /{id}` | Delete |
  | `PUT /{id}/api-key` | Set the key |
  | `DELETE /{id}/api-key` | Delete the key |

- Remove the old `/api/settings/annotation/connections*`. Only GAKEI's own screens use it, and no MCP tool does.
- Permissions stay the same. Only administrators can update, and reading follows the current `GET /api/settings/annotation`.
- No part of a key is ever returned, only whether it is set (ADR-0019 section 5).

### 3. Domain

- Move the connection type, validation, reading and writing of the list, and reading and writing of keys to `domain/llm_connections.py`.
- "Features that use it" is collected through functions that the consumers (for now, automatic titles and tags) provide to answer the question. The LLM connections side does not know about specific features.
- The suggestion engines look up connections from `domain/llm_connections.py`.

### 4. Storage does not change

- `annotation.connections` and `annotation.openai_api_style` in `app_setting`, and `annotation_connection_key.<id>` in `secrets.json`, are used as they are, without renaming.
- Renaming would require migrating real data. If the migration failed, keys could be lost. The names are internal and users never see them.
- The reason the names still say "annotation" is written at the top of `domain/llm_connections.py`.

## Options Considered

| Option | Assessment |
|---|---|
| A. Separate the screen and the API, and keep the storage names (chosen) | The next feature can use it as is. No migration of real data |
| B. Separate only the screen | A small change. However, the rest would have to be extracted anyway when the next feature is built |
| C. Also rename the storage to `llm.*` | The names would be consistent. However, it needs a step at startup that moves the settings and the key file |

## Consequences

- The automatic titles and tags page becomes shorter.
- To add a feature that uses an LLM, let it choose a connection from `domain/llm_connections.py`, and add a function that answers for "features that use it".
- The content of "Connections (list)" in ADR-0024 section 8 does not change. Its home moves to this ADR.
- Added 2026-10-03 (ADR-0033): the remote inference server for image embeddings (Infinity format) is also chosen from these connections. "Embeddings" joins the features that use a connection (`register_usage("embedding", ...)`). The API style of a connection (Responses / Chat Completions) is a setting for how to call an LLM, so embeddings do not use it. The API format for embeddings is kept in the embedding settings.
- Added 2026-10-21: whether a connection supports structured outputs (Structured Outputs, JSON schemas) can be set per connection. The values are "Auto" (default) / "Supported" / "Not supported". This is for setups that reach OpenAI models through an OpenAI-compatible proxy (the earlier check treated a connection as not supporting them unless the host was OpenAI's official one).
  - "Auto" is the earlier check: a connection is treated as supporting them only when it is the built-in connection with an unchanged base URL, or when the host is `api.openai.com`. GAKEI does not ask the connection whether it supports them.
  - It can also be set on the built-in connection ("OpenAI settings"). The items that can be changed on the built-in connection are now the API style, the connection type (external or local; ADR-0051 section 3), and structured outputs support.
  - Storage: for connections added by users, `structured_outputs` in each item of `annotation.connections` (not written when it is "Auto"). For the built-in connection, `llm_connections.openai_structured_outputs` in `app_setting`. Both are settings rows in the DB, so no migration is needed.
  - API: each connection in the list returns `structured_outputs` (the setting) and `structured_outputs_supported` (the result of the check). `POST` and `PATCH /{id}` accept `structured_outputs`.
  - The check is in one place, `supports_structured_outputs` in `domain/llm_connections.py`, and is used by region detection (ADR-0053 section 7) and by the suggestions for ComfyUI workflows (ADR-0052 section 6).
- Added 2026-11-06 (ADR-0063): the connections list page gets "Default targets" (a "connection + model name" for external and for local). Features that use an LLM use these when they have no override of their own. "Default targets" (`llm_defaults`) joins the features that use a connection.

## Action Items

1. Backend: `domain/llm_connections.py`, `/api/settings/llm-connections`, removal of the old API, and tests.
2. Frontend: the "LLM connections" page, removal of the connections section from the automatic titles and tags page, and `npm run gen:api`.
3. Add notes to ADR-0024 section 8 and the table in ADR-0031 section 1. Update `docs/auto-tags.md`.
