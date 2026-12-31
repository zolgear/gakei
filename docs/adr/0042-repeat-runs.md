# ADR-0042: Repeat count (queue several runs with the same settings at once)

**Status:** Proposed
**Date:** 2026-10-10

## Context

To try many images with the same settings, users now have to press the generate button again and again. SD WebUI has a batch count (`n_iter`. ADR-0038 section 2), but it calls the API once and returns everything together after all of it has finished, so it differs in use in the following ways.

- Not a single image can be seen until all the results are ready (making thumbnails and ingestion also happen together at the end).
- If one fails partway, everything is lost, and it cannot be stopped partway either (interrupting a running run is not built. ADR-0013, ADR-0038 section 4).
- It is recorded as one run.

On 2026-10-10, the user said that GAKEI itself also needs a way to loop. OpenAI and ComfyUI have nothing that corresponds to a batch count in the first place (OpenAI's `n` is the number of images in one call).

## Decision

### 1. Scope

- Put a **repeat count** (1 to 20, default 1) on the generation form. It is common to all providers.
- Pressing the generate button once creates as many runs with the same settings as the repeat count, and queues them together (`queued`). Each run is independent and no different from runs so far (ADR-0003, ADR-0005). They run in order in the lane for each provider (ADR-0013 section 5. Note 2026-12-31: OpenAI runs them in parallel within its limits. ADR-0065).
- The repeat count is not put into the run's record (`run.params`), because it is not a value sent to the API (ADR-0003 rule 4). There is no marker for now that ties together runs queued at the same time (they appear next to each other in the history, and that is considered enough).
- The existing batches (OpenAI's `n`, and SD WebUI's image count and batch count) stay as they are and can be multiplied with the repeat.

### 2. seed

- If the seed field is "Random", the server decides the seed of each run separately (same as now).
- If it is "Fixed", the first run uses the given value, and the second and later runs add 1 each time (the same idea as WebUI's batch count). The step takes into account the number of images that provider makes at once (SD WebUI makes `n × n_iter` images at once and adds 1 to the seed for each image, so the next run starts from `seed + n × n_iter`. ComfyUI makes a whole batch with one seed, so the step is 1). Past the upper end of the range, it wraps around from 0.
- Nothing is done for providers without a seed (OpenAI).

### 3. API

- Add `repeat` (1 to 20, default 1) to `POST /api/runs`, and return the list of created runs in the response (the shape of the existing response is kept, with the first run in its current position and the whole list in a separate field). Validation happens only once, and if any one of them cannot be created, none are created (one transaction).
- It is not added to run creation in MCP (ADR-0023) for now.

### 4. UI

- The repeat count goes near the number of images (on the row above the size field for SD WebUI). When it is 2 or more, the "N images in total" display shows images per run × repeat count. For OpenAI, the estimated cost is multiplied too.
- After queueing, results appear in the result area in order, the same as for a single generation so far. The remaining queued runs can be stopped with the existing cancel.
- The count is added to the label of the generate button (for example, "Generate ×5").

### Not built

- Changing parameters on each repeat (such as an X/Y plot)
- Interrupting a running run
- A marker or a screen for handling runs queued at the same time together

## Options Considered

| Option | Assessment |
|---|---|
| A: Queue N runs together from the form (adopted) | Results arrive one at a time, it can be stopped partway, and each one is recorded. Independent of the provider |
| B: Only SD WebUI's batch count | One API call and fast, but nothing can be seen until everything is ready, and it cannot be stopped. Not available with OpenAI and ComfyUI |
| C: Hold it as one "loop job" on the server | Stopping it and viewing it as a whole are easier, but it needs a mechanism separate from the queue (the `run` table), and breaks "the queue is the run table itself" in ADR-0005 |

## Trade-off Analysis

With SD WebUI, the API is called for each run, so using a checkpoint different from the one selected on the WebUI screen causes the checkpoint to be switched and restored every time (`override_settings_restore_afterwards` in ADR-0038 section 2), which is slower than the batch count. Use the batch count when speed matters, and repeat when you want to check images one at a time or stop partway. This is described in the docs.

## Consequences

- With any provider, users can keep trying with the same settings.
- The response of `POST /api/runs` grows (backward compatible). The frontend types are regenerated.

## Action Items

1. [x] API (`repeat`, how the seed advances, creating the runs together) and tests (2026-10-10. How the seed advances is `repeat_seed` of each provider. `backend/tests/test_runs_repeat.py`)
2. [x] The repeat count on the form, the total and estimated cost, and the label of the generate button (2026-10-10. The result area follows the queued runs one at a time, and moves to the next when one finishes)
3. [x] docs (when to use this and when to use the batch count. `docs/sdwebui.md`)
