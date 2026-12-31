# ADR-0010: Sketch input (equivalent to "Sketch" in GPT Image 2.5)

**Status:** Proposed
**Date:** 2026-09-23

## Context

"Sketch", the headline feature of ChatGPT Images 2.5, is a **UI feature of the ChatGPT app**: typing `@Sketch` in a ChatGPT chat opens a canvas, and an image is generated with the drawn rough as a reference. The API has neither a parameter nor an input type dedicated to Sketch (confirmed in the official announcement and the notice in the developer community, 2026-09-23).

On the API side, passing a drawing to the Edits endpoint as an input image is itself the equivalent of Sketch. OpenAI's prompting guide (https://developers.openai.com/api/docs/guides/image-prompting) also has an example, "Turn a drawing into a realistic image" (Sketch-to-render), that passes a rough as the input image with a prompt to the following effect.

> Turn this drawing into a photorealistic image. Preserve the exact layout, proportions, and perspective. Choose realistic materials and lighting consistent with the sketch intent. Do not add new elements or text.

So this app can provide Sketch by providing "a place to draw". The same construction as the mask editor (ADR-0001 goal 1, Canvas + Pointer Events) is enough.

## Decision

- A **sketch editor** can be opened from the input area. Draw on a blank canvas (the same dimensions as the output size), or draw on top of an existing input image (drawing over).
- The result is one PNG that combines the base and the lines, saved as an Asset with `kind = sketch` (`POST /api/assets`). After saving, it is treated as a normal input image and passed to the Edit API in `image[]`. For the record, the `run_input` role `image` is enough, so no new role is created.
- A blank sketch is added at the end of the input images. Drawing over an image replaces it at the same position (the original image stays in the stock).
- A sketch drawn over an image records the id of its base Asset in `asset.source_asset_id` (an optional field of `POST /api/assets`, accepted only when `kind = sketch`; append-only). The lineage graph follows base → sketch → the Runs that used that sketch as input. Without this, the replacement would break the lineage (added 2026-09-23; discovered in actual use). For a blank sketch it is null.
- The tools are minimal: pen (6 fixed colors, 3 widths), eraser, undo, clear all, line layer visibility on/off (for comparing with the base), save, and cancel. There are no explanatory labels; icons and tooltips are used (ADR-0009).
- OpenAI's recommended prompt (quoted above) can optionally be inserted into the prompt field when saving.
- **Editing an unused sketch again (added 2026-09-25).** A sketch placed in the inputs can be reopened for editing with its lines still erasable, as long as it is not yet the input of any Run. Saving keeps it as one node in the lineage and does not add more.
  - Saving uses the optional field `replaces_asset_id` of `POST /api/assets` (only when kind=sketch; it cannot be specified together with `source_asset_id`). If the sketch being replaced is unused (no row in `run_input`), the new sketch inherits its `source_asset_id`, and the replaced sketch is soft-deleted in the same transaction. If the sketch being replaced has been used, it is part of the record and stays, and `source_asset_id` points to it (the same chain as the existing drawing over). Originals remain immutable (ADR-0004), and the only UPDATE to a row is `deleted_at`.
  - The lineage graph does not follow `sketch_source` edges to sketches that are soft-deleted and not the input of any Run (so that drafts removed by replacement do not appear).
  - The line layer is not saved on the server; it is kept in the browser's IndexedDB with the sketch's Asset id as the key. The undo history is not saved. When there is no line layer (another browser, or after clearing), a blank sketch loads the combined image into the line layer (the base is white, so the result is the same). A sketch drawn over an image uses the combined image as the base and drawing continues on it. In both cases, saving is a replacement.
  - `used_as_input` (whether any Run used the Asset as input) is added to `AssetDetail`. The frontend fetches this value again when opening the editor and decides whether to resume editing or to draw over as before.
  - The line layer may be saved to the cache only when the "base of the canvas" at the time of saving (null for blank, or the id of the existing Asset) matches the `source_asset_id` of the Asset in the save response (a later correction to the 2026-09-25 addition). They do not match when "a sketch drawn over an image with no cached line layer" was resumed with its lines burned in: the base is then the combined image itself, not the original image. If only the lines just drawn were saved under the new id, the next time it was opened it would show only the original image + those lines, and all earlier lines would be lost. If they do not match, nothing is cached, and the combined image is opened as the base next time too (the lines are burned in but not lost).
  - Editing a mask again uses the same mechanism (`replaces_asset_id`, kind=mask). Masks do not have `source_asset_id`, so it always stays null. If the mask being replaced is unused, it is soft-deleted; if it has been used, it stays (there is no chain as with sketches).
