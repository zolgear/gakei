# ADR-0014: Embed lineage in downloaded PNGs

**Status:** Proposed (merged into main on 2026-09-24; on the same day, section 6 amended it to embed all ancestors)
**Date:** 2026-09-24

## Context

Lineage exists only in the DB (ADR-0003). Once an image is downloaded, its link to the DB is lost, and uploading the same image again creates an `upload` Asset unrelated to the original Asset (`ingest` creates a new row every time, even for the same sha256). When downloaded images are passed around in chat or file sharing and later brought back to GAKEI as Edit inputs, the lineage breaks.

ComfyUI embeds the workflow in a text chunk of its output PNGs, so the flow can be restored from an image. If GAKEI's images also carried a minimum of lineage, a downloaded image could be traced back to its original Asset, and even another GAKEI without the DB could restore the recipe (settings).

Constraints:

- Originals are immutable. They are neither overwritten nor converted (ADR-0004).
- ADR-0001 makes "C2PA signing, IPTC embedding" a non-goal (Phase 3). The authoritative record is the one in the DB.
- Provenance columns are append-only (ADR-0003).

This ADR adds to ADR-0001, ADR-0003, and ADR-0004.

## Decision

### 1. Where to embed

- **Nothing is written to stored originals.** Lineage is embedded only in the response to `GET /api/assets/{id}/content?variant=original&download=1`. The `original`, `thumb`, and `preview` used for display do not change.
- **Only PNG** is covered. JPEG and WebP are downloaded without metadata, as before.
- The ETag is `"{sha256}-original-gakei1"`, to distinguish it from the response with the original.

### 2. Format

- Use a PNG **iTXt chunk**. The keyword is `gakei`, it is uncompressed, and the body is JSON in UTF-8. Prompts can be in Japanese, so tEXt, which is Latin-1, is not used.
- It goes right before IEND. Any existing `gakei` chunk is removed first. Other chunks, such as ComfyUI's `prompt` and `workflow`, are left alone.
- This is done with byte operations on chunks, without re-encoding in Pillow. Removing the `gakei` chunk gives back the same bytes as the original.

### 3. Content (`gakei.lineage/1`)

```json
{
  "schema": "gakei.lineage/1",
  "instance": "<UUID of the GAKEI instance>",
  "asset": {"id": "…", "sha256": "…", "kind": "generated", "output_index": 0, "created_at": "…"},
  "run": {"id": "…", "provider": "openai", "model": "…", "operation": "edit",
          "prompt": "…", "params": {"…": "…"}, "finished_at": "…"},
  "inputs": [{"asset_id": "…", "sha256": "…", "role": "image", "position": 0}],
  "source_asset": {"id": "…", "sha256": "…"}
}
```

- It holds IDs and the recipe (provider, model, operation, prompt, params). `run` and `inputs` are included only for `generated`, and `source_asset` only for `sketch`.
- `params` is `run.params` without `comfyui_prompt` and `comfyui_outputs`. `comfyui_prompt` is the whole graph and is large, and ComfyUI itself puts it in the `prompt` chunk.
- It is built only from append-only data. The same Asset always gives the same bytes (nothing like the download time is included).
- The instance ID is kept in `app_setting` under the key `instance.id` and is generated when first needed. There is one per `DATA_DIR`.

### 4. Matching on upload

For `kind = upload`, read the `gakei` chunk of the PNG.

1. If there is no chunk, it is broken, or the schema is different: create a new Asset, as before.
2. If `instance` is this GAKEI, the Asset with `asset.id` exists and is not deleted, and the content matches: **do not create a new row; return the existing Asset.** When it is used as an Edit input, the lineage continues directly from the original Asset.
   - To check that the content matches, compare the sha256 of the bytes without the `gakei` chunk; if they differ, compare the decoded pixels.
3. Otherwise (another instance, edited outside, deleted): create a new `upload` Asset and record what was read in `asset.origin_meta`. If it points to an Asset of the same instance, also record `asset.origin_asset_id`.

The chunk is not signed, so anyone can rewrite it. Content that does not pass the match is treated as **self-declared** and is not written as fact into records such as `run_input`. The UI shows it as "unverified".

