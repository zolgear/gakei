# ADR-0040: Parameter sets (save a full set of generation settings by name and load it into the form)

**Status:** Proposed
**Date:** 2026-10-10

## Context

SD WebUI (ADR-0038) has many settings that users want to keep the same every time: checkpoint, sampler, steps, CFG, size, Clip skip, hires fix, Dynamic Prompts, and more. WebUI itself can restore settings from the generation information embedded in an image (ADR-0038 section 9), but an image made with Dynamic Prompts has only the expanded text embedded, and the choices in `{a|b}` (the template) are not kept (confirmed with Forge). So restoring settings from the image does not bring back the original template.

Prompt sets (ADR-0009 section 2) hold only the prompt string, and it was decided that "the risk of growing scope is contained by not giving them parameters or templates". On 2026-10-10, the user asked to save a full set of settings including parameters, in a form close to prompt sets.

Runs in GAKEI keep the prompt (still as a template) and parameters from execution time, and "open with the same settings" restores them. However, users have to find and open the run, which does not suit naming settings and reusing them.

## Decision

### 1. Scope

- Add **parameter sets**. A parameter set is a named "full set of settings of the generation form", and is separate from prompt sets (the decision on prompt sets does not change).
- What it holds: name, provider, model (optional), parameters (the values of the form, including the negative prompt), and prompt (optional).
- What it does not hold: input images and masks, groups, or links to runs.
- It does not depend on the provider (it can be saved and loaded with any of OpenAI, ComfyUI, and SD WebUI). The main use is SD WebUI.

### 2. Data (`parameter_set` table)

```
parameter_set(
  id UUID PK,
  name TEXT NOT NULL,
  provider VARCHAR(32) NOT NULL,
  model TEXT NULL,               -- null if not saved (loading keeps the current model)
  prompt TEXT NULL,              -- null if not saved (loading keeps the current prompt)
  params JSON NOT NULL,          -- form values. Fields only the server writes (`comfyui_*`, `sdwebui_*`) are left out
  created_by_user_id UUID NULL FK app_user.id,
  created_at, updated_at, deleted_at
)
```

- **Not provenance.** As with prompt sets, the name and contents can be updated, and deletion is a soft delete. There is no foreign key to runs. Runs keep the values from execution time as before (ADR-0003).
- Only the person who created it can see it (ADR-0025).

### 3. Saving

- **From the generation form:** "Save settings" saves the current provider, model, parameters, and prompt. In the save dialog, the user chooses a name and what to include (model, prompt, seed). By default, the model and prompt are included and the seed is not (because it is often changed every time when reusing settings). An existing set can also be overwritten.
- **From the run details:** "Save as parameter set" saves that run's provider, model, parameters (the values the user specified, without the fields the server added), and prompt. For a run with Dynamic Prompts, the prompt is the template before expansion.
- A name is required. Duplicate names are allowed (the same as for prompt sets).

### 4. Loading

- Choose from a list (with search) opened with "Load settings" on the generation form. A panel is also added to the sidebar's icon rail (next to prompt sets).
- Loading switches the provider and model (if saved), replaces the parameters, and replaces the prompt (if saved). Input images do not change. When the current prompt is not empty and the set has a prompt, the user is asked before it is replaced (the same confirmation as loading in ADR-0038 section 9).
- **When it does not fit the current environment:** If the provider is not enabled, the set is not loaded (the reason is shown). If the model is not found, the current model is kept and a notice is shown. Parameters that are not in the current capabilities and values out of range are not applied, and are shown as "Items not loaded" (the same component as the notice in ADR-0038 section 9).
- A set that includes a seed applies it with the seed set to fixed. If it does not include one, the current seed setting is kept.

### 5. UI and other points

- Saving and loading must also work at narrow widths (under 768px) (ADR-0009). The list opens as a full-screen sheet.
- Parameter sets are not included in global search (ADR-0009 section 6) or MCP (ADR-0023) for now.
- They are not covered by export and import (ADR-0037) either.

## Options Considered

| Option | Assessment |
|---|---|
| A: Make parameter sets separate (adopted) | Keeps prompt sets simple. Can be separated as a different use from reusing prompts. Adds a table and screens |
| B: Give prompt set items parameters | Adds no screens, but breaks "no parameters" in ADR-0009, and mixes meanings with the operations of prompt sets, which only insert strings (such as calling with `@`) |
| C: Build nothing, and make do with "open with the same settings" on a run | Nothing to add, but there is no name, and the effort of finding the run remains |

## Consequences

- With SD WebUI, a full set of settings including a template can be called up by name.
- "Parameter sets" is added to the goals of ADR-0001 (next to the prompt sets row).
- A new table and a migration are needed. The provenance model is not touched.

## Action Items

1. [x] Add a note to the goals of ADR-0001
2. [x] Migration, API, tests (migration 0028, `/api/parameter-sets`. 2026-10-10)
3. [x] Saving and loading on the form, saving from the run details, the sidebar panel (2026-10-10)
