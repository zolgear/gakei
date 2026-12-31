# ADR-0055: Favorites (mark images in the history and filter by the mark)

**Status:** Proposed
**Date:** 2026-10-23

## Context

There is no way to pick out the images worth keeping from a large number of results. Goal 5 of ADR-0001 is "Large numbers of results can be sorted into picked and rejected", and the table of non-goals also gives "projects + flags + tags are enough" as the reason for not building a general-purpose DAM. Groups (ADR-0022), which correspond to projects, and tags (ADR-0024) exist, but flags do not yet. ADR-0003 only designed `asset_mark` (asset_id, user_id, flag (`pick` / `reject`), rating, note; not provenance, so it can be updated).

A user asked to mark and unmark favorites by pressing an icon on the image in the history, and to filter to favorites only.

Related rules:

- ADR-0003: a bipartite graph of Assets and Runs. Provenance columns are append-only, but `asset_mark` is not provenance.
- ADR-0022: the user's own classification (groups) is not provenance and can be changed freely. When an Asset is soft-deleted, its accompanying rows stay and are excluded in lists.
- ADR-0025: in authentication mode, users see only what is their own. Operations on an Asset they cannot see return 404, the same as "does not exist".
- ADR-0054: sorting the history. Date is per Run (`GET /api/runs`); group and similar images are per image (`GET /api/history/assets`). More items are loaded automatically, a little at a time.

## Decision

### 1. Favorites are the first implementation of `asset_mark`

- A favorite corresponds to `flag = pick` in ADR-0003. On screen and in the API it is called "favorite".
- Only favorites are built this time. Reject (`reject`), rating (`rating`), and note (`note`) are not built. Their columns are not added either (creating unused columns first would mean deciding their meaning and defaults now; when they are added, a new migration adds the columns).
- **Per image (Asset) and per user.** In authentication mode, each user has separate marks, and other people's marks are not visible (groups are a classification shared by everyone, but favorites are personal taste, so they are separate). Personal mode (`AUTH_MODE=none`) is treated as an implicit user, with `user_id` NULL (the same as `created_by_user_id` of groups and prompt sets).
- **Per Asset, not per Run.** It is common for one Run to output several images of which only one is good. The history cards are also expanded to one per output (ADR-0054). Marking the Run would not record which image was liked. When favorites are extended to the lineage (ADR-0003), the stock, or the viewer, the same mark can be used as is if the unit is the image.
- **Not provenance.** Marks can be added and removed freely, and removing one deletes the row (when it was removed is not kept). Nothing is written to the provenance columns of Runs or Assets.

### 2. Data model

```
asset_mark(
  id UUID PK,
  asset_id UUID NOT NULL FK asset.id,
  user_id UUID NULL FK app_user.id,     -- NULL in personal mode
  flag VARCHAR(16) NULL,                -- only 'pick' (favorite) for now
  created_at, updated_at TIMESTAMPTZ NOT NULL
)
UNIQUE INDEX ux_asset_mark_asset_id_user_id (asset_id, user_id)
UNIQUE INDEX ux_asset_mark_asset_id_local (asset_id) WHERE user_id IS NULL
INDEX ix_asset_mark_user_id_flag (user_id, flag)
```

- Each user has only one row per Asset. NULLs are not considered duplicates of each other by a unique constraint (in both SQLite and PostgreSQL), so rows of personal mode are limited to one with a partial unique index on `user_id IS NULL`.
- `flag` is nullable because future rows may hold only a `rating` or `note`. For now, removing a mark deletes the row, so no row has a NULL `flag`. When `reject` is added, `pick` and `reject` will be values of the same column, so that both cannot be set at once (picked and rejected are mutually exclusive).
- **Relation to soft deletion of Assets:** when an Asset is soft-deleted, the row stays, and lists and filters exclude it with `asset.deleted_at IS NULL`. Restoring the Asset (ADR-0008) also restores the favorite (the same as group members; ADR-0022). Marking or unmarking a deleted Asset returns 404.
- The tool that brings the DB in line after originals are deleted by hand (ADR-0046) also deletes the `asset_mark` rows of the Assets it removes.
- After switching to authentication mode, marks added in personal mode (`user_id` is NULL) are visible to no one (they are kept, not deleted). Whether to hand them over to an admin will be decided when it becomes necessary.

