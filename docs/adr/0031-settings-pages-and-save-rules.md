# ADR-0031: Split the settings into pages and make saving consistent per page

**Status:** Proposed
**Date:** 2026-10-01

On 2026-10-01, the user pointed out the following.

- There are save buttons all over the settings screen.
- Some checkboxes save immediately and others need a save button, so the behavior differs from item to item.
- Some settings are too narrow for their content.
- One suggested improvement was to put the save button at the top, together with "Back".

On the same day, the user approved the proposal (split the settings into pages; enable switches also do not take effect until saved; saving goes at the top, on phones too).

## Context

The settings screen (`/settings`) is one page, with the sections of the user settings and the admin settings stacked in one 640px column (ADR-0019 section 5). Sections have been added with each feature. As a result, as of 2026-10-01 (dev `f99fb4c`), the state is as follows.

- **There are 9 save-type buttons.** Automatic titles and tags (ADR-0024) has 3 "Save" buttons, and pressing any of them saves the whole section.
- **Three ways of saving are mixed.**
  - Saved immediately in the browser: display language, display.
  - Saved immediately on the server: moderation, enabling MCP and share links, and the switches and model selection of automatic titles and tags.
  - Saved with a save button: API key, endpoint, MCP limit, ComfyUI timeout, and the table and numbers of automatic titles and tags.
  - In MCP, ComfyUI, and automatic titles and tags, they are mixed even within the same section.
- **Success is shown inconsistently.** Among the items saved immediately, some show a toast and some do not.
- **Unsaved changes go unnoticed.** Only automatic titles and tags shows that there are unsaved changes, and nothing asks for confirmation when leaving the page.
- **The width is narrow.** The body is `max-width: 640px`. In the usage table of automatic titles and tags (ADR-0024), one cell is about 250px.
- **There is no ADR.** No ADR decides how saving works; it was decided section by section during implementation.

On the other hand, the server's settings API is mostly partial updates per section (`PATCH /api/settings/{general,mcp,share,annotation}`). It validates all the keys sent before saving, so making the screens consistent is enough and the backend does not need to change.

## Decision

### 1. Split the settings into pages

| Page | Path | Category | Content |
|---|---|---|---|
| Profile | `/settings/profile` | User (oidc only) | Avatar (ADR-0020) |
| Display | `/settings/display` | User | Display language, progress in the tab icon, position of the input pane in the studio, clearing the settings stored in the browser (added 2026-10-04; see the addition in section 2) |
| Share links | `/settings/shares` | User (only when sharing is enabled) | List of your own shares and revoking them (ADR-0029) |
| Access tokens | `/settings/access-tokens` | User (oidc only) | Issuing and revoking (ADR-0023) |
| OpenAI | `/settings/openai` | Admin | API key, endpoint (Base URL), moderation (the former "Generation" section) |
| LLM connections | `/settings/llm-connections` | Admin | LLM and VLM connections (added 2026-10-01; ADR-0032) |
| Auto titles and tags | `/settings/annotation` | Admin | The 6 subsections of ADR-0024, in unchanged order |
| Embeddings | `/settings/embeddings` | Admin | Engine, model, and computation of image embeddings, and the default threshold for duplicates (added 2026-10-03; ADR-0033) |
| ComfyUI | `/settings/comfyui` | Admin | Connection, timeout, entry to workflow management |
| SD WebUI | `/settings/sdwebui` | Admin | Connection, Basic authentication credentials, timeout (added 2026-10-10; ADR-0038) |
| MCP | `/settings/mcp` | Admin | Enabling, hourly limit, endpoint |
| Public share links | `/settings/share-links` | Admin | Enabling the share link feature (ADR-0029) |
| Authentication | `/settings/authentication` | Admin | Authentication mode, OIDC connection and test sign-in, admin emails, allowed domains, session length (added 2026-10-04; ADR-0034) |
| About GAKEI | `/settings/about` | Neither | ADR-0011, ADR-0021 |

