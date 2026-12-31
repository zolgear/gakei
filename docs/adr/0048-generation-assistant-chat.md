# ADR-0048: Generation assistant (writing prompts and prompt sets in a chat)

**Status:** Proposed
**Date:** 2026-10-13

On 2026-10-13, the user gave the following instructions.

- Build an AI agent that runs inside GAKEI. It takes the form of a chat, and starts with assisting generation.
- What it can do first: write prompts, and create and edit prompt sets.

On the same day, the user also decided the following four points.

- Location: a panel in the right sidebar.
- Writing to prompt sets: the agent writes directly, with no proposal step in between.
- Conversations: stored in the DB on the server.
- Images: stock images can be attached from the first version.
- Generation: the assistant can generate too. It should be possible to hand it work such as "make 5 random images" or "make a three-view drawing, one image at a time".

On the same day, the user approved this ADR. The safeguards on generation (section 9) are included.

On the same day, the user chose finding images in the stock (section 10) as the next stage and approved it.

On the same day, the user gave the instruction to let the assistant read and write the parameters in the generation form (section 11). It writes only to the form in the browser, and nothing is saved on the server. Organizing the stock (tags, groups) is left for later. When it is built, it will write directly and come with "Undo", the same as prompt sets.

On 2026-10-15, the user requested and approved reading generation results (section 12). When a result was not good enough and the user asked for an Edit prompt, the assistant was working only from the prompt and the conversation. It is changed to read the resulting image (and its tags and so on) before working on the prompt.

On 2026-10-25, the user gave the instruction to start on organizing the stock (section 13), and decided the following three points.

- What it can write: adding and removing tags, sorting into groups, and changing titles. Group suggestions (ADR-0056) become a read tool.
- Tags and titles written by the assistant are treated the same as human edits (automatic suggestions that run again do not overwrite them).
- The images selected in the stock are passed to the assistant with every message.

On the same day, a review of real conversations showed that search results were being cut off in the middle of the JSON by the character limit, and that the assistant was writing while having missed some of the images. The user approved a plan to fix this (section 14) and decided the following three points.

- Ask the user for permission before sending images to the LLM. The answers are "Allow once" and "Always allow".
- When looking for images, start with the search tools.
- Information about images rated X or above is not sent when the connection is external. If the connection is local, this restriction does not apply, and the other rules are followed.

## Context

