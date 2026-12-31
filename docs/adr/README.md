# ADR index

Records of design decisions (Architecture Decision Records). The number in the file name matches the `# ADR-000N` in the file.

| ADR | File | Title | Status |
|---|---|---|---|
| ADR-0001 | [0001-scope-and-non-goals.md](0001-scope-and-non-goals.md) | Scope and non-goals | Accepted |
| ADR-0002 | [0002-tech-stack.md](0002-tech-stack.md) | Tech stack (FastAPI + React SPA + PostgreSQL) | Proposed (Python / FastAPI are decided) |
| ADR-0003 | [0003-data-model-lineage.md](0003-data-model-lineage.md) | Data model: a generation graph of Assets and Runs | Proposed |
| ADR-0004 | [0004-image-storage-and-delivery.md](0004-image-storage-and-delivery.md) | Image storage and delivery (4K support) | Proposed |
| ADR-0005 | [0005-provider-abstraction-and-jobs.md](0005-provider-abstraction-and-jobs.md) | Provider abstraction and job execution | Proposed |
| ADR-0006 | [0006-auth-and-audit.md](0006-auth-and-audit.md) | Authentication and audit trail | Proposed |
| ADR-0007 | [0007-hosting-azure.md](0007-hosting-azure.md) | Hosting (Azure, Japan regions) | Proposed (not written yet; Azure is decided) |
| ADR-0008 | [0008-local-mvp.md](0008-local-mvp.md) | Local MVP (OpenAI API directly / local FS + SQLite) | Proposed |
| ADR-0009 | [0009-studio-shell-prompt-sets-lineage-graph.md](0009-studio-shell-prompt-sets-lineage-graph.md) | Studio layout, prompt sets, and bringing the lineage graph forward | Proposed |
| ADR-0010 | [0010-sketch-input.md](0010-sketch-input.md) | Sketch input (equivalent to "Sketch" in GPT Image 2.5) | Proposed |
| ADR-0011 | [0011-license-and-publication.md](0011-license-and-publication.md) | License and source publication | Proposed |
| ADR-0012 | [0012-easy-local-setup.md](0012-easy-local-setup.md) | Easy local self-hosting for individuals | Proposed |
| ADR-0013 | [0013-comfyui-provider.md](0013-comfyui-provider.md) | Add local ComfyUI as a provider | Proposed (merged into main as an experimental feature) |
| ADR-0014 | [0014-embedded-lineage-metadata.md](0014-embedded-lineage-metadata.md) | Embed lineage in downloaded PNGs | Proposed (merged into main) |
| ADR-0015 | [0015-i18n-english-ui.md](0015-i18n-english-ui.md) | Multilingual UI (Japanese and English) | Proposed |
| ADR-0016 | [0016-docker-compose.md](0016-docker-compose.md) | Provide a Docker image and a Compose file | Proposed |
| ADR-0017 | [0017-openai-base-url-and-drop-provider.md](0017-openai-base-url-and-drop-provider.md) | Make the OpenAI endpoint (base URL) configurable and drop the `PROVIDER` setting | Proposed |
| ADR-0018 | [0018-embedded-generation-metadata.md](0018-embedded-generation-metadata.md) | Show generation metadata embedded in images by other tools | Proposed |
| ADR-0019 | [0019-oidc-auth-and-admin-role.md](0019-oidc-auth-and-admin-role.md) | User authentication with OIDC and an admin role (personal mode stays the default) | Proposed |
| ADR-0020 | [0020-user-avatar.md](0020-user-avatar.md) | User avatars (upload, or choose from generated images) | Proposed |
| ADR-0021 | [0021-release-and-container-image.md](0021-release-and-container-image.md) | Releases (versions and tags) and publishing the container image | Proposed |
| ADR-0022 | [0022-asset-groups.md](0022-asset-groups.md) | Groups (organizing the stock by hand) | Proposed |
| ADR-0023 | [0023-mcp-server.md](0023-mcp-server.md) | MCP server (operating GAKEI from external AI agents) | Proposed |
| ADR-0024 | [0024-auto-title-and-tags.md](0024-auto-title-and-tags.md) | Titles and tags (edited by people, and added automatically by an LLM, a VLM, and an ONNX tagger) | Proposed |
| ADR-0025 | [0025-owner-only-visibility.md](0025-owner-only-visibility.md) | In authentication mode, show people only what is their own (protecting other people's privacy) | Proposed |
| ADR-0026 | [0026-storage-directory-hierarchy.md](0026-storage-directory-hierarchy.md) | Save originals in folders by provider and model (local FS) | Proposed |
| ADR-0027 | [0027-postgresql-option.md](0027-postgresql-option.md) | Make PostgreSQL selectable as the metadata DB | Proposed |
| ADR-0028 | [0028-object-storage-option.md](0028-object-storage-option.md) | Make Azure Blob Storage and S3-compatible storage selectable for images | Proposed |
| ADR-0029 | [0029-public-share-links.md](0029-public-share-links.md) | Share links without sign-in (a single image, or its lineage) | Proposed |
| ADR-0030 | [0030-comfyui-final-prompt.md](0030-comfyui-final-prompt.md) | Record ComfyUI's final prompt (PE output) in the Run | Proposed |
| ADR-0031 | [0031-settings-pages-and-save-rules.md](0031-settings-pages-and-save-rules.md) | Split the settings into pages and make saving consistent per page | Proposed |
| ADR-0032 | [0032-llm-connections.md](0032-llm-connections.md) | Separate LLM connections from automatic titles and tags | Proposed |
| ADR-0033 | [0033-image-embeddings.md](0033-image-embeddings.md) | Search by description, similar images, duplicate detection, and a map, built on image embeddings (CLIP family) | Proposed |
| ADR-0034 | [0034-auth-settings-in-admin-ui.md](0034-auth-settings-in-admin-ui.md) | Configure authentication from the admin settings screen | Proposed |
| ADR-0035 | [0035-hide-sketch-mask-in-stock.md](0035-hide-sketch-mask-in-stock.md) | Let users choose whether sketches and masks appear in the stock (hidden by default) | Proposed |
| ADR-0036 | [0036-derived-image-version.md](0036-derived-image-version.md) | Give derived images (thumbnails and previews) a version | Proposed |
| ADR-0037 | [0037-lineage-export-import.md](0037-lineage-export-import.md) | Lineage export and import | Proposed |
| ADR-0038 | [0038-sd-webui-provider.md](0038-sd-webui-provider.md) | Add Stable Diffusion WebUI (A1111-compatible API) as a provider | Proposed |
| ADR-0039 | [0039-prompt-tag-editing.md](0039-prompt-tag-editing.md) | Edit prompts as tags (copying an image's tags, and a tag editing mode) | Proposed |
| ADR-0040 | [0040-parameter-sets.md](0040-parameter-sets.md) | Parameter sets (save a full set of generation settings by name and load it into the form) | Proposed |
| ADR-0041 | [0041-tag-dictionary.md](0041-tag-dictionary.md) | Tag dictionaries (tag completion and Japanese translations) | Proposed |
| ADR-0042 | [0042-repeat-runs.md](0042-repeat-runs.md) | Repeat count (queue several runs with the same settings at once) | Proposed |
| ADR-0043 | [0043-thumbnail-focal-point.md](0043-thumbnail-focal-point.md) | Shift thumbnails toward the face (recording a focal point and using object-position) | Proposed |
| ADR-0044 | [0044-embeddinggemma2.md](0044-embeddinggemma2.md) | Add EmbeddingGemma 2 as an image embedding model | Proposed |
| ADR-0045 | [0045-prompt-embeddings.md](0045-prompt-embeddings.md) | Find Runs by the meaning of their instructions, using prompt embeddings | Proposed |
| ADR-0046 | [0046-reconcile-storage.md](0046-reconcile-storage.md) | A maintenance tool that brings the DB in line after images are deleted by hand | Proposed |
| ADR-0047 | [0047-map-3d-and-in-map-search.md](0047-map-3d-and-in-map-search.md) | Show the map in 3D and add semantic search inside the map | Proposed |
| ADR-0048 | [0048-generation-assistant-chat.md](0048-generation-assistant-chat.md) | Generation assistant (writing prompts and prompt sets in a chat) | Proposed |
| ADR-0049 | [0049-content-rating.md](0049-content-rating.md) | Content rating of images (rating with WD Tagger, and masking in lists) | Proposed |
| ADR-0050 | [0050-composite-input.md](0050-composite-input.md) | Arranging input images (move, rotate, and scale several images into one input) | Proposed |
| ADR-0051 | [0051-mods-and-hooks.md](0051-mods-and-hooks.md) | Mods and hooks (connecting external systems and local processing on import, before sending to an AI, and after generation) | Accepted |
| ADR-0052 | [0052-comfyui-binding-map.md](0052-comfyui-binding-map.md) | Reading ComfyUI workflows and a diagram of the bindings | Accepted |
| ADR-0053 | [0053-region-boxes.md](0053-region-boxes.md) | Region instructions (draw boxes on the input image and write an instruction for each; boxes are detected by a VLM) | Accepted |
| ADR-0054 | [0054-history-sort.md](0054-history-sort.md) | Sorting the history (by date, group, or similar images) | Proposed |
| ADR-0055 | [0055-favorites.md](0055-favorites.md) | Favorites (mark images in the history and filter by the mark) | Proposed |
| ADR-0056 | [0056-group-suggestions.md](0056-group-suggestions.md) | Group suggestions (find clusters with image embeddings and propose them as groups) | Proposed |
| ADR-0057 | [0057-map-node-sampling.md](0057-map-node-sampling.md) | Sampling the nodes of the map (choosing evenly across all images) | Proposed |
| ADR-0058 | [0058-teams.md](0058-teams.md) | Teams (a working unit of users, with leads) | Proposed |
| ADR-0059 | [0059-ip-materials.md](0059-ip-materials.md) | IP materials (managing entrusted copyrighted materials, declaring their use, records, and reports) | Proposed |
| ADR-0060 | [0060-asset-lock.md](0060-asset-lock.md) | Locks (preventing delivered, shared, or submitted images from being deleted) | Proposed |
| ADR-0061 | [0061-animated-gif-output.md](0061-animated-gif-output.md) | Animated GIF output (GPT Image 2.6) | Proposed |
| ADR-0062 | [0062-svg-output.md](0062-svg-output.md) | SVG output (GPT Image 2.6) | Proposed |
| ADR-0063 | [0063-llm-default-targets.md](0063-llm-default-targets.md) | Set the default LLM and VLM targets in one place, as an external and a local pair | Proposed |
| ADR-0064 | [0064-gemini-provider.md](0064-gemini-provider.md) | Add Gemini (Nano Banana 3) as a provider (off by default; stage 1 is Generate and Edit with reference images, called with `generateContent`) | Proposed |
| ADR-0065 | [0065-parallel-runs.md](0065-parallel-runs.md) | Execute OpenAI Runs in parallel within the rate limits | Proposed |

Add a new ADR as `00NN-<slug>.md`, and add a row to this table. Write it in English. For the format, see [0017](0017-openai-base-url-and-drop-provider.md) (Status, Date, Context, Decision, Options Considered, Trade-off Analysis, Consequences, Action Items).
