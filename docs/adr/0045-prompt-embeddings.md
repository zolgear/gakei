# ADR-0045: Find Runs by the meaning of their instructions, using prompt embeddings

**Status:** Proposed
**Date:** 2026-10-11

## Context

Image embeddings (ADR-0033) store only image vectors. Search by text compares the search text with the image vectors. It can therefore find only what is visible in an image.

Edit instructions often contain things that do not remain in the finished image. Looking only at the child image does not tell you that the instruction was "remove the person in the background", "change the hair to red", or "delete the text". When you want to find a Run by what was instructed, image vectors are no substitute.

The current keyword search (`GET /api/search`) can match strings in Run prompts. However, it misses when the wording or the language differs (for example, 消す and 削除, two Japanese words for "delete", or the English word "remove").

EmbeddingGemma 2 (ADR-0044) handles multilingual text up to 8,192 tokens, and can compare texts with each other in the same space as images. The CLIP family cuts off at 77 tokens, so it was not suited to long prompts and instructions.

On 2026-10-11, the user decided to store prompt vectors separately from images and to make search by text work on prompts. The user also proposed putting the title (ADR-0024) at the start as a summary before a long prompt is truncated, to reduce the loss of meaning.

## Decision

### 1. Scope

- Store embeddings of Run prompts separately from image embeddings.
- In the search-by-text API, let the search target be switched between "images" and "instructions (prompts)". The screens cover only the state of the embeddings (section 6).
- The target is Runs with outputs (Generate and Edit). Failed and canceled Runs and deleted Runs are excluded.
- Only models that can handle long text are supported (currently `embeddinggemma-2-q8`). The catalog holds whether each model supports it. When a CLIP-family model is selected, this feature is not shown.
- Embeddings are not provenance. Nothing is written to provenance columns (`run`, `run_input`, `asset`) (same as ADR-0033 section 1).
- The following are not built this time.
  - Listing Runs with similar prompts (from the run details), and a map of prompts. These can be built later from the stored vectors, so they will be added if requested.
  - Ranking that mixes the results of image search and prompt search (such as RRF; ADR-0044 section 1).
  - A score for the gap between prompt and image ("Automatic quality scoring", a non-goal in ADR-0001).
  - Prompts in the embedded metadata of uploaded images (ADR-0018). They have no Run, so they will be considered separately if requested.
  - Adding this to the MCP tools (ADR-0023).

### 2. The text to embed

- For the prompt, use the final prompt with wildcards expanded (`final_prompt` in `text_outputs`) if there is one, otherwise `run.prompt`. Negative prompts are not used.
- Add the task prefix for documents (`Document`). Search text gets the query prefix (`SearchQuery`), as before (ADR-0044 section 3).
- **Length limit:** cut at 1,024 tokens, the same as for search text (ADR-0044 section 3; counted the same way). Memory during computation is about 520MiB, less than for computing an image (about 0.72GB).
  - The longest prompt in real data was about 4,200 tokens. Only some long prompts exceed the limit.
- **Put the title at the start as a summary:** only when the prompt exceeds the limit, put the title of the Run at the start and then cut (`{title}\n{prompt}`). Even if the end is cut off, the title makes up for the overall meaning.
  - The title is the title (ADR-0024) of the Asset that is the first output of the Run (`output_index = 0`). Both automatic titles and titles edited by a person are used.
  - It is not added to prompts that fit within the limit (adding it would dilute the meaning of short prompts).
  - If there is no title yet (the automatic title is still queued, or the feature is disabled), the prompt is embedded without a title. If a title is added or changed later, only Runs whose prompts exceed the limit are embedded again.
- The sha256 of the embedded text is saved in the row. It is used to decide whether to embed again when the title changes.
  - The sha256 is computed from the assembled text (title + newline + prompt), without the document prefix. Whether the limit is exceeded is judged with the prefix included.
  - `truncated` means "the prompt alone exceeded the limit". When the title changes, this value decides whether to embed again (so the tokenizer does not have to be loaded).
