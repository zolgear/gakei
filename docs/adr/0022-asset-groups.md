# ADR-0022: Groups (organizing the stock by hand)

**Status:** Proposed
**Date:** 2026-09-27

## Context

The stock (`GET /api/assets`) offers only filtering by kind and deletion. Pick/reject (`asset_mark`) and tags of ADR-0003 are only designed and are not implemented in the local MVP. As generations and imports pile up, the stock reaches hundreds of images, and nothing can be found unless users can make collections such as "images for this project" or "reference images".

Lineage is an axis that shows the provenance of generation. A separate axis is needed for classification by the user's intent. The non-goals table of ADR-0001 says "projects + flags + tags are enough" as the reason for not building a "general-purpose DAM (managing arbitrary files, folder hierarchy)". Nothing yet corresponds to this "project".

Issue [#6](https://github.com/zolgear/gakei/issues/6). Automatic organization (classification by tags or a VLM; [#5](https://github.com/zolgear/gakei/issues/5)) comes later. This ADR decides only the container for organizing by hand.

## Decision

### 1. Scope

- **Groups are flat collections without a hierarchy.** **An Asset belongs to only one group** (changed from many-to-many on 2026-09-28; belonging to several is a property of tags, which is the scope of the future #5). Putting an image in a group is always a "move", and it leaves its previous group. Folder hierarchies and nested groups are not built (the order among groups is decided by the user; section 2).
- **Groups are not provenance.** Renaming, adding and removing members, and deleting groups can be done freely (outside the append-only rule of ADR-0003; treated like tags and `asset_mark`).
- Groups are shared by all users (they are not separated per person even in oidc mode, in line with "everyone can view everything" in ADR-0019). Creating and changing them is not limited to admins.
- They cover Assets that are not deleted, of any kind (masks can be put in too).
- **How they are used is not restricted.** Three ways into a group are assumed (added 2026-09-27). (a) A group is chosen when generating, and the outputs go into it. (b) The user organizes by hand after generating (drop, selection mode, viewer). (c) In the future, images are classified automatically by type (illustration, character, material, and so on) (#5). This time (a) and (b) are built. When (c) is added, it is also assumed that a person can remove members that were added automatically. (c) was built in a form where clusters found with image embeddings are offered as suggestions, and only those a person accepts become groups (nothing is added automatically; added 2026-10-24, ADR-0056).

### 2. Data model

```
asset_group(
  id UUID PK,
  name VARCHAR(100) NOT NULL,
  position INTEGER NOT NULL,                      -- order decided by the user (smaller is higher; added 2026-09-28)
  created_by_user_id UUID NULL FK app_user.id,   -- NULL in none mode (same as ADR-0019)
  created_at, updated_at TIMESTAMPTZ NOT NULL,
  deleted_at TIMESTAMPTZ NULL                     -- soft delete (same as prompt_set; leaves room for restoring)
)
asset_group_member(
  asset_group_id UUID FK asset_group.id,
  asset_id UUID FK asset.id,
  added_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (asset_group_id, asset_id)
)
UNIQUE INDEX ux_asset_group_member_asset_id (asset_id)   -- an Asset is in only one group (changed from a normal index on 2026-09-28)
```

- Removing a member is a physical delete. Deleting a group only sets `deleted_at` and keeps the member rows (no restore API for now). When an Asset that remains in a deleted group is put into another group, its row moves (membership is always one row).
- When an Asset is soft-deleted, its member row stays, and lists exclude it with `asset.deleted_at IS NULL`. Restoring the Asset (ADR-0008) also puts it back in the group.
- The cover image is not stored in a column; the list response returns the member with the latest `added_at`.
- **The group chosen when generating** is held in `run.asset_group_id` (nullable, FK `asset_group.id`). It is written only once, at creation, so it does not violate the append-only rule of ADR-0003. Right after a Run succeeds and its output Assets are ingested, the worker puts them in the group (`added_at` is the ingestion time). If the chosen group was deleted before execution, the Run succeeds without adding them (it is not marked as failed).
- **The user decides the order** (added 2026-09-28). Groups are returned in ascending `position` (ties by `created_at DESC`), and a new group goes to the top (the current minimum − 1). Reordering receives the whole order at once and renumbers from 0. **Only explicit reordering changes the order**; adding or removing members, renaming, and additions at generation do not move groups (while they were ordered by `updated_at DESC`, a group jumped to the top every time an image was added).
- Names are 1 to 100 characters after trimming surrounding whitespace. Duplicate names are not forbidden (there is little reason for the server to refuse a name the user chose).

### 3. API

All require `require_user` (the default of ADR-0019).

| Method | Path | Content |
|---|---|---|
| `GET` | `/api/asset-groups` | All groups that are not deleted, ordered by `position ASC, created_at DESC` (changed from `updated_at DESC` on 2026-09-28). Each row is `{id, name, member_count, cover_asset_id, created_at, updated_at}` (`member_count` and `cover_asset_id` consider only Assets that are not deleted; no paging, the same as prompt-sets) |
| `POST` | `/api/asset-groups` | `{name}` → 201, the created row |
| `PATCH` | `/api/asset-groups/{id}` | `{name}` → the updated row |
| `DELETE` | `/api/asset-groups/{id}` | Soft delete → 204 |
| `PUT` | `/api/asset-groups/order` | `{group_ids: [UUID, ...]}`: the ids of all groups that are not deleted, in the desired order. 422 if any are missing or extra. Renumbers `position` from 0 and returns the groups in list order (added 2026-09-28) |
| `POST` | `/api/asset-groups/{id}/assets` | `{asset_ids: [UUID, ...]}` (1 to 200). **Moves them to this group**: if an Asset is in another group, it is removed from there first (2026-09-28). Those already in the group are ignored; a deleted or nonexistent Asset rejects the whole request with 404 → the updated group row |
| `POST` | `/api/asset-groups/{id}/assets/remove` | `{asset_ids}` → those not in the group are ignored → the updated group row |
| `GET` | `/api/assets?group_id=` | Adds `group_id` to the existing list. Can be combined with `kind`; the order and the cursor stay as they are (`created_at DESC, id DESC`). A nonexistent or deleted group returns 404 |
| `GET` | `/api/assets?ungrouped=true` | Only Assets that are not in any group that is not deleted (the "Ungrouped" section of the stock). 422 if specified together with `group_id` |

- `RunCreateRequest.asset_group_id` (optional). If it does not exist or is deleted, 404 `assetGroups.notFound`. `asset_group: {id, name} | null` is added to `RunSummary` / `RunDetail` (null for a deleted group; **only for restoring it to the form on a re-run**; not shown on screen; changed 2026-09-28).
- `AssetDetail.group: {id, name} | null` is added (changed from `groups: []` on 2026-09-28). The viewer's details use it to show, switch, and clear the group. It is not added to `AssetSummary` (it would make lists heavier).
- Adding or removing members and renaming advance the group's `updated_at`.
- `PATCH`, member operations, and `group_id` filtering on a deleted group return 404.

### 4. Screen

Groups are presented as **containers**, not as a "filter" (the same form as the Claude Code sidebar, which lists sessions under groups; changed on 2026-09-27 after trying a row of filter chips and a vertical list).

- **The stock panel is divided into a section per group.** From the top: the "Ungrouped" section, then a section for each group (in the order decided by the user; `position ASC`) ("Ungrouped" moved to the top on 2026-09-27, so that the "+" for creating a group is at the start of the list of groups). Each section consists of a heading row (open/close mark, name, count, and "⋯" at the right end) and a grid of thumbnails below it (the existing 2-column tiles). "Ungrouped" is fetched with `GET /api/assets?ungrouped=true` and each group with `GET /api/assets?group_id=`. The kind chips stay as a filter common to all sections (with the heading "Type"). The sketch and mask chips appear only when the "Display" setting shows them. When it does not, fetching each section and the counts and covers of groups are also limited by `kind` to generated images and uploads (2026-10-04, ADR-0035).
- **Opening and closing**: sections can be collapsed. The state is kept per group in localStorage (`gakei:stock-group-open`, a JSON of id → boolean), and the default is open. A collapsed section is not fetched. Each section shows the first page (30 items), and "Show more" adds more. Only "Ungrouped" loads more automatically through a sentinel at its end (the existing infinite scroll).
- **An empty group** shows a "Drop images here" frame below its heading.
- **Putting in**: **dragging and dropping** a tile onto a section heading (or an empty frame) puts it in that group (using the same `dataTransfer` type as the existing drag for "use as input"). An image belongs to one group, so dropping it on another section moves it there and it disappears from the original section. Dropping it on the "Ungrouped" heading (or its empty frame) removes it from its group (without confirmation). Dropping files from the PC onto a section (heading, tile, or empty frame) uploads them and puts them in that group. If a file matches an existing Asset, that Asset is also moved to the group. Dropping on the "Ungrouped" section or on blank space in the panel does not put them in any group (added 2026-11-09). For environments where dragging is not possible (touch) and for bulk operations, there is also a **selection mode**: "Select" in the header lets you check tiles, with "N selected", "Move to a group" (popover: the list and "New group…"), "Remove from group", and "Clear selection" at the bottom.
- **Taking out**: "Remove" (×, next to the existing delete button), which appears on hover over a tile in a section, removes the image from that group (without confirmation; the Asset is not deleted).
- **Reordering** (added 2026-09-28): dragging a section's heading row onto another section's heading moves it to that position (before it on the upper half of the target, after it on the lower half; a line shows the insertion position). It uses a different `dataTransfer` type from image dragging. "Ungrouped" is fixed at the top and does not move. For environments where dragging is not possible, "Move up" and "Move down" are also in the heading's "⋯". The order is saved on the server and is the same in the stock sections, the selection in the form, and the popover for adding.
- **Group operations**: a "+" icon button is at the right end of the "Ungrouped" heading row (where other sections have "⋯"). It has no text label; the explanation goes in a tooltip and `aria-label` (the principle "explanatory text goes in tooltips" of ADR-0009). Pressing it shows a name input in place below the heading row (Enter creates, Escape cancels), and the section of the new group appears, empty, right after "Ungrouped". It is not in the panel header (next to the stock heading it looks detached from the list of groups). The section heading's "⋯" has "Rename" (input in place) and "Delete" (confirmation dialog; the Assets are not deleted).
- **Choosing when generating**: **directly below the model** in the generation form there is a "Group" selection (None / each group). Creating a new one is not an option in the list but a "+" icon button to the right of the field (the same look and operation as the "+" in the stock's "Ungrouped" heading: no label, tooltip and `aria-label`, pressing it shows a name input below, Enter creates the group and selects it, Escape cancels). The chosen value is held as form state (treated like the other parameters) and also comes back on a re-run ("Re-run with same settings" in the history). In addition, **the last chosen group is remembered in localStorage (`gakei:last-asset-group`)** and becomes the default when "New" resets the form ("None" if the group is gone). This assumes that people keep generating for the same project. After submitting, the outputs appear in that group's section (the position and the creation operation were aligned with the stock on 2026-09-27). On 2026-12-22 it moved to a single line after the main parameters (ADR-0009 section 1, "Rework of the studio").
- **Operations on a single image**: a "Group" section is added to the details in the viewer (`/assets/:id`). It shows the group as one chip, with × to remove it. "Change" opens the same popover to move the image to another group ("Add to a group" if it is in none).
- **Groups are information that changes later, not provenance.** They are not shown in the history cards, the Run details (Generated details), or the lineage graph, and are not embedded in the lineage information of downloaded PNGs (ADR-0014). The group is visible only in the stock sections and the viewer's details (on 2026-09-28, the display of "the group chosen when generating" in the history cards and the Run details was dropped).
- Opening and closing sections, the selection mode, and the actions at the bottom must also be usable at narrow widths (under 768px) (ADR-0009). Drag and drop is only needed on PCs.
- Strings are in `stock.groups.*`, `stock.selection.*`, and `viewer.groups.*` of `frontend/src/i18n/locales/{ja,en}.json`, and on the server in `assetGroups.*` of `backend/app/locales/{ja,en}.json` (ADR-0015).

## Options Considered

### Option A: Implement tags first and make groups a kind of tag
**Pros:** One set of tables is enough. The tag design of ADR-0003 can be used as is.
**Cons:** "Collections" and "labels for properties" are used differently. Groups are few and chosen from a list; tags are many and used for search. With the automatic tagging of #5, the classification made by people would be buried under automatic tags.

### Option B: Flat groups (adopted; an image belongs to one)
**Pros:** The shortest way to give users the "collection per project" they want. The data model does not change when automatic organization is added.
**Cons:** Adding tags later makes two axes of organization. This is accepted because it follows "projects + flags + tags" in ADR-0001.

### Option C: Folder hierarchy
**Pros:** Close to a file manager and intuitive.
**Cons:** A non-goal of ADR-0001 (general-purpose DAM). An Asset cannot be placed in several contexts.

### Presentation: a filter or a container
At first, groups were built as a "filter" like kind, with a row of chips and a vertical list. On screen, however, they could not be told apart from the kind filter, and they did not match the operation users have in mind, "put the images for this project in here". The design was changed to divide the stock itself into group sections and put images in by dropping (2026-09-27).

### Fetching the list: a new `GET /api/asset-groups/{id}/assets`, or `GET /api/assets?group_id=`
Adding `group_id` to the existing list is adopted. The stock panel's infinite scroll, the combination with kind, and the cursor implementation can be used as they are, and the frontend only passes one more argument.

## Trade-off Analysis

- Duplicate names are allowed, so groups with the same name can be listed together. The order is `updated_at DESC`, so the one touched most recently comes first and they can be told apart. A constraint will be added if it becomes necessary.
- Member rows are physically deleted, so "who removed it and when" is not kept. This is accepted because groups are not provenance.
- `member_count` is counted on every list. There are few groups, and the member table has a primary key and an index on `asset_id`, so the amount is no problem on either SQLite or PostgreSQL.
- The migration only creates new tables and does not use `batch_alter_table`. It works as is with #4 (PostgreSQL).

## Consequences

- A note is added to "general-purpose DAM" in the non-goals table of ADR-0001: flat groups correspond to "projects" and are not a non-goal.
- Alembic `0012_asset_groups`. `AssetGroup` / `AssetGroupMember` in `backend/app/domain/models.py`, the operations in `backend/app/domain/asset_groups.py`, and the router in `backend/app/api/asset_groups.py`. The change to `AssetDetail` requires `npm run gen:api`.
- #5 (automatic tags and titles) will be designed by adding rules that "put images in automatically" (classification by type and so on) to the groups of this ADR. #8 (agent) uses this API as a tool.

## Action Items

- [x] AI-1: migration, models, domain, router, tests (backend)
- [x] AI-2: group rows in the stock panel, selection mode, popover, the viewer's section, i18n, tests (frontend)
- [x] AI-3: the addition to ADR-0001, the row in the ADR README, updating the structure in CLAUDE.md
- [x] AI-5: reordering (`position`, `PUT /api/asset-groups/order`, dragging headings and "up / down")
- [x] AI-4: choosing a group when generating (`run.asset_group_id`, adding in the worker, the selection in the form, the display in the history and Run details)
