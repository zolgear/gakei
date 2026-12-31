# Generation assistant

English | [日本語](assistant.ja.md)

Open the assistant window with the button at the bottom of the icon rail on the right, or with Alt+A (Option+A on a Mac), and ask for what you need in a chat (ADR-0048). The window opens on top of any screen, and you can move and resize it. Press the button again to close it.

- Write, fix, or translate prompts. A prompt it writes is shown on a card, and you put it into the form with the "Add to form", "Replace form", or "Copy" button.
- Read, create, and edit prompt sets.
- Look at stock images you attach, and write a prompt from them.
- Run generations and edits, look at the results, and make the next ones. For example, "3 images with different moods" or "a three-view drawing, one image at a time starting from the front".
- Find images in the stock and show them on a card.
- Change the values in the generation form (model, prompt, parameters, input images, group).
- Read the result shown in the result area of the studio, from the image, its tags, and its original prompt, and write an Edit prompt to fix it.
- Add tags and titles to stock images, and sort them into groups.

It is disabled by default. Enable it in "Assistant" in the admin settings (`/settings/assistant`).

## Settings

Set the following in "Assistant" in the admin settings. Changes do not take effect until you press "Save" at the top of the page (ADR-0031).

| Setting | What it does | Default |
|---|---|---|
| Enable the assistant | Shows the panel and accepts messages | Disabled |
| Connection | Choose from the connections registered in "LLM connections" (`/settings/llm-connections`). "Default target" uses the connection and model set for external images on that page (ADR-0063) | Default target |
| Model name | The model name, when you choose a connection. The model must support tool calling. To attach images, use a model that also accepts image input | - |
| LLM requests (per hour) | Number of requests to the LLM, per user | 200 |
| Runs per message | Number of runs that one message can create | 20 |
| Runs per hour | Number of runs the assistant can create, per user. 0 stops generation | 60 |

- The assistant can call tools up to 40 times for one message.
- The hourly limit on LLM requests is counted inside the process, so it goes back to 0 on restart. The run limits count, in the database, the runs whose origin is the assistant.
- When a limit is reached, the assistant tells you so and does not create the run.

### API style of the connection

Choose the API style of a connection (Responses / Chat Completions) in "LLM connections".

- **For OpenAI itself, use Responses.** With Chat Completions, OpenAI's reasoning models (gpt-5.6, the GPT-6 family, and so on) can use tools only when reasoning is turned off (`reasoning_effort: "none"`). If you choose Chat Completions, GAKEI turns reasoning off and resends the request when it gets this refusal. The quality of the answers may drop as a result.
- **For a local LLM (vLLM, llama.cpp, Ollama, and so on), use Chat Completions.** Tool calling with Qwen3 and similar models works on `/v1/chat/completions` of these servers. Enable tool calling on the server side (specify a tool call parser on vLLM, or `--jinja` on llama.cpp).

## What is sent

**The assistant sends the contents of the conversation to the connection you chose.** It sends the following.

- The conversation history (trimmed from the oldest)
- The current values of the generation form (provider, model, operation, prompt, parameters, input image IDs), the IDs of the images shown in the result area of the studio, and the IDs of the images selected in the stock
- Images you attached, and images the assistant looked at (a JPEG of the preview shrunk to 1024px on the long side; originals are not sent)
- Names and contents of prompt sets (when the assistant read them)
- Results of searching the stock (text such as image IDs, titles, tags, and the prompt and model used to generate them; when the assistant searched)

### Permission before images are sent

When the assistant tries to look at images with a tool ("Look at images" or "Look at the result"), a permission card appears before anything is sent. The card shows thumbnails of the images to be sent and the name of the connection they would go to.

- **Allow once:** Sends only the images for that call. You are asked again the next time.
- **Always allow:** Sends images without asking from then on. To be asked again, turn "Ask before sending images to the LLM" back on, under "Assistant" in "Display" in the user settings.
- **Don't allow:** Does not send the images. The assistant continues with text information only (title, tags, prompt, and so on).

If you do not answer within 10 minutes, press the stop button, or lose the connection, it counts as "Don't allow". Your answer is kept in the conversation and appears on the card when you reopen it. For images you attach yourself, attaching them counts as permission, so you are not asked.

### Images rated X or higher

When the assistant's connection is **External** ("Connection type" in the LLM connection settings; ADR-0051), only the ID, kind, level, and group are sent for images rated X, XX, or XXX. Titles, tags, prompts, parameters, and the images themselves are not sent. A level chosen by a person takes priority.

- This applies to everything: search, similar images, image details, results, prompts in the history, images in a group, cards of images found, and the results of organizing. The counts in the tag list and the characteristic tags in group suggestions are made without counting images rated X or higher.
- The tools that look at images do not send images rated X or higher, and do not ask for permission for them. Attached images rated X or higher are not sent either, and the attachment in the message is marked "Not sent".
- Organizing tags and groups works on image IDs, so images rated X or higher can also be organized without sending their contents.
- If the connection is **Local**, this filter does not apply (the permission card and the check by Mods before sending still do).
- **If you do not use content rating, this filter has no effect.** The level of an unrated image is unknown, so it is not covered (`docs/content-rating.md`).

