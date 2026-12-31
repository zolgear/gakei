# Connect to Stable Diffusion WebUI

English | [日本語](ja/sdwebui.md)

GAKEI can generate images by calling the HTTP API (`/sdapi/v1/*`, "the A1111-compatible API" below) of the Stable Diffusion WebUI family (AUTOMATIC1111, Forge, and so on). The results appear in the same history, lineage, and viewer as images from OpenAI or ComfyUI. The design is in [ADR-0038](adr/0038-sd-webui-provider.md).

For users, this is an **experimental feature**. It is tested mainly with Forge and AUTOMATIC1111. Other implementations (reForge, SD.Next, and so on) can be used as far as they work through the A1111-compatible API.

## What you can do

- Choose a WebUI checkpoint as the "Model" and generate from a prompt (Generate; txt2img in the WebUI)
- Choose one input image and redraw it (Edit; img2img in the WebUI). If you paint a mask, only that area is redrawn (inpaint)
- Set the negative prompt, sampler, scheduler, steps, CFG scale, seed, size (multiples of 8, up to 2048px on the long edge; see the next item), count (1 to 8), batch count (1 to 16), VAE, and Clip skip (1 to 12, default 1)
- **Size:** width and height are multiples of 8, with a long edge of up to 2048px, a total of 256×256 to 2048×2048 pixels, and an aspect ratio of 1:4 to 4:1. If you enter a value in the form that is not a multiple of 8, it is **rounded down to a multiple of 8** when you leave the field (803 becomes 800; the rounded value is also what is sent). The WebUI accepts dimensions that are not multiples of 8 but rounds them down internally before drawing. GAKEI rounds first so that the value sent, the run's `params`, and the dimensions of the output image all match. A size that is not a multiple of 8 sent through the API or MCP returns 422.
- **Clip skip** (`clip_skip`) is how many of the last layers of the text encoder to skip (1 skips none). As with the VAE, GAKEI does not rely on the WebUI's setting and sends the value every time (`override_settings.CLIP_stop_at_last_layers`; the WebUI's setting is restored after the run).
- **Batch count** (`n_iter`) is the WebUI's Batch count: how many times to repeat a batch of "Count" (`batch_size`) images. One run produces **count × batch count** images, up to 64 (combinations above that return 422). In the form it is next to the count, with the total number of images below (a warning in red if it is over 64). The number of images drawn at once, which determines VRAM use, is set by the count. If you run out of VRAM, lower the count and raise the batch count. The WebUI adds 1 to the seed for each image (you can see each image's seed in the run details). The time limit for one run (600 seconds by default) applies to the whole run, so extend it when you draw many images. When you use "Generate all combinations" of Dynamic Prompts, the WebUI does not use the batch count, so it is disabled, like the count (GAKEI sends `n_iter` as 1).
- **Repeat** (a GAKEI feature, common to all providers; [ADR-0042](adr/0042-repeat-runs.md)) is how many runs to queue with the same settings (1 to 20). In the form it is next to the count and batch count. When it is 2 or more, the total below is shown as "images per run (count × batch count) × repeat", and the generate button gets "×N". It differs from the batch count as follows.
  - **Batch count** calls the WebUI API once, and everything comes back together when all of it is done. Because it is a single run, you cannot see any image until all are finished, a failure partway loses all of them, and you cannot stop it partway. In return, it is fast.
  - **Repeat** creates separate runs and executes them in order. Results appear in the result area as each run finishes, you can cancel the ones still queued, and each has its own record. However, the API is called for each run. If you use a checkpoint other than the one selected in the WebUI, the checkpoint is switched and restored every time (`override_settings_restore_afterwards`), which makes it slower than the batch count.
  - Use the batch count when you need speed, and repeat when you want to check images one by one or be able to stop partway. You can also combine them.
  - If the seed is "Fixed", each run after the first starts its seed further ahead by the number of images per run (with count 2 × batch count 3 and seed 10: 10, 16, 22, ...). Past the upper limit (2^32 - 1), it wraps around to 0. If the seed is "Random", GAKEI chooses one for each run. You can see the seed each run used in the run details. The repeat number itself is not kept in the run record (nor in parameter sets, nor when you open the form again with the same settings).
- Draw at a lower resolution, then upscale and redraw (Hires. fix; Generate only; see the section below)
- See the progress and intermediate images while a run is in progress
- Load the generation info embedded in an image made with the WebUI into the form (like "PNG Info" → "Send to txt2img" in the WebUI; see the section below)

