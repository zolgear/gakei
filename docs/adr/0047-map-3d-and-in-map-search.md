# ADR-0047: Show the map in 3D and add semantic search inside the map

**Status:** Proposed
**Date:** 2026-10-11

## Context

The map (ADR-0033 section 8) has two tabs, and both are flat. "Map" is a two-dimensional umap-js layout, "Network" is a two-dimensional d3-force model, and both place thumbnails on a canvas.

Since ADR-0044 made EmbeddingGemma 2 (768 dimensions) available, search quality has gone up, but distances on the map no longer feel right. Measuring the similarity of neighbors on a test instance (190 images, k=15) gives the following.

| Metric | Value |
|---|---|
| Similarity of the 1st neighbor (median) | 0.957 |
| Similarity of the 15th neighbor (median) | 0.859 |
| Difference between the 1st and the 15th (median) | 0.079 |

Distances (`1 − similarity`) are packed into a narrow band of 0.04 to 0.14. Reducing this to two dimensions crushes the local structure, and "near" and "far" can no longer be read. The higher the dimension of the vectors, the greater the strain of fitting them onto a two-dimensional plane.

It also became clear that users cannot search inside the map. Today there are only filters (group and tags), so finding out "where are the images close to this text?" means leaving for the search page. The existing `GET /api/search/semantic` returns at most 50 results (`SEARCH_MAX_LIMIT`) and cannot rank all the nodes of the map (up to 5,000).

On 2026-10-11, the user decided to "try whether it can be done in the local environment and whether it matches what I have in mind, without being bound by the ADRs". It was built on an experimental branch, and the feel and the figures were checked on a test instance (190 images with EmbeddingGemma 2 vectors) before being written up in this ADR.

## Decision

### 1. Scope

- Add a **3D appearance** to the map. Both the map tab and the network are shown in 3D, and 3D is the default.
- The flat appearance **stays**. Users can switch between them (section 2).
- Add **semantic search** inside the map. It ranks all the nodes of the map, and the ranking is used for highlighting and navigation (section 7).
- Make **how distance is computed** for the map layout selectable (section 6).
- Embeddings are not provenance. Nothing is written to the provenance columns (`run`, `run_input`, `asset`) (same as ADR-0033 section 1).
- The following are not built this time.
  - VR and stereoscopic viewing (close to the ADR-0001 non-goal "elaborate 3D viewer"). The map is viewed only on an ordinary screen.
  - Computing the 3D layout on the server (for the same reason as the decision on "2D layout" in ADR-0033. It is computed in the browser).
  - Saving the 3D layout. It is remembered only in the browser (section 5).
  - A list of the results of a search inside the map. Viewing results side by side is the job of the search page.

### 2. Separate tabs from appearance

- **Tab = what is laid out:** "Network" (a force model connected by similarity edges) and "Map" (a layout by closeness of the embeddings).
- **Appearance = how it is shown:** "3D" and "Flat". This is orthogonal to the tabs and applies to both. The default is 3D.
- The appearance is kept in the URL (`shape=flat`. The default, 3D, does not appear in the URL) and in `gakei:map-prefs` in the browser (the mechanism in ADR-0033 section 8. This only adds an item, so the version stays 1). The order of precedence is URL > remembered value > default.
- Controls that mean something only in 3D (coordinate lines, "Reset view") are not shown in the flat appearance.

### 3. Draw 3D as a perspective projection on canvas 2D (without WebGL)

- The existing canvas drawing (thumbnails, points, edges, selection, preview) is used as it is. **Points are projected in perspective and then drawn in depth order.** WebGL libraries such as three.js are not added.
- The farther away something is, the more it blends into the background color (fog). Depth is expressed by the size and strength of the points.
- Up to 400 thumbnails are drawn, starting from the nearest. Anything beyond that, or that has become too small, is drawn as a point (carrying over the idea of `THUMB_MIN_PX` from ADR-0033).
- Edges are drawn in projected screen coordinates. Edges with an endpoint behind the camera are not drawn.
- **The number of network edges drawn is limited to 6,000** (`MAX_DRAWN_NETWORK_EDGES`). Edges are taken in descending order of similarity, first filling "6 per node" and then using the remainder in descending order of similarity. This keeps dense clusters from using up the limit and leaves edges on every node. **The force model receives all the edges before thinning**, so the layout does not change.

