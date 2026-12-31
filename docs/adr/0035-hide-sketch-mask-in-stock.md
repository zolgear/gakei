# ADR-0035: Let users choose whether sketches and masks appear in the stock (hidden by default)

**Status:** Proposed
**Date:** 2026-10-04

Issue #11. Let users choose whether sketches and masks (`kind = sketch` / `mask`) appear in the stock. The default is "hidden".

## Context

- Sketches and masks become Assets when they are saved in the editor (ADR-0010; `POST /api/assets`).
  - Both are auxiliary images used in the course of generating.
  - Used ones stay as a record, so they pile up in the stock as work continues.
  - The list becomes cluttered when they appear alongside works and materials (`generated` / `upload`).
- The current state is as follows.
  - The stock panel shows all 4 kinds by default (type "All"). The type chips include "Sketch" and "Mask" (ADR-0010, ADR-0022 section 4).
  - The stock picker (adding input images and choosing an avatar) excludes masks on the client side. Sketches always appear.
  - The `member_count` and `cover_asset_id` of groups count all kinds (ADR-0022).
- Because of ADR-0003, the images and the `run_input` records do not change. Only the presentation changes.
  - Sketches and masks are recorded as inputs of Runs.
  - So even if they do not appear in the stock, they can be reached and opened from the lineage graph and the inputs in the Run details.
- The server has no mechanism for per-user settings.
  - `app_user` has no column for settings. In personal mode, not even an `app_user` row is created.
  - All display preferences are kept in the browser (localStorage). ADR-0031 makes every item on the "Display" page "immediate" (saved in the browser and applied on the spot).

## Decision

### 1. Setting

- Add a switch, "Show sketches and masks in Stock", to the "Display" page of the user settings.
  - The default is off.
  - It is an "immediate" item of ADR-0031. There is no save button, and switching it changes the stock on the spot.
- The value is kept in the browser's localStorage (`gakei:stock-show-sketch-mask`, boolean).
  - It is built the same way as the existing display preferences (`faviconPrefs.ts` and others).
  - It is also covered by the action that clears "Settings stored in this browser" (ADR-0031).
  - It is a per-device setting. Even when signed in, another browser goes back to the default (off).

### 2. API

- Allow `kind` of `GET /api/assets` to be repeated (`?kind=generated&kind=upload`).
  - It returns Assets that match any of the specified kinds.
  - Specifying only one works as before.
  - Omitting it returns all kinds as before. The API default does not change, so the behavior of MCP and existing callers does not change.
- Add `kind` in the same form (repeatable, optional) to `GET /api/asset-groups`.
  - When specified, `member_count` and `cover_asset_id` consider only those kinds.
  - When omitted, all kinds are counted as before.
- The exclusion is done in the server's query.
  - The list uses cursor paging. Excluding on the client side would reduce the number of items on a page.
  - So the frontend fetches with the kinds to show given explicitly in `kind`.

### 3. Screen

- **Stock panel**: when the setting is off, it works as follows.
  - "Sketch" and "Mask" are removed from the type chips.
  - "All" is fetched with `kind=generated&kind=upload`.
  - Group sections are fetched with the same kinds. The counts in the headings and the covers use the values of `GET /api/asset-groups?kind=generated&kind=upload`, so that they match the number of tiles shown.
  - When the setting is on, it works as before (5 chips, `kind` omitted).
  - If the setting is turned off while the "Sketch" or "Mask" chip is selected, the selection goes back to "All".
  - The counts are not matched to the type chips. A count is "the total of the kinds shown under that setting" and does not change with the chip selection (as before).
- **Stock picker**: masks never appear, as before.
  - Sketches follow the setting.
  - The list is also fetched with the kinds for the setting given explicitly in `kind`. The client-side exclusion of masks is replaced with exclusion on the server.
  - The results when typing in the search field (`GET /api/search`) are narrowed to the same kinds on the client side (the same as the existing narrowing by kind).
- The lineage graph, the inputs in the Run details, and the viewer do not change. Even when the setting is off, sketches and masks can be opened from there.

### 4. Out of scope

- Search (keyword, text, image, similar images), the map, duplicates, the history, and MCP do not change.
  - Search is an operation where the user explicitly looks for something, so whatever matches is shown.
  - The map, duplicates, search by text, and similar images already exclude masks. Sketches are covered by embeddings and appear as before.
  - The history is a list of Runs and does not show sketches and masks as rows of the list.
  - `search_assets` of MCP returns all kinds as before if `kind` is omitted.
- Existing sketches and masks are neither deleted nor moved. Turning the setting on makes them visible again.
- No per-user settings on the server (table and API) are built. Display preferences are kept in the browser, like the others.

## Options Considered

| Option | Evaluation |
|---|---|
| **A. An immediate item in localStorage; the API accepts several `kind` values (adopted)** | Consistent with the rules for the "Display" page in ADR-0031. The API default does not change, so MCP and existing callers are not affected. The exclusion is on the server, so paging does not break |
| B. Per-user settings on the server | The same setting across devices. But it needs a new table and API, and the handling of personal mode (no `app_user` row) would also have to be decided. Too heavy for one display preference |
| C. Make `upload,generated` the default of `GET /api/assets` | Few frontend changes. But the meaning of the API changes, and sketches and masks silently disappear for MCP and external callers. It is also not connected to the setting (on the browser side) |
| D. Exclude in the frontend after fetching | No API change needed. But with cursor paging, a page becomes thin. If only sketches follow one another, empty pages follow one another |
| E. Add `exclude_kind` | Feasible. But several `kind` values are easier to understand, because the kinds to show are written directly. The same form also works for the query for group counts |

## Trade-off Analysis

- The setting is per device. Another device starts with the default, off. Because the default is "hidden", the only people inconvenienced are the few who want to see sketches and masks, and they only need to turn it on once per device.
- Allowing several `kind` values changes the type in OpenAPI to an array. The frontend follows with `npm run gen:api`. External calls written with a single value still work as a query string.
- Counting group members by kind adds one condition to the query. There are not many groups, so the load is small.

## Consequences

- By default, only generated images and uploads appear in the stock.
- Sketches and masks are reached from the lineage graph and the Run details. Turning the setting on also shows them in the stock as before.
- References to this ADR are added to ADR-0010 ("add 'Sketch' to the stock filter") and ADR-0022 section 4 (kind chips).

## Action Items

1. [x] Allow several `kind` values in `GET /api/assets`. Add `kind` to `GET /api/asset-groups`. Add tests
2. [x] `npm run gen:api`
3. [x] Add `stockPrefs` (localStorage `gakei:stock-show-sketch-mask`) and the switch on the "Display" page. Register it in `GAKEI_STORAGE_KEYS`
4. [x] Make the stock panel (chips, fetching each section, group counts) and the stock picker follow the setting
5. [x] Strings (ja / en)
6. [x] Add references to ADR-0010 and ADR-0022, and add a row to `docs/adr/README.md`