### 3. API

All under `require_user`. The target Asset must be visible to the viewer (`get_visible_asset`; ADR-0025) and not deleted. Anything else is 404 (other people's Assets are also the same as "does not exist").

| Method | Path | Content |
|---|---|---|
| `PUT` | `/api/assets/{id}/favorite` | Mark as favorite → `{asset_id, favorite: true}`. Does nothing if already marked (idempotent) |
| `DELETE` | `/api/assets/{id}/favorite` | Remove the favorite → `{asset_id, favorite: false}`. Does nothing if not marked (idempotent) |

- The details of one image carry the state: `favorite: bool` (the viewer's mark) is added to `GET /api/assets/{id}` (`AssetDetail`). The response of restoring (`POST /api/assets/{id}/restore`) is the same. Details are returned for deleted Assets too, so this is `true` if the mark remains.
- Lists carry the state: `favorite: bool` (the viewer's mark) is added to `RunSummary.outputs[]` (`RunOutputRef`). It is fetched by a join in the query that fetches output references in bulk (`bulk_output_refs`), so the number of queries does not grow with the number of items on a page (no N+1). The value is the same in `GET /api/runs`, `GET /api/runs/{id}`, `GET /api/history/assets` (inside `run` of an item), and search results.
- Filtering is done on the server. More items are loaded automatically a little at a time, so filtering only within the loaded pages would mean reading empty pages endlessly in a history with few favorites.
  - `GET /api/runs?favorite=true`: only Runs with one or more favorite outputs (not deleted). The order and the cursor stay as they are (`queued_at DESC, id DESC`).
  - `GET /api/history/assets?favorite=true`: only favorite images. In the group order, the section counts (`groups`) are also the numbers after filtering. In the similar order, the order is built from the favorite images only (not extracted from the overall order). The cache key includes the filter (the key would differ anyway because the digest of the target set changes, but this makes the meaning explicit). The cursors keep their current form (keyset for groups, rank for the similar order).
  - `favorite=false` is the same as omitting it (no filtering). There is no "only non-favorites".
- `favorite: bool` (the viewer's mark) is also added to the items (`AssetSummary`) of the stock list (`GET /api/assets`). It is fetched once for all the Asset ids on a page (no N+1). `GET /api/assets?favorite=true` filters to favorites only (it can be combined with the kind, group, and tag filters; the order and the cursor stay as they are). Other responses that return `AssetSummary` (search results and so on) do not fill it in and always return false (2026-10-23).

### 4. Screen (history)

- **The icon is a heart.** Stars are reserved for future ratings (`rating`; ADR-0003).
- **It goes at the top right of the image** (not in the action row, which is built to fit in one line at narrow widths and has no room). It is a separate element from the image link, so pressing it does not trigger the link (navigation to the viewer).
  - Detailed form (overlaid cards): always shown. Filled if favorite, outlined otherwise.
  - Gallery (masonry, justified rows): a favorite is always shown filled. Otherwise, on devices that can hover, it is shown outlined only on mouse hover or when keyboard focus enters. On devices that cannot hover (`hover: none`, such as phones), the action strip is not shown, but the heart is always shown outlined so that it can be toggled with a tap.
  - The hit area is 32px or more in every form (40px in the detailed form at narrow widths).
  - `aria-pressed` gives the state, and `aria-label` and `title` have the same text ("Favorite").
- Pressing it changes the display optimistically (it rewrites `favorite` of the same Asset in the react-query cache). On failure, it reverts and a toast says so.
- **Filtering:** "Favorites" is added to the filter menu in the toolbar (All / Succeeded / Failed). It is a toggle independent of the status filter (`menuitemcheckbox`), placed below a divider. While filtering by favorites, the button is marked, the same as with the status filter. It works in every sort order.
  - In the date order, a card is shown for each output of a Run, so only the cards of favorite outputs are shown.
  - A card unmarked while the filter is on stays in place until the filter is switched (so that a mistaken press can be undone right away).
  - When nothing matches, "No favorites" is shown.
- **Shape, transparency, regions (2026-10-24):** the labels on the detailed cards (overlaid form) are reorganized. "Regions N" (there are boxes of ADR-0053), which shows whether something was used in the generation, goes in the upper row next to "Inputs N". Properties of the output go at the left of the action row: "Transparent" (`params.background = transparent` and the provider is OpenAI (or fake); it is not shown for `auto` or for providers without a background setting, because it cannot be determined) and the actual dimensions (`1536×1024`, the same as on hover in masonry and justified rows). The shape ("Square", "Portrait", "Wide"; square if the long side / short side of the output's actual dimensions is 1.1 or less) is used only for filtering and is not shown on the card. There are no chips for quality, output format, or count (the cards on the search page stay as they are). If the labels do not fit in the action row, they wrap to the row above.
  - The filter menu gets the shape (Any shape / Square / Portrait / Wide) and toggles for "Transparent" and "Regions". Like favorites, these filter on the server (`shape=square|portrait|wide`, `transparent=true`, and `regions=true` of `GET /api/runs` and `GET /api/history/assets`). Per Run, the condition is "any output that is not deleted has that shape"; per image, it is the shape of that image. When filtering by shape in the date order, only the cards of outputs with that shape are shown. The rules are the same in the frontend and on the server (`historyLabels.ts` and `history_filters.py`). In the URL they are `shape=`, `transparent=1`, and `regions=1`.
- Like the status filter, the selection is kept in the URL query (`/?status=failed&favorite=1`; default values are omitted; 2026-10-23). It survives a reload, and back/forward returns to the filter at that time. Switching does not add to the browser history (replace). Entering again from "History" in the app bar gives `/`, which clears it. Tapping "History" again while the history is open only returns to the top and does not clear the filter. Invalid values are ignored and the default is used. The display form and the sort order are still remembered in the browser and not put in the URL.
  - At first it was restored from memory within the screen, only when returning with back/forward (it was lost on reload).

### 5. Screen (places that show one Asset)

- A heart button is placed in the heading row in the following three places. Unlike the history, it is shown regardless of which screen it was opened from.
  - Viewer (`/assets/:id`): first in the row of icons in the heading row (to the left of "Generated details").
  - Lineage graph panel (when an Asset node is selected on `/lineage` or in the studio's lineage mode; a sheet from the bottom at narrow widths): to the left of "Generated details" (ⓘ).
  - Preview panel of the map: to the left of the collapse button.
- The frame and size are the same as the other icon buttons in that place (40 to 44px at narrow widths). A favorite is a filled heart in the same accent color as in the history; otherwise it is outlined. `aria-pressed`, `aria-label`, and `title` are the same as in the history.
- It is not shown until the details arrive (because the state is unknown). A deleted Asset cannot be marked or unmarked, so the button is shown disabled.
- Pressing it changes the display optimistically; on failure it reverts and a toast says so. The caches rewritten are the Asset's details, the Run's details, and the history lists (per Run and per image), so a mark added in the history looks the same in the viewer and the panels, and the other way around.

### 6. Screen (stock)

- A heart is placed at the top right of the tiles in the sidebar's stock (2026-10-23). It behaves the same as in the history gallery: a favorite is always filled; otherwise it is outlined, only on mouse hover or keyboard focus on devices that can hover, and always on devices that cannot. The hit area is 32px. It is a separate element from the image button, so pressing it neither opens the tile nor starts a drag. In selection mode, selecting tiles takes priority and the heart is not shown.
- The stock lists (`['assets', ...]`) are added to the caches that are rewritten, so that a mark added in the stock looks the same in the history, the viewer, and the panels, and the other way around.
- A "Favorites" chip is added to the filter popover. It is a toggle independent of the kind and can be combined with tags. It filters on the server (`favorite=true`). The section counts of groups stay the numbers before filtering (the same as the tag filter). A tile unmarked while the filter is on stays in place until the filter is switched, as in the history. The selection exists only within the panel and is cleared when the panel is reopened (the same as the kind).

## Options Considered

### Unit of the mark

| Option | Evaluation |
|---|---|
| A. Per Asset and per user (adopted) | Matches the unit of the history cards. The same mark can be used in the lineage, the stock, and the viewer |
| B. Per Run | Does not record which of several outputs was liked |
| C. Per Asset, shared by everyone | Consistent with groups, but taste differs from person to person. In authentication mode, other people's marks would be mixed in |

### Shape of the table

| Option | Evaluation |
|---|---|
| A. `asset_mark` with only `flag` (adopted) | Part of the design of ADR-0003. It can be extended by adding a value for `reject` and columns for `rating` / `note` |
| B. A dedicated `asset_favorite` table | Simple, but another table is needed when pick/reject and ratings are added |
| C. Create all the columns of ADR-0003 (`flag`, `rating`, `note`) now | The meaning and defaults of unused columns would have to be decided now |

### Where to filter

| Option | Evaluation |
|---|---|
| A. Server (adopted) | Works with automatic loading. Even a few favorites appear right away |
| B. Client (the same as the status filter) | Can filter only the pages already loaded. If favorites are on old pages, they do not appear until everything is loaded |

## Trade-off Analysis

Because `user_id` is NULL in personal mode, uniqueness needs a partial unique index. Using a string that identifies the user (`local` in `user_preference.owner`) would need only one index, but a foreign key to `app_user` would not be possible, and the handling would differ from other tables (`created_by_user_id`).

Keeping a card that was unmarked while the filter is on means the display and the server state differ for a while. Being able to undo a mistaken press was given priority. Switching the filter brings them back in line.

## Consequences

- There is a new table, `asset_mark`, and a migration.
- `RunOutputRef` gains `favorite`, and `GET /api/runs` and `GET /api/history/assets` gain a `favorite` query parameter.
- A heart button appears at the top right of images in the history, and "Favorites" appears in the filter menu.
- The labels on the detailed cards become inputs and regions (upper row) and transparency and actual dimensions (lower row), and the filter menu gains shape, transparency, and regions. The list APIs gain the `shape`, `transparent`, and `regions` parameters (2026-10-24).
- `AssetDetail` gains `favorite`, and a heart button appears in the heading rows of the viewer, the lineage graph panel, and the map preview.
- `AssetSummary` gains `favorite`, and `GET /api/assets` gains a `favorite` parameter. Stock tiles gain a heart, and the filter gains "Favorites".

## Action Items

1. Backend: the `asset_mark` table and migration, the API to mark and unmark, `favorite` in lists, filtering, adding the table to the targets of the ADR-0046 tool, tests.
2. Frontend: the heart button (three display forms), optimistic updates, the toggle in the filter menu, the empty state, strings (ja / en).
3. `npm run gen:api`.
4. `favorite` in `AssetDetail`, heart buttons in the viewer, the lineage graph panel, and the map preview, and cache synchronization (section 5).
5. Hearts on stock tiles, `favorite` in the list and filtering, and cache synchronization (section 6; 2026-10-23).
6. Candidates (not built this time): favorites in the Run details and in the list of search results, MCP tools (`favorite` in lists and filtering), marks in the lineage graph, reject (`reject`) and rating (`rating`).
