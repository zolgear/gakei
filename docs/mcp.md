# Use GAKEI from AI agents (MCP)

English | [日本語](ja/mcp.md)

GAKEI works as an MCP (Model Context Protocol) server. AI agents such as Claude Code can generate images, search your stock, and sort images into groups. The design is in [ADR-0023](adr/0023-mcp-server.md).

The endpoint is `/mcp` (Streamable HTTP) on the same server as GAKEI. You do not need to install another program.

## 1. Enable it

MCP is disabled by default. An admin enables it under "Admin settings" → "MCP" (`/settings/mcp`) and presses "Save" at the top of the page.

- **Hourly limit:** the number of runs that can be created through MCP. The default is 30. Set it to 0 to stop generation and allow only read operations such as search. Agents make repeated calls faster than people do, so use this limit to prevent runaway costs.
- The same page shows the endpoint URL and an example registration command.

## 2. Register it with an agent

### Personal mode (default, no authentication)

For Claude Code:

```bash
claude mcp add --transport http gakei http://127.0.0.1:8000/mcp
```

If you changed the port, adjust the URL.

### Authentication mode (`AUTH_MODE=oidc`)

Agents cannot use the browser sign-in, so they connect with an access token.

1. Under "User settings" → "Access tokens" (`/settings/access-tokens`), choose a name, an expiry, and an access level, and issue a token. The value is shown only once, when you issue it, so copy it right away.
2. Register the server with the token in a header.

```bash
claude mcp add --transport http gakei https://gakei.example.com/mcp \
  --header "Authorization: Bearer gakei_..."
```

- A token acts as the person who issued it, and that person is recorded as the one who ran the runs created with it.
- If a token leaks or is no longer used, revoke it on the same page.
- A token works only for `/mcp` and for `GET /api/assets/{id}/content`, which returns the image itself. It does not work for any other REST API (see "4. Passing images").

#### Expiry and access

You choose an expiry and an access level when you issue a token ([ADR-0023](adr/0023-mcp-server.md), section 11).

- **Expires in:** 30 days / 90 days (default) / 1 year / Never. After the expiry, both `/mcp` and the GET for the image itself return 401 with a message that the token has expired. You cannot extend the expiry later. To keep access, issue a new token and replace the old one. An expired token stays in the list, marked "Expired", until you revoke it. Tokens issued before this feature existed still never expire.
- **Access:** Full (default) / Read-only. Tokens issued before this feature existed are "Full".
  - A read-only token can use these tools: `get_capabilities`, `estimate_cost`, `get_run`, `list_runs`, `search_assets`, `find_similar_assets`, `get_asset`, `get_image`, `list_prompt_sets`, `list_groups`, and `create_download_url`. None of them change GAKEI's data.
  - It cannot use `generate_image`, `cancel_run`, `upload_image`, `create_upload_url`, `create_group`, or `move_to_group`. They do not appear in `tools/list`, and calling them returns a tool error. Give a read-only token to an agent that must not generate images (which costs money).
  - The GET for the image itself also works with a read-only token.
- For upload and download URLs issued with a token, GAKEI checks again when the URL is used that the token is still valid (neither revoked nor expired).

### Other agents

Any client that supports Streamable HTTP can use GAKEI once you register the URL (and the header in authentication mode). For clients that can register only stdio servers (such as through the Claude Desktop configuration file), use a relay such as `mcp-remote`.

```json
{
  "mcpServers": {
    "gakei": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "http://127.0.0.1:8000/mcp"]
    }
  }
}
```

## 3. Available tools

| Tool | What it does |
|---|---|
| `get_capabilities` | Returns the available providers, models, parameters, and sizes, and whether image embeddings (search by meaning, similar images) are available (`embeddings`) |
| `estimate_cost` | Estimates the cost (USD) before generating. Does not create a run |
| `generate_image` | Runs Generate or Edit (**this costs money**). Input images and masks are passed as Asset IDs. Returns the `run_id` as soon as the run is registered |
| `get_run` | Returns a run's status, outputs, estimated cost, what is left of the hourly limit, and the lineage graph (`lineage_mermaid`). Can also wait for completion (up to 25 seconds per call) |
| `list_runs` | Lists your recent runs (filter by origin, creation time, or status) |
| `cancel_run` | Cancels a queued run |
| `search_assets` | Searches the stock (keyword, kind, group, tag). `mode="semantic"` searches by meaning (closest first) |
| `find_similar_assets` | Returns images similar to one image, most similar first |
| `get_asset` | Returns an Asset's information, its primary parent, the run that generated it, and the lineage graph (`lineage_mermaid`) |
| `get_image` | Lets the agent see an image. Returns a JPEG or PNG in the response body, 1568px (default) or 512px on the long edge |
| `create_download_url` | Issues a download URL for the original, valid for 10 minutes and one use |
| `create_upload_url` | Issues an upload URL for sending a local image file, valid for 10 minutes and one use |
| `upload_image` | Imports an image (base64). For small images. For large ones, use `create_upload_url` |
| `list_prompt_sets` | Lists prompt sets |
| `list_groups` / `create_group` / `move_to_group` | List groups, create a group, and move Assets |

