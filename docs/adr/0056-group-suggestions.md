# ADR-0056: Group suggestions (find clusters with image embeddings and propose them as groups)

**Status:** Proposed
**Date:** 2026-10-24

## Context

Groups (ADR-0022) are containers made by hand. As generation and imports pile up, hundreds of images that are in no group accumulate, and sorting them by hand takes effort. ADR-0022 left "classify automatically by type" for later as entry point (c), and ADR-0033 section 1 listed "automatic sorting into groups based on embeddings" among the things not built this time.

A user asked for GAKEI to find clusters of similar images with image embeddings (ADR-0033, ADR-0044) and propose them as groups. A person decides: only the proposals they look at and accept become groups.

Related rules:

- ADR-0001: The non-goals include "automatic quality scoring" and "general-purpose DAM (folder hierarchy)".
- ADR-0022: An Asset belongs to only one group. Putting it into a group is always a "move". Groups are not provenance.
- ADR-0025: In authentication mode, users see only their own images. Lists go through `asset_visible` / `group_visible`.
- ADR-0033: Embeddings are stored per `model_key`, and only the one the administrator chose is used. When embeddings are disabled or unusable, the API returns 409.
- ADR-0041: Tag dictionaries (tag categories and translations).
- ADR-0051: Processing that sends anything to an external AI goes through `ai.before_send`.
- ADR-0054: The similar-images order in the history. Spherical k-means and an in-process cache.

## Decision

### 1. Scope

- **Nothing is saved automatically.** Suggestions are only computed each time they are displayed, and are not written to the DB. A group is created, or images are added, only when a person looks at a suggestion and presses "Create group" or "Add to (group name)".
- Suggestions do not name the group (the name field is empty, and a person fills it in). If the administrator has enabled it, name candidates from an LLM appear below the name field (section 6. A person chooses).
- The images covered are the same as for similar images and duplicates (`AssetFilter`: Assets that are visible, not deleted, not masks or region boxes, and not ones whose image was withheld) and must have a vector of the model in use. The kind (generated, upload, sketch, composite) does not matter.
- Whether an image is good or bad is not judged. This only gathers similar things, so it does not fall under the "automatic quality scoring" non-goal of ADR-0001. Groups still have no hierarchy, so it does not fall under "general-purpose DAM" either.

### 2. How images are clustered

This method was decided by testing (208 images of real data. See Options Considered).

1. L2-normalize the vectors of the model in use.
2. Cluster them with **HDBSCAN** (`sklearn.cluster.HDBSCAN` in scikit-learn), with `metric=cosine`, `min_cluster_size=5`, and `min_samples=2`.
   - **Above 3000 images**, to protect memory, reduce to 50 dimensions with PCA and cluster by Euclidean distance. This avoids building the cosine distances of all pairs (about 72MB for 3000 images). The vectors are normalized, so the order by Euclidean distance is almost the same as by cosine.
3. **Outliers stay outliers.** They are not put into any cluster. HDBSCAN does not make everything into a single cluster (`allow_single_cluster` stays at its default of false). When all the images covered are similar and look like only one cluster, there are no suggestions and everything is unclassified.
4. **Finer splitting (only when selected):** A large cluster that exceeds 20% of all the images covered is split with spherical k-means (k is chosen from 2 to 6 by the silhouette coefficient (cosine)). A k that produces a piece smaller than `min_cluster_size` is not chosen. If no k qualifies, the cluster is not split. In testing, large clusters split into meaningful subdivisions. The default is "Normal" (no splitting).
5. Images in a cluster are ordered by closeness to the cluster's centroid (the normalized mean). The first 12 are the cover.

**Clustering runs on all the images covered (section 1).** This includes images that are already in a group. Images in a group serve as clues for the clusters (which group a cluster is close to) and for choosing where to add images (section 4).

### 3. Which images are suggested (default: "Ungrouped only")

