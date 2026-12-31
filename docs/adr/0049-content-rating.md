# ADR-0049: Content rating of images (rating with WD Tagger, and masking in lists)

**Status:** Proposed
**Date:** 2026-10-14

On 2026-10-14 the user gave the following instructions.

- Use the tagger's information to rate images.
- There are five levels: Green, R, X, XX, and XXX. Show the rating on Assets, and let the detailed parameters be checked by expanding it.
- Blur and mask images rated R or above in the history and on assets, and show the rating on top of the mask.
- Let users choose which ratings to mask in the user settings.

On the same day the user decided the following four points.

- The levels are divided by the strength of sexual expression (violence and gore are not covered). WD's rating is the base, and general tags raise the level.
- People can change a rating. A level chosen by a person is not overwritten when the image is rated again.
- Images that have not been rated yet are not masked. "Also mask unrated images" can be chosen in the settings.
- The setting for which levels to mask is saved on the server, per user.

The user approved this ADR on the same day.

On 2026-10-15 the user gave the following instructions, and section 5 was amended (masking on the map, and the action to mask again).

- If the mask setting is enabled, mask the map too. On the map, masking is switched on or off for the whole map, not image by image (with an eye icon or similar).
- In the history too, after a mask has been removed, place an icon that masks the image again.
- Move the rating section in the information panel below the tags (section 4).

The user approved this amendment on the same day.

## Context

- WD Tagger v3 (ADR-0024, section 3) outputs probabilities for the four rating labels (`general`, `sensitive`, `questionable`, `explicit`) besides general tags and character tags. Today the rating is discarded, and general tags below the threshold (0.35 by default) are discarded too.
- The values needed for rating come from the same single inference used to suggest tags. No additional model or external API is needed.
- `asset_mark.rating` in ADR-0003 is an evaluation for adoption (stars) and is a different thing. To avoid a name collision, this ADR calls the rating `content_rating`.
- All display settings are currently in the browser (localStorage). There is no place yet on the server for per-user settings. In personal mode (`AUTH_MODE=none`) there is no `app_user` row (ADR-0019).
- Each screen draws thumbnails itself with `<img src={assetUrl(id, 'thumb')}>`, and there is no shared component.

## Decision

### 1. Levels and rating rules

There are five levels, with the identifiers `g`, `r`, `x`, `xx`, and `xxx`. They are displayed as "Green", "R", "X", "XX", and "XXX".

**Base level:** the four rating probabilities are ordered from weakest to strongest: `general`→`g`, `sensitive`→`r`, `questionable`→`x`, `explicit`→`xx`. The strongest level whose cumulative probability is 0.5 or more is chosen (the median). Compared with choosing the level with the highest probability, this leans more toward the stronger side when the probabilities are split.

Example: general 0.45, sensitive 0.40, questionable 0.10, explicit 0.05 → the cumulative probability of sensitive and above is 0.55 → `r`.

**Raising by general tags:** if the probability of one of the following tags is at or above its threshold, the level is raised to at least that level. It is never lowered. The probabilities used for rating are the values before anything is discarded by the tag threshold (ADR-0024).

| Raised to | Tags (WD spelling) | Threshold |
|---|---|---|
| `r` | swimsuit, bikini, underwear, panties, bra, lingerie, cleavage | 0.6 |
| `x` | nipples, topless, bottomless, nude, completely_nude | 0.5 |
| `xx` | pussy, penis, testicles, anus, clitoris, erection | 0.5 |
| `xxx` | sex, vaginal, anal, oral, fellatio, cunnilingus, paizuri, handjob, footjob, masturbation, group_sex, rape, cum, ejaculation, cum_in_pussy, sex_toy, dildo, vibrator | 0.5, but only when the level so far is `xx` or above |

