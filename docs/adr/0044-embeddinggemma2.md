# ADR-0044: Add EmbeddingGemma 2 as an image embedding model

**Status:** Proposed
**Date:** 2026-10-11

## Context

For image embeddings (ADR-0033), the administrator chooses one of three CLIP-family models that run on local ONNX (`clip-vit-b32-u8`, `clip-vit-b32`, `clip-japanese-base`). The CLIP family has these weaknesses.

- Text is cut at 77 tokens. Many prompts in GAKEI are long (a median of 285 characters in real data).
- The English CLIP models are weak in Japanese. The Japanese CLIP model (LY) is weak in English. The model has to be chosen to suit the language.

On 2026-10-06, Google DeepMind released EmbeddingGemma 2 (`google/embeddinggemma-2`, Apache-2.0). It embeds text, images, and more into the same 768-dimensional space, supports over 100 languages, and handles text of up to 8,192 tokens. With MRL, vectors can be truncated to 512 / 256 / 128 dimensions. `onnx-community/embeddinggemma-2-ONNX` has ONNX files with the image side and the text side separated (fp32, q8, q4, and others).

Issue #99 compared the models on real GAKEI data (153 runs, 171 images).

- **Search quality:** R@1 when finding images from text was 0.451 for EG2, 0.170 for CLIP ViT-B/32, and 0.209 for LY. EG2 was better in every category: Japanese, English, and text over 77 tokens.
- **Running on a CPU (ONNX, 8 x86 cores, 4 threads):** The accuracy of q8 is almost the same as PyTorch (BF16) (mean cos of 0.999 for images). However, one image takes about 3.2 seconds, tens of times longer than the current CLIP (61 to 133ms). Memory while computing is about 0.7GB for one image. For text it rises steeply with the number of tokens: about 0.5GB at 1,024 tokens and about 2.3GB at 4,168 tokens.
- **Dependencies:** The tokenizer (sentencepiece) and image preprocessing (numpy, Pillow) can be written without torch or transformers. No new dependency is needed.

On 2026-10-11, the user decided to "keep CLIP as the lightweight default and add EmbeddingGemma 2 as one of the models to choose from" (adding options as the technology moves on).

## Decision

### 1. Scope

- Add `embeddinggemma-2-q8` to the local ONNX models to choose from. The default stays the current `clip-vit-b32-u8`.
- The design of ADR-0033 is used as it is: the administrator chooses one model to use. Vectors are stored per `model_key`. Search by description, similar images, duplicate candidates, and the map use the vectors of the selected model.
- The following are not built this time.
  - Using CLIP and EG2 together and merging the two search results (RRF and the like). EG2 beat the CLIP family in every category tested, so choosing one is enough.
  - Input that combines images and text (interleaved). In testing, the vector of "parent image + Edit instruction" was closer to the parent than to the child, so using it to predict the edited result did not work.
  - Storing or showing, as a score, the amount of change between parent and child in a lineage or the match between a prompt and an image. Automatically judging how well an instruction was followed remains under the "automatic quality scoring" non-goal of ADR-0001.
  - Embeddings of audio and video.
  - Vectors of prompts. Embedding and searching the prompts (instructions) of runs is decided in ADR-0045.
  - EG2 on a remote inference server. Infinity handles images only with CLIP / SigLIP-family models and cannot embed images with EG2 (as of 2026-10). Once an inference server supports it, consider it as a remote format under ADR-0033.

### 2. Model

| Model | Source | Size | Language | License |
|---|---|---|---|---|
| `embeddinggemma-2-q8` | The q8 image side and q8 text side (`.onnx` and `.onnx_data`) and `tokenizer.model` from `onnx-community/embeddinggemma-2-ONNX` | About 0.5GB | Multilingual (including Japanese and English) | Apache-2.0 |

- The revision is pinned and the hash of each file is checked (same as ADR-0033 section 2). The starting revision is the one used in testing, `daa72c51243991dfcaf9f9137d2c573d8f7790c0`.
- Both the image side and the text side use q8.
  - q8 was the fastest for images (about 0.6 times the time of fp32).
  - fp32 is slightly more accurate, but the download is about 1.7GB and memory while computing images is about twice as much.
  - q4 was neither faster nor smaller, and only lost accuracy (mean cos 0.986).
  - fp16 is not used (there are reports that EG2 produces NaN in fp16).
- The 768 dimensions are used as they are. Truncating to 256 barely lowered search quality, but a vector is only 3KB per image, so the burden on storage and search is small.

### 3. How vectors are computed

- **Images:** The image side (`vision_encoder`) returns features for each soft token. Those features are passed to the text side (`model`) together with the token sequence for the image (`<bos>`, start of image, image token × number of soft tokens, end of image, `<eos>`). The text side's output `sentence_embedding` is the 768-dimensional vector.
  - **Embedding an image also needs the text side.** The statement in ADR-0033 section 2 that "only the image side is loaded when indexing images" does not hold for this model. Computing images loads both sides. When only search by description is in use, only the text side is loaded, as before.