- **Ungrouped only (default, `scope=ungrouped`):** Suggestions contain only images that are not in any group that has not been deleted (the same definition as "Ungrouped" in the stock). Images in a group are not put into suggestions, so accepting one **never moves an image out of another group**.
- **All (`scope=all`):** Suggestions also contain images that are in a group. On acceptance, they move from their original group under the rules of ADR-0022. The suggestion carries `moving_count` (the number of images that move from another group), and if it is 1 or more, the UI asks for confirmation before accepting.
- Images in a group the user cannot see (someone else's, in authentication mode) are not put into suggestions in either scope (images are not silently moved from somewhere out of sight).

### 4. Overlap with existing groups

- If **50% or more** of the images in a cluster are **in the same existing group** (visible, not deleted), the cluster becomes a suggestion to "add n images to (group name)" (`target_group`). The images in the suggestion are those not yet in that group (subject to the scope rules). If there are no images to add, there is no suggestion.
- Otherwise, it is a suggestion to "make a new group". A new group is suggested only when the suggestion contains at least `min_cluster_size` (5) images (so that the last few images of a cluster that is mostly in existing groups do not become a new group).
- Images that did not make it into a suggestion and are in no group (outliers, and images dropped from suggestions by the rules above) are returned as "Unclassified" (`outlier_ids`). Images in a group already have a place, so they are not unclassified. The UI shows them last, as one collapsed section.

### 5. Characteristic tags and works

These do not name the group, but appear on the suggestion card as a clue to what the cluster is.

- **Tags:** English tags (ASCII names. The original tags from WD Tagger and the like. Translated tags are not counted) are counted per image (tags removed by a person are not counted).
  - The cluster is compared with everything else by log-odds with an informative Dirichlet prior (the prior is the number of occurrences across all the images covered), and tags skewed toward the cluster are chosen.
  - The conditions are z > 1.5, an occurrence rate of at least 25% in the cluster, and an occurrence rate of at most 50% across all the images covered. Tags common to everything (1girl, solo, and so on) drop out because of the cap on the overall rate.
  - Up to 8 tags, in descending order of z. They are displayed with the translation in the tag dictionary if there is one, and otherwise as the tag itself. As with other tags, translations are shown only when the display language is Japanese and the setting to show translations is on (ADR-0041).
- **Works:** Either of the following is counted per image as the name of a work (one image counts the same work only once).
  - For a tag whose category in an enabled tag dictionary (scheme `danbooru`) is 3 (work), its name.
  - For a tag of category 4 (character), or a tag not in the dictionary, that ends in parentheses (`aru (blue archive)`), the part inside the parentheses (`blue archive`). `cosplay` is excluded. When a tag not in the dictionary is counted by its parentheses alone, common general qualifiers (sky, object, weapon, and so on) are also excluded, so that parentheses on general tags (such as `star (sky)`) are not mistaken for works.
  - Tags that are in the dictionary with a category other than 3 or 4 are not counted.
  - The most common work and its share (of the images in the cluster) are shown, only when it has at least 2 images and at least 25%. A translation is added if there is one.

### 6. Name candidates (LLM)

> Note 2026-11-06 (ADR-0063): The connection and model name for name candidates became an optional override. Without an override, the local default target is used if the clusters to be named contain even one local image, and otherwise the external default target is used.

Added on 2026-10-24. Name candidates thought up by an LLM appear at the name field of a suggestion.

- **A person chooses.** Candidates appear as chips below the name field, and pressing one puts it into the field (the user can edit it before pressing "Create group"). Nothing is confirmed automatically. `name` in the response of the suggestion list is still null.
- **Connection used:** In "Group name suggestions" in the admin settings, choose an LLM connection (ADR-0032) and a model, and enable it. It is disabled by default. While it is disabled or unusable, candidates are not requested and nothing about them is shown on the suggestions page. The connection must support Structured Outputs (the same check as region detection (ADR-0053)).
- **One combined call:** After the suggestions page opens, the displayed suggestions for new groups (those without `target_group`) are sent together in one call, which returns 3 candidates per cluster. They are sent together so that the names distinguish the clusters from each other. Suggestions to add to an existing group need no name and are not sent. This is a separate request from computing the suggestions, so the suggestions page stays usable even if the candidates are late or fail.
- **Only tags are sent:** The characteristic tags of each cluster (the same method as section 5, the top 15, in the original English form), their occurrence rates in the cluster and across all the images covered, marks on tags that the tag dictionary identifies as works or characters, and the tally of works (counted the same way as section 5, the top 3 at 10% or more). Images, prompts, automatic titles, and the names of existing groups are not sent.
  - Automatic titles (ADR-0024) are free text, and what they say cannot be screened word by word, so they are not sent.
- **Sensitive tags are not sent to external connections:** When the connection (`locality` in ADR-0051 section 3) is `external`, tags that express sexual content are removed before sending. The tags removed are those at x or above in the table of tags that raise the rating (ADR-0049), and those that contain a word of the same family. Matching is by whole word, and words that merely contain such a word as a part are not removed. Tags at the r level (swimsuits and so on) are not removed. The gaps are filled with the next tags. Removed tags are not counted in the tally of works either. The check lives in `app/domain/sensitive_tags.py`, in a form that other features can use.
  - Everything is sent to `local` connections without restriction (because it stays within the organization).
- **`ai.before_send`:** The purpose `group_naming` is added and calls go through it (the 2026-10-24 addition to ADR-0051). The body is the text actually sent, after filtering. If it is denied, no candidates are shown.
- **FAKE_PROVIDER=1:** Returns dummy candidates.

### 7. API

All of them use `require_user`.

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/asset-groups/suggestions?scope=ungrouped\|all&granularity=normal\|fine` | List of suggestions. 409 (`embeddings_unavailable`) if embeddings are disabled or unusable |
| `POST` | `/api/asset-groups/suggestions/accept` | `{name?, target_group_id?, asset_ids}`, with exactly one of the first two. With a name, creates a new group and adds the images. With `target_group_id`, moves them to that group. Done in one transaction, and returns the updated group row |
| `POST` | `/api/asset-groups/suggestions/names` | `{scope, granularity, suggestion_ids?}`. Recomputes the suggestions under the same conditions, and gives each suggestion for a new group 3 name candidates (section 6). The response is `{model, items: [{suggestion_id, candidates}]}` |
| `GET` / `PATCH` | `/api/settings/group-naming` | Settings for name candidates (`enabled`, `connection_id`, `model`) and whether they are usable (`usable`). All signed-in users can read, and only administrators can change |

- The response is `{model_key, scope, granularity, scanned, truncated, suggestions: [...], outlier_ids, assets: [...]}`.
  - Fields of each suggestion: `id` (the beginning of the sha256 over the sorted ids of the suggestion's images. The same input gives the same id), `size`, `member_ids` (in order of closeness to the centroid), `cover_ids` (the first 12), `top_tags: [{tag, label, rate, global_rate}]`, `franchise: {name, label, rate} | null`, `target_group: {id, name, overlap} | null`, `moving_count` and `moving_ids` (images that move from another group), and `name: null` (name candidates are a separate request. Section 6).
  - `assets` has the fields needed for the thumbnails of images in suggestions and in unclassified (kind, focal point, rating (ADR-0049), and so on. `AssetSummary`).
- Accepting could also be done with the existing calls to create a group (`POST /api/asset-groups`) and add members (`POST /api/asset-groups/{id}/assets`, 1 to 200 items). But a suggestion can exceed 200 images, so an accept API that creates and adds in one call is added (up to 5000 items). Visibility goes through the existing functions (`get_visible_group`, and `asset_visible` in `add_members`). If any image is not visible or is deleted, the whole request is rejected with 404.
- A new group goes to the top, the same as with the existing creation.
- At most 10000 images are looked at in one go, newest first. Above that, older images are not looked at and `truncated` is set.
- Nothing is added to MCP for now (Action Items).

### 8. Computation cost and cache

- **Cost:** HDBSCAN (cosine) builds the distances of all pairs, so 3000 images take about 0.5 seconds and about 72MB. Above 3000, it switches to Euclidean distance on 50 PCA dimensions. 10,000 images take about 6 seconds (on the CPU of an ordinary VM). Tallying tags only reads the image and tag rows once.
- **Cache:** The clustering results (the order of images in each cluster, and the outliers) are held in an in-process LRU for the most recent 8 entries. The key is the `model_key`, the embedding version (`Embedder.version`, which goes up each time a vector is written), a digest of the set of asset_ids covered (sha256), and the parameters (granularity and the HDBSCAN settings). It is not persisted (it is lost on restart).
  - The scope (`scope`), group membership, and tags are not in the key. They are applied to the clustering results afterwards, so even when accepting a suggestion changes the groups, the next suggestions can be returned without clustering again.
  - Adding or deleting images or updating embeddings changes the key, and the images are clustered again.

### 9. UI

- Add "Group suggestions" to "⋯" in the stock heading. It is shown only when embeddings are usable (the same condition as duplicate candidates). The page is `/stock/group-suggestions`.
- At the top are the switches "Images: Ungrouped only / All" and "Granularity: Normal / Fine". There is no explanatory text.
- Suggestion card: thumbnails (up to 12, and if there are more, "+n" opens the rest), the number of images, chips for the characteristic tags, the work, a name field (empty. Name candidates, if any, appear as chips below it. Section 6), and a "Create group" button. A suggestion to add to an existing group has an "Add to (group name)" button in place of the name field.
- Pressing an image on a card removes it from the suggestion (pressing it again puts it back). Removed images are not included when accepting.
- After acceptance, the card collapses and shows the result (the group that was created). The stock and history lists are fetched again.
- At the end there is one "Unclassified" section, collapsed.
- Thumbnails respect the rating mask (ADR-0049) through the existing component (`AssetThumb`). The page must also be usable under 768px (ADR-0009).

## Options Considered

### How to cluster

In the test, 208 images of real data were clustered with the embedding model the administrator had chosen, and the options were compared by agreement (ARI) with the groups a user had made by hand.

| Option | Assessment |
|---|---|
| A. HDBSCAN (cosine) (adopted) | ARI 0.82. The number of clusters does not have to be decided, and outliers can stay outliers. A handmade group of 20 images came together as one cluster, and 13 ungrouped images of the same kind joined that cluster. Another group, of 7 images, became a cluster of exactly those 7 |
| B. k-means (spherical) | k has to be decided. Outliers are also put into some cluster, so unrelated images get mixed into suggestions. It is used to split large clusters ("Finer splitting" in section 2) |
| C. Agglomerative (average linkage and others) | A threshold or a number of clusters has to be decided. It needs the distances of all pairs, which is heavy for 10,000 images. Outliers remain as small clusters and are hard to recognize |
| D. Reduce dimensions with UMAP, then HDBSCAN | Clusters become distinct, but it adds umap-learn and numba as dependencies (heavy dependencies on the server. The same reason as option C in ADR-0054). Results vary with the random numbers. A was enough |
| E. Combine with prompt embeddings (ADR-0045) | Works only for generated images that have a prompt, and not for uploads. The same prompt can give different pictures, and different prompts can give pictures of the same family. Images alone reached ARI 0.82, so they are not combined this time |

### API for accepting

| Option | Assessment |
|---|---|
| A. Add an API that creates and adds in one call (adopted) | One call even for suggestions of over 200 images, and a failure partway never leaves just an empty group behind |
| B. Call the existing create and add (200 at a time) from the UI | No new API, but the calls are split, and a failure partway leaves things half done |

## Trade-off Analysis

scikit-learn (BSD-3-Clause) is added as a dependency. scipy, joblib, threadpoolctl (all BSD-3-Clause), narwhals (MIT), and cloudpickle (BSD-3-Clause) come with it. Using the implementation that was tested as it is is more reliable than writing our own HDBSCAN. Wheels exist for the main environments (Linux x86_64 / aarch64, Windows, macOS), and `uv sync --frozen` installs it in the Docker image too. The third-party license notices (ADR-0021) are made from the distributions in the running environment, so it appears automatically. However, scikit-learn uses Metadata 2.4 (PEP 639), where `License-File` is a path relative to `.dist-info/licenses/`, so its license text was missing. This was fixed to read under `licenses/` as well (the license texts of existing dependencies of the same form now appear too).

Suggestions are not saved, so they are computed each time they are displayed. This is fast while the cache is valid (while the images and vectors do not change), but every generation means clustering again. At the assumed scale (10,000 images) that takes a few seconds, and it happens only when the suggestions page is opened.

With "Ungrouped only" as the default, suggestions do not break up the groups users organized by hand. Images in a group are also used in the clustering, so images close to a handmade group appear as suggestions to add to that group.

## Consequences

- scikit-learn is added as a dependency. The image gets larger (tens of MB including scipy).
- New endpoints `GET /api/asset-groups/suggestions`, `POST /api/asset-groups/suggestions/accept`, `POST /api/asset-groups/suggestions/names`, and `/api/settings/group-naming`, and their response types, are added. The admin settings gain a "Group name suggestions" page. `npm run gen:api` is needed.
- An item in "⋯" in the stock and the `/stock/group-suggestions` page are added.
- Entry point (c) of ADR-0022 (automatic classification) is built not as automatic placement but as suggestions that a person accepts. A note to that effect is added to ADR-0022. "Automatic sorting is not built" in ADR-0033 section 1 does not change (suggestions do not sort automatically).

## Action Items

1. [x] Backend: `domain/group_suggestions.py` (clustering, characteristic tags, works, overlap with existing groups, cache), API, tests.
2. [x] Frontend: the item in "⋯" in the stock, the suggestions page, strings (ja / en).
3. [x] Name candidates (LLM. Sends only tags, and removes sensitive tags for external connections. The purpose `group_naming` of `ai.before_send`).
4. [ ] MCP tools (listing and accepting suggestions). To be decided when needed.
5. [ ] Moving an image in one suggestion to another suggestion. To be considered if requested.