- `xxx` is used when, in addition to `xx` (genitals or explicit expression), there is a tag that indicates a sexual act. A sexual act tag alone does not make it `xxx` (to avoid jumping straight to the top level on a false detection).
- The rules (the table and the cumulative threshold) are kept in the code (`domain/content_rating.py`) and have a version, `RULES_VERSION`. Changing the table raises the version. They cannot be changed on the settings screen (do not add more ways to tune. When in doubt, don't build it).
- Raising the version does not automatically rate already rated images again. The bulk rating in the admin settings (section 4) can be widened to cover "ratings from an old version" as well.

### 2. Storage

A new table, `asset_content_rating`, is created. It is not provenance, so it may be updated (treated the same as titles and tags in ADR-0024).

| Column | Content |
|---|---|
| `asset_id` | Primary key. Foreign key to the Asset |
| `level` | The level used for display. The person's level if a person has chosen one, otherwise the automatic level. NULL if not rated |
| `source` | `auto` / `user` |
| `auto_level` | The automatically rated level (kept even if a person overrides it) |
| `status` | `queued` / `running` / `succeeded` / `failed` (NULL means not run). Also serves as the queue |
| `error` | The reason for a failure |
| `model` | The WD model used for rating |
| `rules_version` | The version of the rating rules |
| `scores` | The four rating probabilities (JSON) |
| `signals` | Tags in the raising table with a probability of 0.2 or more, and their probabilities (JSON). Those that exceeded their threshold and raised the level are marked |
| `judged_at`, `updated_at` | Times |

- When a person chooses a level, `source = user` and `level` is set to the person's level. "Revert to automatic" sets it back to `source = auto`, `level = auto_level`.
- Rating again rewrites only the columns from `auto_level` down, and does not change `level` if `source = user`.

### 3. Running the rating

- Rating is done with the WD Tagger model, and nothing is sent outside.
- "Rate images" (`content_rating_enabled`, off by default) is added to "Auto titles and tags" in the admin settings. A WD model must have been downloaded. It can be turned on independently of ONNX tagging (`onnx_enabled`), for cases where only the rating is wanted and not tags. It uses the same model as `onnx_model`.
- When ONNX runs to suggest titles and tags, the rating is also written from the result of the same inference (the inference is not run twice).
- Otherwise, the existing annotator worker picks up rows with `asset_content_rating.status = 'queued'` and rates them with WD only. Like the suggestions in ADR-0024, section 4, this is not a Run.
- **On import:** if rating is on, rating is queued on every import of a generation output, an upload, or a sketch (always, separately from `auto_on_ingest` for titles and tags). This is because masking is useful only when rating is done right after import. Masks (mask images) are excluded.
- **Bulk rating:** from the admin settings, unrated images (and automatic ratings from an old version) are queued together. The number is shown before it runs.
- **Rating a single image again:** run from the Asset's details.
- On failure, `failed` and the reason are kept, and it is not retried automatically (the same as ADR-0024, section 4).

### 4. Screens: showing the rating

- **Information panel in the viewer:** the "Rating" section is placed below the tags section (moved from below the title on 2026-10-15).
  - A badge for the level (shown for Green too), and whether it is automatic or set by a person.
  - Controls to choose a level, and "Revert to automatic".
  - Expanding it shows: the four rating probabilities, the raising tags and their probabilities (with a mark on those that raised the level), the model, the version of the rules, the time of the rating, and the automatic level (when a person has overridden it).
  - A button to rate again, and the waiting and failed states.
- **Cards (history, stock, search results, and so on):** if the image has been rated, a small badge shows the level. Green uses an unobtrusive color.
- Unrated images show no badge. If rating is off (admin settings), the section in the information panel is not shown either (as in ADR-0024, features that cannot be used are hidden).

### 5. Screens: masking

- **What is masked:** images at the levels chosen in the user settings. The default is `r`, `x`, `xx`, `xxx` (R and above). "Also mask unrated images" is off by default.
- **Appearance:** the thumbnail is blurred with CSS (`filter: blur()`, and `overflow: hidden` to cut off the blurred edges that spill over), and a badge with the level is placed over the center.
- **Showing temporarily:** clicking (tapping) a mask removes it from that image only. It comes back when the page is reloaded (neither the server nor the browser remembers it). The same applies to the large image in the viewer, where a "Show" button is placed on the mask.
- **Masking again (2026-10-15):** an image whose mask has been removed (one at a level that the settings mask) shows only a closed-eye icon in the corner (without text or the level; the user's instruction on the same day). Pressing it masks that image again. It is shown in place of the corner badge, so it does not overlap other marks or buttons. The large images in the viewer and in Compare also have a button with the same icon at the bottom right.
- **Where it applies:** a shared component (`AssetThumb`) is made and used in the following places.
  - History cards and rows, and results in the Studio
  - Stock tiles and image selection (the picker)
  - The large image, output thumbnails, and similar images in the viewer
  - Search results, duplicate candidates, lineage nodes, Compare
  - The assistant's image cards (ADR-0048)
  - The map (ADR-0033, 0047. Added 2026-10-15. See "Map" below)
- **Map (2026-10-15):**
  - `content_rating` is added to the map's source data (the nodes of `GET /api/embeddings/graph`).
  - The map draws images on a canvas, so for a masked image it draws a blurred image (made by shrinking the thumbnail and stretching it back, and kept only in the browser's memory). The level is not placed over thumbnails on the map (the user's instruction on the same day).
  - Masks are not removed image by image. Clicking a node still selects it (preview) and is not an action to remove the mask.
  - A button with an eye icon is placed in the toolbar and switches masking off or on for the whole map. If the map has no images to mask, it is not shown. The switch is kept only in memory, and reloading the page masks the images again (the same as "showing temporarily" for a single image). Removing the mask on the whole map does not change the state of single images in the history and elsewhere.
  - While the map is masked, the large preview image is also blurred and shows the level.
- **Where it does not apply:**
  - The public pages of share links (ADR-0029): what is shared is an image the owner has chosen, and the person looking at it is not signed in.
- **This is a mask for display, not an access restriction.** The image before blurring also reaches the browser. Blurred derived images are not made on the server (so as not to add to the versions of derived images, ADR-0036). The docs say so.
- Images that MCP and the assistant pass to an AI are not masked (because this is not display). Instead, `content_rating` is added to the Asset information.

### 6. Per-user settings (on the server)

A new table, `user_preference`, is created.

| Column | Content |
|---|---|
| `owner` | The `app_user.id` as a string in authentication mode, `local` in personal mode |
| `key` | The name of the setting (for example `content_rating.mask_levels`) |
| `value` | JSON |
| `updated_at` | Time |

- The primary key is (`owner`, `key`). Personal mode has no `app_user` row, so `owner` is held as a string and not as a foreign key.
- The API is `GET /api/users/me/preferences` and `PATCH /api/users/me/preferences`. Unknown keys and values of the wrong shape return 422.
- There are two keys this time: `content_rating.mask_levels` (an array of levels, default `["r","x","xx","xxx"]`) and `content_rating.mask_unrated` (boolean, default false).
- A "Rating mask" section is placed under "Display" in the user settings. Like the other display settings, it has no save button and is saved as soon as it is changed. It is not covered by the display page's action that clears the settings stored in the browser (because it is a server setting).
- Existing display settings (localStorage) are not moved.

### 7. API

- `content_rating` (the level, null if not rated) is added to `AssetSummary`, `RunOutputRef`, and the list responses that inherit from `AssetSummary`. Lists fetch it for all items in one query (the same shape as `bulk_titles`).
- `content_rating_detail` (the columns of section 2 and the state) is added to `AssetDetail`.
- `PUT /api/assets/{id}/content-rating` lets a person choose a level (`{"level": "x"}`. `null` reverts to automatic). `POST /api/assets/{id}/content-rating/judge` rates the image again.
- `POST /api/settings/annotation/content-rating/backfill` (administrators) runs the bulk rating. It returns the number of images.
- The visibility is the same as for Assets now (ADR-0025: only one's own).
- `content_rating` is added to the results of `get_asset` and `search_assets` in MCP and to those of the assistant's tools. Writing through MCP is not provided.

## Options Considered

- **Use WD's four levels as they are:** the simplest to implement, but the user's instruction is five levels. General tags are used as well, in order to separate images with and without sexual acts within explicit.
- **Decide the base level by the highest probability:** leans to the weaker side when the probabilities are split (general 0.45, sensitive 0.40, and so on). For masking it is better to lean to the stronger side, so the cumulative value (the median) was chosen.
- **Make blurred derived images on the server:** the original image would not have to be passed to the browser, but there would be more kinds and versions of derived images, and URLs would change every time the mask setting changed. Restricting access is not the purpose, so this is not adopted.
- **Keep the setting in localStorage:** consistent with the existing display settings, but it would have to be set again on every device. The user chose the server.
- **Let the rules be changed on the settings screen:** gives more ways to tune, but makes the screen and validation heavier. For now they are managed by the version in the code.

## Trade-off Analysis

- The rating depends on the accuracy of WD Tagger. WD is made for illustrations and is not suited to photos (ADR-0024). This is compensated for by letting people correct it.
- The mask is for display, and the original image can be seen with the browser's developer tools or a direct URL.
- Images are rated on every import, so turning rating on increases the CPU load (one WD inference. A few seconds with vit on a Raspberry Pi 5).
- For the few seconds until rating is done, the image is treated as unrated and is not masked by default. The history updates to the rated level through SSE and refetching.

## Consequences

- Two new tables (`asset_content_rating`, `user_preference`). Migration 0034.
- The places that draw thumbnails move to a shared component.
- `user_preference` can also be used for future per-user settings.

## Action Items

1. [ ] `domain/content_rating.py` (rules, rating, storage, the bulk queue) and migration 0034.
2. [ ] Return the probabilities of the rating and the raising tags from `WdTagger`, and write ratings in the annotator worker (both when sharing the inference for suggestions and when only rating).
3. [ ] Admin settings (`content_rating_enabled`, bulk rating, number of images).
4. [ ] `user_preference` and `/api/users/me/preferences`.
5. [ ] API (`content_rating` in lists, details, a person's choice, rating again), MCP, and the assistant's tools.
6. [ ] Frontend: put `AssetThumb` (mask and badge) in the places listed in section 5, the "Rating" section in the viewer, the "Display" section in the user settings, and the admin settings.
7. [ ] docs (`docs/content-rating.md`), a note in ADR-0024, section 3, README.
8. [ ] (2026-10-15) Map: `content_rating` on nodes, blurred tiles, the switch in the toolbar, the preview.
9. [ ] (2026-10-15) The icon to mask again (`AssetThumb`), and "Mask again" in the viewer and Compare.
