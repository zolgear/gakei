# ADR-0038: Add Stable Diffusion WebUI (A1111-compatible API) as a provider

**Status:** Proposed
**Date:** 2026-10-10

## Context

Many users of the local version (ADR-0012) use the Stable Diffusion WebUI family (AUTOMATIC1111, Forge, reForge, SD.Next, and so on) rather than ComfyUI (ADR-0013). When started with `--api`, these expose a common HTTP API (`/sdapi/v1/*`, "the A1111-compatible API" below). Draw Things, KoboldCpp, and others also imitate part of this API.

If GAKEI could call the A1111-compatible API, then, as with ComfyUI, runs on OpenAI's image API and on local models could be handled in the same history, the same lineage graph, and the same viewer. Unlike ComfyUI, it can be used without registering a workflow, just by choosing a checkpoint and entering a prompt.

However, ADR-0001 makes "support for providers other than ComfyUI" a non-goal (Phase 3), and "Not included" in ADR-0013 also has "providers other than ComfyUI". This ADR changes both.

What is used from the A1111-compatible API (as of 2026-10-10; to be checked again in the Forge and A1111 source during implementation):

- `POST /sdapi/v1/txt2img` and `POST /sdapi/v1/img2img`. The body is JSON, with input images and masks in base64. The response has `images` (an array of base64) and `info` (a JSON string with `seed`, `all_seeds`, `infotext`, and so on).
- `GET /sdapi/v1/progress` (`progress`, `eta_relative`, `state`, and `current_image` (the image in progress, base64)). It returns the progress of whatever is running in the WebUI now, no matter who started it.
- If the execution is given an ID with `force_task_id` in the body, `POST /internal/progress` (`id_task`, `live_preview`) returns the progress of that execution only (`active`, `queued`, `completed`, `progress`, `live_preview`). `/internal/*` is the internal API used by the WebUI's own pages and is not as stable as `/sdapi/v1/*`. `--api-auth` does not apply to `/internal/*` (confirmed on Forge). GAKEI sends the same credentials to both.
- `GET /sdapi/v1/sd-models`, `/samplers`, `/schedulers`, `/options`. Forge has no `/sdapi/v1/sd-vae`; it handles VAEs and text encoders with `/sdapi/v1/sd-modules` and the `forge_additional_modules` setting.
- Passing a name that is not in the list to `override_settings.sd_model_checkpoint` does not cause an error; the image is drawn with the checkpoint currently loaded in the WebUI (confirmed on Forge; the response is 200). What it was drawn with can be seen in `sd_model_name` in `info`.
- Switching the checkpoint leaves the VAE (`forge_additional_modules` on Forge, `sd_vae` on A1111) as set in the WebUI. On a WebUI with an SDXL VAE selected, switching to an SD1.5 checkpoint gives broken images (confirmed on Forge). The VAE can also be changed for one execution with `override_settings`, and `override_settings_restore_afterwards` puts it back.
- `save_images` in the body defaults to false, and executions from the API are not saved in the WebUI's output folder. Forge also accepts `distilled_cfg_scale` for Flux (A1111 does not have it).
- `override_settings` (changes `sd_model_checkpoint` and others for that one execution) and `override_settings_restore_afterwards`.
- In the img2img mask, **white is the area to redraw** (when `inpainting_mask_invert = 0`). This is the opposite of GAKEI's convention (alpha = 0 is the area to edit, the same as OpenAI's Edit).
- The WebUI embeds the generation settings in output PNGs as the `parameters` text. GAKEI can already read this through ADR-0018.
- If it is started without `--api`, `/sdapi/v1/*` returns 404 (sometimes only routes added by extensions remain). With `--api-auth user:pass`, the API requires Basic authentication.

## Decision

### 1. Scope

- The only target is **one WebUI that exposes the A1111-compatible API**. The provider ID is `sdwebui` and the display name is "SD WebUI". The main targets for checking are Forge and AUTOMATIC1111; other implementations are treated as "usable if they work within the compatible range" (there is no individual support).
- Tools with a different API, such as InvokeAI, Fooocus, and SwarmUI, are not covered.
- **Disabled by default.** It is enabled by entering the endpoint in the admin settings (section 6). It can be enabled at the same time as ComfyUI and OpenAI, and is chosen per Run (ADR-0013 section 2 is used as is). Lineage connects across providers.
- For users, it is shown as an **experimental feature**, the same as ComfyUI.
- There are two operations.
  - **Generate:** `txt2img`.
  - **Edit:** `img2img`. One input image and an optional single mask.

### 2. Models and parameters

