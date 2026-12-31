# ADR-0004: Image storage and delivery (4K support)

**Status:** Proposed
**Date:** 2026-09-21

## Context

The direct motivation for building this tool is that chat-style UIs such as Open WebUI cannot display images of 4K and above. The cause is a structure that puts images into the message body (Markdown) as base64. A 4K PNG is a dozen MB or more, and base64 makes it about 1.33 times larger again.

The API also returns its response as `b64_json`, so unless someone decodes and saves it, no result remains. Input images can be up to 50 MB each.

## Decision

1. **The backend always decodes images and saves them to Azure Blob Storage. It never passes base64 to the browser, and never puts it in the DB.**
2. The blob key is made from the hash of the content: `assets/{first 2 characters of sha256}/{sha256}.{extension}`. Identical content is stored only once.
   - Note (2026-09-29): [ADR-0026](0026-storage-directory-hierarchy.md) changed the key rule for the local FS (`LocalFsStore`). Files are saved in folders by provider, model, and month, named by datetime and short ID; identical content is looked up in the DB and shares the first file. Existing originals are still read with the keys described here. The key rule for the main track (Azure Blob) will be decided again when work on the main track starts.
   - Note (2026-09-30): [ADR-0028](0028-object-storage-option.md) made Azure Blob Storage and S3-compatible storage selectable as well, and decided that the key rule is the same as for the local FS (ADR-0026).
3. Originals are immutable. They are neither overwritten nor converted (they are the authoritative copy for the audit trail). However, when a PNG original is downloaded with `download=1`, GAKEI lineage (the iTXt chunk `gakei`) is added to the response only. The stored original does not change (added 2026-09-24, ADR-0014).
   - Note (2026-11-05): [ADR-0061](0061-animated-gif-output.md) made animated GIFs originals too, for generation results only. Derived images are made from the first frame, and the viewer shows the original from the start only for GIFs.
   - Note (2026-11-05): [ADR-0062](0062-svg-output.md) made SVGs originals too, for generation results only. They are sanitized at ingestion, and derived images are made from the rendered image. The viewer shows the original from the start for SVGs too.
4. The worker makes derived images when an image is saved.
   - Thumbnail: long edge 512px, WebP (for the gallery)
   - Preview: long edge 2048px, WebP (for the initial view on the detail screen)
   - Original: loaded only when zooming and when downloading
   - Note (2026-10-06): [ADR-0036](0036-derived-image-version.md) gave a version to how derived images are made. Each version has its own key (version 1 is the current key), and if a derived image of the current version does not exist, it is made from the original when it is read. The delivery `ETag` and the URLs on screen also include the version.
   - Added (2026-10-23): a third derived image, the **card** (`card`, long edge 1024px, WebP). Quality and transparency are handled as for the thumbnail. In the cards of the detailed history view, the masonry and justified galleries, and the stock tiles in the sidebar, the screen uses `srcset` to let the browser choose between the thumbnail and the card (from the displayed width and the screen's scale factor). Details are in the addition to [ADR-0036](0036-derived-image-version.md).
5. Delivery is streaming through the API (`GET /api/assets/{id}/content?variant=thumb|preview|original`. `card` added on 2026-10-23). It goes through an authorization check and sets `ETag` and `Cache-Control: private, immutable`.
6. The viewer is a normal `<img>` with pan and zoom. No tiling (Deep Zoom).
7. Uploads are sent to the API as multipart. The limit is 50 MB (to match the API's input limit).

## Options Considered

### Delivery

| Option | Assessment |
|---|---|
| A: Stream through the API (adopted) | Authorization and auditing happen in one place. The blobs can stay behind a private endpoint. Load is not a problem when the users are a small group inside an organization |
| B: Redirect to a short-lived SAS URL | Reduces load on the API, but needs a network path from the browser directly to Storage. The URL can be taken elsewhere while it is valid |
| C: Make the blobs public / deliver through a CDN | Violates the requirements for internal use only and an audit trail |

### Viewer

| Option | Assessment |
|---|---|
| A: `<img>` + pan and zoom (adopted) | Browsers handle the maximum of 3840×2160 (about 8.3 million pixels) without trouble. The implementation is small |
| B: Tiling (OpenSeadragon and similar) | For images tens of thousands of pixels wide. Overkill for 4K |

## Trade-off Analysis

With delivery option A the API could become a bottleneck. But thumbnails and previews remove most of the transfer volume, so originals are transferred only when zooming and when downloading. The URL is issued in a single server-side function, so that we can switch to B if load becomes a problem.

## Consequences

- 4K images can be displayed and downloaded without degradation.
- Downloads of originals can be recorded as audit events (ADR-0006).
- Storage grows by the original plus 2 derived images (3 since 2026-10-23, with the card). Derived images can be regenerated, so only the originals need backing up.
- Enable soft delete and versioning in Blob Storage, to guard against accidental deletion.

## Action Items

1. [ ] Measure the actual size and generation time of 4K PNGs (input for choosing the default between png and jpeg)
2. [ ] Decide the background shown in previews of transparent PNGs (`background: transparent`), such as a checkerboard
3. [ ] Estimate storage capacity (once the number of images generated per month is known)