- Issue [#8](https://github.com/zolgear/gakei/issues/8) said that an ADR would be drafted before starting on an agent that runs in the GAKEI backend. This ADR is the first stage of that. The scope is limited to assisting generation.
- LLM connections were separated from features in ADR-0032. One of the reasons was "features to be built later, such as prompt assistance". Features that use a connection can be added with `register_usage`.
- The current LLM call (`annotation/engines.py`) only gets one answer from one request. It uses neither streaming nor tool calling. It supports both Responses and Chat Completions.
- Prompt sets (ADR-0009 section 2) are not provenance. They can be updated and soft-deleted, and they have no version history. MCP (ADR-0023) does not offer editing of prompt sets, so that a mistake by an external agent cannot cause a loss.
- ADR-0001 did not adopt a chat-style UI like Open WebUI. The reasons were that it cannot show 4K images and that its Edit UI is not sufficient. The chat in this ADR is an aid placed next to the generation form. It does not replace the UI for generating and viewing.

## Decision

### 1. Scope

- What the assistant can do:
  1. Write, fix, and translate prompts in conversation with the user.
  2. Put a prompt it wrote into the generation form, when the user presses a button.
  3. Read, create, and edit prompt sets.
  4. Look at attached stock images and write prompts from them.
  5. Create Runs for generation and Edit, look at the results, and create the next Run (section 9).
  6. Find images in the stock and show them. The images found can also be used as inputs for generation (section 10).
  7. Read the images and tags of generation results, and write prompts to fix them (section 12).
  8. Add tags and titles to stock images, and sort them into groups (section 13).
- How the information sent to the LLM is limited is decided in section 14.
- **What it does not do in the first version:**
  - Deleting (prompt sets, items, Assets, groups).
  - Changing admin settings or user settings.
  - Organizing groups and adding tags are now covered in section 13.
- The assistant's tools are not exposed through MCP (ADR-0023). They are used only inside GAKEI.

### 2. Screens

- Add an "Assistant" panel (ID `assistant`) to the IconRail. Its content goes in the SidebarPanel, and its open state and width are saved like the existing panels. Under 768px, it goes into the drawer (ADR-0009 section 5).
- At the top of the panel, the user can choose, start, rename, and delete conversations.
- The message field has a button to attach stock images. Attachments are shown as thumbnails.
- Responses are shown as they arrive (streaming). There is a stop button.
- When the assistant gives a prompt, it is shown as a prompt card. The card has the buttons "Add to form" (appends to the end), "Replace form", and "Copy".
  - Putting the prompt into the form uses the existing `requestPromptInsert`. When replacing, if a prompt has already been entered, ask for confirmation (same as `usePromptLoader`).
- When the assistant creates a Run, a Run card is shown. The card shows the progress (SSE, with the existing `useRunEvents`) and thumbnails of the outputs. Choosing a thumbnail shows it in the result area of the studio (`?asset=`).
- When the assistant changes a prompt set, a result card is shown. The card has the target set, the values before and after the change, and an "Undo" button (section 4).
- When the administrator has disabled the assistant, the panel is not shown.
- **Shortcut to open and close (2026-10-25):** Alt+A (Option+A on a Mac). Like the IconRail button, it opens the assistant if closed and closes it if open. It works the same way as Alt+N for a new generation (ADR-0009).
- **Changed 2026-10-24 (user's instruction, in preparation for organizing the stock in Issue #8):** the assistant stops being a sidebar panel and becomes a floating window that can be shown on top of any screen (a dialog that leaves the background usable). The sidebar can open only one panel at a time, so it was not possible to watch changes in the stock and elsewhere while asking the assistant for something.
  - How to open: a button at the bottom of the icon column of the sidebar. It can be opened from any screen (studio, history, map, and so on). The assistant panel is removed from the IconRail (if the saved selection is `assistant`, it is treated as nothing being open).
  - Window: drag the heading to move it, and resize it from the edges. The position and size are saved in the browser, and the window is kept within the screen. It has buttons to collapse it (heading only) and close it. Receiving a response and the conversation continue even when it is collapsed or closed (conversations are saved on the server; section 3). The screen behind it can be used as before (it is not dimmed, and focus is not trapped).
  - Under 768px: a sheet that comes up from the bottom of the screen (full width, adjustable height).
  - The content (choosing a conversation, the message field, and the prompt, Run, and image cards) is the content of the current panel as is.

### 3. Storing conversations

- Add two new tables. Conversations are not provenance, so they can be renamed and soft-deleted.

  | Table | Columns |
  |---|---|
  | `assistant_conversation` | id, title, created_by_user_id, created_at, updated_at, deleted_at |
  | `assistant_message` | id, conversation_id, position, role (`user` / `assistant` / `tool`), content (JSON), created_at |

- `content` holds the text, the IDs of attached Assets, and tool calls and their results. Image contents (base64) are not stored (ADR-0004).
- Users see only their own conversations (ADR-0025). In personal mode, all of them are visible.
- The title of a conversation is made from the first message. No LLM is used; the beginning is cut out.
- The history sent to the LLM is limited to a maximum number of characters, counted back from the most recent. The limit is decided at implementation time and made a constant.

### 4. Writing to prompt sets

- The assistant writes to prompt sets without asking for confirmation (the user's decision).
- The write tools are as follows. No tool for deleting is built.

  | Tool | Description |
  |---|---|
  | `create_prompt_set` | Creates a set with a name and items |
  | `rename_prompt_set` | Renames a set |
  | `add_prompt_set_items` | Adds items |
  | `update_prompt_set_item` | Changes the label, text, or order of an item |

- Prompt sets have no version history (ADR-0009). So each time the assistant writes, the values before the change are kept in the message as the tool result.
- "Undo" on the result card restores the kept values. This is possible only if nobody has changed the target since (compared by `updated_at`). If it has changed, nothing is restored and the user is told so.
- "Undo" for a created set soft-deletes that set. This is an action by the user, not a tool of the assistant.
- What can be written is the same as what the user can write on screen (visibility in ADR-0025). The same domain functions as the prompt set API are used. The logic now in `api/prompt_sets.py` is moved to `domain/prompt_sets.py`.
- "Editing of prompt sets is not offered" in ADR-0023 is a rule about external agents. It stays as it is. The assistant works inside the screen the user is looking at, and it has "Undo". In this it differs from an external agent.

### 5. Read tools

| Tool | Description |
|---|---|
| `list_prompt_sets` | Names and items of the prompt sets visible to the user |
| `get_form_context` | The provider, model, and operation (Generate / Edit), prompt, parameters, input images, and group in the current generation form |
| `propose_prompt` | Shows a prompt card (section 2). Does not change the form (`update_form` in section 11 changes the form) |
| `get_capabilities` | Parameter definitions per provider and model (the same `capabilities()` as the form) |
| `get_run` | The state and outputs of a Run. The number of seconds to wait can be specified (section 9) |
| `view_assets` | Looks at the images of Assets (the same shrunk preview as in section 6), to check generation results |

- The browser sends the values for `get_form_context` with every message. The server does not hold the state of the form. After `update_form` (section 11) is called within the same message, the values are returned with the changes applied.
- How to write a prompt for each model (natural language or tags) is judged by the assistant from the provider and model in `get_form_context`. GAKEI does not hold rules per model.

### 6. Attaching images

- Only stock Assets visible to the user can be attached. There is a limit on the number per message, set as a constant (initially 4).
- What is sent to the LLM is a shrunk version of the preview, a derived image. It goes through `ensure_derived` (ADR-0036). Originals are not sent.
- If the model of the connection cannot read images, the LLM's error is shown as is. GAKEI does not determine whether a model can read images (the same treatment as the VLM in ADR-0024).

### 7. Calling the LLM

> Note 2026-11-06 (ADR-0063): the connection and model name became an optional override. Without an override, the external pair of the default targets is used.

- Add an "Assistant" page to the admin settings. The page type is "feature" in ADR-0031.
  - Enabled or disabled (disabled by default), the connection (chosen from the list in ADR-0032), the model name, the hourly limit on LLM requests, and the limits on generation (section 9).
  - `register_usage("assistant", ...)` shows "Assistant" on the connection's card.
- Tool calling and streaming are used with both Responses and Chat Completions. Which one is used depends on the API style of the connection.
- There is a limit on the number of tool calls per message (initially 40; section 9). When the limit is reached, the assistant stops there and tells the user.
- The hourly limit counts LLM requests per user. It is counted in the process and goes back to 0 on restart (same as ADR-0024 section 8). When the limit is reached, the request is refused without waiting.
- The system prompt is kept in the code. It is not a user-facing string, so it is not placed in the locale JSON. It instructs the model to answer in the language of the user's screen.
- With `FAKE_PROVIDER=1`, a dummy engine returns fixed responses and tool calls. Automated tests do not call the real API.

### 8. API

| Method and path | Description |
|---|---|
| `GET /api/assistant/conversations` | List of the user's conversations |
| `POST /api/assistant/conversations` | Create a conversation |
| `GET /api/assistant/conversations/{id}` | A conversation and its messages |
| `PATCH /api/assistant/conversations/{id}` | Rename |
| `DELETE /api/assistant/conversations/{id}` | Soft delete |
| `POST /api/assistant/conversations/{id}/messages` | Send a message. The response is returned as `text/event-stream` |
| `POST /api/assistant/undo/{message_id}` | Undo a write (section 4) |
| `GET` / `PATCH /api/settings/assistant` | Admin settings (updating is `require_admin`) |

- Sending a message is a POST, so the browser reads the response with `fetch`, not `EventSource`.
- If the user disconnects partway, the LLM call is stopped too. The response up to that point is saved.

### 9. Generation

- The generation tools are as follows. Internally they call `create_runs` in `domain/run_create.py`, as MCP does (ADR-0023). Validation, cost estimates, and queuing are the same as for Runs from the screen.

  | Tool | Description |
  |---|---|
  | `generate_image` | Creates a Generate / Edit Run. Takes the provider, model, parameters, prompt, input Asset IDs (primary parent and references), mask Asset ID, number of images, and group ID. Once the Run is registered, it returns the `run_id` immediately |
  | `cancel_run` | Cancels a Run that the assistant created and that has not finished |

- Items that are not specified use the current form values received through `get_form_context`. If the user says "with the current settings", the assistant can generate right away.
- For work where it looks at a result and makes the next one (such as a three-view drawing, one image at a time), the assistant calls tools in this order: `generate_image`, `get_run` (wait until it finishes), `view_assets` (check how it came out), then the next `generate_image`. If the previous output is used as the next input, this also remains in the lineage (ADR-0003) as is.
- The user is not asked for confirmation before generating (the same as writing to prompt sets).
- **Records:** Runs created by the assistant have `run.origin = 'assistant'`, and `created_by_user_id` is the user of the conversation. The run details show "Origin: Assistant". Which conversation a Run came from is kept in the tool results of the conversation (it is not added to the columns of the Run).
- **Safeguards:** what can be generated is not narrowed. However, to stop a runaway, the following two limits are set. Both can be changed in the admin settings.
  - The number of Runs one message can create (default 20).
  - The number of Runs the assistant can create per hour (per user; default 60). As with the MCP limit (ADR-0023 section 5), the number of Runs created is counted in the DB.
  - When a limit is exceeded, no Run is created, and it is returned to the assistant as a tool error. The assistant tells the user.
- The limit on tool calls per message (section 7) is raised to 40 so that generation work fits. One `get_run` call waits up to 25 seconds, and the assistant calls it repeatedly to wait longer.
- Pressing the stop button (section 2) stops the LLM call. Of the Runs created by that message, those still `queued` are canceled. Those `running` are left to finish.
- Cost: the result of `generate_image` includes the estimated cost (from the existing pricing). The assistant tells the user the number of images created and the estimate.

### 10. Finding images in the stock

- This answers requests such as "find images of the sea in the evening", "collect images similar to this one", and "the ones in this group with a cat in them". It only reads, so it adds no writes and no charges.
- The tools are as follows. Internally they call the same domain functions as the MCP tools of the same names (ADR-0023 section 7, ADR-0033). The code that assembles a search, now in MCP's `server.py`, is moved to the domain so that both can use it.

  | Tool | Description |
  |---|---|
  | `search_assets` | Searches the stock. `keyword` (strings in prompts, titles, and tags) and `semantic` (closest in meaning, by image embeddings). Can be filtered by kind, group, and tag. Up to 50 results |
  | `find_similar_assets` | Returns images similar to a given image, closest first |
  | `get_asset` | Information about one image: title, tags, the prompt and model used to generate it, and the primary parent |
  | `list_groups` | List of the groups visible to the user |
  | `list_tags` | Tags on the user's images and their counts. Can be filtered by prefix |
  | `show_assets` | Shows found images on a card. Does not write anything |

- The visible scope is the same as REST (ADR-0025).
- When embeddings are disabled, `semantic` and `find_similar_assets` return a tool error. The assistant switches to `keyword` or tells the user.
- Search results do not include image contents. They contain only text such as IDs, titles, tags, and scores. When the assistant wants to check the contents, it looks at them with `view_assets` (section 6). The intended flow is to look at the candidates, narrow them down, and finally show them with `show_assets`.
- **Screen:** `show_assets` becomes a card with a grid of thumbnails. As with the Run card, choosing a thumbnail shows it in the result area of the studio (`?asset=`), and dragging one lets it be used as an input in the generation form. The card has "Attach all", which adds the images to the attachments of the next message (section 6, up to 4). Images are attached up to the limit, and the user is told about any that did not fit.
- Results of `search_assets` and `find_similar_assets` are shown as a collapsed line, like other tools. Only `show_assets` becomes a card, so that the panel is not filled with lists of candidates.
- When the assistant uses a found image as an input for generation, it passes the Asset ID to `generate_image`, as before (section 9).

### 11. Writing to the generation form

- The assistant can change the values in the generation form in the browser (the user's decision). It does not ask for confirmation.
- There is one tool, `update_form`. It changes only the items that are specified.

  | Item | Description |
  |---|---|
  | `provider`, `model` | Provider and model |
  | `operation` | Generate / Edit |
  | `prompt` | Prompt (replaced) |
  | `params` | Parameters. Only the specified keys are changed, and a key with `null` goes back to its default |
  | `inputs` | Input images (Asset IDs and roles). Replaced when specified. `[]` empties them |
  | `asset_group_id` | The group for the outputs. `null` sets it to none |

- **It writes only to the form in the browser.** The server only validates the values and puts them in the tool result; it does not save the form values. The browser applies to the form only results that arrive while it is receiving the response to that message (`requestFormLoad`). Reopening a conversation does not apply old writes again.
- **Validation:** check that the provider and model can be used now, that the parameter keys exist in that model's `capabilities()`, and that the input images are visible to the user. Detailed validation of value ranges is left to the form (and to generation time). If any item fails, it becomes a tool error and nothing is changed.
- **Screen:** each write shows a "Form changed" card with the values before and after for the items that changed. "Undo" on the card restores the form values from just before the write. The browser takes the previous values just before applying the change and holds them only while the page is open (they are not saved in the conversation, because form values are neither provenance nor server state).
- If the assistant writes while the user is outside the studio, the values go into the form the next time the studio is opened (same as the current `requestFormLoad`).
- In "items that are not specified use the form values" for `generate_image` (section 9), the form values are those after the changes made by `update_form`.

### 12. Reading generation results

- With every message, the browser sends the Asset ID of the image shown in the result area of the studio (`result_asset_id`), together with the state of the form (section 5). It is not sent when there is no image in the result area or the studio is not open. The server does not save this value either.
- Add the tool `view_result`. One call returns the following two things.
  - Text information: the same content as `get_asset` (section 10). Title, tags (including automatic tags), the prompt, model, and parameters used to generate the image, and the primary parent.
  - Image: the same shrunk preview as `view_assets` (section 6). With `include_image = false`, it is not sent and only the text information is returned.
- If `asset_id` is omitted, it looks at the image of `result_asset_id`. If given, other images visible to the user can be looked at the same way (the visible scope is ADR-0025). When there is no image in the result area and no `asset_id`, it returns a tool error.
- When the user asks to fix a result ("the face is distorted", "make it brighter", and so on), the assistant first uses `view_result` to compare the resulting image with the original prompt. Then it writes an Edit prompt that covers only what is to be fixed. If the user wants, it puts that result into the input images with `update_form` (section 11). This procedure is written in the system prompt.
- If the model of the connection cannot read images, the LLM's error is shown as is, as in section 6. After that, the assistant can work from the tags and prompt with `include_image = false`.
- **Referring to history (user's instruction on the same day):** make it possible to refer to multiple images from the history, to answer requests such as "the result before last" or "compare those two from just now".
  - Add the tool `list_recent_results`. It returns the Runs visible to the user, newest first (whatever their origin: screen, assistant, or MCP). For each, it returns the Run ID, creation time, status, operation, model, prompt (long ones are cut), output Asset IDs (in order), and input Asset IDs. The default is 10 and the maximum is 50. Unfinished and failed Runs are included and can be told apart by status. It can be filtered by group (Runs that chose the group as the destination of their outputs, and Runs whose outputs are in the group now). The list is based on the same domain function as the Run lists in REST and MCP, and the visible scope is the same (ADR-0025).
  - "How many back" is counted in Runs (a Run that produced several images in one generation counts as one). The result of `view_result` shows which Run the image in the result area came from, so the assistant may count from there. When it is ambiguous, it shows the candidates and checks with the user.
  - `view_result` can look at multiple images at once with `asset_ids` (up to 4, the same as attachments). To compare, the assistant looks at them side by side.
  - The list does not include image contents (same as section 10). `view_result` or `view_assets` is used to look at them.

### 13. Organizing the stock

- This answers requests such as "tag the unsorted images and put them into groups", "add the tag 'background' to the selected images", and "put these similar images together in a new group".
- As with prompt sets (section 4), it writes directly without asking for confirmation, and comes with "Undo" (the user's decision). No tool for deleting is built. Removing images from a group and removing tags do not delete images or groups, so they are included.
- **Write tools:** internally they call the same domain functions as REST (`domain/annotations.py`, `domain/asset_groups.py`). What can be seen and what can be written are also the same as on screen (ADR-0025).

  | Tool | Description |
  |---|---|
  | `add_tags` | Adds multiple tags to multiple images |
  | `remove_tags` | Removes multiple tags from multiple images |
  | `set_title` | Changes the title of one image. It can also be emptied |
  | `create_group` | Creates a group. If images are passed, they are put in it |
  | `rename_group` | Renames a group |
  | `move_to_group` | Puts multiple images into a group. An image belongs to one group only, so it moves out of any other group (ADR-0022 section 3) |
  | `remove_from_group` | Removes multiple images from their group |

- **Treated the same as human edits (the user's decision):** tags and titles are written with the same functions as when a person edits them on screen. Added tags get `source = user`, removed tags get `removed = True`, and titles get `title_source = user`, so automatic suggestions that run again (ADR-0024 section 2) do not overwrite them. There is no mark that the assistant wrote them (same as prompt sets in section 4; the history stays in the conversation).
- **Amount per call:** one tool call handles up to 200 images, set as a constant. There is no charge, so there is no limit per message or per hour. The limit on the number of tool calls (section 7) still applies.
- **Undo:** each write keeps the state before the change, for each target image, in the tool result.
  - For tags, the state before the change is kept for each changed (image, tag) row (no row, `auto` and its score, `user`, or `removed`), and it is restored exactly. If an automatic tag is removed and then restored, it goes back to being an automatic tag.
  - For titles, the previous title and `title_source` are kept.
  - For groups, the previous membership of each image (none, or the original group) is kept. Undoing a created group puts its members back and then soft-deletes the group. A rename goes back to the previous name.
  - Only images that nobody has changed since are restored. For each image, the state right after the write is compared with the current state. Images that have changed are not restored, and the numbers of images restored and not restored are shown (sets in section 4 are compared as a whole, but for organizing, which writes many images together, being able to restore only some of them is more useful).
- **Selection in the stock (the user's decision):** with every message, the browser sends the IDs of the images selected in the selection mode of the stock (`selected_asset_ids`, up to 200) together with the state of the form (section 5). If nothing is selected, it does not send them. The server does not save them. They go into the result of `get_form_context`, which is how the assistant knows what "the selected images" are.
- **Group suggestions (the user's decision):** add the read tool `suggest_groups`. It calls the same domain function as `GET /api/asset-groups/suggestions` in ADR-0056 and returns, for each suggestion, the image IDs, the count, characteristic tags, and the overlap with existing groups. It saves nothing. The assistant looks at the suggestions and sorts images with `create_group` and `move_to_group`. When embeddings are disabled, it returns a tool error.
- **Screen:** each write shows a card with the result. The card has the operation (added tags, put into a group, and so on), the number of target images and some of their thumbnails, and "Undo". As on the `show_assets` card (section 10), choosing a thumbnail shows it in the result area of the studio. After a write, the stock and the list of groups are reloaded.
- **System prompt:** it says that when the target is ambiguous (for example, what "unsorted images" refers to), the assistant should show the target and the count and check before writing. It also says to match tag names to existing tags (`list_tags`).

### 14. Information sent to the LLM

#### 14.1 Permission before sending images (the user's decision)

- This applies when the assistant looks at images with a tool (`view_assets`, and `view_result` with `include_image` true). For images the user attached (section 6), attaching them is taken as permission and the user is not asked.
- When a tool is about to read images, the processing of that message pauses and a permission card is shown. The card has thumbnails of the images to be sent, the name of the connection they would go to, and "Allow once", "Always allow", and "Don't allow".
  - **Allow once:** sends only the images of that call.
  - **Always allow:** saved in the per-user settings (`user_preference` in ADR-0049 section 6, key `assistant.image_send`, value `always`), and from then on images are sent without asking. It can be set back to "ask every time" on the user settings screen.
  - **Don't allow:** the images are not sent, and the tool result becomes "the user declined to send the images". The assistant continues with text information only.
- How it waits: the SSE response is kept open while waiting. The server sends an event asking for permission (request ID, Asset IDs, connection name), and the browser answers with `POST /api/assistant/permissions/{request_id}` (`once` / `always` / `deny`). No answer for 10 minutes, pressing the stop button, and a lost connection are all treated the same as "Don't allow". Waiting requests are held in the process and disappear on restart.
- The answer is kept in the tool message. When the conversation is reopened, the card shows the answer (without the buttons).

#### 14.2 Finding images starts with the search tools (the user's decision)

- To find images, first narrow down with the text information from `search_assets`, `find_similar_assets`, and `list_group_assets` (14.4). `view_assets` is used only when text cannot settle it, and only on the few images that remain. This is written in the system prompt and the tool descriptions.
- **Search methods (the user's decision on the same day):** add `hybrid` to the `mode` of `search_assets`, which combines `keyword` (text) and `semantic` (image embeddings) into one ranking. They are combined with Reciprocal Rank Fusion (adding `1/(k+rank)` from each ranking; `k` is a constant, initially 60). All three methods can be chosen in the tool. The default is `hybrid` when embeddings are available and `keyword` when they are not, and the result says so. If `semantic` is specified explicitly and embeddings are not available, it is a tool error, as before. The filters (kind, group, tag), the visible scope, the restriction in 14.3, and the cut-off by count and `offset` in 14.4 are the same for all three methods.

#### 14.3 Images rated X or above (the user's decision)

- When the `locality` (ADR-0051 section 3) of the assistant's connection is `external`, only the ID, kind, rating, and group are sent to the LLM for images rated `x`, `xx`, or `xxx` (ADR-0049; a rating chosen by a person takes priority). The title, tags, prompt, parameters, and image are not sent, and `withheld: true` is added.
- This applies to the results of all tools: search, similar images, `get_asset`, `view_result`, prompts in `list_recent_results`, `list_group_assets`, `show_assets`, results of organizing, and characteristic tags in `suggest_groups`. `view_assets` and `view_result` do not send the images (and do not ask for permission). The result says only "not sent to an external connection". It also applies to the user's attachments, and the screen shows that they were not sent.
- The counts in `list_tags` and the characteristic tags in `suggest_groups` are made without counting images rated X or above.
- Images without a rating are not covered (because their level is unknown). If content rating is not in use, this restriction has no effect. This is written in `docs/assistant.md`.
- The write tools work with IDs, so images rated X or above can also be organized without looking at their contents.
- When the connection is `local`, this restriction does not apply. The other rules (the permission in 14.1, and `ai.before_send` for Mods) still apply as they are.
- This is the first time `locality` changes the behavior of GAKEI. This exception is added to "GAKEI does not change its behavior based on this value" in ADR-0051 section 3.

#### 14.4 Size of tool results

- **Cut off by count:** tools that return a list (`search_assets`, `find_similar_assets`, `list_recent_results`, `list_tags`, `list_group_assets`) stop at the number of items that fits within the character limit for results (`TOOL_RESULT_MAX_CHARS`). They do not cut in the middle of the JSON. The result includes `returned`, `total` if known, and `next_offset` if there is more, and the rest can be read with `offset`. The final truncation by characters remains, but in that case `truncated: true` is always added.
- **Shorten each item:** an item in a list has the ID, kind, title, tag names (those added by people first, up to 12), rating, and group name. The width, height, creation time, and source of the tags are returned only by `get_asset`.
- **Add `list_group_assets`:** it returns all images in a group in the short form above (the rest is read with `offset`). It is used to organize the contents of a group together.
- **Do not send values meant for the screen:** `preview` in the results of organizing (focal point, rating), and `cover_asset_id`, `position`, and the dates in `list_groups`, are saved for the cards but not sent to the LLM.

#### 14.5 Old tool results in the history

- Even within the current message, tool results older than the most recent 3 that exceed 2,000 characters are shortened before sending. The list of image IDs and the counts are kept (they are used in later writes), and titles, tags, and so on are dropped. The saved results do not change.

#### 14.6 Checking counts

- The system prompt says: if there is a `next_offset`, read everything that remains before writing. If the number of targets and the number written differ, tell the user, with the reason.

## Options Considered

### How to write

| Option | Assessment |
|---|---|
| A. Write directly, keep the previous values, and offer "Undo" (chosen) | The user's decision. Less effort. Keeping the previous values makes up for having no version history |
| B. Show a proposal and let the user apply it | Prevents mistakes. However, it adds steps and interrupts the conversation |
| C. Add version history to prompt sets | Easy to restore. However, it amounts to the "version control" that ADR-0009 decided not to build |

### Where to store conversations

| Option | Assessment |
|---|---|
| A. The DB on the server (chosen) | Conversations can continue across devices. The previous values needed for "Undo" can also be kept here |
| B. localStorage in the browser | Small to build. However, it does not work across devices, and what "Undo" needs would exist only in the browser |

### How to implement the tools

| Option | Assessment |
|---|---|
| A. Call domain functions directly (chosen) | The same approach as MCP (ADR-0023). Does not go through REST |
| B. Share the MCP tools | One definition is enough. However, MCP has no editing of prompt sets, and there is no plan to add it |

### How to handle generation

| Option | Assessment |
|---|---|
| A. Let it generate, with limits per message and per hour as safeguards (chosen) | The user's decision. Repetitive work can be handed over. Runaways are contained by the limits and the stop button |
| B. Do not let it generate; only put prompts from the card into the form | No worry about charges. However, "make 5 images" and "make them one at a time" cannot be handed over |
| C. Ask the user for confirmation before every generation | Safe. However, when making images one at a time, the confirmations keep coming and there is less point in handing the work over |

## Consequences

- Add "generation assistant" to the goals in ADR-0001.
- Three features now use LLM connections (ADR-0032): automatic titles and tags, embeddings, and the assistant.
- Calls with tool calling and streaming are newly built. They are kept separate from the engine for automatic titles and tags. However, resolving the connection and the client cache are shared.
- The logic of prompt sets moves to `domain/prompt_sets.py`. The behavior of REST does not change.
- `assistant` is added to the values of `run.origin` (ADR-0023 section 5). The history and run details show the origin accordingly.
- Prompt sets written by the assistant carry no mark that the assistant wrote them. The history stays in the conversation.
- When tools are added at a later stage, a section is added to this ADR.
- Tags and titles added by the assistant cannot be told apart from human edits. Automatic suggestions that run again do not revert them, so mistakes are fixed with "Undo" or by a person editing them.

## Action Items

1. Add to the goals in ADR-0001, and add this ADR to the list in the README.
2. Backend: extraction to `domain/prompt_sets.py`, the two tables and the migration, the assistant settings, the engine (Responses / Chat, tool calling, streaming, Fake), the tools (including generation and `run.origin = 'assistant'`), the API, and tests.
3. Frontend: the assistant panel, the list of conversations, showing streamed responses, prompt cards, results of writes and "Undo", Run cards, showing the origin "Assistant", attaching images, the admin settings page, `npm run gen:api`, and locales.
4. Write `docs/assistant.md`.
5. Write in Issue #8 what this ADR covered and what remains.
6. Finding images in the stock (section 10): moving the assembly of searches to the domain, the tools, the `show_assets` card, and the addition to `docs/assistant.md`.
7. Writing to the generation form (section 11): `update_form` and its validation, reflecting it in `get_form_context`, applying it to the form (`requestFormLoad`), the "Form changed" card and "Undo", and the addition to `docs/assistant.md`.
8. Reading generation results (section 12): sending `result_asset_id`, `view_result` (multiple images), `list_recent_results`, the procedure in the system prompt, and the addition to `docs/assistant.md`.
9. Organizing the stock (section 13): the write tools and the record of previous values, "Undo" per image, sending `selected_asset_ids`, `suggest_groups`, the card for results of organizing, the system prompt, and the addition to `docs/assistant.md`.
10. Information sent to the LLM (section 14): permission for images (the event, `POST /api/assistant/permissions/{request_id}`, `assistant.image_send`, the card, user settings), the restriction on X and above, cutting off results by count and `offset`, `list_group_assets`, leaving out values meant for the screen, shortening old results, the system prompt, `docs/assistant.md`, and the addition to ADR-0051 section 3.