- **Table of contents.** The left column of the settings pages has a table of contents grouped under the headings "User settings" and "Admin settings". The conditions for which pages appear are the same as the existing `visibleSections`. Non-admins do not see the admin settings heading either (disabled features are hidden).
- **When there is enough width.** This is judged by the width of the settings page (container query, 720px or more). The table of contents and the body are side by side. `/settings` shows the "Display" page.
- **When the width is narrow.** This is the case on phones, or when the resource panel on the right takes up space. `/settings` becomes a page with only the table of contents, and each page opens as a separate screen.
- **Width of the body.** At most 760px. Items are laid out in 2 columns, with the label and description on the left and the input on the right. If there is not enough width, they stack vertically.
- **Changed paths.**
  - The workflow management screens move to `/settings/comfyui/workflows`, `/settings/comfyui/workflows/new`, and `/settings/comfyui/workflows/:id`.
  - The former `/settings/comfyui/new` and `/settings/comfyui/:id` redirect to the new paths.
  - Former links with a hash, such as `/settings#comfyui`, also redirect to the corresponding page.

**Added 2026-10-01 (workflow management goes into the frame):** at the user's direction, ComfyUI workflow management was also put inside the settings frame (table of contents and header).
- The list of workflows appears as a section of the ComfyUI page (`/settings/comfyui`). The list-only page (`/settings/comfyui/workflows`) redirects to the ComfyUI page.
- Registering and editing (`/settings/comfyui/workflows/new`, `/settings/comfyui/workflows/:id`) also open inside the settings frame, with ComfyUI selected in the table of contents. "Back" returns to the ComfyUI page.
- The register and edit screens are treated as "applied on save" pages. There is a single save, in the header, and if there are unsaved changes, confirmation is asked before leaving (sections 3 and 4).
- Deleting a workflow is an "action" (executed right after confirmation).

### 2. Divide the items into four types

| Type | How it takes effect | Applies to |
|---|---|---|
| Applied on save | Changing a value does not send it right away. "Save" at the top of the page sends everything together | moderation, the ComfyUI and SD WebUI timeouts, enabling MCP and its limit, enabling public share links, and the switches, model selection, usage table, language, limits, and thresholds of automatic titles and tags |
| Immediate | Saved in the browser and applied on the spot | All items on the "Display" page |
| Action | Pressing the button executes it on the spot. Anything that cannot be undone shows a confirmation dialog | Avatar, revoking shares, issuing and revoking tokens, downloading and deleting ONNX models, bulk runs |
| Connection | The state is shown as a card. To change it, enter the values in a dialog; they are verified and then registered | OpenAI API key and endpoint, ComfyUI and SD WebUI connections, SD WebUI credentials, connections for automatic titles and tags |

- **Consistent per page.** A page with even one "applied on save" item shows a save button, and all "applied on save" items on that page wait until saving.
- **Switches are no exception.** Switches that enable or disable a feature also do not take effect until Save is pressed.
- **Immediate pages.** A page with only "immediate" items (Display) has no save button.
- **Button names.** Only the button at the top of the page is labeled "Save". Buttons for actions and connections say what will happen (e.g. "Verify and register", "Replace key", "Issue token").
- **Why connections use a dialog.** Registering a connection contacts the other side to verify it. For an OpenAI key this takes up to about 15 seconds. Mixing it into the page's save would make saving slow, and on failure it would be hard to tell which value was the cause. So it is separate.
- **Keys are not shown.** No part of a key is displayed (ADR-0019 section 5, ADR-0012).
- **Actions may be unavailable before saving.** While the page has unsaved changes, actions that work with the saved settings are disabled (e.g. bulk runs of automatic titles and tags). The reason is written briefly near the button.

**Added 2026-10-04 (clearing the settings stored in the browser):** at the user's direction, a "Settings stored in this browser" section is placed at the end of the "Display" page, with a "Clear all" button. It is shown to all users (including non-admins).
- Its type is "action" (executed right after a confirmation dialog). It is not mixed into the page's "Save". The "Display" page still has no save button.
- It clears only the keys GAKEI put in localStorage and sessionStorage (those starting with `gakei.` or `gakei:`) and does not touch other keys of the same origin. The list of keys is kept in one place, `frontend/src/lib/browserStorage.ts`.
- The confirmation dialog says what will be cleared (display language, layout and widths, open and closed panels, map values, and so on), and that the draft in the generation form (prompt, parameters, input images) will also be cleared. It also says that settings, images, and history stored on the server, and the sign-in state, do not change.
- After clearing, the page is reloaded so that the state in memory also returns to the defaults.
- The line layers of sketches (IndexedDB; ADR-0010) are not settings but a cache for editing unused sketches again, so they are not included.

### 3. The page header