There are no tools for deleting things or changing settings. Do that in the UI.

**What a token can see:** in authentication mode, every tool works only with things created by the token's owner (the same as in the UI, ADR-0025). Other people's runs, images, groups, and prompt sets do not appear in searches or lists, and specifying their id returns a "not found" error. You can also specify only your own images as input and only your own groups as the output destination. The same applies when you use a token to get the image itself (`GET /api/assets/{id}/content`). Even an admin's token cannot see other people's things (only data from the time of personal mode is visible to admins).

- Outputs are returned as an Asset ID, the URL of the original, and a URL that opens the image in the UI. The only images included in the body are thumbnails (512px JPEG or PNG). For an agent to look at an image in detail, use `get_image`. When it needs the original for processing, use `create_download_url` (see "4. Passing images"). The URLs in results are for the user to open in a browser.
- `get_asset` returns transparency information measured from the original: `has_alpha` (whether there is an alpha channel) and `transparent_ratio` (the share of pixels with alpha < 255, from 0 to 1). It is hard to tell from a thumbnail whether an image is transparent, so use these to check that the background was made transparent.
- Runs created through MCP show "Origin: MCP" in the run details.

### Search by meaning and similar images

When "Embeddings" is enabled in the admin settings (ADR-0033), the two calls below are available. `embeddings.available` in `get_capabilities` tells you whether they are. When embeddings are disabled, the calls return an error.

- `search_assets(query="a beach at dusk", mode="semantic")`: uses image embeddings to return the images closest in meaning to the text, closest first. It also finds images with no prompt or tags. The `score` of each result is the cosine similarity. You can narrow the search with `kind`, `group_id`, `tag`, and `limit`. Without `mode`, this is the usual keyword search (newest first).
- `find_similar_assets(asset_id=..., limit=12)`: returns images similar to that image (not including the image itself). It returns an error if the embedding of that image has not been computed yet.

Models for which `embeddings.multilingual` is `false` (such as the default, OpenAI CLIP) understand only English, so write the query in English. What you can see is the same as for the other tools: other people's images do not appear in the results.

### How generation works

`generate_image` does not wait for completion. It returns the `run_id` and the status (such as `queued`) as soon as the run is registered. Wait for completion with `wait_seconds` in `get_run`. One call waits up to 25 seconds. If the run has not finished, the current status is returned, so repeat until it is `succeeded`, `failed`, or `canceled`. This avoids losing the `run_id` when the MCP client times out before it receives the response.

```text
generate_image(prompt="a lighthouse at dusk", params={"size": "1024x1024", "quality": "low"})
  → {"run_id": "…", "status": "queued", "quota": {"remaining": 29, …}, "cost": {…}}
get_run(run_id="…", wait_seconds=25)
  → {"status": "succeeded", "outputs": [{"asset_id": "…", "url": "…"}], …}
```