### 4. Camera and controls

- An orbit camera that revolves around a target point (azimuth, elevation, distance).
- Drag to rotate (with inertia on release), wheel and pinch to zoom, and **middle button, right button, Shift+drag, or two fingers to pan** (converted at the depth of the target point, so that the grabbed point follows the finger). Click or tap to select.
- **It rotates once when opened.** It turns 120° (`INTRO_SPIN_ANGLE`) over 5.6 seconds (`INTRO_SPIN_DURATION_MS`), with a smooth start and end, and stops. The motion is there to convey that the view is 3D. **There is no continuous auto-rotation** (constant motion makes it hard to get to the image you want).
  - It rotates only "when the view is opened and the layout first appears" and on "the Reset view button". It does not rotate again no matter how many intermediate layouts arrive.
  - User actions (moving the camera, selecting) and **changes to the on-screen settings** stop it immediately, and it does not resume. It does not rotate again after a setting is changed.
- The buttons are "Reset view" (returns the angle, distance, and target point to how they were right after opening. 3D only), "Fit to view" (fits everything while keeping the current angle), zoom in, zoom out, and coordinate lines.
- **Coordinate lines** (off by default, remembered in the browser): X, Y, and Z axes that cross at the origin, and a faint grid on the X-Y plane. The grid spacing is rounded to 1, 2, or 5 × 10ⁿ based on the spread of the data, and is doubled when there would be more than 21 lines in one direction. They give a sense of direction and distance.
- Rotation, panning, zooming, and selection must also work on narrow screens (under 768px) (ADR-0009).

### 5. Layout

- **Map:** Run umap-js with 3 components. The input (passing the k nearest neighbors with `setPrecomputedKNN`) and the seeding stay as in ADR-0033.
- **Network:** Use `d3-force-3d` for a force model on 3 axes. Repulsion, link distance, and the random seed are the same as in the flat version, and the same data with the same threshold gives the same layout.
- Layouts are remembered only in the browser. Flat and 3D, and map and network, use separate keys so that they do not mix.
- When the layout is replaced by a different one, the view is fitted to the whole again.

### 6. Make how distance is computed selectable (map)

As described in Context, the distances of neighbors are packed into a narrow band. The way the distances passed to UMAP are made can be chosen from three (the default is as before).

| Method | Distance |
|---|---|
| Similarity (default) | `1 − similarity` (as before) |
| Normalised per row | Stretches the distances of each row (the neighbors of one image) to 0 to 1, from the row's minimum to its maximum |
| Rank | Normalizes the rank of the neighbors to 0 to 1 (evenly spaced) |

- Every method keeps the properties of `toUmapInput` (the first entry is the image itself at distance 0, ascending order, and rows of equal length).
- The choice is kept in the URL (`dist=`) and in the browser. Each method is remembered as a separate layout.
- It has no effect on the network (which makes edges by threshold), so it is shown only for the map.

### 7. Semantic search inside the map

- Put a text field at the top of the map. Entering text gets **the similarity of all nodes** with the same filters as the map (group, tags, limit).
- **No absolute threshold is used.** With some models the similarity band is narrow (on the test instance, similarity to text falls within 0.50 to 0.67), and a fixed value has no meaning.
  - **Matches are decided by rank** (choose from the top 10 / 25 / 50 / 100. The default is 25).
  - Shading uses values normalized over the returned range (minimum to maximum).
- Matching nodes are highlighted and the others are dimmed. The top match is made easy to recognize. The view is fitted to the matches, and `n` / `p` step through them from the highest rank.
- The search text is kept in the URL (`q=`). It is not remembered in the browser (so that the map is not narrowed down unexpectedly the next time it is opened).
- Results for the previous search text are not kept (because that would briefly highlight the wrong matches).

### 8. API

Add `GET /api/embeddings/graph/scores` to give a score to all the nodes of the map.

