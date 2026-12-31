# ADR-0054: Sorting the history (by date, group, or similar images)

**Status:** Proposed
**Date:** 2026-10-23 (section 6 added on 2026-11-01)

## Context

The history page (ADR-0009) only lists Runs from newest to oldest. Now that the display form can be chosen (overlaid cards, masonry, justified rows), it is used more for looking through images. A user asked for the following three orders.

1. **Date:** the current newest-first order, with separators that show where the date changes.
2. **Group:** see images collected by the groups of ADR-0022.
3. **Similar images:** arrange images so that visually similar ones are next to each other (using the image embeddings of ADR-0033). No starting image is chosen; the whole history becomes one sequence.

Related rules:

- ADR-0003: a bipartite graph of Runs and Assets. The unit of the history is the Run, and one Run has several outputs.
- ADR-0022: an Asset belongs to only one group (`ux_asset_group_member_asset_id`). The order of groups is `position`, decided by the user.
- ADR-0025: in authentication mode, users see only what is their own. Lists go through `visible_runs_query` / `asset_visible` / `group_visible`.
- ADR-0033: embeddings are stored per `model_key`, and only the one the admin selected is used. On SQLite, and on PostgreSQL without pgvector, numpy compares against all items.

## Decision

### 1. Unit of sorting

| Order | Unit | Runs without images (failed, waiting, running, canceled) |
|---|---|---|
| Date (default) | Run (as now; expanding them per output in the display also stays as now) | Shown |
| Group | Image (generated Asset) | Not shown |
| Similar images | Image (generated Asset) | Not shown |

- The group and similar orders are sequences of images, so Runs without images cannot be placed in them. The screen does not mention this specifically. The sort menu has no subtitles, and it is considered enough that combining these orders with the "Failed" filter gives an empty list (shown as no matches).
- The images covered are only generated images (`kind = generated`) that are not deleted and were produced by a visible Run (`run_visible`, not deleted). Uploads, sketches, and masks do not appear in the history, so they do not appear here either. Assets whose image was not kept (ADR-0051) are shown with a placeholder, as in the date order.
- Because of ADR-0022 an image has only one group, so one image appears in only one place. If groups go back to many-to-many in the future, an image will appear in each of its groups (the same image appears twice), and this ADR will be amended at that time.

### 2. Order of groups, and order within a group

- Groups are in the same order as in the stock: `position ASC, created_at DESC, id DESC`. Only visible groups (`group_visible`) that are not deleted.
- Images in deleted groups or groups that are not visible are treated as "No group".
- Images that are in no group are collected at the end (with the heading "No group").
- **Within a group, the order is oldest first (the order of generation).** A group is a set of images for a project or a piece of work, so it is easier to read when the flow of generation (trial → correction → finish) can be followed from the top. The newest-first order is available in the date order. "No group" follows the same rule (changing direction from section to section would be confusing).
  - Outputs with the same time are ordered by `output_index`, and finally by id.

### 3. Computing the similar order

