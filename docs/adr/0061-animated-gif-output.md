# ADR-0061: Animated GIF output (GPT Image 2.6)

**Status:** Proposed
**Date:** 2026-11-05

On 2026-11-05, the user decided to support GPT Image 2.6 (#233, in this order: stage 1, the models and `complexity`; stage 3, GIF; stage 2, markup; stage 4, SVG). This ADR decides stage 3, animated GIF output.

## Context

- GPT Image 2.6 (Sunburst / Flare) accepts `output_format: "gif"` for Generate and Edit and returns an animated GIF. (The guide mentions Generate only, but in a real API test on 2026-11-05, Edit also returned a 512x512 GIF with 4 frames. It can animate the content of the input image.)
- The following was confirmed with the real API (`quality=low`) on 2026-11-05.
  - The number of frames is `frame_count`, from 2 to 16 (default 9). Sending 17 returns 400. The official guide says 2 to 64, but the API accepts only up to 16.
  - The display time of one frame is `frame_duration_ms`, from 20 to 2000 (default 200). The returned GIF loops forever.
  - `size` is the size of one frame. The API draws all frames side by side on a single sheet, and returns 400 if that sheet does not fit the normal size constraints (655,360 to 8,294,400 total pixels, long edge of 3840 or less).
    - Examples: 2 frames of 1024x1024 and 9 frames of 256x256 were rejected. 4 frames of 512x512 were accepted.
    - With `auto`, the API chooses the frame size (512x512 for 4 frames).
    - How the frames are laid out on the sheet is not published.
  - As with normal images, the cost is determined by output tokens (555 tokens for 4 frames of 512x512 at low). The formula is not published.
  - Streaming and partial images are not available.
- GAKEI currently limits originals to PNG / JPEG / WebP (in ingestion, in the providers' mapping of file extensions, and in how derived images are made). Derived images are WebP. The viewer first shows the preview derived image and switches to the original only when zoomed in (ADR-0004).

## Decision

1. **Form:** offer GIF as a file format for Generate and Edit on 2.6. Only when GIF is selected, show "Frames" (2 to 16) and "Frame duration" (milliseconds, 20 to 2000). Partial images and the compression level are not available with GIF.
2. **Size validation:** for GIF, validate the size field as the size of one frame.
   - The constraints are in `gif_frame_size` in capabilities: multiples of 16, aspect ratio 1:3 to 3:1, long edge of 1920 or less, and 65,536 to 2,073,600 total pixels. The sheet holds at least 2×2 frames, so the upper limits are half the normal long edge and a quarter of the normal total pixels.
   - Because the layout is not published, GAKEI does not check whether the frames fit on the sheet. It shows the text of the API's 400 as is, as the reason for the failure.
   - The form's description recommends setting the size to `auto` when GIF is selected.
3. **Storage:** accept GIF as an original only for generated results (`kind = generated`), and store it without conversion (originals are immutable, as in ADR-0004 section 3). GIF uploads are not accepted.
4. **Derived images:** thumbnails, cards, and previews stay WebP, made from the first frame. (How they are made does not change, so the version of ADR-0036 is not bumped.) Lists stay light.
5. **Display:** only for GIF, the viewer shows the original from the start (the browser's `<img>` plays it). List tiles keep showing the still derived image.
6. **Not usable as input:** a GIF Asset cannot be an input to a Run (an Edit input or a reference image). Creating such a Run returns 422. Sending only the first frame would send something other than the image the user had in mind. A way to save it again as a still image from the viewer, for when it is needed as input, will be considered later.
7. **Embedded lineage (ADR-0014):** GIF downloads do not carry embedded lineage (the original is returned as is).
8. **Estimated cost:** GIF is not estimated, because the formula is not published. The cost after execution is still computed from `usage` in the response.

## Options Considered

### Meaning of the size field

| Option | Assessment |
|---|---|
| A: Validate it as the size of one frame and leave the sheet to the API (chosen) | Same meaning as `size` in the API. The layout is not guessed, so an API change does not break it |
| B: Guess the sheet layout and check the total pixels in GAKEI | Can reject before sending, but the layout is not published (for example, trying 4×2 for 2 frames), and a wrong guess rejects valid settings too |
| C: Fix the size to `auto` for GIF | Simple, but the frame size can no longer be chosen |

### Using a GIF as input

| Option | Assessment |
|---|---|
| A: Not usable as input (chosen) | The image that is sent never differs from the image that is seen |
| B: Convert the first frame to PNG and send it | Convenient, but a conversion the user does not know about happens outside the record (`run_input`) |

## Trade-off Analysis

Because the GIF original is played as is, the viewer loads an original that is heavier than the derived image. However, frames are small (1920px at most) and there are at most 16 of them, so a GIF is rarely larger than a 4K PNG original. Lists keep using the still derived images, so they do not get heavier.

## Consequences

- GIFs can be made with Generate and Edit on 2.6 and played in the history and the viewer.
- GIFs cannot be Edit inputs. To keep editing, make the image again as PNG.
- There are now four original formats. Code that branches on the original format (extensions, downloads, export by Mods) also handles GIF.

## Action Items

1. [ ] Consider an operation that saves a GIF again as a still image (the first frame or a chosen frame), for when it is wanted as input
2. [ ] Measure the output tokens of GIF output by frame count and size, and look for a formula for the estimated cost
