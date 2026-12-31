# ADR-0039: Edit prompts as tags (copying an image's tags, and a tag editing mode)

**Status:** Proposed
**Date:** 2026-10-10

## Context

Prompts for SD WebUI (ADR-0038) are often written as Danbooru-style tags separated by commas, such as `1girl, smile, cherry blossoms`. GAKEI can attach tags from the same vocabulary to images with WD Tagger (ADR-0024 section 3), so the tags of an existing image can be used directly in the prompt of the next generation.

Whether to write in tags or in prose is decided not by the provider but by how the model behind it was trained. Checkpoints trained on Danbooru-style tags (such as SDXL anime models) suit tags, while Flux, Qwen-Image, and OpenAI's image models suit prose. Even with the same ComfyUI, it can be either, depending on the model in the workflow. There is no way to determine this reliably from the model's name or files.

Meanwhile, editing a long comma-separated string on a smartphone is hard. Even removing a single tag means placing the cursor and deleting characters.

What is available:

- `asset_tag` (ADR-0024). WD Tagger's tags are in English, with `_` replaced by a space. They have a `score`. However, translated tags inherit the `score` too, so `score` alone cannot distinguish WD Tagger's tags.
- WD Tagger's vocabulary, `selected_tags.csv` (about 11,000 rows, about 300KB. `name`, `category`, `count`). Where WD Tagger has been enabled, it is already in `DATA_DIR/models/wd/`. About 1600 tags contain parentheses (for example, `xxx (cosplay)`). In SD prompts, parentheses are the notation for emphasis, so they have to be written as `\(`.

## Decision

### 1. Turn an image's tags into a prompt

- Put "Use tags as prompt" on images (the viewer and the Asset details). The image can be from any provider, or an uploaded image.
  - **Copy:** Puts a comma-separated string on the clipboard.
  - **Send to the form:** Puts the tags into the prompt of the generation form (the user chooses whether to replace the current input or append to it). The provider and model stay as currently selected.
- Tags included: excluding those removed by a person (`removed`), the tags **in WD Tagger's vocabulary** (translations and Japanese tags from a VLM are not included), in descending order of `score`, followed by tags added by a person that are in the vocabulary. Where there is no vocabulary (WD Tagger is not used), only alphanumeric tags are included.
- Parentheses are escaped as `\(` and `\)` (because parentheses are the notation for emphasis in SD WebUI and ComfyUI). When sending to the form, they are not escaped for the OpenAI form.

### 2. Tag editing mode (all providers. Remembered per model)

- Put a "Text / Tags" switch on the prompt field (and on the negative prompt field if there is one). It is not limited by provider.
- **The mode is remembered per model.** The mode for each `(provider, model)` is saved in the browser, and choosing that model opens it in that mode. A model used for the first time opens in text mode. GAKEI does not determine the type of model (Context). A setting for administrators to choose a default per model is not built for now either (it can be added if use shows a need).
- **Tag mode:** Splits the prompt at top-level commas and shows each part as a chip.
  - The × on a chip removes it with one tap.
  - Typing in the input field shows suggestions, and tapping one adds it. Suggestions are WD Tagger's vocabulary (highest `count` first) and the alphanumeric ones among GAKEI's tags. When a tag is added, parentheses are escaped and `_` becomes a space.
  - Commas inside parentheses, square brackets, or curly braces do not split. `(tag:1.2)`, `<lora:…>`, `{a|b}` (Dynamic Prompts), and `BREAK` are each treated as one chip, with the content unchanged (adjusting weights and reordering are not built in tag mode. Edit them in text mode).
  - The two modes edit the same string. Editing in tag mode does not rewrite the string, except to normalize separators to `, `.
- The suggestion API is `GET /api/tags/suggestions?q=` (independent of the provider) (prefix matches first, up to 20). The server reads the vocabulary only once after startup. If there is no vocabulary file, only GAKEI's tags are used. The WD Tagger model is not downloaded just for suggestions.
- Being easy to use at narrow widths (under 768px) comes first. Chips are large enough to press with a finger, and suggestions appear right below the input field (ADR-0009).

### Not built

- A slider for tag weights, or reordering by drag
- Automatically determining whether a model suits tags or prose, or a default per model set by administrators
- Translation of the vocabulary (typing in Japanese to get English tags). Taken up in ADR-0041 (tag dictionaries) on 2026-10-10
- Importing vocabularies other than WD Tagger's (e621 and others). Taken up in ADR-0041 on 2026-10-10, as dictionaries registered by users

## Consequences

- The tags of ADR-0024 become material for the next generation, not only for search.
- Provenance does not change. The prompt that was sent is recorded in the run as before (ADR-0003).