- If you lose a `run_id`, find it with `list_runs`. Example: `list_runs(origin="mcp", since="2026-09-28T10:00:00Z")`. It returns only runs created by you (the token's owner). In personal mode, every run counts as yours.
- With `wait=true`, `generate_image` itself also waits up to 25 seconds. The `run_id` is returned even if the wait ends before the run does.
- **Put the size in `params.size`** (`<width>x<height>`, such as `"1024x1024"`, or `"auto"`). The allowed range is in `providers[].size` in `get_capabilities`. Other parameters such as quality also go in `params`. `example_generate_image` in the result of `get_capabilities` is an example call that you can use as is.

### Estimated cost and what is left of the limit

- `estimate_cost(provider, model, params, n)` returns an estimated cost (USD) with the same calculation as the estimate in the UI. Without `params.quality` and `params.size` (or with `auto`), no estimate is possible: `total_usd` is `null`, and `unavailable_reason` gives the reason. If you also pass the input images (`input_asset_ids`) and the prompt, their tokens are counted too. Providers with no price list, such as ComfyUI, cannot be estimated.
- `cost` in run results (`generate_image`, `get_run`, `list_runs`) contains an estimated cost, only when it is known. For finished runs it comes from the actual usage, and for queued or running runs from an estimate based on the parameters (`basis` tells you which). Neither is the billed amount.
- Similarly, `quota` contains the hourly limit (`hourly_run_limit`), the number of runs in the last hour (`runs_last_hour`), and how many are left (`remaining`).

### Lineage graph (`lineage_mermaid`)

The results of `generate_image`, `get_run`, and `get_asset` include `lineage_mermaid`, a Mermaid `flowchart` string that shows how the image was made (ADR-0023, section 9). It lets an agent read how Assets and runs are related (which images were used, and which run made the result). Paste it anywhere that renders Mermaid to see it as a diagram.

- `get_run` (and `generate_image`): the input images and their ancestors → this run → the outputs. It goes back up to 3 generations of ancestors, counted from the outputs. A generate run with no input is just the run → the outputs. The inputs and the run are drawn even while the run is queued or running.
- `get_asset`: starts from that image and shows 3 generations of ancestors and 2 generations of descendants.
- Rounded boxes are Assets (images), and hexagons are runs (one API call each). Arrows point from input Asset → run → output Asset. Input edges are labeled with their role (`primary` = primary parent, `reference` = other input images, `mask`). The starting point has a thick border.
- IDs in labels are only the first 8 characters. The full IDs are in the comment lines at the top (`%% a1 = asset <ID>`), and you can pass them as they are to `input_asset_ids` and so on.
- Deleted items are marked "(deleted)". Lineage that was embedded in an image made on another GAKEI or in another environment (self-reported and unverified) is marked "(embedded, unverified)".
- If there is more beyond the generation limit, a note node "… older ancestors" or "… more descendants" is added. If the limit on the number of nodes (40) is reached, a `%% truncated:` comment and a note node are added.
- The graph is built with the same traversal as the lineage graph in the UI, so what you can see is also the same (only your own things in authentication mode).
- Text such as prompts is escaped as Mermaid entities (such as `#quot;`), so it cannot break the syntax.
- If you do not need the graph, pass `include_lineage=false`. `list_runs` does not include it.

```mermaid
flowchart LR
%% GAKEI lineage: (rounded box) = asset (image), {{hexagon}} = run (one API call); arrows go input asset -> run -> output asset. Full IDs are listed below.
%% r1 = run 256e44f9-5b16-46fd-926e-810c1f5782be
%% a1 = asset c7576914-11b3-4af0-87d0-61da1809cf9c
%% r2 = run 4c3b36a6-cbb0-437d-978d-11859d68ba87 (focus)
%% a2 = asset b56eeacc-342a-4a23-8f83-fd90701d4edb
    r1{{"run 256e44f9<br/>generate gpt-image-2.5-flare<br/>“a lighthouse at dusk”"}}
    a1("asset c7576914<br/>generated 1024x1024")
    r2{{"run 4c3b36a6<br/>edit gpt-image-2.5-flare<br/>“make it #quot;stormy#quot; #91;night#93; #124; with #lt;waves#gt;”"}}
    a2("asset b56eeacc<br/>generated 1024x1024")
    r1 -->|output| a1
    a1 -->|primary| r2
    r2 -->|output| a2
    classDef focus stroke-width:3px,stroke:#d9480f
    class r2 focus
```

(Example output of `get_run` after a generate and then an edit that received its output in `input_asset_ids`, using the FAKE provider)

## 4. Passing images

### Keep editing a result (pass the asset_id)

To edit an image that is already in GAKEI (an earlier result or an image in the stock), pass its `asset_id` directly in `input_asset_ids` of `generate_image`. You can use `outputs[].asset_id` from `get_run`, or the IDs in the results of `search_assets` and `get_asset`. There is no need to download the original and upload it again.

- Nothing has to be transferred, and the edit uses the original at full quality.
- The lineage (which image was used) stays in GAKEI. If you upload the image again, it is imported as a separate image and the lineage is not connected.
- Use uploads only for images that are not in GAKEI yet (local files, or images made or processed outside GAKEI).

The MCP server and tool descriptions say this too, so agents normally choose this way.

### Send a local image (upload URL)

`upload_image` takes the image as base64 in the tool arguments, so an image of several MB uses a large number of the agent's tokens. For local files, issue a URL with `create_upload_url` and send the file itself with curl or a similar tool.

```bash
# Send to the upload_url in the result of create_upload_url (valid for 10 minutes and one use)
curl --fail-with-body -X PUT --data-binary @image.png \
  'http://127.0.0.1:8000/api/uploads/<token>'
# multipart also works
curl --fail-with-body -F file=@image.png 'http://127.0.0.1:8000/api/uploads/<token>'
```

- The response is JSON and contains an `asset_id`. Pass it in `input_asset_ids` of `generate_image`.
- The URL itself is the authorization, so no `Authorization` header is needed. The creator of the imported image is the user who issued the URL.
- A used or expired URL returns 410, and a URL that does not exist returns 404. If an upload is rejected, for example because the file is not an image or is too large (the limit is the same as for uploads in the UI), you can use the URL again until it expires.
- If you revoke the access token used to issue a URL (or it expires), unused URLs issued with that token stop working too. While MCP is disabled, they return 404.
- When authentication is enabled, GAKEI also checks at the time of the upload that the person who issued the URL is still allowed to sign in (the domains allowed to sign in). If not, it returns 404. A URL issued by someone whose domain was removed does not work, even before it expires.
- There is no feature that makes the server fetch a URL you specify (`upload_from_url`). It would be a hole that reaches any URL inside the LAN.

### Let the agent see an image (`get_image`)

`get_image(asset_id, size)` returns the image in the body of the MCP response. As long as MCP is connected, the agent can see it wherever the agent runs, even in the cloud.

- `size` is `"large"` (default; 1568px on the long edge, the most that Claude can see in detail) or `"small"` (512px on the long edge). If the source image is smaller, it is not enlarged.
- Images with transparency (any pixel with alpha < 255) are returned as PNG, others as JPEG. WebP is not used because some clients cannot handle it (the same goes for the thumbnails in tool results).
- To keep the response within about 1MB (Claude Desktop does not accept tool results that are too large), GAKEI lowers the quality of a JPEG or the size of a PNG. The width and height actually returned are in `width` / `height` in the result.
- This is for viewing and is not the original. A 4K original is never put in the body.

### Get the original (`create_download_url`)

When you need the original for processing, issue a URL with `create_download_url(asset_id)` and fetch it with a tool that runs locally, such as curl.

```bash
# Fetch from the download_url in the result of create_download_url (valid for 10 minutes and one use)
curl --fail -o image.png 'http://127.0.0.1:8000/api/downloads/<token>'
```

- The URL itself is the authorization, so no `Authorization` header is needed. The agent (the model) can fetch the image without knowing the access token.
- The content is the same as "Download original" in the UI. PNGs have their lineage embedded ([ADR-0014](adr/0014-embedded-lineage-metadata.md)).
- URLs that are used, expired, or do not exist all return 404. At the time of the download, GAKEI also checks that the person who issued the URL is still allowed to sign in (the domains allowed to sign in), that they can see the image (ADR-0025), and that MCP is enabled. If any of these fails, it returns 404. If you revoke the access token used to issue the URL (or it expires), URLs issued with that token stop working too.
- GAKEI does not issue long-lived signed URLs, because anyone could open one if it leaked. This URL is limited to 10 minutes and one use, which keeps the risk at about the same level as an upload URL.

### Tools running in the cloud cannot reach GAKEI

The `url` and `viewer_url` in results, upload URLs, and download URLs all point to the GAKEI server. As long as GAKEI is inside your LAN (or on `127.0.0.1`), tools that the agent runs in the cloud (web fetch, cloud code execution, and so on) cannot reach them.

- To just **see** an image, use `get_image`. It is part of the MCP response, so it arrives anywhere.
- To **process** the original, get a URL with `create_download_url` and fetch it with a tool that runs on the user's PC (Bash in Claude Code, local curl, and so on).
- There is no way to hand the original to code execution running in the cloud. MCP responses have a size limit, and originals cannot be put in the body.

### Get the full-size image (access token)

You can get the original from the `url` in a result (`/api/assets/{id}/content?variant=original`). In personal mode, no authentication is needed. In authentication mode, send the same access token as for `/mcp`.

```bash
curl --fail -H "Authorization: Bearer gakei_..." -o output.png \
  'https://gakei.example.com/api/assets/<asset_id>/content?variant=original'
```

- The token is accepted only for this GET, which returns the image itself. It does not work for any other REST API.
- A revoked or expired token returns 401. A read-only token works too. While MCP is disabled, you cannot fetch images with a token.
- GAKEI does not issue time-limited signed URLs for this, because anyone could open one if it leaked. A token can be stopped by revoking it.

## 5. Notes

- **Exposure:** `/mcp` in personal mode has no authentication. Keep the default of listening on `127.0.0.1`. To expose it to a LAN or the internet, use authentication mode ([auth.md](auth.md)).
- **Calls from a browser:** as protection against DNS rebinding, calls with an `Origin` header are rejected unless it is GAKEI's own origin. If you serve GAKEI under a host name and use an MCP client that runs in a browser, set `PUBLIC_BASE_URL` ([configuration.md](configuration.md)).
- **The limit is a safeguard:** the limit counts runs across the whole instance, not per user. Simultaneous calls can exceed it by a few runs.