- The `kind` column of Asset is a string, so adding a `kind` needs no migration. "Sketch" is added to the stock filter. (Added 2026-10-04: by default, sketches and masks do not appear in the stock. Whether they appear is chosen in the "Display" settings; ADR-0035.) Adding the `source_asset_id` column needs a migration (only adding a nullable column).
- **Sending lines as markup (added 2026-11-05).** Edit in GPT Image 2.5 / 2.6 accepts a transparent PNG (`markup`) overlaid on the first input. The usage recommended by the Image API guide is to send the original image unchanged as the first input, send the drawn marks as a separate transparent layer, and write in the prompt what to change and what to keep (do not burn the marks into the original image). GAKEI follows this.
  - With a model that accepts markup (`supports_markup` in the edit part of capabilities), drawing on the first image does not combine the base. Only the lines are saved, as a transparent PNG the same size as the first image (its size after correcting the orientation), with `kind = sketch` (`source_asset_id` is the first image). In the inputs it is placed, like a mask, as a role `markup` (position 0) attached to the first image. Operations that change the first image (reordering, deleting, replacing) remove it. If there are already lines, they are loaded into the line layer to continue drawing (if unused, they are replaced with `replaces_asset_id`). Blank sketches and drawing over the second and later images still produce one combined image, as before.
  - When a Run is created with a model that does not accept markup (older models) or with a mask (the API does not accept markup and a mask at the same time), a sketch with the lines burned into the first image is made (`kind = sketch`, `source_asset_id` is the first image), and it replaces the first image so that one image is sent. `run_input` keeps what was actually sent (the burned-in sketch).
  - In a Run that sends lines as markup, region boxes (ADR-0053) use "image and text", because two markups cannot be sent.
  - For markup, the recommended prompt that can be inserted is a text that follows the guide's usage (what to change where the marks are, and keeping everything else).

### Not built

Shape tools, text input, layers, free choice of colors, moving and transforming images (moving, rotating, and scaling several images is built as "Arrange", separate from sketches; 2026-10-15, ADR-0050), and editing a sketch again after it has been used in a Run (a used sketch is part of the record, so to redraw it, draw over it to make a new sketch; an unused sketch can be resumed as described in the addition above).

## Options Considered

| Option | Evaluation |
|---|---|
| A: Build a sketch editor and pass the result as an input image (adopted) | The API has no dedicated feature, so this is what Sketch actually is. The construction of the mask editor can be reused, and the provenance model needs no change |
| B: Have users upload images drawn elsewhere | Already possible (upload, drop, paste). But it breaks the flow of "draw and try on the spot" |
| C: General image editing (layers, shapes, text) | A non-goal of ADR-0001. The scope would grow |

## Consequences

- The note on the non-goal "advanced image editing" in ADR-0001 is changed to "only simple brushes for masks and sketches are built".
- `AssetKind` gains `sketch`. The same applies to the main track (Azure).
- Input tokens for sketches are treated the same as for other input images (included in the estimated cost of ADR-0009).

## Action Items

1. [ ] Amend the non-goal row in ADR-0001
2. [ ] Add `kind = sketch` to the backend
3. [ ] Build the sketch editor and wire it to the input area
4. [ ] Check once with the real API (quality=low) that the layout of a rough is reflected
