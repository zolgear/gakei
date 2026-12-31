# Image embeddings (search by description, similar images, duplicate candidates, map)

English | [日本語](ja/embeddings.md)

GAKEI can turn images into vectors (embeddings) with a CLIP-style model or EmbeddingGemma 2, and use them for the following (ADR-0033, ADR-0044, ADR-0045).

- **Search by description:** Switch to "Semantic" in the search panel in the sidebar (the magnifying glass at the top, or the `/` key) or on the search page, and describe the image you want in plain language. Results are listed closest first. This also finds images that have no prompt or tags. The browser remembers the method chosen in the panel.
- **Search by image:** Find images similar to one you have at hand, without importing it into the stock (see "Search by image" below).
- **Search by instruction (prompt):** With embeddinggemma-2-q8, you can find runs by the meaning of their instructions. In "Semantic" on the search page, switch what to search to "Prompts" (see "Search by instruction (prompt)" below).
- **Similar images:** The information pane of the image viewer shows up to 12 similar images. "See more on the search page" opens the rest (`/search?similar=<image ID>`).
- **Duplicate candidates:** "Duplicates" in the stock (`/stock/duplicates`) lists nearly identical images in groups.
- **Map:** "Map" in the top menu (`/map`) shows a network that links similar images with lines, and a map that places similar images near each other. You can view it in 3D and rotate it, and search by description inside the map.

The existing keyword search (prompts, titles, tags, and so on) works as before. Keyword results and semantic results are never mixed in one list.

If sign-in is enabled, search, similar images, duplicate candidates, and the map show only the images that person can see (ADR-0025). Other people's images do not appear.

## Enable it

Set this up in "Embeddings" in the admin settings (`/settings/embeddings`). It is disabled by default. While it is disabled, "Semantic" in search, "Similar images" in the viewer, duplicate candidates, and the map are hidden.

1. Turn on "Use embeddings" and choose the engine (local or remote).
2. For local, choose a model and press "Download". For remote, enter the connection and the model name (see "Remote inference server" below).
3. Press "Save" at the top of the page. The switch, engine, model, connection, compute-on-import setting, and threshold do not take effect until you save (ADR-0031). Downloading or deleting a model, batch computing, and deleting vectors happen as soon as you press the button.
4. For images you already have, use "Compute all" (see "When vectors are computed" below).

Even when enabled, the feature cannot be used until the model is downloaded (for remote, until the connection and model name are set). The page then shows "Enabled, but not usable yet."

## Choose a model

The whole instance uses one model. Search, similar images, duplicate candidates, and the map all use the vectors of this model.

| Model | Download | Languages | Memory estimate (shown on the page) | License |
|---|---|---|---|---|
| clip-vit-b32-u8 (default) | About 345MB | English | About 0.7 GB | MIT (OpenAI CLIP) |
| clip-vit-b32 | About 607MB | English | About 0.9 GB | MIT (OpenAI CLIP) |
| clip-japanese-base | About 790MB | Japanese, English | About 1.0 GB | Apache-2.0 (LY Corporation) |
| embeddinggemma-2-q8 | About 514MB | Multilingual (including Japanese and English) | About 0.8 GB (about 0.6 GB for text only) | Apache-2.0 (Google) |

- **To search in Japanese, choose clip-japanese-base or embeddinggemma-2-q8.** clip-vit-b32-u8 and clip-vit-b32 are for English and rarely match Japanese text (English text does match). The settings page and the search page say so too.
- **embeddinggemma-2-q8 (EmbeddingGemma 2) gives the best search quality, but is heavy to compute** (ADR-0044). It finds the right images more often than the CLIP-style models in both Japanese and English, and also when you paste a long prompt as the search text. On the other hand, computing one image takes tens of times longer than with CLIP (see "Speed and memory" below). If you prefer something light, stay with a CLIP-style model.
- clip-vit-b32-u8 is clip-vit-b32 with the image side quantized to uint8 (the text side is the same fp32). The difference from fp32 is small (mean cosine similarity 0.985), and it is fast and light, so it is the default.
- Models are not included in the distribution. "Download" on the settings page fetches them from Hugging Face into `DATA_DIR/models/clip/<model>/`. The revision is pinned and each file is checked against its hash. This is separate from the WD Tagger location (`DATA_DIR/models/wd/`).
- CLIP-style models shrink the image to 224×224 before reading it, so they barely see differences in fine detail such as small text. embeddinggemma-2-q8 keeps the aspect ratio and shrinks to the equivalent of about 800×800 (up to 2,520 patches of 16px), so it also sees detail. For this reason, CLIP-style models compute from the thumbnail (512px on the long side) and embeddinggemma-2-q8 computes from the preview (2048px on the long side).
- With embeddinggemma-2-q8, search text is cut at 1,024 tokens (roughly 1,000 to 2,000 characters in Japanese). Anything after that has no effect on the search. CLIP-style models cut at 77 tokens.

