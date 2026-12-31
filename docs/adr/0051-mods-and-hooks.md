# ADR-0051: Mods and hooks (connecting external systems and local processing on import, before sending to an AI, and after generation)

**Status:** Accepted
**Date:** 2026-10-16

On 2026-10-16 the user gave the following instructions.

- Build Mods (extensions) for GAKEI. They should be able to handle hooks such as one after the preprocessing of stock and input images, and one after generation.
- There are three purposes.
  - Work with systems, for example in companies, that check and record content before it is used in AI processing.
  - Work with services that check for similar images or judge infringement after generation.
  - Save images locally and automatically.

On the same day the user chose the following three points.

- Form of a Mod: define the input and output once, as a versioned JSON contract, and accept it through both HTTP (webhooks) and Python Mods.
- Checks before sending to an AI: apply them to everything that is sent outside, not only image generation.
- Effect of a hook: allow or deny, and recording verdicts, and no more. Hooks do not rewrite prompts or images.

Additional instruction on the same day: for some things, such as ComfyUI workflows, GAKEI cannot determine automatically whether processing is local. Make it possible to set local or cloud per connected provider and per workflow, so that Mods can use it in their decisions ("Connection type" in section 3).

Additional instruction on the same day: an image that receives a `deny` verdict is not stored. Its records and its lineage node may remain ("Not keeping the image" in section 4).

The user approved this ADR on the same day.

## Context

- Organizations may want an internal system to inspect and record what is about to be sent (the prompt, the input images, the destination) before it goes to a generative AI. This is used to check for information leaving the organization, to keep a usage ledger, to check for forbidden words, and so on.
- They may want to pass generated images through a service that judges similarity to existing works or infringement of rights, and keep the result together with the image.
- They may want to write generated images automatically to a set folder (a shared file server, a synced folder).
- Today GAKEI sends data to external AIs in the following places. If any of them escapes inspection, the inspection loses its meaning.
  - Image generation (`ImageProvider.execute`: OpenAI, ComfyUI, SD WebUI)
  - The LLM and VLM for automatic titles and tags (ADR-0024)
  - The assistant's LLM (ADR-0048)
  - Remote embeddings (ADR-0033, ADR-0045)
- The processing after ingestion (automatic titles and tags, rating, embeddings, focal points) is queued from a single place, `domain/ingest_hooks.py`. Generation outputs, uploads, sketches, arrangements, MCP, and lineage imports all pass through it.
- ADR-0001 lists approval workflows, and node editors and workflow building, as non-goals. ADR-0003 says that the values sent to the API are stored as they are.

## Decision

### 1. Scope

GAKEI calls a Mod at set points (events), and the Mod does one of the following.

- **Check beforehand:** it is called just before something is sent to an external AI, and returns allow or deny.
- **Record verdicts:** it returns a verdict on an image or a Run (suspected similarity, a score, an external reference number, and so on). GAKEI records it and shows it on screen.
- **Local processing:** it receives a notification and does something on its own side (saving locally, writing to an external ledger, and so on). GAKEI only records the result.

What Mods are not allowed to do (not built in this ADR):

- Rewrite prompts, parameters, or images. This keeps the principle of recording the sent values as they are (ADR-0003).
- Wait for approval by a person (putting something "on hold" until someone decides). The ADR-0001 non-goal "approval workflows" does not change. A denial happens only when an external system answers automatically and immediately.
- Add screens, API routes, providers, or settings screens. For the settings of a Mod, GAKEI only shows the items written in the manifest (section 7) in a common form.
- Chain Mods together into a processing flow (the ADR-0001 non-goal "workflow building").
- Distribution and installation of Mods (fetching from a URL, a marketplace), and a sandbox for Python Mods.

### 2. Events

| Event | When | How it is called | What it can return |
|---|---|---|---|
| `asset.ingested` | After an Asset has been ingested and its preprocessing (checking the format and size, reading generation metadata) is done | Asynchronously (each subscription can choose synchronous instead) | Verdicts (on the Asset) |
| `ai.before_send` | Just before sending to an external AI (table below) | Synchronously (GAKEI waits) | Allow or deny |
| `run.finished` | After a Run becomes succeeded / failed / canceled | Asynchronously (each subscription can choose synchronous instead) | Verdicts (on the Run and its output Assets) |