### 5. UI

- When an upload matches an existing Asset, say so.
- The inspector of an Asset with `origin_meta` shows the embedded model, prompt, and source (this instance or another) as "unverified". "Load these settings into the form" puts the prompt and params back into the form. Input images are not embedded, so they are not restored.
- In the lineage graph, the edge from `origin_asset_id` to the new Asset is drawn as a dashed line (the edge kind is `origin`).

### 6. Embed all ancestors (`gakei.lineage/2`. Added 2026-09-24)

`gakei.lineage/1` held only the Run that produced the image and the IDs of its inputs. When imported into another environment, only the Asset node was restored, and it was not possible to trace "which model, from which parent" back two or more generations. To serve its purpose of traceability, embed all ancestors.

- The content takes the shape of a lineage graph.

  ```json
  {
    "schema": "gakei.lineage/2",
    "instance": "<the GAKEI that exported it>",
    "root": "<asset id of this image>",
    "nodes": [
      {"type": "asset", "id": "…", "instance": "…", "sha256": "…", "kind": "generated",
       "mime": "image/png", "width": 1024, "height": 1024, "created_at": "…"},
      {"type": "run", "id": "…", "instance": "…", "provider": "openai", "model": "…",
       "operation": "edit", "prompt": "…", "params": {"…": "…"}, "status": "succeeded", "finished_at": "…"}
    ],
    "edges": [{"source": "…", "target": "…", "kind": "input", "role": "image", "position": 0}],
    "truncated": false
  }
  ```

- Follow only the ancestor direction (all inputs of a Run, the base under a sketch, and `origin`). Sibling outputs and descendants are not included. There are at most 1000 nodes. When the body exceeds 1 MiB, drop params and then prompts, starting from the most distant ancestors. If either limit removed anything, set `truncated: true`.
- If the ancestors include an imported image (an `upload` with `origin_meta`), the graph in its `origin_meta` is joined on and embedded too. Each node carries `instance`, so the lineage keeps building up no matter how many times it is passed between environments.
- Reading also supports `gakei.lineage/1` and converts it to the same graph shape.
- **On the receiving side, embedded ancestors do not become DB rows (`run`, `run_input`, `asset`).** They are not records of something executed in this environment, and they are not signed. When returning a lineage graph, they are assembled from `origin_meta` and returned as "Embedded (unverified)" nodes. If a node's `instance` is this GAKEI and a row with the same ID exists, that row is used.
- Images of ancestors are not embedded, so these nodes are shown without an image. However, if a file exported from that ancestor's image has also been imported, the thumbnail of that Asset is shown. For this mapping, there is `asset.origin_ref_asset_id` (append-only; migration `0008`). The embedded asset id is recorded only when the sha256 of the imported file without the chunk matches the embedded `sha256` (a file edited outside is a different image, so it is not mapped).
- There is effectively no limit on generations. The depth limit of the lineage graph API (`GET /api/assets/{id}/lineage`) and the default in the ancestor direction are 255 hops (1 generation = 2 hops), and the node limit is 1000. The amount is controlled by the number of nodes, and when the limit cuts the graph off, "Showing a partial view" is displayed. With the previous default (5 ancestor hops), the graph ended at the third generation, because the origin edge of an imported image also uses one hop.
- The default in the descendant direction is also 255 hops (added 2026-10-07). With the previous default (3 descendant hops), descendants in the lineage graph on screen ended at the second generation. As with ancestors, the amount is controlled by the number of nodes (1000), and `truncated` is returned when the graph is cut off. The scope of a share (ADR-0029) and `lineage_mermaid` in MCP (ADR-0023 section 9) pass the depth explicitly, so this change of default does not affect them. With many nodes, automatically fitting the whole graph makes the text unreadable, so the UI sets a lower limit on how far the initial view zooms out (ADR-0009).
- An image imported without edits (its `origin_ref_asset_id` matches the embedded root) is the same image as the root. In the lineage graph, no root node is created; the imported Asset takes the root's place and is connected directly from the Run that produced the root (the "Origin (unverified)" edge appears only for images edited outside). Export likewise leaves out the root node and keeps `origin_ref` (the original asset id and instance) on the node of the imported Asset. The receiving side also uses the id in `origin_ref` to find and map images it has already imported (added 2026-09-25).
- Embedded nodes have no DB row, so they do not lead to the viewer or the Run details page. Only Asset nodes mapped to an imported image open that image.
- Selecting an embedded node shows its embedded content (provider, model, prompt, params, source) in the inspector, and "Load these settings into the form" is available from Run nodes.