### Speed and memory (for reference)

Time to compute one image or one text with local ONNX (onnxruntime, CPU).

| Model | Raspberry Pi 5 (2 inference threads) | Windows (Ryzen, 16 threads) | Peak memory on the Pi 5 |
|---|---|---|---|
| clip-vit-b32-u8 | Image about 75ms, text about 130ms | Image 27ms, text 31ms | About 556MiB (measured) |
| clip-vit-b32 | Image about 230ms, text about 130ms | - | About 0.83GiB |
| clip-japanese-base | Image about 710ms, text about 110ms | Image 164ms, text 19ms | About 0.92GiB (about 0.58GiB for text only) |

- Peak memory is the size of the GAKEI process when both the image side and the text side are loaded and computing. GAKEI itself and the OS need memory on top of that. The memory estimate shown on the page adds some headroom to this value.
- When you only search by description, only the text side is loaded.
- The quantized clip-vit-b32-u8 and the image side of clip-japanese-base always compute one image at a time (a quantized model gives different values depending on the batch size, and the LY model gets no faster with batching). clip-vit-b32 computes in batches of 8. embeddinggemma-2-q8 also computes images and texts one at a time.

**embeddinggemma-2-q8:** Measured on an x86 CPU (8 cores) with 4 inference threads (ADR-0044).

| Computation | Time | Peak memory while computing |
|---|---|---|
| 1 image | About 3 to 6 seconds | About 0.72GB |
| Search text (short) | About 0.23 seconds | - |
| Search text (512 tokens) | About 0.64 seconds | About 0.37GB (text side only) |
| Search text (1,024 tokens, the maximum) | About 1.3 seconds | About 0.52GB (text side only) |

- Computing an image loads both the image side and the text side, because the output of the image side is passed to the text side to make the final vector. When you only search by description, only the text side is loaded.
- Weights are read from the file only as needed (mmap), so memory use is small right after loading and grows while computing. The memory estimate shown on the page matches the peak while computing.
- Even when image computations alternate with searches on long text (1,024 tokens), the peak while computing is about 0.75GB.
- One image took about 3.2 seconds when measuring the model alone, and about 5.6 seconds when computing from the preview through GAKEI's engine. Use the longer figure for estimates.
- Computing 1,000 images in one batch on 2 to 4 vCPUs is expected to take 2 to 3 hours. Computing on each import also takes several seconds per image.

### When you switch models

- The previous model's vectors are not deleted. If you switch back, you can use them without recomputing.
- The new model has no vectors yet. Compute them with "Compute all" (the page also prompts you to).
- Vectors from different models are never compared. The same OpenAI CLIP counts as a different model when run locally and remotely.
- "Stored vectors" shows the count for each model (the active one is marked "In use"). You can delete the vectors of models you no longer need there.
- Deleting a model's files keeps that model's vectors.

## When vectors are computed

This works the same way as the automatic titles and tags in ADR-0024.

- **Automatically on import:** If "Compute on import" is on (the default once you enable embeddings), vectors are computed for every generation, upload, and sketch. Masks are excluded.
- **When a deletion is undone:** If you delete an image and then press "Undo", a vector is computed only if the image has none (including ones that failed), and only if "Compute on import" is on. Vectors that already exist are not recomputed.
- **In a batch:** "Compute all" queues the images that have no vector for the active model (including ones that failed; deleted images and masks are excluded). You confirm the count before it runs. You cannot press it while there are unsaved changes.
- **One at a time:** In the "Similar images" section of the image viewer, press "Compute" for an image that has no vector, or "Compute again" for one that failed.

A worker inside the GAKEI process computes them in order. It uses a derived image, not the original: the thumbnail (512px), or the preview (2048px) for embeddinggemma-2-q8. The settings page shows the counts for "Images without vectors", "Queue", and "Failed".

### CPU and memory