### Size of results

Up to 20,000 characters of a tool result are sent per call. Tools that return lists (search, similar images, history, tag list, images in a group) stop at the number of items that fits, and return the number of items returned, the total (when known), and the position to continue from (`next_offset`). The assistant reads the rest with `offset`. It is instructed to read everything before writing, and to tell you why if the number of images written differs from the number of targets.

- Each item in a list has only the ID, kind, title, tags (up to 12, those added by a person first), level, and group name. Only "Read image details" returns the width, height, creation time, and where tags came from.
- Values used only by cards on the screen, such as the focal point of thumbnails and the cover and order of groups, are not sent.
- Within a conversation, tool results older than the latest 3 that exceed 2,000 characters are shortened to image IDs and counts when sent (the stored results stay as they are).

## Writing and undoing

- The assistant creates and edits prompt sets without asking for confirmation. It does not delete them (for organizing the stock, see "Organizing the stock").
- A card appears each time it writes. "Undo" on the card restores the state before the change. Undoing the creation of a set deletes that set.
- If the same set or item was changed afterwards, on the screen or in another conversation, it cannot be undone.

## Generation

- The assistant runs generations and edits without asking for confirmation. **Generation is billed as image API usage.**
- For anything you do not specify, it uses the current values of the generation form. If you ask it to use "the current settings", it generates with the form exactly as set.
- For runs created by the assistant, the user who ran them is the owner of the conversation, and the origin is "Assistant". The history and the run details show "Assistant".
- The runs it created are listed as cards in the panel. Select a thumbnail to show it in the result area of the studio.
- Press "Stop" to stop the assistant. Of the runs created by that message, those still waiting are canceled. Runs in progress continue to the end.

## Changing the generation form

If you ask for something like "use a cheaper model", "use this image as input", or "make it portrait", the assistant changes the values in the generation form (ADR-0048, section 11).

- It can change the provider and model, the prompt (replaced), parameters (only the ones you asked for; it can also reset them to the default), the input images (replaced; can also be emptied), and the group that outputs go into. It does not change anything you did not ask for.
- The values go into the form without confirmation. **Only the form in the browser is changed.** The server does not store the form values.
- A "Form changed" card appears for each change. It shows the before and after of what changed (thumbnails for input images; long prompts are shortened).
- "Undo" on the card restores the form to its values just before the change. This also reverts any changes made after it.
- The previous values are kept only while the page is open. After you reload the page or reopen the conversation, the card shows only the new values and has no "Undo". Reopening a conversation does not apply old changes to the form again.
- If the change is made while you are on a screen other than the studio, it goes into the form the next time you open the studio.
- When the assistant generates, it uses the changed form values for anything you do not specify.
- If you name a provider or model that cannot be used, a parameter the model does not have, or an image or group you cannot see, nothing is changed and the assistant tells you so. Detailed checks of value ranges are done by the form and at generation. Parameters that no longer apply after a model change go back to not set.

## Fixing a result

When a result is not quite right, leave it in the result area of the studio and ask for something like "the face is distorted", "make it brighter", or "write a prompt to fix it" (ADR-0048, section 12).

- Each time you send a message, the browser sends the IDs of the images shown in the result area. It sends none when the result area is empty, while a run is in progress, or when you are on a screen other than the studio. They are not stored on the server.
- With the tool `view_result` (shown in the panel as "Look at the result"), the assistant reads that image (a shrunken preview), its title, its tags (including automatic ones), the prompt, model, and parameters used to generate it, and its primary parent. You can also point it to other images (it can see the same images as you can on the screen).
- It then shows, on a prompt card, an Edit prompt that says only what to fix (and what to keep). If you ask, it sets the result as the input image and puts the prompt into the form ("Changing the generation form").
- If there is no image in the result area, the assistant tells you so.
- If the connection's model cannot read images, the connection's error is shown as is. You can then ask the assistant to work from the tags and prompt alone, without sending the image.

### Referring to earlier results

You can also refer to earlier results that are not in the result area, as in "the result before last", "the previous one was better", or "compare the last 2 images".

- With the tool `list_recent_results` (shown in the panel as "Look at the history"), the assistant looks through your runs, newest first (10 by default, up to 50; it can also filter by group). This includes runs created from the screen, by the assistant, or through MCP. It can see the same runs as you can on the history screen. It reads only text (date and time, status, model, prompt, and the IDs of output and input images), not images.
- Once it knows which ones you mean, it looks at up to 4 images at a time with `view_result` and compares them side by side.
- "How many back" is counted in runs. A run that produced several images counts as one. The run of the image in the result area may be used as the starting point. Runs the assistant created itself are also counted. When it is unclear which one you mean, the assistant shows the candidates on a card and asks.

