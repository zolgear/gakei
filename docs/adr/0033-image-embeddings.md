# ADR-0033: Search by description, similar images, duplicate detection, and a map, built on image embeddings (CLIP family)

**Status:** Proposed
**Date:** 2026-10-03

On 2026-10-03, the user gave these instructions.

- GAKEI aims to be a platform that is not tied to one method: it offers a variety of models and lets users choose.
- The decision not to adopt CLIP (ADR-0001, ADR-0024) was made only to keep the first implementation simple.

On the same day, the user decided the following.

| Item | Decision |
|---|---|
| What to build | Searching images by description, similar images, detection of duplicates and near-duplicates, and a graph view (both a 2D map and a similarity network) |
| Engine | Both local ONNX and a remote inference server |
| Remote | Start with a local inference server (Infinity format) |
| Bundled models | OpenAI CLIP ViT-B/32 and LY clip-japanese-base |
| Multiple models | Store a vector per (Asset, model). Only the one the administrator chose is used |
| Storage and search | PostgreSQL uses pgvector. SQLite stores vectors in a BLOB and compares against all of them with numpy |

Issue [#63](https://github.com/zolgear/gakei/issues/63).

## Context

Today, keywords are the only way to find an image (the run's prompt, embedded metadata, titles, and tags. ADR-0024 section 5).

- An image with no prompt and no tags cannot be found by keyword.
- If the words in the tags differ from the words in the search, nothing is found (for example, "海辺" (seaside) versus "beach").
- When many similar images are made, there is no way to tell them apart. If the originals have identical content, `ingest` merges them into one by sha256 (ADR-0004), but a difference of a single pixel makes them separate images.

CLIP-family models turn images and text into vectors in the same space. The closeness of two vectors (cosine similarity) makes it possible to find images from text and to list similar images. The models are used for inference only and also run on a CPU. GAKEI already depends on onnxruntime for WD Tagger (ADR-0024 section 3).

## Decision

### 1. Scope

- Build these four features.
  - **Search by description:** Find images with natural language. Results are in descending order of similarity.
  - **Similar images:** List the images close to a given image.
  - **Duplicate candidates:** Show images whose similarity is at or above a threshold, collected into groups.
  - **Map:** A 2D map (a scatter plot in which similar images gather near each other) and a similarity network.
- Generated images, uploaded images, and sketches are covered. Masks are excluded (same as ADR-0024).
- Embeddings are not provenance. Nothing is written to the provenance columns (`asset`, `run`, `run_input`). They are not runs either (they do not call an image API and do not become part of provenance).
- The following are not built this time.
  - Zero-shot tagging (preparing a vocabulary and choosing tags with CLIP). If it becomes necessary, consider adding it as an engine of ADR-0024.
  - Automatic quality scoring (still a non-goal in ADR-0001).
  - Automatic deletion of duplicates. A person deletes them, using the existing soft delete.
  - Automatic sorting into groups (ADR-0022) based on embeddings. "Group suggestions", which finds clusters and proposes them as groups for a person to accept, does not sort automatically and so does not fall under this (added 2026-10-24, ADR-0056).

### 2. Engines

The common interface (`EmbeddingEngine`) has only these four members.

- `model_key`: an identifier for the vector space
- `dim`: the number of dimensions
- `embed_images(list of images)`
- `embed_texts(list of texts)`

The returned vectors are L2-normalized float32. As in ADR-0005, differences between models (preprocessing, tokenizer, shape of the API) stay inside the engine.

| Engine | Where it runs | Cost | Provided at first |
|---|---|---|---|
| **Local ONNX** | Inside the GAKEI process (onnxruntime, CPU) | Free. The model must be downloaded | OpenAI CLIP ViT-B/32, LY clip-japanese-base |
| **Remote** | An inference server on another machine (with a GPU, for example) | Depends on the server | `/embeddings` in the Infinity format |
| Fake | `FAKE_PROVIDER=1` and tests | Free | Not shown in the list for users |

**Local ONNX:**

| Model | Source | Size | Language | License |
|---|---|---|---|---|
| `clip-vit-b32-u8` (default) | The image side `onnx/vision_model_uint8.onnx` and the fp32 text side `onnx/text_model.onnx` from `Xenova/clip-vit-base-patch32`. `vocab.json` and `merges.txt` for the tokenizer | About 345MB | English | MIT (the original OpenAI CLIP) |
| `clip-vit-b32` | fp32 from the same repository (`vision_model.onnx`, `text_model.onnx`) | About 607MB | English | Same as above |
| `clip-japanese-base` | `onnx/clyp_visual.onnx`, `onnx/clyp_textual.onnx`, and `onnx/spiece.model` from `line-corporation/clip-japanese-base` | About 790MB | Japanese | Apache-2.0 |

- All of them have 512 dimensions.
- Added 2026-10-11: The multilingual `embeddinggemma-2-q8` (768 dimensions) was added as an option. How it differs in design, such as needing the text side to compute images, is described in ADR-0044.
- The image encoder and the text encoder are held in separate sessions.
- ONNX sessions are created the same way as for WD Tagger (ADR-0024 sections 6 and 7).
  - The number of inference threads is half the number of CPU cores.
  - Weight prepacking and the memory pattern are turned off.
  - Before loading, free memory is compared with the memory estimate.
  - The model is loaded on the first inference and released after it has not been used for a while.
- The model is never loaded at the same time as WD Tagger. While one model is loaded, the other waits (so that a machine with little memory does not hold both).
- Tokenizers: OpenAI CLIP uses a pure Python BPE (`regex`, already a dependency, plus `vocab.json` and `merges.txt`), and LY uses `sentencepiece` (`spiece.model`). transformers, torch, and `tokenizers` are not added (`tokenizers` has huggingface-hub as a required dependency, and adding it would bring in 16 more packages. Decided by the user on 2026-10-03).
- If the search text contains the string of a special token (`<|endoftext|>`, `[CLS]`, and so on), it is not treated as a special token. It is split as ordinary characters.
- Each model has its own preprocessing.
  - OpenAI CLIP: resize the short side to 224 with bicubic and crop the center. Normalize with CLIP's mean/std.
  - LY: shrink the long side to 224 with bicubic and add black padding to make 224×224. Normalize with ImageNet's mean/std.
  - For every model, transparent areas are composited on white before converting to RGB (the same as for WD Tagger and for images sent for inference).
- The quantized model (the image side of `clip-vit-b32-u8`) uses dynamic quantization, which computes the activation scale over the whole batch, so the values change with the number of images computed together. To keep the same image from getting different vectors on import and in a batch run, quantized models always compute one image at a time.
- The image side of LY gets no faster per image when computing in batches (measured). It also computes one image at a time.
- When only search by description is in use, only the text encoder is loaded (for LY, the maximum RSS drops from about 0.92GiB to about 0.58GiB).
- Models are not included in the distribution. The administrator downloads them from Hugging Face with a button on the settings page, and they are placed in `DATA_DIR/models/clip/<model>/`. As with WD Tagger, the revision is pinned and the hash of each file is checked. For this, the downloader and the catalog become components shared with WD Tagger. The WD Tagger location (`DATA_DIR/models/wd/`) does not change.
- When an English-only model is selected, searching in Japanese finds almost nothing. The settings page and the search page say so (each model records the languages it supports).

**Remote (Infinity format):**

- Images are sent to `POST {Base URL}/embeddings` as `{"model": ..., "modality": "image", "input": [data URI]}`. Text is sent without `modality` (the same shape as OpenAI's embeddings).
- The image sent is the thumb (512px) converted to JPEG. The original is not sent (the same idea as ADR-0024 section 3).
- One request carries up to 32 images (Issue #71. Added 2026-10-04).
  - With Infinity alone on an RTX 3060, batches of 32 took about 17ms per image, and one at a time took about 37ms. A GAKEI batch run that sent 8 at a time took about 74ms per image.
  - The rule that quantized models compute one image at a time (above) is for local ONNX and does not apply to remote. Infinity regroups incoming requests into batches on the server side, so sending one at a time from here would not make the batch size constant. Whether the values vary is a property of the inference server and the model.
  - The main cause of the slowness was that the HTTP client was recreated for every computation, and the SSL certificates were loaded each time (about 170ms each time on Windows. With 8 at a time, about 21ms per image). One SSL context is now reused throughout the process.
  - Thumbs are read and decoded in parallel on several threads. While waiting for the inference server to respond, the worker reads the thumbs for the next batch and also prepares their perceptual hashes (section 12), as described in section 5. Conversion to JPEG takes less than 1ms per image, so it stays serial.
  - On the same RTX 3060, a batch run over 600 synthetic images went from about 42ms to about 8ms per image. Just sending the same images, already converted to JPEG, to Infinity takes about 7ms.
- The connection (Base URL and key) is chosen from "LLM connections" (ADR-0032). The format (only `infinity` for now) and the model name are part of the embedding settings.
  - The embedding settings report the connection they use through `register_usage("embedding", ...)`. A connection in use cannot be deleted.
- The page states that images and search text are sent to the selected connection.
- Other formats, such as vLLM, are added if requested.

### 3. Choosing a model, and identifying the vector space

- The administrator chooses one model (engine + model) for the whole instance. Search, similar images, duplicates, and the map all use the vectors of this model.
- Vectors are stored per `model_key`, and only vectors with the same `model_key` are compared.
  - Local: `onnx:<model>@<revision>`. A different revision counts as a different space.
  - Remote: `remote:<connection id>:<model name>`. Even if the connection's Base URL changes, the same id counts as the same space. If the new endpoint has a different model, the administrator deletes the vectors and computes them again (the page says so).
- Switching models does not delete the previous model's vectors. After switching back, they can be used without recomputing. The administrator can delete vectors per model.

### 4. Storage

```
asset_embedding(
  asset_id UUID FK asset.id,
  model_key VARCHAR(200) NOT NULL,
  status VARCHAR(16) NOT NULL,       -- queued | running | succeeded | failed
  dim INTEGER NULL,
  vector BLOB NULL,                  -- float32 little-endian, L2-normalized
  error TEXT NULL,
  requested_at TIMESTAMPTZ NULL,
  finished_at TIMESTAMPTZ NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (asset_id, model_key)
)
INDEX (model_key, status)
```

- `vector` (BLOB) is the authoritative copy, kept on both SQLite and PostgreSQL ("the same behavior on both" in ADR-0027).
- **pgvector:** When the `vector` extension is available on PostgreSQL, the table also has an `embedding vector` column with no fixed dimension. Writes put the same values in it as in the BLOB.
  - The migration tries `CREATE EXTENSION IF NOT EXISTS vector` inside a SAVEPOINT. If that fails, for example because of missing privileges or because the extension is not installed, the migration continues without adding the column. At startup, GAKEI checks whether the column exists and decides the search method (pgvector or numpy) (not shown on screen. Section 8).
  - To handle an extension installed later, at startup GAKEI adds the column and fills it from the BLOB if the column is missing and the extension can be created.
  - The index is a partial HNSW index per model in use: `USING hnsw ((embedding::vector(<dim>)) vector_cosine_ops) WHERE model_key = '<model_key>'`. It is created with `IF NOT EXISTS` when the model is selected (at startup and when settings are saved).
  - The ORM model does not include the `embedding` column. It is read and written with SQL (to keep the same model as SQLite).
- Soft-deleting an Asset does not delete its vector. Searches exclude it with `deleted_at IS NULL`. If the Asset is restored, nothing has to be recomputed.
- When an Asset is restored (`POST /api/assets/{id}/restore`), a vector is computed under the same conditions as the automatic run on import, and only if the model in use has no vector for it (no row, or failed). If it is already computed or queued, nothing happens (ADR-0046 section 4).
- `migrate_to_postgres` (ADR-0027) also moves `asset_embedding`. The `embedding` column is built from the BLOB at the destination.

### 5. When vectors are computed

This has the same shape as ADR-0024 section 4.

- **Queue:** The rows with `asset_embedding.status = 'queued'` are the queue.
  - A worker inside the process (`worker/embedder.py`, separate from the Annotator) takes several rows of the model in use at once, reads the thumbs, and runs inference in a batch.
    - It takes 8 rows or the number the engine handles in one batch (32 images for remote), whichever is larger.
    - While inference is running, it takes the next rows, reads their thumbs, and finishes decoding and computing perceptual hashes. On shutdown, rows taken in advance go back to `queued`.
  - At startup, rows in `running` go back to `queued`.
  - On failure, `failed` and the reason are recorded, and there is no automatic retry.
  - `queued` rows of a model that is not in use are not taken until that model is selected.
- **Automatic run on import:** When turned on in the admin settings (on by default once embeddings are enabled), every ingestion of a generation output, upload, or sketch queues a row for the model in use. The place that queues it is one function shared with automatic titles and tags.
- **Batch run:** Queues all images that have no vector for the model in use (excluding deleted images and masks). The count is shown before running. Right after switching models, the page prompts for this.
- **Recomputing one image:** Done from the Asset details.
- The local engine has no limit on the number of calls. The remote engine has only a limit on items per request and a timeout (because it assumes the user's own server, which costs nothing per call. When a pay-per-use API is added, consider the same hourly limit as ADR-0024).

### 6. Search

- Results are narrowed to what the user can see (ADR-0025. In authentication mode, only the user's own images) and deleted images are excluded, and then the top k are taken. Other people's images appear in neither similar images, duplicates, nor the map.
- **SQLite (and PostgreSQL without pgvector):** The vectors of the model in use are held in memory as a matrix, and numpy takes the inner product with all of them. Every write raises a per-model version, and the matrix is reloaded. This is fast enough at a personal scale (tens of thousands of images).
- **pgvector:** `ORDER BY embedding::vector(<dim>) <=> :q LIMIT k` with the visibility conditions added. `hnsw.iterative_scan` is enabled so that filtering does not leave too few results.
- Both methods must pass the same tests.
- **Duplicate candidates:** Pairs whose similarity is at or above a threshold (default 0.95, to be decided again after checking on real hardware) are merged into groups with union-find. The threshold can be changed on screen. The values of a quantized model vary compared with fp32 (section 11), so each model can have its own default threshold.
  - Amended 2026-10-03: The decision also uses perceptual hashes, and groups are formed by similarity to a representative (section 12). union-find is dropped.
- **Relation to keyword search:** The existing keyword search (`GET /api/search`) stays as it is. Search by description is a separate API, and the user switches between the two on screen. Ranking that mixes the two results is not built this time.
- **Search by image (added 2026-10-04, at the user's instruction):** An image at hand can be the starting point of a search without being ingested as an Asset.
  - Neither the image nor its vector is stored (no Asset row, no embedding row, no original or derived files). It is handled only in memory and discarded once the response is returned. Unlike search text, the vector is not cached either (because the image is different every time).
  - Validation is the same as for ingestion (`kind=upload` on `POST /api/assets`): under 50MB, PNG / JPEG / WebP, and actually decodable. In addition, the pixel count, taken from the dimensions before decoding, is limited to Pillow's default (`Image.MAX_IMAGE_PIXELS`, about 89.5 million pixels), and anything over it gets a 413 (to avoid decompression bombs). Decoding a large image uses memory, so only one image is handled at a time.
  - So that it gets the same vector as the same image already in GAKEI, the image is shrunk the same way as a thumb (converted to a WebP of 512px on the long side and read back), transparent areas are composited on white, and the image side of the model in use computes just that one image. Because the user is waiting, inference runs in the same priority section as search by description (`ModelResidency` in section 2). If the image side is not loaded yet, it is loaded (503 if there is not enough memory).
  - With the remote engine, the shrunk image is sent to the inference server. The page says so (depending on `engine` in capabilities).
  - Narrowing to what the user can see (ADR-0025) is the same as for search by description.

### 7. API

| Method and path | Content | Permission |
|---|---|---|
| `GET /api/search/semantic?q=&limit=` | Search by description. Asset summaries and similarity | User |
| `GET /api/assets/{id}/similar?limit=` | Similar images | User (who can see that Asset) |
| `POST /api/search/similar-image?limit=&group_id=&tag=&kind=` | Search by image (multipart `file`). The image is not stored. The response has Asset summaries and similarity. 413 if too large, 422 if unreadable, 503 if inference is not possible. `tag` can be repeated and means AND (2026-10-04) | User |
| `GET /api/embeddings/duplicates?threshold=` | Groups of duplicate candidates | User |
| `GET /api/embeddings/graph?k=&limit=&group_id=&tag=` | Source data for the map: nodes, plus k-nearest-neighbor edges and their similarity. `tag` can be repeated, and only images with all of the tags are included (AND. 2026-10-04). For `sampling`, the method used when the limit is exceeded, see ADR-0057 (2026-11-01) | User |
| `POST /api/assets/{id}/embedding` | Recompute one image | User (who can see that Asset) |
| `GET /api/settings/embeddings` | Settings, model status, counts | User |
| `PATCH /api/settings/embeddings` | Change the settings | Administrator |
| `POST /api/settings/embeddings/onnx/download`, `DELETE /api/settings/embeddings/onnx/{model}` | Download and delete a model | Administrator |
| `POST /api/settings/embeddings/backfill` | Batch run | Administrator |
| `DELETE /api/settings/embeddings/vectors/{model_key}` | Delete vectors per model | Administrator |

- capabilities gains whether embeddings are usable, the model in use, and whether it supports Japanese. The UI uses these to decide what to show.
  - Added 2026-10-04: It also returns the engine in use (`engine`: `onnx` / `remote`, or null when not usable). Search by image uses it to decide whether to say "sent to the inference server" (so that non-administrators can also tell).
- No tool for searching by image is added to MCP for now.
- While embeddings are disabled, the search APIs return 409 and the UI hides the entry points (disabled features are hidden from users' screens).
- **MCP (ADR-0023):** `search_assets` gains `mode` (`keyword` / `semantic`). A read-only tool, `find_similar_assets`, is added. `get_capabilities` returns whether the feature is usable.

### 8. UI

- **"Embeddings" in the admin settings** (`/settings/embeddings`. A page of the "connection" type in ADR-0031, submitted as a whole with "Save" at the top)
  - Enable switch, engine (local / remote)
  - Local: model selection, download and delete, size and memory estimate, supported languages
  - Remote: connection (with a link to "LLM connections"), model name, format
  - Automatic run on import, the count of images not yet computed, and the batch run (runs immediately. It cannot be pressed while there are unsaved changes)
  - Stored count per model, and deleting vectors
  - The search method (pgvector / numpy) is not shown on screen (because users cannot change it from the UI. Amended 2026-10-03). It can be checked with `index_backend` in `GET /api/settings/embeddings` and capabilities, and is described in `docs/embeddings.md`.
- **Search:** The search page gets a "Keyword / Semantic" switch. It is kept in the URL (`mode=semantic`).
  - Added 2026-10-04 (at the user's instruction): The search panel in the sidebar (opened with the magnifying glass in the app bar or the `/` key) gets the same switch. "Semantic" runs a debounced search by description, lists images closest first, and "View all results" opens `/search?q=…&mode=semantic`. The note about entering Japanese with an English model is shown the same way. The panel's mode is not put in the URL. It is remembered in the browser (`gakei:search-panel-mode` in localStorage) (on the search page, `mode` in the URL is authoritative).
  - Added 2026-10-04 (at the user's instruction): "Search by image" is available under "Semantic" on the search page (section 6). The user can choose a file, drop it on the page, or paste it (Ctrl/Cmd+V). The page shows a small version of the chosen image with a "×" (remove), and lists the results with their similarity. Because it is a local file, it is kept in neither the URL nor the history. Right below the control, the page says that the image disappears on reload and that it is not stored (and, for remote, that it is sent to the inference server). Searching again by text or switching the mode ends the search by image. "Semantic" in the sidebar panel also has "Search by image" (choose or drop). It passes the chosen image to the search page and searches there (the panel is narrow, so it shows no results. The `File` is passed in memory and is not put in the URL or the history state).
- **Viewer:** The information pane shows "Similar images" (top 12). The rest is on the search page (`?similar=<id>`).
- **Duplicate candidates:** A page reached from the stock. It lists the groups, and the user can compare images and soft-delete the ones not needed.
- **Map** (`/map`). On 2026-10-11, how the map is shown (3D and flat, how that relates to the tabs, camera and controls, how distance is computed, and semantic search inside the map) moved to ADR-0047. What follows is the earlier decision. The parts about the entry point, filters, remembered values, the selection card, and the preview panel are still in effect. The entry point is the menu at the top of the app bar, in the order "Studio", "History", "Map" (when embeddings are not usable, "Map" is not shown). There are two tabs. "Network" comes first and is the default (the URL omits the default, and the map tab is `view=map`).
  - **Network:** Images are nodes, and pairs whose similarity is at or above a threshold are edges. The layout uses a force model (d3-force) and is drawn on a canvas. Lineage (ADR-0003) edges can be overlaid.
  - **Map:** The 2D layout is computed in the browser (umap-js), and thumbnails are placed on a canvas. The server returns the k nearest neighbors (each row includes the image itself at distance 0), and the browser passes them with `setPrecomputedKNN`. This avoids putting UMAP's heavy dependencies (numba and others) on the server.
    - Given the neighbors, umap-js does not use the original vectors (only the number of points). The API therefore does not return PCA coordinates.
    - The random number generator is seeded so that the layout is the same every time. 2000 points take about 7 seconds (measured with node on a Pi 5), so either draw gradually with `initializeFit` and `step`, or reduce the number of epochs.
  - The map can be filtered by group and tag. Several tags can be selected, and only images with all of them are shown (AND. In the URL, a repeated `tag=`). The number of nodes has a limit, and when it is exceeded the page asks the user to filter.
  - Amended 2026-10-04 (at the user's instruction): The entry point moved from the icon rail to the menu at the top of the app bar (Studio, History, Map). The default tab changed from the map to the network. Tag filtering was widened from one tag to several (AND).
  - Added 2026-10-04 (at the user's instruction): Of the values the user chooses, the tab, number of neighbors, limit, similarity threshold, and display of lineage edges are remembered in the browser (`gakei:map-prefs` in localStorage, versioned JSON). The group, tags, and selected image depend on the data, so they are not remembered and are kept only in the URL. The order of precedence is URL > remembered value > default. Opening the map does not add remembered values to the URL (the URL holds only explicit values, and no history entries are added). When a value is changed, only the changed item is merged into the remembered values (values from a URL opened through a link are not remembered). They can be cleared with "Settings stored in this browser" under "Display" in the settings (ADR-0031 section 2).
  - Added 2026-10-04 (at the user's instruction): While the map is open, the sidebar panel (the lineage graph and so on, which is not linked to the selection in the map) is collapsed automatically. The user's remembered panel choice (`gakei:selected-panel`) is not overwritten, and leaving the map brings the panel back. If the user explicitly opens a panel from the icon rail while on the map, that choice is followed only for that visit (not saved. `shell/panelVisibility.ts`). The legend for "Overlay lineage edges" looks the same as on the canvas (a dashed line plus a filled arrowhead on the child side, `--color-edit`). The selection card has a link to "Lineage graph" (`/lineage/:assetId`) and "↗" (Show larger) at the top right. "↗" overlays a detail panel on the map (on the right on desktop, a sheet from the bottom under 768px). The panel shows a large image (`variant=preview`), a reduced version of the viewer's information pane (title, kind, dimensions, format, size, creation time, tags, and the prompt of the run that generated it or, if there is none, the prompt embedded in the image), and "Lineage graph" and "See similar images in search". Pressing the small image on the card or the large image on the panel opens the viewer (`/assets/:id`) (there is no text link "Open in viewer". The name is in aria-label and title, and the image can take keyboard focus). The panel is read-only, and editing is done in the viewer. "↙" or Esc returns to the small card (Esc first collapses the panel, then clears the selection). Actions on the panel do not move the map. Whether the panel is open is remembered in the browser (`previewOpen` in `gakei:map-prefs`. This only adds an item, so the version stays 1): once expanded with "↗", selecting another image also shows the panel, and so does selecting an image the next time the map is opened. Both "↙" and Esc remember that the panel was collapsed (if only Esc meant "collapse just for this selection", actions that look the same would give different results on the next selection, which is confusing). Clearing the selection ("×" or pressing an empty area) does not change whether the panel is open. When the panel opens because of the remembered state, it does not take focus from the canvas. Focus moves to the panel's close button only when the panel is expanded with "↗".
- Everything must be operable on narrow screens (under 768px) (ADR-0009). For the map, pan, zoom, and selection by tap are enough.

### 9. Dependencies

- Backend: `sentencepiece` (Apache-2.0) and `pgvector` (MIT). Neither has additional dependencies, and both have cp312 wheels for linux aarch64, linux x86_64, win_amd64, and macOS arm64 (checked on 2026-10-03).
- Frontend: `umap-js` (MIT) and `d3-force` (ISC).
- The third-party license notices (ADR-0021) pick them up automatically through the existing mechanism.
- PostgreSQL in Compose (ADR-0016, ADR-0027) and CI changes from `postgres:17` to `pgvector/pgvector:pg17`. The major version is the same, so existing data directories can be used as they are.

### 11. Checks on real hardware (2026-10-03, Raspberry Pi 5)

These are the results of Action Item 1. Detailed figures are recorded in a comment on Issue #63.

**Pinned revisions:**

| Repository | Revision |
|---|---|
| `Xenova/clip-vit-base-patch32` | `d15189d7028b43f1d3e65039190477f6af591c2a` |
| `line-corporation/clip-japanese-base` | `77a62f8af977acd73ec2f927fb73fdaeb13af7d1` |

For each file, the sha256 and size of the download matched the values from the Hugging Face API. They go into the catalog in the implementation.

**Inputs and outputs:**

| Model | Input | Output |
|---|---|---|
| Xenova image side | `pixel_values` [batch, 3, 224, 224] | `image_embeds` [batch, 512] |
| Xenova text side | `input_ids` [batch, length]. No attention_mask | `text_embeds` [batch, 512] |
| LY image side | `input` [batch, 3, 224, 224] | `output` [batch, 512] |
| LY text side | `input0` (input_ids), `input1` (attention_mask), `input2` (position_ids) | `output` [batch, 512] |

- The outputs are already projected but not L2-normalized. The engine normalizes them.
- The batch axis is variable in all of them.
- **OpenAI CLIP text:** Add BOS 49406 and EOS 49407, truncate at 77, and pad to 77 with EOS.
- **LY text:** Lowercase, split with `sentencepiece`, and add [CLS]=4 at the front, for a maximum of 77 (without lowercasing, words become unknown tokens).
  - Pad with [PAD]=3 to the longest item in the batch.
  - attention_mask is 1 for real tokens. position_ids start at 0.
  - Compared with T5Tokenizer from transformers 4.39 on 17 strings, all matched except one that contains the string of a special token.
  - transformers 5 ignores lowercasing, so it is not used for comparison.

**Zero-shot:**
- With English text against 7 synthetic images, every model ranked the correct image first in 7/7.
- With Japanese text, OpenAI CLIP got 2/7 and LY got 7/7.
- When looking up images from text on 10 COCO images, the correct image came first as follows.
  - CLIP fp32 with English: 9/10
  - CLIP fp32 with Japanese: 5/10
  - LY with Japanese: 10/10
  - LY with English: 10/10

**Speed and memory** (2 inference threads, with prepacking and the memory pattern turned off):

| Model | 1 image | 1 text | Maximum RSS (both sides loaded) |
|---|---|---|---|
| CLIP image uint8 + text fp32 (default) | About 75ms | About 130ms | About 0.6GiB (estimate) |
| CLIP fp32 | About 230ms | About 130ms | About 0.83GiB |
| LY | About 710ms | About 110ms | About 0.92GiB |

- The maximum RSS of the default combination is an estimate from separate measurements of the uint8 image side and the fp32 text side. It is measured again during implementation and put into the memory estimate.

**Accuracy of quantization:**
- For `*_quantized` (int8), the cosine with fp32 averaged 0.953 on the image side and 0.87 to 0.90 on the text side. The values also changed with the number of images computed at once. It is therefore not the default.
- For uint8 on the image side, the cosine with fp32 averaged 0.985 (minimum 0.972), and speed and size were the same as int8.
- The text side computes only one item per search, so fp32 is fast enough.
- The default is therefore "uint8 image side + fp32 text side" (decided by the user on 2026-10-03).

**Dependencies and the browser:**
- `sentencepiece` and `pgvector` have wheels for the four environments (linux aarch64, linux x86_64, win_amd64, macOS arm64).
- A prototype of the pure Python BPE matched `tokenizers` on 21 of 22 strings. The one difference was a text that contains the literal string `<|endoftext|>`, which is intended.
- umap-js 1.4.0 accepts neighbors through `setPrecomputedKNN`.

### 12. Using perceptual hashes together with similarity to detect duplicates (added 2026-10-03)

In the verification on Windows (Issue #63), 20 real images were compared with CLIP ViT-B/32 (Infinity).

| Pair | CLIP similarity |
|---|---|
| Downscaled and JPEG q90 | 0.991 |
| JPEG q25 | 0.993 |
| Downscaled and JPEG q60 | 0.936 |
| Same design in different colors (a different image) | 0.970 |

- CLIP similarity alone cannot separate heavily degraded duplicates from different images that vary only in color, whatever the threshold.
- Lowering the threshold makes union-find chain images together transitively. At 0.9, 4 lake landscapes became one group. At 0.85, 9 abstract images became one group.

On the same day, the user decided to "use perceptual hashes together, and suppress chaining".

- **Perceptual hash:** Each image has a small hash that does not depend on the model.
  - A difference hash that looks at composition (grayscale, 64 bits)
  - A value that looks at color (64 bytes): CIELAB shrunk to 4×4, and an 8-bin hue histogram weighted by saturation.
    - The shrunk image alone could not tell degradation apart from variants in which only some colors change (such as the color of windows in a night scene). The hue histogram was added for this reason (decided during implementation).
  - It is made from the thumb. The original of an Asset is immutable, so once made it does not change.
  - It is stored in a separate table, `asset_perceptual_hash(asset_id PK, …)`, and is not provenance.
  - The embedding worker computes it. When it computes the embedding of an Asset that has no hash, it makes the hash at the same time. Batch runs also fill it in.
- **Decision:** A pair is a duplicate candidate when its CLIP similarity is at or above the threshold and its perceptual hashes are close.
  - The default CLIP threshold is lowered to 0.90, to catch heavy degradation. Different images, such as color variants, are excluded by the hash.
  - The distance thresholds for the hash are internal constants and are not shown on screen.
    - The values were decided with image pairs that the tests generate with Pillow (6 themes, 382 degraded pairs, 168 color-variant pairs, and 120 pairs of different images on the same theme) and with the screenshots in `docs/`, and are kept in the tests.
    - The values decided: a Hamming distance of 17 or less for the difference hash, a mean ΔE of 9.0 or less for Lab, and a difference of 4.2 or less for the hue histogram.
    - They are also to be checked with the real image pairs in Issue #63.
  - Images that differ only in text (such as Japanese and English screenshots of the same screen) look like duplicates to the hash too. A person does the deleting, so they are shown as candidates as they are.
  - Images without a hash are judged by CLIP alone. Pairs with such an image are marked so that they can be recognized on screen.
- **How groups are formed:** union-find is dropped, and images are grouped by similarity to a representative, to prevent chaining.
  1. Going from the oldest image, an image that is not yet in any group becomes a representative.
  2. Images that are judged duplicates of the representative and are not yet in any group join that group.
  - A group's `max_score` is the highest similarity to the representative.
- The shape of the API response does not change.

## Options Considered

### Storage and search

| Option | Assessment |
|---|---|
| A. Keep a BLOB in both databases, and also use pgvector on PostgreSQL (adopted) | Keeps the simplicity of SQLite, while indexes help large organizations. Also works where the extension is not available |
| B. BLOB and numpy on both | Only one implementation. But comparing against everything becomes heavy at the scale where people choose PostgreSQL |
| C. The sqlite-vec extension | Indexes work on SQLite too. But the extension has to be distributed and supported on Windows and aarch64 |
| D. An external vector DB (Qdrant and others) | Runs against easy self-hosting (ADR-0012) |

### Multiple models

| Option | Assessment |
|---|---|
| A. Store per model, use one (adopted) | Switching away and back needs no recomputation. The search design stays single |
| B. Keep only the vectors of the model in use | Storage is small. Every switch recomputes everything |
| C. Use several at once and choose when searching | Computation and storage grow in proportion to the number of models. The UI also becomes complex |

### 2D layout

| Option | Assessment |
|---|---|
| A. The server returns only neighbors, and the browser runs UMAP (adopted) | No heavy dependency on the server. Given the neighbors, the original vectors are not needed, so little data is sent |
| B. UMAP on the server (umap-learn) | Needs numba and llvmlite. Hard to install on aarch64 and Windows, and the first JIT is slow |
| C. PCA only | No dependency, but clusters do not separate well with CLIP embeddings, which makes a poor map |

### Remote format

Infinity only adds `modality` to the shape of OpenAI's embeddings, and text is sent the same way as with OpenAI. vLLM takes images in the shape of chat `messages`. TEI and Ollama do not support image embeddings (as of 2026-10). The first format to build is Infinity, and others are added on request.

## Trade-off Analysis

The deciding factor is the user's policy of giving priority to letting users choose the model. The design therefore makes engines and models replaceable (a common interface, a `model_key` per model, and storage per model). In exchange, there are more combinations on the settings page and in the tests.

As for cost, the default model (CLIP with the image side in uint8, about 345MB) runs on the local CPU, so no image leaves the machine and nothing is charged. People who want to search in Japanese choose the LY model (about 790MB). People with a GPU can use a larger model on a remote inference server.

pgvector is used to give the benefit of indexes to users at the scale where they choose PostgreSQL. Where the extension is not available, GAKEI switches to numpy, so the extension is not required for people who use PostgreSQL.

## Consequences

- The "similar image search" row in the non-goals table of ADR-0001 is revised (this ADR builds it). Automatic quality scoring stays a non-goal.
- This ADR revises "embedding vectors are not stored" in ADR-0024. Automatic titles and tags themselves do not change.
- "LLM connections" (ADR-0032) is also used for the embedding inference server. "Embeddings" is added to the features that use a connection.
- The PostgreSQL image in Compose and CI changes (ADR-0027). Existing users can move just by changing the image name (explained in the release notes).
- Dependencies increase (two in the backend, two in the frontend).
- With the local ONNX models, together with WD Tagger, `DATA_DIR/models/` holds roughly several hundred MB to 1GB.
- Inference uses the CPU. Each import computes one image at a time, so the everyday load is small. During a batch run, the number of inference threads is kept to half the CPU so that API responses are not held up.

## Action Items

1. [x] Check at the start of implementation (section 11)
   - Input and output names of the two ONNX models, the batch axis, and whether the output is already projected
   - Whether the LY tokenizer can be reproduced with sentencepiece alone (compare with the output of transformers and keep the ids as fixed values in the tests)
   - Inference time and a memory estimate on a Raspberry Pi 5
   - Whether umap-js accepts precomputed neighbors
   - Write the results back into this ADR
2. [x] Backend foundation
   - Share the downloader and catalog with WD Tagger
   - Engines (ONNX, Infinity, Fake)
   - Migration and pgvector
   - Worker and queueing on import
   - Settings API
   - Compose and CI images, `migrate_to_postgres`
3. [x] Search APIs (description, similar images, duplicates, source data for the map) and MCP
4. [x] UI: settings, search, viewer, duplicate candidates
5. [x] UI: map (map and network)
6. [x] Documentation
   - Write a new `docs/embeddings.md` (operation, how to choose a model, pgvector)
   - Update `docs/postgresql.md`, `docs/configuration.md`, README, and CLAUDE.md
