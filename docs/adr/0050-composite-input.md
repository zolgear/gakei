# ADR-0050: Arranging input images (move, rotate, and scale several images into one input)

**Status:** Proposed
**Date:** 2026-10-15

On 2026-10-15, the user gave the following directions.

- Build an editing screen where input images can be rotated and scaled. Several Assets can be arranged into one source.
- The purpose is not to pass character art or objects merely as reference images, but to mock up their approximate coordinates and combination first, and then have Edit combine and finish them.
- It is used, for example, to place a front-facing picture at the desired angle and have the result generated that way.
- Additional direction on the same day: when resizing, also allow a trapezoid (a distortion made by moving the four corners).
- Amended direction on the same day (after v0.8.1): the corner distortion should not be a projective transform, which adds depth, but a simple distortion that stays a flat 2D surface. The projective distortion is not kept.

On the same day, the user approved this ADR.

## Context

- Edit can currently take several input images as "references", but where, at what size, and in what direction to place them can only be conveyed in the words of the prompt. Passing one mocked-up image conveys the composition directly.
- Sketches (ADR-0010) only draw lines on one base image, and moving and transforming images is listed under "Not built". ADR-0001 makes "advanced image editing (layers and so on)" a non-goal.
- A sketch drawn over an image points to its single base Asset with `asset.source_asset_id` (ADR-0003 item 6). An arrangement has several source images, so this column cannot represent it.

## Decision

### 1. Scope (what it can do)

The screen is named "配置" in Japanese and "Arrange" in English. It is one of the tools for making input images, alongside Sketch.

