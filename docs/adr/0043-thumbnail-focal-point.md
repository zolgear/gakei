# ADR-0043: Shift thumbnails toward the face (recording a focal point and using object-position)

**Status:** Proposed
**Date:** 2026-10-10

## Context

Thumbnails in the stock, history, lineage nodes, input image tiles, search, and elsewhere are shown in square or similar frames, cropped at the center with `object-fit: cover` (about 20 places). With tall or wide images, a person's face gets cut off or falls outside the frame. Many of the generated images are illustrations or anime-style pictures of people, and they are hard to tell apart when the face is not visible.

The thumbnail itself (ADR-0004. WebP, 512px on the long side) keeps the aspect ratio and is not square. The cropping is done with CSS on the screen.

On 2026-10-10, the user asked to find the approximate position of the face in illustrations and center thumbnails on it (as an idea worked out in another chat, the user described a method that uses opencv's LBP cascade lbpcascade_animeface, detects on a shrunk image, and falls back to the center if nothing is found). Being light at run time comes first, and accuracy is not required.

## Decision

### 1. Record a focal point and shift the display

- The thumbnail images are not remade. For each Asset, a **focal point** (a position `x`, `y` from 0 to 1 relative to the image's width and height) is recorded, and on screen, elements with `object-fit: cover` get `object-position: x% y%` so that the position falls inside the frame. Even if the aspect ratio of the frame differs by place, the same focal point works as it is.
- Without a focal point (not computed yet, or no face found), the center is used as before.
- Generated images, uploaded images, and sketches are covered. Masks are excluded.

### 2. Face detection

- Use **opencv-python-headless** and **lbpcascade_animeface** (nagadomi, MIT), an LBP cascade for anime faces. The cascade XML is bundled with GAKEI (its version and sha256 are recorded) and listed in the third-party license notices (ADR-0021). Nothing is downloaded at run time.
- Steps: shrink the original to about 320px on the long side → grayscale → `equalizeHist` → `detectMultiScale(scaleFactor=1.1, minNeighbors=5, minSize=(24, 24))` → use the center of the largest face as the focal point.
- Aligning exactly to the center of the face tends to cut off the hair at the top of the frame, so the focal point's `y` may be moved slightly above the center of the face (about 1/4 of the face height) (decided during implementation by checking how it looks).
- If nothing is detected, there is no focal point (= center). Failures and exceptions also mean no focal point, and do not stop ingestion.
- Photographed faces, profiles, and small faces are easily missed. If this becomes noticeable, a separate ADR will consider switching to an anime face detection model that runs on ONNX Runtime (already a dependency) (it would be heavier).

### 3. When it is computed and where it is stored

- It is computed in the same flow that makes derived images during ingestion (`ingest`). Detection on a shrunk image is expected to take a few milliseconds. Whether to avoid holding up ingestion on slow environments (deferred processing inside the process) is decided after measuring.
- It is stored in a new table, `asset_focal_point` (`asset_id`, `x`, `y`, `method` (`animeface-lbp` / `none`), `version`, `computed_at`). A focal point is not provenance. It is derived data that can be remade, so it is not written to the provenance columns (`asset`) (ADR-0003). `version` is raised when the detection steps change, and marks old entries to be remade.
- For existing Assets, a backfill tool (`python -m app.tools.backfill_focal_points --dry-run`) is provided. It must run without stopping the server.
- It must also work with object storage (ADR-0028) (the original is read with `open_content`).

### 4. API and UI

- Add `focal_point: {x, y} | null` to the responses for Asset lists and details (the form used where thumbnails are shown). Add it where needed to other responses that show thumbnails, such as lineage nodes, run outputs, and search results.
- In the frontend, components that show a thumbnail with `object-fit: cover` add `object-position` when there is a focal point. This is put into one small shared function (or component) and applied to the roughly 20 places. It is not added to the viewer's whole-image display (`contain`).
- A way for users to correct the focal point by hand is not built for now.

### Not built

- Remaking thumbnail images by cropping them around the face
- Detection of photographed faces
- Setting the focal point by hand
- Estimating points of interest other than faces (such as the position of the main subject of the whole image)

## Options Considered

| Option | Assessment |
|---|---|
| A: Record a focal point and shift with CSS object-position (adopted) | Thumbnails are not remade. The same record works in every place, whatever the shape of the frame. Changing the focal point does not affect the image cache (`Cache-Control: immutable`) |
| B: Make square thumbnails cropped around the face | The display side does not have to change, but the version of derived images (ADR-0036) has to be raised and everything remade, and it does not suit frames that are not square |
| C: Use an ONNX anime face detection model (YOLO family) as the detector | More accurate, but the model download and inference are heavy. Not adopted this time, since being light comes first |

| Detector | Assessment |
|---|---|
| opencv + lbpcascade_animeface (adopted) | Light. Good enough for frontal faces in illustrations. Adds opencv-python-headless as a dependency (tens of MB. Wheels exist for Linux x86_64 and aarch64, and Windows) |
| Haar or YuNet for photographs | Do not work on illustrations |

## Consequences

- In thumbnails of people in illustrations, the face is more likely to fall inside the frame.
- opencv-python-headless is added as a dependency. The Docker image and the Windows distribution get larger. opencv and lbpcascade_animeface are added to the third-party license notices.
- A new table and a migration are needed.

## Action Items

1. [x] Add the dependency, bundle the cascade, and add the third-party license notices (2026-10-10. opencv-python-headless is `>=4.10,<5`. 5.0 moved `CascadeClassifier` out of the main package, so it stays on the 4 series. The cascade is the XML at commit `4433ab1`, bundled in `backend/app/focal/data/`, with its sha256 recorded in `app/focal/detect.py`. The notice is under "Bundled data files" in `third_party.py`)
2. [x] The detection function, the table and migration (0030), computation on ingestion, and the backfill tool (2026-10-10)
3. [x] `focal_point` in the API and object-position in the frontend (2026-10-10)
4. [x] Check the detection rate and the appearance on real generated images (2026-10-10)

## Notes from implementation (2026-10-10)

- **When it is computed:** After ingestion, a focal point worker inside the process (`app/worker/focal.py`) computes them one at a time. The ingestion response is not held up. The queue exists only in memory (nothing is queued in the DB), and the backfill tool picks up Assets that were missed. Measured twice on a Raspberry Pi 5 with 48 real generated images, decoding the original had a median of 55 to 59ms (maximum 108 to 206ms), and detection including shrinking had a median of 15 to 20ms (maximum 27 to 34ms). Even computing it synchronously during ingestion would be lighter than making the WebP derived images, but with decoding of the original included some images take close to 0.1 seconds, so it was deferred.
- **The focal point's y:** It is moved up from the center of the face by 1/4 of the face height (`FOCAL_Y_SHIFT = 0.25`). In a square frame, this was compared with using the center as it is, and the one that cuts off the hair and the top of the head less was chosen.
- **Detection rate:** A face was found in 26 of 48 real generated images (SD WebUI 10/22, images with old-format keys 8/12, ComfyUI 4/6, OpenAI 3/6, uploads 1/1, sketches 0/1). Most of those with no face found were views from behind, compositions without a face, photorealistic images, or patterns. Only a few were misses where a face is visible (standing figures with a small face, close-ups where the face is large and runs off the image, and lying or tilted faces). There was one false detection among the second and later candidates, but it did not affect the focal point because the largest face is used.
- **Loading the cascade:** opencv sometimes cannot open paths with non-ASCII characters on Windows, so Python reads the XML, checks its sha256, and has it loaded from memory (`FILE_STORAGE_MEMORY` of `cv2.FileStorage`). A lock keeps `detectMultiScale` from being called on the same instance at the same time.
- **Storage:** When no face is found, a row with `method='none'` is still created, and the search is not repeated for the same version.
- **Responses:** `focal_point` was added to `AssetSummary` (and to what inherits from it: results of search, similar images, and duplicates, and `AssetDetail`), `RunInputRef`, `RunOutputRef`, `RunSummary.primary_parent_focal_point`, `LineageAssetInfo`, `EmbeddingGraphNode`, and `PublicShareAsset`. Lists fetch them together with `IN`.
- **Map:** The map draws its nodes on a canvas, so `object-position` has no effect. Instead, the position of the square crop, made once when the thumbnail is loaded, is aligned to the focal point (`features/map/thumbCache.ts`. It multiplies the excess width or height by the focal point's ratio, the same calculation as `object-position`). Cropping still happens once per image as before, so the drawing load does not change.