The checkpoint is switched only for that one run, and the WebUI's setting is restored afterwards (`override_settings_restore_afterwards`). This does not leave the selection changed for people who use the WebUI directly. The WebUI does not save images to its output folder either (`save_images` is sent as false). GAKEI holds the originals.

For a LoRA, write `<lora:name:weight>` in the prompt, and it reaches the WebUI as is. If you do not remember the name, press "LoRA" below the prompt field to choose from the LoRAs on the connected WebUI (next section). GAKEI does not manage LoRA files.

## Choose a LoRA and add it to the prompt

When an SD WebUI model is selected, "LoRA" appears in the row of actions below the prompt field (ADR-0038, section 8).

1. Press "LoRA" to see the LoRAs on the connected WebUI (a full-screen sheet on narrow screens). You can search by name (an alias is shown too, if there is one).
2. On the right of each row is the base model, as far as the training record shows it: **SDXL / SD1.5 / Unknown**. The API does not tell GAKEI the base model of a checkpoint, so GAKEI does not hide LoRAs that do not match or warn about them. An SD1.5 LoRA used with an SDXL checkpoint has no effect or breaks the image, so use this label when you choose.
3. Choose a LoRA, set the weight (default 1.0, in steps of 0.1, from -2 to 2), and press "Add to prompt". `<lora:name:weight>` is added to the end of the prompt (the separating comma is inserted automatically). The name is the WebUI's `name`. In tag mode (ADR-0039), a LoRA becomes one chip.
4. **Suggested trigger words** are up to 20 tags from the LoRA's training data (`ss_tag_frequency`), most frequent first. Tap one to add it to the prompt. Parentheses are escaped as `\(` `\)`, as with suggestions in tag mode. LoRAs without a training record have none. The suggestions are hints and are not necessarily the trigger words the author chose.