- `asset.ingested` is called with the route by which the image came in (`source`: `upload`, `url`, `sketch`, `mask`, `composite`, `generated`, `import`, `mcp`). It is also called for generation outputs. So that the receiver can narrow down by route, the subscriptions in section 6 have filters.
- **Synchronous and asynchronous:** by default, `asset.ingested` and `run.finished` are sent after the original is saved and committed, without waiting. If a subscription chooses "Wait for verdict", GAKEI calls the Mod before writing the original to storage and waits for the response (the upload request or the completion of the Run is delayed by that much). If the response is `deny`, the original is never written to storage (section 4). The handling of failures and timeouts can be chosen, as for `ai.before_send` (section 6).
- The purposes (`purpose`) of `ai.before_send`, and the point at which each is called:

| `purpose` | When it is called | When denied |
|---|---|---|
| `image_run` | After the worker sets the Run to running, before `provider.execute` (for every provider, including local ComfyUI and SD WebUI) | The Run is set to failed. `error.code = hook_denied`, and the reason and the name of the Mod are recorded |
| `annotation` | Before calling an LLM or VLM for automatic titles and tags (including tag translation). Not called for the local WD Tagger (ONNX) | The automatic titles and tags of that Asset are set to failed, and the reason is recorded |
| `assistant` | Every time the assistant calls the LLM (including the round trips for tool calls) | That response is stopped, and the reason is shown in the chat |
| `embedding` | Before calling remote embeddings (images, text, prompts). Not called for local ONNX | That embedding is set to failed, and the reason is recorded |
| `workflow_analysis` | When "Suggest with assistant" is pressed on the screen for registering or editing a ComfyUI workflow (ADR-0052, section 6. Added 2026-10-17) | The suggestion is stopped, the reason is shown, and the rule-based reading stays as it is |
| `group_naming` | Before asking an LLM for name candidates on the group suggestions page (ADR-0056. Added 2026-10-24) | No candidates are shown. The suggestions page itself still works |

- Processing that calls an external AI is built to pass through one of the entry points in the table above (four at first; `workflow_analysis` was added in ADR-0052). When a new feature that calls an external AI is added, the ADR for that feature must require going through `ai.before_send`.
- "Test connection" in the admin settings (the round trip of a connection test) is not covered, because it sends only a fixed test text.

### 3. Contract (contents of an event)

- Every event is JSON of the same shape: `schema_version` (`1` at first), `event`, `event_id` (UUID), `occurred_at`, `instance` (the GAKEI version and a name set by the administrator), `actor` (the id, email, and display name of the user who ran it; `null` in personal mode), and `subject` (contents specific to each event).
- `subject` of `ai.before_send`:
  - `purpose`
  - `target`: the provider, the model, the host name of the endpoint, the workflow (for ComfyUI: id and name), and the connection type (`locality`, below). API keys are never included.
  - `text`: the text to be sent, such as the prompt, the negative prompt, or the assistant's messages
  - `params`: the parameters to be sent
  - `images`: the list of images to be sent. Asset id, sha256, size, format, and how each is used (main input, reference, mask, attachment)
  - `run_id`: for `image_run`