- **Canvas:** choose the size (the default is the size of the first input or the size selected in the generation form; other sizes can also be chosen). The background is white or transparent.
- **Adding source images (layers):** images in the Edit inputs and images chosen from the stock. Up to 16 (the same as OpenAI's input limit).
- **Operations on each source image:**
  - Move (drag)
  - Scale (corner handles; keeps the aspect ratio)
  - Distort the corners (switching to "Distort" lets each corner handle move on its own. The image becomes a shape with its corners pulled while staying a flat surface, such as a trapezoid or a parallelogram. No depth is added. Handles stop moving before the shape becomes concave or twisted)
  - Rotate (rotation handle; 15° steps while holding Shift)
  - Flip horizontally and vertically
  - Stacking order (bring forward, send backward), duplicate, remove
  - The position, scale, and angle of the selected source image can also be entered as numbers
- **Overall:** undo and redo, fit to canvas, center.
- **Narrow widths (ADR-0009):** moving by touch, scaling and rotating with two fingers, and operating the handles must work.
- **It does not change the viewing angle (3D).** It goes only as far as rotation within the picture plane and corner distortion (which stays a flat surface). A change of angle such as turning a front-facing picture sideways is described in the Edit prompt, with the mocked-up placement as a cue. The docs will include example prompts.
- **Drawing:** a source image is represented by its four corner points and drawn with a bilinear mapping. The horizontal and vertical proportions of a position in the image are applied directly along the edges that connect the corners, so the spacing of the picture is even along every edge (unlike a projective transform, the picture is not compressed toward the shorter edge and gains no depth). For a parallelogram it is the same as an affine transform. Canvas 2D cannot draw this mapping, so both the display and the export are drawn with WebGL, which solves the inverse mapping for each pixel (the same drawing code is used so that the screen and the saved result match).
- **Amended drawing method (2026-10-15):** at first it was drawn with a projective transform, but a trapezoid then gained depth like a board seen at an angle, which did not match the feel of a mock-up, so it was changed to bilinear. The version of the recipe's method goes up to 2 (version 1 was drawn with a projective transform; the format of the corner coordinates is the same). When a version 1 recipe is opened for editing again, it is redrawn with bilinear.

### 2. Not built

Cutting out (trimming) source images, background removal, bending distortions (mesh, warp), opacity and filters, text and shapes, and drawing (to add drawing, sketch over the finished arrangement). If any becomes necessary, this ADR is amended before adding it.

### 3. Saving

- The export is done in the browser (the same as sketches). The source images are drawn on a canvas, made into one PNG, and sent to `POST /api/assets` with `kind = composite`. The same request sends the record of the arrangement (the recipe) as JSON.
- **Recipe:** the canvas size and background; for each source image, the Asset id, the coordinates of its four corners on the canvas (the results of moving, scaling, rotating, and distorting are combined into these 4 points), flips, and stacking order; and the version of the method. The server does not redraw the image (only the browser draws; the recipe is a record of "what was placed and how", not proof of the pixels).
- Two new tables are created. Both are append-only (ADR-0003 item 1).
  - `asset_composition`: `asset_id` (primary key), `recipe` (JSON), `created_at`.
  - `asset_composition_source`: `asset_id`, `position`, `source_asset_id`. An index for tracing the lineage. `position` is not the stacking order but the order in which the source images were added (0 is the primary source image; section 4).
- **Server validation:** each source Asset must be in the visible scope (ADR-0025; the user's own), not soft-deleted, and not a `mask`. There must be 1 to 16 source images. The limits on image format and size are the same as for sketches.
- **Editing again:** opening an arrangement loads the source images from the recipe so that editing can continue. Saving creates a new Asset. If the original arrangement is not yet the input of any Run, it is replaced, the same as sketches (the original is soft-deleted; `replaces_asset_id`). If it has been used, it stays (as a record). When a source image cannot be read because it was soft-deleted, the arrangement opens without that image, and this is indicated.

### 4. Lineage (adds item 10 to ADR-0003)

- An arrangement points to its source Assets with `asset_composition_source`. The lineage graph draws edges from the source images to the arrangement (`composite_source`). There is no Run in between.
- **Primary source image:** the first in the order in which they were added (`position = 0`). The lineage tree (ADR-0003 item 5) follows only this edge as the primary parent, and the other source images are drawn as "references", the same as the reference inputs of an Edit. They can be swapped by choosing "Make primary" in the editor (only before saving).
- The edges are also included in lineage ZIPs (ADR-0037), share links (ADR-0029), the embedding in downloaded PNGs (ADR-0014), and the Mermaid export, in the same way as `sketch_source` for sketches drawn over an image.

### 5. Connection to the generation form

- "Arrange" goes in the input row (where the sketch and mask buttons are). Opening it starts with all the current input images laid out as source images (side by side and fitted onto the canvas so that they do not overlap).
- Saving puts the arrangement first among the inputs (the primary input). By default, the original images used as sources stay in the inputs as references (because images shrunk in the arrangement alone do not convey the details). When saving, "Remove the original images from the inputs" can be chosen. For providers that take only one input (SD WebUI, ComfyUI), only the arrangement is kept.
- Added 2026-10-15 (at the user's direction): "Open in Arrange" was removed from the stock and the viewer, because an entry to arranging outside the studio is unnatural. Arranging opens only from the input row of the generation form (images in the stock or the viewer are first added to the inputs with "Use as input").
- Amended 2026-10-24 (after the user's report and a review of the design): arranging is for combining source images into one picture and using that as the input. Saving leaves only the one arrangement as the input image (the original images used as sources do not stay, whether they were already in the inputs or were added while arranging). "By default ... stay in the inputs as references" and "Remove the original images from the inputs" above, and the special treatment of providers with one input, are dropped. Using boxes and input images separately as inputs is the role of regions (ADR-0053). If the inputs include an arrangement (one with a recipe) when "Arrange" in the input row is pressed, it does not start a new one but reopens that arrangement for editing again (if there are several, the one closest to the first; saving follows the rules for editing again in section 3). When starting a new one, arrangements are not put among the source images either (to prevent arrangements from nesting inside arrangements and the source images from splitting up).
- Added 2026-10-24 (at the user's direction): it can be used together with regions (ADR-0053). The arranging screen overlays the current boxes as outlines with numbers (they are not drawn in the export), and the boxes are not removed when saving an arrangement replaces the first image (ADR-0053 section 1).
- Added 2026-10-24 (at the user's direction): an arrangement is a rough layout for the single output picture, so the canvas size follows the output size in the generation form (when the size is `auto`, it works as before).
  - When the output size changes, the arrangement that is the first input (one with a recipe) is redrawn at the new size and replaces the first input (if the original has not been used in a Run, it is replaced; the same as editing again in section 3). When it is reopened, the canvas also starts at the current output size.
  - How source images are placed when the size changes: the size (px) of a source image is scaled by the smaller of the horizontal and vertical ratios, and its center keeps the same proportional position on the canvas. Corner distortion, rotation, and flips stay as they are. Region boxes are proportions, so they follow in the same way.

### 6. Treatment in other features

- **Stock (ADR-0035):** not shown by default, the same as sketches and masks. It is added to what the setting "Show sketches and masks in Stock" covers, and the wording is changed to "sketches, masks, and arrangements".
- **Rating (ADR-0049):** judged on every import (the same as sketches). The ratings of the source images are not inherited (the combined result is judged).
- **Embeddings (ADR-0033), titles and tags (ADR-0024):** treated the same as sketches.
- **MCP and the assistant:** no tool for making arrangements (they cannot draw images). `kind = composite` appears in the Asset information.
- **ADR-0001:** the note on the non-goal "advanced image editing" is changed to "only simple brushes for masks and sketches, and arranging input images (move, rotate, scale, flip), are built". A note pointing to this ADR is added to "moving and transforming images" under "Not built" in ADR-0010.

## Options Considered

| Option | Decision |
|---|---|
| A: Draw in the browser, send a PNG, and also record the recipe | Adopted. Built the same way as sketches. Adds no drawing process to the server |
| B: Send only the recipe and draw on the server (Pillow) | Highly reproducible, but the work of making the browser's look and the server's result match is duplicated. The browser also draws for the preview, so it would end up being built twice |
| C: Add layers and transforms to the sketch editor | Sketches assume one base image, and this would also get tangled with the storage of lines (IndexedDB). Separate screens and records are simpler |
| D: Point to only one source image with `source_asset_id` | Cannot represent several source images, and they would disappear from the lineage |
| E: Change the viewing angle (3D rotation) | Cannot be built because the three-dimensional shape is unknown. Left to the image generation model |
| F: Approximate the corner distortion by splitting into triangles in canvas 2D | Adds no dependency, but produces seams and distortion. Drawing accurately with WebGL is adopted |
| G: Draw the corner distortion with a projective transform | Adopted at first, then changed. The surface looks as if seen at an angle, and the picture is compressed toward the shorter edge. Bilinear is more intuitive for a flat mock-up. Keeping projective as a separate mode is also not done, because it adds more to build |

## Trade-off Analysis

- Making the mock-up one image conveys the composition clearly, but the details of shrunken source images become coarse. The default of keeping the original images as references makes up for this (the number of inputs and the cost go up).
- The recipe is recorded, but the saved PNG is the authoritative version of the pixels. It is not guaranteed that the same image can be made from the recipe (there are no differences due to fonts or browser rendering, but the version of the method can change the result).

## Consequences

- There is one more kind of Asset (`composite`; the column is a string, so the migration only adds tables). Places that enumerate the kinds (schemas, stock filters, lineage nodes, import and export) are updated.
- Even if the source images are soft-deleted, the arrangement and the recipe stay (as a record).
- The lineage gains "edges with several parents and no Run in between".
- This is the first editor that uses WebGL (the 3D view of the map is separate). In browsers where WebGL is not available, arranging cannot be opened (and this is indicated).

## Action Items

1. [ ] Migration (`asset_composition`, `asset_composition_source`), `kind = composite` and recipe validation in `POST /api/assets`, replacement.
2. [ ] `composite_source` in the lineage (graph, tree, sharing, ZIP, embedding, Mermaid).
3. [ ] Frontend: the arranging editor (canvas, handles, touch, number input, undo) and export.
4. [ ] The entry from the generation form, and the order of the inputs after saving.
5. [ ] The stock display setting, and the treatment of ratings, embeddings, and titles.
6. [ ] docs (`docs/composite-input.md`, including example prompts), additions to ADR-0001, 0003, and 0010, README.
