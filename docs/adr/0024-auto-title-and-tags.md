# ADR-0024: Titles and tags (edited by people, and added automatically by an LLM, a VLM, and an ONNX tagger)

**Status:** Proposed
**Date:** 2026-09-28

On 2026-09-28, the user decided the following three points. Suggestions use both a VLM and an ONNX tagger that runs on the host (section 3). Both automatic runs on import and batch runs are provided (section 4). People can edit too, and what was added automatically is distinguished visually (section 2). On the same day, the user gave two more instructions: automatic tags are to be shown through color and design without the word "automatic", and titles are to be inferred from the prompt by an LLM, as Open WebUI does (sections 2 and 3). On the same day, the user approved this content (including the amendment to the non-goals table in ADR-0001).

## Context

As the stock grows, the prompt is the only clue for finding an image. Uploaded images often do not even have a prompt, and many have no metadata embedded by other tools (ADR-0018) either. An Asset currently has neither a name nor tags, and keyword search covers only Run prompts and embedded metadata.

ADR-0001 listed "automatic tagging" as a non-goal for Phase 3 or later, alongside "similar image search, automatic quality scoring". This ADR brings forward only automatic tagging and amends the non-goals table in ADR-0001. Similar image search (search by embedding vectors) and automatic quality scoring are still not built.

