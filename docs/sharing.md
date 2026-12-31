# Share links (no sign-in)

English | [日本語](sharing.ja.md)

Share links show a generated image to people who are not signed in, together with its prompt, its parameters, and the images it was edited from (its lineage). Anyone who knows the link (`/s/{token}`) can view it. The design is in [ADR-0029](adr/0029-public-share-links.md).

This is not a way for users of the same GAKEI to show images to each other. In authentication mode, users see only their own images (ADR-0025).

## 1. Enable it

Share links are disabled by default. An admin enables them under "Admin settings" → "Public share links" (`/settings/share-links`) and presses "Save" at the top of the page.

- While the feature is disabled, the controls for creating a share do not appear, and no existing share link opens (404). "Share links" in the user settings (the list of your own shares) is hidden too. The share records are kept. When you enable the feature again, links that were not revoked open again, and you can list and revoke them.
- **If you use personal mode (`AUTH_MODE=none`), be sure to read "4. Expose shares in personal mode".** Personal mode has no authentication. If you put the server on the internet as it is, everything is visible, including images you did not share.

The URL of a link is `{PUBLIC_BASE_URL}/s/{token}`. Without `PUBLIC_BASE_URL`, GAKEI builds the link from the URL that was open in the browser when you created the share (for example, `http://127.0.0.1:8000`). To give outside people a link they can open, set `PUBLIC_BASE_URL` to the URL that is reachable from outside, such as `https://share.example.com` ([configuration.md](configuration.md)).

## 2. Share an image

1. In the viewer (the screen with an image open), press "Share".
2. Choose the scope.
   | Scope | Images included |
   |---|---|
   | This image | Only that image |
   | With ancestors | That image and the images it was edited from, followed back through the parents (including masks and reference images used as input) |
   | Ancestors and descendants | All of the above, plus the images made from that image (toward the children) |
3. Choose whether to turn on "Allow viewing and downloading the original" (on by default). When it is off, viewers get only the preview (2048px on the long edge).
4. The dialog shows the number of included images and their thumbnails. Check that they are all fine to show outside, then press "Create link".
5. Copy the link and give it to the other person.

- The scope is fixed when you create the share. Descendants made later are not added automatically. To include them, create a new share.
- You can create any number of shares from the same image, with different scopes and different settings for the original.
- The lineage follows only images that the person sharing can see. Lineage that was embedded in an uploaded PNG ("Embedded", ADR-0014) and images from another GAKEI are not included. Sibling images made by the same run (the other outputs when `n` is 2 or more) are neither ancestors nor descendants, so they are not included either.
- Links do not expire. They stay valid until you revoke them.

### What the share page shows

- Pan and zoom the image in the viewer on the left. The panel on the right shows the image's title, when it was created, and the prompt and parameters of the run that made it.
- If the scope is "With ancestors" or "Ancestors and descendants", a lineage graph appears at the bottom of the panel. As in the normal UI, the primary parent has a solid line, and references and masks have dashed lines. Press an image node to open that image. Press a Generated (run) node to switch the panel to that run's details. You can also open them with "View Generated details" in the image information.
- The run details show the prompt, the final prompt (the prompt that Prompt Enhancer or a similar node produced at run time in ComfyUI, ADR-0030), the operation (generate or edit), the model, the parameters, the creation time, and thumbnails of the inputs and outputs. Inputs are split into "Primary parent" and "References" (masks, sketches, and the second and later input images). Only images included in the share appear as inputs or outputs. For images outside the scope, not even the number is shown. Press a thumbnail to open that image in the viewer.
- For an edit run whose primary parent and output are both in the share, "Compare with original" shows a comparison in place of the viewer (side by side or with a slider; only the slider on narrow screens). If the share does not allow originals, the comparison also uses previews only.
- While run details are open, the URL is `/s/{token}/runs/{run_id}`, and that link opens the details directly. The URL of a run that is not in the share (including failed and canceled runs) shows "This link is not valid", like any other invalid link. Selecting an image does not change the URL (it stays `/s/{token}`).
- "Expand" on the lineage graph shows only the graph, full screen. The URL is `/s/{token}/lineage`, and that link opens it directly. The node thumbnails are larger, and the whole lineage fits the screen when it opens. Press an image node to open that image in the viewer, or a Generated node to open that run's details. "Back to viewer" returns to the normal layout.

## 3. List and revoke

When the feature is enabled, "User settings" → "Share links" (`/settings/shares`) lists the shares you have created (starting image, scope, whether the original is allowed, when it was created, when it was last opened, and how many times it was opened).

- "Copy link" copies the link again (the token is stored as is in the database).
- "Revoke" stops the link from opening. This cannot be undone. If you share the same image again, it gets a new link.
- You can see only the shares you created. Admins cannot see or revoke other people's shares either. Shares created in personal mode (with no recorded creator) are visible to admins after you switch to authentication mode (the same rule as in ADR-0025).
- If you later delete an image that is in a share, it also disappears from the share page. If you delete the starting image, the share itself no longer opens. It stays in the list, so you can still revoke it.
- While the feature is disabled, the list is not available (the "Share links" item itself is hidden). Enable the feature again to list and revoke shares. While it is disabled, no link opens.

## What is shown and what is not

Shown:

- The images (thumbnails and previews; originals only if you allowed them when sharing)
- The images' titles (ADR-0024) and creation times
- The prompt, model, operation (generate or edit), and parameters (size, quality, and so on) of the runs that made the images
- The lineage graph of the included images, if the scope is "With ancestors" or "Ancestors and descendants"
- Run details (prompt, final prompt, operation, model, parameters, creation time, and the inputs and outputs included in the share), and "Compare with original" for edits
- The parameters of ComfyUI runs, including `comfyui_*`: the whole graph sent to ComfyUI, the file names of input images, the workflow id, the seeds used, and so on. They are shown even if the share does not allow originals. Nested values such as the whole graph appear as collapsed JSON (revised 2026-10-01; ComfyUI itself embeds the workflow in the full-size PNG, so the full-size image gives away the same information). Values that look secret are hidden, however (see "Values that look secret" below)

Not shown:

- The name, email address, avatar, or user id of the person who ran or uploaded something
- Cost and usage, accepted/rejected marks, groups, and tags
- Images not included in the share (not even in the graph). Run inputs outside the scope are not shown either
- Generation metadata that other tools embedded in an image (ADR-0018)
- Failed runs and canceled runs
- For runs other than ComfyUI, parameters that are not a string, number, or boolean, and parameters whose value contains an id (UUID) or an image hash (sha256)
- Lineage in downloaded originals: PNGs downloaded from a share page do not have lineage (ADR-0014) embedded

### Values that look secret (ComfyUI)

Some custom nodes take API keys and similar values directly as node inputs. For ComfyUI runs, GAKEI checks each node's inputs in the graph it sent, and the exposed parameters. Values that look secret are replaced with `***`. The input names stay visible.

- A value looks secret if the input's name matches a word such as `api_key`, `token`, `secret`, `password`, `credential`, `authorization`, `bearer`, `access_key`, or `private_key` (different words such as `max_tokens` do not match), or if the value has the form of a well-known API key (`sk-…`, `hf_…`, `ghp_…`, `AKIA…`, `AIza…`, `Bearer …`, and so on).
- For the images of such a run, **the original is not served** even if the share allows originals. Viewers get only the preview: they cannot download the original, and comparisons do not switch to it. ComfyUI embeds the graph it received in the full-size PNG, so the value could be read from the original.
- The check is a guess, so it can miss secrets. Avoid sharing images from workflows that have keys written directly in their inputs. The same check also shows a warning when you register a workflow.

The share page and its API responses carry `X-Robots-Tag: noindex` and `Referrer-Policy: no-referrer`. The images use `Cache-Control` with `private, max-age=300`, so after you revoke a link, an image can remain in a viewer's browser for up to 5 minutes.

## 4. Expose shares in personal mode

Personal mode (`AUTH_MODE=none`) has no authentication. If you put the server on the internet as it is, anyone can access and operate everything: images you did not share, prompts, and the settings pages (including saving an API key). **Expose only the paths that the share page needs.** Use a reverse proxy to pass only the following paths to GAKEI, and return 404 for everything else.

| Path | Purpose |
|---|---|
| `/s/*` | The share page (UI) |
| `/api/public/*` | The share page's API and image delivery |
| `/static/*` | JavaScript, CSS, and fonts for the UI |
| `/favicon.ico`, `/favicon.svg`, `/apple-touch-icon.png` | Icons |

The share page does not call APIs that assume a signed-in user, such as `/api/auth/me`, so the paths above are enough to display it (confirmed with Caddy on 2026-09-30).

Keep GAKEI itself listening on `127.0.0.1` as usual (do not change `HOST`). Open the UI for your own use at `http://127.0.0.1:8000`, as before. To make share links point to the outside address, set `PUBLIC_BASE_URL` to the URL that is reachable from outside (for example, `PUBLIC_BASE_URL=https://share.example.com`). GAKEI also uses it to decide which requests to accept: in personal mode, a request whose `Host` is a name other than `localhost`, the host in `PUBLIC_BASE_URL`, or a name in `ALLOWED_HOSTS` is refused with 421 (IP addresses are accepted). Without `PUBLIC_BASE_URL` or `ALLOWED_HOSTS`, the share page does not open under an outside host name. It also changes the MCP endpoint shown in the settings.

### Caddy example

```caddyfile
share.example.com {
	@share path /s/* /api/public/* /static/* /favicon.ico /favicon.svg /apple-touch-icon.png
	handle @share {
		reverse_proxy 127.0.0.1:8000
	}
	handle {
		respond 404
	}
}
```

### nginx example

```nginx
server {
    listen 443 ssl;
    server_name share.example.com;
    # ssl_certificate and related directives omitted

    location ~ ^/(s|api/public|static)/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    location = /favicon.ico          { proxy_pass http://127.0.0.1:8000; }
    location = /favicon.svg          { proxy_pass http://127.0.0.1:8000; }
    location = /apple-touch-icon.png { proxy_pass http://127.0.0.1:8000; }

    location / {
        return 404;
    }
}
```

The nginx example shows the syntax only and has not been run in our environment. It passes the same paths as the Caddy example.

In authentication mode (`AUTH_MODE=oidc`), the other screens and APIs require sign-in, so you can expose the whole server. You do not need to expose the share paths separately.

## Notes

- If a link leaks, anyone can view it. To limit who can see it, revoke the link and create a new one.
- After you revoke a link or disable the feature, images can remain in the cache of browsers that already opened them for up to 5 minutes. Images that someone saved cannot be deleted.
- MCP (ADR-0023) has no tool for creating shares. Sharing makes images public, so a person does it in the UI.
