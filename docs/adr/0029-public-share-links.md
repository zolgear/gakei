# ADR-0029: Share links without sign-in (a single image, or its lineage)

**Status:** Proposed
**Date:** 2026-09-30

On 2026-09-30 the user decided the following.

- Shares are for people who know a link that needs no sign-in (anyone who knows the URL can view it). A feature for users of the same GAKEI to show things to each other is not built.
- The unit of sharing is a single image or the lineage of that image. When sharing, the scope of the lineage is chosen from "this image", "with ancestors", and "ancestors and descendants". The scope is fixed at the time of sharing.
- What is shown is the images, and the prompts and parameters used to make them.
- There is no expiry. A share is valid until it is revoked.
- The feature itself can be used only when it has been enabled in the admin settings (disabled by default).
- Whether the original (4K) can be viewed and downloaded is chosen when sharing (allowed by default).

On the same day the user approved the contents of this ADR. The user was undecided about whether to make tags public, and in the end decided not to include them this time (section 3).

Issue [#36](https://github.com/zolgear/gakei/issues/36).

## Context

ADR-0001 made "share links" and "public access from outside" non-goals, and ADR-0025 decided that authentication mode shows people only what is their own, leaving sharing as a future topic. Today, the only way to show a generated image to someone is to download it and pass it on by some other means. That loses GAKEI's records (ADR-0003): the prompt, the parameters, and which image it was edited from.

ADR-0025 gathered the visibility decision in one place (`domain/visibility.py`) so that it can be extended when sharing is added.

## Decision

### 1. Share links

- A share is created with one image (Asset) as the starting point. Only people who can see that Asset (ADR-0025) can create one.
- A link has the form `{PUBLIC_BASE_URL}/s/{token}`. The token is an unguessable random value (`secrets.token_urlsafe(32)`). Without `PUBLIC_BASE_URL`, the link is built from the request URL (the same as `resolve_public_base` in MCP).
- The token is stored in the DB as it is, so that the person who shared can copy the link again later. The approach of keeping only a hash, as for the single-use download URLs (ADR-0023, section 8), is not taken. Anyone who can read the DB can read every image regardless of shares, so keeping it in plain text does not change what is protected.
- There is no expiry. A share is valid until it is revoked.
- The person who shared can revoke at any time. A revoked link returns 404 and cannot be restored (sharing again creates a new token).
- One Asset can have several shares with different scopes and settings.

### 2. Scope (fixed at the time of sharing)

When sharing, choose one of the following three.

| Scope | Images included |
|---|---|
| This image | Only the starting Asset |
| With ancestors | The starting point and its ancestors (Assets found by following the lineage graph (ADR-0003) toward the parents) |
| Ancestors and descendants | The above, plus the descendants (Assets found by following toward the children) |

- The lineage graph is built only from what the person who shared can see (ADR-0025). Assets that cannot be shown and Assets of another instance, which a self-declared lineage reference (ADR-0014) may point to, are not included.
- The list of included Assets is saved when the share is created. Descendants made after that are not added automatically (so that nothing is published unintentionally). To include them, create a new share.
- The screen for creating a share shows the number and thumbnails of the images included before the share is created, so that people can check what will go outside beforehand.
- If an included Asset is soft-deleted later, it also disappears from the share page. If the starting Asset is deleted, the share itself returns 404.

### 3. What is shown and what is not

Shown:
- The images (thumbnail and preview; for originals, see section 4).
- The titles of the images (ADR-0024).
- The prompt and parameters of the Run that made each image (the model, size, quality, and so on, as shown on the run details screen), and the creation date and time.
- For ComfyUI Runs, the final prompt (PE output and so on. ADR-0030). It is shown below the prompt (added 2026-09-30).
- The parameters of ComfyUI Runs (amended 2026-10-01). `run.params` is shown as it is, including `comfyui_*`. This includes the whole graph that was sent (`comfyui_prompt`), the names of the input images (`gakei_{sha256}.png`), the id, name, and template sha256 of the workflow, and the seed used (`comfyui_seed`).
  - Before the amendment, `comfyui_*` was treated as internal values of a ComfyUI Run and not shown, and only the seed was shown, as `seed`. Values were also limited to strings, numbers, booleans, and null, and strings containing the form of a UUID or a sha256 were not shown.
  - Reason for the change: the purpose of sharing is to hand over something that can be reproduced. ComfyUI itself embeds the workflow (`prompt` / `workflow`) in the full-size PNG of its images, so the same information can be learned from the full-size image. Hiding it protects little and only takes away clues for reproducing the image.
  - They are shown even in shares that do not allow the original (section 4), because the parameters are not the image itself.
  - **Values that look secret are masked (added 2026-10-01).** Some custom nodes have an API key or similar written directly in an input (ComfyUI's official API nodes do not put the key in the graph, so this does not apply to them). Among the inputs of each node in the graph that was sent (`comfyui_prompt`) and the public parameters, values judged to look secret under ADR-0013, section 8 are shown replaced with `***` (the key names remain). The judgment is a guess, so something may be missed.
  - On the share page, scalar values are shown in a list, and values with nesting (such as the whole graph) are shown in a JSON block that is collapsed by default (so that a huge JSON does not make the page heavy).
  - The handling of Runs of OpenAI and other providers does not change (only strings, numbers, booleans, and null are shown, and strings containing the form of a UUID or a sha256 are not).
- When the scope is "with ancestors" or "ancestors and descendants", the lineage graph between the included images. Run nodes are used to show the prompt and parameters.
- Run details (added 2026-09-30). The main value of a share is showing GAKEI's lineage graph itself (nodes for images and Runs), so selecting a Run node in the graph shows the details of that Run inside the share page (rather than merely moving to the image that Run made). The items match the run details on the normal screens, and what is not shown (below) is left out.
  - The prompt, the final prompt (ADR-0030), the operation (generate / edit), the model, the parameters, and the creation date and time.
  - For inputs and outputs, only images included in the share are shown. Inputs are shown with the primary parent (the `image` at `position = 0`) separate from references (masks, sketches, and so on). For inputs and outputs outside the scope, not even their number is shown.
  - For an Edit Run, when both the primary parent and the output are included in the share, "Compare with original" is shown. The images for the comparison come from what the share page serves and follow whether the original is allowed (section 4) (in a share that does not allow it, up to the preview).
  - There is a URL that opens a Run directly, `/s/{token}/runs/{run_id}`. If the Run did not make an image included in the share, it returns 404 like the others.
  - The look of the graph matches the lineage graph on the normal screens (solid lines for the primary parent, dashed lines for references, and the display of node types).
  - Other outputs of the same Run (siblings) are handled without changing how the scope is decided (section 2). To show siblings too, share with "ancestors and descendants", starting from the parent.
- Expanding the lineage graph (added 2026-10-01). The length and branching of a lineage is something only a GAKEI share can show, so the graph is not left as a small one.
  - "Expand" is placed on the lineage graph of the share page and shows only the graph, in full screen. The URL is `/s/{token}/lineage`, which can be opened by a direct link. For a "this image" share, which does not include the lineage, and for invalid tokens, it is handled like the others (a "this image" share shows no graph, so "Expand" is not shown either).
  - When opened, the zoom level fits the whole lineage. In full screen, node thumbnails are larger than in the normal graph, and the layout spacing is adjusted to match. The node of the open image (or Run) is highlighted, as in the normal graph.
  - Pressing an image node closes the full screen and opens that image in the viewer. Pressing a Generated node closes the full screen and opens the details of that Run. "Back to viewer" closes the full screen.
  - The scope of what is shown does not change (only how it is shown). When a share is opened, the first display is still the starting image in the viewer.
  - It can be operated in full screen at narrow widths too (under 768px) (ADR-0009).

Not shown:
- The name, email address, and avatar of the person who ran a Run or uploaded an image.
- Cost and usage, adopted / not adopted marks, and groups.
- Tags (ADR-0024). Including them was considered and left out this time, because automatically added tags may contain words the user did not intend. If it becomes necessary, it will be added in a form that can be chosen when sharing.
- Assets not included in the share (they do not appear in the graph either, not even as nodes that cannot be shown).
- Generation metadata of other tools embedded in images (ADR-0018). Prompts are shown from GAKEI's Run records.
- Failed Runs and canceled Runs. They appear neither in the graph nor in the run details (reconfirmed 2026-09-30, so that refused prompts do not go outside).
- For Runs other than ComfyUI, parameters that are not strings, numbers, booleans, or null, and those whose value contains the form of a UUID or a sha256 (because they may point to an Asset or a Run outside the scope). The parameters of ComfyUI Runs were moved to what is shown (above) (amended 2026-10-01).

### 4. Originals

- When sharing, choose "Allow viewing and downloading the original" (allowed by default).
- If allowed, the viewer can zoom up to the original, and it can be downloaded. The processing that embeds lineage in downloaded PNGs (ADR-0014) is not applied (so that ids inside the instance do not go outside).
- If not allowed, only the preview (2048px on the long side) is available. Serving the original returns 404.
- **Images of a ComfyUI Run that contains values that look secret are limited to the preview, even if the share allows the original (added 2026-10-01).** ComfyUI itself embeds the graph that was sent in the full-size PNG, so even if the values are masked as in section 3, they could be read from the original. GAKEI does not rewrite originals (ADR-0004), so this is prevented by not serving the original. As in section 3, the judgment is made on the graph sent by the Run that made the image and on the public parameters. Such an image looks the same as in a share that does not allow the original (serving the original returns 404, the viewer goes up to the preview, and downloads and "Compare with original" also go up to the preview).

### 5. Enabling the feature

- The admin settings have an enabled / disabled setting for "Share links". It is disabled by default. Like MCP (ADR-0023), this feature exposes things to the outside, so it can be used only when an administrator has explicitly enabled it.
- While disabled, the action to create a share is not shown on screen, and all existing share links return 404 (the share records are not deleted. If the feature is enabled again, links that have not been revoked work again). The list of shares in the user settings is not shown either, so the feature is hidden altogether (once enabled again, the list and revoking are available. While it is disabled no link can be opened, so not being able to revoke is not a problem).
- It can be used in personal mode (`AUTH_MODE=none`) too. However, personal mode has no authentication, so if the server is exposed to the outside as it is, everything can be seen, including images that have not been shared. Expose only the paths the share page needs (section 6). This caution is written only in `docs/`, not on the admin settings screen (the reverse proxy configuration is operational information that cannot be changed on screen, so showing it there would lead to no action).

### 6. Separate URLs for public access

- The share page and its API are kept apart from the other paths, so that a reverse proxy can expose only these paths.
  - Screen: `/s/{token}` (a screen of the SPA that does not ask for sign-in)
  - API: `/api/public/shares/{token}`, and below it the image serving `/api/public/shares/{token}/assets/{asset_id}/content?variant=`
  - Static files the screen needs: `/static/`, the favicon, and so on
- `require_user` is not applied to routes under `/api/public/`. Instead, one function checks that the token is valid, that the feature is enabled, and that the requested Asset is included in the scope of the share. If any of these fails, it returns 404 without distinguishing the reason.
- The share API does not return Assets or Runs outside the scope of the share, or information about other users. Separately from the visibility decision (ADR-0025), there is a function that looks only at the scope of the share, and a test finds the public routes among all REST routes and checks them.
- Responses carry `X-Robots-Tag: noindex` and `Referrer-Policy: no-referrer`. The `Cache-Control` of images is `private` and does not have `immutable` (`max-age` is kept short so that images do not stay cached for long after a share is revoked).
- `docs/` has configuration examples that expose only the public paths with a reverse proxy.

### 7. Management and records

- People who shared can see a list of the shares they created (the starting image, scope, whether the original is allowed, creation date and time, when it was last opened, and how many times it was opened), copy links, and revoke shares.
- Administrators cannot see the list of other people's shares either (the same as ADR-0025, section 5).
- The share record (`share`) holds who created it, when it was created, and when it was revoked. Revoking is a soft delete, and the row is not removed. When it was last opened and how many times may be updated, as information that is not provenance.
- No tool that creates shares is added to MCP (ADR-0023). Publishing to the outside is something a person does on screen.

### 8. Amendments to ADR-0001 and ADR-0025

- Remove "share links" from the non-goals of ADR-0001, and change "public access from outside" to "public access from outside (except the share links of this ADR)".
- Add a note to "no sharing feature is built" in ADR-0025 saying what this ADR has added. A feature for users to show things to each other is still not built.

### 9. IP materials (added 2026-11-01)

IP materials and their derivatives (ADR-0059) cannot be included in the scope of a share. If one is in the scope, the share is not created (409). This is because a share link would show the material outside its visibility (the grants).

## Options Considered

### Who it is for

| Option | Assessment |
|---|---|
| A: A link without sign-in (adopted) | Can be shown to people outside the organization. Works in personal mode too. If the link leaks, anyone can view it |
| B: Only users of the same GAKEI | Meaningful only in authentication mode. Cannot be shown to people outside |

### How the scope is decided

| Option | Assessment |
|---|---|
| A: Fixed at the time of sharing (adopted) | What is public does not change after the share is created |
| B: Follow the lineage each time it is opened | Descendants made later are visible too, but there is a risk of publishing unintentionally |

### How the token is kept

| Option | Assessment |
|---|---|
| A: Stored in plain text (adopted) | The link can be copied later. Anyone who can read the DB can already read every image |
| B: Store only a hash | The links are not revealed even if the DB leaks, but a link can be shown only once, when it is created |

## Trade-off Analysis

ADR-0001 made share links a non-goal because it assumed use only inside an organization. Since then, individuals self-hosting GAKEI (ADR-0012) have become more common, and there are now situations where someone wants to show an image together with GAKEI's records. To keep what goes outside small, the feature is disabled by default, the scope is fixed at the time of sharing, and the information shown is limited to images, prompts, and parameters. With the public paths kept separate, a reverse proxy can expose only the share page, even in personal mode.

## Consequences

- Generated images can be shown to people who are not signed in, together with their prompts and lineage.
- For the first time there are routes other than `/api/auth/*` that respond without authentication. The scope check is gathered in one place and verified by tests.
- A new table `share` and a table for the list of Assets included in a share are added (migration).
- The UI gains a dialog for creating shares, a list of shares, and the share page that needs no sign-in. The text is in Japanese and English (ADR-0015).

## Action Items

1. [x] Amend the non-goals of ADR-0001, and ADR-0025
2. [x] The table `share` and the list of Assets included in a share (migration), and computing the scope (from the lineage graph)
3. [x] The API to create, list, and revoke shares (only one's own), and enabling and disabling in the admin settings
4. [x] The public API (`/api/public/shares/...`), the scope check, and response headers. A test that lists the routes without authentication
5. [x] Screens: the dialog for creating a share (scope, whether the original is allowed, checking the included images), the list of shares, and the share page `/s/{token}` (images, prompts and parameters, the lineage graph, the viewer)
6. [x] `docs/` (how to use it, an example of exposing only the public paths with a reverse proxy, cautions for personal mode), README, CLAUDE.md
7. [x] Run details on the share page (opened from a Run node in the graph, `/s/{token}/runs/{run_id}`, inputs and outputs only within the scope, "Compare with original") and `docs/sharing.md` (addition to section 3, 2026-09-30)
8. [x] Expanding the lineage graph on the share page (`/s/{token}/lineage`, large nodes in full screen, from a node to the viewer or the run details) and `docs/sharing.md` (addition to section 3, 2026-10-01)
9. [x] Masking values that look secret and not serving the originals of that Run's images (additions to sections 3 and 4, 2026-10-01) and `docs/sharing.md`