- Inference uses half as many threads as there are CPU cores, so that the UI and the API stay responsive during a batch. Normally only one image is computed per import, so the load is small.
- **WD Tagger (automatic tags) and the embedding model are never held in memory at the same time.** While one is computing, the other waits. If you run both batches at once, the models are reloaded in turn, which is slower. Searches by description go first so that users are not kept waiting.
- Before loading, GAKEI checks free memory (MemAvailable on Linux; in a container, also what is left under the memory limit). If it is below the estimate, the model is not loaded and the computation fails (same as WD Tagger; not checked on Windows and macOS).
- A loaded model is released from memory after 10 minutes without use.

## Remote inference server

You can run an inference server on another machine with a GPU and have GAKEI send the computation there. The only supported format for now is [Infinity](https://github.com/michaelfeil/infinity).

**What is sent:** The connection you choose receives images (the thumb as a JPEG of 512px or less, with transparent areas filled with white) and search text. Originals are not sent. Use only your own server or one you trust.

### Run Infinity

```bash
pip install "infinity-emb[all]"
infinity_emb v2 --model-id openai/clip-vit-base-patch32 --host 127.0.0.1 --port 7997
```

- To connect from GAKEI on another machine, set `--host` to the address of the machine running Infinity. To require a key, add `--api-key` and set the same key on the connection in GAKEI.
- **Windows:** As of infinity-emb 0.0.77, it does not start as is. Run `pip install "click<8.2" aiohttp` separately.
- **clip-japanese-base does not run on Infinity.** To search in Japanese, use clip-japanese-base locally.
- For reference: openai/clip-vit-base-patch32 on an RTX 3060 took about 37ms for 1 image (about 17ms per image in batches of 32) and about 544MiB of VRAM.

### Register it in GAKEI

1. Add a connection in "LLM connections" in the admin settings (`/settings/llm-connections`). For the Base URL, enter the Infinity URL (for example `http://127.0.0.1:7997`; if you started it with `--url-prefix`, include the prefix). For the key, enter the key you set on Infinity (leave it empty if there is none). The API style is not used for embeddings.
2. In "Embeddings", set the engine to "Remote (inference server)", choose that connection, enter the model running on Infinity as the model name (for example `openai/clip-vit-base-patch32`), leave the format as Infinity, and press "Save".
3. Compute your existing images with "Compute all".

- You cannot choose the "OpenAI settings" connection (the OpenAI API does not accept image embeddings).
- A connection in use for embeddings cannot be deleted from "LLM connections" (its card shows "Embeddings").
- If you change the Base URL of a connection, it still counts as the same connection and the same model, and its vectors stay in use. If you change the model behind it, delete that model's vectors under "Stored vectors" and compute them again.
- There is no hourly limit for the remote engine (it is meant for your own server). The only limits are the number of items per request (32 images, 32 texts) and the timeout (60 seconds).

## Search by image

Under "Semantic" on the search page, press "Choose an image", drop an image onto the page, or paste one (Ctrl/Cmd+V) to find images similar to it. You can also start from "Search by image" in the search panel in the sidebar.

- The image is not imported into the stock and not saved on the server (neither the image nor its vector is kept). It is not kept in the URL either, so it disappears when you reload.
- The formats and size limit are the same as for uploads (PNG / JPEG / WebP, under 50MB). The limit is about 89.5 million pixels.
- The image is shrunk to the same size as the derived image used for imported images (the thumbnail, or the preview for embeddinggemma-2-q8) before it becomes a vector, so the same image already in GAKEI gets a similarity of 1.0.
- With the remote engine, the image is sent to the inference server shrunk to 512px on the long side.
- With the local engine, the image side of the model is loaded if it is not loaded yet, so the search fails if there is not enough memory.
- The API is `POST /api/search/similar-image` (multipart `file`, plus `limit`, `group_id`, `tag` (repeatable), and `kind`).

## Search by instruction (prompt)

When the active model is embeddinggemma-2-q8, GAKEI also turns the instructions (prompts) of generation and edit runs into vectors, in addition to images (ADR-0045). You can find a run by the meaning of an instruction that leaves no trace in the finished image, such as "remove the person in the background" or "change the hair to red", even if the wording or the language differs. This feature does not run while a CLIP-style or remote model is selected (it does not appear on the settings page either).

- **What is covered:** Successful runs that have outputs (Generate and Edit). Failed, canceled, and deleted runs, and runs with an empty prompt, are excluded. Prompts embedded in uploaded images are not used.
- **The text that is embedded:** The final prompt after wildcards and the like are expanded, if there is one. Otherwise, the prompt as entered. The negative prompt is not used. As with search text, it is cut at 1,024 tokens.
- **Long prompts and titles:** Only for prompts over the limit, the title of the run's first output image (automatic or set by a person) is added at the front before cutting (`{title}`, then the prompt on the next line). Even when the end is cut off, the title helps convey the overall meaning. Prompts within the limit get no title. If there is no title yet, the prompt is embedded without one. When a title is added or changed later, only runs whose prompts exceed the limit are recomputed.
- **When they are computed:** The same as for images. If "Compute on import" is on, a prompt is computed when its run succeeds. "Compute all" queues runs without vectors (including ones that failed) together with images. The image queue goes first, and prompts are computed one at a time once that queue is empty. "Computing" on the settings page shows the prompt counts (done, without vectors, queued, failed).
- **Searching from the UI:** In both the search panel in the sidebar (opened with the magnifying glass in the App bar or the `/` key) and the search page (`/search`), choosing "Semantic" shows a switch for what to search, "Images / Prompts" (only when the active model supports it).
  - **Search panel:** Switch to "Prompts" and enter text to list the runs with the closest instructions, closest first, in the same rows as the history panel (up to 20, with the similarity shown on each row). Click a row to open that run, as with run rows in keyword search. Each browser remembers the last choice (a choice made on the search page does not carry over to the panel). "View all results" takes you to the search page with the same text and target.
  - **Search page:** Switch to "Prompts" and enter text to list the runs with the closest instructions, closest first, in the same cards as the history. The similarity appears below each card. Click the prompt text or the details icon to open the run details, or click an image to open that image. The page starts with 24 results, and "Show more" extends it up to 50. The choice is kept in the URL (`/search?q=<text>&mode=semantic&target=prompt`), so going back, going forward, and reloading give the same search.
  - With "Prompts", neither place shows "Search by image" or the note about English-only models. After you change to a model that does not support this, the search falls back to images, even if you open the same URL or the panel remembers "Prompts".
- **Searching from the API:** `GET /api/search/semantic?q=<text>&target=prompt` returns the runs with the closest instructions, closest first (`runs`: the run ID, operation, model, first output image, the first 200 characters of the prompt, the similarity, and a run summary `run` in the same shape as a history card). It does not list several outputs of the same run. The default `target=image` returns images as before (`assets`). `group_id`, `tag`, and `kind` cannot be used with `target=prompt`. If the active model does not support it, the response is 422.
- Visibility (ADR-0025) is the same as for images. If sign-in is enabled, other people's runs do not appear.
- The vectors are stored in `run_prompt_embedding` (a separate table from images; they come from the same model and share the same space, but are never compared together with images). Deleting stored vectors also deletes that model's prompt vectors. There is no MCP tool for this yet.

## Duplicate candidates

"Duplicates" in the stock (`/stock/duplicates`) lists nearly identical images in groups. It is meant for finding images that differ by sha256 because they were resized, recompressed as JPEG, and so on.

- **How they are judged:** Two images count as duplicates if their CLIP similarity is at or above the threshold and their perceptual hashes (small, model-independent hashes that look at composition and color) are also close. CLIP alone cannot tell a heavily degraded duplicate from a different image such as a color variant (ADR-0033, section 12).
- **Threshold:** Each model has its own. The default is 0.90 for CLIP-style models and the remote engine, and 0.85 (provisional) for embeddinggemma-2-q8, because its similarities run high overall. Under "Duplicate candidates" in the admin settings, you can change the default for the active model (0.5 to 1.0). The changed value is kept per model (switching models switches to that model's value). You can also change it temporarily on the page. The higher it is, the more alike images must be to be grouped. The perceptual hash criterion is fixed and is not shown in the UI.
- **How groups are formed:** Starting from the oldest image, each becomes a representative (marked "First"), and images judged to be duplicates of it join its group. If A and B are alike and B and C are alike, but A and C are not, they do not form one group.
- **Images that differ only in their text** (such as screenshots of the same screen in Japanese and English) also look like duplicates. Check with "Compare" before you delete anything.
- The perceptual hash is made together with the embedding. For images computed before this feature existed, the worker makes hashes gradually when it is idle. Images without a hash yet are judged by CLIP similarity alone and marked "Approx." in the list (different images such as color variants may be included).
- Up to 5000 images are compared, newest first, and up to 100 groups are shown, largest first.
- **Nothing is deleted automatically.** Delete images you do not need with "Delete" on the page. This is the usual soft delete, and "Undo" restores them.

## Map

Open it with "Map" in the top menu ("Studio", "History", "Map") (`/map`). Only images with computed embeddings appear.

The map has **2 tabs** (what is laid out) and **2 appearances** (how it is shown).

- **Tabs:** "Network" (default) and "Map".
- **Appearance:** "3D" (default) and "Flat". This applies to both tabs.

### Appearance

- **3D:** Places the images in a space with depth that you can rotate. Images farther back look smaller and fade into the background. Only the images in front show thumbnails; those behind are dots.
  - Right after opening, it turns slowly once and stops. If you touch it, it stops there.
  - **Drag** to rotate (it glides a little after you let go), **scroll or pinch** to zoom, **drag with the middle button** (or the right button, Shift+drag, or two fingers) to pan, and **click or tap** to select. On the keyboard, the arrow keys rotate, `+` `-` zoom, and `0` fits everything in view.
  - Buttons at the top right: **Reset view** (returns the angle and position to how they were when opened), **Overlay coordinate lines** (overlays X, Y, and Z axes that cross at the origin, with a grid, to help you keep track of the angle), **Zoom in**, **Zoom out**, and **Fit to view** (fits everything while keeping the current angle).
- **Flat:** A flat layout seen from directly above. Drag to pan, and scroll or pinch to zoom. With no depth, it suits looking over everything on one screen. It can also be easier to read when you capture an image for a document.

The higher the dimension of the vectors (EmbeddingGemma 2, for example), the more near and far collapse when squeezed onto a plane. 3D preserves the original closeness better, so it is the default.

### Tabs

- **Network:** Each image is a point. Among each image's neighbors, those with a similarity at or above the threshold (default 0.8) are joined by lines, and a force-directed model lays them out. Up to 40000 lines are counted, most similar first. In 3D, at most 6000 are drawn on screen (chosen so that every image keeps some lines). The layout itself is determined by all the lines before thinning.
  - "Overlay lineage edges" also draws lines that show which image each one was made from (its primary parent). They run from parent to child, with an arrowhead at the child.
- **Map:** Lays images out so that similar ones gather together. The layout uses UMAP and is computed in the browser (the server only returns each image's neighbors). The same images and settings always give the same layout. It takes time with many images (the layout is drawn as it progresses). It is not made for fewer than 4 images.
  - You can choose the **Distance** (under "View"). If clusters look collapsed with the default "Similarity", try "Rank". It looks only at the order of closeness and spaces images evenly, so clusters separate more easily even when the images are all alike and their similarities differ little. "Normalised per row" is in between. Each choice keeps its own layout, so switching recomputes only once.

### Search within the map

Enter text in the box at the top, and **every image on the map** is ranked by closeness.

- The closest matches (10 / 25 / 50 / 100, chosen under "View"; default 25) are highlighted and the rest are dimmed. The closest image has a thick outline.
- The view adjusts so that the matching images fit. Press `n` for the next match and `p` for the previous one.
- Clear the text to go back. The search text is kept in the URL, but the browser does not remember it.
- Matches are chosen by rank, not by an absolute closeness value, so this works the same way even with a model whose similarities fall in a narrow range.

### Filters and view

Open these from the two buttons at the top (they open over the map, so the visible area does not shrink). Press Esc or click outside to close them.

- **Filters** (which images to lay out): Group, tags (if you choose several, only images with all of them are shown), Limit (500 / 1000 / 2000 / 5000 images; default 1000), Sampling, and Neighbors (5 to 30; default 10). The number on the button is the number of group and tag filters in effect.
  - **Sampling** decides which images to show when there are more than the limit (ADR-0057). The default, "Evenly across all", thins out each cluster of similar images (larger clusters keep more, but only roughly in proportion to the square root of their size). Each image left out is represented by an image shown nearby, and images that represent many others are drawn slightly larger. "Newest first" shows the newest images up to the limit (useful when you only want to see recent work).
- **View** (how to show them): Similarity threshold and lineage edges (network), Distance (map), and the number of matches (while searching by description). The main value also appears on the button (such as "View · 0.80").

The number of lines, the number of matches, and a note when the limit cut something off appear in small text in a corner of the screen.

### Remembered values and the selected image

- The tab, appearance, neighbors, limit, sampling, threshold, lineage edges, distance, and coordinate lines are remembered per browser (they are used the next time you open `/map`; values in the URL take priority). The group, tags, search text, and selected image are not remembered. To return to the defaults, use "Display" > "Settings stored in this browser" > "Clear all" in the settings.
- When you select an image, a card appears at the bottom left. From there you can go to the lineage graph or to "See similar images in search". Click the image on the card to open it in the viewer. In 3D, the view moves in on the selected image.
- "↗" on the card opens a details panel on the right of the map (at the bottom on narrow screens). It shows a larger preview and the image information (kind, dimensions, format, size, creation time, tags, prompt). It is read-only; edit in the viewer. Once you open the panel, it is used for other images you select and the next time you open the map (the browser remembers this). Press "↙" or Esc to go back to the small card, and the card is used from then on. Press Esc again to clear the selection.
- While the map is open, the right side panel is collapsed. When you leave, the previous panel comes back. If you open a panel from the icon rail while on the map, it appears for that time only.
- You can rotate, pan, zoom, and select on narrow screens too.

## Search methods (numpy and pgvector)

There are two methods for the nearest-neighbor search, depending on the database. Both give the same results.

| Database | Method | How it works |
|---|---|---|
| SQLite (default) | numpy | Holds the active model's vectors in memory and compares against all of them. Fast enough at a personal scale (tens of thousands of images) |
| PostgreSQL + `vector` extension | pgvector | Searches with a database index (HNSW) |
| PostgreSQL (without the extension) | numpy | Same as SQLite |

- The method is decided at startup and is not shown in the UI. You can check it in `index_backend` (`pgvector` or `numpy`) from `GET /api/settings/embeddings` (or under `embeddings` in `GET /api/capabilities`).
- With either method, the vectors themselves are stored in the database (`asset_embedding`, and `run_prompt_embedding` for prompts). Backing up the database is enough. The model files (`DATA_DIR/models/clip/`) can be downloaded again.
- For how to install pgvector, the Compose image (`pgvector/pgvector:pg17`), and what happens if you add the extension later, see "pgvector" in [postgresql.md](postgresql.md). `migrate_to_postgres` also moves the embeddings.

## MCP

On the MCP server (ADR-0023), `search_assets` with `mode="semantic"` searches by description, and `find_similar_assets` finds similar images. `embeddings` in `get_capabilities` tells you whether they are available. For details, see "Search by meaning and similar images" in [mcp.md](mcp.md).

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| "Did not load the embedding model … because there is not enough free memory" | Free memory is below the estimate. Choose a small model (clip-vit-b32-u8) or add memory. It is never loaded together with WD Tagger, so running an automatic tagging batch at the same time does not raise the estimate |
| Searching in Japanese finds almost nothing | You are using a model for English (clip-vit-b32-u8, clip-vit-b32, or openai/clip-vit-base-patch32 on Infinity). Search in English, or switch to the local clip-japanese-base and compute again |
| "Could not connect to the inference server" | The inference server is stopped, or the Base URL is wrong. Check that the machine running GAKEI can reach the Infinity URL (from inside Docker, use something like `host.docker.internal` instead of `127.0.0.1`) |
| "The inference server returned an unexpected response. …" | The model name differs from the one running on Infinity, the key is wrong, and so on. The HTTP status and the start of the response body are in the server log; use them as a clue |
| The similar images section stays at "Computing this image's vector…" | Many images are ahead in the queue (right after starting a batch, for example). Check the "Queue" count on the settings page. If an automatic tagging batch is running too, the models are reloaded in turn, which is slower |
| "Semantic" in search or the similar images section does not appear | Embeddings are disabled or not usable yet (the model is not downloaded, or the remote connection or model name is missing). Images imported in the meantime are not computed, so run "Compute all" once it is usable |
| The "Failed" count grows | Failures are not retried automatically. Fix the cause, then run "Compute all" (it includes the failed ones) or press "Compute again" in the viewer |
| "Could not read the files of the embedding model …" | The downloaded files are corrupted. Delete the model on the settings page and download it again |
| Only some images appear on the map or in duplicate candidates | Above the limit (the number you chose for the map, 5000 for duplicate candidates), the map picks images by the sampling method (evenly across all by default), and duplicate candidates uses the newest images. Filter, or raise the limit. Images without vectors do not appear |
