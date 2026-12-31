# ADR-0057: Sampling the nodes of the map (choosing evenly across all images)

**Status:** Proposed
**Date:** 2026-11-01

## Context

The map (ADR-0033 section 8, ADR-0047) takes the images that match the filters and have a vector (the candidates), orders them newest first, and cuts the list from the top at the limit (`limit`. 500 / 1000 / 2000 / 5000, default 1000). Both `GET /api/embeddings/graph` and `GET /api/embeddings/graph/scores` use `[:limit]` of `candidate_ids` (newest first).

A user reported the following. After generating over 1000 images in one group, the map was filled with the latest 1000, and not a single earlier image appeared. Raising the limit only packs more points into the cluster of recent work, and gives no overview of the overall distribution or relations.

Cutting newest first lays out "recent work", not "all the images at hand". Filtering by group or tag to see the whole does not help with images that are in no group, and the same bias remains after filtering.

Related rules:

- ADR-0033: Embeddings are stored per `model_key`, and only the one the administrator chose is used. They are narrowed to what the user can see (ADR-0025) before use.
- ADR-0047 section 8: With the same arguments, `ids[i]` of `graph/scores` matches `nodes[i].id` of `graph`. The UI matches them by ID.
- ADR-0054 section 3: The similar-images order in the history uses spherical k-means (k ≈ √n, k-means++, fixed random seed, up to 8 iterations) and an in-process cache (the key is the `model_key`, the embedding version, the viewer's scope, and a digest of the ids covered).

## Decision

### 1. Make the sampling method selectable

| Sampling method | Value | Description |
|---|---|---|
| Evenly across all (default) | `spread` | Splits all the candidates into clusters, and allocates to each cluster to fit within the limit (section 2) |
| Newest first | `recent` | The current behavior. From the newest up to the limit |

- If the candidates are at or below the limit, both methods lay out all of them (no sampling).
- Both methods return the nodes in the order of the candidates (newest first). Sampling decides only which ones to keep.
- Embeddings are not provenance. The result of sampling is not written to the provenance columns either (same as ADR-0033 section 1).

### 2. How to choose evenly across all

1. Run spherical k-means on the (normalized) vectors of all the candidates. k ≈ √n (never over the limit). It uses the parts from ADR-0054 (k-means++ and the iterations in `history_sort`). The first center is the newest image, and the random seed is fixed.
2. **Allocation:** Every cluster gets at least one image, and the rest is allocated in proportion to √(cluster size). Anything over a cluster's size goes to other clusters. Remainders are given out one at a time, starting with the largest share. The total is exactly the limit.
   - With allocation proportional to size, large clusters (mass generation of the same work) take most of the limit, and the current bias remains. With equal allocation, a cluster of a few images and a cluster of hundreds are treated the same, and the clue to the distribution disappears. The square root sits between the two.
3. **Choosing within a cluster:** Alternate between the next point in order of closeness to the centroid (a representative point) and the point whose highest similarity to the chosen points is lowest (the farthest point). Ties go to the newer image. Representative points alone gather near the center of the cluster, and far points alone are all outliers, so alternating keeps the spread of the cluster.
4. **Number represented:** Each image left out is counted toward the closest chosen point in the same cluster. A chosen point counts itself, so the number is 1 or more for every node and the total equals the number of candidates.

The same input gives the same result (the random seed is fixed, and the handling of ties is defined).

### 3. Cache

- The result of sampling (ids of the chosen Assets and the numbers represented) is held in the process. Only the most recent few are kept (`MapSampleCache`).
- The key is the `model_key`, the embedding version (`Embedder.version(model_key)`), the viewer and the filter scope (user, group, tags), a digest of the candidate ids (sha256), and the limit. Adding or deleting images or updating embeddings changes the key, and the result is computed again (the same idea as `EmbeddingOrderCache` in ADR-0054).
- `graph` and `graph/scores` go through the same function and look up the same key, so with the same arguments the order of the nodes matches (keeping the promise in ADR-0047 section 8).
- Newest first needs no computation, so it is not cached.

### 4. Estimated time and memory

- The main computations are `n × k × dimensions × iterations` for k-means, and `number chosen × cluster size × dimensions` for choosing within clusters. **The design assumes up to 10,000 images.**
- With n = 10,000, 768 dimensions, and a limit of 1000, numpy on the CPU of an ordinary VM takes about 1 second. With a limit of 5000 it takes about the same, as long as the clusters are separated.
- When nearly identical images make up most of the set and one cluster is extremely large, a limit of 5000 can take well over ten seconds (because the choosing within clusters is concentrated in the large cluster). This applies only the first time. From the second time on, the cache takes effect.
- Memory holds the matrix of all the candidates' vectors (10,000 × 768 × 4 bytes = about 30MB) and the n × k similarities (about 4MB). With pgvector, the vectors of all the candidates are read once (with the numpy index, they are taken from the matrix already in memory).

### 5. API

- Add `sampling` (`spread` / `recent`, default `spread`) to `GET /api/embeddings/graph` and `GET /api/embeddings/graph/scores`. The defaults and maximums of the other arguments (`limit`, `group_id`, `tag`) do not change.
- Add `represents` (the number represented, including itself) to nodes (`EmbeddingGraphNode`). It is 1 for newest first and when nothing is sampled.
- The response returns the `sampling` that was used.
- The meanings of `total` (the number of images that match the filters and have a vector) and `truncated` (the limit was exceeded, so not everything is returned) do not change.
- Nothing is added to MCP (the map is a UI feature).

### 6. UI

- Put a "Sampling" select (Evenly across all / Newest first) next to the limit in the "Filters" panel of the map. It is not counted in the badge on the button (like the limit, it adjusts the scale. ADR-0047 section 9).
- The choice is kept in the URL (`sample=recent`. The default, evenly across all, does not appear in the URL) and in `gakei:map-prefs` in the browser (this only adds an item, so the version stays 1). The order of precedence is URL > remembered value > default (ADR-0033 section 8).
- **Node size:** Thumbnails and points are drawn slightly larger according to the number represented. The scale is `1 + 0.15 × log₂(number represented)`, up to 1.6 times (16 images or more). Making them too large would hide what is around them, so this is kept to a hint of the cluster's size. Hit testing also follows the drawn size.
- **Notice when cut off:** The notice in the corner of the canvas matches the sampling method. For evenly across all, it is "Showing M of N images, picked from each cluster of similar images. Larger images stand for more similar images nearby." For newest first, it is the current text (only the newest M images).
- The strings are in Japanese and English (ADR-0015).

## Options Considered

### Sampling method

| Option | Assessment |
|---|---|
| A. Allocate by √size to each k-means cluster (adopted) | Holds back large clusters while still showing which clusters are large or small. The parts exist in ADR-0054. Deterministic |
| B. Stay with newest first (and raise the limit) | No change needed, but the reported bias is not fixed. Raising the limit only makes the recent cluster denser, and above 5000 drawing gets heavy (ADR-0047 section 3) |
| C. Stratify by group (allocate to each group) | Even at the level of groups, but does not help with images that are in no group. The bias inside a single group (the reported case) also remains |
| D. Uniform random sampling | Light to compute, but keeps the ratio of counts as it is (large clusters take most of the limit). Even with a fixed random seed, adding one candidate replaces many of the chosen images |
| E. Farthest-point sampling over everything | Keeps the spread best, but leans toward outliers and thins out the centers of clusters. The computation is `limit × n × dimensions`, which is heavy with 10,000 images and a limit of 5000 |

### Allocation

| Option | Assessment |
|---|---|
| A. Proportional to √size (adopted) | Holds back large clusters, and small clusters always appear |
| B. Proportional to size | Keeps the ratio of counts, so the bias remains |
| C. Equal | The clue to the relative size of clusters disappears |

### Showing the number represented

| Option | Assessment |
|---|---|
| A. Make nodes slightly larger on a logarithmic scale (adopted) | Shows the size of a cluster without adding explanatory text. With a cap, it does not hide what is around it |
| B. A number badge | Exact, but numbers over thousands of nodes cannot be read |
| C. Do not show it | Users cannot tell that images were left out, or tell sparse clusters from dense ones |

## Trade-off Analysis

Choosing evenly across all makes an overview easier, but not every image from recent work is laid out. Newest first is kept, and users can switch to it, for when they want to see only recent images.

At the boundaries of k-means, similar images can be split into different clusters and not be counted toward the image on the other side. The number represented is a guide, not an exact "number of similar images". For browsing, this is acceptable.

The cache key includes a digest of the candidates, so every generation causes a new computation. At the assumed scale this takes around 1 second, and it happens only when the map is opened (or fetched again).

With evenly across all as the default, the assumption up to ADR-0047 that "nodes are the newest up to the limit" now holds only when newest first is selected. The order of the nodes itself is still newest first, so matching in the UI (by ID) and the layout computation do not change.

## Consequences

- `GET /api/embeddings/graph` and `GET /api/embeddings/graph/scores` gain `sampling`, nodes gain `represents`, and the response gains `sampling`.
- When there are more candidates than the limit, the images that appear on the map by default change (from newest first to evenly across all).
- With many candidates, the first display takes around 1 second more to compute (well over ten seconds in skewed cases).
- The k-means in `history_sort` is also used for sampling the map (exposed as `spherical_kmeans`).

## Action Items

1. [x] Backend: pure functions for sampling (allocation, choosing within clusters, number represented), the cache, `sampling` and `represents`, tests.
2. [x] Frontend: the "Sampling" select, values kept in the URL and the browser, node size and hit testing by the number represented, and the cut-off strings (ja / en).
3. [x] `npm run gen:api`.
4. [x] The description of the map in `docs/embeddings.md`.
5. [ ] Check the feel with large data (thousands to 10,000 images).