- **Model = checkpoint.** The list from `GET /sdapi/v1/sd-models` is presented as the models in capabilities. At execution, it is specified with `override_settings.sd_model_checkpoint`, together with `override_settings_restore_afterwards = true`, so that a GAKEI run does not permanently change the selection of someone using the WebUI's own screen.
  - **The VAE is specified every time with the parameter `vae`.** The choices are "Built into the checkpoint" (the default) and the list of VAEs on the server (`/sdapi/v1/sd-modules` on Forge, `/sdapi/v1/sd-vae` on A1111). It is not left to the WebUI's setting, because a leftover VAE that does not match the type of checkpoint (SD1.5, SDXL, and so on) gives broken images. How it is sent depends on the server (if `/options` has `forge_additional_modules`, treat it as Forge and use `forge_additional_modules`; otherwise use `sd_vae`).
  - A checkpoint name that is not in the capabilities list is rejected with 422. After execution, if `info.sd_model_name` differs from what was specified, the image is not ingested and the Run becomes `failed` + `sdwebuiModelMismatch`. This is because the WebUI silently ignores unknown names and draws with a different checkpoint.
  - Checkpoints that load a text encoder separately, such as Flux, need more than a VAE, so they are not covered by this ADR (whether they work depends on the WebUI's settings).
  - Switching checkpoints can take tens of seconds. No switch happens while consecutive executions use the same checkpoint (this is the WebUI's behavior). GAKEI does nothing special such as reordering.
  - The list comes from the server, so when it cannot be reached, no model choices are shown (the whole provider becomes unavailable for selection). The list is cached only briefly, and the settings page has "Reload lists".
- The parameters are **a fixed definition in GAKEI** (there is no registration as with ComfyUI).
  - Common: `negative_prompt`, `sampler_name`, `scheduler`, `steps`, `cfg_scale`, `seed` (the same seed field as in ADR-0013 section 8), `width` / `height`, `batch_size` (GAKEI's count `n`).
  - Edit only: `denoising_strength`, `resize_mode`. With a mask: `mask_blur`, `inpainting_fill`, `inpaint_full_res`, `inpaint_full_res_padding`. If these are specified for a Run without a mask, return 422 instead of silently dropping them (in capabilities they are marked `mask_only`, and the form disables them while there is no mask).
  - If no size is specified for Edit, use the dimensions of the input image, fitted within a long edge of 2048px with the aspect ratio kept, and rounded down to multiples of 8.
  - The choices for `sampler_name` and `scheduler` come from the server. If they cannot be fetched, the fields are not turned into free text but hidden (left to the WebUI's defaults).
  - Sizes are multiples of 8 with a long edge of up to 2048px (large sizes easily run out of VRAM on the WebUI side; this is separate from the 3840px of ADR-0004). The WebUI accepts dimensions that are not multiples of 8, but internally rounds them down to multiples of 8 when drawing (confirmed on Forge: sending 803×601 gives an 800×600 image, while the infotext says 803x601). So GAKEI **rounds down to multiples of 8 before sending** (amended 2026-10-10; it was once decided to "send as is", but at the user's decision this was aligned with how the API behaves, so that the sent value, the Run record, and the image dimensions match). Values entered in the form, values loaded by section 9, and the automatic size for Edit are all rounded down. The server returns 422 for sizes that are not multiples of 8.
  - **Batch count:** add the parameter `n_iter` (1 to 16, default 1) (added 2026-10-10). The WebUI treats `batch_size` images (GAKEI's count `n`) as one batch and repeats it `n_iter` times. One Run outputs at most `n × n_iter` images, up to a limit of 64 (combinations above that return 422). The WebUI increments the seed for each image (`all_seeds`). In the form it is next to the count, with the total number of images shown. For combinatorial generation with Dynamic Prompts, the WebUI does not use the batch count (section 7), so it is disabled, like the count. The time limit for one execution (section 6) does not change.
  - **Clip skip:** send the parameter `clip_skip` (1 to 12, default 1) every time as `override_settings.CLIP_stop_at_last_layers` (added 2026-10-10). As with the VAE, leaving it to the WebUI's settings would make the Run record differ from what actually happened.
- `save_images` is sent as false. GAKEI holds the originals (ADR-0004).
- **Not sent:** `distilled_cfg_scale` (a Forge-only item), `alwayson_scripts` other than the extensions whose support is decided in section 7 (extensions such as ControlNet), refiner, and `script_name` (hires fix is supported in section 10). LoRAs written in the prompt as `<lora:name:weight>` reach the WebUI as they are (GAKEI neither interprets nor manages them; the non-goal "LoRA management" of ADR-0001 does not change).

### 3. The Run record (`run.params`)

To keep rule 4 of ADR-0003 (`params` stores the values sent to the API as they are), as with ComfyUI, **the body to send is finalized when the Run is created and stored in `run.params`.**

- In addition to the values the user specified, the server adds the following.
  - `sdwebui_seed`: chosen by the server if not specified (below 2^32, the range of WebUI seeds). `-1` (random on the WebUI side) is not sent, because the record would differ from what actually happened.
  - `sdwebui_task_id`: the ID to send as `force_task_id` (`gakei-` + a new UUID, because the Run has no ID yet at the time of `finalize_params`).
  - `sdwebui_request`: the exact body to send. However, `init_images` and `mask` do not hold base64 and are replaced with `{"asset_sha256": ...}`. The input images are recorded in `run_input`, so they are assembled from there at execution.
- Only the server writes items starting with `sdwebui_`. If a client sends one, return 422.
- `all_seeds` and `infotext` (of the first image) from `info` in the response go into `usage`. `provider_request_id` holds `sdwebui_task_id`. No cost is shown.
- The storage folder (ADR-0026) is `assets/sdwebui/{checkpoint name}/...`. In the checkpoint name, characters that cannot be used in folder names are replaced, and the extension and the hash notation (`[abcd1234]`) are removed.

### 4. Execution

- It runs on the per-provider execution lane (ADR-0013 section 5), serially within the same provider.
- `txt2img` / `img2img` are long requests that do not return until the response is ready. Meanwhile, query `POST /internal/progress` with `sdwebui_task_id` once a second and send `progress` as SSE `progress` events. If there is a `live_preview`, send it through the existing mechanism for partial images (at most once every 0.5 seconds; it does not become an Asset; ADR-0005). While waiting for its turn inside the WebUI (`queued`), show it as waiting.
  - On implementations where `/internal/progress` is not available (404 and so on), switch to `GET /sdapi/v1/progress`. This can include the progress of someone using the WebUI directly, so treat it as approximate.
  - Progress is used only for display, not for the result of the Run.
- **The mask is converted only when sending.** From GAKEI's mask (alpha = 0 is the area to edit), make and send a black-and-white PNG in which white is the area to edit. The original of the Asset does not change (ADR-0004).
- Outputs become Assets in the order of `images` (`output_index`). Auxiliary images that the WebUI may add to the response are not ingested. The grid at the beginning is skipped with `info.index_of_first_image` (a WebUI with `return_grid` enabled puts a grid first), and of the rest, anything beyond `batch_size` is discarded.
- **Only waiting (`queued`) Runs can be canceled.** `POST /sdapi/v1/interrupt` stops whatever is running in the WebUI, no matter who started it, so it is not used (the same reason as ADR-0013 section 5).
- Runs interrupted by a restart become `failed` + `interrupted` (ADR-0008). At startup, `queued` Runs of providers that are not enabled become `failed` + `providerUnavailable` (the same as ADR-0013).

### 5. When it cannot connect, and when it fails

- When it cannot connect, **return 409 without creating a Run** (the same as ADR-0013 section 6). The check is `GET /sdapi/v1/options` with a short timeout, and its result is cached for a few seconds.
- `GET /api/capabilities` does not wait for the connection check or for fetching lists such as checkpoints (added 2026-10-11; the same as ADR-0013 section 6). It returns the values at hand, and if they are old or missing, fetches them again in the background (only one at a time each for the check and the lists). If they have never been fetched, it waits only briefly (0.2 seconds), and if that is not enough, it returns empty models with `available: false` and `checking: true` (the frontend does not reset the selected model to the default, and reads again a little later). The cache times (a few seconds for the check, 60 seconds for the lists, a few seconds for a failure to get the lists) do not change. Creating a Run, finalizing the body to send, checking the status in the settings page, and testing the connection still query on the spot.
- When `/sdapi/v1/*` returns 404 in the connection test, guide the user with "Check that the WebUI was started with `--api` and that there are no API errors in its startup log". If the format of `--api-auth` is wrong (not `user:pass`), Forge starts only its UI and the API keeps returning 404 (confirmed on a real one on 2026-10-10). For 401, say that Basic authentication credentials are needed (or are wrong).
- Failures after execution are kept as `failed` Runs. The `error_code` values are as follows.
  - `sdwebuiUnavailable`: the connection was lost during execution
  - `sdwebuiValidation`: the WebUI rejected the body (such as 422; a summary of the response goes into `error_message`)
  - `executionError`: failed during execution (500, such as running out of VRAM)
  - `sdwebuiNoOutput`: no image was returned
  - `sdwebuiModelMismatch`: drawn with a different checkpoint from the one specified (section 2)
  - `timeout`: timed out

### 6. Settings

The same form as the ComfyUI settings (ADR-0013 section 7, ADR-0031).

- Add an "SD WebUI" page (`/settings/sdwebui`) to the admin settings. It has the endpoint URL, the connection test (which shows whether it is Forge or A1111 and the number of checkpoints; the version is not shown, because no API gives it safely: `/internal/sysinfo` contains many environment variables and paths, so it is not used), disconnecting, and the time limit for one execution (default 600 seconds). It is stored in `app_setting`. Changes take effect without a restart, and are refused with 409 while an `sdwebui` Run is `queued` or `running`.
- **Disable / Enable (added 2026-10-11):** the same as the item of the same name in ADR-0013 section 7. It stops using the WebUI while keeping the URL, credentials, and time limit; while disabled, it is left out of the model choices and the endpoint is not contacted. Enabling it again connects with the same settings.
- The environment variables `SDWEBUI_URL` and `SDWEBUI_TIMEOUT_SECONDS` are used only as defaults when nothing has ever been set in the UI (the same precedence as ComfyUI).
- URLs are `http` / `https` only. For addresses other than loopback, the page shows a warning and the URL cannot be saved without ticking a confirmation. A warning is also logged on the server. Unlike with ComfyUI, running the WebUI on another PC on the LAN (separating the GPU PC from the GAKEI PC) is officially covered.
- **Basic authentication (`--api-auth`) is supported.** A user name and password can be entered and are stored in `DATA_DIR/secrets.json`. No part of the values appears in the UI or in API responses; only "set" is shown. A URL containing `user:pass@` is not accepted (the same as ADR-0017).
- How it is handled in the main track (Azure) will be decided when work on the main track starts, the same as for ComfyUI.

### 7. Extensions (added 2026-10-10; Dynamic Prompts first)

Among the extensions of A1111-compatible WebUIs, those that run through `alwayson_scripts` **run with the default values of the WebUI's screen** if the API body does not specify them (confirmed with Forge and sd-dynamic-prompts; Dynamic Prompts is enabled by default and expands `{a|b}` for each image). So the effect of an extension appears even if GAKEI does nothing, but the Run does not record what it ran with. Extensions are supported one by one in the following form.

- **GAKEI decides which extensions to support, one at a time (adapters).** The parameters of an extension appear in the form only when its name is in `/sdapi/v1/scripts` on the server. There is no generic form for the arguments of any extension (the meaning of the items is not known; the same reason as option B of section 2).
- **Assembling the arguments:** get the list of arguments (`label` and the default `value`) from `/sdapi/v1/script-info`, **find by label** only the arguments that correspond to GAKEI's parameters and replace their values, and send the rest with their defaults. The order and number of arguments change with the version of the extension, so positions are not hard-coded. If a required label is not found, the extension is treated as an "unsupported version" and its items are not shown.
- **Record:** put the assembled `alwayson_scripts` (script names and all arguments) into `sdwebui_request` (ADR-0003 rule 4). When the server has a supported extension, it is sent explicitly every time, even if the user changes no values. This keeps the Run record consistent with what actually happened, even if the defaults on the WebUI's screen change later.
- **Prompt per output:** record `info.all_prompts` and `all_negative_prompts` from the response, in output order, in `usage` and `run.text_outputs` (ADR-0030; `final_prompt` / `final_negative_prompt` with `output_index`). The UI shows them per Asset as "Expanded prompt". They are recorded for Runs that do not use an extension too, and are not shown when they are the same as the Run's prompt. Whether they are covered by search and automatic titles is decided separately.

#### Dynamic Prompts (sd-dynamic-prompts)

- Parameters: `dynamic_prompts` (enabled/disabled; enabled by default, matching the WebUI's default) and `dynamic_prompts_combinatorial` (make all combinations; disabled by default).
- In combinatorial generation, the WebUI makes as many images as there are combinations, and GAKEI's count (`batch_size`) has no effect (confirmed on Forge: `{red|blue|green}` gives 3 images with a batch of 1 or 2). GAKEI sends a limit (32) in the argument "Max generations" to hold down the number of images. For combinatorial generation, the form says that the count is not used. The number of images is determined by the number of `info.all_prompts` (so that auxiliary images are not mixed in), and up to 32 are ingested (for combinatorial generation, this rule replaces "anything beyond batch_size is discarded" in section 4). The number discarded is recorded in `usage`.
- Not offered: Magic prompt, I'm feeling lucky, Attention grabber (they use external models or the network, or their results are hard to reproduce), Jinja2 templates, and "do not generate images". These are always sent as disabled.
- Wildcards (`__name__`) use the files on the WebUI side as they are. GAKEI does not list them. If one is not found, it stays unexpanded (this can be seen in the expanded prompt).
- On a server without Dynamic Prompts, the items are not shown. `{a|b}` reaches the WebUI as is.

#### Considering other extensions (not built in this ADR)

Candidates are chosen by whether they fit the same adapter form (arguments can be identified by label, and values have simple types) and whether they avoid the non-goals of ADR-0001. ControlNet (needs an input image), ADetailer (comes with detection models), hires fix (a feature of the WebUI itself), and so on are considered individually.

### 8. Choosing LoRAs (added 2026-10-10)

The WebUI loads a LoRA when `<lora:name:weight>` is written in the prompt (section 2). Names are hard to remember and type, so build help for **choosing from the list of LoRAs on the server and putting them in the prompt**. LoRA files are not managed (downloading, deleting, renaming); the non-goal "LoRA management" of ADR-0001 does not change.

What is used from the A1111-compatible API (confirmed on Forge):

- `GET /sdapi/v1/loras` → `[{name, alias, path, metadata}]`. `metadata` is information from training (kohya's `ss_*`, `modelspec.*`), and some LoRAs have none.
  - The base model can be told from `ss_base_model_version` (`sdxl_base_v1-0`, `sd_v1`, and so on) or `modelspec.architecture`, but for many LoRAs it is unknown (about 40% in the environment checked).
  - `ss_tag_frequency` is how often tags appear in the training data, and gives a clue to the trigger words.
  - It also contains information about the environment of the person who trained it, including paths, such as `ss_dataset_dirs` and `ss_training_comment`.
- `POST /sdapi/v1/refresh-loras` reloads the list.

What was decided:

- **API:** `GET /api/sdwebui/loras` (`require_user`). For each LoRA it returns only `name`, `alias` (only when it differs from name), `base_model` (`sdxl` / `sd1` / `null`), and `trigger_tags` (`ss_tag_frequency` summed up, at most 20 in descending order, with `_` turned into spaces). **`path` and other metadata are not returned.** The list is cached like the list of checkpoints, and "Reload lists" reloads the LoRAs too.
- **UI:** put "LoRA" among the actions of the prompt field (only while an SD WebUI model is selected). Choosing from a searchable list, then setting the weight (default 1.0, in steps of 0.1), adds `<lora:name:weight>` to the prompt. Trigger word candidates appear as chips, and a tap adds them to the prompt. In tag mode (ADR-0039), a LoRA becomes one chip.
- **Base model marker:** the list shows SDXL / SD1.5 / unknown. The base model of the checkpoint cannot be known from the API, so LoRAs that do not match are neither hidden nor warned about.
- **Record:** LoRAs remain in the Run as part of the prompt (ADR-0003). `Lora hashes`, which the WebUI puts in the infotext, also remains in `usage` as before.
- Not included: LoRA preview images (`/sd_extra_networks/thumb` is an internal API for the WebUI's screen), weights per block, managing LoRA files, and choosing LoRAs in ComfyUI.

### 9. Loading an image's generation info into the form (added 2026-10-10)

Build an operation equivalent to the WebUI's "PNG Info → Send to txt2img". From the generation info that an A1111-compatible WebUI embedded in an image (`parameters`, already readable through ADR-0018), assemble the values of the SD WebUI generation form.

- **There are two entry points.**
  - **From an image in the stock:** in the viewer of an image whose generation info is in A1111 format (`tool = "a1111"` in ADR-0018), put "Load into SD WebUI form".
  - **Without adding it to the stock:** in the generation form, put "Load settings from image", and pass the image by choosing a file, dropping, or pasting. The server reads only the generation info in memory and **does not save the image** (it stays in no file, DB, or log, and does not become an Asset). The size limit is the same as for uploads.
- **API:** `POST /api/sdwebui/import-params` (`require_user`). The body is an image file (multipart) or an `asset_id` (an Asset the user can see; ADR-0025). The response has the values to put in the form (`model`, `prompt`, `params`), a list of the items that could not be applied (`unapplied`; names and values), and notes (such as a checkpoint that was not found). The mapping is done on the server, because it needs the WebUI's lists.
- **Mapping:**
  - The prompt and the negative prompt. If there is a Dynamic Prompts `Template` / `Negative Template`, use that text from before expansion (section 7).
  - `Steps`, `Sampler`, `Schedule type` (from the display name to the WebUI's scheduler name, ignoring case), `CFG scale`, `Seed`, and `Size` (not applied if it does not fit the size constraints).
  - `Model` is matched against the `model_name` of the checkpoints on the server, and if there is none, `Model hash` is matched against the hashes in `/sdapi/v1/sd-models`. If it is not found, the model is not changed and a note is returned.
  - The VAE (`VAE`, or `Module 1` and so on for Forge) is applied if it is in the server's list of VAEs.
  - `Clip skip` goes into `clip_skip`. `Model hash` and `VAE hash` are used only for matching and do not appear under "Items not loaded" (when the checkpoint is not found, a note says so). `Version` is shown separately as the source.
  - What cannot be applied (hires fix items not built in section 10, such as specifying the enlarged dimensions; the `Denoising strength` of an image without hires; items of ADetailer and ControlNet; and so on) is listed in `unapplied` and shown in the UI as "Items not loaded". LoRAs come in as they are, as `<lora:…>` in the prompt.
- **Applying to the form:** set the provider to SD WebUI and the operation to Generate, and replace the prompt and the parameters (input images do not change). If the current prompt is not empty, confirm before replacing it. When SD WebUI is not enabled, neither entry point is shown.
- Not included: loading from generation info in formats other than A1111 (ComfyUI, NovelAI, and so on), and loading into img2img (the equivalent of the WebUI's "Send to img2img").

### 10. High-resolution assistance (hires fix) (added 2026-10-10)

At first this was "not included", but with SDXL, hires fix (drawing at a lower resolution, then enlarging and redrawing) is used routinely, so it is supported after the user pointed this out. It is used only with txt2img (img2img does not have it).

What is used from the A1111-compatible API (confirmed on Forge):

- In the body of `txt2img`: `enable_hr`, `hr_scale` (scale factor), `hr_resize_x` / `hr_resize_y` (0 uses the scale factor), `hr_upscaler`, `hr_second_pass_steps` (0 is the same as the main pass), `denoising_strength` (strength of the redrawing in the second pass), `hr_cfg` (Forge only), `hr_additional_modules` (Forge only), `hr_checkpoint_name`, `hr_sampler_name`, `hr_scheduler`, `hr_prompt`, `hr_negative_prompt`.
- The list of upscalers is `GET /sdapi/v1/upscalers` (`None`, `Lanczos`, the ESRGAN family, and so on) combined with `GET /sdapi/v1/latent-upscale-modes` (`Latent` and so on).
- **Forge returns 500 if `hr_additional_modules` is not sent** (`argument of type 'NoneType' is not iterable`). `["Use same choices"]` uses the same modules (VAE and so on) as the first pass.
- **`hr_cfg` on Forge defaults to 1.0**, and if it is not sent, the second pass is drawn with CFG 1.
- `width` / `height` in `info` stay at the dimensions of the first pass. The output image has the enlarged dimensions.

What was decided:

- **Parameters (Generate only):** `hires` (enabled/disabled, disabled by default), `hr_scale` (1 to 4 in steps of 0.05, default 2), `hr_upscaler` (the server's list; the default is `Latent` if the list has it), `hr_second_pass_steps` (0 to 150, default 0 = same as the main pass), `hr_denoising_strength` (0 to 1, default 0.5; sent as `denoising_strength` in the body), and `hr_cfg` (Forge only, 1 to 30; if not specified, the same value as the main `cfg_scale` is sent). While `hires` is disabled, the other items are disabled.
- The upscaler choices are the latent modes followed by `/upscalers`, and `None` is not offered (it is plain enlargement, for which `Lanczos` is enough). If neither list can be fetched, the hires items are not shown.
- When `hires` is disabled, neither `enable_hr` nor the hr values are sent. Specifying hr items while it is disabled returns 422 (the same thinking as mask items on a Run without a mask). hr items on Edit, and `hr_cfg` on A1111, also return 422.
- Specifying the enlarged dimensions (`hr_resize_x` / `hr_resize_y`) and items for using a different checkpoint or sampler only in the second pass are not built (only the scale factor is).
- **Second-pass prompt:** add `hr_prompt` and `hr_negative_prompt` (if empty, the same as the main pass; not sent) (added 2026-10-10). The same as the main pass is normally fine, so they stay empty, and loading in section 9 fills them in only when `Hires prompt` / `Hires negative prompt` differ from the main pass.
- **On Forge, always send `hr_additional_modules: ["Use same choices"]`.** The VAE specified for the first pass (section 2) is used as is.
- **Limits on dimensions:** the first pass follows the constraints of section 2 (long edge 2048). After enlarging, the long edge is up to 4096 (scale factors that exceed it return 422). The enlarged dimensions are judged and shown as the ones actually produced: as in the WebUI, `int(dimension × scale)` rounded down to a multiple of 8.
- The sent values remain in `sdwebui_request` as before. Loading in section 9 also puts `Hires upscale`, `Hires steps`, `Hires upscaler`, `Hires CFG Scale`, and `Denoising strength` (for images made with hires) into the form (`Hires resize`, which specifies the enlarged dimensions, and a different checkpoint or prompt go to "Items not loaded").

### 11. Extending loading from an image to GAKEI and ComfyUI images (added 2026-11-01)

Turn the studio's "Load settings from image" of section 9 into an entry point that is not limited to SD WebUI. Select in the form the provider and model that made the loaded image, and reproduce its parameters as far as possible.

- **Entry point:** "Load settings from image" in the studio (choosing a file, dropping, or pasting). It is shown even when SD WebUI is disabled. As in section 9, the image is not saved. "Load into SD WebUI form" in the viewer stays as in section 9.
- **API:** `POST /api/image-settings/import` (`require_user`; the body is only an image file). The response has the source (`source`: `gakei` / `comfyui` / `a1111`), `provider`, `model`, `prompt`, `params`, the items that could not be loaded, and notes.
- **Order of detection:**
  1. **GAKEI images** (the `gakei` chunk of ADR-0014): return the provider, model, prompt, and params of the Run that produced the image at the root (as with "Re-run with same settings", the form removes server-only keys such as `comfyui_*` and fixes the actual seed). Input images are not embedded, so they are not restored. If the chunk has no Run (an upload or a sketch), go on to the next. For a ComfyUI Run whose workflow ID does not exist in this environment, match it with 2.
  2. **ComfyUI images** (the PNG `prompt` chunk; a graph in API format): match against the templates of registered workflows (ADR-0013). Among the workflows for which all nodes of the bindings (prompt, negative, seed, width and height, count) and of the exposed parameters are in the image's graph with the same ID and the same `class_type`, choose the one with the most matching nodes (none is chosen unless at least half of the nodes match). The input values of the bindings and exposed parameters become the form values. Unbound inputs whose value differs from the template (such as the checkpoint name) are listed under "Items not loaded". If no workflow matches, return an error.
  3. **A1111 format** (section 9): the same mapping as section 9. If SD WebUI is not connected, return an error.
- **Applying to the form:** set the provider and model to those of the image, and replace the prompt and the parameters (input images do not change; the operation follows from the number of input images). For GAKEI and ComfyUI images, if that model (workflow) cannot be selected in the current environment, return an error and leave the form unchanged (the A1111 format is loaded without changing the model, as in section 9). Values that are not in the current definition appear under "Items not loaded".
- "It is not loaded into the form" in ADR-0018 section 4 and "ComfyUI's `prompt` chunk is not imported as a workflow" in ADR-0014 do not change. Here, values are only read by checking against registered workflows, and no workflow is created.
- Not included: loading from ComfyUI's `workflow` chunk (UI format), registering workflows automatically, loading from images in the stock (the viewer stays as in section 9), and other tools with formats other than A1111 (such as NovelAI).

### Not included

- APIs that are not A1111-compatible, such as InvokeAI, Fooocus, and SwarmUI
- Items of extensions other than those whose support is decided in section 7 (currently Dynamic Prompts), and `script_name`
- refiner and upscaling (`extra-single-image`). hires fix is supported in section 10 (amended 2026-10-10)
- Downloading or managing checkpoints, LoRAs, and VAEs, and changing the WebUI's settings (`/options`) (help for choosing LoRAs from a list and putting them in the prompt is built in section 8)
- Canceling a running Run (`/interrupt`)
- Several WebUI servers
- Edit with two or more input images

## Options Considered

### Handling the VAE

| Option | Assessment |
|---|---|
| A: Specify it every time with a parameter, "Built into the checkpoint" by default (chosen) | Switching checkpoints does not break images. The Run records which VAE it was drawn with. For checkpoints without a built-in VAE, the user has to choose one |
| B: Leave it to the WebUI's setting | One item fewer, but going back and forth between SDXL and SD1.5 breaks images (confirmed on Forge) |

### Defining the parameters

| Option | Assessment |
|---|---|
| A: GAKEI defines a fixed set (chosen) | The A1111-compatible API has nearly the same items everywhere, so it works without the effort of registration. Items of extensions cannot be offered |
| B: Build the form automatically from the OpenAPI of `/sdapi/v1/txt2img` | Seems able to absorb differences between implementations, but there are over a hundred items, and items with unclear meaning would line up in the form. Validation is hard too |
| C: Register a template of the body to send, as with ComfyUI | Extensions can be used too, but it needs a registration page and effort, and loses the ease of "choose a checkpoint and draw" |

### Handling checkpoints

| Option | Assessment |
|---|---|
| A: Present the list as models and switch for one execution with `override_settings` (chosen) | Can be chosen from GAKEI, and the Run records which checkpoint it was drawn with. The selection on the WebUI's screen is restored too. Switching takes time |
| B: Use only what is currently loaded in the WebUI | Simple and fast, but recording the checkpoint in the Run needs a query every time, and it cannot be changed from GAKEI |

### Receiving progress

| Option | Assessment |
|---|---|
| A: Add `force_task_id` and query `/internal/progress` in parallel with the execution request; if it is not available, `/sdapi/v1/progress` (chosen) | Can show the progress and partial images of its own execution only. `/internal/*` is an internal API, so there is a fallback in case it changes |
| A': Query only `/sdapi/v1/progress` | Needs only the public API, but the progress gets mixed up when it overlaps with an execution by someone using the WebUI directly |
| B: Show no progress | Simple, but nothing can be shown for tens of seconds to several minutes |

### Basic authentication

| Option | Assessment |
|---|---|
| A: Support it and keep the credentials in `secrets.json` (chosen) | A WebUI on another PC on the LAN can be used while protected with `--api-auth` |
| B: Do not support it | Small, but asks users to open a WebUI to the LAN without authentication |

## Trade-off Analysis

As when ComfyUI was added in ADR-0013, this is at the edge of "when in doubt, don't build it" in ADR-0001. It is added nonetheless because the A1111-compatible API is as widely used as ComfyUI for local image generation, and is something many users want to use within GAKEI's history and lineage.

The foundation for several providers (the registry, the shape of capabilities, a lane per provider, the settings mechanism) already exists from ADR-0013, so most of the addition fits within API calls and parameter definitions. Leaving out extensions, hires fix, and cancellation keeps the WebUI-specific processing small.

## Consequences

- In the local version, OpenAI, ComfyUI, and SD WebUI can be used side by side in the same UI, and lineage across providers is kept.
- The A1111-compatible API is removed from the non-goal "support for other providers" of ADR-0001. Others stay in Phase 3.
- Add a note to "providers other than ComfyUI" under "Not included" in ADR-0013 that this ADR took the A1111-compatible API out of it.
- Generalize the mechanism of the ComfyUI connection settings (`comfyui_connection.py`, switching of the registry) so that it can be used per provider.
- Automated tests use only a fake WebUI (HTTP) and do not connect to a real one. Checks on a real one are done by hand.

## Action Items

1. [ ] Amend the non-goals of ADR-0001 and "Not included" in ADR-0013
2. [x] Check the API as of 2026-10-10 on a real Forge (txt2img, inpaint, `/internal/progress`, switching and restoring checkpoints and VAEs, a checkpoint not in the list, `--api-auth`)
3. [ ] Extract the mechanism of the connection settings into a form shared with ComfyUI
4. [x] Build the SD WebUI client and provider (including tests with a fake WebUI; Generate and Edit (img2img and inpaint))
5. [ ] Build the page in the admin settings and the details of the form
6. [ ] Write `docs/sdwebui.md`
7. [ ] Support Dynamic Prompts (section 7; both txt2img and img2img. For img2img, assemble from the script-info for img2img)
8. [ ] Check t2i, img2img, inpaint, switching checkpoints, and Basic authentication by hand on a real Forge
9. [x] Build choosing LoRAs (section 8) (`GET /api/sdwebui/loras`, `refresh-loras` on "Reload lists", and "LoRA" in the prompt field; including tests with a fake WebUI)
10. [x] Build loading an image's generation info into the form (section 9) (`POST /api/sdwebui/import-params`, "Load settings from image" in the studio, "Load into SD WebUI form" in the viewer; including tests with a fake WebUI and a test that the image is not saved. Checking with images from a real WebUI is done separately)
11. [x] Build high-resolution assistance (section 10) (`hires` and `hr_*` for Generate, the list of upscalers, `hr_additional_modules` and `hr_cfg` on Forge, the limit of 4096 on the enlarged long edge, and the mapping for loading in section 9; including tests with a fake WebUI. Checking on a real Forge is done separately)
12. [x] Extend loading from an image to GAKEI and ComfyUI images (section 11; `POST /api/image-settings/import`, "Load settings from image" in the studio)
