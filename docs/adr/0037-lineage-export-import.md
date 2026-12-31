# ADR-0037: Lineage export and import

**Status:** Proposed
**Date:** 2026-10-07

## Context

There is no way to take out the lineage of an image (its ancestor Assets and Runs, prompts, and parameters) packed into a file. Today there are the following two means, and neither can hand over the images of the lineage themselves.

- Embedding lineage in downloaded PNGs (ADR-0014). It includes the records of the ancestors, but not the ancestor images. On the side that imports it, they appear as "Embedded (unverified)" nodes.
- Share links (ADR-0029). They only show things without sign-in, and cannot be imported into the other person's GAKEI.

Requests from users (Issue #87, 2026-10-07):

- Export a lineage as a ZIP. As with share links, the scope is "this image and ancestors" or "whole lineage (descendants too)" (added 2026-10-07: "this image and descendants" was added for export only; section 1). The contents are the original images and the Run records (JSON).
- **Copy a lineage made by another user into one's own GAKEI (as another user of the same instance, or on another instance) and continue editing from it.**

Importing means writing to the DB records of Runs that were not executed on this GAKEI. The provenance of a Run is "evidence that this GAKEI actually called the API" (ADR-0003), so imported records must not become indistinguishable from it.

## Decision

### 1. Export
- "Export lineage" is available from the Asset screens (the actions in the viewer, and the node menu in the lineage graph). The scope is chosen from **"This image and ancestors" / "This image and descendants" / "Whole lineage"**. The scope is computed with the same `shares.collect_scope` as share links (`ancestors` / `descendants` / `lineage`). The visibility (ADR-0025), leaving out soft-deleted items, and the limit on the number of nodes (1000) are also the same as for share links.
- **"This image and descendants" (`descendants`) was added 2026-10-07. This scope with only descendants is added here and not to share links** (the scopes in ADR-0029 stay `single` / `ancestors` / `lineage`. `collect_scope` accepts a wider type than the one for shares). It includes only the starting point and the Assets found by following from it toward the children, and no ancestors. It is for handing over, as a record, the images made from a starting point such as material received from a client (section 4).
  - The Run that produced the starting point is not included (the ancestor side of the starting point is outside the scope). The `produced_by_run_id` and output order of the starting point are set to null (IDs outside the scope are not revealed). Even if the starting point is a generated image, its kind is written as `generated`, unchanged.
  - On import, a generated image without a Run is accepted only when it is the starting point of a `descendants` scope, and it is **imported as an upload**. No Run is made up (no record is created that is not in the evidence). It is not left as a generated image without a Run either (so as not to break the premise that a generated image has a Run that produced it). Generated images without a Run that are not the starting point, or that are in another scope, cause the whole ZIP to be refused, as before.
- **Previewing the lineage before export (added 2026-10-07):** "Preview lineage" on the export screen draws, inside the dialog, only the Assets and Runs that go into the ZIP for the chosen scope, with the same look as the lineage graph (how nodes and edges are drawn and how the zoom level is decided. ADR-0009). The data is a graph of the same shape as the lineage graph response, returned only when `include_graph=true` is passed to the export confirmation API (`GET /api/assets/{id}/export/preview`). It is made by the same computation as the ZIP (`build_export`), so the nodes match the Assets and Runs of the manifest, and the edges match the provenance written to the manifest (inputs, outputs, and sketch bases). Inputs outside the scope do not become nodes; only their number (`omitted_input_count`) is returned. The preview is read-only, and pressing a node does not navigate.
- The export includes the Runs that produced the Assets in the scope (`produced_by_run_id`) and how the inputs of those Runs correspond. For inputs that are not in the scope (not visible, or deleted), no ID is given; only their number is written, as "inputs not included".
- Contents of the ZIP:
  - `manifest.json`: the format name and version (`gakei.lineage-export/1`), the export date and time, the GAKEI version, the scope, the starting Asset ID, the list of Assets, and the list of Runs.
    - Asset: ID, sha256, kind (upload / generated / mask / sketch), MIME type, dimensions, number of bytes, creation date and time, the ID of the Run that produced it and its output order, the base of a sketch (`source_asset_id`), and the file name inside the ZIP.
    - Run: ID, provider, model, operation, prompt, `params` (the values sent to the API as they are. However, for ComfyUI Runs, values that look secret are replaced with `***`, as in share links (ADR-0029). Decided during implementation, 2026-10-07), state, error, usage, creation and finish date and time, the display name of the person who ran it, and inputs (Asset ID, role, position).
  - `assets/{asset_id}.{extension}`: the originals, **byte for byte as stored** (lineage is not embedded, so that they can be checked against the sha256).
- Failed Runs that are related to the Assets in the scope are included too (failures are also evidence. ADR-0005). Failed Runs that did not produce an Asset in the scope are not included.
- Titles, tags, groups, and embedding vectors are not included (they are not provenance and can be added again on the importing side).
- For export, the server creates the ZIP and lets the user download it (streamed when it is large).

### 2. Import
- "Import lineage" is placed near the upload in the stock, and the user chooses a ZIP. The owner of the imported Assets and Runs is **the user who imported them** (the visibility of ADR-0025 is that person's too). Even the lineage of another user of the same instance becomes visible as one's own once imported, and editing can continue from it.
- Images: each original becomes an Asset through the normal ingestion (`ingest`). If the sha256 in the ZIP does not match the contents of a file, the whole ZIP is refused. If the same user already has an Asset with the same content, that one is used (the same as uploads today. Under ADR-0025, other people's Assets are not reused).
- Runs: **a new Run row is created, in a way that shows it was imported.**
  - `run.origin = 'import'`. The state at the time of export (succeeded or failed) is entered as it is, and the Run is not put in the queue (it is not executed). `created_by_user_id` is the user who imported it.
  - The original record is kept in a new table, `run_import` (run_id, the Run ID at the source, the display name of the original runner, the original creation and finish date and time, the version of the GAKEI that exported it, and the import date and time). These are provenance columns, so they are append-only (ADR-0003).
  - `provider` / `model` / `params` / `prompt` are entered with their values at the time of export. Providers and models that this GAKEI does not have are fine (because the Run is not executed).
  - Inputs (`run_input`) are re-linked to the imported Assets. Inputs not included in the ZIP are not attached (the primary parent may be missing).
- Screens: the run details and the lineage graph put an "Imported" mark on imported Runs and show the original runner and the dates and times. The description says that **the record is unverified** (because a ZIP can be rewritten).
- Imported Runs are not counted in the MCP generation limit (ADR-0023, section 5), in cost totals, or in the number of running and waiting Runs.
- When the same user imports the same ZIP again, it is found by the source Run ID in `run_import`, and no new Runs are created (Assets are reused by content too, so nothing is added). If a different user imports it, a separate copy is made for that person.
- Limits: the size of the ZIP (1 GiB by default; a constant, with no admin setting), the number of files (1000 Assets), 50 MB per file (the same as uploads), and the total size after extraction. If a limit is exceeded, the ZIP is refused without reading its contents. Paths in the ZIP are not used as file names (nothing is extracted to disk).
- An import is done in one request, and if it fails partway, nothing is left (the DB uses a single transaction. Originals already written to storage are shared by content, so leaving them does no harm).

### 4. Delivery mode (for people who do not use GAKEI. Added 2026-10-07)

Make it possible to hand over a lineage, as the record of a main image, to a client who does not use GAKEI. The main image is either the generated image being delivered (its ancestors are the record), or a source material used for generation (its descendants are the record. The scope is "this image and descendants" or "whole lineage". "This image and descendants" was added 2026-10-07).

- **How scopes correspond to purposes (added 2026-10-07):** "This image and ancestors" shows **how the delivered image (the main image) was made**. "This image and descendants" shows **what a source material (the main image) was used for**. "Whole lineage" shows both. This purpose is stated in the description of the scopes on the export screen and at the top of `index.html` (one sentence per scope. For "This image and descendants", the main image field is called "Main image (source asset)").
- On the export screen, choose **"Import into GAKEI" / "For delivery"**. How the scope is chosen (this image and ancestors / this image and descendants / whole lineage), how it is computed, the visibility, and the handling of deleted items are the same as in section 1.
- Contents of the delivery ZIP (added to the contents in section 1):
  - `index.html`: a single page that can be viewed by extracting the ZIP and opening it in a browser. **It works offline** (it loads no external CSS, JS, or fonts. Images refer to `assets/` in the same ZIP by relative path). It contains the following.
    - One sentence on the purpose of the record for the scope (the correspondence above), the main image (the starting point), and a diagram of its lineage (a bipartite graph of Assets and generation runs, with the main image highlighted). The diagram is made as SVG on the server and can be viewed without JS.
    - For each image: a reduced view, file name, sha256, dimensions, format, creation date and time, and kind (upload / generated / mask / sketch).
    - For each generation run: provider and model, operation (generate / edit), prompt, main parameters, inputs and outputs, state, and date and time. ComfyUI values that look secret are masked (as in section 1). Imported records (section 2) are clearly marked "Imported, unverified".
    - The export date and time, the GAKEI version, the scope, and a statement that this ZIP comes with no tamper detection or signature (the sha256 values are in the manifest and the HTML, so it can be checked whether an image has been replaced).
  - `README.txt`: a short description of GAKEI (that it is a self-hosted image generation tool, and the repository `https://github.com/zolgear/gakei`) and of the contents of this ZIP (`index.html`, `assets/`, `manifest.json`). It is written in both Japanese and English.
  - `manifest.json` and `assets/` are the same as in section 1 (a delivery ZIP can also be imported into GAKEI).
- **Whether to include the names of the people who ran the generations is chosen when exporting (not included by default).** When they are not included, the names are written neither in the HTML nor in the manifest (`created_by_name` in the manifest is null).
- The language of the HTML and the README follows the display language of the user who exported (ADR-0015). The README is always in both Japanese and English.
- Failed runs follow the same rule as section 1 (only those that produced an image in the scope) and are not added beyond that.

### 3. What is not built
- MCP tools (export and import). To be decided when they become necessary.
- Signing exports, and verifying imported records (a non-goal, like C2PA. ADR-0001).
- Exporting titles, tags, and groups.

### 5. IP materials (added 2026-11-01)

A lineage that contains IP materials or their derivatives (ADR-0059) can also be exported by anyone who can see it (taking originals out is not stopped, but recorded). An audit log entry (`export.lineage`) is left for each IP contained. IP information is not put in the manifest (it will be added if it becomes necessary).

## Options Considered

### How to handle imported Runs

#### A. Create a Run with `origin = 'import'` and keep the original record in `run_import` (adopted)
**Pros:** The lineage graph, the run details, and continued editing all work with today's mechanisms. Imported items can be told apart by a mark.
**Cons:** There are more rows for Runs that were not executed. Totals and similar processing have to look at `origin` and exclude them.

#### B. Import only the images, and show the records as embedded (unverified) nodes (the same as ADR-0014)
**Pros:** The Run table is not touched.
**Cons:** Even if ancestor images become Assets, they are not connected by Runs, so the lineage graph is not connected. The parent-child links of continued edits are made, but ancestors are visible only as "unverified embedded" items, which does not meet the request (copying the whole lineage).

#### C. Create rows with the original Run IDs
**Cons:** IDs collide, on another instance or on the same one. Having the same ID as another person's Run on the same instance would confuse the visibility decision (ADR-0025).

## Trade-off Analysis

The core of the request is "to continue someone else's lineage as one's own", and B, where the lineage graph is not connected, cannot meet it. A adds "Runs that were not executed" to the provenance table, but `origin` and `run_import` distinguish them, and the append-only rule is kept. There is no choice but to trust the ZIP for imported records, so the screen states clearly that they are unverified.

## Consequences

- Runs gain `origin = 'import'`. Processing that counts Runs (limits, costs, the number running, history filters) has to decide whether to count imports (not counting them is the default).
- A new table, `run_import`.
- Another person's lineage on the same instance can also be copied as one's own by way of a ZIP (the principle of visibility does not change. The side that wants to show it has to export it and hand it over).

## Action Items

1. [x] Export: the format of `manifest.json`, streaming the ZIP, screens (viewer, lineage graph)
2. [x] Import: validation (size, sha256, format version), creating Assets and Runs, `run_import`, handling of repeated imports, screens
3. [x] Displaying imported Runs (the mark, the original runner and dates and times, the explanation that they are unverified), and excluding them from processing that counts
4. [x] Notes pointing to this ADR in the non-goals table of ADR-0001 and in ADR-0003
5. [x] Section 4 (delivery mode: `index.html`, `README.txt`, choosing whether to include the names of the people who ran the generations)
6. [x] The scope "This image and descendants" in section 1 (`descendants`. Export only, not added to share links. 2026-10-07)
