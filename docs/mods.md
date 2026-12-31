# Mods and hooks

English | [日本語](mods.ja.md)

Mods let GAKEI call an external system (a webhook) or Python code on the server (a Python Mod) at set points, called events. Organizations use them to inspect or log what goes to a generative AI, to check generated images for similarity or infringement, or to save images to a folder automatically. The design is in [ADR-0051](adr/0051-mods-and-hooks.md).

No Mod runs by default. GAKEI calls only the Mods that an administrator has registered and enabled on the "Mods" page of the admin settings (`/settings/mods`).

## 1. What Mods can and cannot do

Mods can:

- **Check before sending:** GAKEI calls the Mod just before it sends something to an external AI, and the Mod answers allow or deny (`ai.before_send`). If the answer is deny, nothing is sent and the operation stops.
- **Record verdicts:** A Mod can return a verdict on an image or a run (`ok` / `flag` / `deny`, a label, a score, an external reference number, a link to details). GAKEI records it and shows it on screen. An image that receives `deny` is not kept (section 5).
- **Do their own processing:** A Mod can act on a notification, for example by saving files locally or writing to an external ledger. GAKEI only records the result of the call.

Mods cannot:

- Rewrite prompts, parameters, or images. GAKEI records exactly what it sent (ADR-0003).
- Put an operation on hold until a person decides. A denial is only possible when the external system answers automatically and immediately.
- Add screens, API routes, or providers. For Mod settings, GAKEI shows the items declared in the manifest in a common form, and nothing more.
- Be chained together into a processing pipeline.
- Be installed from a URL or distributed through GAKEI. Python Mods are also not sandboxed (see "Risks" in section 10).

## 2. Events

| Event | When it is called | How it is called | What it can return |
|---|---|---|---|
| `ai.before_send` | Just before sending to an external AI (see the table below) | Synchronously (GAKEI waits for the response) | Allow or deny |
| `asset.ingested` | After an image has been taken in and its format and size have been checked | Asynchronously (each subscription can choose "Wait for verdict" instead) | Verdicts (on that Asset) |
| `run.finished` | After a run becomes succeeded / failed / canceled | Asynchronously (each subscription can choose "Wait for verdict" instead) | Verdicts (on that run and its output Assets) |

Purposes (`purpose`) of `ai.before_send`:

| `purpose` | When it is called | If denied |
|---|---|---|
| `image_run` | Just before a run is executed (OpenAI, ComfyUI, or SD WebUI, including local ComfyUI and SD WebUI) | The run fails (`error.code = hook_denied`; the reason and the Mod's name are recorded) |
| `annotation` | Before calling an LLM or VLM for automatic titles and tags (including tag translation). Not called for the local WD Tagger | Automatic titles and tags fail for that image |
| `assistant` | Every time the assistant calls the LLM (including each round trip for tool calls) | That response stops, and the reason is shown in the chat |
| `embedding` | Before calling remote embeddings (images and text). Not called for local ONNX | That embedding fails |
| `workflow_analysis` | When an administrator presses "Suggest with assistant" on the screen for registering or editing a ComfyUI workflow | The suggestion stops, and the reason is shown on screen (rule-based detection still works) |
| `region_detection` | Before calling a VLM to detect region boxes (ADR-0053, section 7). Called even when the connection is local | Detection stops, and the reason is shown on screen (boxes can still be drawn by hand) |
| `group_naming` | Before asking an LLM for name candidates on the group suggestions page (ADR-0056). Called even when the connection is local | No candidates are shown. The suggestions page itself still works |

Connection checks in the admin settings are not covered, because they send only a fixed test text. Runs created through MCP also go through `image_run`. For repeated runs, the Mod is called once per run.

Where an image came from (`source`) in `asset.ingested`:

| `source` | What was taken in |
|---|---|
| `generated` | Output of a generation |
| `upload` | A local or pasted image |
| `url` | An import from a URL |
| `sketch` | A sketch |
| `mask` | A mask |
| `composite` | An arrangement of input images |
| `import` | A lineage import (ZIP) |
| `mcp` | An import through MCP |

Each subscription can be filtered by event, `purpose`, `source`, and provider. `ai.before_send` adds a wait to every call to an external AI, so limit it to what needs checking.

## 3. Contract

Webhooks and Python Mods receive the same content. Every event uses the same envelope.

```json
{
  "schema_version": 1,
  "event": "ai.before_send",
  "event_id": "0b6f4c1e-3f8a-4b7e-9c55-2d1a7a0c9e10",
  "occurred_at": "2026-10-16T03:04:05.123456+00:00",
  "instance": { "version": "0.9.1", "name": "design-team" },
  "actor": { "id": "5e0c…", "email": "user@example.com", "name": "Yamada" },
  "subject": { "…": "content specific to each event" }
}
```

- `instance.name` is the name set on the "Mods" page of the admin settings (`null` if not set).
- `actor` is the user who performed the action. It is `null` in personal mode (no authentication).
- `occurred_at` is ISO 8601 (UTC).

### `subject` of `ai.before_send`

```json
{
  "purpose": "image_run",
  "target": {
    "provider": "comfyui",
    "model": "3f0e…",
    "host": "192.168.1.20",
    "locality": "local",
    "locality_source": "workflow",
    "workflow": { "id": "3f0e…", "name": "edit-qwen" },
    "connection": null
  },
  "text": [
    { "role": "prompt", "text": "…" },
    { "role": "negative_prompt", "text": "…" }
  ],
  "params": { "size": "1024x1024" },
  "images": [
    { "asset_id": "…", "sha256": "…", "width": 1024, "height": 1024, "bytes": 812345, "mime": "image/png", "role": "primary" }
  ],
  "run_id": "…",
  "asset_id": null
}
```

- `target` is the destination. It never includes the API key. `connection` is set for LLM, VLM, and embedding connections (`{ "id", "name", "builtin" }`).
- `role` in `text` is `prompt`, `negative_prompt`, `system`, `user`, `assistant`, `tool`, `tags`, `query`, and so on.
- `role` in `images` is `primary` (the main input), `reference`, `mask`, or `attachment` (attached to the assistant). For an image that is not an Asset, such as one used to search by image, `asset_id` is `null`.
- `run_id` is set for `image_run`. `asset_id` is the image being processed for automatic titles and tags and for region box detection.
- For `image_run` with region instruction boxes (ADR-0053): `region_count` is the number of boxes (`null` if there are none). `text` contains each box's instruction (`role` is `region`) and the text to draw (`role` is `region_text`). The image with the boxes drawn on it is in `images` as `reference`.
- For `workflow_analysis`: `target` is the assistant's connection and model. `text` contains the instructions to the LLM (`role` is `system`) and a summary of the workflow's nodes (`role` is `workflow`; one line per node with its id, type, title, wiring, and literal values; strings are cut to the first 60 characters, and values that look secret become `***`). The template JSON itself is not sent. `params` has `workflow_id` (`null` before registration), `workflow_name`, `model`, and `reasoning_effort`. No images are sent.
- For `region_detection`: `target` is the detection connection and model. `text` contains the instructions to the VLM (`role` is `system`) and what to look for (`role` is `query`; if no words were given, a fixed sentence whose `role` is `user`). `images` is the one target image (`role` is `primary`), and `asset_id` is that same image. What is actually sent is a JPEG of that image, reduced so that its long side is at most 1536px (`detail: high`). `params` has `model`, `query` (`null` if none), `max_items`, `image_max_side`, `image_detail`, and `reasoning_effort`.
- For `group_naming`: `target` is the connection and model for name candidates. `text` contains the instructions to the LLM (`role` is `system`) and the text actually sent (`role` is `user`). That text contains only tags: the characteristic tags of each cluster with their frequency, marks for works and characters, and totals per work. If the connection is external (`locality = external`), it is the text after sensitive tags have been removed. `params` has `model`, `clusters` (the number of clusters sent), `sensitive_tags_removed`, and `reasoning_effort`. No images are sent.
- In `params` for ComfyUI runs, values that look secret are masked by the same rules as for share links.

### `subject` of `asset.ingested`

```json
{
  "asset": { "asset_id": "…", "sha256": "…", "width": 1536, "height": 1024, "bytes": 2345678, "mime": "image/png", "role": null },
  "kind": "generated",
  "source": "generated",
  "run_id": "…",
  "rating": null
}
```

`run_id` is set for generation outputs. `rating` is set if the image has already been rated ([content-rating.md](content-rating.md)).

### `subject` of `run.finished`

```json
{
  "run_id": "…",
  "status": "succeeded",
  "provider": "openai",
  "model": "gpt-image-1",
  "operation": "edit",
  "prompt": "…",
  "params": { "size": "1024x1024", "quality": "low" },
  "inputs": [ { "asset_id": "…", "sha256": "…", "width": 1024, "height": 1024, "bytes": 1, "mime": "image/png", "role": "primary" } ],
  "outputs": [ { "asset_id": "…", "sha256": "…", "width": 1024, "height": 1024, "bytes": 1, "mime": "image/png", "role": null } ],
  "usage": { "…": "…" },
  "error": null
}
```

If the run failed, `error` contains `{ "code", "message" }`.

### JSON Schema and versions

You can export all definitions as JSON Schema (2020-12).

```bash
cd backend
uv run python -m app.tools.export_mod_schema mods-schema.json   # use - for standard output
```

`$defs` contains the envelopes (`AiBeforeSendEvent`, `AssetIngestedEvent`, `RunFinishedEvent`), each `subject`, the `ai.before_send` response (`Decision`), the verdict response (`VerdictsResponse`), and the request body of the verdict API (`VerdictSubmission`).

Compatibility rules for `schema_version`:

- **Adding a field does not raise the version.** Receivers must ignore fields they do not know.
- Adding a new kind of value, for example to `purpose`, does not raise the version either (`workflow_analysis` was added on 2026-10-17, `region_detection` on 2026-10-20, and `group_naming` on 2026-10-24). Receivers must not break on an unknown value. Whether to allow or deny it is up to the Mod's policy.
- **Removing a field or changing its meaning raises `schema_version`.** A receiver that gets a version it does not know should do nothing or deny.
- The version of the Python Mod calling convention is `api_version` in the manifest (currently `1`). A Mod with a different value gets a load error.

## 4. Responses

**`ai.before_send`:**

```json
{ "decision": "deny", "reason": "Contains a confidential term", "reference": "DLP-2026-0042" }
```

- `decision` is `allow` or `deny` (required).
- `reason` is text shown to the user (the screen shows "{Mod name} blocked sending: {reason}"). `reference` is an external reference number or similar. Both are optional.

**`asset.ingested` and `run.finished`:** An array of verdicts. If there is nothing to return, send an empty array, `null`, or an empty body. The form `{"verdicts": [...]}` is also accepted.

```json
[
  {
    "target": { "type": "asset", "id": "…" },
    "verdict": "flag",
    "label": "Possible similarity",
    "score": 0.91,
    "message": "Resembles the existing work A",
    "reference": "case-1234",
    "url": "https://check.example.com/cases/1234"
  }
]
```

- `target.type` is `asset` or `run`. Only the Assets and the run delivered in that event are accepted (for `run.finished`, that run and its output Assets). Verdicts on anything else are discarded.
- `verdict` is `ok` (no problem), `flag` (only marked on screen), or `deny` (denied; section 5).
- `score` is 0 to 1 (optional). `url` must be `http`/`https`.
- One response can contain up to 100 verdicts. Text that is too long is cut.

If the same Mod sends another verdict later, the latest one takes effect (records are append-only, so earlier ones remain). Verdicts are shown only to people who can see the image. They are not included in share links or lineage ZIPs.

**Effect of a verdict:** If at least one Mod's latest verdict on an Asset is `deny`, that Asset is not sent to an external AI. A run that uses it as input is refused when it is created, and the image is not used as an assistant attachment or for a VLM or remote embeddings. `flag` is display only and does not change behavior.

## 5. Waiting for a verdict, and withholding images

### Waiting for a verdict

By default, `asset.ingested` and `run.finished` are sent without waiting, after the image has been saved and its record committed (asynchronous). Until a verdict comes back, the image is stored and visible to users, who can also download it.

If a subscription uses "Wait for verdict", GAKEI calls the Mod before it writes the image to storage, and waits for the response.

- Uploads and generations take that much longer to complete.
- If the verdict is `deny`, the image is never written to storage.
- Failures and timeouts follow the Mod's "On failure" setting (section 6). With "Block", GAKEI records a "Check failed" `deny` on every image that was delivered.
- If the webhook is set to send images, the image is sent as it is, before being saved.
- Failed and canceled runs have no image to hold back, so their `run.finished` is sent without waiting even to these subscriptions.

### Withholding an image (cannot be undone)

An image that receives a `deny` verdict is not kept. This document calls it a withheld image.

- With a subscription that **waits for a verdict**, the original is never written. With an **asynchronous subscription**, the original and its derived images (thumbnail, card, preview) are deleted when the verdict arrives.
- What remains: the image's record (sha256, size, format, provenance), its nodes and edges in the lineage, the run's record, and the records of verdicts and calls. The lineage is not broken; the node is shown as "No image (denied)". The image also stays listed in the stock.
- Data made from the image (embeddings, perceptual hash, focal point, and so on) is also deleted. The text records of its title, tags, and rating remain.
- Content requests, downloads, share links, lineage ZIPs, and MCP do not return the image (content requests get a 410 with the reason). Trying to use it as input is refused.
- You cannot export a lineage starting from a withheld image (409). If it is in the middle of a lineage that starts from another image, it is exported as a node without the image.
- **The same content is affected too.** Images with the same sha256 share one original file, so other images with the same content are withheld as well, and this is recorded (`propagated_from_id` in the verdict record points to the original verdict). If someone later tries to add the same content, it is not saved and is withheld in the same way.
- **It cannot be undone.** Even if the same Mod returns `ok` later, the image does not come back. If an image was lost to a wrong verdict, the only option is to generate again with the same settings, and the result will not be the same.
- The tool that removes images whose originals are missing ([reconcile-storage.md](reconcile-storage.md)) skips withheld images.

An asynchronous `deny` does not stop an edit that started before the verdict came back. To stop content from being sent out at all, subscribe to `ai.before_send` and deny it there.

## 6. When a call fails

| Event | On failure, timeout, or a response that breaks the contract |
|---|---|
| `ai.before_send` | Chosen per Mod: "Block" (default; treated as a denial with the reason "The check before sending failed") or "Allow" (GAKEI records that it was let through) |
| `asset.ingested` / `run.finished` (asynchronous) | GAKEI keeps working. It retries at increasing intervals (30, 60, 120, and 240 seconds), and after 5 failures marks the delivery as failed. If the server goes down, delivery resumes after a restart |
| `asset.ingested` / `run.finished` (waiting for a verdict) | Chosen as for `ai.before_send`: "Block" or "Allow". With "Block", the image is withheld |

- The timeout is 1 to 300 seconds per Mod (default 10 seconds).
- When several Mods subscribe to `ai.before_send`, they are called in the order the administrator set, and GAKEI stops at the first denial.
- If a Mod is disabled by the time a delivery is due, nothing is sent (recorded as `skipped`).
- Every call is recorded, whether it was allowed, denied, or failed. The "Mods" page of the admin settings shows recent calls and failed deliveries. Run details show the results of `ai.before_send`, and the viewer's details show verdicts.

## 7. Connection type (locality)

An administrator sets whether each destination is external or local. There are two values: `external` (sent to a service outside the organization) and `local` (processed inside the organization).

- **GAKEI does not detect this automatically.** Even if the host name is local, data leaves the organization when a ComfyUI workflow has a node that calls an external API. Conversely, an OpenAI-compatible connection can be a server inside the organization.
- **GAKEI does not change its behavior based on this value.** It only puts the value in `target.locality` of `ai.before_send` and leaves the decision to the Mod (for example, "check only `external`").
- Default: every connection is `external`. This errs on the side of caution for connections nobody has set. Whether it is the official OpenAI endpoint makes no difference.
- The default for ComfyUI workflows is "Follow the connection setting". Choosing `external` or `local` overrides the connection's value. `target.locality` is always either `external` or `local`.
- `target.locality_source` (`workflow` / `connection` / `default`) says where the value was decided.

Where to set it (all of these are shown even when no Mod is enabled, so you do not have to come back and set them when you add a Mod later):

| Applies to | Where |
|---|---|
| OpenAI, ComfyUI, and SD WebUI connections | "Connection type" on each one's page in the admin settings |
| ComfyUI workflows | "Connection type" when registering or editing the workflow ("Follow the connection setting" uses the ComfyUI connection's value) |
| LLM and VLM connections | When adding or editing a connection under "LLM connections" in the admin settings |
| Remote embedding connections | Same as above (the connection that embeddings use) |

## 8. Webhooks

Register webhooks on the "Mods" page of the admin settings. For each one, set the name, the URL, the signing key, the events to subscribe to and their filters, whether to send images, the timeout, what to do on failure, and whether to wait for a verdict.

- The key must be at least 32 characters (up to 1000). It also authenticates the verdict API (section 9), so use a random value that is hard to guess (for example, `openssl rand -hex 32`). Shorter keys cannot be saved (422). A short key saved before the 32-character rule keeps working, but the list and the edit screen warn that the key is too short, so replace it.
- The key is stored in `DATA_DIR/secrets.json` on the GAKEI server. No part of it appears on screen or in API responses (only whether it is set and whether it is too short).
- The request is a `POST`. Redirects are not followed. A non-2xx status or a response that cannot be read as JSON counts as a failure. Up to 1 MB of the response body is read.
- Headers: `X-Gakei-Event` (event name), `X-Gakei-Delivery` (`event_id`), `X-Gakei-Timestamp` (Unix seconds), `X-Gakei-Signature`, `User-Agent: GAKEI/<version>`.

### Verifying the signature

`X-Gakei-Signature` is `sha256=` followed by the hex HMAC-SHA256, using the key, of `"<X-Gakei-Timestamp>." + the body bytes`. For multipart requests, the signature also covers the exact bytes sent, including the boundaries. On the receiving side, check that the signature matches and that the timestamp is not too old (for example, within 5 minutes either way). Do not modify the body before verifying it (if you parse the JSON and serialize it again, the signature will not match).

Python:

```python
import hashlib
import hmac
import time


def verify(secret: str, timestamp: str, signature: str, body: bytes, max_skew: int = 300) -> bool:
    if abs(time.time() - int(timestamp)) > max_skew:
        return False
    expected = "sha256=" + hmac.new(
        secret.encode(), timestamp.encode() + b"." + body, hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(expected, signature)
```

Node.js:

```js
import { createHmac, timingSafeEqual } from "node:crypto";

export function verify(secret, timestamp, signature, body /* Buffer */, maxSkew = 300) {
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > maxSkew) return false;
  const expected =
    "sha256=" +
    createHmac("sha256", secret)
      .update(Buffer.concat([Buffer.from(`${timestamp}.`), body]))
      .digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature ?? "");
  return a.length === b.length && timingSafeEqual(a, b);
}
```

### Multipart format

When "Send images" is off (default), the body is only the event as `application/json`. When it is on, GAKEI sends `multipart/form-data` with the parts below. Images are not base64-encoded.

| Part name | File name | Content |
|---|---|---|
| `event` | `event.json` | The event JSON (`application/json`) |
| `images` (one per image) | `<Asset id>.<extension>` (`<sha256>.<extension>` for an image that is not an Asset) | The bytes of the original image |

The images sent are `subject.images` for `ai.before_send`, `subject.asset` for `asset.ingested`, and `subject.outputs` for `run.finished`. Withheld images are not sent (only their metadata). There is no way for the receiver to fetch images from GAKEI, because in many setups an internal system cannot reach GAKEI.

### Sending a test

"Send test" in the list sends a dummy event and shows the response and how long it took. The ids in it do not exist, and the image is an 8×8 gray PNG whose `asset_id` is `null`. You can send a test to a webhook even when it is not enabled. A Python Mod must be enabled and loaded first. Tests leave no record.

## 9. Verdict API

This endpoint is for systems that return asynchronous verdicts later. If an external review takes time, answer the delivery right away with an empty response, then send the result here once it is ready.

```
POST /api/mods/{webhook id}/verdicts
Content-Type: application/json
X-Gakei-Timestamp: <Unix seconds>
X-Gakei-Signature: sha256=<hex of HMAC-SHA256(key, "<timestamp>." + body)>

[ { "target": { "type": "asset", "id": "…" }, "verdict": "deny", "label": "Possible infringement", "reference": "case-1234" } ]
```

- Authentication is a signature made with that webhook's signing key, not a sign-in session or an access token. The signature is made the same way as for the requests GAKEI sends. A request is refused if its timestamp is off by more than 300 seconds either way.
- The body is the same array of verdicts as in a response (`{"verdicts": [...]}` also works). It can be up to 1 MB (413 if larger).
- You can send verdicts only on Assets and runs that were delivered in calls to that webhook (Assets delivered by `asset.ingested`, and runs delivered by `run.finished` with their output Assets). If even one target is not among these, nothing is recorded and the response is 403.
- The same request is accepted only once. If a request with the same `X-Gakei-Timestamp` and body arrives again within the 300-second window, it is not recorded, so resending an earlier verdict cannot override a later one. In that case GAKEI returns 200 with the same `accepted` as the first time plus `"duplicate": true`, so a Mod that resent because it never got the response can treat it as success. To send a new verdict, sign it again with the current time.
- Response: `{"accepted": <number recorded>, "duplicate": false}`. The status is 401 if the signature is missing, wrong, or too old; 404 if the webhook is disabled or does not exist; 409 if you resend while the same request is still being processed (wait for the first response); 422 if the format is wrong; and 429 if the record of accepted requests is full (10,000 within the window). Requests refused with 403 or 422 are not remembered, so you can fix them (or send the same request again unchanged).
- The record of accepted requests is kept in the server's memory. It is lost when GAKEI restarts, so a request received before the restart is accepted once more if it is still within the window (the same verdict is recorded twice, but its effect does not change).
- A `deny` withholds the image, just as when it is returned in a response (section 5).

Example with `curl` (put the key and the body in shell variables):

```bash
ts=$(date +%s)
sig=$(printf '%s.%s' "$ts" "$body" | openssl dgst -sha256 -hmac "$secret" -hex | sed 's/^.* //')
curl -X POST "https://gakei.example.com/api/mods/$webhook_id/verdicts" \
  -H 'Content-Type: application/json' -H "X-Gakei-Timestamp: $ts" \
  -H "X-Gakei-Signature: sha256=$sig" --data-binary "$body"
```

The webhook id is not shown on the "Mods" page. Get it from `webhooks[].id` in the response of `GET /api/settings/mods` (administrators only).

## 10. Python Mods

### Folder layout

Put one folder per Mod under `MODS_DIR` (default `DATA_DIR/mods`; see [configuration.md](configuration.md)).

```
data/mods/
  banned-words/
    gakei-mod.toml      # manifest
    main.py             # the manifest's module
    helper.py           # another module in the same folder (from . import helper)
```

- Manifests are read at startup. A Mod does nothing just by being there; it is imported when an administrator enables it on screen.
- **After adding or changing a Mod, restart GAKEI** (manifests are read at startup, and a Mod that has been imported is not reloaded).
- If a manifest is invalid or an import fails, that Mod is listed as "Load error", and startup continues.
- Folders whose names start with `.` or `_` are not read. If two Mods have the same id, the later one (in order of folder name) becomes a load error. A Mod with the same id as a bundled Mod is also a load error (the bundled one is used).

### Manifest (`gakei-mod.toml`)

```toml
id = "banned-words"                 # Required. Lowercase letters, digits, and ._- up to 64 characters (must start with a letter or digit)
name = "Banned word check"          # Required. A string or { ja = "...", en = "..." }. Up to 100 characters
version = "1.0.0"                   # Required. The Mod's version (for display)
api_version = 1                     # Required. Version of the calling convention. Currently 1
module = "main"                     # Required. A module in the folder (main.py or main/__init__.py)
events = ["ai.before_send"]         # Required. Events it can subscribe to (an administrator can narrow them on screen)
returns_verdicts = true             # Optional. Whether it returns verdicts for asset.ingested and run.finished. Default true

[settings.words]                    # A setting (optional; any number of them)
type = "string"                     # string / number / bool / path / secret
label = { ja = "禁止語(カンマ区切り)", en = "Banned words (comma-separated)" }   # a plain string also works
default = "internal only,confidential"     # A value that matches the type. A secret cannot have a default
```

- A setting's key must be a Python identifier (up to 64 characters).
- `secret` values are stored in `DATA_DIR/secrets.json` and never shown on screen or in API responses (only whether they are set).
- `path` is a string, and the screen takes it like any other string. Checking that it exists, for example, is up to the Mod.
- `returns_verdicts = false` marks a Mod that does not return verdicts, such as one that only exports files. "Wait for verdict" is not available for it (the switch is not shown, and sending `wait_for_verdict: true` through the API returns 422). If "Wait for verdict" was saved earlier, it is ignored and the Mod is called asynchronously. Verdicts it returns anyway, including ones sent with `submit_verdicts`, are discarded, not recorded, and GAKEI writes a note to the server log. This does not affect allow or deny for `ai.before_send`. Webhooks have no such setting, because GAKEI cannot know whether the receiver returns verdicts.
- If the name and labels are tables by language, the screen shows the one for its language (falling back to `ja`, then to the first value). The Mod's name in records is the `ja` one (or the first value if there is none).

On screen, you set the same things as for a webhook: enabled or disabled, the events to subscribe to and their filters, the order, the timeout, what to do on failure, and whether to wait for a verdict. You also set the values of the settings in the manifest.

### Function signatures

For each event you subscribe to, define an `async def` function in the module.

```python
from gakei_mod import Decision, Event, ModContext, Verdict

async def on_ai_before_send(event: Event, ctx: ModContext) -> Decision: ...
async def on_asset_ingested(event: Event, ctx: ModContext) -> list[Verdict] | None: ...
async def on_run_finished(event: Event, ctx: ModContext) -> list[Verdict] | None: ...
```

- `event` is the typed form of the envelope (section 3). `event.subject` is `BeforeSendSubject` / `AssetIngestedSubject` / `RunFinishedSubject`.
- The return value is the response (section 4): `Decision.allow()` / `Decision.deny("reason")`, or `Verdict(target=VerdictTarget(type="asset", id=...), verdict="flag", ...)`. You can also return dictionaries.
- Timeouts and exceptions are handled as in section 6, the same as for webhooks. If a function raises an exception for an asynchronous event, the delivery counts as failed and is retried.
- Functions run on GAKEI's event loop. Move synchronous work such as file access or heavy computation to a thread with `await asyncio.to_thread(...)`. Otherwise all of GAKEI stops while it runs.

### The public module `gakei_mod`

A Mod may use only the types and functions in `gakei_mod`. If a Mod imports GAKEI's internal modules (`app.…`), there is no guarantee that it will keep working in later versions.

Main contents: `Event`, `BeforeSendSubject`, `AssetIngestedSubject`, `RunFinishedSubject`, `ImageRef`, `Target`, `TextPart`, `Decision`, `Verdict`, `VerdictTarget`, `ModContext`, `ImageWithheld`, event name constants (`AI_BEFORE_SEND`, `ASSET_INGESTED`, `RUN_FINISHED`), lists of values (`PURPOSES`, `SOURCES`, `LOCALITIES`, `IMAGE_ROLES`, `VERDICTS`), `SCHEMA_VERSION`, `API_VERSION`.

### `ModContext`

| Member | Description |
|---|---|
| `mod_id` | This Mod's id |
| `settings` | Values of the settings in the manifest (values saved on screen override the defaults). `secret` values are included, so do not log them |
| `open_image(ref)` | Returns the bytes of the original image (`await`). Pass an `ImageRef` or an Asset id |
| `open_image_with_lineage(ref)` | Returns a PNG with embedded lineage, the same as a download ([ADR-0014](adr/0014-embedded-lineage-metadata.md)). The lineage covers what the image's creator can see. Originals that are not PNG, and images not saved yet (subscriptions that wait for a verdict, and tests), are returned unchanged |
| `get_run(run_id)` | Returns run information in the same form as the `subject` of `run.finished` (`None` if there is no such run) |
| `submit_verdicts(verdicts)` | Sends verdicts later (handled like the verdict API in section 9). Targets are limited to Assets and runs delivered to this Mod. You can keep the `ctx` you received and call this later. Returns the number recorded |
| `logger` | This Mod's logger (`gakei.mods.<id>`) |

If you try to open a withheld image (section 5), `open_image` and `open_image_with_lineage` raise `ImageWithheld`. The original no longer exists, so you can skip that image.

### Example: a minimal Mod that denies banned words

`data/mods/banned-words/gakei-mod.toml` is the manifest example above. `main.py`:

```python
from gakei_mod import Decision, Event, ModContext


async def on_ai_before_send(event: Event, ctx: ModContext) -> Decision:
    words = [w.strip() for w in str(ctx.settings.get("words") or "").split(",") if w.strip()]
    text = "\n".join(part.text for part in event.subject.text)
    for word in words:
        if word.lower() in text.lower():
            return Decision.deny(f"Contains the banned word '{word}'")
    return Decision.allow()
```

Once the files are in place, restart GAKEI, enable the Mod on the "Mods" page of the admin settings, and try it with "Send test" (the text in the dummy event is `GAKEI test event`).

### Dependencies

GAKEI does not install packages that a Mod depends on. If you need any, install them in the same Python environment as GAKEI.

- With `run.sh` / `run.bat`: `cd backend && uv pip install <package>`. Running `uv sync` removes them, so install them again afterwards.
- With Docker: build an image on top of the GAKEI one and install them there.

```dockerfile
# Pin the version you use (e.g. 0.y.z)
ARG GAKEI_VERSION=latest
FROM ghcr.io/zolgear/gakei:${GAKEI_VERSION}
USER root
RUN uv pip install --python /app/backend/.venv/bin/python requests
USER gakei
```

```bash
docker build -t gakei-with-mods .
# Put Mods in mods/ in the volume for DATA_DIR (/data), or change MODS_DIR
```

### Risks

- **A Python Mod runs inside the GAKEI process with the same permissions as GAKEI.** It can read and write the database, the images, and `secrets.json` (including API keys), and it can send data out. There is no sandbox.
- A badly written Mod can slow GAKEI down or crash it. Timeouts and exceptions are caught, but the Mod is not isolated.
- Only someone who can write files on the server can add a Mod (it cannot be done from the screen). Add only Mods whose code you have read and trust. Do not point `MODS_DIR` at a folder that other people can write to.

## 11. Bundled Mod: "Save to a local folder"

This Mod automatically writes generation outputs (and imported images, if you choose) to a folder you set. It is bundled with GAKEI and also serves as an example of a Python Mod (`backend/app/mods/builtin/local_export/`; it uses only `gakei_mod`). Its id is `local-export`. It is disabled by default. Enable it on the "Mods" page of the admin settings.

**The destination is a folder on the GAKEI server**, not on the user's PC.

- With Docker, set a path inside the container and mount a host folder at that path. The container runs as uid 10001, so make the mounted folder writable by that uid.

  ```bash
  docker run -d --name gakei -p 127.0.0.1:8000:8000 \
    -v gakei-data:/data -v /srv/gakei-export:/export \
    ghcr.io/zolgear/gakei:latest
  # Destination folder: /export
  ```

- To write to a shared file server or a synced folder, mount it on the server first.

Settings:

| Setting | Default | Description |
|---|---|---|
| Destination folder (`folder`) | None (required) | An absolute path on the server. Created if it does not exist |
| File name template (`filename`) | `{date}/{time}_{run_id8}_{index}.{ext}` | A path relative to the destination. Use `/` to make subfolders |
| Embed lineage in PNG files (`embed_lineage`) | On | Writes the same PNG as a download (ADR-0014). Originals that are not PNG are written unchanged |
| Write a JSON file with the run details next to each image (`write_json`) | Off | Writes the image information, the run information, and the event JSON to a file with the image's name and the extension `.json` |
| Also save imported images from these sources (`ingested_sources`) | Empty | The `asset.ingested` sources to save, separated by commas (e.g. `upload,url`). If empty, only generation outputs (`run.finished`) are saved. If you include `generated`, outputs are saved twice, because `run.finished` saves them too |

Placeholders for the file name template:

| Placeholder | Value |
|---|---|
| `{date}` | `2026-10-16` (the time of the event in the GAKEI server's local time; UTC by default in a Docker container) |
| `{time}` | `153012` (hours, minutes, seconds) |
| `{year}` `{month}` `{day}` | `2026` `10` `16` |
| `{run_id}` `{run_id8}` | The run's id and its first 8 characters (empty for imports without a run) |
| `{asset_id}` `{asset_id8}` | The image's (Asset's) id and its first 8 characters |
| `{sha256}` `{sha8}` | The image's sha256 and its first 8 characters |
| `{index}` | The number of the output within the run (from 0). 0 for imports |
| `{ext}` | `png`, `jpg`, `webp`, `gif` |
| `{provider}` `{model}` | The run's provider and model (empty for imports without a run) |
| `{source}` | Where the image came from (`generated` for `run.finished`) |

How files are written:

- In placeholder values, characters other than letters, digits, and `._-` become `_`, and leading `.` characters are dropped. A value can never produce `/` or `..`.
- The write fails if the template contains an absolute path, `..`, an empty folder name, or characters or names that Windows does not allow (`:` `*` `?` `CON` and so on). It also fails if the resulting path is outside the destination, including after following symbolic links.
- An existing file with the same name is never overwritten; `_1`, `_2`, and so on are added. If a file with the same content already exists, nothing is written (so a retry does not create duplicates).
- Data is written to a temporary file in the same folder, which then replaces the target (no half-written files are left).
- Withheld images (section 5) are not written.
- If a write fails (the destination is missing or not writable, the template is invalid, and so on), it is recorded as a failed delivery and retried. Check the failed deliveries on the "Mods" page of the admin settings.
- Writing a large image to a network folder can take longer than the default timeout (10 seconds). If it does, raise the timeout.
- This Mod does not return verdicts (`returns_verdicts = false` in its manifest), so "Wait for verdict" is not available. A failed write is never recorded as `deny` and never causes an image to be withheld.
- "Send test" really writes the dummy image (an 8×8 gray PNG) to the destination. Use it to check that the folder is writable.

## 12. Operational notes

- **Events contain information about the person who acted (id, email, display name), along with prompts and images.** Whether they may be sent to an external system is for your organization to decide, and by enabling a Mod the administrator makes that decision. Before enabling it, check how the destination handles the data (how long it is kept, who can access it).
- If you use `ai.before_send` with "Block" and the checking system goes down, generation, automatic titles and tags, the assistant, and remote embeddings in GAKEI also stop.
- If you apply `ai.before_send` to automatic titles and tags or to embeddings, every import sends a request to the checking system. Use the `purpose` filter to limit the scope.
- Withholding an image cannot be undone (section 5). External systems can be wrong, so choose the conditions for returning `deny` carefully.
- Register only endpoints inside your organization as webhook URLs. Use a long key that cannot be guessed, and if it leaks, replace it on screen.
