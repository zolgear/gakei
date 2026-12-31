# ADR-0052: Reading ComfyUI workflows and a diagram of the bindings

**Status:** Accepted
**Date:** 2026-10-17

On 2026-10-17, the user gave the following instructions.

- Importing ComfyUI workflows and setting up their bindings has the minimum features, but it is hard for a first-time user to make a configuration that works. The analysis and the automatic setup of bindings are also unreliable, so rebuild them.
- The user wants a node UI. Its advantage is that a diagram lets you check and manage which values picked up from the workflow can be changed, which of them to fix, and which to let users change.
- The goal is to have the node UI, building up to it in order from the foundations.

On the same day, the user approved this ADR, and stages 1 to 3 and section 7 were merged into dev (#151 to #155).

Also on the same day, this was validated with a prototype of rule-based inference, a comparison with LLM-based inference, and prototypes of the form and diagram pages (they include private workflows, so the validation material is not in the repository).

## Context

The registration page of ADR-0013 has the user choose the bindings (prompt, negative, seed, width, height, count, image slots, mask, outputs, final prompt) and the exposed parameters one by one from dropdowns of nodes and input names. The inference at registration (analyze in ADR-0013 section 8) relies on the names of typical nodes and on recognizing nodes that pass strings through.

With five real workflows (Qwen Image 2.1 t2i and Edit, with setups including prompt enhancement and transparency), the following failures were confirmed.

- **The prompt is not determined (4 of 5):** following the wiring back stops at processing and branching nodes with string inputs and outputs (`StringFormat`, `ComfySwitchNode`, `PreviewAny`, text generation). There is only one unwired string value (root), yet it only lists candidates in a warning.
- **Wrong mask detection (the 3 Edit workflows):** if the MASK output of `LoadImage` is wired to anything, it is judged to be `image_alpha`. This matches even when it only goes into `JoinImageWithAlpha.alpha` to preserve transparency, so when GAKEI composites the mask, the image is treated as one whose painted area is transparent.
- **Unused branches:** the literal value of `ComfySwitchNode` is not looked at, so the count of an `EmptyLatentImage` that is not used with the current settings is suggested.
- **Missed nodes:** a `PreviewAny` that displays the same wire from the side is not picked up as the final prompt.
- Synthetic graphs confirmed the following as well. When two samplers share one Primitive, the seed reference is duplicated and validation fails on saving. With image inputs of the form `image1`, `image2`, the order of the slots is wrong. A wired input can be saved as a binding (at execution, the wire is overwritten with a constant).
- Candidates for exposed parameters are listed without ranking, 18 to 57 per workflow.

The latter three failures are of a kind where a wrong suggestion can be saved as is, and nothing appears on the screen, so the user cannot notice.

The prototype of the rules (follow back from the outputs and look only at live branches) got every item right across 5 workflows × 10 items, with 0 wrong suggestions. It did no worse than the current one on synthetic graphs either. The LLM (`gpt-6-luna`, reasoning effort low, given a summary of the nodes) got every item right in all 90 calls, over the 5 real workflows and 12 synthetic ones. Each call took about 6 seconds and about $0.0005. However, the confidence the LLM reports is high even for items it gets wrong, so it cannot be relied on. Sending the workflow JSON as is led to refusals on safety policy grounds because of text left in the template.

The UI prototypes compared a form that shows the reading in cards and asks only about undecided items with one that also has a read-only diagram condensing the live paths. The diagram lets users check at a glance "which values are fixed and which the users may change".

ADR-0001 makes "node editor, workflow building" a non-goal. This ADR draws the line on whether a diagram for choosing bindings falls under that.

## Decision

### 1. Scope and boundary

- In the registration and edit pages, show the workflow graph as a **read-only diagram**, and let the user choose bindings and exposed parameters on it.
- **The boundary is whether an operation on the diagram changes the template.** Operations on the diagram save only the same bindings (`Bindings`) and exposed parameters (`ExposedParam`) as the existing form. Not one byte of the template JSON changes. The following are not included (they remain non-goals of ADR-0001).
  - Saving added, deleted, or moved nodes, and changing the wiring
  - Rewriting input values written in the template (to change a value, make it an exposed parameter and fill it in for each Run)
  - Creating new workflows, and exporting to the UI format
- The layout of the diagram is computed automatically each time and is not saved. It does not have to match the layout on ComfyUI's screen.
- The stored form (columns of `comfy_workflow`, `Bindings`, `ExposedParam`) and the Run record (`run.params`) do not change.

### 2. Rules for reading (analyze)

Replace the inference of ADR-0013 sections 3 and 8 with the following rules. The table of names (typical nodes) is only a supplement; the structure of the graph comes first.

- **Live part:** anchor on the save nodes (outputs) and consider only nodes that reach an output. Resolve switches such as `ComfySwitchNode` by their literal value (including a literal wired from a Primitive) and follow only the selected side. If a switch depends on the output of another node, treat both branches as live.
- **Node state:** divide the nodes into three: "reaches an output", "display only (does not reach an output, but reaches a display node)", and "unused". The diagram (section 4) and the validation on saving (section 3) use the same judgment.
- **Prompt:** follow back from the sampler's conditioning (`positive`) to the encoder and then to the string. The **root** of a string is "a literal of a node whose string inputs are all literals". If there is one root, choose it automatically. If there are several, rank them by words in the title, whether they are `PrimitiveString*`, and their position in the format (whether first in `StringFormat`), and ask the user if the difference is small.
- **Negative:** follow back from `negative` in the same way. An empty string default is also treated as a binding.
- **Mask:** bind only a MASK that is used for partial editing. This is limited to when the receiving node outputs LATENT or CONDITIONING (such as `SetLatentNoiseMask` and `InpaintModelConditioning`), or when the input name is `mask`. A MASK used only to preserve transparency, as in `JoinImageWithAlpha.alpha`, is not bound.
- **Width, height, and count:** follow the latent back while resolving switches. If wired from a Primitive, bind the value of that Primitive. If wired from a computing node (such as a resolution selector), do not bind it; recommend the inputs of that node as exposed parameters.
- **seed:** collect the seeds of live samplers and merge identical references into one.
- **Image slots:** only `LoadImage` nodes that reach an output become slots. Their order follows the number of the receiving numbered input (`images.image_N`, `imageN`), looking past nodes that pass the image through. Without a number, use the order of node ids.
- **Outputs:** live save nodes. Display-only nodes (`PreviewImage`, comparison nodes) do not become outputs.
- **Final prompt:** a node that displays the string going into the encoder. This includes a node that displays the same wire from the side (ADR-0030).
- **Boxes (added 2026-10-21; ADR-0053 section 6):** bind the `bboxes` input of a live `CreateBoundingBoxes` as `bounding_boxes`. One is `unique`, several are `ask`. It can be bound even if it is wired (it is overwritten with a constant at execution). It is not added to the items of the assistant's suggestions (section 6).
- **Title convention:** conventions such as `gakei:prompt` (ADR-0013 section 3) remain as the hint with the highest priority.
- **`/object_info`:** not required. When it is reachable, it overrides types, choices, ranges, and the judgment of output nodes.
- **Confidence:** return one of the following five for each item.
  - `marked`: specified by the title convention
  - `unique`: the only possibility in the structure
  - `ranked`: clearly ahead in the ranking
  - `ask`: undecided (returns candidates and the text of a question)
  - `absent`: not applicable (returns the reason)
- **Basis:** for each item, return one sentence of reasoning and the path to the output (a sequence of nodes and input names).
- **Recommended exposed parameters:** return the candidates in three tiers: recommended (named Primitives, boolean switches, steps, cfg, and sampler, and inputs of computing nodes), other, and do not expose (long fixed text, file names, and so on).

### 3. Validation on saving

On create and update, validate the roles of bindings and exposed parameters. The same validation applies to inference, manual choices, and the assistant's suggestions (section 6).

- **Errors (422; not saved):**
  - The type does not match (such as a boolean input for the prompt)
  - A wired input was made a binding or an exposed parameter
  - Bindings are duplicated
  - The generated image does not reach the node chosen as the output
- **Warnings (can be saved; stay on the screen):**
  - An input on an unused branch was chosen
  - The MASK of an `image_alpha` mask is not used for partial editing
  - A display-only node (such as `PreviewImage`), not a save node, was chosen as the output
- When a registered workflow is opened, show where the saved bindings differ from the current reading. This is a way to notice mistakes saved by the old inference. They are not rewritten automatically.
- The warning about values that look like secrets (ADR-0013 section 8) still does not block registration.

### 4. UI

- **Switch the view between "List" and "Diagram" (amended 2026-10-17):** the two are not shown at the same time. The file, the basic information, the summary of the reading, the list of validation results, and saving are common to both, and the state of the bindings, the exposed parameters, and the validation is shared. The default is the list.
- **List:** one row per item, showing the value, one sentence of reasoning, and the confidence. Nodes are shown by title, class name, and short id (the subgraph part is replaced by its name), and string inputs come with the beginning of their default value. Only for `ask` items, show a question card that compares the candidates. The current dropdowns stay, collapsed under "Advanced".
- **Diagram:** the read-only diagram on the left and a panel on the right. The panel has two tabs: "Bindings" (a compact card per item) and "Node" (a list of the inputs of the selected node).
  - The default is a condensed diagram (it keeps the nodes with a role and the anchors, and bundles the rest). It can be switched to show all nodes.
  - Node states (section 2) are distinguished by lines and color intensity. Opening an item in the panel highlights that item's path in the diagram.
  - What can be done on the diagram: select a node, assign or remove a role (binding, exposed, fixed) for the inputs of the selected node, zoom, and pan. Roles are assigned in the panel's list of inputs, not on the ports of the diagram.
  - For each input, make clear which it is: "filled in (GAKEI fills it in every time)", "exposed (users can change it in the form)", or "fixed (keeps the template value)".
  - The diagram uses the existing `@xyflow/react` (the lineage graph; ADR-0009), with our own layered layout. The direction depends on the shape of the diagram's frame (left → right if wide, top → bottom if tall).
- **Scrolling:** do not create containers that scroll vertically apart from the page itself. The diagram stays on the screen (moved by panning), and the panel flows with the page scroll. The wheel over the diagram is passed to the page scroll.
- Below 768px, the list is the main view and the diagram is only for reading (the panel goes below the diagram, and assignment is done in the "Bindings" cards).
- After saving, guide the user to the studio to try it with a normal Run. There is no validation-only execution (ComfyUI has no validation-only API).

### 5. Order of introduction

1. Backend: the reading of section 2, the validation of section 3, and fixes for the failures of ADR-0013 section 8 (duplicate seeds, the slot order for `imageN`, wired inputs). Add confidence, reason, path, question, node state, and parameter tier to the analysis response. The stored form does not change and there is no migration.
2. Frontend: the list (cards and questions), the display of validation, and the three tiers of exposed parameters (section 4 except the diagram).
3. Frontend: the display of the diagram (the read-only diagram and the panel) and assignment from the diagram.
4. Optional: inference with the assistant (section 6).

Each stage can be shipped on its own. Stage 1 alone removes the failures where a wrong suggestion can be saved as is.

### 6. Inference with the assistant (stage 4)

- Only when "Assistant" in the admin settings (ADR-0048) is enabled, show a "Suggest with assistant" button in the registration and edit pages. It is called only when pressed, never automatically. It counts toward the hourly limit.
- What is sent is a summary of the nodes made on the server (id, type, title, wiring, literals; only the beginning of strings), not the template JSON itself.
- The response is received with Structured Outputs. Suggestions always go through the validation of section 3, and items that do not pass are dropped and turned into warnings. The UI lists only the items that differ from the reading, with the reasons, and a person decides whether to adopt them. The confidence the LLM reports is not shown.
- Because this calls an external AI, it goes through `ai.before_send` (ADR-0051). Add `workflow_analysis` to `purpose`, so that Mods can tell that the structure of a workflow is being sent (the table in ADR-0051 section 2 is changed together with the implementation of this stage). If it is denied, show the reason and keep the rule-based reading.
- For connections that do not support Structured Outputs, the button is not shown.
- **Implementation details (2026-10-17):**
  - The API is `POST /api/comfyui/workflows/suggest-bindings` (admins only; it saves nothing). The input is either `template` or `workflow_id` (as with analyze), plus the current operation (`operation`) and the name of the workflow.
  - **Connections that support Structured Outputs:** GAKEI does not ask the connection whether it supports them. It treats them as supported only when the host of the Base URL of the assistant's connection is the official OpenAI one (`api.openai.com`, including the built-in connection with an unchanged Base URL). For other connections, the button is not shown and the API refuses with 409. There is no setting to choose support per connection (if one is needed, amend ADR-0032 first).
    - **Added 2026-10-21:** ADR-0032 was amended so that support for structured outputs can be set per connection (Auto / Supported / Not supported). This is for setups that reach OpenAI models through an OpenAI-compatible proxy. The judgment above remains as the one for "Auto" (the default). "Supported" treats them as supported whatever the host, and "Not supported" treats them as unsupported even for the official endpoint. The judgment is shared with region detection (ADR-0053 section 7). When the button is hidden because the connection does not support them, the assistant page of the admin settings says so and links to "LLM connections".
  - The model is the one in the assistant settings. The reasoning effort is low. The response is received with `text.format` for the Responses API, or `json_schema` (strict) of `response_format` for Chat Completions. The hourly limit uses the same record as assistant conversations and counts per person who pressed the button.
  - **The summary that is sent:** JSON with one node per line (id, `class_type`, custom title, inputs, destinations of outputs). Wires are written as `@node[output]`, string literals as only the first 60 characters and the total length, and values that look like secrets (the judgment of ADR-0013 section 8) as `***`. Nested inputs are flattened to names like `a.b`.
  - **Items it suggests:** the 10 binding items and the operation (`generate` / `edit`). It has to write a reason for each item. It does not suggest exposed parameters (the three tiers of the rules are enough, and in the validation the candidates varied from one call to the next). It is not asked for confidence either.
  - **Validation:** put the suggestions through the validation of section 3 (`check_workflow`) and drop the items with errors (seeds and outputs one by one; image slots all together, so that their order does not change). Drop an `image_alpha` mask if the rules of section 2 say it is not used for partial editing. Other warnings are returned with the items.
  - **Response:** the suggested bindings, for each item the reason and whether it matches the rule-based reading, the dropped items and why, the model used, and usage (token counts). The UI lists only the items that differ from the current values, as "Current / Suggested / Reason / Use suggestion", and shows how many are the same. Adopted items are treated as "Chosen by hand" and go through the same validation.
  - With `FAKE_PROVIDER=1`, no LLM is called, and fixed suggestions based on the rule-based reading are returned (for `ask` items, the first candidate is chosen).

### 7. Viewing from the studio (added 2026-10-17)

On 2026-10-17, the user gave the following instruction: when a ComfyUI workflow is selected in the studio, show a link for displaying and checking the workflow. Display the workflow in the main area, so that its parameters and so on can be checked.

- When a ComfyUI workflow is selected in the studio, show "View workflow" below the model field. Pressing it adds and opens a "Workflow" tab next to the tabs of the main area (Preview, Details, Lineage).
- The content is the same read-only diagram as in the diagram view of section 4 (condensed or all nodes, with node states distinguished), plus how each input of the selected node is used (filled in / exposed / fixed) and its value. Inputs that are filled in and exposed parameters come with the current values of the form (the template values if nothing is entered).
- It is only for viewing. Assignments cannot be changed or saved. Admins see a link to the registration page (edit).
- It is also available to non-admins. For this, provide a viewing API with `require_user` that returns only the structure and values the diagram needs (the registration and edit APIs remain admin only). Template values that look like secrets (the judgment of ADR-0013 section 8) are masked in the response.
- Disabled workflows and connections still do not appear in the studio, so they cannot be viewed either.

### Not included

- Editing the graph structure, rewriting template values, helping to build workflows, and saving the layout (section 1)
- Importing JSON in the UI format (as in ADR-0013; the guidance when refusing it is made more specific)
- Executions only for checking bindings
- Bundling or sharing workflow presets

## Options Considered

### How to infer

| Option | Pros | Cons |
|---|---|---|
| Keep adding rules to the current table of names | Small | Fails with every custom setup. The failure goes unnoticed |
| **Structural inference that follows back from the outputs + confidence (chosen)** | Can ask about undecided items instead of filling them in. The diagram and the validation can use the same judgment | The rules take a moderate amount of work to implement |
| Infer only with an LLM | No rules to maintain | Cannot be used without an LLM. Its confidence is unreliable. What is sent has to be managed |
| Require `/object_info` | Types are certain | Cannot register without a connection. Does not help determine the root of the prompt |

### UI

| Option | Pros | Cons |
|---|---|---|
| The current dropdowns | Already implemented | A first-time user does not know what to choose |
| Cards and questions only | Works on narrow screens. Needs no change to an ADR | Fixed, exposed, and filled-in inputs cannot be seen at a glance as a whole |
| Assign directly on a diagram of all nodes | Looks the same as ComfyUI | About 2000px wide with 30 nodes. Close to a node editor |
| **List + condensed read-only diagram with a panel (switchable; chosen)** | Allows both checking the whole and working on narrow screens | Needs rules for bundling |

## Trade-off Analysis

Adding a diagram moves closer to "node editor", a non-goal of ADR-0001. If the boundary is "does it change the template", the result of working on the diagram is only the same bindings as in the existing form, and it does not enter ComfyUI's territory (building and fixing graphs). Users who want to change a value are shown the way of filling it in per Run as an exposed parameter, instead of rewriting the template. That way, the sent value stays in `run.params`, in line with the principle of provenance (ADR-0003).

The rule-based inference was built while looking at the five workflows used for validation, so its accuracy with other setups is not yet known. For this reason, undecided items are asked about instead of being filled in by guessing, and the validation on saving stops mistakes. Both work without relying on the accuracy of the inference. The rules for bundling will likewise be decided after checking them with official templates and large workflows.

Inference with an LLM was highly accurate, but once the rule-based inference and the validation are in place, the LLM only helps with undecided items. So it was made the last, optional stage.

## Consequences

- A first-time user can register a workflow by checking the reading and answering only the items that are asked about.
- Wrong bindings are stopped by the validation on saving or remain as warnings.
- The stored form of registered workflows does not change, and no migration is needed. The records of past Runs are not affected either.
- The shape of the analysis response changes. The frontend types are regenerated from OpenAPI.
- Add a note to the non-goal "node editor, workflow building" of ADR-0001 that a read-only diagram does not fall under it.
- This ADR replaces the inference in sections 3 and 8 of ADR-0013 and its "Not included".

## Action Items

1. [x] Add a note to the non-goals of ADR-0001
2. [x] Add notes to sections 3 and 8 and "Not included" of ADR-0013 that this ADR replaces them
3. [x] Stage 1: rules for reading, confidence and basis, validation on saving, and fixes for seeds, slot order, and wired inputs (backend)
4. [x] Stage 2: the page with cards and questions, the display of validation, and the three tiers of exposed parameters
5. [x] Stage 3: the read-only diagram and assignment from the diagram. Check the rules for bundling with official templates and large workflows
6. [x] Viewing from the studio (section 7)
7. [x] Stage 4 (optional): inference with the assistant. Add `workflow_analysis` to `purpose` in ADR-0051