- **Connection type (`locality`):** the administrator decides in the settings whether a destination is external or local. There are two values.
  - `external`: external (sends to a service outside the organization)
  - `local`: local (processed inside the organization)
  - **GAKEI does not determine this automatically.** Even if the host name is local, data leaves if the ComfyUI workflow has a node that calls an external API. Conversely, an OpenAI-compatible endpoint may be a server inside the organization.
  - **GAKEI does not change its behavior based on this value.** It puts the value in `ai.before_send` and leaves the allow or deny decision to the Mod. For example, the Mod decides to "inspect only `external`". There is one exception: when its connection is `external`, the assistant does not send information about images rated X or above (2026-10-25. ADR-0048, section 14.3).
  - **Where it is set:**
    - Connections of image providers (OpenAI, ComfyUI, SD WebUI)
    - ComfyUI workflows (a column is added to `comfy_workflow`)
    - LLM and VLM connections (ADR-0032)
    - Connections for remote embeddings (ADR-0033)
  - **Defaults and precedence:**
    - The default for every connection is `external` (a connection nobody has decided on falls to the safe side).
    - The default for a workflow is "Follow the connection setting" (the stored value is `unset`). If `external` or `local` is chosen, it takes precedence over the value of the connection. `unset` never appears in `target.locality`.
    - Where the value was decided is sent along with it as `locality_source` (`workflow` / `connection` / `default`).
  - The connection type is shown on the settings screens even when no Mod is enabled (so that nothing has to be set again when a Mod is added later). The screen does not explain how it is used.
  - Amended 2026-10-18: at first there were three values, `local` / `cloud` / `unset`, with `cloud` only for the official OpenAI endpoint and `unset` for everything else. The name was changed from "destination category" to "connection type", the values were changed to the two `external` / `local`, and the default was changed to `external` (`schema_version` is not raised, because this was before the release).
- `subject` of `asset.ingested`: the id, kind, sha256, size, format, and `source` of the Asset, the id of the Run that made it (for generation outputs), and the rating (if already rated).
- `subject` of `run.finished`: the id, state, provider, model, prompt, parameters, list of inputs, list of outputs (Asset id, sha256, size), usage, and error of the Run.
- The contract is written in `docs/mods.md`, and its JSON Schema can be written out with `uv run python -m app.tools.export_mod_schema`. Adding items does not raise the version. Removing an item or changing its meaning raises `schema_version`.
- **How images are passed:** for webhooks, each subscription can choose "Send images" (off by default: metadata only). When it is on, GAKEI sends `multipart/form-data` with a JSON part and parts holding the original images. (The receiver is not asked to fetch them from GAKEI, because in many layouts an internal system cannot reach GAKEI.) Base64 is not used (ADR-0004). Python Mods receive a function that opens an image.

### 4. Responses

- Response to `ai.before_send`: `{"decision": "allow" | "deny", "reason": "...", "reference": "..."}`. `reason` is text shown to the user, and `reference` is, for example, a reference number in the external system.
- Response to `asset.ingested` and `run.finished`: an array of verdicts (can be omitted). A verdict has the target Asset (or Run), `verdict` (`ok` / `flag` / `deny`), `label` (a short name, for example "suspected similarity"), `score` (0 to 1, optional), `message`, `reference`, and `url` (a link to details in the external system, optional).
- **Effect of a verdict:** if the latest verdict on an Asset is `deny` for even one Mod, that Asset is not sent to external AIs. GAKEI refuses a Run that uses it as input before calling `ai.before_send` (`error.code = hook_denied`). The same applies to assistant attachments, VLMs, and remote embeddings. `flag` is display only and does not change behavior.
- A verdict is overwritten if the same Mod sends it again later (records are append-only, and the latest is used). For external systems that change a verdict later, a receiving API is provided (section 8). However, an original deleted under "Not keeping the image" in this section does not come back (even if the verdict changes to `ok`, there is still no image).

**Not keeping the image (an Asset that received a `deny` verdict):**

- **The original and derived images are not stored.**
  - For a "Wait for verdict" subscription, the original is never written in the first place.
  - For an asynchronous subscription, the original and derived images (thumbnail, preview) are deleted when the verdict arrives.
- **What remains:** the Asset row (sha256, size, format, provenance columns), the lineage nodes and edges, the record of the Run, and the records of verdicts and calls.
  - The lineage is not broken. The node is drawn as "No image (denied)".
- **State columns are added to Asset:** `content_withheld_at`, and `content_withheld_verdict_id`, which points to the verdict that caused it.
  - Like `deleted_at`, both are state columns, not provenance columns (ADR-0003, item 1).
  - The Asset is not soft-deleted. It stays in the stock, shown as "No image (denied)".
- **This extends to Assets with the same content (the same sha256).** The verdict is about the pixel content, and the original file is shared (ADR-0004).
  - Other Assets with the same content are put in the same state, and this is recorded.
  - If someone later tries to import the same content, it is not stored, and the result is an Asset in the same state.
