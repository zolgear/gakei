# ADR-0023: MCP server (operating GAKEI from external AI agents)

**Status:** Proposed
**Date:** 2026-09-28

On 2026-09-28 the user approved the range of tools (section 3) and the access token method (section 2), and set the default limit to 30 (section 5).

## Context

AI agents such as Claude Code and Claude Desktop can call the tools of an MCP (Model Context Protocol) server once that server is registered. GAKEI has a REST + OpenAPI API, but for an agent to use it, either the user has to explain how to use the API, or the agent has to read the OpenAPI schema and build HTTP requests. With MCP, a single setting on the agent's side is enough to "generate images in GAKEI, search the stock, and organize images into groups".

On the other hand, agents call faster than people, and repeatedly. Generation costs money, so there has to be a mechanism that keeps large numbers of images from being generated without anyone intending it. Authentication mode (ADR-0019) signs in with a browser cookie, so agents also need a means of authentication.

Issue [#7](https://github.com/zolgear/gakei/issues/7). Running an agent inside GAKEI (a host-side agent) is [#8](https://github.com/zolgear/gakei/issues/8) and is outside the scope of this ADR.

## Decision

### 1. Scope and form

- **GAKEI itself becomes an MCP server.** A Streamable HTTP MCP endpoint, `/mcp`, is hosted in the existing FastAPI app. No separate process or stdio server is made.
- The implementation uses the official Python SDK (`mcp`). It runs in the mode that keeps no sessions (stateless), so that agents do not need to reconnect after the process restarts.
- Tools do not call the REST API over HTTP; they directly call the same domain functions as REST. To avoid writing validation twice, processing that is in the REST handlers (for example, validation when creating a Run) is moved into domain functions and used from both.
- **Disabled by default.** `/mcp` responds only when it has been enabled under "MCP" in the admin settings (404 while disabled).

### 2. Authentication

| Mode | Authentication of `/mcp` |
|---|---|
| Personal mode (`AUTH_MODE=none`) | None. Runs as the implicit administrator, like REST. Relies on the default listening address being `127.0.0.1` |
| Authentication mode (`AUTH_MODE=oidc`) | **Access token** (`Authorization: Bearer <token>`). Cookies are not accepted |

- Users issue access tokens in the user settings (giving each a name. The value is shown only once, when it is issued). The DB stores only a SHA-256 hash, and tokens can be revoked. A token acts as the user who issued it, and that user also becomes the person who ran the Run (`created_by_user_id`).
- Only `/mcp` accepts tokens. Whether to extend tokens to the REST API will be decided when it becomes necessary.
- As a measure against DNS rebinding, when there is an `Origin` header, `/mcp` refuses with 403 unless one of the following applies (recommended by the MCP specification). Calls without `Origin` (agents that are not browsers) are let through.
  - It matches the origin of `PUBLIC_BASE_URL`.
  - It has the same host:port as the `Host` header, and the host is an IP address or `localhost`. A plain match on a host name is not allowed (because in rebinding, both `Origin` and `Host` are the attacker's domain name). When GAKEI is published under a host name and used by an MCP client that runs in a browser, set `PUBLIC_BASE_URL`.
  - **Added 2026-10-19:** this check is now shared with REST (`origin_allowed` in `app/http_guard.py`. See the addition of the same date in ADR-0019, section 2). REST checks only updating requests, in an app-wide middleware, while `/mcp` still checks all methods itself, including GET. Host names listed in `ALLOWED_HOSTS` are also allowed when they match `Host`, like IP addresses and `localhost`. In personal mode, `Host` itself is checked before this (421 for an unknown host name).
- The SDK's transport security (an allow list for Host/Origin) is not used. Some people open GAKEI by its LAN IP, and the host names it listens on cannot be listed in advance (decided during implementation, 2026-09-28).

```
api_token(
  id UUID PK,
  user_id UUID NOT NULL FK app_user.id,
  name VARCHAR(100) NOT NULL,
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL,
  last_used_at TIMESTAMPTZ NULL,
  revoked_at TIMESTAMPTZ NULL
)
```

### 3. Tools

| Tool | Content |
|---|---|
| `get_capabilities` | Available providers, models, parameters, and sizes (the same information used to build the form) |
| `generate_image` | Creates a Generate / Edit Run. The input is Asset IDs (up to 16), the Asset ID of a mask, and a group ID. By default it waits for completion (with an upper limit) and returns the outputs |
| `get_run` | The state and outputs of a Run. Can wait for completion for a given time |
| `cancel_run` | Cancels a waiting (queued) Run (the same as canceling in REST. A running Run is not stopped) |
| `search_assets` | Searches and lists the stock (keyword, kind, group, number of results) |
| `get_asset` | The metadata of an Asset, its primary parent, the Run that generated it, and a thumbnail |
| `upload_image` | Imports an image as an Asset (so that a local image on the agent's side can be used as Edit input) |
| `list_prompt_sets` | The list of prompt sets and their contents |
| `list_groups` / `create_group` / `move_to_group` | Listing and creating groups, and moving Assets (ADR-0022) |

- **Deleting and changing settings are not provided.** Deleting Assets, groups, and prompt sets, editing prompt sets, and changing the admin settings are done on screen. Nothing should be lost through an agent's mistake.
- Soft-deleted Runs and Assets are returned by `get_run` / `get_asset` with `deleted: true` (the same as the details in REST. Aligned on 2026-10-06 through the tests for discrepancies in Issue #82).
- The tool descriptions say that generation costs money. MCP tool annotations (whether a tool is read-only, whether it is destructive) are also added.

### 4. Passing images (consistency with ADR-0004)

- **Outputs are returned as Asset IDs and URLs.** The URLs point to the original, `GET /api/assets/{id}/content`, and to the viewer on screen (based on `PUBLIC_BASE_URL` if set, otherwise on the request URL). In authentication mode, fetching this URL needs a browser sign-in (because tokens are accepted only by `/mcp`). The agent only shows the URL to the user and cannot fetch the contents of the original.
- The only image placed in the body is a **thumbnail (512px WebP)**. It is there so that the agent can check the result visually. 4K originals and previews are not returned as base64. A tool argument can turn the thumbnail off.
- `upload_image` accepts a base64 image (because there is no other way to pass an image in an MCP tool call). The server decodes it and runs it through the same ingestion as a normal upload (`ingest`), and no base64 goes into the DB. The size limit is the same as for REST uploads.

### 5. Generation limit and records

- The admin settings have a **limit on Runs created through MCP (number per hour)**. The default is 30. Setting it to 0 stops generation through MCP, and only the read tools can be used. A call over the limit returns an error without creating a Run (like a 409 in REST, this does not clutter the provenance). The limit is a count for the whole instance, not per user. Deleted Runs are counted too, and Runs created on screen are not. The Run is created after counting, so simultaneous calls can exceed the limit by a few (it is not a strict limit but a brake to stop a runaway).
- Runs created through MCP record where they came from. `run.origin` (`NULL` is the screen, `mcp`) and `run.api_token_id` (authentication mode only) are added. They are provenance columns written only once, at creation, and follow the append-only rule of ADR-0003. The run details show "Origin: MCP".

### 6. Screens

- **Admin settings → "MCP":** enabled / disabled, the limit per hour, the URL to connect to, and an example of registering it in Claude Code (`claude mcp add --transport http gakei <URL>`).
- **User settings → "Access tokens" (authentication mode only):** issue (give it a name; the value is shown only once, to be copied), list (name, creation date and time, last used date and time), and revoke.
- **Run details:** when a Run came from MCP, say so.

### 7. Amendments based on feedback from actual use (2026-09-28, approved by the user)

Comments on Issue #7 reported problems found in actual use. The responses were decided as follows, and they take precedence over the sections above.

1. **Generation returns immediately.**
   - `generate_image` returns the `run_id` and the state as soon as the Run is registered (by default it does not wait for completion).
   - Completion is awaited with `get_run(wait_seconds)`. One wait is limited to about 25 seconds at most, shorter than the timeout of typical MCP clients.
   - `list_runs` is added, for finding recent Runs one has created. It can be filtered by where the Run came from (`origin`), creation time (`since`), and state. ~~By default it returns only Runs one has created (`created_by=me`), and with `anyone` it also returns everyone's Runs (everyone can view everything. ADR-0019).~~ Changed on 2026-09-28 by ADR-0025: the `created_by` argument was removed, and it always returns only Runs created by oneself (the owner of the token). The other tools, too, handle only what the owner of the token can see.
   - `idempotency_key` is not added. The `run_id` is returned immediately, so it hardly ever happens that a timeout leads to running again and generating twice.
2. **Issue a URL for uploads.**
   - `create_upload_url` is added. It returns an upload URL that is valid for 10 minutes and for a single use. The client sends the body of the image as it is, with curl or similar.
   - The import is the same as a normal upload (`ingest`). The creator is the user who issued the URL.
   - Unused URLs are kept in the DB and become invalid when they expire.
   - The URL contains an unguessable token, and the DB stores only its hash.
   - If the import fails (not an image, too large), the URL is not marked as used, and the image can be sent again before the expiry (decided during implementation).
   - The base64 `upload_image` stays, for small images.
   - `upload_from_url` (the server fetches a given URL) is not built, because it would be a hole that reaches any URL inside the LAN (SSRF).
3. **Let the image itself be fetched with a token.**
   - `GET /api/assets/{id}/content` accepts an access token (`Authorization: Bearer`) in addition to the cookie.
   - Only this GET, which fetches the image itself, accepts it; it is not extended to other REST APIs. "Only `/mcp` accepts tokens" in section 2 is amended to this extent.
   - While MCP is disabled, this GET does not accept tokens either (tokens are for MCP. Decided during implementation).
   - Signed URLs with an expiry are not adopted, because anyone can open the URL if it leaks. A token can be stopped with the existing revocation mechanism.
4. **Return information about transparency.** `has_alpha` and the proportion of transparent pixels (alpha < 255) are added to `get_asset`.
5. **State where size is specified.** `get_capabilities` and the tool description say that `size` goes in `params.size`.
6. **Return an estimate of the cost, and what remains of the limit.**
   - `estimate_cost(provider, model, params, n)` is added. It uses the existing cost estimate (the same calculation as the estimate on screen).
   - Run results include a cost estimate only when it is known.
   - The results of generation tools and Runs include how many remain of the hourly limit.

### 8. Letting agents see images and take out originals (2026-09-29, approved by the user)

When GAKEI was used from Claude Desktop (through mcp-remote), Claude could not see the generated images. In some cases it could GET the URL, but not in the following cases.

- When Claude fetches it with a tool that runs in the cloud (web fetch, code execution in the cloud). It cannot reach a GAKEI inside the LAN.
- In authentication mode. The token is in the mcp-remote configuration, and the agent (the model) does not know it, so it cannot add `Authorization`.

Also, even when Claude does not need to see the image, the original is sometimes needed for further processing. So a path for seeing and a path for taking out the original are provided separately. This takes precedence over sections 4 and 7.

1. **Add `get_image(asset_id, size)` (for seeing).**
   - It returns the image in the body of the MCP response (`ImageContent`). As long as MCP is connected, an agent can see it wherever it runs.
   - `size` is chosen from 1568px on the long side (the default, and the upper limit at which Claude can see an image in detail) and 512px. If the source image is smaller, it is not enlarged.
   - Images with transparency are returned as PNG, others as JPEG. To keep the response under about 1 MB, the quality is lowered for JPEG and the dimensions for PNG (because Claude Desktop does not accept tool results that are too large).
   - 4K originals are still not placed in the body (section 4).
2. **Return thumbnails as JPEG / PNG.** The 512px thumbnail attached by each tool is JPEG / PNG under the same rules as item 1, instead of WebP, because some clients cannot handle WebP.
3. **Add `create_download_url(asset_id)` (for taking out the original).**
   - It returns a download URL for the original that is valid for 10 minutes and for a single use. `Authorization` is not needed, so even if the agent does not know the token, a tool that runs locally (curl or similar) can fetch it.
   - It is made the same way as the upload URL (section 7, item 2). The URL contains an unguessable token, and the DB stores only its hash. Expired and used URLs return 404.
   - At the time of the fetch, too, GAKEI checks that the user who issued the URL can see the Asset (ADR-0025) and that MCP is enabled.
   - The response is the same as `GET /api/assets/{id}/content?variant=original&download=1` for the original (for a PNG, lineage is embedded. ADR-0014).
   - Section 7, item 3 said "signed URLs with an expiry are not adopted" because anyone could open a long-lived URL if it leaked. This URL is limited to 10 minutes and a single use, which keeps the risk at about the same level as the upload URL.
4. **Correct the descriptions.** The MCP description (instructions) and the tool descriptions say the following.
   - The URLs returned are for the user to open in a browser. If the agent tries to fetch them with a tool that runs in the cloud, it cannot reach a GAKEI inside the LAN.
   - To see an image, use `get_image`. For an original to process, get a URL with `create_download_url` and fetch it with a tool that runs locally.
   - As long as GAKEI is inside the LAN, there is no way to pass an original to code execution in the cloud (because MCP responses have a size limit). This constraint is also written in `docs/mcp.md`.

### 9. Returning the lineage as a Mermaid graph (2026-09-29, a trial at the user's request)

To make it easier for agents to understand GAKEI's nodes (the bipartite graph of Assets and Runs. ADR-0003) and the relations between images (which image was the source, and which Run made it), a lineage graph in Mermaid format is attached to results.

- `lineage_mermaid` (a string with a Mermaid `flowchart`) is added to the results of `get_run` (including the result of `generate_image`) and `get_asset`.
  - `get_run`: the input Assets of the Run (and a few generations of their ancestors) → Run → output Assets.
  - `get_asset`: a few generations of ancestors and descendants of the Asset.
- The graph is made with the same traversal as the lineage graph on screen (`build_asset_lineage`), with the same visibility (ADR-0025). The number of generations and nodes has a small limit, and when the graph is cut off, a note in the graph says so.
- Assets and Runs are drawn with different shapes, and edges carry the role of the input (primary parent, reference, mask). Node labels have a short ID and the main points (for an Asset, its kind and size; for a Run, the operation, the model, and the beginning of the prompt), and comment lines (`%%`) map them to the full IDs. This is so that the agent can pass an ID straight to the next tool (such as `input_asset_ids` of `generate_image`).
- An argument can leave it out (it is attached by default).

### 10. Search by text and similar images (added 2026-10-03, ADR-0033)

- `mode` (`keyword` / `semantic`, default `keyword`) is added to `search_assets`. `semantic` uses image embeddings and returns results in order of closeness in meaning.
- A read-only tool, `find_similar_assets` (`asset_id`, `limit`), is added.
- The visibility (ADR-0025) is the same as in REST. While embeddings are disabled, `get_capabilities` reports that they cannot be used, and `semantic` and `find_similar_assets` return an error.

### 11. Expiry of access tokens, and read-only tokens (2026-10-06, Issue #82)

An access token has no expiry until it is revoked, and it can do everything the user who issued it can do. To limit the harm when a token given to an agent leaks, or when an agent that should only view things generates (and costs money), an expiry and a permission can be chosen when a token is issued. This section takes precedence over the table and the description of tokens in section 2.

1. **Choose an expiry.**
   - When issuing, choose from **30 days / 90 days (default) / 1 year / Never**.
   - A token past its expiry is not accepted, the same as a revoked token (401 both for `/mcp` and for the GET of the image itself). The text of the response makes clear that the token has expired.
   - The expiry is decided when the token is issued and is not extended later. To extend it, issue a new token (so that there is an occasion to replace the value).
   - Tokens issued before this section existed are still treated as having no expiry.
   - The list shows the expiry. Expired tokens stay in the list, marked "Expired", until they are revoked.
2. **Choose a permission.**
   - When issuing, choose from **Full (default) / Read-only**. Tokens issued before this section existed are "Full".
   - The following tools can be used with a read-only token. None of them changes GAKEI's data.
     - `get_capabilities`, `estimate_cost`, `get_run`, `list_runs`, `search_assets`, `find_similar_assets`, `get_asset`, `get_image`, `list_prompt_sets`, `list_groups`
     - `create_download_url` (it creates a row for a single-use URL, but it is for reading the original)
   - The tools that cannot be used are `generate_image`, `cancel_run`, `upload_image`, `create_upload_url`, `create_group`, and `move_to_group`. With a read-only token they are not listed in `tools/list`, and calling one returns a tool error (even if a tool cannot be removed from the list, the refusal always happens). When a new tool is added, decide which side it belongs to (by default, only "Full" tokens).
   - The GET of the image itself (section 7, item 3) can also be used with a read-only token.
3. **Records and display.**
   - `expires_at` (NULL means no expiry) and `scope` (`full` / `read`) are added to `api_token`. Both are written only once, when the token is issued.
   - The expiry and the permission are added to the issuing form under "Access tokens" in the user settings, and both are shown in the list.
   - For upload URLs and download URLs issued with a token, GAKEI also checks at the time of use that the token is valid (neither revoked nor expired), the same way revocation is checked now.
4. **Personal mode does not change.** Personal mode (`AUTH_MODE=none`) does not use tokens, so this section does not apply to it. To stop generation, set the hourly limit to 0, as before (section 5).

## Options Considered

### Option A: An MCP server in a separate process (stdio) calls the REST API
**Pros:** GAKEI itself is not touched. It runs on the agent's PC, so it can read local file paths directly.
**Cons:** There is one more thing to distribute, and users have to prepare a Python environment and configuration. Authentication (a token) for calling REST is needed anyway. Even when GAKEI is on a server, it has to be installed on each PC.

### Option B: Host a Streamable HTTP `/mcp` in GAKEI itself (adopted)
**Pros:** No additional installation; registering the URL is all it takes. Domain functions can be called directly, so validation and records are the same as on screen.
**Cons:** Local images on the agent's side have to be sent as base64. `mcp` is added to GAKEI's dependencies.

### Authentication: OAuth from the MCP specification, or access tokens
The MCP specification defines authorization with OAuth 2.1, and an agent can get a token by having the user sign in with a browser. However, GAKEI would have to act as an authorization server (or as a front for the IdP), and only some agents support it. Start with fixed access tokens, which any agent can use, and add OAuth when it becomes necessary.

## Trade-off Analysis

The deciding factor is "that users can use it without installing anything", so Option B is adopted. In exchange, local images are sent as base64, but not many images are used as input for generation. Runaway costs are held down by three things: being disabled by default, the hourly limit, and recording where a Run came from. Deletion is not provided because mistakes through MCP happen more easily than mistakes on screen and are harder to notice.

## Consequences

- Agents can use GAKEI's generation and stock. What they generate stays in the lineage and the provenance, the same as what is made on screen.
- `mcp` is added to the dependencies.
- Authentication mode gains access tokens (`api_token`). A leaked token is stopped by revoking it.
- Runs gain `origin` and `api_token_id` (existing Runs are `NULL` = the screen).

## Action Items

1. [x] Move the validation for creating Runs from the REST handler into a domain function
2. [x] `/mcp` (Streamable HTTP, stateless) and the tools, and the admin settings for enabling / disabling and the limit
3. [ ] `api_token` and the access token screen in the user settings (authentication mode)
4. [ ] `run.origin` / `run.api_token_id` and showing them in the run details
5. [x] `docs/mcp.md` (how to connect, with examples for Claude Code and Claude Desktop) and a sentence in the README
6. [x] The amendments in section 7 (generation that returns immediately and `list_runs`, upload URLs, token authentication for the image itself, transparency information, the description of size, cost estimates and what remains of the limit)
7. [x] Section 8 (`get_image`, thumbnails as JPEG / PNG, `create_download_url`, corrected descriptions)
8. [x] Section 9 (`lineage_mermaid`)
9. [x] Section 11 (expiry of access tokens, and read-only tokens)
