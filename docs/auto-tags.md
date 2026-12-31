# Titles and tags (automatic suggestions)

English | [日本語](auto-tags.ja.md)

In GAKEI, you can give images titles and tags and use them to find images in the stock and in search. You can add and edit them in the information panel of the image viewer, or have them suggested automatically (ADR-0024).

Finding images without titles or tags from a description, or listing similar images, is a separate feature: image embeddings ([embeddings.md](embeddings.md)). It is enabled separately from automatic titles and tags.

## Telling automatic and human entries apart

- Automatic tags have a dotted outline, and tags added by a person are filled in. Automatic titles are shown in a muted color.
- Titles edited by a person and tags removed by a person are not overwritten when suggestions run again.
- If sign-in is enabled, only the owner of an image can view and edit its title and tags. The tag list and its counts also cover only the owner's images (ADR-0025).

## Engines

Choose the engines to use on the "Auto titles and tags" page of the admin settings (`/settings/annotation`). All of them are off by default. Changes to the switches, model selection, usage, languages, limit, and threshold do not take effect until you press "Save" at the top of the page (ADR-0031). Downloading or deleting a model and running a batch happen as soon as you press the button. Connections for the LLM and VLM are registered on a separate page, "LLM connections" (see "Connections and usage" below).

| Engine | What it adds | Sent to | Cost |
|---|---|---|---|
| LLM | Titles (inferred from the prompt) | OpenAI-compatible API | Charged per call (low) |
| VLM | Tags. Also titles for images without a prompt | OpenAI-compatible API | Charged per call |
| ONNX tagger (WD Tagger v3) | Tags (in English) | Nowhere (runs inside GAKEI) | Free |

- **The LLM and VLM send prompts and images to the connection you choose.** Set the destination as described in "Connections and usage" below.
- The VLM model must accept image input.
- LLM and VLM calls have an hourly limit (100 by default). Calls are counted per connection, and the same limit applies to every connection. When the limit is reached, suggestions do not fail; they wait until that connection has room again (images that use other connections go ahead).
- **The ONNX tagger** is WD Tagger v3 by SmilingWolf (Apache-2.0). It is made for illustrations and is not suited to photos. The model (about 380MB to 1.3GB) is not included with GAKEI, so download it from Hugging Face with the "Download" button on the settings page. Downloaded models are stored in `DATA_DIR/models/`.

### Connections and usage

For the LLM and VLM, you choose the destination under "Usage" on the "Auto titles and tags" page, from the connections registered on the "LLM connections" page of the admin settings (ADR-0024 section 8, ADR-0032).

- **Connections:** Register them on the "LLM connections" page of the admin settings (`/settings/llm-connections`). They are used not only for LLMs but also for VLMs (models that read images). You can register any number of destinations, each with a name, a base URL, an API style (Responses / Chat Completions), and a key (optional). Use the dialog that opens from "Add endpoint", or from "Edit" on a card in the list.
  - "OpenAI settings" is a built-in connection that uses the OpenAI settings (key and base URL) as they are. Its name, base URL, and key cannot be changed, and it cannot be deleted (the API style, connection type, and structured outputs support can be changed).
  - **Structured outputs:** Choose whether the connection supports responses that follow a JSON schema (Structured Outputs): "Auto" (default) / "Supported" / "Not supported". Region detection (which sends the request without a schema if it is not supported) and "Suggest with assistant" for ComfyUI workflows use this. "Auto" treats only the official OpenAI endpoint as supported, so choose "Supported" when, for example, you reach OpenAI models through an OpenAI-compatible proxy (see the 2026-10-21 addition to ADR-0032).
  - Keys for connections you add are stored in `DATA_DIR/secrets.json`, not in the database. The screen shows only whether a key is set, never any part of it. If you do not set a key, a dummy key is sent (the OpenAI key is not sent).
  - For a server that does not support the Responses API, choose Chat Completions as the API style.
  - Each card shows the features that use the connection ("Auto titles and tags", "Default targets", and so on). A connection that a feature uses cannot be deleted (for automatic titles and tags, this means a connection selected in any cell under "Usage").
