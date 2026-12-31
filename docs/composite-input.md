# Arranging input images

English | [日本語](composite-input.ja.md)

Place several images on one canvas, then move, scale, rotate, distort by the corners, and flip them to make a single input image (ADR-0050). Instead of just passing character art or props as reference images, you mock up their approximate position, size, and combination first, then let an edit blend and finish them.

The editor draws with WebGL2. It cannot be opened in a browser without WebGL2 (a message says so).

## Opening the editor

Open it from the generation form: press "Arrange" in the row of input images (next to "Add" and "Sketch"). All current input images become source images, and the editor starts with them fitted onto the canvas without overlapping. You can also open it with no input images and choose some with "Add source images".

If the inputs already include an arrangement, "Arrange" does not start a new one. It reopens that arrangement as it was when you saved it (see [Editing an arrangement again](#editing-an-arrangement-again); if there are several, the one closest to the first input is opened). An arrangement never becomes a source image nested inside another one.

If there are region boxes (docs/regions.md), they are overlaid on the canvas with outlines and numbers. They are a guide for placing source images on the boxes and are not included in the saved image. You can hide them with a toolbar button. Edit the boxes under "Regions" in the generation form.

To arrange an image from the stock or the viewer, first add it to the inputs with "Use as input", then open the editor.

## Canvas

- **Size:** An arrangement is a rough layout for the output picture, so the canvas starts at the output size in the generation form (also when you reopen an arrangement). If the output size is not fixed, for example when it is auto, a reopened arrangement uses its saved size, and a new one uses the size of the first image (or 1024×1024 if there is none). You can also choose from common sizes or a custom size (64 to 3840 px). When you change the size, each source image is scaled by the smaller of the horizontal and vertical ratios, and its center moves so that it keeps the same relative position on the canvas (corner distortion, rotation, and flips stay as they are).
- **When you change the output size:** If the first input is an arrangement, GAKEI redraws it at the new size and replaces the first input, without opening the editor (the tile says so while it is redrawing). It is saved as described in [Editing an arrangement again](#editing-an-arrangement-again): if the original arrangement has not been used in a run yet, it is replaced. Region boxes are stored as proportions, so they follow along. If the redraw fails, the original stays and a message says so. An arrangement with source images that cannot be read is not redrawn. If you chose a size different from the output size in the editor and saved it, it stays that way until you change the output size again.
- **Background:** White or transparent. With transparent, areas without source images become transparent in the PNG.
- Anything outside the canvas is dimmed and is not included in the saved image.

## Working with source images

| Action | How |
|---|---|
| Select | Press a source image. You can also choose from the "Source images" list on the right |
| Move | Drag, or use the arrow keys to move 1 px at a time (10 px with Shift) |
| Scale | Drag a corner handle (keeps the aspect ratio; the center does not move) |
| Rotate | Drag the circle at the top. Hold Shift for 15° steps |
| Two fingers | Pinch to scale the selected source image while rotating and moving it |
| Enter numbers | Center X and Y, scale (% of the original size), and angle under "Selected image" |
| Flip | Flip horizontally, flip vertically |
| Stacking order | Bring forward, send backward |
| Duplicate and remove | Duplicate a source image, or remove it (the Delete key also removes it) |
| Fit to canvas, center on canvas | Fit the selected source image to the whole canvas, or put it at the center |
| Undo and redo | Use the buttons, or Ctrl+Z / Shift+Ctrl+Z (Cmd on a Mac) |

You can use up to 16 source images. Masks cannot be source images.

### Distort (corners)

Switch to "Distort" in the toolbar to move each corner handle on its own. The image stays a flat surface while you pull its corners into a trapezoid, a parallelogram, and so on. This adds no depth: the picture does not get compressed toward the shorter side, as it would on a board seen at an angle, and its spacing stays even along every edge. Handles stop just before the shape would become concave or twisted. The whole quadrilateral is drawn with a single mapping (bilinear), so a distorted source image has no seams.

You can also open arrangements saved in earlier versions (which drew corner distortion with a projective transform) with "Edit arrangement". They are redrawn with the current method when opened.

### Primary source image

One of the source images is the "Primary" one, and the lineage shows it as the arrangement's primary parent (the others are shown as references). By default it is the first one you added. Use "Make primary" to change it.

## Saving and the inputs

When you save, GAKEI stores the PNG drawn in the browser and a record of the arrangement (the recipe), and the arrangement becomes the only input image. The point of arranging is to combine the source images into one picture and use that as the input.

- The original images used as sources do not stay in the inputs, even if they were there before. Source images you added in the editor are not added to the inputs either. They stay in the arrangement's record, so you can continue editing at any time with "Edit arrangement".
- If you want to pass the input images and the boxes separately, use regions (docs/regions.md). If the arrangement is the first input, you can draw boxes on it.
- The first image changes, so the mask is removed. Draw it again if you need it. Region boxes are not removed; they move onto the arrangement.

## Editing an arrangement again

An arrangement in the inputs has an "Edit arrangement" button. Press it to continue from the arrangement as you saved it.

- If no run has used the original arrangement as input yet, the new one replaces it (no node is added to the lineage).
- If a run has already used it, the original arrangement stays as a record, and the new one is created separately.
- Deleted source images cannot be read, so the editor opens without them and says so.

## Lineage

In the lineage graph, edges go from the source images to the arrangement (with no run in between). The primary source image has a solid line, and the others have dashed lines (references). Arrangements are also included in lineage ZIPs, share links, and the lineage embedded in downloaded PNGs.

## Stock

Like sketches and masks, arrangements are not shown in the stock by default. If you turn on "Show sketches, masks, arrangements, and regions in Stock" under Settings > Display, "Arrangement" appears among the stock's image types.

## What it cannot do

- **It cannot change the viewing angle (3D).** It only rotates within the picture plane and distorts by the corners. To turn a front-facing figure sideways, for example, use the layout as a hint and describe the direction or angle in words in the edit prompt.
- There is no cutting out of source images, background removal, bending, opacity, filters, text, or shapes. To draw on top, use "Draw on this image" (a sketch) on the arrangement.
- The saved PNG is the authoritative result. The recipe records what was placed and how; it does not guarantee that the same pixels can be recreated from it.

## Example prompts

These examples are for sending an edit with the arrangement as the first image and the original images kept as references.

- "The first image is a rough composition. Keep the position, size, and overlap of the people and props exactly as shown, use the second and later images as a guide to how they look, and finish it as one natural picture. Do not leave any seams or white background."
- "Redraw the person on the left at an angle, with the body turned slightly to the right. Keep the position and size as in the first image, and keep the face and clothing design as in the reference images."
- "The box in the foreground is placed as a trapezoid with a shorter top edge. Draw it in perspective, as a box sitting on the floor and extending away from the viewer."
- "Fill the transparent part of the background with a city street in the evening. Do not change the layout of the foreground."