- The query parameters are `q` (required), `limit`, `group_id`, and `tag` (repeat for AND), with the same defaults and the same maximums as `GET /api/embeddings/graph`. On 2026-11-01, `sampling`, the sampling method, was added (ADR-0057. With the same value, the order matches).
- The response has `model_key`, `query`, `ids`, `scores` (cosine similarity, 4 decimal places), `total`, and `truncated`. **With the same arguments, `ids[i]` matches `nodes[i].id` of `graph`** (because both go through the same `candidate_ids` → `index.subset`). The UI matches them by ID.
- Only images are covered. Instructions (prompts. ADR-0045) are not.
- The limit of `GET /api/search/semantic` (50) does not change, so that the meaning of the search shown to users stays the same.

### 9. UI

- The top of the map becomes **one row**: heading / tabs (Network, Map) / appearance (3D, Flat) / search by description / "Filters" / "View".
  - **Filters** (which data to lay out): group, tags, limit, number of neighbors. The badge on the button counts **only the groups and tags** (the limit and the number of neighbors adjust the scale and always have a value, so counting them would leave a badge, due to remembered values, on a screen the user thinks is at its defaults).
  - **View** (how to show it): similarity threshold and lineage edges (network), how distance is computed (map), number of matches (while searching).
  - Both open **on top of** the canvas (so that they do not take height from the display area). They use `aria-expanded` / `aria-controls`. Esc closes them and returns focus to the button. Pressing outside also closes them (focus is not returned in this case, so that the action on whatever was pressed is not lost).
  - The current value is shown on the button (such as "View · 0.80").
- "N edges", "N matches", and the notice that the limit cut off results are overlaid faintly in a corner of the canvas.
- On narrow screens (under 768px), the heading is dropped and the top becomes two rows, and the panels become sheets from the bottom.
- The rules in ADR-0033 section 8 for the selection card, the preview panel, the sidebar, and remembered values carry over as they are.

### 10. Dependencies

- Frontend: Add `d3-force-3d` (MIT). `d3-force` (ISC) is still used for the flat appearance. `umap-js` stays as it is (only the number of components changes).
- The third-party license notices (ADR-0021) pick it up automatically through the existing mechanism.
- Backend dependencies do not increase (scores are computed on the existing numpy / pgvector path).

### 11. Checks on real hardware (2026-10-11)

**Neighbor preservation** (the share of top neighbors in the original space that remain top neighbors in the layout. Test instance, 190 images, k=15)

| How distance is computed | 2D (K=5 / K=10) | 3D (K=5 / K=10) |
|---|---|---|
| Similarity | 57.1% / 64.6% | 62.2% / 67.1% |
| Normalised per row | 58.1% / 64.7% | 63.4% / 66.9% |
| Rank | 63.1% / 66.9% | 65.7% / 70.0% |

**Difference by number of points** (synthetic data, 256 dimensions, with clusters, K=10)

| Points | 2D | 3D |
|---|---|---|
| 300 | 17.8% | 26.1% |
| 1,000 | 6.7% | 12.4% |
| 2,500 | 2.5% | 5.0% |

The more points there are, the more crowding affects the flat layout, and 3D keeps about twice as many neighbors.

**Drawing edges** (headless Chrome with software rendering, 1600×900, 4,000 points, one frame)

| Edges | One frame |
|---|---|
| 2,000 | 8.8ms |
| 6,000 | 9.6ms |
| 20,000 | 14.8ms |
| 40,000 | 22.7ms |

Points and clearing alone take about 8ms, so the edges themselves cost about 1ms at 6,000. The limit for staying within 60fps (16.7ms) is around 20,000 edges, and the default was set to 6,000 to leave a margin.

**Display area** (the effect of putting the top into one row): 812px → 956px at 1920×1080, and 756px → 862px at a width of 768.

## Options Considered

### Drawing in 3D

| Option | Assessment |
|---|---|
| A. Perspective projection on canvas 2D (adopted) | No new dependency. The existing drawing (thumbnails, edges, selection, preview) can be used as it is. Measured at just under 10ms per frame for 4,000 points + 6,000 edges |
| B. three.js (WebGL) | Smooth even with tens of thousands of points, and visual effects are easier. On the other hand, the dependency is large, and the mechanism for putting thumbnails on textures would have to be rebuilt. Not needed at the current scale (limit of 5,000 points) |
| C. No 3D, only fix how distance is computed | The cheapest, but the improvement is limited (57% → 63% in 2D). The more points there are, the more crowding affects the flat layout (section 11) |

