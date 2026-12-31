# ADR-0062: SVG output (GPT Image 2.6)

**Status:** Proposed
**Date:** 2026-11-05

On 2026-11-05, the user decided to support SVG output from GPT Image 2.6 (#233 stage 4). It suits small, simple artwork such as icons and logos. The API returns documents without scripts, so the user agreed that scripts may be removed.

## Context

- GPT Image 2.6 (Sunburst / Flare) accepts `output_format: "svg"` for Generate. The API first draws a reference image, and a separate text model (the author) looks at it and writes the SVG. 2.5 returns 400. Edit can neither output SVG nor take it as input.
- The following was confirmed with the real API (`quality=low`) on 2026-11-05.
  - On this account, the author model had to be specified with `svg.model` (without it, 400 `SVG generation requires 'svg.model'`). According to the SDK's description, accounts that can choose the author (SVG model selection) send `svg.model`, and accounts that cannot do not send `svg`. It accepts text models such as the gpt-6 and gpt-5.6 families. A model that does not exist returns 404.
  - `svg.reasoning.effort` ranges from none to max. The accepted values depend on the author model (minimal to high for gpt-5-mini, none to xhigh for gpt-5.5).
  - `n` can only be 1 (2 returns 400). Streaming, partial images, `output_compression`, and `prompt_rewriter` are not available.
  - `data[0].b64_json` in the response is UTF-8 XML. A 1024x1024 coffee cup icon was 1.5KB and used only `path`, `g`, `ellipse`, `title`, and `desc`, with no scripts or external references. `width` / `height` match `size`. The background is transparent.
  - The cost is the part for the reference image (`usage`; 824 tokens at low on 2.6) plus the part for the author's tokens (`svg_usage`; with gpt-5.6-luna, 1,556 input and 931 output, of which 170 were reasoning).
- GAKEI currently limits originals to images that Pillow can open (ingestion, derived images, focal points, embeddings, automatic tags). Derived images are WebP. Images are served from the same origin (ADR-0004). SVG is a format that can hold scripts and external references, so serving it as is from the same origin could open a way for something to run in the browser of whoever opens it.

## Decision

1. **Fields.** Add SVG to "File format" for Generate on 2.6. Only when SVG is selected, show "SVG reasoning" (`svg_effort`; none to max, the author model's default when unset), and hide the count, partial images, and compression level (`conditional_params`).
2. **Author model.** An admin sets it by entering a model name on the OpenAI page of the admin settings (`generation.svg_author_model`; it does not appear in the form). New models keep appearing (the gpt-6 family is already out as of 2026-11-05), so it is not a fixed list of choices. When unset, the built-in default (`gpt-5.6-luna`) is used. (This matches the other features that use an LLM, and was aligned at the user's instruction on 2026-11-05. Reviewing the defaults and bringing the model name settings together is #238.)
3. **Sending.** When a Run is finalized, the model from the settings goes into `run.params` as `svg_model` (recorded as a sent value). The provider builds the API's `svg: {model, reasoning: {effort}}` from `svg_model` / `svg_effort`. (This is an exception to "the values as sent" in ADR-0003. The content is the same.)
4. **Original.** SVG becomes an original only for generated results. SVG uploads are not accepted.
   - It is sanitized on ingestion. Only allowed elements (shapes, text, gradients, patterns, clips, masks, filters, `style`) and attributes are kept. All other elements, such as `script`, `foreignObject`, `image`, `a`, and animations, are removed together with their children. `on*` attributes, `href` that points outside the document, and CSS with external references (`url(` whose target is not a `#`, and `@import`) are removed too. Documents with a DTD (entity definitions) and documents not in the SVG namespace are rejected. The stored original is the document after sanitizing, and the sha256 is taken from that.
   - The size is taken from the document's `width` / `height` (px) or `viewBox`. If neither can be read, it is 1024×1024.
5. **Derived images and processing that reads pixels.** Render the SVG to a transparent image with resvg (MIT), and make the WebP derived images from that (up to 2048 on the long edge; small SVGs are not enlarged). Processing that reads pixels, such as focal points, embeddings, and automatic tags, uses the derived images as before, or an image rendered the same way. Add `resvg-py` to the dependencies (it is listed in the notices of ADR-0021).
6. **Cost.** Show no estimated cost, and show the reason instead (the author's tokens are not known until it writes). The cost after execution adds the author's part from `usage.svg_usage` (at the author model's prices; GAKEI has those of the gpt-6 and gpt-5.6 families) to the image part of `usage`. If the author's prices are not known, no total is shown.
7. **Display and serving.**
   - Only for SVG, the viewer shows the original from the start (it stays sharp when zoomed in). Lists use derived images.
   - Responses with the original carry `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox` and `X-Content-Type-Options: nosniff`. On top of sanitizing, this makes sure nothing runs even if the file is opened directly.
   - The file name extension for downloads is `.svg`.
8. **Not usable as input.** SVG cannot be an input to a Run, including reference images (Edit in the API does not accept it). The server rejects it with 422, the form stops it before sending, and "Use as input" is disabled (the same as GIF; ADR-0061 section 6).
9. **Lineage ZIP.** Export and import handle SVG. Import applies the same sanitizing (sanitizing a sanitized document again changes nothing, so the sha256 stays the same).

## Options Considered

### Choosing the author model

> Note, 2026-11-06 (ADR-0063): when unset, the author is now the model name in the external set of the default targets (when its connection is the built-in "OpenAI settings"; otherwise `gpt-6-luna`).

| Option | Assessment |
|---|---|
| A: Enter a name in the admin settings; when unset, use the built-in default (chosen) | Can follow new models right away. An organization can settle on one. The cost cannot be shown for models whose prices are not known. At first, leaving it unset meant leaving the choice to the API (not sending `svg`), but accounts that must specify the author got 400, so it was given a default like the other features |
| B: Choose from fixed options in the form | The cost can be shown, but the options become outdated (at first there were three GPT-5.6 models, but the gpt-6 family was already out) |
| C: Fix one model | Simple, but has to be rebuilt every time the models change |

### Sanitizing

| Option | Assessment |
|---|---|
| A: Keep only allowed elements and attributes (chosen) | The API outputs only static shapes, so nothing is lost. Unknown elements are not kept |
| B: Remove only dangerous things (a deny list) | Anything missing from the list becomes a hole |
| C: Do not sanitize; protect only with response headers | Gives no protection once the file is downloaded or opened in another tool |

### Making the derived images

| Option | Assessment |
|---|---|
| A: Render with resvg (chosen) | Written in Rust, with prebuilt wheels for Windows, Linux (arm64 / x86_64), and macOS. Does not run scripts |
| B: CairoSVG | Needs the Cairo library, which is hard to install on Windows |
| C: Make no derived images and show the original SVG everywhere | Focal points, embeddings, and automatic tags cannot read pixels. Lists would render many large SVGs |

## Trade-off Analysis

The sanitized document becomes the original, so the exact bytes the API returned are not kept. The API's output was written using only allowed elements, so in practice the content is likely to be the same, and safety was put ahead of keeping the bytes. The cost of the author's tokens cannot be shown in advance, but it can be checked in the record after execution.

## Consequences

- SVG is added to the original formats. Code that opens images with Pillow goes through `derivatives.open_raster`.
- `resvg-py` (MIT) is added to the dependencies. Its metadata does not state a license, so the third-party license notices show the type confirmed from the bundled LICENSE.
- Add a note to the non-goal "advanced image editing" in ADR-0001 that SVG paths and colors are not edited. Add a note about SVG originals to ADR-0004.

## Action Items

1. [x] Fields, sending, sanitizing, derived images, cost, response headers, and rejection as input
2. [x] Handle SVG in the lineage ZIP
3. [ ] With the real API (`quality=low`, author gpt-6-luna), generate from the UI and check display and download
