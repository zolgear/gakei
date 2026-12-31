# Region instructions

English | [日本語](regions.ja.md)

Draw boxes on the first input image (the primary input), give each box a name or say what to do there, and pass them to Edit (ADR-0053). When you generate without input images, you can draw boxes on a blank canvas of the output size instead. For OpenAI, GAKEI turns them into a layout sketch on a blank canvas and sends it through Edit ([Generating without input images](#generating-without-input-images-openai)). For ComfyUI, it inserts them into the workflow ([ComfyUI](#comfyui)). You can give a separate instruction for each place, such as "make the inside of this box a red hat", "add a sign here that says OPEN", or "move this plate to the lower right".

A box is a guide to place and size. It is not an exact boundary like a mask. To define a shape precisely, use a mask or a sketch.

## Open the editor

When you add one or more input images to the generation form, a "Regions" button appears on the chip of the first image (on its tile in the sidebar layout). Press it to open the editor.

- It appears only for models that accept boxes: OpenAI (and `FAKE_PROVIDER=1` for testing), and ComfyUI workflows that have a place to insert boxes ([ComfyUI](#comfyui)). It does not appear for SD WebUI.
- When there is no input image (OpenAI, and ComfyUI workflows that have a place to insert boxes), "Regions" appears next to "Sketch" in the input image area. Press it to draw on a blank canvas.
- Once you add boxes, the first image shows their count, such as "Regions 3". Press it to continue editing, or press the "×" next to it to remove them.

### Choose the base

When there are input images, you can choose the base to draw boxes on with "First image / Blank" at the top of the editor.

- **First image:** Draw on top of the first image (default). Use this to say which parts of the first image to change.
- **Blank:** Draw on a blank canvas of the output size. Use this when the input images are only references and the boxes alone define the composition. The boxes are not overlaid on the first image, and the input row shows a preview of the blank layout sketch ("Regions 3" does not appear on the first image). The only kinds you can choose are "Change" and "Add".

When you switch, the boxes move to the other base at the same relative positions. If there are boxes of a kind that cannot be used on a blank canvas (Keep as is, Remove, Move), GAKEI does not switch and tells you so. Adding or removing input images does not change the base (except that boxes on the first image move to a blank canvas if you remove the first image and no image is left).

Example: Add an image of a character as input, set the base to "Blank", and draw a box at the lower left. As the box's reference image, choose the character image (the one in the inputs), and write "this person is sitting" as the instruction. Draw another box at the upper right and call it "window". When you send it, the blank layout sketch is added after the character image, and text is added after the prompt saying "image 2 is a layout sketch; use the other images as references" and "for Box 1, use image 1 as a reference".

## See the regions while you write the prompt

When the first image has boxes or detected candidates, "Regions and detected candidates" appears right above the prompt field. It shows a small preview of the first image with the boxes (numbers and colors) and detected candidates (dashed lines and names) on top, along with chips for the names.

- Press a chip to insert its text at the cursor position in the prompt (with a space before it if the preceding character is not a space). If the cursor position is unknown, the text goes at the end. In tag input, it is added as a tag at the end.
- Use chips such as "Box 1" to write a box number. The text that is sent refers to boxes the same way ("Box 1"). For a box with a name, the chip includes the name, as in "Box 1 bag on the left".
- Chips for detected candidates (dashed) have a dashed border and faint text. **Dashed candidates are not sent.** Pressing a candidate chip inserts its name into the prompt and also turns the candidate into a named box (kind "Change", no instruction). After that, the chip changes to "Box n name", and pressing it again does not add another box. Only candidates you turn into boxes, by pressing a chip or in the "Regions" screen, are sent as the image with boxes and the text.
- Hover over a chip (or touch it on a phone) to highlight the matching box or candidate.
- Press the preview to view it larger.
- Press the heading to collapse the section. The eye button on the chip or tile of the first image also shows and hides it. Each browser remembers whether it is open.
- The detection shown is the one selected in the "Regions" screen (the newest one if none is selected).

## Draw boxes

| Action | How |
|---|---|
| Draw | Drag on an empty part of the image (you can also draw inside a box that is not selected) |
| Select | Press the border or number of a box. You can also select it from the cards below (on the right on wide screens) |
| Move | Drag inside the selected box. The arrow keys also move it a little at a time (hold Shift for larger steps) |
| Resize | Drag the handles on the corners and sides of the selected box |
| Remove | The trash icon on the card, the trash icon on the toolbar, or the Delete key |
| Change the number | The up and down arrows on the card |
| Undo and redo | The buttons, or Ctrl+Z / Shift+Ctrl+Z (Cmd on a Mac) |
| Zoom | Zoom in, zoom out, and fit to view on the toolbar. When zoomed in, switch to "Pan" to move the view by dragging |

You can have up to 16 boxes. Boxes are stored as fractions of the image, so they do not shift when you zoom. On a touch screen, you can draw and move them with your finger.

Each box has a number and a color. The colors go in number order: red, blue, green, yellow, magenta, cyan, orange, and purple, repeating from the 9th box. They are the same colors that are drawn on the image that is sent.

## Cards

Each box has a card.

- **Name (optional):** What the box contains (such as "the white cuff on the right hand"). A box made from a detected candidate gets the candidate's name (you can edit it). The name also appears next to the box on the image.
- **Kind:** Change (default; on a blank canvas, Add is the default) / Add / Keep as is / Remove / Move.
- **Instruction (optional):** What to do in that box.
- **Text to draw:** Text to be drawn, such as on a sign. It is passed exactly as written, separately from the instruction.
- **Reference image:** An image to use for that box. Choose it from the input images or the stock. If you choose an image that is not among the inputs, it is added after them when you send.

The definition of a box (position and name) and its instruction are treated separately. You can save and send a box without an instruction.

- A "Change" or "Add" box with no instruction, no text to draw, and no reference image becomes a **marker**. The text that is sent gives only its place and name ("Box 1 (red, the white cuff on the right hand): The area at x 10–30%, y 20–40% of the image."). Refer to it from the main prompt by number or name, as in "make the cuff in Box 1 gold" or "remove the white cuff".
- "Keep as is", "Remove", and "Move" are sent according to their kind even without an instruction.
- Saving is blocked only when a box has an invalid position, when a "Move" box has no original position, or when text exceeds its limit (name 100 characters, instruction 2000 characters, text to draw 200 characters).

Below the instruction field are chips with the names from the detection being shown. Press one to insert it at the cursor position in the instruction field.

When names on the image would overlap because boxes are close together, they are shifted up or down.

### Move

When you set the kind to "Move", the current box becomes the original position (dashed), and a target box (solid) appears beside it. An arrow points from the original position to the target. You can move and resize both boxes.

## Detection

If an administrator has enabled "Region detection", "Detect" appears in the editor. A VLM looks for objects in the image and shows candidate boxes with dashed lines. Press a candidate to turn it into a box with a card (the name is filled in with the candidate's name; you can send it with the instruction left empty).

- Enter words in "What to find" to look for objects that match them (such as "cup" or "the clothes of the person on the left"). If it is empty, the main objects are listed (up to 20).
- One detection can take more than 10 seconds. While waiting, you can stop it with "Cancel".
- Results are kept as a history for each image. When you open the editor, the candidates from the newest detection appear. Use "Detection history" to switch to an earlier detection or delete one from the history (only the person who ran it and administrators can delete it). Choose "Hide candidates" to show none. You can still see the history after detection is disabled.
- For tall objects (a potted plant, the string of a balloon, and so on), the bottom edge can come out too short. Adjust the box before you use it.
- In a picture with many objects, some candidates are too fine-grained. Pick only the ones you need.

You can always draw boxes by hand without running a detection.

### Admin settings

Set this up in "Region detection" in the admin settings.

- **Enable region detection:** Disabled by default.
- **Connection and model name:** Choose a connection from "LLM connections" that can read images. The default is "Default target", which uses the connections and models set on the "LLM connections" page: one for external images and one for local images (if nothing is set there, `gpt-6-luna` on OpenAI; ADR-0063). You can also use your own VLM server ([Your own VLM](#your-own-vlm)).
  - If the connection supports structured outputs (a JSON schema), the schema is sent with the request. If not, the request has no schema: the instructions describe the shape of the answer, and the response is read leniently (it accepts ```json fences, text before and after, variations in key names, and so on).
  - When "Structured outputs" on a connection is "Auto", GAKEI treats only OpenAI's official endpoint as supporting them. If you reach OpenAI models through an OpenAI-compatible proxy, for example, edit that connection in "LLM connections" (including the built-in "OpenAI settings") and set "Structured outputs" to "Supported".
  - If the response does not have the shape of an answer (a list of boxes), it is reported as a failed detection, not as "nothing found".
  - When detection cannot be used, this page shows the reason (no connection, or no key).
- **Detections (per hour):** The number of detections each user can run in the last hour.

Detection sends the image (with its long side shrunk) and the instructions to the connection, and each one costs money. Before sending, GAKEI calls the Mod event `ai.before_send` (purpose `region_detection`) ([docs/mods.md](mods.md)).

### Your own VLM

You can run detection on your own VLM server with an OpenAI-compatible API (a model that can answer with boxes, such as Qwen-VL).

1. Register the server's Base URL in "LLM connections". For the API style, choose **Chat Completions** (on some servers, the Responses endpoint silently ignores the schema).
2. If the server supports structured outputs, set "Structured outputs" on that connection to "Supported". Detection works even if it does not.
3. In "Region detection", choose that connection and the model name.

- The model is asked for coordinates from 0 to 1000 as `[x0, y0, x1, y1]`, with x first.
- The output length is capped. If the model repeats the same candidates and is cut off at the cap, only the part that could be read is used.
- When you run Qwen-VL on a llama.cpp server, add `--image-min-tokens 1024` to the startup arguments. With too few image tokens, positions are far off on small images.

## What is sent (OpenAI)

OpenAI's image API has no field for boxes, so GAKEI conveys them with "an image and text".

For edits with GPT Image 2.5 and 2.6, instead of adding an image with boxes to the inputs, GAKEI sends a transparent overlay (markup) on the first input (see [Sending as markup](#sending-as-markup-gpt-image-25--26) below). Even with 2.5 and 2.6, the "image and text" method described here is used when you use a mask, when the base is blank, or when you drew sketch lines on the first image (the API does not accept markup and a mask together, and only one markup can be sent).

1. The server makes an image of the first input with only the numbered, colored boxes on top (an image of kind `regions`). "Move" is drawn as a dashed line at the original position and a solid line at the target, joined by an arrow.
2. This image is added after the inputs. Reference images that are not among the inputs are added after it, in number order.
3. Text for each box is added after the prompt, in the language of the UI. An introduction explains that a number such as "Box 1" or a name in the prompt refers to the area of that box.
   - A box with an instruction: "Box 2 (blue, hat): Change the area in the box (x 50–90%, y 50–90% of the image). Instruction: make it red"
   - A marker ("Change" or "Add" without an instruction): "Box 1 (red, the white cuff on the right hand): The area at x 10–30%, y 20–40% of the image."
   - Without a name: "Box 1 (red): …".

Only numbers are drawn on the image with boxes, not names (names are given in the text next to the numbers).

- Added images count toward the limit on input images (16). If the limit is exceeded, you cannot send, and the reason is shown.
- What was sent is kept with the run. The run details show the prompt you wrote yourself; open "Added text (region instructions)" below it to see the added text. "Region instructions" shows the image with boxes that was sent and the list of boxes (name, kind, instruction). The image with boxes also appears among the inputs, tagged "Regions". The history card shows the number of boxes sent, such as "Regions 3".
- "Re-run with same settings" restores the boxes (including names), removes the added image and text, and brings back the prompt you wrote and your inputs. Parameter sets do not include boxes (boxes belong to a particular image).
- By default, images with boxes do not appear in the stock (you can show them with "Show sketches, masks, arrangements, and regions in Stock" in the display settings). You can open them from the lineage graph and the run details.

### Generating without input images (OpenAI)

OpenAI's generation API does not accept images, so for a run without input images, the boxes are turned into a layout sketch and sent through Edit.

- The blank canvas has the width × height of the output size setting (1024×1024 for `auto`). Box coordinates are fractions of the output size.
- The server makes a layout sketch (an image of kind `regions`) with only the boxes and numbers on a blank canvas of that size, and uses it as the only input (image 1). Reference images are added after it in number order.
- The added text differs from that of runs with input images. The introduction says "image 1 is a layout sketch with boxes on a blank canvas; create a new image that places the objects as shown", and the closing says "do not draw the blank background, boxes, or numbers; fill the whole frame with the scene". For a "Change" box, the text becomes "Draw in the box".
- The only kinds you can choose are "Change" and "Add" (a blank canvas has nothing to keep, remove, or move).
- The run is recorded as an Edit (`operation = edit`). Parameters are sent as set in the generation form. "Content moderation" (`moderation`) exists only for generation, so it is not sent. The value in the admin settings therefore has no effect, and OpenAI's default moderation applies (requests may be refused more often than in ordinary generation).
- "Re-run with same settings" does not put the layout sketch or reference images back into the inputs. It restores the boxes and the prompt (without the added text) to a form with no input images.

### Blank base with input images (OpenAI)

This applies when you choose Blank in [Choose the base](#choose-the-base).

- The size and drawing style of the layout sketch are the same as when generating without input images (the width × height of the output size, or 1024×1024 for `auto`).
- The layout sketch is added after your inputs and before the reference images. The primary input (image 1) is still your first image. The layout sketch also counts toward the limit on input images.
- The added text is the version for a blank canvas. It says "image N is a layout sketch. Create a new image that places the objects as in the layout sketch. Use the other images as references". If you choose one of the inputs as a box's reference image, the text refers to it by its image number.
- "Re-run with same settings" removes the layout sketch and the added reference images, keeps your inputs, and restores the boxes on a blank base.

### Sending as markup (GPT Image 2.5 / 2.6)

- The boxes, numbers, and arrows are drawn on a transparent PNG of the same size as the first input (an image of kind `regions`). They are drawn the same way as on the image with boxes in the "image and text" method.
- This overlay is sent in the API's `markup` field. It is not part of the list of input images, so it does not count toward the limit on input images. Reference images that are not among the inputs are still added after the inputs and still count.
- The introduction of the added text becomes "image 1 has a markup overlay of numbered colored boxes". The text for each box is the same as in the "image and text" method.
- In the inputs of the run details, the overlay appears as `markup`. "Re-run with same settings" removes the overlay and restores the boxes.

## Tips for clear instructions

- OpenAI's image models were not trained on boxes, so the result may not follow the instructions. When a box has no effect, writing the same thing in the main prompt helps.
- Use few boxes. The more there are, the more often they are mixed up or ignored.
- A box is only a guide. You can draw it slightly larger than the object.
- For Move and Add, match the size of the target box to the size you want the object to be.

## ComfyUI

In a workflow that contains ComfyUI's built-in Create Bounding Boxes (`CreateBoundingBoxes`), the boxes are inserted into that node (ADR-0053, section 6). Converting them to the format of each model (FLUX.3 Layout Prompt, MOSS-Image Layout Prompt, and so on) is left to the conversion nodes in the workflow.

### Where boxes are inserted

- The screen for registering or editing a workflow has "Boxes (regions)" among its insertion targets. If exactly one Create Bounding Boxes is connected to the output, it is chosen automatically when the workflow is read. If there are several, you are asked which one to use. If the template has no Create Bounding Boxes, this row does not appear.
- The boxes go into the node's `bboxes` input. Even if another node is wired to `bboxes`, the inserted value overrides it at run time.
- The assistant's suggestions (ADR-0052) do not cover this item (it is found by the rules for reading the workflow).
- "Regions" appears in the generation form only for workflows where an insertion target is chosen.

### Available kinds

- The only kinds are "Change" and "Add". The node's format cannot express "Keep as is" or "Remove" (sending them would become an instruction to add an object), and "Move" cannot hold an original position.
- Reference images for individual boxes cannot be used (the node has no input for them). The card does not show the reference image field.
- The kind is not sent to the node. To the node, "Change" and "Add" are the same box.
- If you switch to a ComfyUI workflow while there are boxes with an unavailable kind or a reference image, the boxes are removed (and you are told so). If you switch back to the original model without changing anything, the boxes come back.

### Blank canvas

- When you generate without input images, you draw on a blank canvas with the aspect ratio of the output width × height. The width and height are the values for the workflow's width and height insertion targets (or the workflow's defaults if not set). If there are no such targets, they are worked out from the `width` / `height` of the box node when those are constants or are wired to an integer Primitive or to ComfyUI's built-in Resolution Selector. If inputs such as `aspect_ratio` on the Resolution Selector are exposed as public parameters, the size of the blank canvas also follows the value you choose in the form (2026-10-22). If the size cannot be determined, the output size setting is used.
- Boxes are stored as fractions of the size, so if you change the width or height later, they stretch or shrink with it.
- Detection is not available on a blank canvas (there is no image).
- Boxes drawn on a blank canvas stay on it even if you add input images. In an edit workflow (a run with input images), you draw on the first input image by default. If you choose Blank in [Choose the base](#choose-the-base), the boxes are inserted as fractions of the output size.

### Format of the value

`bboxes` receives a list of the "elements" that the node accepts, as a JSON string. They are in number order (the node expects the background first and the foreground later, so numbering the boxes in that order makes them easier to work with).

```json
[
  {"type": "obj", "bbox": [150, 100, 700, 450], "desc": "sleeping cat"},
  {"type": "text", "bbox": [200, 550, 500, 900], "text": "OPEN", "desc": "sign"}
]
```

- `bbox` is `[top, left, bottom, right]` (`[ymin, xmin, ymax, xmax]`) in integers from 0 to 1000. GAKEI's box (fractions `[x0, y0, x1, y1]` with the origin at the top left) is multiplied by 1000, rounded, and clamped to 0 to 1000. The node converts it to pixels with its own `width` / `height`. Keep the node's `width` / `height` at the same aspect ratio as the output size. The same goes for the `width` / `height` of conversion nodes (such as MOSS-Image Layout Prompt). If you change the output size in a workflow whose width and height targets point only to the latent node, the box node and the conversion node keep their original size. If you make the width and height Primitives and wire them to the latent, the box node, and the conversion node, all 3 stay in step when you change them.
- `desc` is the instruction on the card. If there is no instruction, it is the name; if there is neither, it is empty.
- For a box with text to draw, `type` is `text`, and `text` holds the text to draw. Otherwise it is `obj`.
- When the node's `width` / `height` can be determined, the boxes are written in pixels to the canvas value (`editor_state`), and `bboxes` and `last_incoming` are removed. The result is the same as putting them in `bboxes`, and the graph that is sent keeps the same shape as the template. `width` / `height` are the values after public parameters are inserted, worked out from constants, wiring to an integer Primitive (such as `PrimitiveInt`), or wiring to an output of the Resolution Selector (2026-10-22).
- When they cannot be determined, the elements go into `bboxes`, and `last_incoming` on the same node is set to empty (`{"__value__": []}`; the API format wraps arrays in `__value__`). This is because the node uses the canvas value when it receives the same value as last time. The canvas value is emptied so that no old boxes remain.
- Loading the output PNG into ComfyUI does not bring the boxes back to the canvas. At run time (`validate_inputs` in `execution.py`), ComfyUI writes the value back to the graph without the `__value__` wrapper, and the PNG's `prompt` contains that rewritten graph. When the ComfyUI UI loads the API format, it treats array values as wiring, so an `editor_state` without the wrapper is discarded (reported to ComfyUI: https://github.com/Comfy-Org/ComfyUI/issues/17294). To bring the boxes back, use "Download JSON" under "Graph sent to ComfyUI (JSON)" in the run details to save the graph that was sent (it still has the wrapper), and load that into ComfyUI (2026-10-22).
- Runs without any boxes insert nothing. The template's canvas value is used as is.
- You can check the inserted value in "Graph sent to ComfyUI (JSON)" in the run details (`run.params`). No text is added to the prompt, and no overlay image is made. "Region instructions" in the run details shows only the list of boxes.

### Stop if the format has changed

Create Bounding Boxes is a recent addition to ComfyUI itself, and the format of its value may change. For a run that inserts boxes, GAKEI looks at ComfyUI's `/object_info/CreateBoundingBoxes` before running and checks that:

- The `CreateBoundingBoxes` node exists.
- The `bboxes` input accepts a string (`STRING`).

If either check fails, the run fails without being sent to ComfyUI, and the reason is shown (GAKEI does not silently send a different format). If ComfyUI cannot be reached, the run fails as with any other communication error.

## Limitations

- Boxes are attached to the first input (or to a blank canvas if there is none; you can also choose a blank canvas when there are input images). If you replace or remove the first image, or remake it with Arrange, the boxes on it move to the new first image (or a blank canvas) at the same relative positions. Boxes on a blank canvas stay on it. Boxes are removed only when there is a kind that cannot be used (and you are told so).
- If you switch to a model that does not accept boxes, the boxes are removed. If you switch back to the original model without changing anything, they come back.
- Shapes other than boxes (polygons, freehand lines, ellipses) and rotation are not available.
- MCP tools will come at a later stage.