B will be considered again if there is a wish to raise the limit on points substantially.

### Dimensionality reduction

| Option | Assessment |
|---|---|
| A. UMAP with 3 components (adopted) | The input (k nearest neighbors) and the seeding stay as they are. The computation time also hardly changes |
| B. PCA with 3 components | No dependency, but clusters do not separate well (the same judgment as ADR-0033) |
| C. Reduce the dimensions of the vectors and use them directly | 768 → 3 loses too much information. Even the 256 dimensions of MRL do not make a map |

### Scores for search inside the map

| Option | Assessment |
|---|---|
| A. Add an API that returns a score for every node (adopted) | Every node on the map gets a rank. The order matches `graph`, so matching them up is light |
| B. Raise the limit of `GET /api/search/semantic` | Changes the meaning of the search shown to users (listing the top N). Raising the limit to 5,000 only for the map is not a sound approach |
| C. Compute the search vector in the browser | The browser would have to hold the text side of the model. That is heavy, and the models would have to be managed in two places |

### How matches are decided

| Option | Assessment |
|---|---|
| A. Rank (top N) (adopted) | Means the same thing for every model. Works even for models with a narrow band |
| B. An absolute threshold | The right value differs by model, and with EmbeddingGemma 2 values fall within 0.50 to 0.67, so users could not decide on one |

### Making the network 3D

| Option | Assessment |
|---|---|
| A. `d3-force-3d` (adopted) | MIT. Its API is almost the same as d3-force, and the change is about 40 lines. Its dependencies are only small d3-family packages |
| B. Our own three-dimensional force model | No point in building one |
| C. Leave the network flat | The appearance switch would work on only one tab, which is confusing. The 3D canvas is shared, so leaving the network flat would not remove any code |

## Trade-off Analysis

- **3D is easier to read, but it needs interaction.** In a still image (a screenshot or a document) depth does not come across, and flat is clearer. That is why the flat appearance stays and users can switch.
- **No continuous auto-rotation.** It would convey the sense of depth, but make it harder to get to the image you want. The map rotates only once when opened, and any action stops it immediately.
- **Staying on canvas 2D means limits are needed on the number of points and edges.** Edges are thinned to 6,000, and thumbnails to the nearest 400. All the limits are named constants, so they can be adjusted later.
- **More ways to compute distance means more to explain about the reproducibility of layouts.** Each method is remembered as a separate layout and the choice is shown on screen, which keeps "the same conditions give the same layout".
- **There is one more API, for search inside the map.** In exchange for not changing the meaning of the existing search API, the filter arguments exist in two places (the caller is responsible for keeping them the same).

## Consequences

- For how the map is shown, this ADR replaces the description of the map in ADR-0033 section 8 (the other decisions in ADR-0033 stand).
- The frontend gains one new dependency (`d3-force-3d`). It appears in the third-party license notices.
- Flat and 3D drawing are merged into one canvas, and the difference in appearance is confined to the projection implementation (flat / 3D). Adding a feature to the map means changing one place.
- The two-dimensional map view (`UmapView`) stays in use for the "Flat" appearance.
- The description of the map in `docs/embeddings.md` has to be rewritten.

## Action Items

- [x] 3D appearance (projection, camera, fog, drawing in depth order, coordinate lines)
- [x] Map with 3 UMAP components, network with `d3-force-3d`
- [x] How distance is computed (Similarity / Normalised per row / Rank)
- [x] `GET /api/embeddings/graph/scores` and semantic search inside the map
- [x] Merge the flat and 3D canvases, and the appearance switch
- [x] Put the top of the map into one row, and turn filters and view into panels
- [x] Rewrite the description of the map in `docs/embeddings.md`
- [ ] Check the feel with large data (2,000 to 5,000 points) (checking was done with 190 points and synthetic data)