## Searching the stock

You can ask for something like "find images of the sea at dusk", "collect images similar to this one", or "the ones in this group that have a cat in them". This is read-only: it does not change the stock and has no generation cost.

- The assistant first searches using the text information from the search tool. There are 3 search methods.
  - **hybrid (default):** Combines text search with a search for images close in meaning, based on image embeddings (`docs/embeddings.md`), into a single ranking (Reciprocal Rank Fusion, which adds `1/(60+rank)` for each ranking). Each result says how it matched (text, meaning, or both).
  - **keyword:** Searches the text of prompts, titles, and tags (newest first). Used when the exact words are known.
  - **semantic:** Uses image embeddings to find images whose appearance is close to the description.
- It can filter by group, tag, and kind of image. One call returns up to 50 images, and the rest are read with `offset` (up to the first 500 when searching by words). "Read a group's images" can read all the images in a group.
- Only when the text is not enough to decide does it look at a small number of narrowed-down images (shrunken previews are sent to the connection, and you are asked for permission first). It shows only the matching ones on a card.
- It can see the same images as you can on the screen (ADR-0025). If sign-in is enabled, other people's images do not appear.
- **When embeddings are disabled** ("Embeddings" in the admin settings is off, or there is no usable model), it cannot search by meaning or find similar images. The default hybrid falls back to text search and says so in the result. With semantic, or when looking for similar images, the call fails, and the assistant either switches to text search or tells you so.
- Calls made while searching appear as collapsed rows, like other tools. Only the images the assistant shows with "Show images" become a card.

On the card of images found, you can do the following.

- Select a thumbnail to show it in the result area of the studio.
- Drag a thumbnail onto the input image area of the generation form to use it as input.
- "Attach all" attaches the images on the card to your next message. You can attach up to 4. Images that do not fit and images already attached are left out (the card says so).
- Ask the assistant to use the images it found as input, and it uses them directly for a generation or edit.

## Organizing the stock

You can ask for something like "add the tag 'background' to the selected images", "sort the ungrouped images into groups", or "put these similar images into a new group" (ADR-0048, section 13).

- What it can do: add and remove tags, change titles (or clear them), create and rename groups, and put images into groups or take them out. It does not delete images or groups.
- An image belongs to only one group, so putting it into a group takes it out of its previous one (ADR-0022).
- One operation can handle up to 200 images. If there are more, the assistant splits them into several operations.
- It can see and change the same things as you can on the screen (ADR-0025). If sign-in is enabled, other people's images and groups cannot be changed.
- It writes without asking for confirmation. However, when the target is unclear (for example, when it cannot tell what "ungrouped images" refers to), it shows you the target and the number of images and asks before writing. For tag names, it follows the tags that already exist.
- **Its changes are treated the same as edits by a person.** Tags and titles added by the assistant cannot be told apart from those a person added on the screen, and running automatic titles and tags again (`docs/auto-tags.md`) does not overwrite them. Tags it removed are not added back either. Correct mistakes with "Undo" or by editing on the screen.

### Selected images

If you select images with "Select" in the stock before you ask, the assistant understands "the selected images" to mean those. Each time you send a message, the browser sends the IDs of the selected images (up to 200). If none are selected, it sends none. They are not stored on the server.

### Results of organizing and undoing

- A result card appears each time the assistant writes. It shows the operation, the tag or group name, the number of images, and some of the thumbnails (up to 12). Select a thumbnail to show it in the result area of the studio.
- After writing, the stock and group lists and the tags and titles of images are reloaded.
- "Undo" on the card restores each image to its state before the change.
  - Tags: a tag that was not there is removed, a tag that had been added automatically becomes an automatic tag again (with its confidence), and a tag that a person had removed goes back to removed.
  - Title: the original title and its source (automatic or a person) are restored.
  - Group: the image goes back to its original group (or "Ungrouped"). Undoing the creation of a group puts the images back first and then deletes the group. If other images were added to it in the meantime, the group is kept.
- Only images that have not changed since the write are restored. Images changed on the screen or in another conversation are left alone, and the card shows how many were restored and how many were not. If all of them have changed, it cannot be undone.

### Group suggestions

The assistant can read group suggestions (ADR-0056; the same as "Group suggestions" under "⋯" in the stock) and use them as a plan for sorting. Looking at suggestions saves nothing. They are not available when image embeddings are disabled, and the assistant tells you so.

### Dummy engine for testing

With the dummy engine used by `FAKE_PROVIDER=1`, writing `/tool <tool name> {arguments as JSON}` on a line of your message calls that tool. For example, `/tool add_tags {"asset_ids": ["<image ID>"], "tags": ["sea"]}` or `/tool suggest_groups {}`.

## Conversations

- Conversations are stored on the server. If sign-in is enabled, you can see only your own conversations (ADR-0025).
- You can switch, rename, and delete conversations at the top of the panel.
- Send with Ctrl+Enter (Cmd+Enter on macOS). Enter starts a new line.