Issue [#5](https://github.com/zolgear/gakei/issues/5).

## Decision

### 1. Scope

- An Asset has a **title** (one) and **tags** (any number). This covers generated images, uploaded images, and sketches. Masks are excluded.
- **People can add** titles and tags. On top of that, a mechanism to **suggest them automatically** is added.
- Titles and tags are not provenance. Following ADR-0003 ("picked/rejected marks and tags are not provenance, so they can be updated"), they can be updated and deleted. Nothing is written to provenance columns (`asset`, `run`, `run_input`).
- **Embedding vectors are not stored.** This does not extend to classification or similarity search with CLIP (keeping to the non-goals in ADR-0001).
  - Added 2026-10-03 (ADR-0033): the only reason for not storing embeddings was to keep the initial implementation simple. Embeddings (CLIP family) were added in ADR-0033 as a feature separate from automatic titles and tags. The suggestion engines in this ADR (LLM, VLM, ONNX tagger) do not change.
- No feature is built to sort images into groups (ADR-0022) automatically from the suggestions. Filtering by tag and moving the selected images to a group is considered enough.

### 2. Human edits versus automatic results

- Titles and tags added automatically are recorded with `source = auto`. Those added by a person have `source = user`.
- On screen, they are **distinguished by color and design, with no text label such as "automatic".** For example, an automatic tag is a chip with a pale color and a dotted outline, and a human tag is a filled chip. Automatic titles are shown in a muted color. The outline style also differs, so that the distinction does not rely on color alone. The distinction is there to show visually that automatic results are not necessarily correct.
- **Human decisions take priority.** When a person edits a title, it becomes `user`, and later suggestions do not overwrite it.
- When a person removes an automatic tag, that is recorded too. Suggestions that run again do not add the same tag back.
- When a person adds a tag, that tag becomes `user`.
- Running suggestions again replaces only `auto` titles and the `auto` tags that no person has removed.
- Editing is open to users who can see the Asset (ADR-0025. In authentication mode, only the owner. An Asset that cannot be seen returns 404). The tag list and its counts also cover only the Assets the user can see. Only administrators can run batches and change settings. A batch run is an operation on Assets, so it covers all Assets, and the count of images not yet processed also covers the whole instance (other people's titles and tags do not appear on screen).

```
asset_annotation(
  asset_id UUID PK FK asset.id,
  title VARCHAR(200) NULL,
  title_source VARCHAR(8) NULL,         -- auto | user
  auto_status VARCHAR(16) NULL,         -- queued | running | succeeded | failed (NULL means never run)
  auto_engines VARCHAR(32) NULL,        -- engines that ran (vlm, onnx, vlm+onnx)
  auto_models JSON NULL,                -- model names used (e.g. {"vlm": "...", "onnx": "wd-vit-tagger-v3"})
  auto_error VARCHAR(500) NULL,
  auto_requested_at TIMESTAMPTZ NULL,
  auto_finished_at TIMESTAMPTZ NULL,
  updated_at TIMESTAMPTZ NOT NULL
)

tag(
  id UUID PK,
  name VARCHAR(100) NOT NULL UNIQUE,    -- normalized: NFKC, surrounding whitespace removed, lowercase
  created_at TIMESTAMPTZ NOT NULL
)

asset_tag(
  asset_id UUID FK asset.id,
  tag_id UUID FK tag.id,
  source VARCHAR(8) NOT NULL,           -- auto | user
  score FLOAT NULL,                     -- confidence from the ONNX tagger (NULL for the VLM and people)
  removed BOOLEAN NOT NULL,             -- removed by a person (not added back by later suggestions). Not shown on screen
  created_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (asset_id, tag_id)
)
```

### 3. Suggestion engines

Titles and tags use different engines. Each engine is enabled separately in the admin settings.

| Engine | What it adds | Input | Where it runs | Cost |
|---|---|---|---|---|
| **LLM** (text) | Titles | Prompt | OpenAI-compatible API (OpenAI, or local Ollama, LM Studio, and so on) | Pay per use. Cheap, because it is only short text |
| **VLM** | Tags. Also titles for images without a prompt | Image (and the prompt, if there is one) | Same as above | Pay per use (free with a local server) |
| **ONNX tagger** (WD Tagger v3) | Tags | Image | Inside the GAKEI process (onnxruntime, CPU) | Free. Requires a model download (several hundred MB) |

When both the VLM and the ONNX tagger are enabled, the tags from both are added together.

**Titles (LLM):**
- The LLM infers a short title from the prompt, in the same way that Open WebUI makes a conversation title from the first message.
- For generated images, the prompt of the Run is used. The LLM is called only once per Run, and all outputs of that Run get the same title. For uploaded images, the prompt in the embedded metadata is used.
- For images without a prompt (most uploaded images), the VLM adds a title from the image if the VLM is enabled. If the VLM is disabled too, no title is added.
- Titles are up to about 30 characters, and the language is chosen in the settings.
- The model name can be set separately from the VLM's. The candidate for the default is `gpt-5.6-luna`, to be checked against the official documentation at implementation time.

**Connection for the VLM and LLM:**
- By default, the connection is the OpenAI settings (key and base URL; ADR-0017). To use a local VLM server, a base URL and key only for suggestions can be set separately.
- The default connection and the way to set a separate one are shared by the LLM and the VLM.
- Calls use the Responses API by default, and Chat Completions can also be chosen (because some local servers have only Chat Completions).
- The model name can be changed in the settings. The default model is decided at implementation time, after checking in the official documentation that it supports image input.
- What is sent is the image shrunk to within 1024px. The original is not sent.
- As a clue, the prompt is sent too: the Run prompt for generated images, or the prompt in the embedded metadata for uploaded images.
- The response is received as JSON (up to 10 tags; for images without a prompt, also one title).
- The language of titles and tags is chosen in the settings (Japanese by default).

**ONNX tagger:**
- Use WD Tagger v3 by SmilingWolf (Apache-2.0). It is made for illustrations and is not suited to photos. This is stated clearly on the settings screen.
- The model is chosen from the following 3.
  - `wd-vit-tagger-v3` (about 380MB)
  - `wd-swinv2-tagger-v3` (default, about 470MB. The default was changed from vit on 2026-10-24. Section 7)
  - `wd-eva02-large-tagger-v3` (about 1.3GB)
- Models are not included in the distribution. An administrator downloads them from Hugging Face with a button on the settings screen, and they are placed in `DATA_DIR/models/`. The source revision is pinned and the hash is verified.
- Tags are in English, with `_` replaced by a space. General tags and character tags with a confidence at or above the threshold (default 0.35) are added, highest first, up to 20. Rating (age category) tags are not added. The rating probabilities are used to determine the content rating (2026-10-14, ADR-0049).
- `onnxruntime` is added to the regular dependencies (wheels exist for aarch64, x86_64, and Windows; about 20MB). The model is loaded at the first suggestion and released after it has not been used for a while.

### 4. When suggestions run

- **Automatic run on import:** when turned on in the admin settings, a suggestion is queued each time a generation output, upload, or sketch is imported. Off by default.
- **Batch run:** from the admin settings, queue all images for which suggestions have never run (excluding deleted ones). The count is shown before running.
- **Running again for one image:** started from the details of the Asset. Titles and tags decided by a person are kept.
- The queue is the rows with `asset_annotation.auto_status = 'queued'` themselves. As with Runs, an in-process worker processes them one at a time (the same structure as ADR-0005 and ADR-0008). At startup, `running` rows are returned to `queued`.
- A suggestion is not a Run, because it is not an execution of the image API and does not become part of the provenance.
- VLM calls have an hourly limit (100 by default). When the limit is reached, suggestions do not fail; they wait for the next available slot.
- When a suggestion fails, `failed` and the reason are recorded, and it is not retried automatically.

### 5. Search and screens

- **Search:** add titles and tag names to what keyword search covers. Add "Filter by tag" to the stock. Add tag filtering to `search_assets` in MCP as well, and have `get_asset` return the title and tags (with `source`) (ADR-0023). Writing through MCP is not provided this time.
- **Cards in the stock and history:** show the title if there is one.
- **Asset details (the information panel of the viewer):** place the following.
  - Editing the title
  - Adding and removing tags
  - The state of the suggestion
  - A button to run suggestions again
  
  Automatic and human entries are told apart by the visual design in section 2.
- **Admin settings, "Auto titles and tags":** set the following.
  - Automatic run on import
  - Enabling the LLM (titles) and the VLM (tags), the model for each, and the shared connection, API style, language, and hourly limit
  - Enabling the ONNX tagger, choosing and downloading a model, and the threshold
  - The count of images not yet processed, and the batch run
- The screen where the LLM and VLM are enabled states that prompts and images are sent to an external API.

### 6. Tag language and duplicates (added 2026-09-28, after testing on a real setup)

In testing on a real setup (a comment on Issue #5), English tags from ONNX and Japanese tags from the VLM duplicated each other with the same meaning (candy and キャンディ, halloween and ハロウィン). On the same day, the user said that getting Japanese tags was good, and gave the instruction to make the tag language selectable in the settings and, when localizing, to translate the English tags and add the translations.

- **The tag language is chosen in the settings** (admin setting `tag_language`, default `localized`).
  - `native` (leave it to each engine): each engine adds tags in its own language. WD Tagger stays in English. The VLM is not told which language to use for tags. Nothing is translated.
  - `localized`: match the language setting in section 3 (`language`). The VLM adds tags in `language`. The English tags from WD Tagger are kept, and their translations are added as tags (if `language` is English, nothing is translated).
    - If the VLM is enabled, the same VLM call also returns the translations of the ONNX tags (so the number of API calls does not grow). In this case, the VLM is asked not to add new tags with the same meaning as the translations.
    - If the VLM is disabled and the LLM is enabled, the LLM (text) translates the ONNX tags. This call also counts toward the hourly limit.
    - If both are disabled, nothing is translated (English tags only).
  - Translated tags have `source = auto`, and `score` is carried over from the original ONNX tag.
- **The VLM must not duplicate ONNX tags.** When both ONNX and the VLM are enabled, ONNX runs first and its tags are given to the VLM. The VLM is asked not to add tags with the same meaning in another language, and to add only what is missing (the same applies to `native`).
- **Reduce waiting time.** The LLM (titles) runs in parallel with ONNX, and the VLM (or the LLM for translation) runs after ONNX. If any one of them fails, the whole suggestion becomes `failed` (section 4). Loading the ONNX model and inference run in a separate thread, and the number of inference threads is kept to half the number of CPU cores (so that API responses are not held up).
- Tags and titles are user data, not UI strings. They are therefore not placed in the language files (ADR-0015), and they do not change when the UI language is switched.
- Before a title is saved, Markdown symbols (emphasis, headings), surrounding quotation marks and Japanese brackets, and a trailing full stop are removed from the LLM output (the output varies, so we do not rely on the prompt instructions alone).

- Added 2026-10-10 (ADR-0041): if an administrator has registered a tag dictionary (a CSV of translations), the English tags from WD Tagger are first translated with the dictionary's main translation, and only tags that are not in the dictionary are sent to the VLM or LLM. Only dictionary translations that fit within the tag length limit are used.

### 7. Memory use of the ONNX tagger (added 2026-09-29)

On a VM with 4GB of memory and no GPU, choosing `wd-eva02-large-tagger-v3` caused an OOM while loading, and the GAKEI process died. When it dies, the row being processed stays `running` and is returned to `queued` at startup (section 4), so GAKEI could load the same model and die again.

- The onnxruntime session is created with weight prepacking and memory patterns turned off. In measurements (Raspberry Pi 5), maximum RSS went down by 25 to 33%, inference time went up by 5 to 10%, and the tags did not change.
- Each model has a memory estimate, shown in the model choices on the settings screen. The screen says that `wd-swinv2-tagger-v3` is recommended in environments without a GPU. The default model does not change.
  - Added 2026-10-24: the recommendation and the default did not match, so the default model is also changed to `wd-swinv2-tagger-v3` (measured on a Raspberry Pi 5 after the measures above, maximum memory and the time for one image are about 0.53GB and 3.5 seconds for vit, and about 0.70GB and 4 seconds for swinv2, a small difference). Only settings that were changed are saved, so environments where a model was never chosen rely on the default. Of those, environments that have already downloaded vit save `onnx_model` as vit at startup and keep using it (to prevent suggestions from failing after a switch to swinv2, which has not been downloaded. No migration is used). Environments that have not downloaded vit get the new default.
- Before loading a model, the free memory (MemAvailable on Linux and what remains under the cgroup limit) is compared with the estimate. If there is not enough, the model is not loaded and that suggestion becomes `failed` (the reason is recorded, and it is not retried automatically, as in section 4). In environments where free memory cannot be read, this is not checked. "At startup, `running` rows are returned to `queued`" in section 4 does not change.

### 8. Pairs of connection and model, and an override for ComfyUI images (added 2026-09-30)

> Note 2026-11-06 (ADR-0063): the "Default" and "ComfyUI images" pairs were changed to overrides for "External images" and "Local images". Images are told apart not by whether the provider is `comfyui`, but by the type of the Run that made the image (ADR-0051 section 3). Cells without an override use the default targets set in "LLM connections". The built-in default model is `gpt-6-luna`. The text below is the record from that time.

ComfyUI images (ADR-0013) are basically made on a local GPU. However, there is only one connection setting for the suggestion LLM and VLM (section 3), and by default it uses the OpenAI settings. As a result, images made locally and their prompts are also sent to OpenAI. If the connection for suggestions is pointed at a local server instead, even images made with OpenAI are processed by the local server.

On 2026-09-30, the user gave the following instructions (Issue [#41](https://github.com/zolgear/gakei/issues/41)).
- For ComfyUI images, make it possible to override the suggestion LLM and specify a local LLM.
- Tidy up the layout of the settings.
- With a relay server such as LiteLLM, one connection is enough and only the model name changes. With Ollama and the like, on the other hand, the connection and the model form a pair. Support both.

On the same day, the user approved the content of this section.

#### Connections (list)

- Multiple named connections for suggestions can be registered. Each has the following 4 items.
  - Name
  - Base URL
  - Key (optional)
  - API style (Responses / Chat Completions)
- There is one built-in connection, "OpenAI settings". It uses the key and base URL of ADR-0017 as they are, and it cannot be deleted. Only its API style can be changed (so that the way requests are sent does not change for people whose current setting is "no base URL, Chat Completions". Decided at implementation time).
- As with the current key for suggestions, keys are kept in a file in `DATA_DIR`, not in the DB (one per connection). The screen and API responses show only whether a key is set, and never any part of the key (such as its ending). If there is no key, a dummy key is sent, as now.
- A connection that is in use anywhere cannot be deleted.

Added 2026-10-01 (ADR-0032): the list of connections was moved to "LLM connections" (`/settings/llm-connections`, `/api/settings/llm-connections`), separate from automatic titles and tags. The content above does not change, and the storage names stay the same.

#### Usage (choose a "connection + model name" for each purpose)

- There are two purposes: titles (LLM) and tags (VLM). For each, a connection and a model name are chosen as a pair.
  - With a relay server such as LiteLLM: choose the same connection and change only the model name.
  - With Ollama and the like: a different connection can be chosen for each purpose.
- **Default:** the pair used for all images. The current settings (section 3) correspond to this.
- **ComfyUI images:** the pair used only for outputs of ComfyUI Runs (`run.provider = 'comfyui'`).
  - For each purpose, choose "Same as default" or a different pair. The default is "Same as default".
  - Uploads, sketches, and images from other providers always use "Default".
  - It can be set even when ComfyUI is not connected, so that suggestions can be run again on past ComfyUI images after ComfyUI is disconnected.
- When the LLM translates tags (section 6), it uses the pair for titles that applies to that image.
- Whether to use the LLM and VLM (enabling), the language, the tag language, the value of the hourly limit, and the ONNX tagger remain single settings for everything.

#### Do not mix destinations

- When a different pair is chosen for ComfyUI images, those images are not sent to the connection of the default pair.
- If the connection of the different pair fails, GAKEI does not switch to the default pair. The suggestion becomes `failed` (section 4).

#### Hourly limit

- Calls are counted per connection, so that calls to a local server do not use up the allowance for calls to OpenAI.
- The value of the limit is the shared `hourly_limit`.

#### Records

- The record of a suggestion keeps the model names that were actually used.

#### Layout of the settings screen

Rearrange "Auto titles and tags" in the admin settings in the following order.

1. Enabling and running
   - Automatic run on import
   - Enabling the LLM and VLM
   - The count of images not yet processed, and the batch run
2. Connections: the list, and adding, editing, and deleting
3. Usage: a table with titles (LLM) and tags (VLM) as rows, and "Default" and "ComfyUI images" as columns. Each cell chooses a connection and a model name. On narrow screens (under 768px), the columns are stacked vertically.
4. Languages: the language of titles and tags, and the tag language
5. Hourly limit
6. ONNX tagger

The screen states that images and prompts are sent to the chosen connections.

Added 2026-10-01 (ADR-0031): this section became one page of the settings (`/settings/annotation`). The order above does not change. The switches (automatic run on import; enabling the LLM, VLM, and ONNX) and the ONNX model choice are no longer saved immediately, and are sent together with the other items by "Save" at the top of the page. The save buttons in each subsection were removed. Adding and editing connections and keys is done in dialogs, and downloading or deleting models and batch runs take effect on the spot. A batch run cannot be started while there are unsaved changes.

#### Migration from the current settings

- Once, at startup, the current settings are moved to the new form (idempotent. The old items are deleted after conversion. The settings are in `app_setting` and the keys are in a file, so this is a step at startup and not Alembic).
  - If a base URL only for suggestions is set, one connection named "Annotation only" is created. The current key and API style are also moved to this connection.
  - The current LLM and VLM model names go into the model names of the "Default" pair. The connection is "Annotation only" if it was created, and "OpenAI settings" if not.
  - If there is only a key for suggestions and no base URL, the connection "Annotation only" is created too. Its base URL is set to the OpenAI base URL at the time of migration (or `https://api.openai.com/v1` if there is none), because the built-in connection can use only the OpenAI key.
- After the migration, the results of suggestions are the same as now.

#### Amended 2026-10-01 (review of PR #44)

- Hourly limit: when the number of calls needed by the row at the head of the queue (for example, 2 for a title plus the VLM) does not fit in the remaining allowance, rows of that pair are not taken until that number fits (they are held even if usage has not reached the limit). This prevents the worker from repeatedly taking and returning the head row and blocking rows of other pairs. The request order does not change. Whether the calls fit is checked before the image is read.
- The record of the number of calls is touched by both the worker and the settings screen API (threads), so it is protected with a lock.
- Per-connection keys increased the number of writers to `secrets.json`, so everything from reading to writing is enclosed in an in-process lock (assuming GAKEI runs as one process). If the file read before writing is corrupted, it is not overwritten; it is set aside as `secrets.json.broken-{datetime}` and a warning is logged.
- Migration: if the pairs already exist but an old key remains, it is not known which connection the key belongs to, so the key is kept rather than deleted and a warning is logged. The key is written after the DB commit. If the commit fails, the old key remains, so the migration can be done again at the next startup. In case the process dies after the commit but before the key is written, the connection that the key is to be moved to is left in the DB as a marker.

## Options Considered

### Titles: made from the image by a VLM, or from the prompt by an LLM
For images with a prompt, the prompt is the author's intent itself, and a text-only LLM is cheap and fast. Following the user's instruction (the same feel as Open WebUI), inferring from the prompt is the main method, and the VLM fills in for images without a prompt.

### Option A: VLM only
**Pros:** No extra dependencies. It can also make titles and works for photos.
**Cons:** With OpenAI, every image is charged. Running it locally requires setting up a separate VLM server.

### Option B: ONNX tagger only
**Pros:** Free, and no images leave the host.
**Cons:** Cannot make titles. It is made for illustrations and is not suited to photos.

### Option C: Both the VLM and the ONNX tagger (chosen)
**Pros:** Users can choose the balance of cost and quality. They can use the free tagger for illustrations, and the VLM for photos and titles.
**Cons:** More settings and one more dependency (onnxruntime).

### Zero-shot classification with CLIP
With a fixed vocabulary, CLIP can choose tags for each image. However, the vocabulary has to be managed, and storing embeddings comes close to similarity search, so this is not adopted.

Added 2026-10-03: the only reason for not adopting it was to keep the initial implementation simple. Embeddings were added in ADR-0033. Zero-shot tagging is outside the scope of ADR-0033 too; if it becomes necessary, we will consider adding it as an engine of this ADR.

## Trade-off Analysis

The deciding factor was the user's judgment: provide a way that costs nothing (the ONNX tagger) and a cheap way to make titles (an LLM working from the prompt), and make the VLM available for photos and the like. In exchange, the settings screen becomes larger. Both engines are disabled by default, and the automatic run on import is also off by default, so no cost or dependency loading occurs until they are enabled. The rule that human decisions take priority means automatic results never undo a person's organizing.

## Consequences

- Images in the stock can be found by title and tag.
- `onnxruntime` (and `numpy`, which it pulls in) joins the dependencies. The Docker image grows by the same amount. The models themselves are placed in `DATA_DIR`.
- `asset_annotation`, `tag`, and `asset_tag` are added to the DB. Existing Assets start with no title and no tags.
- When the LLM and VLM are used with OpenAI, each call is charged.
- "Automatic tagging" is removed from the non-goals table in ADR-0001.

## Action Items

1. [x] Amend the non-goals table in ADR-0001
2. [x] `asset_annotation`, `tag`, `asset_tag`, the migration, and the API for editing titles and tags
3. [x] The suggestion queue and worker, the LLM (titles), the VLM engine, and the ONNX tagger (including model downloads)
4. [x] The admin settings page "Auto titles and tags" and batch runs
5. [x] Editing in the information panel of the viewer, titles on cards, and tag filtering in the stock
6. [x] Keyword search and MCP (`search_assets`, `get_asset`)
7. [x] `docs/auto-tags.md` (sending to external APIs, model licenses)
