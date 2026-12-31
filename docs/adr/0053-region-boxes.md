# ADR-0053: Region instructions (draw boxes on the input image and write an instruction for each; boxes are detected by a VLM)

**Status:** Accepted
**Date:** 2026-10-20

On 2026-10-20, the user gave the following instructions.

- Build a feature to draw boxes (bounding boxes) on an input image and write an instruction for each box.
- Image generation models trained on box instructions are starting to appear. Even if an API has no dedicated field, as long as the form of the instructions is settled, the same screen and data can be used with other models too.
- Boxes are detected by a VLM. To run it locally as well, a local VLM is used as an LLM connection (no dedicated detection model is added).
- As with image generation, finish it with OpenAI first. ComfyUI and a local VLM are added after that.

## Context

- In October 2026, several models that accept box instructions came out one after another. Each takes them in a different way.
  - **FLUX 3 Image (API) and FLUX.3 Image Klein (open weights):** a JSON array of boxes is appended to the prompt text. A box is `[top, left, bottom, right]`, normalized to 0 to 1000. Each element holds where it is in the original image (`src_bbox`) and where to put it (`tgt_bbox`). This expresses moving, replacing, adding, removing, and keeping as is (anchors). Boxes are a guide to placement and size, not an exact area like a mask.
  - **MOSS-Image (open weights, Apache-2.0):** the prompt is JSON, and each element has a kind, a description, text to draw, and a box. A box is `[y0, x0, y1, x1]` in pixels, with the origin at the center of the image. It only generates; it cannot edit an input image.
  - **Krea 3 (API, beta):** it has local editing (`regional_edit`), but no field for passing boxes has been published.
  - **ComfyUI:** a node for drawing boxes (Create Bounding Boxes) was added to the core. Its outputs are a list of boxes in pixels (`BOUNDING_BOXES`), an array of descriptions, and a preview image. It also has an input that takes boxes from outside (`bboxes`). Separate conversion nodes (FLUX.3 Layout Prompt, MOSS-Image Layout Prompt, and Ideogram's JSON) turn them into the form of each model.
- What can be shared is the data of boxes and instructions, and the screen for drawing them. How they are passed to a model has to be converted for each model. ComfyUI is built this way too.
- GAKEI currently conveys instructions about places through masks (the Edit input in ADR-0004), sketches (ADR-0010), and arranging images (ADR-0050). There is no way to give a separate instruction for each box.
- The OpenAI image API has no field that accepts boxes. They can be conveyed with an image that has numbered boxes drawn on it and text instructions that use the numbers (how well this works is up to the model).
- GAKEI currently has no processing that looks at an image and answers where objects are. The thumbnail focal point (ADR-0043) uses only the center of a detected face and discards the box. The model is also an OpenCV cascade, which cannot find general objects.
- On 2026-10-20, we tested detecting boxes on 4 anime-style illustrations with an OpenAI VLM (`gpt-5.6-luna`) (image sent with `detail: high`, response as a JSON schema, coordinates from 0 to 1000).
  - People, animals, and large objects were in the correct position in all 4 images. Small objects such as a cup, a bird, a photo frame on a wall, and a key ring a few dozen pixels in size were mostly found too.
  - When specified in words ("the ribbon in the hair", "the cat's tail", "the string of the balloon", and so on), it also returned mostly correct positions.
  - For tall objects, the bottom edge tended to be too short (the pot of a potted plant, the lower half of a balloon string).
  - In a picture with many objects, it listed 28 at once. Some candidates were too fine-grained.
  - 7 to 16 seconds per image. Input was about 1,400 tokens for a 1024px image, and output was 500 to 1,600 tokens.
  - Asking for coordinates in pixels gave about the same accuracy.
- Qwen3-VL and Qwen3.5 (the small versions are Apache-2.0) are trained to answer with boxes in JSON (`bbox_2d`, 0 to 1000). They can run on a local VLM server (with an OpenAI-compatible API).
- For dedicated detection models that run locally (the YOLO family and so on), many of the weights distributed for illustrations are subject to the AGPL-3.0 claims of the training framework. We found no weights for illustrations trained with a permissively licensed framework (F to H in Options Considered).

## Decision

### 1. Scope

The name on screen is "Regions" (領域 in Japanese). It is one of the tools applied to input images, alongside masks, sketches, and arranging images.

- Boxes are drawn on the first image of the inputs in the generation form (the primary input). Up to 16.
- Each box gets a badge with a number and a color. A card for each box is shown below the image (on narrow screens, in the list below).
- What is set on a card:
  - **Name:** a short phrase for what the box is (such as "the white cuff on the right hand". Optional). When a card is made from a detected candidate, the candidate's name is filled in (it can be edited).
  - **Kind:** Change (default) / Add / Keep as is / Remove / Move.
  - **Instruction:** text saying what to do in that box (optional).
  - **Text to draw:** text to be drawn, such as on a sign (optional. Kept separate from the instruction and passed as is).
  - **Reference image:** an image to use for that box (optional. Chosen from the stock or the inputs). A reference image also becomes an input of the Run (`role = image`, added after the user's inputs). Changed 2026-10-20: inputs with `role = reference` are not sent to the provider (the role is only for display), so images to be sent have `role = image`. An image already among the inputs is not added; that image is referred to instead.
- A "Move" box has two boxes, the original position and the target.
- The definition of a box (position and name) and its instruction are separate (changed 2026-10-21 by the user's instruction. Originally, "Change" and "Add" boxes required one of an instruction, text to draw, or a reference image). A box without an instruction can also be saved and sent. A "Change" or "Add" box without an instruction becomes a named marker, and the added text gives only its place and name. The overall instruction can refer to it by a number such as "Box 1" or by name. "Keep as is", "Remove", and "Move" are conveyed according to the meaning of the kind even without an instruction.
- Moving, resizing, and deleting boxes, reordering the numbers, and undo and redo.
- Boxes are held in image coordinates, so they stay in place when the image is zoomed.
- On narrow screens (ADR-0009), boxes can be drawn and moved by touch.
- The overall instruction (the current prompt) is used as is. Box instructions are passed as an addition to the overall instruction.
- **Using it together with arranging images (added 2026-10-24 by the user's instruction):** regions and arranging images (ADR-0050) can be used together, not only one or the other. How to combine them is left to the user's ingenuity and the ability of the receiving model, and GAKEI does not remove one because of an operation on the other.
  - How the roles divide: arranging images is for combining materials into a single picture and using it as the input (when saved, the arranged result becomes the only input; ADR-0050 section 5). Regions are for keeping the boxes and the input images separate as inputs. If the arranged result is the first image, boxes are drawn on top of it.
  - When the first input changes (it is replaced by saving an arrangement or a sketch, swapped for another image, or removed so that the canvas becomes blank), the boxes are not removed. They move to the new first image (or the blank canvas) with the same relative positions. Boxes on a blank base stay on the blank canvas even when input images are added (see "Choose the base for boxes" below). Boxes are removed only when they have a kind or reference image that cannot be chosen under the capabilities of the receiving side (on a blank canvas, "Keep as is", "Remove", and "Move" cannot be chosen).
  - The screen for arranging images shows the current boxes as overlaid outlines and numbers (display only. They are not drawn on the exported image, and they can be hidden). This is so that materials can be placed to match the boxes.
- **Choose the base for boxes (added 2026-10-24 by the user's instruction):** the base on which boxes are drawn can be chosen between "the first input image" and "blank (the output size)", regardless of whether there are input images. This is for directing the composition on a blank canvas while keeping references such as a character in the input images (if boxes are drawn on the first image, the reference image and the boxes always overlap).
  - The base is held together with the boxes (`frame`: `input` / `output`). A Run without input images can only be blank. Adding or removing input images does not change the base (blank boxes stay blank. Boxes on the first image move to a blank canvas only when the first image is removed and nothing is left). The base can be switched in the region editing screen, and the boxes move with the same relative positions. When starting to draw, the default is the first image if there are input images, and blank if not.
  - When the base is blank and there are input images ("image and text" for OpenAI): a layout sketch with the boxes drawn on a blank canvas of the output size is added after the user's inputs (before the reference images) and sent through Edit. The primary input (`position = 0`) remains the user's first image. The added text is the version for a blank canvas, and says "image N is a layout sketch. Draw a new image with objects placed as in the layout sketch. Use the other images as references". If an input image is chosen as a box's reference image, it is referred to by the number of that image (as it works now).
  - The kinds that can be chosen on a blank base are "Change" and "Add" (whether or not there are input images).
  - For ComfyUI, if the base is blank, boxes are inserted as fractions of the output size even when there are input images.

### 2. What is not built

Shapes other than boxes (polygons, free lines, ellipses), rotating boxes, generating a mask for only the inside of a box, drawing boxes as part of the picture (a box is an instruction, not image editing), and bundling or downloading a dedicated detection model. Precise shapes are specified with masks and sketches.

### 3. Data (a form that does not depend on any model)

- Box coordinates are fractions (0 to 1) of the primary input image, as `[x0, y0, x1, y1]` with the origin at the top left (for a Run without input images, fractions of the output size; section 6). They are converted to the form of each model (0 to 1000, pixels with the origin at the center, yx order, and so on) when they are passed.
- One box has the following values: number, kind, box (the target, for "Move"), original box (only for "Move"), name (`label`. Optional, up to 100 characters, surrounding whitespace removed, none if empty. Control characters are rejected), instruction, text to draw, and the Asset ID of the reference image. The name is part of the definition of the box, so it goes in `run.regions` and is restored on re-run.
- Add `regions` to the request that creates a Run (`RunCreateRequest`). The server checks the number of boxes, the range of the coordinates, the length of the text, and whether the reference images are within the visible scope (ADR-0025).

### 4. Records (an addition to ADR-0003)

- **`run.regions` (a JSON column, append-only):** the boxes the user added (in the form of section 3), which delivery method was used to send them (section 5), and the version of the conversion. It is provenance, so it does not change after the Run is created. Re-running and loading parameters restore the boxes from here.
- **`run.params`:** as before, the values sent to the API themselves (ADR-0003 item 4). If boxes were turned into text and sent, the prompt that includes that text goes here.
- **The image with boxes drawn on it ("image and text" in section 5):** drawn by the server. It is saved as a new Asset kind, `regions`, and becomes an input of the Run (`role = image`, after the user's inputs and before the reference images). Changed 2026-10-20: inputs with `role = reference` are not sent to the provider, so images to be sent have `role = image`. The primary input (`position = 0`) is still the user's first image. `source_asset_id` points to the Asset of the primary input (same as sketches). By default it is not shown in the stock (ADR-0035. It is covered by the same setting as sketches, masks, and arranged images).
- **Results of detecting boxes (section 7):** saved per Asset as a detection history (a new table, `asset_region_detection`. Changed 2026-10-20 by the user's instruction; originally, they were not to be saved). They are not provenance, so they can be deleted. Only the boxes the user decided to use (`run.regions`) become part of the record of a Run.

### 5. How boxes are passed to a model

A provider answers in `capabilities()` whether it accepts boxes and by which delivery method. For providers that do not, the form does not show "Regions" (as in ADR-0005, the form is built from `capabilities()`).

| Delivery method | Used for | Content |
|---|---|---|
| **Image and text** | OpenAI (Edit. Runs without input images are also sent through Edit) | Add an image with numbered, colored boxes to the inputs (`role = image`), and add an instruction for each number as text after the prompt. For models not trained on boxes, with no guarantee of how well it works |
| **Insert into ComfyUI** (later stage) | Workflows with a binding for boxes (section 6) | Insert the list of box elements (coordinates from 0 to 1000; section 6) into the `bboxes` input of Create Bounding Boxes. Conversion to the form of each model is left to the conversion nodes in the workflow |
| **Pass in the model's own form** (a separate ADR) | Providers that have published a form for boxes | Convert to the published form of each model (for FLUX 3, JSON after the prompt). Decided in an ADR per provider |

- The first thing to build is only **image and text** for OpenAI. The screen, data, and records for boxes are completed with this.
- The text added by "image and text" is placed in the string JSON files (ADR-0015) to match the user's language. The added text goes into the prompt in `run.params`, so what was sent can be seen from the Run.
- The image with boxes is not drawn over the input image itself. It is a separate image with only the boxes and numbers overlaid on the primary input (the primary input is still sent first, as before). This image also counts toward the limit on the number of Edit inputs (ADR-0004). If the limit is exceeded, no Run is created and the reason is returned.
- Changed 2026-10-20: the image with boxes and the reference images of boxes (those not among the inputs) are added as inputs with `role = image` after the user's inputs, in the order of the image with boxes, then the reference images (by number). This is because inputs with `role = reference` are not sent to the provider. Reference images also count toward the limit on the number of inputs. The added text refers to images by their number in the order they are sent (such as "image 3").
- The added text is also kept in `run.regions` (`appended_text`). On re-run, this text is removed from the end of `run.prompt` to restore the prompt the user wrote.
- "Keep as is" boxes are conveyed in the text as "do not change". Where a model's own form supports anchors, they are passed as anchors.
- The drawing and wording that work well (line thickness, position of the numbers, order of the text) are decided at implementation time by testing with `quality=low`, and written in `docs/regions.md`.
- **Runs without input images (added 2026-10-24 by the user's instruction):** make boxes usable with OpenAI also for Runs without input images (generation).
  - Make an image with only the boxes and numbers on a blank canvas of the output width × height (a layout sketch), make it the only input of the Run (`role = image`, `position = 0`), and send it with the Edit API. This is because the OpenAI generation API does not accept images. It is sent to Edit, so the Run is recorded with `operation = edit` (`run.params` holds the values that were sent; ADR-0003). In the form, the user draws boxes while still in Generate, and the server changes it to Edit.
  - The layout sketch is saved with the Asset kind `regions` (there is no primary input, so it has no `source_asset_id`). Coordinates are fractions of the output size, and `frame` in `run.regions` is `output` (same as section 6). On re-run, the layout sketch is not put back into the inputs; the boxes are restored to the generation form.
  - The size of the blank canvas is the width × height of the output size setting. For `auto`, it is 1024×1024.
  - When an input image is added later, boxes drawn on a blank canvas move onto that image with the same relative positions (they are not removed. They are removed only when they have a kind that cannot be chosen). Changed 2026-10-24 by the user's instruction (originally, they were removed). Changed again on the same day: blank boxes stay blank even when input images are added ("Choose the base for boxes" in section 1).
  - The administrator's `moderation` setting is a field only of the generation API, so it is not added to these Runs, which are sent through Edit (OpenAI's default moderation applies). This is written in `docs/regions.md`.
  - The default kind of boxes drawn on a blank canvas is "Add" (both for OpenAI generation and for a ComfyUI blank canvas. On an input image, it is still "Change").
  - The added text is separate from that of Runs with input images. It says "image 1 is a layout sketch with boxes drawn on a blank canvas. Draw a new image with objects placed as in the layout sketch" and "do not draw the white background, boxes, or numbers; fill the whole frame with the picture".
  - Tested 2026-10-24 with `quality=low`: with coordinates in the text only (no image), the word "box" sometimes led the model to draw the frames themselves. With the layout sketch attached, the frames were not drawn, and objects were mostly inside the boxes (off by up to about half the width of a box). With tall, thin boxes, only part of an object (such as the string of a balloon) sometimes fell inside, and adding "fit the whole object in the box" did not change this. For text boxes (titles and notices on signs and posters), Japanese text was also drawn correctly and mostly at the position of the box. There was little difference between the Japanese and English wording.
- **Send as markup (added 2026-11-05 by the user's instruction. #233, stage 2):** Edit in GPT Image 2.5 / 2.6 accepts a transparent PNG overlaid on the first input, in the `markup` field. For Edit with 2.5 / 2.6, instead of adding an image with boxes to the inputs, draw the boxes, numbers, and arrows on a transparent PNG of the same size as the first image and send it as `markup` (`regions_delivery` in capabilities is `markup`).
  - Tested 2026-11-05 with `quality=low`: with both 2.6 Flare and 2.5 Flare, the instruction for each numbered box ("turn the boat in 1 into a duck", "turn the cloud in 2 into a rainbow") took effect only inside its box, and the boxes and numbers were not drawn in the output.
  - The API does not accept `markup` and `mask` together. For Runs with a mask, and for a layout sketch on a blank canvas (which is not something overlaid on the first image), Run creation goes back to "image and text". Runs that send sketch lines as markup (ADR-0010, added 2026-11-05) also use "image and text", because only one markup can be sent. `run.regions.delivery` records which one was actually sent.
  - The markup is saved with the Asset kind `regions` (with `source_asset_id` pointing to the primary input), and has a new role for Run inputs, `markup`. Its position is the same as that of the image with boxes (right after the user's inputs), and on re-run, the inputs added by the server from there on (the markup and reference images) are removed. The markup is not part of the image list, so it counts neither toward the limit on the number of inputs nor in the "which image" numbering.
  - In the added text, the introduction changes to "markup is overlaid on image 1", and the text for each box is the same as in "image and text".
  - In the Mod contract (ADR-0051), the markup is passed as an image with the role `reference` (so that the contract gets no additional role).
- New providers such as FLUX 3 and Krea 3 are not added in this ADR. They are added after a separate ADR that amends "Support for other providers" in ADR-0001. That ADR decides the conversion for "pass in the model's own form".

### 6. ComfyUI (later stage; an addition to ADR-0052)

This is added after "image and text" for OpenAI is finished. On 2026-10-21, we read the ComfyUI core code (`comfy_extras/nodes_bounding_boxes.py`, node `CreateBoundingBoxes`), and decided the following with the user's choices. Checking against a real ComfyUI comes later (it is built from the core code and the template JSON).

- **Used for both generation and editing.** Models that use boxes (those behind the layout conversion nodes) are mainly used for generation, so boxes can be drawn for Runs without input images too.
  - For Runs with input images (editing and so on), boxes are drawn on the primary input, as before. Coordinates are fractions of the primary input (section 3).
  - For Runs without input images, boxes are drawn on a blank canvas of the output width × height. Coordinates are fractions of the output size. They stay as fractions even if the width or height is changed later (the boxes stretch or shrink). Detection cannot be used on a blank canvas (there is no image).
    - Added 2026-10-22: the size of the blank canvas is computed from how the output size is determined in capabilities (`output_size`) and the current values in the form. If there are bindings for width and height, those values are used. If not, the `width` / `height` of the box node are traced, handling constants, wires to integer Primitives, and wires to ComfyUI's built-in Resolution Selector (output 0 is the width, 1 is the height. The ratio table and rounding are the same as the node's). If an input along the way (such as `aspect_ratio` of the Resolution Selector) is a public parameter, its value is used in the computation. If the size cannot be determined, it comes from the output size setting, as before. The computation exists on both the server (`comfy_output_size.py`) and the frontend with the same table and the same rounding, and both have tests.
  - "Image and text" for OpenAI is still only for Runs with input images. Changed 2026-10-24: Runs without input images are also sent through Edit, with a layout sketch drawn on a blank canvas as the input (section 5).
- **Add `bounding_boxes` to the kinds of binding.** The target is the `bboxes` input of `CreateBoundingBoxes`. When reading a workflow (by the rules in ADR-0052) finds this node, it becomes a candidate for the binding. It is not added to the items of the assistant's suggestions (ADR-0052 section 6) (the rules are enough to find it).
- **The value inserted:** the list of "elements" the node accepts, put into `bboxes` as a JSON string. An element is `{"type": "obj" | "text", "bbox": [ymin, xmin, ymax, xmax], "desc": ..., "text": ...}`, where `bbox` is integers from 0 to 1000 (the node converts them to pixels. The pixel grid is determined by the node's `width` / `height` inputs). They are in number order (the node expects the background first and the foreground later).
  - **When the size can be determined:** boxes are written only in the canvas value (`editor_state`), in pixels, and `bboxes` and `last_incoming` are removed (the wire to `bboxes` is disconnected too). Pixels are computed from the node's `width` / `height` with the same calculation and rounding as the node. `width` / `height` are determined from the graph after public parameters are inserted, by tracing constants, wires to integer Primitives, and wires to the outputs of the Resolution Selector. The node uses the canvas value when there is no upstream value, so the result of execution is the same as when the value is put in `bboxes`. The reason for doing this is that the graph that is sent has the same form as the template (boxes exist only in the canvas value) (2026-10-22. On the same day, the Resolution Selector was added, and inserting boxes was moved after inserting public parameters).
  - **When the size cannot be determined:** the JSON string of the elements is put into `bboxes`, and `last_incoming` of the same node is emptied (in the API format, an array value is taken as a wire, so it is wrapped as `{"__value__": []}`. ComfyUI removes the wrapper at execution). This is because the node uses the canvas value instead of the upstream value when it receives the same value as `last_incoming`. The canvas value is emptied so that no old boxes remain.
  - **When loading back into ComfyUI (corrected 2026-10-22):** the output PNG does not restore the boxes. `validate_inputs` in `execution.py` of the ComfyUI core writes the unwrapped value back into the graph it received (`inputs[x] = val`). The execution history and the `prompt` chunk of the output PNG contain this rewritten graph, in which the `editor_state` array remains without the wrapper. When the ComfyUI screen loads the API format, it takes array values as wires, so loading the PNG discards `editor_state` and the canvas becomes empty. GAKEI cannot attach the `workflow` chunk in the screen's format, so restoring from the PNG cannot be fixed on GAKEI's side alone (reported to ComfyUI: https://github.com/Comfy-Org/ComfyUI/issues/17294). On the other hand, loading `run.params.comfyui_prompt`, which GAKEI saves (the graph that was sent, with the wrapper intact), as API-format JSON does restore the boxes on the canvas. To restore them, download the JSON from "Graph sent to ComfyUI" in the run details and load it. At the time of #189, we wrote that "boxes are not restored on loading if `bboxes` or `last_incoming` remains" and "the output PNG restores the boxes", but that was wrong.
  - For Runs with no boxes, nothing is inserted (the canvas value of the template is used as is).
  - `run.params` holds the inserted values. The delivery method in `run.regions` is `comfyui_bboxes` (there is neither an overlaid image nor added text). `run.regions` also keeps the base on which the boxes were drawn (`frame`: the primary input `input` / blank `output`. Old records are `input`), and it is restored on re-run.
- **How kind and instruction are passed (folded into the description):** `desc` gets the instruction, or the name if there is no instruction (empty if there is neither). A box with text to draw is `type: "text"` with the text in `text`; the others are `obj`. The kind is not sent to the node.
  - The kinds that can be chosen for ComfyUI are only "Change" and "Add". "Keep as is" and "Remove" cannot be expressed in the form of the node (sending them would become an instruction to add an object), and "Move" cannot hold the original box. `capabilities()` answers which kinds can be chosen, and the form does not show the others.
  - Reference images per box cannot be used with ComfyUI either (the node has no input for them). `capabilities()` answers this, and the form does not show them.
- **Stop if the form has changed:** before execution, check with ComfyUI's `object_info` that `CreateBoundingBoxes` exists and that its `bboxes` input accepts a string. If not, the Run fails and shows the reason (it is not silently sent in a different form). The form of the value is written in `docs/regions.md`.
- For workflows without that binding, the form does not show "Regions".

### 7. Detecting boxes

> Note 2026-11-06 (ADR-0063): the connection and model name for detection became an optional override. Without an override, the default target that matches the type (external / local) of the image to be detected is used.

Boxes are produced automatically. They are candidates, and become cards when the user chooses them (the candidate's name goes into the name on the card. The instruction is optional). Detection is done by a VLM. If the administrator has not set a connection for detection, the detect button is not shown (boxes can still be drawn by hand).

- Choose one connection that accepts images from the LLM connections (ADR-0032). Register as a consumer with `register_usage` (so that a connection in use cannot be deleted).
- Build it first with OpenAI (structured outputs of the Responses API, the same construction as the generation assistant).
  - **Added 2026-10-21:** administrators can set, per connection, whether structured outputs are supported (Auto / Supported / Not supported; the addition of the same day in ADR-0032). "Auto" (default) still treats only OpenAI's official endpoint as supporting them. This is because in setups that reach OpenAI models through an OpenAI-compatible proxy, structured outputs can be used even though the host is not the official one. The check is in one place, `llm_connections.supports_structured_outputs`, shared with the suggestions for ComfyUI workflows (ADR-0052 section 6).
  - When detection cannot be used, the admin settings show a single reason (`unusable_reason` in `GET /api/settings/region-detection`: `disabled` / `connection_missing` / `api_key_missing` / `structured_outputs_unsupported`). For structured outputs, it explains that the setting can be changed to "Supported" in "LLM connections". If the setting is wrong and a request with a schema is sent to a connection that does not support it, the connection's error is returned as the detection error as is.
- Objects can be searched for with words ("cup", "the clothes of the person on the left", and so on). Without words, the model is asked to list the main objects. In that case, the instruction includes a limit on how many to list (20).
- The response is received with a JSON schema. The model is asked for coordinates from 0 to 1000, and they are converted to the form in section 3. Values out of range and empty boxes are discarded. The image is sent with the option that shows fine detail (`detail: high` for OpenAI).
- The bottom edge of tall objects tends to be too short (see the test in Context), so candidates are assumed to be corrected by hand. Boxes are not widened automatically (which direction falls short, and by how much, differs by object).
- Add the purpose `region_detection` to the entry points before sending to an external AI (ADR-0051). Even when the connection is local (the connection type in ADR-0051), it goes through the same entry point.
- **Local VLM (later stage):** make it possible to use a local VLM server (with an OpenAI-compatible API) by setting it up as an LLM connection. The form of the coordinates differs by model (Qwen uses `[x0, y0, x1, y1]` in `bbox_2d`, and others use `[y0, x0, y1, x1]`). For connections that do not support structured outputs, make the form of the coordinates selectable per connection and read the JSON of the response leniently. Which forms can be selected is decided at that stage, after testing with a local model.
  - **Tested locally and decided 2026-10-24:** we ran Qwen3-VL (8B, 4-bit quantized) on a llama.cpp server (OpenAI-compatible) and had it detect with the current instructions and schema.
    - The coordinates had the same form as now (0 to 1000, x first), and the positions matched well (off by less than 10 out of 1000 for distinct objects). The tendency for the bottom edge of tall objects to be too short was the same. **No choice of coordinate form is added** (it will be added when a model that does not match appears).
    - The Chat Completions endpoint followed the schema. The Responses endpoint silently ignored the schema, and a response with even the key names changed came back without an error. **If the response does not have the shape of the schema (an `objects` array), it is a detection error, not "nothing found".**
    - Without a schema, there were fences (```json), responses that were only an array, variations in key names (`box` / `bbox` / `bbox_2d`), and elements formatted over several lines. The model sometimes repeated the same element without stopping. **Make detection usable also on connections that do not support structured outputs:** do not attach a schema, describe the shape of the answer in the instructions, and read it leniently (remove fences, accept a bare array, accept variations in key names). Set a limit on the number of output tokens (also when there is a schema). Remove `structured_outputs_unsupported` from `unusable_reason` in the admin settings.
    - Elements with the same name and box sometimes appear many times. Duplicates are removed before counting toward the limit (as it works now).
    - On small images, Qwen-VL gave positions that were far off when there were few image tokens. With llama.cpp, the startup argument `--image-min-tokens 1024` fixes this. How to connect (choosing the Chat Completions endpoint, and this argument) is written in `docs/regions.md`.
- The API is `POST /api/assets/{id}/regions/detect` (`require_user`; only Assets the user can see). The input is optional words. The response is a list of candidate boxes (box and name).
- Detection answers in a synchronous request (it can take more than 10 seconds, so the screen shows that it is waiting and lets the user cancel).
- **Detection history (added 2026-10-20 by the user's instruction):** results of detection are saved per Asset, so that when the regions screen is reopened, the previous candidates can be shown without detecting again.
  - One detection is one row (the words searched for, the connection and model, the candidate boxes, the time, and the user who ran it). Results where nothing was found are kept too.
  - Each Asset keeps only the 20 most recent. Beyond that, the oldest are deleted.
  - Opening the screen shows the candidates of the latest detection. The user can switch to an earlier detection from the history, or delete one. The detect button always runs a new detection (previous results are not reused).
  - The visible scope is the same as the Asset (ADR-0025). The history can still be seen after detection is disabled. Only the person who ran the detection and administrators can delete it.
  - It is not a record in the sense of provenance (ADR-0003). It is not included in the lineage ZIP, share links, or the `subject` for Mods. When an Asset is physically deleted, it is deleted with it.
- API: `GET /api/assets/{id}/regions/detections` (history, newest first) and `DELETE /api/assets/{id}/regions/detections/{detection_id}`. The detection `POST` also returns the saved row.
- On screen, candidates are shown with dashed lines, and clicking (touching) the ones to use turns them into cards.
- With `FAKE_PROVIDER=1`, detection is a dummy (it returns boxes at fixed positions).

### 8. Treatment in other features

- **Re-run and parameter sets (ADR-0040):** re-run restores the boxes from `run.regions`. Parameter sets do not include boxes (boxes belong to a particular image).
- **MCP (ADR-0023):** add `regions` to the tool that creates Runs (it goes through the same domain functions as REST). Add a tool for detection too. Both can wait for a later stage.
- **Lineage (ADR-0003) and the lineage ZIP (ADR-0037):** `run.regions` is exported as part of the record of the Run. Assets of the kind `regions` are included in the lineage in the same way as sketches.
- **Mods (ADR-0051):** put the number of boxes and the instructions (text) in the `subject` of `ai.before_send` (they are content sent outside, so they are subject to inspection). The number of boxes is `region_count`, and the text of each box is `region` (instruction) and `region_text` (text to draw) in `text`.
- **Embeddings and automatic titles and tags (ADR-0033, ADR-0024):** Assets of the kind `regions` are excluded from embeddings and from automatic titles and tags on import (they are almost the same picture as the primary input, so they would clutter duplicate candidates and the map, and suggestions would also cost money). Added 2026-10-20.

### 9. Treatment in ADR-0001

- Add "boxes for region instructions (ADR-0053)" to the proviso of the non-goal "Advanced image editing". A box is the area of an instruction, not a shape tool for drawing on images.
- Add a note to the non-goal "Approval workflow, comments" that a box instruction is not a comment between people (it is an instruction in the input of a Run).

## Options Considered

| Option | Decision |
|---|---|
| A: Hold box data that does not depend on any model, and convert it per model when passing it | Chosen. The same construction as ComfyUI. A new model only needs a new conversion |
| B: Hold the form of a particular model (such as FLUX 3's 0 to 1000) as is | Simple, but passing to other models means converting between forms, and the original values are lost |
| C: Turn boxes into a mask and pass it | Can be sent with the existing Edit inputs, but cannot express an instruction per box |
| D: Put boxes only in `run.params` | Violates ADR-0003 item 4 (it would hold values that are not sent to the API). With ComfyUI and "image and text", the values sent and the boxes the user added have different forms |
| E: Make the image with boxes in the browser (same as sketches) | MCP and re-run cannot make the same image. The server does the drawing |
| F: For local detection, offer already distributed detection models for illustrations (YOLO family) as an optional download | Not adopted. Even when they are labeled MIT, the training framework (Ultralytics) claims that AGPL-3.0 also extends to models trained with it. Models explicitly under GPL or AGPL (YOLOv6, v7, v9, YOLO-World, YOLOE, and so on), those with non-commercial weights (YOLO-NAS), and those whose training data is limited to academic use (Manga109 and so on) are not used either |
| G: For local detection, use detectors for photos (the 80 COCO classes. RT-DETR, D-FINE, RF-DETR, YOLOX, and so on. Apache-2.0) | Not adopted. The licenses are permissive, but they miss a lot in illustrations. They cannot search by words |
| H: Retrain RF-DETR (Apache-2.0) on illustrations and distribute it | Not adopted. Preparing training data (checking rights, and annotation) takes time. Making weights to distribute goes beyond the scope of development (ADR-0001 makes training models a non-goal) |
| I: For local detection, bundle a small model that can search by words (such as Florence-2) | Not adopted. Answering within a few seconds on a CPU is difficult. To run detection locally, setting up a local VLM server as an LLM connection is enough (section 7) |
| J: Use a local VLM (Qwen3-VL, Qwen3.5, and so on) as an LLM connection | Chosen (later stage). It needs no new place to keep models, and it can search by words. The user sets up the server separately |

## Trade-off Analysis

- "Image and text" is a makeshift way to convey boxes to models not trained on them, and how well it works is not guaranteed. The docs describe wording that works well and the fact that it may not work. The screen shows that this delivery method is used.
- Because detection uses only a VLM, detecting automatically requires a VLM connection. An external VLM means sending images outside, and it costs money. A local VLM sends nothing outside, but takes the effort of setting up a separate server. Detection is a first draft for adding boxes, and boxes can be drawn by hand without it, so this difference is only one of convenience.
- Detection results are saved per Asset, so showing the candidates for the same image again costs nothing. It adds one table, which has to be included in the processing that physically deletes an Asset. It is kept to 20 detections per Asset.
- Create Bounding Boxes in ComfyUI was added to the core only recently, and the form of its values may change. At the later stage, keep the form of the insertion in one place, and make it fail visibly if the form changes.

## Consequences

- Run gets one more column (`run.regions`; migration). There is one more table, for the detection history (`asset_region_detection`; migration). There is one more Asset kind (`regions`). The places that enumerate kinds are updated.
- ADR-0051 gets one more purpose (`region_detection`). It only adds a value, so the version of the Mod contract does not go up (the rule in docs/mods.md).
- No new place for models and no new downloads are added.
- When a new provider (such as FLUX 3) is added, the way of passing boxes only needs to be added as a conversion.

## Action Items

Stage 1 (OpenAI):

1. [ ] Data and records: `RunCreateRequest.regions`, `run.regions` (migration), the Asset kind `regions`, validation, and restoring on re-run.
2. [ ] Delivery: the fields in `capabilities()`, and "image and text" (drawing boxes on the server, the wording of the added text, the limit on the number of inputs). Test the drawing and wording with `quality=low`.
3. [ ] Detection: choosing a connection (admin settings, `register_usage`), structured outputs, the `region_detection` entry point, `POST /api/assets/{id}/regions/detect`, and Fake detection.
4. [ ] Frontend: the region editing screen (boxes, numbers and colors, cards, Move, detection candidates, touch) and the entry from the form.
5. [ ] Docs (`docs/regions.md`), additions to ADR-0001, 0003, and 0051, and the README.

Later stages:

6. [x] The `bounding_boxes` binding for ComfyUI (the rule table in ADR-0052, reading, validation), and the blank canvas for Runs without input images (section 6; decided 2026-10-21). On 2026-10-21, we confirmed on a real ComfyUI (MOSS-Image Layout Prompt) that swapping the positions of boxes with the same seed swaps the positions of the objects.
7. [ ] Local VLM (reading JSON leniently, treating responses that do not have the shape of the schema as errors, and an output limit. No choice of coordinate form is added. Tested locally on 2026-10-24).
8. [ ] MCP tools.