- When there is a `final_prompt` for each output, use the one for the whole Run first; if there is none, use the one with the smallest `output_index`.

### 3. Storage

```sql
run_prompt_embedding (
  run_id UUID NOT NULL REFERENCES run(id),
  model_key VARCHAR(200) NOT NULL,
  status VARCHAR(16) NOT NULL,      -- queued / running / succeeded / failed
  dim INTEGER NULL,
  vector BLOB NULL,                 -- float32, L2-normalized
  text_sha256 VARCHAR(64) NULL,     -- sha256 of the embedded text (including the title)
  truncated BOOLEAN NOT NULL DEFAULT FALSE,
  error TEXT NULL,
  requested_at TIMESTAMP NULL,      -- order in the queue (same as asset_embedding)
  finished_at TIMESTAMP NULL,
  updated_at TIMESTAMP NOT NULL,
  PRIMARY KEY (run_id, model_key)
)
INDEX (model_key, status)
```

- The design is the same as `asset_embedding` (ADR-0033 section 4): vectors are stored in the BLOB, and when pgvector is available on PostgreSQL, there is also an `embedding vector` column and a partial HNSW index per model.
- `model_key` uses the same value as image embeddings. The model is the same, so image and prompt vectors are in the same space. However, they are not compared with each other this time.

### 4. When embeddings are computed

- The embedding worker (`worker/embedder.py`) processes them one at a time from the queue (`status='queued'`), as with images. It shares the model session with images (only the text side is needed).
- **Automatic run on import:** if automatic runs are on for embeddings and the selected model supports prompt embeddings, a Run is queued when it succeeds.
- **Batch run:** the existing batch run (`POST /api/settings/embeddings/backfill`) fills in prompts together with images.
- **Title changes:** embed again under the conditions in section 2. There are two triggers: a person editing the title, and completion of an automatic title.
  - Only rows that are already computed, have `truncated` true, and whose sha256 changes are embedded again. A row being computed is returned to the queue, and the worker does not write a result to a row that was returned. Rows in the queue and failed rows are not touched.
  - This works whether automatic runs are on or off (because it updates the text of a Run that already has a vector).
- **Target Runs:** succeeded, not deleted, has outputs, and the prompt is not empty. Imported Runs are also included in batch runs. Automatic runs apply only when a Run executed by GAKEI (from the UI or MCP) succeeds.
- Images are processed first and prompts after them (so that image search results are complete first).

### 5. Search

- Add the search target `target=image|prompt` to `GET /api/search/semantic`. The default is `image` (as before).
- The response for `target=prompt` is per Run. It returns a summary of the Run (the Asset of the first output, the start of the prompt, the Operation) and the similarity. Multiple outputs of the same Run are not listed.
- Limiting to the visible scope (ADR-0025) and excluding deleted items works the same as in image search.
- numpy and pgvector have the same interface and the same tests (`domain/vector_index.py`).
- Run fields in the response: id, Operation, model, creation time, the first 200 characters of the prompt (and whether it was cut), the first output (the Asset with the smallest `output_index` that is not deleted; null if there is none), and the similarity.
- 422 when the selected model does not support it, and when image filters (group, tag, kind) are given with `target=prompt`. If embeddings are disabled, 409, the same as for image search.

### 6. Screens

