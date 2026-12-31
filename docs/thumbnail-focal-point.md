# Thumbnail focal point (face position)

English | [日本語](thumbnail-focal-point.ja.md)

Thumbnails in the stock, the history, lineage nodes, input images, search, the map, and elsewhere are cropped to fit a frame, such as a square. GAKEI records a **focal point** (the approximate position of a face) for each image and shifts the crop toward it. Faces are then more likely to stay in the frame, even in tall or wide images (ADR-0043).

- The thumbnail images themselves are not regenerated. Only the crop position on screen (`object-position`) changes. The focal point is not used where the viewer shows the whole image.
- Images without a focal point (no face was found, or it has not been computed yet) are cropped at the center, as before.
- There is no way for users to adjust the focal point by hand.

## Which images it works for

Faces are detected with a lightweight detector for anime and illustration-style faces (the OpenCV LBP cascade [lbpcascade_animeface](https://github.com/nagadomi/lbpcascade_animeface)). It favors speed over accuracy.

- **Works well for:** Illustrated or anime-style characters whose face is seen from the front or nearly so and is reasonably large in the image.
- **Works poorly for:** Real faces in photos, profiles and views from behind, small faces (full-body figures, group pictures), faces so large that they extend beyond the image, line art only, and very different styles such as heavy painterly rendering. Images without people (animals, landscapes, patterns) are out of scope.
- If there are several faces, the crop moves toward the largest one. Very occasionally, a pattern is mistaken for a face.

For reference, in a test during development on 48 real generated images (SD WebUI, ComfyUI, OpenAI, and uploads), a face was found in 26. Most of the others were views from behind, compositions without a face, photorealistic images, or patterns.

## When it is computed

- For newly added images (generation outputs, uploads, sketches, lineage imports, and uploads through MCP or a URL), the focal point is computed on the server after the image is added. The response does not wait for it. It takes about 0.1 seconds per image on a Raspberry Pi 5, including reading the original.
- Masks are excluded.
- The result is stored in `asset_focal_point` in the database (originals and derived images are not touched). It is not part of the provenance record, so it can be recomputed at any time.
- It works the same way when images are kept in object storage (Azure Blob, S3-compatible).

## Backfilling existing images

Images added before this feature existed have no focal point. Use the backfill tool to compute it. You can run it without stopping GAKEI.

```bash
cd backend
uv run python -m app.tools.backfill_focal_points --dry-run   # only count the images to process
uv run python -m app.tools.backfill_focal_points             # compute
uv run python -m app.tools.backfill_focal_points --limit 500 # process a limited number at a time
```

- It processes images that have no focal point yet and images computed with an older version of the detection procedure (excluding masks, but including soft-deleted images in case they are restored). Images in which no face was found are recorded as such and are not processed again.
- With `--recompute`, images that already have a focal point are also recomputed.
- It writes to the database briefly after each image, so if you stop it partway, running it again continues from there.
- It does not migrate the database. Start this version of GAKEI once before you run it.
- With Docker, run it like this: `docker compose run --rm gakei python -m app.tools.backfill_focal_points --dry-run`.

If the server restarts, for example, images added just before that may miss their focal point (the queue is kept only in the server's memory). The backfill tool computes those too.
