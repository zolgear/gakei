# ADR-0001: Scope and non-goals

**Status:** Accepted
**Date:** 2026-09-21

## Context

For an organization to make full use of Edit in the gpt-image-2.5 family of APIs, it needs a dedicated UI. In chat-style UIs such as Open WebUI, images of 4K or more cannot get through the Markdown parser and are not displayed. There is also no way to manage the course of trial and error and the results, and the records an organization needs are not kept.

Existing tools were surveyed, but none was self-hosted and provided "generation UI + generation tracking + records". On the other hand, SaaS products such as Numonic and Layer have a wide range of features, and building the same range ourselves would never end.

## Decision

Build our own tool: self-hosted, within Japan, and for a single organization. Features are limited to the goals below, and the non-goals are not built.

### Goals

1. Azure OpenAI image Generate / Edit can be operated with a form and a canvas (multiple input images, masks, arbitrary resolution).
2. 4K images (up to 3840px) can be viewed and downloaded without loss of quality.
3. Every run is recorded automatically (prompt, parameters, input images, outputs, who ran it, date and time, usage, and failures too).
4. When an output is used for the next Edit, the parent-child relationship is recorded and the generations can be traced.
5. Large numbers of results can be sorted into picked and rejected.
6. Authentication uses the organization's Entra ID.
7. Frequently used prompts can be saved with a name and loaded into the form (prompt sets; added 2026-09-21, ADR-0009).
7a. A frequently used set of generation settings (provider, model, parameters, and optionally the prompt) can be saved with a name and loaded into the form (parameter sets; added 2026-10-10, ADR-0040).
8. An individual can easily self-host it on their own PC with only a clone and a startup script (local version; added 2026-09-23, ADR-0012).
9. In a chat in the sidebar, users can talk with an assistant to create prompts and prompt sets, and have it run generations (generation assistant; added 2026-10-13, ADR-0048).
10. It can connect to an organization's inspection and recording systems and to judgment services, to allow or deny before sending to an external AI, record verdicts after import and generation, and save automatically to a local location (Mods and hooks; added 2026-10-16, ADR-0051).
11. Copyrighted materials received from within the company or from other companies (IP materials) can be used only by permitted teams and people and only for permitted purposes, and their use is recorded with its purpose and can be reported to the rights holder (added 2026-11-01, ADR-0058, ADR-0059).

### Non-goals