- **Text:** Split with sentencepiece (`tokenizer.model`), with `<bos>` added at the front and `<eos>` at the end.
  - Search text gets the prefix for the query task (`SearchQuery`). The actual string is taken from the model's configuration and kept as a constant in the catalog. Images get no prefix.
  - Text is cut at 1,024 tokens (counted including `<bos>` and `<eos>`, with `<eos>` kept at the end after cutting. This is how transformers truncates too), because memory while computing rises steeply for long text.
    - Peak memory while computing (q8, 4 threads, text side only): about 370MiB at 512 tokens, about 520MiB at 1,024, about 940MiB at 2,048, and about 2.3GB at 4,168.
    - 1,024 stays below what computing an image needs (about 0.72GB). It is long enough for search text, and far longer than CLIP's 77 tokens.
  - The only text GAKEI embeds is the text of search by description (ADR-0033 section 6). Prompts are not embedded (an image's vector is computed from its pixels only). The limit matters only when someone pastes a long prompt to search, and then anything after 1,024 tokens has no effect on the search.
  - The limit does not apply to the token sequence passed to the text side when computing an image (about 260 to 280 tokens per image plus special tokens).
  - Marker strings for images, audio, and video inside search text (such as `<|image|>`) are split again as ordinary characters. `tokenizer.model` turns each of them into a single id, but the text side inserts image or other features at the position of that id, so if one appears in search text, which passes no features, the computation breaks (handled the same way as "the strings of special tokens are also split as ordinary characters" in ADR-0033 section 2).
- **Postprocessing:** Pooling, the projection from 512 to 768 dimensions, and L2 normalization are inside the ONNX model. GAKEI does nothing.
- **Unused inputs:** The video and audio inputs are also required, so empty arrays (`[0, 512]`) are passed.
- **Input names:** Some ONNX input names differ from the key names of the transformers processor (such as `pixel_position_ids`). They are kept as constants in the catalog or the engine.
- **Image preprocessing:** Resize while keeping the aspect ratio, split into patches, and create position IDs. The processing in the transformers processor is rewritten with numpy and Pillow. Resizing uses Pillow's bicubic (transformers uses torchvision). In testing, pixel values differed by at most 2 steps of 1/255, and the minimum cos of the embeddings was 0.9994, which is smaller than the error from q8 quantization.
  - Transparent areas are composited on white before converting to RGB, as with the other models (ADR-0033 section 2).
- **Derived image used as input:** EG2 computes from the preview (2048px on the long side). It uses images up to the equivalent of about 803×803 (2,520 patches), so the thumb (512px on the long side) would always be enlarged and lose detail. This is an exception to "compute from the thumb" in ADR-0033 sections 2, 5, and 6, and the catalog records it per model.
  - The preview is also read through `ensure_derived` (ADR-0036).
  - Search by image (ADR-0033 section 6) also shrinks the image the same way as the preview before computing. The same image already in GAKEI gets a similarity of 1.0.
  - Perceptual hashes (ADR-0033 section 12) are still made from the thumb, so that they do not depend on the model. With EG2, the thumb is read as well.
  - A decoded preview is up to about 12MB, so the worker takes only 2 items at a time.
  - EG2 is sensitive to small pixel differences. Even between an original and its preview (only re-encoded to WebP, with no downscaling), the cos dropped to the 0.98 range for some images. Raising the version of how derived images are made (ADR-0036) changes the vector even for the same original, and the ranking of similar images and the duplicate candidates may shift. When raising the version, also decide whether to recompute the EG2 embeddings (ADR-0036 Consequences).
- **Batch size:** Both images and text are computed one at a time. q8 uses dynamic quantization, so the values change with the number of items computed together (the same as the rule for quantized models in ADR-0033 section 2).

### 4. Memory and loading

- How ONNX sessions are created, not loading at the same time as WD Tagger, and releasing the model when unused are the same as in ADR-0033 section 2.
- The memory estimates (the values compared with free memory before loading) are decided from measurements in testing.
  - When computing images (image side + text side): about 0.8GB.
  - Text only: about 0.6GB (based on about 520 to 540MiB measured at 1,024 tokens).
  - The CPU memory arena of onnxruntime is turned off for EG2 sessions. Intermediate sizes (the number of soft tokens in an image, the length of the text) change with each computation, and the arena does not return what it has taken, so alternating images with 1,024-token text grew it to about 1.0GB. With the arena off, speed does not change and the peak stays at about 0.75GB (measured with the same steps). Sessions for WD Tagger and the CLIP family stay as they are.
  - The weights are read from `.onnx_data` with mmap, so RSS right after loading is small. The estimates are based on the peak while computing.

### 5. Duplicate threshold

- Similarity with EG2 is higher overall than with CLIP (about 0.7 even between unrelated texts). The threshold for duplicate candidates (ADR-0033 section 12. The default for CLIP is 0.90) cannot be used as it is.
- The catalog holds a default threshold for each model. A value changed by the administrator is stored per model. Switching models uses that model's value.
- The default for EG2 is decided during implementation with the same image pairs as ADR-0033 section 12 (degraded and color variants), and is kept in the tests. Perceptual hashes are still used together with it.
  - The value at implementation time is 0.85 (provisional). The lowest degraded duplicate was 0.861, color variants were 0.862 to 0.981, and different images on the same theme were 0.888 to 0.996, so similarity alone cannot separate them. As with CLIP, the value is set to catch even the heaviest degradation, and the perceptual hash excludes color variants and different images. It is to be reviewed after checking with real images.
- How it is stored: A value changed by the administrator is stored per model identifier (`onnx:<model>` for local, `remote:<connection>:<model>` for remote). The revision is not included (the value carries over when the same model moves to a new version).
  - A value from before thresholds were per model is treated as the value of the model in use at that time, and is moved when the settings are saved (no migration is added).
  - For remote, the threshold cannot be saved while the connection or the model is not set.

### 6. UI

- Add `embeddinggemma-2-q8` to the list of models in the embedding settings. Size, supported languages, and license are shown as for the other models.
- The description of this model says briefly that it gives high search quality but is heavy to compute (tens of times CLIP). Detailed figures, such as estimated times, go in `docs/embeddings.md`.
- EG2 is multilingual, so the warning for English-only models that Japanese finds almost nothing is not shown.

## Options Considered

### How to add it

| Option | Description | Assessment |
|---|---|---|
| A. Add it as one of the models to choose from (adopted) | The default stays CLIP. EG2 is used if the administrator chooses it | Fits the design of ADR-0033. Nothing changes for light environments |
| B. Change the default to EG2 | Environments that newly enable embeddings get EG2 | Search quality is high, but on a CPU-only environment each image takes 3 seconds, which is heavy on every import |
| C. Use CLIP and EG2 together and merge the results | Keep both vectors and mix them with RRF or similar | EG2 was better in every category, so there is no reason to mix. Computation and storage double |

### Precision

| Option | 1 image (4 threads) | Memory while computing an image | Download | Accuracy (mean cos for images) |
|---|---|---|---|---|
| q8 / q8 (adopted) | 3.2 seconds | About 0.72GB | About 0.5GB | 0.9990 |
| fp32 / fp32 | 5.4 seconds | About 1.48GB | About 1.7GB | 0.9999 |
| q8 / fp32 | 5.5 seconds | About 1.07GB | About 1.2GB | 0.9991 |
| q4 / q4 | 5.8 seconds | About 0.58GB | About 0.3GB | 0.9857 |

With q8 / fp32, short search text gets faster, from 229ms to 107ms. However, computing images gets slower and the download grows. Search text that takes a little over 0.2 seconds does not get in the user's way, so q8 / q8 was chosen.

### Dimensions

| Option | Assessment |
|---|---|
| 768 (adopted) | The highest search quality. The burden on storage and search is small |
| 256 | R@1 drops only slightly (0.451 → 0.425). Storage falls to a third, but the difference is small at the current scale |

## Trade-off Analysis

This trades computation cost for search quality. EG2 removes both weaknesses of the current CLIP family (Japanese and long prompts), and there is no longer a need to pick a model to suit the language. In exchange, computing images on a CPU takes tens of times longer than CLIP. Computing 1,000 images in one batch on a VM with 2 to 4 vCPUs is expected to take about an hour.

The default stays CLIP and EG2 is an option the administrator chooses, so environments that value lightness can carry on as before. Environments that value search quality can choose EG2 and recompute existing images in a batch. ADR-0033 stores vectors per model, so going back to CLIP needs no recomputation.

## Consequences

- The local ONNX engine gains a type (family) for EG2. It is a two-stage computation that passes the output of the image side to the text side.
- When computing images, this model loads both the image side and the text side (an exception to ADR-0033 section 2).
- The duplicate threshold becomes a per-model value. The value in existing settings carries over as the value of the model now in use.
- Search text gets a limit on the number of tokens (1,024 for this model). It does not affect the vectors of images.
- No new dependency is needed (sentencepiece is already there).
- A row that points to this model is added to the model table in ADR-0033 section 2.

## Action Items

1. Add a row for `embeddinggemma-2-q8` and a reference to this ADR to the model table in ADR-0033 section 2.
2. Add the model to the catalog (`backend/app/embedding/catalog.py`) (files, hashes, size, memory estimates, prefix string, input names).
3. Write the tokenizer (sentencepiece + `<bos>` / `<eos>`) and image preprocessing, and confirm with tests that they give the same values as the scripts used in testing.
4. Add EG2's two-stage computation and the 1,024-token limit on text to the ONNX engine.
5. Check that the memory estimates also match measurements with GAKEI's engine.
6. Make the duplicate threshold per model, and decide the default for EG2.
7. Update the model list and descriptions on the settings page, `docs/embeddings.md`, and the UI strings (ja / en).
8. Compute existing images in a batch with EG2, and check search by description, similar images, duplicate candidates, and the map.
