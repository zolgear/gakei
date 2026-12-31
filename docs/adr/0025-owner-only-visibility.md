# ADR-0025: In authentication mode, show people only what is their own (protecting other people's privacy)

**Status:** Proposed
**Date:** 2026-09-28

On 2026-09-28 the user decided the following.

- When authentication is enabled, other people's privacy must not be violated.
- Sharing is left for the future and is not built this time.
- Admins cannot see other people's Runs or images either.
- Existing data with no recorded creator (from the time of personal mode) is visible only to admins.

On the same day, the user approved the content of this ADR.

## Context

ADR-0019 section 4 set the visibility in authentication mode to "everyone sees everything". The reason was that the tool is for a single organization, so member management is not built. Under that rule, anyone who signs in can see other people's prompts, generated images, uploaded images, and the names and email addresses of the people who ran them. They could also delete and cancel other people's items (addition to ADR-0019 section 4, finding I-6). `list_runs` and `search_assets` in MCP (ADR-0023) return the same range.

Prompts and uploaded images can contain personal content or business secrets. Even inside an organization, it is not desirable for others to see them without the owner's consent.

## Decision

### 1. Visibility

| Mode | What can be seen |
|---|---|
| Personal mode (`AUTH_MODE=none`) | No change (everything; there is one user) |
| Authentication mode (`AUTH_MODE=oidc`) | **Only what the person created.** The same for admins |

- Items with no recorded creator (`created_by_user_id` is NULL; data created in personal mode) are visible **only to admins** in authentication mode. This is because in personal mode the user was acting as an admin.
- No sharing feature (showing things to others) is built. If one becomes necessary, this ADR will be amended to add it.
  - Note (2026-09-30): ADR-0029 added share links that need no sign-in (one image, or a lineage). The scope of a share is checked by a function separate from the visibility decision in this ADR. A feature for users to show things to each other is still not built.
  - Note (2026-11-01): IP materials (ADR-0059) are visible to admins, the people in charge of that IP, and people who have been granted permission (who can only read). Derivatives of an IP are visible to people who share the permission (ADR-0059 section 6). These two are the only exceptions, and the decision is made in `visibility.py`.

### 2. How ownership is determined

| Target | Owner |
|---|---|
| Run | `run.created_by_user_id` |
| Generated Asset | The person who ran the Run that made the Asset |
| Uploaded, mask, and sketch Assets | `asset.created_by_user_id` |
| Group | `asset_group.created_by_user_id` |
| Prompt set | `prompt_set.created_by_user_id` (a new column. NULL for existing rows) |

- Ownership is decided in one place on the server (the visibility functions). Lists, details, image delivery, lineage, search, SSE, and MCP all go through it.
- Access to someone else's item returns **404, not 403**, so as not to reveal that it exists.

### 3. Operations covered

Viewing:
- The Run list, details, and history; Asset details, stock, and search; image delivery (original, preview, thumbnail. ADR-0004); the lineage graph (ADR-0003); and the compare screen.
- Progress SSE, and the running and queued counts (app bar). Only the person's own Runs are counted and streamed.
- All MCP tools (ADR-0023). `created_by=anyone` in `list_runs` is removed.

Changing:
- Canceling, deleting, and re-running Runs; deleting Assets; editing groups; and editing prompt sets. The addition to ADR-0019 section 4, "anyone can delete, cancel, and edit", is changed by this ADR (only the owner can).

Using as input:
- Only Assets the person can see can be specified as a Run's input images and mask. Specifying an Asset the person cannot see gives the same error as when the Asset does not exist.

### 4. Lineage and duplicates

- **Duplicate detection for uploads looks only within the person's own Assets.** Under ADR-0014, re-uploading a downloaded PNG returned the existing Asset if the embedded lineage reference and the content matched. From now on, the existing Asset is returned only when it is visible to the person. If it is not, the image is imported as a new Asset. This prevents someone from learning that another person's image exists merely by having the file.
  - Identical image files are still shared within the storage area, as before (ADR-0004). Users cannot see that a file is shared.
- **If a self-declared lineage reference (`origin_asset_id`, `origin_ref_asset_id`) points to someone else's Asset, that Asset is not shown.** The screen shows only "Another Asset in this instance (cannot be shown)". The content of the embedded metadata itself (ADR-0014, ADR-0018) was written in the file, so it is still displayed as before.
- The lineage graph is built only from nodes the person can see. Because there is no sharing feature, the input restriction in section 3 means a person's Run never takes someone else's Asset as input.

### 5. Admins

- Admins also cannot see other people's Runs, Assets, groups, or prompt sets. They can see only their own items and items whose owner is NULL (section 1).
- The admin settings (the OpenAI key, the ComfyUI connection, MCP, workflow registration, and so on) are unchanged. They are separate from users' data.
- A feature that shows admins counts or cost totals per user will be decided separately if it becomes necessary (not built this time).

### 6. What does not change

- Provenance records (ADR-0003) do not change. Visibility is narrowed on the reading side.
- Behavior in personal mode does not change.

## Options Considered

### Option A: Keep "everyone sees everything" (ADR-0019)
**Pros:** No implementation needed. A team can show each other their results.
**Cons:** Prompts and images are visible to others without the owner's consent.

### Option B: Owner only + a sharing feature
**Pros:** Protects privacy while letting people show what they want to show.
**Cons:** The unit of sharing (groups, single images, how to specify recipients) must be decided, and the screens grow. The user decided to leave it for the future.

### Option C: Owner only, no sharing (adopted)
**Pros:** The rule is simple, and leaks are easy to test for. Sharing can be added later.
**Cons:** To show images to each other, a team has to download and pass them on.

## Trade-off Analysis

The user's judgment was decisive: privacy comes first. The visibility decision is gathered in one place so that sharing can be added later. Then adding sharing only requires widening the condition in that function.

## Consequences

- In authentication mode, users can no longer see each other's Runs and images. The same goes for admins.
- Data created in personal mode is visible only to admins after authentication is enabled.
- `created_by_user_id` is added to `prompt_set` (migration).
- This changes "visibility: everyone sees everything" and "anyone can delete, cancel, and edit" in ADR-0019 section 4, and removes `created_by=anyone` from `list_runs` in ADR-0023.
- Editing titles and tags (ADR-0024. PR #20, not merged yet) and the tag list and counts are also limited to the person's own Assets.

## Action Items

1. [x] The visibility functions (deciding ownership), applied to every endpoint for Runs, Assets, groups, and prompt sets (404 for other people's items)
2. [x] Image delivery, lineage, search, compare, SSE and the running count, and all MCP tools
3. [x] Ownership checks on Run inputs, the scope of duplicate detection for uploads, and the display of self-declared lineage references
4. [x] `prompt_set.created_by_user_id` and its migration
5. [x] Amend the text of ADR-0019 and ADR-0023, and explain this in `docs/auth.md`
6. [x] Tests with two users (and an admin) that check that they cannot see each other's items

Implementation note (2026-09-28): the decision is gathered in `backend/app/domain/visibility.py`, and `backend/tests/test_visibility.py` checks every REST route (enumerated from `app.openapi()`) and each MCP tool. Other people's avatars (`GET /api/users/{id}/avatar`) are also no longer returned, only your own (because no screen shows other people as the creator any more).
