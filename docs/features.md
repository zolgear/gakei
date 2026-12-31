# Features

English | [日本語](features.ja.md)

What GAKEI can do, by task. For the idea behind it, see the [README](../README.md). The linked guides are in Japanese.

Features marked **off by default** are turned on in the admin settings.

## Record and trace

| Feature | What it does |
|---|---|
| History | Records every run, including failures and cancellations. Re-running with the same settings adds a new run. Sort by date, group, or similarity; mark favorites |
| Run details | Shows the prompt, the parameters as sent, the input images, timing, and token usage |
| Lineage graph | Draws which image was made from which, including branches |
| Compare | Shows an edit's input and output side by side |
| Viewer | Zooms images up to 3840px and downloads the original |
| Lock | Prevents an image and everything it was made from from being deleted |

## Find

| Feature | What it does | Guide |
|---|---|---|
| Keyword search | Searches prompts, titles, and tags | |
| Stock and groups | Keeps generated and uploaded images, sorted into groups you define | |
| Titles and tags | Add them by hand, or have a model suggest them (automatic titles and tags are **off by default**) | [auto-tags.md](auto-tags.md) |
| Search by meaning, similar images, near-duplicates | Finds images from a description or another image. **Off by default** | [embeddings.md](embeddings.md) |
| Map | Places similar images near each other in 3D or flat view. **Off by default**, enabled together with search by meaning | [embeddings.md](embeddings.md) |
| Group suggestions | Proposes groups from clusters of similar images. Nothing is saved until you accept. Needs search by meaning | |
| Content rating | Rates images and blurs the levels you choose. **Off by default** | [content-rating.md](content-rating.md) |

## Hand over

| Feature | What it does | Guide |
|---|---|---|
| Lineage export and import | Packs originals and records into a ZIP. Another GAKEI can import it and continue; imported records are marked as unverified | [lineage-export.md](lineage-export.md) |
| Delivery ZIP | Adds a page that opens in any browser, for people who don't use GAKEI | [lineage-export.md](lineage-export.md) |
| Share links | Shows an image or its lineage, with prompts and parameters, without sign-in. **Off by default** | [sharing.md](sharing.md) |
| Lineage inside PNGs | PNGs downloaded at full resolution carry their lineage. Upload one back to the same GAKEI and it is recognized as the original. Other formats are downloaded unchanged | |

## Make

| Feature | What it does | Guide |
|---|---|---|
| Generate and edit | Choose the model, size, quality, format, background, and count. Shows an estimated cost before running | |
| Input images | Up to 16, from past results, files, or the clipboard | |
| Mask and sketch | Paint the area to change, or draw a sketch to use as input | |
| Arrange images | Lay out several images on one canvas to make a single input | [composite-input.md](composite-input.md) |
| Region instructions | Draw boxes and write an instruction for each. The boxes are a guide to the model, not an exact boundary. Box candidates can be detected by a vision model (**off by default**) | [regions.md](regions.md) |
| Prompt sets | Save prompts by name and insert them with `@` | |
| Parameter sets | Save the model, parameters, and prompt together and load them back into the form | |
| Tag dictionary | Completes and translates prompt tags from a dictionary you provide | [tag-dictionary.md](tag-dictionary.md) |
| Assistant | Writes prompts and runs generations from a chat in the sidebar. **Off by default** | [assistant.md](assistant.md) |

## Connect

| Feature | What it does | Guide |
|---|---|---|
| OpenAI and compatible proxies | Uses the OpenAI image API. The base URL can point to a proxy such as LiteLLM, which must offer the same model names. Costs shown are OpenAI's list prices | [configuration.md](configuration.md) |
| ComfyUI (preview) | Runs workflows saved with "Export (API)" on your own ComfyUI. GAKEI fills in values and leaves the graph unchanged. **Off by default** | |
| Stable Diffusion WebUI (preview) | Generates and edits (one input image, optional mask) with the checkpoints of AUTOMATIC1111, Forge, and similar | [sdwebui.md](sdwebui.md) |
| Gemini / Nano Banana 3 (preview) | Generates, and edits with reference images, through the Google Gemini API. Prompts and input images go to Google, and every run is billed (no free tier). An admin enters the API key under Settings → Gemini. **Off by default** (ADR-0064) | |
| MCP server | Lets AI agents such as Claude Code generate images and search your stock. **Off by default** | [mcp.md](mcp.md) |
| Mods and hooks | Calls a webhook or Python code before anything goes to an external AI, after an import, and after a run. Can block, record verdicts, or save files elsewhere. **Off by default** | [mods.md](mods.md) |

## Run it for a team

| Feature | What it does | Guide |
|---|---|---|
| Sign-in (OIDC) | Google, Keycloak, and others. Each person sees only their own images. **Off by default** | [auth.md](auth.md) |
| Licensed materials (beta) | Limits entrusted materials to permitted people and purposes, and records their use for reports to the rights holder. Needs sign-in. **Off by default** | [ip-materials.md](ip-materials.md) |
| PostgreSQL | Replaces SQLite for metadata | [postgresql.md](postgresql.md) |
| Azure Blob Storage / S3 | Replaces the local directory for images | [object-storage.md](object-storage.md) |

The UI is available in English and Japanese, and follows your browser's language unless you change it in Settings.

## Screenshots

| History | Viewer (4K) |
|---|---|
| ![History](images/history-en.webp) | ![Viewer (4K)](images/viewer-en.webp) |
| **Lineage graph** | **Compare before and after an edit** |
| ![Lineage graph](images/lineage-en.webp) | ![Compare before and after an edit](images/compare-en.webp) |
| **Run details with the lineage sidebar** | **Drawing a sketch to use as input** |
| ![Run details with the lineage sidebar](images/detail-en.webp) | ![Drawing a sketch to use as input](images/sketch-en.webp) |
| **Map (3D)** | **Searching inside the map ("Japanese woodblock print")** |
| ![Map (3D)](images/map-en.webp) | ![Searching inside the map ("Japanese woodblock print")](images/map-search-en.webp) |
| **Search by meaning ("Japanese woodblock print")** | **Prompt search ("add a cat")** |
| ![Search by meaning ("Japanese woodblock print")](images/semantic-en.webp) | ![Prompt search ("add a cat")](images/prompt-search-en.webp) |
| **Studio** | |
| ![Studio](images/studio-en.webp) | |

Except for the hand-drawn sketches, all images in the screenshots are samples generated with GPT Image 2.5. The layout may differ slightly in the current version.