- **Things made from the image are deleted too:** embeddings, perceptual hashes, focal points, the reduced image in an arrangement recipe, and so on.
  - The text records of titles, tags, and ratings remain.
- **APIs that return images:**
  - Content (`/content`), downloads, share links, lineage ZIPs, and MCP images do not return the image. Content returns 410 with the reason.
  - An attempt to use it as input is refused when the Run is created.
- **The maintenance tool does not delete it.** `reconcile_storage` (ADR-0046) deletes Assets that have no original, so Assets with `content_withheld_at` are excluded from it.

### 5. Records

Two new tables are added. Both are append-only (ADR-0003, item 1).

- `mod_invocation`: the record of calls to Mods. The event, `event_id`, Mod, target (Run or Asset), result (`allow`, `deny`, `ok`, `error`, `timeout`, `skipped`), reason, `reference`, elapsed time, and date and time. For `ai.before_send`, every allow and every deny is kept (a record of who sent what and when, and what allowed it).
- `mod_verdict`: the verdicts of section 4. The Asset or Run, Mod, `verdict`, `label`, `score`, `message`, `reference`, `url`, and date and time.

Asynchronous events are delivered through a queue in the DB (`mod_delivery`: `queued → delivering → done | failed`. The same idea as the Run table, ADR-0005). If the server goes down, delivery resumes after a restart. On failure, GAKEI resends with growing intervals up to a set number of times, and finally leaves `failed`. `mod_delivery` holds state rows, not provenance (old `done` rows may be deleted).

Screens:

- The run details show the results of `ai.before_send` (the name of the Mod, allow or deny, the reason, `reference`).
- The details in the viewer show verdicts (`label`, `score`, `message`, a link to the external system).
- In the stock, the viewer, and the lineage, an Asset whose image was not kept is replaced by the display "No image (denied)" (with the `label` and `message` of the verdict). An Asset with a `flag` verdict gets a mark.
- The Mods page in the admin settings shows recent calls and failed deliveries.

### 6. On failure

- `ai.before_send`: for each Mod, choose how long to wait (10 seconds by default) and what to do on a failure or timeout.
  - "Block" (default; fail-closed. Treated the same as a denial, with the reason "the check failed")
  - "Allow" (fail-open. The fact that it was let through is left in `mod_invocation`)
- When several Mods subscribe to `ai.before_send`, they are called in the order set by the administrator, and the first denial stops the process.
- A failure in an asynchronous event does not stop GAKEI.

### 7. The two forms of Mods

For both forms, a new "Mods" page in the admin settings (`/settings/mods`, `require_admin`) is where the administrator enables or disables a Mod and sets the events and filters of its subscriptions (`purpose`, `source`, provider), the order, and the handling of failures. All Mods are disabled by default.

**Webhooks:**

- Registered on screen. The administrator sets the URL, the signing key, the events to subscribe to, whether to send images, and how long to wait.
- Requests are signed (`X-Gakei-Signature`: an HMAC-SHA256 of the body and the timestamp made with the key, and `X-Gakei-Timestamp`). This lets the receiver check that a request came from GAKEI and is not an old request sent again.
- Like API keys, no part of the signing key is shown on screen or in API responses. Only whether it is set is shown.
- "Send test" sends a dummy event so that the response can be checked.

**Python Mods:**

- One folder per Mod is placed in `MODS_DIR` (`DATA_DIR/mods` by default). The folder holds the manifest `gakei-mod.toml` and a Python module.
  - The manifest contains: the id, name, version, supported contract version, events to subscribe to, and settings items (string, number, boolean, path, secret. Secrets are never shown, like webhook keys).