### Not included

- Embedding in JPEG (XMP) and WebP (VP8X)
- Signatures and tamper detection (C2PA stays in Phase 3)
- Automatically finding input images of other instances by sha256
- An option to download without metadata
- Importing ComfyUI's `workflow` and `prompt` chunks as workflows (a non-goal of ADR-0013). Reading them only for display is covered in ADR-0018 (added 2026-09-26)
- Deduplicating re-uploads of images with identical bytes but no chunk

## Options Considered

### Where to embed

| Option | Assessment |
|---|---|
| Embed in the original when saving | Violates ADR-0004 (originals are immutable). The sha256 would also differ from the bytes the provider returned |
| Embed only in the download response (chosen) | The original stays as it is. Removing the chunk gives back the original bytes, so matching is easy too |

### What to embed

| Option | Assessment |
|---|---|
| IDs only | Prompts do not leave, but nothing can be restored in an environment without the DB |
| IDs and the recipe (chosen) | As with ComfyUI, the settings can be restored from the image alone. The prompt leaves together with the image |
| Standard XMP / IPTC fields | Other tools can read them, but this goes into a non-goal of ADR-0001 (IPTC embedding). It is enough if GAKEI itself can read it |

### Returning to the same GAKEI

| Option | Assessment |
|---|---|
| Return the existing Asset (chosen) | The lineage simply continues. No new rows or nodes are added |
| Always create a new Asset and add an origin edge | Adds "re-imported" nodes to the lineage graph, and the same image appears twice |

### Formats covered

| Option | Assessment |
|---|---|
| PNG only (chosen) | Covers the default outputs (OpenAI's default and ComfyUI's SaveImage). Only a chunk has to be inserted |
| PNG and JPEG | JPEG only needs XMP in APP1, but the demand is unknown for now |
| All three formats | WebP needs conversion to the extended format (VP8X), and is not used enough for the effort |

## Trade-off Analysis

ADR-0001 puts proof of provenance after an image has left (C2PA) in Phase 3. This ADR does not **prove** provenance; it is a reference that lets GAKEI itself **get back** to the original Asset. It has no signature, and content that does not pass the match does not go into the record, so the DB remains the authoritative source.

In exchange for including the recipe, the prompt leaves the organization together with the image. This is the same as with ComfyUI's outputs, and the user chose it (2026-09-24). Whether to add a "without metadata" download, for images whose prompts should not leave, will be decided after using this.

## Consequences

- A downloaded PNG that is brought back to GAKEI is treated as the original Asset, and the lineage does not break.
- In another GAKEI, or with an image edited outside, the embedded recipe can still be viewed and put back into the form.
- The append-only columns `origin_asset_id` and `origin_meta` are added to `asset` (added to ADR-0003).
- `POST /api/assets` may return an existing Asset. `ingest_outcome` in the response tells the cases apart.
- A PNG original with `download=1` has different bytes from the stored original (added to ADR-0004).
- The meaning of the audit event `asset.download_original` in the main track (ADR-0006) does not change.

## Action Items

1. [x] Add notes to ADR-0001, ADR-0003, and ADR-0004
2. [x] Build reading and writing of PNG chunks, assembly of the metadata, and the instance ID
3. [x] Build embedding on download and matching on upload (migration `0007_asset_origin`)
4. [x] Build the `origin` edge in the lineage graph, the inspector display, and loading into the form
5. [x] Check by hand, with a GAKEI using another `DATA_DIR`, that the image is treated as one from another instance
6. [x] Embed all ancestors (`gakei.lineage/2`). On the receiving side, show them in the lineage graph as embedded nodes and map them to images of ancestors already imported (section 6)
