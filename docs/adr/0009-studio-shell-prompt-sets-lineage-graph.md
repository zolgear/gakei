# ADR-0009: Studio layout, prompt sets, and bringing the lineage graph forward

**Status:** Proposed
**Date:** 2026-09-21

## Context

The first screen of the local MVP (ADR-0008) had 3 panes: the form on the left, the status in the center, and the history on the right. Using it showed the following.

- The history should be the main subject, but it is squeezed into a narrow column at the right edge.
- There is no place for source images and past results (the stock).
- Prompts of the same kind are typed again and again.
- "What was made from what" cannot be traced from the list.

In response, a design for the screen layout was made (an app bar, a sidebar for resources, and a history of cards). The design includes "prompt sets", which are not among the goals of ADR-0001, and the "generation tree view", which the original plan placed in Phase 2. Following the working rules in CLAUDE.md, the decisions are recorded here before implementation.

## Decision

### 1. Screen layout

- **App bar:** the logo, the workspace tabs (History / Studio), the queue status, and "New". (At first it also showed the provider in use. ADR-0013 changed this so that the provider is chosen per Run through the model selection, which made it a duplicate of the form, so it was removed.) Added 2026-10-04 (ADR-0033, at the user's direction): the tabs are now in the order "Studio", "History", "Map". Map appears only when embeddings are available.
- **Main area:** switched by the tabs. The history is a list of cards. The studio holds the form and the run status.
- **The studio splits the main area into top and bottom (approved 2026-09-22).** The top is the result area. It shows the latest result large and can switch between "Preview / Lineage". Choosing an image from the row of output thumbnails and pressing "Use as input" continues straight into an Edit in the bottom part. The bottom is the input area. It lays out the row of input image chips, the prompt field, and the settings grid (model, size, quality, count, format, background; the rest is collapsed) horizontally. They sit side by side at widths where everything can be seen without scrolling, and stack vertically at narrow widths. There is no explanatory text; it moves to tooltips. Ctrl+Enter also runs. The 3-pane layout with the form on the left and progress on the right is dropped.
  - **A "Details" tab in the result area (added 2026-10-15):** the result area switches between three views: "Preview / Details / Lineage". "Details" shows, for the displayed Asset, the same content as the viewer's information panel (title, rating, tags, source, embedded information, group, similar images, and so on). Until now, seeing an Asset's details from the studio meant leaving the screen through Lineage → node → "Open detail page", and an uploaded image has no Run, so the result area's "Generated details" (the i icon) did not appear for it either. The content of the information panel becomes one component, used in the viewer, the details tab, and the lineage inspector (when an Asset is selected). The entry to the Generated details moves from the i icon in the header to the source section of the details tab. Whether a section is shown (disabled features and so on) also follows the viewer. Card badges and the like do not get the role of opening the details.
  - **Input images are added from a dialog (added 2026-09-26):** pressing "+ Add" does not go straight to the file picker. An in-app modal offers "Choose files" and "Pick from stock" (a list of thumbnails that can be filtered by kind; select several and add them). Drag and drop and pasting still add images directly. The "+" (use as input) in the stock panel also stays.
  - **The position of the input pane can be chosen (added 2026-09-26):** the input area can be placed either in the "left sidebar" (the default; changed from the bottom on 2026-09-27) or at the "bottom". In the sidebar layout, items run from top to bottom in this order: model → input images (square thumbnail tiles; "+ Add" and "Sketch" are tiles too; numbers, masks, "Draw mask", "Draw on this image", "Remove", and the preview work as in the chip row) → prompt (sets, save, character count) → size and main parameters → other (collapsed). The estimated cost and the generate button are fixed at the bottom of the column. The column scrolls vertically, and its width can be changed by dragging (localStorage `gakei:studio-input-width`). The layout is chosen under "Display" in the settings, and can also be switched with a button at the top right of the result area (localStorage `gakei:studio-layout`; the default is the sidebar, changed from the bottom on 2026-09-27). Both layouts use the same components for the parts of the form (prompt field, model selection, parameters, submit), and the state is held in one place (switching does not change what has been entered). At narrow widths (under 768px), the result → input vertical stack is used as before, regardless of the setting (section 5). The top/bottom split of 2026-09-22 stays as an option (it was the default until 2026-09-27).
  - **The row of actions under the prompt field (added 2026-11-01):** below the prompt field there is only the "Text / Tags" switch and two buttons with the same icons as the icon rail. The prompt set icon is "Save prompt to a set". The parameter set icon opens a small menu ("Save settings", "Load settings", "Load settings from image"; ADR-0038, ADR-0040). The character count is overlaid at the bottom right of the prompt field. The reason: the row of text buttons wrapped, and the character count was far from the field.
  - **Rework of the studio (amended 2026-12-22; replaces the order in the sidebar layout, the position of the estimated cost, the tiles for the input tools, and the display of the character count):** with no input images, the dashed tiles for add, sketch, regions, and arrange took up the top of the column and pushed the prompt and the settings down. In the sidebar layout, the other outputs of the same Run could not be compared. These are changed as follows.
    - **Input box:** in the sidebar layout, the input images, the prompt, and the tools (add image, sketch, regions, and arrange, plus "the row of actions under the prompt field" above) are combined into one box at the top of the column. The tools are small buttons, and when there are no input images, no tile space is taken. The order is input box → model → size → main parameters → group → other.
    - **Size:** chosen with aspect ratio buttons. Pressing one picks, among the presets of that ratio, the one closest to the current total number of pixels. Finer sizes are chosen from the list to the right of the heading, and the width × height fields appear only for "Custom width × height".
    - **Parameters:** quality shows its options side by side, and count and repeat get increment and decrement buttons. File format, transparent background, planning depth, and group become one line each, "name and current value". The collapsed "Other" shows the number of settings changed from the default. The bottom layout and narrow widths use the same components for these.
    - **One emphasis:** the accent color fill is used only for "Generate", and "New" in the app bar becomes outlined. In the sidebar layout, the estimated cost goes inside the generate button. When the only problem is an empty prompt, no red text is shown; the button is disabled and a tooltip explains why. The character count appears once it passes 80% of the limit.
    - **Result area:** in the sidebar layout, the actions (use as input, compare with original, favorite, download, delete) are placed below the image, along with the outputs of the same Run when there are two or more. In the preview, the same actions are not repeated in the header. The Run ID and the "Succeeded" label in the header are dropped (the ID can be found in the details tab).
    - **Empty state:** shows up to 6 recent generated images; pressing one shows it in the result area. At narrow widths it is collapsed as before.
    - **Surfaces:** the app bar and the icon rail take the background color, and the result area sits on it as a rounded surface, so there are fewer lines between columns. The queue count is hidden when nothing is running or waiting. The checkerboard behind an image is laid only under the image, not the whole frame (it is visible only through the transparent parts; the same applies to the viewer and the share page).
    - **More below in the input column (added 2026-12-23):** in the sidebar layout, when the input column does not fit the height of the screen, no scrollbar is shown at the column boundary. Instead, the following three things show that there is more. None of them appears at heights where everything fits.
      - Settings hidden below are listed in one line above the generate button with their current values. An item leaves the line when it comes into view, and pressing an item moves to it. Items that do not fit in one line are combined into "N more". This prevents generating without having seen the hidden settings.
      - The edge on the side with more content fades out with a gradient to the background color.
      - A small mark that shows the direction (two horizontal lines and one triangle) is placed in the accent color at the screen edge on the side with more content. It does not move. It is not something to press and its area is small, so it is an exception to "One emphasis" above.
    - The order in the bottom layout and at narrow widths does not change.
  - **Switching models (added 2026-12-22):** settings that cannot be used in the new model are adjusted to usable values instead of stopping with an error, and a toast briefly says what changed. Switching straight back to the original model restores the original settings as they were.
    - **How values are adjusted:** a graded setting such as quality goes to the nearest grade (preferring the lower one), other choices go to the initial value, and numbers go to the end of the range. An unusable size keeps its aspect ratio and is set to about the same total number of pixels as the default size. Items the original model did not have take the form's initial values. Input images that are not accepted (those over the limit), masks, and region instructions are removed.
    - **How values are restored:** the settings before the switch are remembered in the browser (localStorage), and every switch is computed again from them (switching A → B → C does not stack adjustments). They can be restored even after moving between screens or reloading. They are discarded when you generate or change the settings, input images, or region instructions, and the settings at that point become the new starting point. The prompt, group, and repeat count are not changed by a switch, so changing them does not discard anything.
    - **What still blocks:** conditions that cannot be adjusted, such as a missing input image or mask, show a reason near the generate button as before.
- **Browser dialogs (`window.confirm` / `alert` / `prompt`) are not used.** Confirmation is done inline or in an in-app modal.
- **The UI does not distinguish generating from editing.** There is one form, and input images are an optional field. With no input images it calls the Generate API; with one or more it calls the Edit API. The user is never asked to choose the type of operation.
  - Which API was called is still recorded in `run.operation` (needed for the record). On screen it is enough to show whether there are input images and how many; the operation name is not put forward.
  - Where the usable parameters differ between the APIs, the form shows different items depending on whether there are input images. Values of items that became unusable are not sent. `moderation` (Generate only) is not shown in the form; the server's configured value is put into `params` when the Run is created (2026-09-22). The value can be chosen from `auto` / `low` in the settings (2026-09-24). The precedence is the same as for the ComfyUI endpoint (ADR-0013 section 7): the value saved on screen (`app_setting`), the environment variable `MODERATION`, then the default `low`. A change takes effect from the next Run without a restart, and the `params` of running and waiting Runs do not change.
  - **Estimated cost (2026-09-22):** to the left of the generate button, show the estimated cost (USD) of one run with the current settings. The number of output tokens is computed with the same formula as the official calculator under "Calculating costs" in the image generation guide (https://developers.openai.com/api/docs/guides/image-generation#calculating-costs). It is determined by the size and quality, and has been confirmed to match our actual `run.usage.output_tokens`. Tokens for input images are not officially published, so they are estimated with the 32px patch formula of the vision guide (a budget of 1536 patches), which matches our actual Edits. `quality=auto` / `size=auto` cannot be computed, so they show "No estimate". The price table (pricing page https://developers.openai.com/api/docs/pricing) is kept on the server in `providers/openai_pricing.py` with the date it was checked, and the API is `GET /api/pricing/estimate`. Succeeded Runs also carry the actual cost, `usage` × unit price (`cost_usd`). All of these are reference values, not billed amounts (they do not include partial images or masks).
  - **The form after submitting (amended 2026-09-24; replaces the decisions of 2026-09-22 and 09-23):** to match the feel of Stable Diffusion (Gradio) and similar tools, submitting changes nothing in the form. The prompt, input images (including masks), model, and parameters stay as they are, remain editable, and stay in the saved state (localStorage). Outputs are not added to the input images automatically either (the user adds them explicitly with "Use as input"). Only "New" empties the form. It returns the prompt, input images (including masks), model, and parameters all to their initial values (the defaults in capabilities).
  - **Shortcut for "New" (2026-09-24):** Alt+N (Option+N on a Mac). Ctrl/Cmd+N and Ctrl/Cmd+Shift+N are reserved by browsers and are avoided. If something has been entered, it shows the confirmation dialog, as the button does.
  - **Reopening a Run in progress (2026-09-23):** the studio at `/studio?run=<id>` shows the progress of that Run (its results once finished). Submitting also changes the URL to this form (so a reload returns to the progress view). In the history, pressing the image part of a running or waiting card goes here instead of the Run details. After moving to another screen and returning through the studio tab or the sidebar, this view is also restored if that Run is still running or waiting (2026-09-24).
- **Sidebar:** the place for resources and data. The icon rail switches between stock / prompt sets / lineage graph.
  - **Placed on the right and used within the studio (amended 2026-09-26):** the sidebar (icon rail + panel) goes to the right of the main area. Together with the sidebar layout that puts the input pane on the left, the order becomes "left: input / center: result / right: resources". While in the studio (`/studio`), what is chosen in the panel (a stock image, a lineage node, an input or output in the Run details) is shown in the result area without leaving the page (`?asset=` for images; for finished Runs, `?run=` embeds the content of the Run details in the result area; the same goes for "Generated details" in the result area). Outside the studio, it goes to the viewer or the Run details page as before.
  - **History and search panels (added 2026-09-26):** History / Search are added to the icon rail. The history panel lists recent Runs in one column (thumbnail, prompt excerpt, status, date and time). The search panel uses the same API as the global search (section 6) and lists Runs / images / prompt sets vertically. In the studio, both show the chosen item in the result area, and a prompt set item is loaded into the prompt field. The history page and the search page stay as they are (the panels are compact versions without deleting or filtering the list). The buttons in the icon rail always open and close the panel. (Previously, pressing "Lineage" on the lineage page did not open the panel. A button that can be pressed but does not respond is harder to understand, and opening the panel breaks nothing, so this was dropped; the only effect is that the same content as the main area appears twice. The behavior of collapsing the lineage panel automatically at the moment the lineage page opens stays.)
- The atmosphere leans toward ComfyUI (dark graphite, a dot grid, nodes and wires, monospaced metadata), but no node editor is built (it remains a non-goal of ADR-0001).
- The main target is PC browsers. However, there is **minimum mobile support** (section 5 below).

### 2. Prompt sets (new; added to the goals of ADR-0001)

A named collection of prompts. Choosing one loads it into the prompt field of the form.

| Table | Main columns | Notes |
|---|---|---|
| `prompt_set` | id, name, created_at, updated_at, deleted_at | |
| `prompt_set_item` | id, prompt_set_id, label (nullable), text, position, created_at, updated_at, deleted_at | |

- **Not provenance.** Treated like `asset_mark` and tags: it can be updated and soft-deleted.
- **No foreign key to or from Runs.** `run.prompt` stores the string at the time of the run as it is (as in ADR-0003). Rewriting or deleting a prompt set later does not change the record of a Run.
- Sets hold no parameters, only prompt strings. For reusing parameters, "Re-run with same settings" in the Run details is enough.
- **Used in combination (added 2026-09-23):** an item of a set is not a "replacement"; it is **appended to the end of the prompt** (when chosen from the sidebar; no confirmation dialog). In addition, typing `@` followed by text in the prompt field shows candidates filtered by set name, item label, and body, and choosing one inserts the body at the position of `@…` (like a mention). To replace the prompt, selecting all and typing again is enough.
- Variable substitution (templates), sharing, and version control are not built.

### 3. Lineage graph (brought forward from Phase 2)

- Starting from an Asset, show its ancestors (the Run that produced it and that Run's inputs) and its descendants (the Runs that used it as input and their outputs) as a bipartite graph of Assets and Runs. Read-only.
- The API is `GET /api/assets/{id}/lineage`. It returns nodes (asset / run) and edges (role, position, whether it is the primary parent). The depth has a limit. The depth limit and the default for the ancestor direction are 255 hops, and the node limit is 1000 (amended 2026-09-24, ADR-0014 section 6). The default for the descendant direction is also 255 hops (amended 2026-10-07).
- Rule 5 of ADR-0003 (the tree view follows only the parent at position 0) is handled as follows. The edge of the primary parent is emphasized with a solid line, and the other inputs are drawn with dashed lines as references. Failed Runs are also shown with dashed lines.
- Drawing uses React Flow, a candidate named in ADR-0002. The layout is a simple arrangement in columns by depth, and no auto-layout library is added.
- The automatic view on opening (and when the frame changes size) fits the whole graph if it fits at a readable scale (0.75x, where the 11px text of a node is about 8px). If it does not fit, it stops at 0.75x and centers the open image or selected node (or the starting point if there is none). For small displays such as the lineage panel in the sidebar (a frame about 340px high), the lower limit is 0.5x, giving priority to seeing the whole of a small lineage (the user's choice). "Fit to view" and manual zooming out can go down to 0.05x. The lineage graph on the share page is the same (added 2026-10-07).
- Sibling comparison (two side by side), editing on the graph, and running from the graph are not built.

### 4. Stock

- Uses the existing `GET /api/assets` (filtered by kind) and `POST /api/assets` as they are. No new table.
- Search is not built (it stays in Phase 2).

### 5. Minimum mobile support (partly relaxes a non-goal of ADR-0001)

During development there are times when checking is done from a smartphone. So that this work does not stall, everything should be operable at smartphone width. It is not "optimized".

- Narrow widths use one column. The sidebar becomes a drawer (opened and closed), and the history cards use 1 or 2 columns.
- No horizontal scrolling. Text and input fields are readable without zooming (input fields are 16px or larger to avoid iOS auto-zoom). Tap targets are 44px or larger.
- Generating, editing (adding and reordering inputs), the history, Run details, the viewer (pinch to zoom), the stock, prompt sets, and the lineage graph can be operated by touch.
- Masks can be drawn with a finger (Pointer Events, `touch-action: none`). The drawing feel is not finely tuned.
- Not built: mobile-only screens or navigation, PWA, offline support, per-device refinement, and performance tuning for mobile.

### 6. Global search (added 2026-09-22; brings forward "prompt search" from Phase 2)

- A search field in the app bar searches across **Runs, images (Assets), and prompt sets** with one input.
- Only text is searched. For Runs, the `prompt`; for Assets, "the prompt of the Run that produced it"; for prompt sets, the name and the body of the items. Partial match (case-insensitive).
- Uploaded images have no text, so for now they are not found. Search by image embeddings is a future extension, and the shape of the API (`GET /api/search?q=`) is kept so that it can be used as is. Similar image search stays in Phase 3 (ADR-0001).
- No full-text search index (FTS) or morphological analysis. They will be considered if the number of items grows and search becomes slow.
- Deleted Runs / Assets are not included in the results.
- **Search input and results are unified in the sidebar's search panel (amended 2026-09-26):** the search field and popover in the app bar are dropped, and the app bar has only a magnifier button. Pressing it (or the `/` key) opens the search panel in the sidebar (section 1) and focuses its input. The reason is to avoid having both the panel and the app bar implement the choice of where results are shown per screen (the result area in the studio, a page transition elsewhere). The search page (`/search`) opens from "View all results".

### 7. Comparison with the image before editing (added 2026-09-23)

- For images generated with Edit, there is a **compare view** that puts the input image (before) and the output image (after) side by side. It is not offered for Generate outputs (which have no input).
- Entry points: "Compare with original", next to "Source image: View" in the Asset viewer and in Generated (the Run details).
- There are two display modes, which can be switched.
  - **Side by side:** the input on the left and the output on the right. Panning (scrolling by grabbing) and zooming are synchronized between the two. It is not used at smartphone width, where the slider below is used instead.
  - **Slider:** the two images are overlaid, and dragging a vertical divider left and right shows the input on the left side and the output on the right side. Panning and zooming are shared by both.
- While comparing, the left sidebar is collapsed to widen the image area. Closing the view restores it.
- For a Run with several input images or several outputs, the input and the output to compare can each be chosen. The defaults are the primary parent (the `image` at position 0) and the output that was opened (the first output when opened from the Run details). Masks are not among the choices.
- When the input and the output have different dimensions, both are fitted into the same frame with contain, and the same relative position within the frame is synchronized.
- Highlighting differences, onion skinning (semi-transparent overlay), and comparing three or more images at once are not built.

### 8. Showing progress in the browser tab (added 2026-09-26)

People often work in another tab while waiting for a generation, and cannot tell the status without returning to the GAKEI tab. Just as ComfyUI shows progress in the tab's favicon, GAKEI also shows the status of Runs in the favicon. **The logo in the app bar shows the same status with the same motion** (a playful touch; it lets people learn within the screen what the favicon's motion means). It uses the four cells of the "田" shape (a square divided into four) in the logo **one cell at a time**, and does not change the normal shape.

- **Expression.** The artwork is in `docs/assets/favicon-progress/` (`demo.html` shows every pattern).
  - Waiting: an empty box with its lid (the top edge) removed.
  - Running, when progress is available: the cells fill one at a time in the order bottom left → bottom right → top left → top right (4b in the artwork). At most 3 cells are filled; the 4th lights up only on success. Progress is computed from ComfyUI's step progress (`value / max`; ADR-0013) and OpenAI's partial images (the number received divided by "number of outputs × `partial_images`"). ComfyUI's value starts over at each sampler node, so the number of cells never decreases within a Run. With many steps, the cells do not increase for a long time and look frozen, so the colors of the filled cells flow one cell at a time along the ramp, and the next cell to be filled blinks faintly (the 25% steps do not change; 2026-09-26).
  - Running, when progress is not available: with the lid still off, a glowing tile moves clockwise (2a and 4c in the artwork). 4 frames.
  - Succeeded: the lid closes on the box filled with 4 cells (0.7 seconds) → the normal logo. If the tab is hidden, a notification dot appears at the top right and is cleared when the tab is shown again.
  - Failed: only the bottom right cell is red. It returns to the normal logo when the tab is shown again. Canceling simply returns to the normal logo (only waiting Runs can be canceled, so no special expression is needed).
  - The success and failure effects appear only for Runs that were seen running or waiting in that tab. They do not appear when a finished Run is just reopened (by reloading or from the history).
- **The logo in the app bar.** It receives the same status from the same drawing function as the favicon, so one source of information drives both (no state exists only in the favicon or only in the logo). The outline color inherits the parent element's text color as before, and the cells use the ramp of the artwork (top left Violet → bottom right Pink). This progress display is the only exception to the logo usage rule "do not swap the tile colors". The badge with the queue status (count) stays. The logo does not show a count, so they do not duplicate each other.
- **Signals.** The SSE of the Run open in the studio (`status` / `progress` / `partial`) takes priority; without it, the status is decided from the queue count in the app bar (polled every 4 seconds). If a Run that is not being viewed is running, it is shown by the rotation, without a count. If SSE disconnects, progress counts as unknown and the display falls back to the rotation.
- **Implementation.** It is done entirely in the frontend; the backend and the API do not change. JS builds the SVG and replaces `<link rel="icon">` with a `data:` URL (animations inside an SVG do not play in Chrome's favicon). Safari does not display SVG favicons, so the image is converted to a 64px PNG with a canvas and replaced (switched by browser; the outline color matches the color scheme at that time). In hidden tabs, timers are throttled to once per second, so the rotation uses 4 frames, which can be read even when frames are skipped.
- **Setting (added 2026-09-26).** For people who are bothered by the motion of the tab icon, the settings have a "Show progress in the tab icon" switch (on by default). When it is off, the tab icon stays the normal favicon, and the motion of the app bar logo stays as it is. It is a per-browser preference, so it is stored in localStorage (treated like the display language) and is not a server setting.
- **Not built.** Adding `[42%]` to the tab title, OS notifications (Notification API), sounds, settings other than the above (speed, choice of pattern, and so on), and the other patterns in the artwork (lighting up, water level, perimeter, afterimage). If they become necessary, they are added from the artwork.

### 9. Focus in dialogs (added 2026-10-11)

Every dialog laid over the screen (confirmations, modals, editors, and other overlays that block the screen behind) works as follows.

- On opening, focus moves into the dialog.
- Tab / Shift+Tab cycle within the dialog and do not go out to the screen behind.
- Esc closes it (only dialogs that may be closed; an editor with work in progress follows its current confirmation on closing).
- On closing, focus returns to the element that had it before opening.
- In a confirmation for an operation that cannot be undone, such as deletion, the initial focus is on "Cancel". Pressing Enter repeatedly does not execute it.
- This goes into the shared components (`Modal`, `ConfirmDialog`), and dialogs built individually use the same rules (`components/modalFocus.ts`). Displays that leave the screen behind operable, such as popovers and suggestion lists, are out of scope.

## Options Considered

| Option | Evaluation |
|---|---|
| A: Keep the 3 panes and only improve the look | The smallest change, but the problem of where to put the history and the resources remains |
| B: Change the layout, and build only the stock in the sidebar | Needs no ADR change. Retyping prompts and the difficulty of tracing the lineage remain |
| C: Change the layout and build all three (adopted) | More work, but it directly helps to manage trial and error (the third motivation). The only additions to the data model are two tables that do not affect provenance |

## Trade-off Analysis

Prompt sets may look like a violation of "when in doubt, don't build it", but they do not touch the provenance model (`run` / `run_input` / `asset`) at all and have no join with Runs. Even if they are discarded later, the provenance data stays intact. The risk of growing scope is contained by not giving them parameters or templates.

For the lineage graph, the data and the way to recurse through it are already decided in ADR-0003, so only a read API and a display are added. When Edits are repeated, the record of the "primary parent" is of little use without a graph.

## Consequences

- "Prompt sets" is added to the goals of ADR-0001. Among the non-goals, "mobile optimization" is changed to "supports minimum display and operation". The other non-goals do not change.
- The "generation tree view", which the original plan placed in Phase 2, is brought forward to the MVP by this ADR. Sibling comparison and batch generation stay in Phase 2.
- The frontend gains a dependency on React Flow (`@xyflow/react`).
- When moving to the main track (PostgreSQL), `project_id` and `created_by` are added to `prompt_set`.

## Action Items

1. [ ] Add prompt sets to the goals of ADR-0001
2. [ ] Create the migration and API for `prompt_set` / `prompt_set_item`
3. [ ] Create `GET /api/assets/{id}/lineage`
4. [ ] Replace the screen layout with the new design
5. [ ] Show progress in the tab favicon and the app bar logo (section 8)
