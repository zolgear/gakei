# ADR-0030: Record ComfyUI's final prompt (PE output) in the Run

**Status:** Proposed
**Date:** 2026-09-30

On 2026-09-30, the user decided the following.

- Record text that a ComfyUI workflow creates during execution (the final prompt rewritten by a Prompt Enhancer) in a dedicated column of the Run.
- In the UI, show it in the Asset panel as "PE output" (the display name was changed to "Final prompt" on 2026-10-01), with actions to insert it into the prompt field, replace the prompt, and copy it.
- Also expose it in MCP and share links (ADR-0029).
- The user chooses the final prompt node when registering the workflow (section 1).

On the same day, the user approved the content of this ADR. On 2026-10-01, it was amended after review comments on PR #42 (see "Amended 2026-10-01" at the end).

Issue [#40](https://github.com/zolgear/gakei/issues/40).

## Context

In Qwen Image 2.1 workflows, a Prompt Enhancer (PE; the `TextGenerate` node) rewrites the user's prompt, and the image is made from the rewritten text. The rewritten text passes through a `PreviewAny` node to the text encoder, and appears in `outputs[node ID].text` (a list of strings) of `GET /history/{prompt_id}`.

This text is created during execution, so it is neither in `run.params.comfyui_prompt` (ADR-0013 section 4; the graph that was sent) nor in the `prompt` / `workflow` that ComfyUI embeds in the image's PNG. The PE samples, so even with the same input and seed, the result can change when ComfyUI or the PE model is updated. GAKEI currently reads only `outputs[].images` and discards this text. As a result, users cannot reproduce a generation, check how the PE rewrote the prompt, or adjust a prompt based on the PE's output.

ADR-0013 lists "outputs other than images, such as video, audio, and 3D" under "Not included". This ADR changes that in one respect: text is kept as part of the Run's record, not as an Asset.

## Decision

### 1. Registering a workflow: the "Final prompt" node

- Add an optional field, **final prompt** (`final_prompt`; one node id, or none), to the bindings. After execution, `outputs[id].text` of this node is recorded. It is separate from the image output nodes (`outputs`).
- **The user chooses which node it is.** How a PE is built (nodes other than `TextGenerate`, custom nodes, the position of the display node) varies by workflow, so GAKEI does not filter by type. The select box in the registration page lists all nodes of the template and "none" (specified by the user on 2026-09-30).
- Existing workflows are read as "none" (bindings in the old format keep working).
- Only the initial value of the select box is inferred (ADR-0013 section 8; the user can change it or set it to "none"):
  1. The node titled `gakei:final_prompt`
  2. If there is none, the first output node that displays text (such as `PreviewAny`; if `/object_info` is reachable, one with `output_node`) found by following the wiring back from the prompt input of the text encoder
  - If nothing is found, "none". No warning is shown, because workflows without a PE are the norm.
- Only nodes that exist in the template can be chosen (the same validation as `outputs`). If the chosen node returns no `text` during execution, it is simply not recorded, and the Run does not fail (section 2).

### 2. Recording (`run.text_outputs`)

- Add the append-only column **`text_outputs`** (JSON, nullable) to `run`. It is a list of the form below. For now, only one entry with `role = "final_prompt"` is written.
  ```json
  [{"role": "final_prompt", "node_id": "472", "class_type": "PreviewAny", "title": null, "text": "..."}]
  ```
- `node_id`, `class_type`, and `title` are taken from `run.params.comfyui_prompt` (the graph that was sent). The workflow table is not read (as in ADR-0013 section 4; editing the workflow later does not change the record).
- `text` is the list elements joined with newlines. Each entry is cut at 100,000 characters, and `"truncated": true` is added if it was cut.
- It is written only once, when the Run becomes `succeeded` (at the same time as `usage`). Nothing is written for failed Runs.
- If a final prompt node is registered but there was no `text` (the node was not executed, or its output has a different shape), leave the column null and let the Run succeed. Log a warning on the server. `comfyuiNoOutput`, for when there is no image, does not change (workflows that output only text are still not supported).
- Add `run.text_outputs` to the "columns that may be UPDATEd" in rule 1 of ADR-0003 (once only, on completion). Rule 4 (`params` holds only sent values) does not change. This is a result, not a sent value, so it goes into neither `params` nor `usage`.

### 3. Display

- **Asset panel in the viewer:** show "Final prompt" below the prompt (the display name was originally "PE output"; amended 2026-10-01). At first it is collapsed to a few lines and can be expanded. It has these three buttons.
  - Insert into prompt / Replace prompt: puts the text into the prompt field of the studio. They behave like the existing insert and replace actions in the lineage inspector (`RunPromptActions`): replacing asks for confirmation if something has already been entered.
  - Copy
- **Run details and the lineage inspector in the studio:** show the same content and buttons.
- The heading is 「最終プロンプト」 ("Final prompt" in English; amended 2026-10-01, originally 「PE の出力」). If the node has a title, show it in small text as well (for example, `472: PreviewAny`).
- Turning the PE off is left to the user. GAKEI does not know which parameter switches the PE, so inserting does not switch it automatically.

### 4. API, MCP, and share links

- Add `text_outputs` to `RunSummary` / `RunDetail`. It also appears in `produced_by_run` of an Asset.
- Add `text_outputs` to the MCP tool that gets a Run and to `produced_by_run` when getting an Asset (ADR-0023).
- Add the final prompt, below the Run's prompt, to "what is shown" on the share link page (ADR-0029 section 3).

### 5. Not included

- Recording text outputs other than the final prompt (such as a `PreviewAny` used for debugging). The column can hold several entries, and a `role` will be added when needed.
- Making text an Asset, and workflows that output only text.
- Showing the text early, during execution, from the WebSocket `executed` event. It is read only from `/history` after completion.
- Searching by the final prompt, and embedding it in downloaded PNGs (ADR-0014).
- Recording the prompt actually used in OpenAI Runs (treated as a separate topic).

## Options Considered

### Where to record it

| Option | Assessment |
|---|---|
| **A dedicated column `text_outputs` on run (chosen)** | Its meaning as a result is clear. How it is exposed in the API, MCP, and shares can be decided separately. Needs one migration |
| In the JSON of `run.usage` | Needs no migration, but usage is the record of billing and execution time, read by the cost calculation and the token display in the history. MCP and shares do not expose usage |
| In `run.params` | Violates rule 4 of ADR-0003 (sent values only) |

### Which node to record

| Option | Assessment |
|---|---|
| **Set one final prompt node at registration (chosen)** | Can be shown in the UI under a name, "PE output" (the display name was changed to "Final prompt" on 2026-10-01). Inference sets it automatically in most cases |
| Record all nodes chosen as image output nodes that have `text` | Adds no setting, but it is unclear what the text is, so it cannot be treated as the "PE output". Debugging display nodes get mixed in |
| Record the `text` of every executed node | Same as above. The amount is also unpredictable |

## Trade-off Analysis

The bindings gain one field, but inference fills it in, so Qwen Image 2.1 workflows need no extra effort from the user. It is limited to a role for the PE, rather than a generic "text output", so that it has a meaningful name in the UI and it is clear what gets inserted or replaced. The column is a list so that other roles can be added in the future.

## Consequences

- Migration 0023 adds `run.text_outputs`. It is null for existing Runs.
- Add `text_outputs` to rule 1 of ADR-0003, and update the comment at the top of `backend/app/worker/runner.py` to match.
- Add a reference to this ADR next to "outputs other than images" under "Not included" in ADR-0013.
- Add the final prompt to "what is shown" in ADR-0029.
- Automated tests check this by adding `text` to `/history` of the fake ComfyUI (`backend/tests/comfyui_fake.py`).

## Action Items

1. [x] `Bindings.final_prompt`, its inference, and the select box in the workflow registration page
2. [x] `run.text_outputs` (migration 0023), `RunResult` and the runner, `collect_output_texts`
3. [x] API (`RunSummary`, `produced_by_run`), MCP, share links
4. [x] Display, insert, replace, and copy in the viewer's Asset panel, the Run details, and the lineage inspector
5. [x] Documentation for users (the ComfyUI section of the README, and so on)

## Amended 2026-10-01

After review comments on PR #42, and with the user's approval, the following was changed.

1. **Remove characters that cannot be written to the DB.** PostgreSQL's JSONB does not accept strings containing `\u0000` (NUL), and unpaired surrogates cannot be encoded in UTF-8. Either one makes the commit on completion fail, so the Run becomes failed even though the image was made (contrary to "let the Run succeed" in section 2). In the `text` read from ComfyUI and the `class_type` and `title` taken from the graph, NULs are removed and unpaired surrogates become the replacement character.
2. **Do not record an empty final prompt.** When `text` is empty apart from whitespace, such as `""` or `[""]`, it is not recorded, the same as when there is no `text` (the column is null, the Run succeeds, and a warning is logged on the server).
3. **Change the display name from 「PE の出力」 to 「最終プロンプト」** (in English, from "PE output" to "Final prompt"). Even in a workflow with the PE turned off, the text passed to the model (the original prompt) is recorded, so the heading now matches the content. The field name in the workflow registration page is also changed to "Final prompt". Only the display name changed, so the places in this ADR that explain the concept of the PE output are left as they are.
4. **Show the node's id, type, and title on the shared page too.** A review comment pointed out that exposing these in a public API without sign-in conflicts with the policy of ADR-0029 not to expose ComfyUI's internal values. The user judged that they may be shown, because the purpose of sharing is to hand over something reproducible (the params in the public API and in downloaded PNGs stay as they are). Showing all ComfyUI parameters on the shared page is a separate change, to be made in ADR-0029.

## Added 2026-10-10 (ADR-0038)

Prompts expanded for each image by Dynamic Prompts in SD WebUI (ADR-0038 section 7) are also written to `text_outputs`. For this, "only one entry with `role = "final_prompt"`" in section 2 is extended as follows.

- Add `output_index` (nullable) to the entries. Null applies to all outputs of the Run (ComfyUI's final prompt is still one entry with null). A number applies to the output Asset with the same `output_index`.
- Add `final_negative_prompt` to `role` (the expanded negative prompt in SD WebUI).
- For SD WebUI, every output is recorded, including those where nothing was expanded. The display leaves out entries that are the same as the Run's prompt (for the negative prompt, the parameter value).