Keep the screens to a minimum (user's instruction, 2026-10-11). This time, build only what shows the state of the embeddings; the screens for using them will be worked out later.

- In the embedding settings, show the counts for prompt embeddings (done, waiting, failed) next to the counts for images. Do not show them when the selected model does not support prompt embeddings.
- The "search by image / search by instruction" switch on the search screen and the Run cards in the results are not built this time. The search can be used only through the API (section 5).

Added 2026-10-11 (search screen): the effect was confirmed on real data, so search by instruction is added to the search page (`/search`). Improvements to the map proceed separately, so only search is covered here.

- For "Semantic" search, show a switch for the search target, "Images / Prompts". Show it only when the model in use supports prompt embeddings. Whether it is supported is returned in the information about embedding features (capabilities), which non-administrators can also read.
- The state is kept in the URL (`target=prompt`), so back, forward, and reload reproduce it. If the model changes to one that does not support it, the search is treated as an image search.
- Results for prompts are listed as Run cards. They use the same history cards as keyword search results, with the similarity added. Pressing them leads to the same places as in keyword search (the prompt and the details icon go to the run details, the image goes to the viewer). The parts of the card are built from the Run summary (`run`) in the API response.
- For prompts, "Search by image" and the image filters (group, tag, kind) are not shown.
- The search panel in the sidebar also gets the same "Images / Prompts" switch (added 2026-10-11. The magnifying glass in the app bar and the `/` key open the panel, so the panel is the entry point to search. If only the panel lacked the switch, you could not search by instruction until you moved to the search page). Results for prompts are listed in the same form as the run rows in keyword search, with the similarity added. The last selected target is remembered in the browser and passed to the search page by "View all results".

## Options Considered

### Whether to have prompt vectors

| Option | Assessment |
|---|---|
| A. Images only (ADR-0044 as is) | Cannot search by instructions that do not remain in the image (erase, rewrite) |
| B. Store prompts too, and switch the search target (chosen) | Can search by the meaning of instructions. Storage is 3KB per Run |
| C. Do not store; embed prompts at each search | Search gets slower as Runs increase. Each one takes 0.2 seconds or more, which is not practical |

### Handling long prompts

| Option | Assessment |
|---|---|
| A. Do not cut | Long text pushes memory during computation above 2GB (about 2.3GB for 4,168 tokens) |
| B. Only cut at the limit | Instructions at the end are lost |
| C. Only when over the limit, put the title at the start and cut (chosen) | The title serves as a summary of the whole and reduces the loss of meaning. Until a title is added, this is the same as B |
| D. Split into multiple vectors | Makes search and storage more complex. Not needed at this scale |

## Trade-off Analysis

This adds an axis of search separate from image search. The main gain is being able to search by Edit instructions that do not remain in the image. In exchange, each Run needs one more text computation (a little over 0.2 seconds for a short prompt, about 1.3 seconds at the limit of 1,024 tokens). This is small compared with computing an image (about 3 seconds each).

Putting the title at the start depends on the quality of the title (automatic titles from an LLM). In environments without titles, the prompt is simply cut.

## Consequences

- A new table `run_prompt_embedding` and its migration are added.
- The embedding worker processes two queues, images and prompts.
- Title updates (automatic or edited by a person) trigger embedding a prompt again (only for prompts over the limit).
- `target` is added to the search-by-text API. The shape of the response changes with `target`. On screen, it is used through "Prompts" under "Semantic" on the search page (addition in section 6).
- Models in the catalog get a flag for whether they support prompt embeddings.

## Action Items

1. Start after ADR-0044 (the EG2 engine) is implemented.
2. (Done) The text limit is 1,024 tokens (from measurements of memory during computation).
3. The `run_prompt_embedding` model and migration, and the pgvector column and indexes.
4. Assembling the text to embed (final_prompt, title, limit, sha256), and its tests.
5. The worker queue, automatic runs, batch runs, and embedding again on title changes.
6. `target=prompt` in `GET /api/search/semantic`, and tests on both numpy and pgvector.
7. Counts on the settings screen, strings (ja / en), and `docs/embeddings.md`.
8. On real data, search for Edit instructions (erase, rewrite, and so on) through the API with different wording, and compare with keyword search.
9. The "Images / Prompts" switch on the search page and the Run cards (the 2026-10-11 addition in section 6). Similar prompts and the search panel will be added if requested.
