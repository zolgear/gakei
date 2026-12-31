# ADR-0036: Give derived images (thumbnails and previews) a version

**Status:** Proposed
**Date:** 2026-10-06 (added 2026-10-23: the "card" derived image)

## Context

Derived images (a thumbnail of 512px and a preview of 2048px on the long side, WebP. ADR-0004 section 4) are made only once, during ingestion (`ingest`), and placed at `derived/{sha256}/thumb.webp` / `preview.webp` (ADR-0026, ADR-0028). When the way they are made changes (size, WebP quality, handling of color or transparency), existing derived images stay old. There is no way to remake them, and serving returns 404 if a derived image is missing.

The browser also holds on to old ones. The serving URL (`/api/assets/{id}/content?variant=thumb`) stays the same when the way they are made changes, and it is sent with `Cache-Control: private, immutable, max-age=31536000` and `ETag: "{sha256}-{variant}"`, so the browser does not ask again.

The serving API is not the only thing that reads derived images. Embeddings (`worker/embedder.py`), automatic titles and tags (`worker/annotator.py`), the images MCP shows to agents (`domain/agent_images.py`), and the serving of share links read them too.

lightcraft by storytold (Apache-2.0 / MIT) includes "the version of the rendering process" in the key of its preview cache, and when the version changes it does not use the old cache and renders again. It has no explicit invalidation step (Issue #83).

## Decision

### 1. Define a version
- The version of how derived images are made is held in the constant `DERIVED_VERSION` (an integer) in `domain/derivatives.py`. Raise it by 1 when the way they are made changes.
- **The derived images that exist now are version 1.** The keys for version 1 stay as they are: `derived/{sha256}/thumb.webp` / `preview.webp`. Introducing versions does not move or remake existing files.
- The keys for version 2 and later are `derived/{sha256}/thumb.v{N}.webp` / `preview.v{N}.webp`. The keys are the same on the local FS and object storage (ADR-0028).

### 2. If it is missing, make it on the spot
- Reading derived images goes through a single entry point (for example, `ensure_derived(store, asset, variant)`). If there is no derived image of the current version, it is made from the original, saved, and returned. The serving API, share links, embeddings, automatic tags, and MCP images all go through this entry point.
- It returns 404 only when the original is missing or unreadable (with the same message as now).
- If two requests make the same derived image at the same time, they only overwrite it with the same content, so there is no locking.
- Right after the version is raised, every time a list is opened the originals are decoded, which is heavy. For those who want to make them in advance, a tool that runs without stopping the server, `python -m app.tools.regenerate_derivatives [--dry-run]`, is provided (it makes them for Assets with no derived image of the current version, including soft-deleted ones).
- Ingestion makes derived images of the current version, as before.

### 3. Browser cache
- Include the version in the `ETag` of derived images (`"{sha256}-{variant}-d{N}"`).
- Add `dv={N}` to the thumb / preview serving URLs built by the UI (`frontend/src/api/assetUrl.ts`), so that the URL changes when the version changes. `immutable` can be used as it is. It is not added to originals (`original`).
- The frontend's version is written as a constant in the frontend, and a backend test checks that it matches the backend's `DERIVED_VERSION` (both are built from the same repository, so the API does not have to supply it). The server does not look at `dv` (it returns the current version even for an old `dv`).

### 4. Derived images of old versions
- Derived images of old versions are used for neither serving nor processing. Things work without deleting them.
- Cleanup is done with `--prune` of `regenerate_derivatives` (it deletes derived images other than the current version. `--dry-run` shows only the count). It does not touch originals or derived images of the current version.
- `migrate_storage` (ADR-0028) can stay as it is, moving everything under `derived/` together.

### 5. Adding the "card" derived image (added 2026-10-23)
- Add a third derived image, `card` (1024px on the long side, WebP). The quality (`WEBP_QUALITY`), not enlarging when the source is small, and keeping transparency (RGBA) are the same as for the thumbnail.
- **Reason:** The "Details" cards in the history spread the image over the whole card and crop it at the focal point (ADR-0043) (`object-fit: cover`). For tall images, the short side of a thumbnail with a 512px long side is not enough. Even on a card at desktop width (about 300px wide and about 370px high) it is stretched about 1.3 times, and with a display scale of 150% it is effectively 2 times and looks blurry. The focal point only decides the position and does not enlarge anything. "Masonry" and "Rows" tiles (around 230px wide) also fall slightly short at a display scale of 150%.
  - Using the preview (2048px) is heavy for lists that keep loading automatically.
  - Enlarging the thumbnail would make even small tiles under 100px heavy, and because the way it is made changes, the version would have to be raised and everything remade.
- The UI lists the thumbnail and the card in `srcset` (with `w` descriptors) and writes the display width in `sizes`, letting the browser choose which to load. This covers the "Details" cards in the history, the tiles in the "Masonry" and "Rows" galleries, and the stock tiles in the sidebar. Small thumbnails under 100px (the search list, the selection card in the map, and so on) stay with the thumbnail.
- **The version is not raised.** The version is something to "raise when the way they are made changes" (section 1), and the way thumbnails and previews are made does not change. The card's keys follow the same rule: `derived/{sha256}/card.webp` for version 1, and `card.v{N}.webp` for version 2 and later. Existing Assets have no card, so `ensure_derived` makes it from the original the first time it is read (section 2). To make them in advance, run `regenerate_derivatives` (cards are covered too). Ingestion makes all three.
- The serving of share links (ADR-0029) also accepts the card. The range of images shown does not change, and it is not the original, so permission for the original is not needed.
- `--prune` in an older GAKEI that does not know `card` does not regard `card.webp` as a derived image key and leaves it alone. `migrate_storage` and `reconcile_storage` handle everything under `derived/{sha256}/` together, so they can stay as they are.

## Options Considered

### A. A versioned key + making it on the spot (adopted)
**Pros:** Changing how they are made is all it takes, with no migration steps. It also repairs itself when a derived image is missing (404 today).
**Cons:** There is load right after the version is raised (the tool can make them in advance).

### B. No version, and overwrite everything with a tool when the way they are made changes
**Pros:** The keys do not change.
**Cons:** Old and new derived images are mixed until the tool runs. The URL does not change, so the browser's `immutable` cache cannot be broken (dropping `immutable` would add requests every time a list is displayed).

### C. Do not save derived images, and make them every time
**Cons:** A 4K original is decoded on every display. Too heavy on a Raspberry Pi and the like.

## Trade-off Analysis

The way derived images are made rarely changes, but when it does, users cannot fix the problem that existing images stay old and the browser does not refresh them. Option A treats version 1 as the current keys, so nothing moves when it is introduced, and it takes effect only when the version is raised.

## Consequences

- Places that read derived images now go through `ensure_derived`. New code that reads derived images uses it too.
- Even when a derived image is missing, the image can be displayed as long as the original exists.
- Embeddings and perceptual hashes (ADR-0033) are computed from thumbnails. If the version is raised, existing vectors and hashes remain those made from the old version's thumbnails. When raising the version, also decide whether they need to be remade (recomputing embeddings, remaking perceptual hashes).
- The frontend's serving URLs get `dv`. The URL check in `dragDropAssets.ts` (which looks only up to `/content`) is not affected.

## Action Items

1. [x] `DERIVED_VERSION`, versioned keys, `ensure_derived`, replacing the reads in serving, sharing, embeddings, automatic tags, and MCP, and the ETag
2. [x] `dv` in the frontend, and the test that the versions match
3. [x] `app.tools.regenerate_derivatives` (`--dry-run`, `--prune`), and adding the steps to `docs/`
4. [x] Notes pointing to this ADR in ADR-0004 section 4, ADR-0026, and ADR-0028
5. [x] The `card` derived image (1024px on the long side) and `srcset` in the UI (section 5. Added 2026-10-23)