| Not built | Reason |
|---|---|
| Node editor, workflow building | The domain of ComfyUI. This tool stays on the side that calls the API. For local ComfyUI, it only fills values into registered workflows and executes them (added 2026-09-23, ADR-0013). Showing the graph of a workflow being registered as a read-only diagram in order to decide where values go, and choosing the bindings and exposed parameters on the diagram, does not fall under this. Adding or deleting nodes, changing wires, rewriting template values, and saving the layout are not built (added 2026-10-17, ADR-0052) |
| Multi-tenancy, external publication, billing | We accept that it is for a single organization. However, share links, which show one image or its lineage through a link without sign-in, were brought into scope on 2026-09-30 (ADR-0029; only when enabled in the admin settings). Rights holders of IP materials are information in the records and are not made GAKEI users (reports are exported and handed over; added 2026-11-01, ADR-0059) |
| Approval workflow, comments | Operational practice is enough. To be reconsidered if it becomes necessary. Share links were removed from this row on 2026-09-30 (ADR-0029). A Mod automatically allowing or denying based on an external system's verdict (without waiting for a person's decision) does not fall under this (added 2026-10-16, ADR-0051). Permission to use IP materials is given in advance and does not wait for approval on each use, so it does not fall under this (added 2026-11-01, ADR-0059). Instructions attached to each box on an input image (region instructions) are inputs of a Run, not comments between people, so they do not fall under this (added 2026-10-20, ADR-0053) |
| Advanced image editing (layers, filters, shape and text tools, canvas for outpainting) | Only simple brushes for masks and sketches, and arranging input images (move, rotate, scale, flip, corner distortion), are built (amended 2026-09-23, ADR-0010; arranging was added on 2026-10-15, ADR-0050). Boxes for region instructions (draw boxes over an input image and write an instruction for each; they are not drawn into the image) are also built (added 2026-10-20, ADR-0053). Generated SVGs are only saved, displayed, and downloaded; paths and colors are not edited (added 2026-11-05, ADR-0062) |
| Model training, LoRA management | Out of scope |
| C2PA signing, IPTC embedding | Phase 3. The DB records are the authoritative record. Putting GAKEI's own lineage reference (unsigned) into downloaded PNGs does not fall under this (added 2026-09-24, ADR-0014). Showing the presence and claim generator of a C2PA manifest embedded by another tool (without verifying the signature) does not fall under this either (added 2026-09-26, ADR-0018). Exporting a lineage as a ZIP and importing it for another user or instance (with neither signing nor verification, and showing the imported records as "Unverified") does not fall under this either (added 2026-10-07, ADR-0037) |
| Automatic quality scoring | Phase 3 or later. Automatic titles and tags were brought forward on 2026-09-28 (ADR-0024). Similar image search was removed from this row on 2026-10-03: it was decided to store image embeddings (CLIP family) and build search by text, similar images, duplicate candidates, and a map (ADR-0033) |
| General-purpose DAM features (managing arbitrary files, folder hierarchy) | Projects + flags + tags are enough. Groups without a hierarchy, which correspond to "projects", were added on 2026-09-27 (ADR-0022). Folder hierarchies are still not built |
| Mobile optimization | The main target is PC browsers. There is only minimum support, so that everything can be operated at smartphone width (amended 2026-09-21, ADR-0009). No dedicated screens, PWA, or refinement |
| Support for other providers | Phase 3. However, the structure allows them to be plugged in (ADR-0005). Only local ComfyUI running on the same PC is in scope (amended 2026-09-23, ADR-0013; experimental). The A1111-compatible API of Stable Diffusion WebUI (Forge and others) is also in scope (amended 2026-10-10, ADR-0038; experimental). Nano Banana 3 on Google's Gemini API is also in scope (amended 2026-12-12, ADR-0064; experimental. Off by default, because processing cannot be limited to Japan; admins decide whether to turn it on) |

## Options Considered

### Option A: Adopt an existing SaaS (Numonic / Layer)
**Pros:** No development needed. Lineage, auditing, and C2PA are all there.
**Cons:** SaaS only, which does not meet the requirement of staying within the country and the organization. The organization's Azure OpenAI deployment cannot be used as the generation backend.

### Option B: Extend Open WebUI
**Pros:** The mechanisms for authentication and model connections can be reused.
**Cons:** It is built on a chat message structure, so the 4K display problem and the insufficient UI for Edit are not solved at the root. There is no place for a data model for tracking generations.

### Option C: Fork an OSS panel (gpt-image-panel and others)
**Pros:** Provides a starting point for the generate/edit UI.
**Cons:** Generation tracking, authentication, and auditing would almost all be built by ourselves. Little is gained for being tied to someone else's code structure.

### Option D: Build our own with a narrow scope (adopted)
**Pros:** Fits the requirements exactly. Data can be kept within the organization's tenant.
**Cons:** We bear the cost of development and maintenance ourselves. There is a risk that the scope grows.

## Trade-off Analysis

The deciding factor is the constraint of "self-hosted, and using the organization's Azure OpenAI deployment", which rules out A. B and C do not solve the root problems (the message structure, the lack of a data model). The risk of D is growth of the scope, which is contained by writing down the non-goals.

## Consequences

- We get the smallest tool that meets the requirements. Data does not leave the organization's tenant.
- We maintain it ourselves. Dependencies must be kept few.
- If a feature among the non-goals is requested, this ADR is updated before starting work.

## Action Items

1. [x] ~~Copy the non-goals to the README too~~ Not copied. The non-goals are kept only in this ADR, and the README is limited to features and usage for users (amended 2026-09-24). The README consists of text that conveys the idea of "recording and visualizing what AI makes" and the startup steps. Features are shown in a video, and the list is split out to `docs/features.md` (amended 2026-12-31)
2. [ ] Review the scope when Phase 1 is complete