- Manifests are read at startup. Placing a Mod does not run it. It is loaded when an administrator enables it on screen.
- A Mod uses only the types of the one public module, `gakei_mod` (events, verdicts, the function that opens images, settings values). GAKEI does not guarantee that a Mod works if it imports GAKEI's internal modules.
- How it is called: one `async def` function per event. Heavy synchronous work is moved to a thread. Timeouts and exceptions are handled as in section 6, the same as for webhooks.
- A Mod runs inside the GAKEI process with the same privileges as GAKEI. Only someone who can write files on the server (an administrator) can place one. It cannot be placed from the screen. The docs describe the risk.
- Dependency packages are not bundled. If needed, the user installs them into GAKEI's environment. With Docker, the user builds a derived image that includes them. The docs describe the steps.

**The bundled Mod "Save to a local folder":** bundled with GAKEI, also as an example of a Python Mod (disabled by default).

- On `run.finished` (and, if chosen, `asset.ingested`), it writes the original to a set folder.
- File names are made from a template that uses the date and time, the Run, and a number.
- If chosen, it also places a PNG with embedded lineage (ADR-0014) and a JSON file with the Run's information next to it.
- If it cannot write, this is left as a failed delivery.
- The destination is a folder on the GAKEI server (not on the user's PC). The docs say so.

### 8. Receiving verdicts from outside

For systems that want to return a verdict later, asynchronously, there is `POST /api/mods/{mod_id}/verdicts`.

- Authentication is a signature made with the webhook key (neither a user session nor an access token).
- The body can be up to 1 MiB. GAKEI counts while reading, stops as soon as the limit is exceeded, and returns 413 (if `Content-Length` exceeds the limit, it returns 413 without reading. Added 2026-10-20. ADR-0019, section 2).
- A received verdict is appended to `mod_verdict` and treated the same as a response in section 4.
- Verdicts can be sent only for Assets and Runs that were delivered to that Mod in events it subscribes to (checked against `mod_invocation`).
- The same request (the same Mod id, `X-Gakei-Timestamp`, and sha256 of the body) is accepted only once within the time window (added 2026-10-21). See "Remembering requests to detect replays" below.

### 9. Handling in other features

- **MCP (ADR-0023):** Runs created through MCP also go through `ai.before_send`. No tools that operate Mods are built. Asset information includes verdicts.
- **Visibility (ADR-0025):** a verdict is shown only to people who can see that Asset. Events are sent outside with information about the person who ran them. Whether that may be sent outside is the organization's decision, and enabling a Mod means the administrator has made that decision. The docs say so.
- **Share links (ADR-0029) and lineage ZIPs (ADR-0037):** verdicts are not included (they are internal information of the organization). An Asset whose image was not kept is included as a node, without the image.
- **Repeated runs (ADR-0042):** called for each Run.
- **ADR-0001:** "connecting with external systems (Mods and hooks)" is added to the goals. A note is added to the non-goal "approval workflows" saying that automatic denial by a Mod does not count as one.

### 10. IP materials (added 2026-11-01)

- The entry points that send to an external AI (the places that call `ai.before_send`) also check the contract terms of IP materials and their derivatives (sending to external AI, ADR-0059, section 2), and do not send if the terms are not met.
- When an IP material is imported and its contract terms do not allow sending to external AI, it is not passed to Mods (including subscriptions that wait for a verdict).
- IP information is not put in the `subject` of events (it would change the contract version. It will be added if it becomes necessary).
- Destroying the originals of IP materials (ADR-0059, section 9) uses `content_withheld_at`, but it is not a verdict on the content, so it does not extend to Assets that later import the same content (it is excluded from the propagation in section 4).

## Options Considered

| Option | Decision |
|---|---|
| A: Define one contract and accept it through both webhooks and Python Mods | Adopted. Internal systems connect by webhook, and local processing (saving locally) can be written in Python. With one contract, one set of tests and docs is enough |
| B: Webhooks only | Good isolation, but even saving locally needs a server to receive the calls. If saving were a built-in feature instead, there would be two similar mechanisms |
| C: Python Mods only | Every connection to an internal system would mean writing an adapter and placing it on the server. Arbitrary code would always run with GAKEI's privileges |
| D: Check beforehand only for image generation | Small in scope, but images and prompts would leave without inspection through VLMs, the assistant, and embeddings |
| E: Let Mods rewrite prompts and images | The Run record would need both the "original value" and the "sent value", which breaks the principle of ADR-0003 |
| F: "On hold", waiting for a person's decision | This is the ADR-0001 non-goal "approval workflows". It would need a Run state for waiting, notifications, and screens |
| G: External systems fetch images from GAKEI (signed URLs) | Less data to send, but in many layouts an internal system cannot reach GAKEI. There is also the problem that the Run proceeds before the image is fetched |
| H: Soft-delete an Asset with `deny` | The node would seem to disappear from the lineage, and users could not trace what was denied. Only the image is deleted, and the records and the node remain (the user's instruction) |
| I: Keep the original of an Asset with `deny` and only stop showing it | An image suspected of infringement would stay on the server. It is not stored, as the user instructed |

## Trade-off Analysis

- The synchronous `ai.before_send` adds a wait to every call to an external AI. Automatic titles and tags and embeddings run on every import, so the inspection system receives many requests. The `purpose` filter on subscriptions lets the administrator decide the scope.
- With fail-closed as the default, GAKEI's generation stops when the inspection system stops. Because this is used as an organization's inspection, the default is the one that lets nothing through.
- A Python Mod runs inside the process, so a badly written Mod can slow GAKEI down or crash it. Timeouts and exceptions are caught, but there is no isolation.
- With an asynchronous subscription, the image is stored and visible to users until the verdict comes back (and can be downloaded). If it must not be kept even during that time, choose "Wait for verdict". In exchange, completion of generation and uploads are delayed by the time the check takes.
- Not keeping an image cannot be undone. If an image is lost to a wrong verdict, the only way is to generate again with the same settings (the result will not be the same).
- Not sending to external AIs because of a `deny` verdict works only for denials that a Mod has stated explicitly. If an Edit starts before the external system returns its verdict, that Run does not stop. If nothing may slip through, subscribe to `ai.before_send` and stop it there.

## Consequences

- The entry points for calling external AIs are fixed at four, and new features must go through one of them.
- The admin settings gain a "Mods" page. Three tables are added (`mod_invocation`, `mod_verdict`, `mod_delivery`).
- GAKEI takes on the responsibility of keeping the contract (`schema_version`) and the public Python module `gakei_mod` compatible.
- `hook_denied` is added to the reasons a Run can fail.
- Assets gain the state "No image (denied)" (`content_withheld_at`), and every path that returns images, as well as the lineage and stock displays, must handle it.
- The settings of providers, ComfyUI workflows, LLM connections, and embedding connections each gain one item, the connection type (external / local).

## Action Items

1. [x] Contract types (`gakei_mod`), writing out the JSON Schema, `docs/mods.md`.
1a. [x] The connection type (`locality`) settings (connections and workflows), and putting it in `target`.
2. [x] Migration (`mod_invocation`, `mod_verdict`, `mod_delivery`) and the worker for asynchronous delivery.
3. [x] The four entry points of `ai.before_send` (executing a Run, automatic titles and tags, the assistant, remote embeddings).
3a. [x] "Wait for verdict" subscriptions (called before the original is written), and not keeping images (`content_withheld_at`, propagation to identical content, deleting things made from the image, the paths that return images, the exclusion from `reconcile_storage`).
4. [x] Webhooks (signature, multipart, test sending) and the API that receives verdicts.
5. [x] Loading Python Mods and their settings items, and the bundled "Save to a local folder".
6. [x] The "Mods" page in the admin settings, and the displays in the run details, the viewer details, and the stock.
7. [x] The addition to ADR-0001, and the README.

## Added 2026-10-16 (details decided during implementation)

The decisions above do not change. The following details, not written above, were decided during implementation. The explanation for users is in `docs/mods.md`.

- **Where keys are stored:** the webhook signing keys and the `secret` items of Python Mods are not put in the DB. They are kept in `DATA_DIR/secrets.json` (the same file as the API key).
- **Form of the signature:** `X-Gakei-Signature: sha256=<hex>`. It is the HMAC-SHA256, made with the key, of `"<X-Gakei-Timestamp>." + the bytes of the body` (for multipart, exactly the bytes sent, including the boundaries). `X-Gakei-Event` and `X-Gakei-Delivery` (the `event_id`) are also added. Redirects are not followed.
- **Names of the multipart parts:** the JSON is `event` (`event.json`), and the images are `images` (the file name is `<Asset id>.<extension>`).
- **Verdict responses:** besides an array, `{"verdicts": [...]}` is accepted. Up to 100 per response. Verdicts on targets that were not delivered in that event are discarded.
- **Resending deliveries:** up to 5 times. The interval starts at 30 seconds and doubles each time (up to 1 hour).
- **Failure of a "Wait for verdict" subscription:** if its failure handling is "Block", GAKEI records a `deny` of "check failed" on every Asset delivered (the images are not kept).
- **Recording propagation to identical content:** a verdict extended to another Asset is added as a `mod_verdict` row for that Asset, and `mod_verdict.propagated_from_id` points to the original verdict (migration 0037).
- **The receiving API:** the timestamp may be off by up to 300 seconds in either direction. The body can be up to 1 MB. If even one target is not allowed, nothing is recorded and 403 is returned. A disabled webhook returns 404. Python Mods send later verdicts with `ModContext.submit_verdicts` instead of the receiving API.
- **Loading Python Mods:** manifests are read at startup, and a Mod that has been imported once is not reloaded (restart after placing or changing one). `name` and the `label` of settings items are either a string or a table per language (`{ ja = "...", en = "..." }`). The name kept in records is the `ja` one.
- **Additions to `gakei_mod`:** for the bundled "Save to a local folder", these were added: `ModContext.open_image_with_lineage` (a PNG with embedded lineage, the same as a download. The lineage covers what the person who made the Asset can see), `ModContext.get_run` (information about a Run in the same shape as the `subject` of `run.finished`), and the exception `ImageWithheld`, raised when opening an Asset whose image was not kept. These are additions, so `schema_version` and `api_version` are not raised.
- **Bundled Mods:** they are placed in `backend/app/mods/builtin/` and listed in the same form as the Mods in `MODS_DIR`. The id of "Save to a local folder" is `local-export`. If `MODS_DIR` has a Mod with the same id, the bundled one is used and the one in `MODS_DIR` becomes a load error (so that the settings of a bundled Mod are not taken over by different code).
- **How "Save to a local folder" writes:** file names are made from a template (default `{date}/{time}_{run_id8}_{index}.{ext}`), and substituted values may contain only letters, digits, and `._-`. It never creates a path outside the destination and never overwrites a file of the same name (it appends `_1`, `_2`, and so on, and writes nothing if a file with the same content already exists). It writes to a temporary file and then moves it into place. If it cannot write, it raises an exception, and this is resent as a failed delivery.
- **Python Mods that return no verdicts:** a Mod whose manifest sets `returns_verdicts` (default true) to false cannot choose "Wait for verdict" (the API returns 422, and the screen does not show the switch). A "wait" that was already saved is ignored at run time and the Mod is called asynchronously. Any verdict it returns is not recorded; it is discarded and logged. The bundled "Save to a local folder" is false (this prevents a write failure from becoming a `deny` through "Block" and deleting the image). Webhooks are not covered, because GAKEI cannot know whether the receiver returns verdicts.
- **Exporting lineage starting from an image that was not kept (the user's decision):** a lineage ZIP cannot be exported with an Asset whose image was not kept as the starting point (409. The buttons in the viewer and the lineage are also disabled). If it is partway through a range that starts from another Asset, it is included as a node, as in section 9. No verdict mark is added to stock tiles; verdicts are shown in the viewer details.

## Added 2026-10-17 (adding `workflow_analysis` to `purpose`)

`workflow_analysis` was added to the table in section 2, together with the implementation of ADR-0052, section 6 (suggestions by the assistant for ComfyUI workflows). It lets Mods distinguish sending the structure of a workflow (a summary of its nodes) to an external LLM from image generation and assistant conversations.

- **When it is called:** once, just before the server calls the LLM, when an administrator presses "Suggest with assistant" on the registration or editing screen. It is never called automatically.
- **`subject`:** `target` is the assistant's connection and model (the same shape as `assistant`: `connection` is set and `workflow` is null). `text` is the instruction to the LLM (`role = system`) and the summary of nodes to be sent (`role = workflow`). `params` is `workflow_id` (null before registration), `workflow_name`, `model`, and `reasoning_effort`. No images are sent (`images` is empty). The template JSON itself is not sent, only the beginning of each string in the summary is included, and values that look secret are masked (ADR-0052, section 6).
- **When denied:** the suggestion is stopped and the reason is shown on screen. The rule-based reading (ADR-0052, section 2) can still be used.
- **Version:** adding a value to `purpose` is treated the same as adding an item, so `schema_version` and `api_version` are not raised. It neither removes anything nor changes a meaning, and the existing values keep their meaning (the rule in section 3). The receiver should not break when it gets an unknown `purpose`, and whether to allow or deny it is up to the Mod's policy. A subscription that filters by `purpose` does not receive it until the administrator selects `workflow_analysis`.
- There are now five entry points. As before, the ADR for any new feature that calls an external AI must require going through one of them.

## Added 2026-10-21 (replayed verdict requests, and the length of webhook keys)

The decisions above do not change. Points found in a security review were settled as follows. The explanation for users is in sections 8 and 9 of `docs/mods.md`.

- **Remembering requests to detect replays:** with only the signature and the time window (300 seconds either way), the verdict receiver would accept the same request any number of times within the window. Because "the latest verdict from the same Mod" takes effect, replaying an earlier request (for example `flag`) after a later verdict (`ok`) would return the display and the effect to the earlier verdict. So GAKEI remembers each request with a valid signature by (Mod id, timestamp, sha256 of the body) and does not record a second one within the window.
  - **They are kept in process memory** (`app/mods/replay.py`). GAKEI runs as one process (the workers are in the process too), and a request past the window is refused by the signature check, so an entry can be dropped after twice the window (600 seconds). The limit is 10,000 entries. If it fills up with entries inside the window, GAKEI returns 429 (dropping an old entry would let that request be replayed). Only someone who holds the key can create entries (they are recorded after the signature check). Keeping them in the DB would need a migration and cleanup of rows, while the only extra protection would be for requests within the window around a restart, so they are not kept there. If GAKEI is ever run as several processes, move them to the DB (or a shared store).
  - **The second request gets a 200 and is not recorded.** The response has the same `accepted` as the first, plus `duplicate: true`. This is so that a Mod that did not get the response and sent the same request again does not fail (with 409, the sender could only change the timestamp and sign again, and the same verdict would be recorded twice). The same request arriving while the first is being processed gets 409. Requests refused with 403 or 422, and requests whose processing ended in an exception, are not remembered.
- **Length of webhook keys:** the key also authenticates the verdict receiver, so a newly saved key must be at least 32 characters (422 if shorter). A short key saved earlier is not refused when loaded and is still used for signing and receiving (saved settings are not broken). The administrator's screen shows that the key is short, through `secret_too_short`, and recommends replacing it. GAKEI has no feature that generates a key automatically. This minimum does not apply to the secret items of Python Mods, because the Mod decides how they are used.

## Added 2026-10-24 (adding `group_naming` to `purpose`)

`group_naming` was added to the table in section 2, together with the implementation of "name candidates" in ADR-0056 (group suggestions). It lets Mods distinguish sending the tags of a cluster of images to an external LLM from other purposes.

- **When it is called:** once, just before calling the LLM, when name candidates for the displayed suggestions (suggestions of new groups) are requested together after the suggestions page is opened. It is called even when the connection is local.
- **`subject`:** `target` is the connection and model for name candidates (`connection` and `locality` are set). `text` is the instruction to the LLM (`role = system`) and the text actually sent (`role = user`. For an external connection, this is after sensitive tags have been removed). `params` is `model`, `clusters` (the number of clusters to be sent), `sensitive_tags_removed`, and `reasoning_effort`. No images are sent (`images` is empty).
- **When denied:** the candidates are simply not shown. Suggestions and accepting them still work.
- **Version:** as in the 2026-10-17 addition, `schema_version` and `api_version` are not raised.