- Like the list of checkpoints, the list is cached for about 60 seconds. After adding a LoRA to the WebUI, an admin presses "Reload lists" (which also calls the WebUI's `refresh-loras`). When the list is empty, admins also see "Reload lists" in the dialog.
- Of what it receives from the WebUI, GAKEI returns only names, aliases, base models, and suggested trigger words to the UI. It does not return the location of LoRA files or training metadata (such as paths in the trainer's environment and comments).
- The LoRA stays in the run as part of the prompt. The `Lora hashes` that the WebUI writes into the generation info are recorded as before.
- Not planned: LoRA preview images, per-block weights, managing LoRA files, and choosing LoRAs in ComfyUI.

## Hires fix

With Generate (txt2img), you can draw at a lower resolution, upscale, and redraw (ADR-0038, section 10). This is the WebUI's Hires. fix. A typical use is to draw at around 1024 with SDXL and then upscale 1.5 to 2 times. It is not available for Edit (img2img).

- Turn on **Hires fix** (`hires`, off by default) to use the following settings (they are disabled in the form while it is off).
  - **Upscaler** (`hr_upscaler`): the upscaling method. The choices come from the connected WebUI, with the Latent family (`Latent` and so on) first, followed by `Lanczos`, the ESRGAN family, and others. The default is `Latent` if it is in the list. `None` in the WebUI's list is not shown. With the Latent family, the image tends to break unless the denoising strength is high (0.5 or more).
  - **Upscale by** (`hr_scale`, 1 to 4 in steps of 0.05, default 2): the factor applied to the first-pass size. "Upscaled to W×H" is shown below this field in the form. **The upscaled long edge can be up to 4096px** (above that, the run cannot start; the first-pass size can be up to 2048px on the long edge).
  - **Hires steps** (`hr_second_pass_steps`, 0 to 150, default 0): the number of steps for the redraw after upscaling. 0 uses the same number as the main steps.
  - **Denoising strength** (`hr_denoising_strength`, 0 to 1, default 0.5): how much to redraw after upscaling. It is sent to the WebUI as `denoising_strength`.
  - **Hires CFG Scale** (`hr_cfg`, 1 to 30; Forge only): the CFG scale for the redraw after upscaling. If it is not set, the main CFG scale is sent (Forge's default is 1.0, so sending nothing would redraw at CFG 1).
  - **Hires prompt** (`hr_prompt`) and **Hires negative prompt** (`hr_negative_prompt`): prompts used only for the redraw after upscaling. **If empty, they are the same as the main prompt (negative prompt)** and are not sent to the WebUI. You can switch between "Text" and "Tags", as in the prompt field.
- The output image has the upscaled dimensions. The width and height in the WebUI's generation info (`info`) stay at the first-pass size.
- For Forge, GAKEI always sends the option to use the same modules (VAE and so on) in the second pass as in the first (`hr_additional_modules: ["Use same choices"]`). Forge fails without it. The VAE chosen for the first pass is used as is.
- There is no way to give the upscaled dimensions directly (`hr_resize_x` / `hr_resize_y`) or to use a different checkpoint or sampler for the second pass only.
- "Upscaled to W×H" is the first-pass size multiplied by the factor and rounded down, then rounded down again to a multiple of 8. It matches the dimensions of the actual output (the same calculation as the WebUI: 512×768 at 1.5 times is 768×1152, and 1000×600 at 1.3 times is 1296×776). The 4096px limit on the long edge is checked against this value too.
- If the list of upscalers cannot be loaded from the connected WebUI, the Hires fix settings are not shown. Use "Reload lists" to load the list again.
- When Hires fix is off, its values are not sent to the WebUI (it is also off by default in the WebUI API). The values sent are kept in `sdwebui_request`.

## Load an image's generation info into the form

Images made with the WebUI (A1111 format) have the prompt and settings (`parameters`) embedded. You can load them into the SD WebUI generation form (ADR-0038, section 9). There are two ways to do this. SD WebUI must be enabled.

- **"Load settings from image" in Studio** (in the "Parameter sets" menu of the prompt field; shown whichever provider is selected): opens a dialog. The same dialog also reads images made with GAKEI and ComfyUI. Press "Choose file", drop an image onto the dialog, or paste one (Ctrl+V) while the dialog is open. Dropping onto the form and pasting into the prompt field still add an input image, as before. **The image is not saved** (it does not go into the stock either; the server reads only the generation info in memory and discards the image). The size limit is the same as for uploads.
- **The viewer, for an image in the stock**: if the generation info is in A1111 format, "Load into SD WebUI form" appears under "Generation info embedded in the image (unverified)". Press it to go to Studio and load the info.

Loading switches the provider to SD WebUI and replaces the prompt and parameters with the image's generation info. If the current prompt is not empty, GAKEI asks before replacing it.

- **What is loaded:** the prompt and negative prompt, steps, sampler, scheduler (converted from the display name in the generation info, such as `Automatic`, to the WebUI's name), CFG scale, seed, size (rounded down to a multiple of 8: 803x601 becomes 800x600, and the notice tells you it was rounded; if the result does not fit the size limits, it is not loaded), `Clip skip` (if it is 1 to 12), `Batch size` and `Batch count` (as the count and batch count, only if they are within range; `Batch pos`, the position of a single image, is not listed), and VAE (only if it is in the connected WebUI's list; names without an extension, such as Forge's `Module 1: name`, are also looked up). Older A1111 notation with the scheduler after the sampler, such as "DPM++ 2M Karras", is split into the two.
- **Checkpoint:** GAKEI looks for a checkpoint on the connected WebUI by the name in `Model`, and if there is none, by `Model hash` (this finds renamed files too, if the WebUI has already computed the hash). If it is not found, the model is not changed, and a note in the notice tells you. `Model hash` and `VAE hash` are used only for matching, so they are not listed under "Items not loaded", whether a match was found or not.
- **Hires fix:** if the info has `Hires upscale` (the factor) and Hires fix is available on the connected WebUI, Hires fix is turned on and these are loaded: the factor, `Hires steps`, `Hires upscaler` (only if it is in the connected WebUI's list), `Hires CFG Scale` (Forge only), and `Denoising strength` (the strength of the redraw after upscaling). `Hires prompt` / `Hires negative prompt` are loaded into "Hires prompt" and "Hires negative prompt" only if they differ from the main prompt (negative prompt), ignoring leading and trailing whitespace. If they are the same, the fields stay empty (which means the same as the main one). For images made with explicit upscaled dimensions (`Hires resize`), or with a different checkpoint or sampler for the second pass only, those items are not loaded.
- **Dynamic Prompts:** if the info has `Template` (the prompt before expansion) and the connected WebUI has Dynamic Prompts, the unexpanded prompt is loaded and Dynamic Prompts is turned on. If the WebUI does not have it, the expanded prompt is loaded.
- LoRAs are loaded as they are, as `<lora:…>` in the prompt.
- Parameters that are not in the generation info (for example, when no count or batch count is written) go back to the same initial values as a new form. **Input images are not changed** (if there is an input image, the form stays an Edit form).
- Items that could not be loaded (`Hires resize`, `Hires checkpoint`, `Hires sampler`, and so on; `Denoising strength` or `Hires prompt` in an image made without hires; ADetailer and ControlNet items; and so on) and notes (such as a checkpoint that was not found) are listed in a notice at the top of the form. The notice also shows the source (`Version` in the generation info, which is the WebUI version). Close it with ×. "New" clears it too.
- Not planned: loading generation info from other tools such as NovelAI, and loading into img2img (like "Send to img2img" in the WebUI).

## Redraw from an input image (img2img and inpaint)

Choosing one input image in Studio makes the run an Edit, which calls the WebUI's img2img. Only one input image is allowed (you cannot choose two or more).

- **A mask is optional.** Only the area painted in the mask editor (the transparent area in a GAKEI mask) is redrawn. Without a mask, the whole image is redrawn.
- GAKEI's mask (transparent = area to redraw) is converted to the WebUI's form (a black-and-white PNG where white = area to redraw) only when it is sent. Soft edges (partial transparency) are passed on as shades of gray. The originals of the input image and the mask are not changed.
- If you set **Size** to "Unspecified (auto)", the image is drawn at the size of the input image (scaled down to fit 2048px on the long edge if needed, and rounded down to a multiple of 8). When you add an input image and have not changed the size yourself, the form switches to "Unspecified (auto)" automatically, so that the default of 1024 × 1024 does not distort the input's aspect ratio. If you set a size whose aspect ratio differs from the input image, "Resize mode" decides how to fit it (Just resize, Crop and resize, or Resize and fill).
- **Denoising strength** (`denoising_strength`, default 0.75) is how much of the source image to redraw. As a guide, 0.3 to 0.5 touches up colors and details, 0.6 to 0.8 redraws while keeping the composition, and 0.9 or more keeps almost nothing of the source image.
- Settings used only when there is a mask (disabled in the form without one):
  - **Mask blur** (`mask_blur`, default 4px): the width over which the edge is blended.
  - **Masked content** (`inpainting_fill`, default "Original"): what the area to redraw starts from. Use "Original" to build on the source image, and "Latent noise" or "Fill" to draw something completely different.
  - **Inpaint only the masked area** (`inpaint_full_res`, off by default): crops the masked area (and the padding around it), draws it enlarged to the output size, and puts it back into the source image. Use it to redraw a small area, such as a face or a hand, in detail. The padding is "Padding for masked area" (`inpaint_full_res_padding`, default 32px).
- The negative prompt, sampler, steps, CFG scale, seed, VAE, Clip skip, count, batch count, and Dynamic Prompts (if the WebUI has it) work as in Generate.
- In the lineage, the primary parent of the output is the input image. The mask is also kept as an input of the run.

## Start the WebUI

**Start the WebUI with `--api`.** Without it, the API (`/sdapi/v1/*`) does not exist even though the WebUI's own screen works, and GAKEI reports "The SD WebUI API was not found (404)".

```bash
# Example (how to start it depends on the WebUI; add this to COMMANDLINE_ARGS in webui-user.sh / webui-user.bat, for example)
--api
```

### Basic authentication (`--api-auth`)

When you expose the WebUI to a LAN, you can protect the API with Basic authentication by using `--api-auth`.

```bash
--api --api-auth username:password
```

- The format is **`username:password`** (separated by a colon). If the format is wrong, Forge starts only its screen, and the API stays at 404 (an error appears in the startup log). If the connection test returns 404, check the startup log.
- In GAKEI, enter the same username and password under "Credentials" in Settings → SD WebUI. The values are saved in `DATA_DIR/secrets.json` and never appear in the UI or in API responses (the UI shows only "Set").
- You cannot write `username:password@` in the URL.
- The credentials are sent only to the same origin (scheme, host, and port) as the connection they were saved for. If you change to a URL with a different host or port, enter the credentials again (if the new WebUI needs no authentication, delete the credentials first). If only the path changes within the same origin, you do not need to enter them again.
- If the credentials are missing or wrong, the connection test reports "The SD WebUI API requires Basic authentication, or the credentials are wrong (401)".

## Connect from GAKEI

1. Open Admin settings → SD WebUI (`/settings/sdwebui`).
2. Enter the WebUI's URL (for example, `http://127.0.0.1:7860`) and press "Test connection". GAKEI shows whether it is Forge or AUTOMATIC1111, and the number of checkpoints.
3. Press "Connect" ("Switch to this URL" when you are changing the URL). No restart is needed. "SD WebUI" appears among the providers in the generation form.

- The environment variables `SDWEBUI_URL` and `SDWEBUI_TIMEOUT_SECONDS` are used only as initial values, as long as nothing has ever been set in the UI ([configuration.md](configuration.md)).
- The time limit for one run is 10 minutes by default. You can change it on the same page (1 to 180 minutes).
- After adding checkpoints or LoRAs to the WebUI, press "Reload lists" (it calls the WebUI's `refresh-checkpoints` and `refresh-loras`, and reloads GAKEI's lists too). The lists are cached for about 60 seconds.
- While an SD WebUI run is queued or running, you cannot change the connection or the credentials (nor disable or disconnect it).

### Disable / enable

To stop using the WebUI temporarily, press "Disable". The URL, credentials, and time limit are kept, but the connection is not used.

- While it is disabled, "SD WebUI" does not appear among the providers in the generation form. GAKEI does not contact the WebUI either (to check that it is reachable, or to list checkpoints and LoRAs).
- The disabled state is saved as a setting. It stays disabled after a restart, and the environment variable `SDWEBUI_URL` does not enable it.
- While it is disabled, you can still view and change the URL, credentials, and time limit (it stays disabled). You can also press "Test connection" (this only tests; it stays disabled).
- Press "Enable" to connect with the same settings. No restart is needed.
- Past runs and their display in the history and lineage do not change.
- "Disconnect" deletes the URL. Disconnect when you no longer use the WebUI, and disable it to stop temporarily.

## Choosing a VAE

You choose the VAE **for each run**. The default is "Built into the checkpoint".

The WebUI keeps its VAE setting when you switch checkpoints. For example, if you draw with an SD1.5 checkpoint while an SDXL VAE is still selected, the image breaks. GAKEI sends the VAE every time (`forge_additional_modules` for Forge, `sd_vae` for AUTOMATIC1111) and restores the WebUI's setting after the run.

- For checkpoints with a built-in VAE, leave it at "Built into the checkpoint".
- For checkpoints without a built-in VAE, choose one that matches the type (SD1.5, SDXL, and so on).
- The choices are the VAEs on the connected WebUI (for Forge, those in the `VAE` folder).

Checkpoints that load a separate text encoder, such as Flux, are not supported (whether they work depends on the WebUI's settings).

## When the image was not drawn with the chosen checkpoint

If the WebUI is given a checkpoint name it does not know, it does not return an error. It draws with whatever is currently loaded. GAKEI checks the response to see which checkpoint was actually used. If it is a different one, GAKEI does not import the images and marks the run as failed (`sdwebuiModelMismatch`). After deleting or renaming a checkpoint file, press "Reload lists".

## Running the WebUI on another PC on the LAN

You can run the WebUI on a PC with a GPU and GAKEI on another PC.

- Start the WebUI so that it accepts connections from the LAN (for example, with `--listen`). **Protect it with Basic authentication by using `--api-auth`.** If you expose a WebUI without authentication to a LAN, anyone on the same network can use it.
- When you save a non-loopback URL in GAKEI, check the confirmation box on the screen. A warning also appears in the server log.
- Over `http`, Basic authentication is sent in plain text. Use it only on a network you trust.
- When GAKEI runs in Docker and connects to a WebUI on the same host, use `http://host.docker.internal:7860` (this needs `--add-host=host.docker.internal:host-gateway`; see the Docker section of the README).

## Canceling a run

You can cancel only runs that are still queued inside GAKEI. Runs that the WebUI is already executing are not stopped (the WebUI's interrupt API stops whatever is running, no matter who started it).

## What is recorded

In addition to the values you set, the run's `params` record the following (ADR-0038, section 3).

- `sdwebui_seed`: the seed actually used (GAKEI chooses one if you did not set it)
- `sdwebui_task_id`: the ID used to ask for progress
- `sdwebui_request`: the exact body sent to the WebUI. However, the input image and mask of an Edit (`init_images`, `mask`) are recorded not as base64 but as `{"asset_sha256": ...}` (the sha256 of the original in GAKEI). The images themselves are kept as the run's inputs

Only the server writes items that start with `sdwebui_`. `sdwebui_request` and `sdwebui_task_id` are not among the parameters shown on share pages, and `sdwebui_request` is not included in the lineage embedded in PNGs either (the WebUI itself writes the generation settings into the PNG as `parameters`).

## Not planned, and future work

- Not planned: APIs that are not A1111-compatible, such as InvokeAI, Fooocus, and SwarmUI
- Not planned: settings for extensions (ControlNet, ADetailer, and so on), the refiner, and upscaling (`extra-single-image`). Hires fix supports only a scale factor
- Not planned: downloading or managing checkpoints, LoRAs, or VAEs, and changing the WebUI's settings (you can choose a LoRA from a list and add it to the prompt)
- Not planned: canceling a run that is in progress
- Not planned: multiple WebUI servers
- Not planned: Edit with two or more input images