- **Layout.** At the top of each page, "Back", the page name, the number of changes, "Discard changes", and "Save" are in one row. The header stays at the top while scrolling. It is at the top on phones too.
- **Where "Back" goes.**
  - When there is enough width: to the screen that was open before the settings (the same as the current `useBackNavigate`).
  - When the width is narrow: to the table of contents.
- **When "Save" can be pressed.** Only when there are changes and the input passes validation.
  - While saving, it shows "Saving…" and is disabled.
  - On success, a toast shows "Saved."
  - On failure, the error appears below the header. If it is clear which field caused it, the error also appears at that field.
- **How changed fields are shown.**
  - A changed field gets a border in the accent color.
  - The page's entry in the table of contents also gets a dot.
- **"Discard changes".** Returns to the saved values, without confirmation.
- **What one save sends.** The "applied on save" items of one page are sent in one `PATCH`.
  - The OpenAI and ComfyUI pages send different keys of `PATCH /api/settings/general`.
  - Only changed keys are sent (the same as the current `diffAnnotationForm` of automatic titles and tags).
  - The server validates everything before saving, so a partial save never happens.

### 4. Confirm before leaving when there are unsaved changes

- **When confirmation is asked.**
  - Navigation within the app: another page in the table of contents, "Back", the app bar, and so on.
  - The browser's back.
  - Closing the tab or reloading (`beforeunload`).
- **Dialog.** The message is "You have unsaved changes." The buttons are "Discard changes and leave" and "Stay on this page".
- **Router change.** Stopping navigation within the app uses `useBlocker` of React Router, which works only with a data router.
  - So `BrowserRouter` in `main.tsx` changes to `createBrowserRouter`.
  - The current `<Routes>` (`App.tsx`) is placed as is inside a single route with `path: '*'`.
  - The route definitions are not rewritten.

### 5. Shared components

- The following become shared.
  - Page frame: table of contents, header, body.
  - Item row: label, description, input.
  - A hook that holds a draft: saved values, draft, differences, validation, saving, discarding, confirmation before leaving.
  - Connection card.
- At present, `.section`, `.saveButton`, and others are duplicated across 7 CSS Modules. They are combined into one.

## Options Considered

### How to save

| Option | Evaluation |
|---|---|
| A. Split into pages and save once per page (adopted) | The page boundary shows what will be saved. One page fits in one PATCH |
| B. Keep one page, with a single save at the top for everything | There is only one button. But some sections are long, such as automatic titles and tags, and it is hard to see what will be saved. The save spans 4 APIs, so a partial save can happen |
| C. Save everything immediately | No save buttons. But numbers and tables would be sent in the middle of typing, and validation errors would keep appearing during input. Connections take time, so they cannot be immediate |
| D. Keep the current design and only make the buttons look the same | The mixture remains |

### How to treat switches

| Option | Evaluation |
|---|---|
| Wait until saving (adopted) | No exceptions, easy to remember |
| Only switches are immediate | One click is enough. But the behavior differs within the same page |

### Where to put saving

| Option | Evaluation |
|---|---|
| In the same row as "Back" at the top; on phones too (adopted) | The user's proposal. No other screen has a bar fixed at the bottom, so the look is consistent |
| Fixed at the bottom on phones only | Easy to press with the thumb. But this form would exist only on this screen |

## Trade-off Analysis

- **One more click.** Until now, an enable switch needed one press. From now on, Save must be pressed too. In return, every page works the same way: "change, then save".
- **No single overview.** With pages, all the settings can no longer be seen in one scroll. The table of contents makes up for this.
- **Effect on the router.** Switching to `createBrowserRouter` affects the whole app. The impact is contained by only wrapping the current route definitions as they are.

## Consequences

- The structure of the settings screen changes from "group the settings page under headings" in ADR-0019 section 5 to "group the table of contents under headings and split into pages" (to be added to ADR-0019).
- "Layout of the settings screen" in ADR-0024 remains as the order within one page. The switches and the model selection change to "applied on save" (to be added to ADR-0024).
- When adding a new setting, first decide which of the four types in section 2 it is, then put it on the matching page. When creating a new page, add it to the table in section 1.

## Action Items

1. Prepare the shared components (section 5) and the router (section 4).
2. Start by moving the small pages (MCP, public share links, display).
3. Move the OpenAI and ComfyUI pages. Turn connections into cards and dialogs.
4. Move the page for automatic titles and tags.
5. Redirect the old paths and hashes (section 1). Update the descriptions of the screens in the README and docs.