- It uses the vectors of the active `model_key` selected by the admin (`semantic_search.require_active`). When embeddings are disabled or unavailable, the API returns 409 and the item does not appear in the menu (disabled features are hidden from the user's screen).
- No distance matrix of all items is built (10,000 images would mean 100 million elements, 400MB in float32). Images are ordered in the following steps.
  1. Spherical k-means (cosine) groups them into k ≈ √n clusters. Initial values come from k-means++ with a fixed random seed (the same input gives the same order). At most 8 iterations.
  2. The cluster centroids are connected with a greedy nearest-neighbor chain. It starts from the cluster of the newest image (so that recent images come at the head of the sequence).
  3. Within each cluster, images are ordered with a nearest-neighbor chain. It starts from the image closest to the last image of the previous cluster (for the first cluster, the newest image). The matrix within a cluster is √n × √n, so it is small.
- Images without an embedding (not computed yet, failed, or image not kept) come at the end, newest first.
- **Cache:** the resulting order (the sequence of Asset ids) is kept in the process. The key is the `model_key`, the version of the embeddings (`Embedder.version(model_key)`, which goes up every time a vector is written), the viewer's scope, and a digest of the set of target ids (sha256). Adding or deleting images or updating embeddings changes the key, and the order is rebuilt. Only the most recent few are kept.
- **Estimated time and memory:** the main computation is `n × k × dimensions × iterations` of k-means. With n = 10,000, k = 100, 512 dimensions, and 8 iterations, that is about 4 billion multiply-adds, which takes a few seconds with numpy on the CPU of a typical VM (2 to 4 cores). Memory is the vector matrix (10,000 × 512 × 4 bytes = about 20MB) and the n × k distances (about 4MB). **The assumed scale is up to 10,000 images.** It also works beyond that (tens of thousands of images), but the first display can take ten seconds or more. The cache makes it fast from the second time.
- The order is computed only over images visible to the viewer (cached per scope).

### 4. API

- **Date:** `GET /api/runs` as is (no change).
- **Group and similar images:** a new endpoint, `GET /api/history/assets?sort=group|embedding&limit=&cursor=`.
  - The unit is the image, so the shape of the response differs from the list of Runs. Adding `sort` to `GET /api/runs` would change the meaning of the items depending on the order.
  - An item is `{asset_id, group_id, run: RunSummary}`. It is drawn with the same components as the date order (`RunSummary` and the output number).
  - The response has `groups: [{id | null, name | null, count}]` (in group order; `id = null` is "No group"), only for `sort=group`. It is used for the names and counts in the headings. The count is the number of images that appear in this order.
  - **Cursor:**
    - Group: the keyset is a tuple of positions (whether the image is in a group, the group's `position`, `created_at`, and `id`, and the image's `created_at`, `output_index`, and `id`). The range already loaded does not shift when new images come in.
    - Similar images: the rank in the order (an offset). The order is rebuilt when the key changes, so if images are added between pages, overlaps and gaps can occur. The screen deduplicates loaded items by `asset_id` so that the same image does not appear twice.
- **Separators are determined in the frontend.** Day and year boundaries depend on the user's time zone, so the server cannot decide them. Group boundaries can also be determined from where the `group_id` of the items changes. The logic is a pure function with tests.
- The visible scope goes through the functions of ADR-0025 (`run_visible`, `group_visible`).

### 5. Screen

- **Choosing the order:** a sort icon button with a small menu (built the same way as the filter; `menuitemradio`) goes on the right of the toolbar, to the left of the filter button. The items are "Date / Group / Similar". Similar appears only when embeddings are available. While anything other than date is selected, the button is marked, as with the filter.
- The selection is saved in localStorage as `gakei:history-sort` (`date | group | embedding`; the default is date). Even if the saved value is similar, it is treated as date when embeddings are not available.
- **Separator headings:** the sequence is split into sections at the separators, and each section starts with a full-width heading that is only bold text, with no border or background. There is a little space between sections. Cards are laid out again from below the heading.
  - In all of the detailed form (grid), masonry, and justified rows, a heading always starts at the beginning of a row. Masonry rebuilds its columns per section, and justified rows builds its rows per section (the last row of a section is not stretched). Columns and rows are uneven at the end of a section, which leaves blank space.
  - Headings are heading elements (`h2`). They have no explanatory text.
  - In the date order, sections split where the day changes (including the first day), and the heading is the month, day, and weekday (ja "10月23日(金)", en "Fri, Oct 23"; formatted with `Intl`). No count is shown (with paging, the total for a day is not known).
  - There is no separate year heading. Only for days not in the current year does the day heading include the year (ja "2025年3月3日(月)", that is, Monday, March 3, 2025). A year heading and a day heading are never stacked in two levels.
  - When many images are made in one day, a date on every image would only repeat the same text, so images do not show the date.
  - In the group order, the section heading of each group shows the group name and the count.
  - The similar order has no headings and is one sequence.
  - At first, a separator was a banner card that took the space of one card in the sequence (one cell in the gallery). The card was large and it was hard to tell which images the separator applied to, so it was changed to text-only headings and per-section layout (2026-10-23).
- The status filter (All / Succeeded / Failed) applies to the Run status in every order. The sentinel for automatic loading also works the same way.

### 6. When the scale grows (added 2026-11-01)

A user who had generated more than 1000 images in one group ran into the following problems.

- The date order is only newest first, so earlier history is buried under a recent large batch of generations and is hard to get back to.
- In the group order, you cannot reach the next group until a large group's section has been read to the end (every section shows all its items).
- There is no way to choose which groups to see or leave out (the history has no group filter).

So the following three are added.

- **Oldest first by date:** "Oldest first" is added to the orders. The menu is "Newest first / Oldest first / Group / Similar" ("Date" is now called "Newest first"). The API is `GET /api/runs?order=asc` (the default is `desc`). The cursor is the same `(queued_at, id)` keyset with only the direction reversed. The day separator headings are used as they are (they appear from the oldest day). The saved value is `date_asc`.
- **Include or exclude by group:** `group` and `exclude_group` (both repeatable; a value is a group id, or `none` for no group) are added to `GET /api/runs` and `GET /api/history/assets`. An unreadable value returns 422.
  - Include: only items that match any of them. Exclude: leaves out items that match any of them. With both, items must satisfy both.
  - An image's group is the visible group it is in now (as in section 2, deleted groups and groups that are not visible count as "No group").
  - A Run matches when "any output that is not deleted matches". If an output was later moved to another group, the group it was moved to is used. A Run without outputs (failed, waiting, running, canceled) is judged by the group chosen as the destination of its outputs (`run.asset_group_id`; no group if it is deleted or not visible).
  - When the outputs of one Run are split between groups, the date order does not narrow the Run's cards per output (if the Run matches, all its outputs are shown). Normally they are in the same group, so no extra handling is added.
  - In the similar order, the order is built from the filtered images only (the same as favorites; the filter is part of the cache key).
  - Screen: a group filter button goes in the toolbar (between sorting and the status filter). Pressing it opens a small panel with the direction (Include / Exclude) at the top and, below it, the groups and "No group" for multiple selection. Because several can be selected, choosing one does not close the panel. The screen uses only one direction at a time, and changing the direction carries over the selected groups. A field for filtering by name appears only when there are many groups (more than 8). The selection is kept in the URL query (`group` / `exclude_group`), like the other filters. While anything is selected, the button is marked.
- **Only the head of each group in the group order:** while there is no include filter, the group order shows only the first 12 images (oldest first) of each section (including no group). The API is `GET /api/history/assets?sort=group&per_group=N` (1 to 50). Items are cut by their rank within the section (`row_number() over (partition by group)`), and the cursor is the same keyset as before. The section count (`groups[].count`) stays the full count, not just the head.
  - When a section shows fewer images than its count, "Show all" appears at the right end of its heading. Pressing it turns on the filter that includes that group (the order stays group, and the whole section appears oldest first). To go back, clear the group filter.
  - While groups to include are selected, sections are not limited to their head (you want to see all of the groups you chose). With only an exclude filter, they stay limited to the head.

## Options Considered

### How to build the similar order

| Option | Evaluation |
|---|---|
| A. k-means + chain of centroids + chain within clusters (adopted) | Needs no distance matrix of all items; memory is O(n × k). The sequence roughly keeps similar images together |
| B. Nearest-neighbor chain over all items | Straightforward, but needs n² distances (400MB for 10,000 images, and slow to compute) |
| C. One-dimensional UMAP / principal component | Projecting to one dimension tends to separate things that are close. UMAP adds a heavy dependency to the server (the map runs in the browser, per ADR-0033) |
| D. Trace the map (2D) coordinates in a serpentine path | Matches the look of the map, but the computation is in the browser, so the server cannot page through it |

### API

| Option | Evaluation |
|---|---|
| A. A separate endpoint per image (adopted) | The meaning of an item is constant. The date order (`GET /api/runs`) does not change |
| B. `GET /api/runs?sort=` | One entry point, but the unit of an item (Run / image) changes with the order |

### Order within a group

| Option | Evaluation |
|---|---|
| A. Oldest first (adopted) | The flow of the work can be followed |
| B. Newest first | Consistent with the date order, but the date order is enough for seeing new images |

### How it looks at a large scale (section 6)

| Option | Evaluation |
|---|---|
| A. Oldest first + include or exclude by group + only the head of each group (adopted) | Buried history can be reached from both ends, and large groups can be left out, or sections shortened to see the whole |
| B. Jump to a date (choose a day in a calendar) | Can be built by starting from the date keyset, but is useful only if you remember "what I did on which day". To be added if it becomes necessary |
| C. Collapse group sections (press the heading to open and close) | Paging uses a keyset, so skipping collapsed sections requires the server to know about sections. That becomes the same mechanism as showing only the head (`per_group`), so the opening operation was combined into "Show all" (a filter) |
| D. Three states per group (include / exclude / not specified) | Both can be chosen in one list, but the states are hard to read at narrow widths. Instead, one direction is chosen first and then several groups (the API accepts both) |

## Trade-off Analysis

For the similar order, finishing in a few seconds on a local CPU was given priority over a strict optimum (the shortest tour). At k-means boundaries, images that are not similar can be next to each other, which is acceptable for looking through images. The cache key includes a digest of the target set, so even one added image causes a rebuild. Every generation therefore causes a rebuild, but at the assumed scale it takes a few seconds, and it happens only when that order is opened.

The group cursor is a keyset so that the range already loaded does not shift when images are added during generation. For the similar order, the order itself changes, so a keyset would have no benefit, and an offset was chosen.

## Consequences

- There is a new endpoint, `GET /api/history/assets`, and its response types. It is not added to MCP (to be decided separately if it becomes necessary).
- Opening the similar order for the first time takes a few seconds, depending on the scale.
- The history toolbar gains a sort button.
- (Section 6) `GET /api/runs` gains `order` / `group` / `exclude_group`, and `GET /api/history/assets` gains `group` / `exclude_group` / `per_group`. The toolbar gains a group filter button. The group order shows only the head of each group by default.

## Action Items

1. Backend: `GET /api/history/assets`, the group keyset, computing and caching the similar order, tests.
2. Frontend: the sort menu and saving the selection, separator headings (day and group) and per-section layout, separator logic and tests, strings (ja / en).
3. `npm run gen:api`.
4. (Section 6) Oldest first, include or exclude by group, only the head of each group (backend, frontend, tests, strings).