- **Default targets:** At the top of the "LLM connections" page, set a connection and model name for "External" and for "Local" (ADR-0063). Automatic titles and tags, the assistant, region detection, and group name suggestions use these unless you choose a connection for that feature.
  - **External:** Used for images made by external image services, and for uploaded and sketched images. If you set nothing, this is "OpenAI settings" with `gpt-6-luna`.
  - **Local:** Used for images made locally. If you do not set it, it is the same as External.
  - Whether an image is external or local depends on the "Connection type" (External / Local) of the image provider that made it (for ComfyUI, the workflow's own value takes priority). ComfyUI is External by default. To send images made with your own ComfyUI to the local target, set the connection type of ComfyUI to "Local".
  - To move to a new model, change only the default targets. Every feature without its own choice follows.
- **Usage:** For titles (LLM) and tags (VLM), you can choose a connection and model name separately for "External images" and "Local images". All of them start as "Default target".
  - When an LLM translates the ONNX tagger's tags ("Tag language"), it uses the pair chosen for that image's title.
  - If you choose a different connection for local images, those images are not sent to the external connection. If that connection fails, GAKEI does not switch to the external one, and the suggestion fails.
  - The record of each suggestion keeps the name of the model that was actually used.
- Whether to use the LLM and VLM, the languages, the hourly limit, and the ONNX tagger are single settings that apply to all pairs. The hourly limit belongs to automatic titles and tags, and "Hourly limit" also shows the number of calls to each connection in the last hour.

**Example: a relay server such as LiteLLM** (one connection offers several models)

1. Register LiteLLM once under "LLM connections" (for example, base URL `http://127.0.0.1:4000/v1` and your LiteLLM key).
2. In the default targets, choose that connection for both External and Local, and change only the model name (for example, `gpt-6-luna` for External and `ollama/qwen3` for Local).

**Example: Ollama** (the connection and model go together)

1. Register Ollama under "LLM connections" (for example, base URL `http://127.0.0.1:11434/v1`, API style Chat Completions, no key).
2. For "Local" in the default targets, choose Ollama and a model that accepts image input (for example, `qwen2.5vl:7b`). Leave External as "OpenAI settings" and set the connection type of ComfyUI to "Local". Images made with OpenAI are then processed by OpenAI, and images made with your own ComfyUI by your own Ollama.
3. To use a different model only for titles, choose Ollama and `qwen3:8b` for titles under "Local images" in "Usage".

If you had set a connection (base URL) and key only for suggestions in an earlier version, they move to a connection named "Annotation only" the first time GAKEI starts after the update, and the cells under "Usage" use it. The destination and model for suggestions do not change.

The "Default" and "ComfyUI images" pairs from earlier versions become the "External images" and "Local images" cells. Where "ComfyUI images" was "Same as default", the "Default" pair is filled in. To have ComfyUI images treated as local, set the connection type of ComfyUI to "Local" (if it stays External, ComfyUI images use the "External images" cells).

### ONNX tagger models and memory

| Model | Download | Approx. memory | Time per image (for reference) |
|---|---|---|---|
| wd-vit-tagger-v3 (Base) | About 380MB | About 0.7 GB | About 3.5 seconds |
| wd-swinv2-tagger-v3 (Base, default) | About 470MB | About 0.8 GB | About 4 seconds |
| wd-eva02-large-tagger-v3 (Large) | About 1.3GB | About 1.6 GB | About 17 seconds |

- **Without a GPU, we recommend wd-swinv2-tagger-v3 (Base).** wd-eva02-large-tagger-v3 needs much more memory to load and takes several times longer per image.
- In earlier versions, the default was wd-vit-tagger-v3. If you downloaded wd-vit-tagger-v3 without ever choosing a model, GAKEI keeps using it after the update. To switch, choose the model again in the admin settings.
- The memory figure is the peak memory used by the GAKEI process when it loads the model and processes one image (measured on a Raspberry Pi 5, aarch64, 4 cores, and rounded up). The times are from the same machine and vary with the CPU. GAKEI itself and the OS need memory on top of this.
- Before running, GAKEI checks the free memory (MemAvailable on Linux, and in a container also what is left of its memory limit). If there is less than the figure above, it does not load the model, and the suggestion for that image fails. This prevents a loop in which the process runs out of memory and crashes, then loads the same model and crashes again after every restart. It does not check on Windows or macOS.
- A loaded model is released from memory after 10 minutes without use.

## Tag language

Choose it under "Tag language" in the admin settings.

- **Match the language of titles and tags (default):** The VLM adds tags in the language you set. The ONNX tagger's English tags stay as they are, and their translations are added as tags too (nothing is translated if the language is English). If the VLM is enabled, the translations are made in the same call. If the VLM is disabled and the LLM is enabled, the LLM makes them (this call also counts toward the hourly limit). If both are disabled, tags are not translated. If an administrator has registered a tag dictionary (a CSV of translations), tags with a translation in the dictionary use its main translation, and the LLM or VLM is asked only for the tags that are not in it ([tag-dictionary.md](tag-dictionary.md)).
- **Leave it to each engine:** Each engine adds tags in its own language. The ONNX tagger's tags stay in English and are not translated.

In both cases, the VLM is given the ONNX tagger's tags and asked not to add tags with the same meaning. Tags and titles are user data, so they do not change when you switch the display language.

## When suggestions run

- **Automatically when images are added:** If you turn this on, suggestions run for every generated, uploaded, or sketched image. It is off by default.
- **In a batch:** "Infer all" in the admin settings processes all images that have not been processed yet. You cannot press it while there are unsaved changes (it runs with the saved settings).
- **One image at a time:** Use the "Infer again" button in the image viewer.
