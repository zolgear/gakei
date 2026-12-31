# Environment variables

English | [日本語](ja/configuration.md)

GAKEI reads its settings from environment variables or from `.env` at the repository root. Usually you don't need to set anything. You can register the API key from the Settings screen after startup.

To use `.env`, copy [`.env.example`](../.env.example) (English; the Japanese version is [`.env.example.ja`](../.env.example.ja)) to `.env` at the repository root and edit it. Never commit `.env`. The file has four sections: "OpenAI", "Storage and server", "ComfyUI" (which also covers SD WebUI), and "Authentication". A `#KEY=value` line is a setting that is off (the value shown is the default), and a `# text` line is an explanation.

## Precedence

If the same item is set in more than one place, the one higher in this list wins.

1. Startup options (`--host`, `--port`, `--data-dir`)
2. Environment variables
3. `backend/.env`
4. `.env` at the repository root
5. The API key and connection (Base URL) saved from the Settings screen

For `OPENAI_API_KEY` and `OPENAI_BASE_URL`, the environment variable (including `.env`) always wins, even if a value is saved from the Settings screen (number 5 in the list above). You can change or delete them on the screen only when the environment variable is not set.

The following items are exceptions. Once you save them on the Settings screen, the screen takes precedence over the environment variable from then on. The environment variable is only the default until you save on the screen.

- The ComfyUI connection (`COMFYUI_URL`): from the first time you connect or disconnect on the Settings screen. If you pressed "Disable" there, ComfyUI stays disabled even when `COMFYUI_URL` is set (the URL shown is the one from the environment variable; press "Enable" to turn it back on)
- `MODERATION`: once you have changed it under Settings → OpenAI (`/settings/openai`) and pressed "Save" at the top of the page
- `COMFYUI_TIMEOUT_SECONDS`: once you have changed it under Settings → ComfyUI (`/settings/comfyui`) and pressed "Save" at the top of the page
- The SD WebUI connection (`SDWEBUI_URL`): from the first time you connect or disconnect on the Settings screen. If you pressed "Disable" there, SD WebUI stays disabled even when `SDWEBUI_URL` is set (the URL shown is the one from the environment variable; press "Enable" to turn it back on)
- `SDWEBUI_TIMEOUT_SECONDS`: once you have changed it under Settings → SD WebUI (`/settings/sdwebui`) and saved

## Variables

| Variable | Default | Description |
|---|---|---|
| `OPENAI_API_KEY` | None | OpenAI API key. Takes precedence over the key saved from the Settings screen |
| `OPENAI_BASE_URL` | None (OpenAI itself) | Base URL of an OpenAI-compatible API (a proxy such as LiteLLM). Usually includes `/v1` (e.g. `http://127.0.0.1:4000/v1`). Takes precedence over the value saved from the Settings screen. If you set an `http` URL that is not loopback, GAKEI prints a warning at startup. Models missing from the endpoint's model list are removed from the model choices (if the list cannot be fetched, all models are offered). If the list does not match what you need, go to Admin settings → OpenAI, "Models", and choose the models to offer or turn off filtering by the list (ADR-0017, section 4) |
| `DATA_DIR` | `./data` | Where images and the API key and connection saved from the screen are stored. When `DATABASE_URL` is unset, the SQLite file also lives here. If you change it, use an absolute path |
| `HOST` | `127.0.0.1` | Listen address |
| `PORT` | `8000` | Listen port |
| `ALLOWED_HOSTS` | Empty | Host names accepted in personal mode (no authentication), comma-separated and case-insensitive (e.g. `gakei.lan,photo-box`). In personal mode, GAKEI rejects a request with 421 unless the host in the browser's `Host` header is an IP address, `localhost`, the `PUBLIC_BASE_URL` host, or a name listed here (a defense against DNS rebinding; ADR-0019, section 2). You don't need this if you open GAKEI by IP address or `localhost`. Set it when you open GAKEI by host name from another PC on the LAN. In oidc mode, `Host` is not checked |
| `SECURITY_HEADERS` | `true` | Adds security headers to responses. All responses get `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` (no embedding in frames), and `Referrer-Policy: same-origin` (URLs are not passed to other sites in Referer; share pages use `no-referrer`, as described in ADR-0029). The app's HTML gets a Content-Security-Policy (scripts only from files on the same origin, `frame-ancestors 'none'`, and so on). Set to `false` only when a reverse proxy adds its own values (`no-referrer` on share pages is added even with `false`). GAKEI cannot be embedded in an `iframe` on another page |
| `DATABASE_URL` | None (SQLite) | Connection URL when you use PostgreSQL for the metadata database (`postgresql://user:pass@host:5432/gakei`. ADR-0027). `DATA_DIR` is still required for images. See [postgresql.md](postgresql.md) |
| `STORAGE_BACKEND` | `local` | Where image originals and derived images are stored: `local` (`DATA_DIR`), `azure_blob` (Azure Blob Storage), or `s3` (S3-compatible storage). ADR-0028. Even when it is not `local`, `DATA_DIR` is still required for avatars, `secrets.json`, and so on. See [object-storage.md](object-storage.md) |
| `AZURE_STORAGE_CONTAINER` | None | Container name for `azure_blob` (required). Create the container beforehand |
| `AZURE_STORAGE_CONNECTION_STRING` | None | Connection string for `azure_blob` (contains the account key). Set either this or `AZURE_STORAGE_ACCOUNT_URL`, not both |
| `AZURE_STORAGE_ACCOUNT_URL` | None | Account URL for `azure_blob` (`https://<account name>.blob.core.windows.net`). Authenticates with `DefaultAzureCredential` (managed identity, `az login`, and so on) |
| `S3_BUCKET` | None | Bucket name for `s3` (required). Create the bucket beforehand. Credentials are found by boto3's standard lookup, such as `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` or an IAM role |
| `S3_REGION` | None | Region for `s3` (`auto` for Cloudflare R2) |
| `S3_ENDPOINT_URL` | None (AWS S3) | Endpoint of S3-compatible storage other than AWS (e.g. `https://<account ID>.r2.cloudflarestorage.com`) |
| `S3_FORCE_PATH_STYLE` | `false` | Set to `true` to connect with path-style URLs (for compatible storage that does not accept virtual-hosted-style URLs) |
| `OPENAI_MAX_RETRIES` | `4` | Number of retries for 5xx and connection errors, done by the OpenAI SDK. For 429 (rate limits), GAKEI waits and sends the request again regardless of this number ([Parallel runs and rate limits](#parallel-runs-and-rate-limits)) |
| `OPENAI_TIMEOUT_SECONDS` | `600` | Timeout per request, in seconds. 4K and high-quality images can take several minutes |
| `MODERATION` | `low` | Content moderation level sent with Generate: `auto` or `low`. A value saved on the Settings screen (Settings → OpenAI) takes precedence |
| `COMFYUI_URL` | None (disabled) | URL of a local ComfyUI (e.g. `http://127.0.0.1:8188`). Normally you connect from the Settings screen (Settings → ComfyUI) instead. If the URL is not loopback, GAKEI prints a warning at startup |
| `COMFYUI_TIMEOUT_SECONDS` | `1800` | Longest time to wait for one ComfyUI run, in seconds. A value saved on the Settings screen (Settings → ComfyUI) takes precedence |
| `SDWEBUI_URL` | None (disabled) | URL of Stable Diffusion WebUI (A1111-compatible API) (e.g. `http://127.0.0.1:7860`). Normally you connect from the Settings screen (Settings → SD WebUI) instead. The URL cannot contain a user name or password (set Basic auth credentials on the screen). If the URL is not loopback, GAKEI prints a warning at startup. See [sdwebui.md](sdwebui.md) |
| `SDWEBUI_TIMEOUT_SECONDS` | `600` | Longest time to wait for one SD WebUI run, in seconds. A value saved on the Settings screen (Settings → SD WebUI) takes precedence |
| `GEMINI_API_KEY` | None | Gemini API key (Nano Banana 3, experimental, ADR-0064). Normally you save it on the Settings screen (Settings → Gemini) instead. If set here, it takes precedence over the value saved on the screen, and the key can no longer be changed or deleted there. Even with a key, Gemini is not used until it is turned on in the Settings screen. Image generation has no free tier; every run is billed |
| `GEMINI_TIMEOUT_SECONDS` | `600` | Longest time to wait for one Gemini run, in seconds |
| `MODS_DIR` | `DATA_DIR/mods` | Folder for Python Mods (ADR-0051). Each Mod has its own folder with a manifest, `gakei-mod.toml`, and a Python module. Placing a Mod here does not run it. GAKEI loads only the Mods enabled under "Mods" in the admin settings. Mods run with the same permissions as GAKEI, so do not use a folder that other people can write to. See [mods.md](mods.md) |
| `AUTH_MODE` | None (`none`) | `none` (personal mode, no authentication) or `oidc` (sign-in with OIDC; ADR-0019). Normally leave this unset and switch the mode under "Authentication" in the admin settings (ADR-0034). If set, it takes precedence over the screen, and the mode can no longer be switched there. If you are locked out, set `AUTH_MODE=none` and restart. For the steps, see [auth.md](auth.md) |
| `OIDC_ISSUER` | None | OIDC issuer URL (e.g. `https://keycloak.example.com/realms/gakei`). GAKEI reads the discovery document at this URL with `/.well-known/openid-configuration` appended. Required for oidc. The setting on the screen takes precedence |
| `OIDC_CLIENT_ID` | None | Client ID registered at the IdP. Required for oidc. The setting on the screen takes precedence |
| `OIDC_CLIENT_SECRET` | None | Client secret. If empty, GAKEI acts as a public client (PKCE only). If a secret saved from the screen exists in `DATA_DIR/secrets.json`, that one is used. Once you have registered a connection on the screen (or enabled authentication on the screen), this value is not read |
| `OIDC_SCOPES` | `openid profile email` | Scopes to request (space-separated). The setting on the screen takes precedence |
| `PUBLIC_BASE_URL` | None | The URL users open in the browser (e.g. `https://gakei.example.com`). The IdP returns to `{PUBLIC_BASE_URL}/api/auth/callback`. With `https`, the session cookie gets `Secure`. Required for oidc. For authentication, the value on the screen takes precedence. Also used for share links (`{PUBLIC_BASE_URL}/s/{token}`) and for the MCP connection URL shown on the screen (if unset, they are built from the request URL. [sharing.md](sharing.md)) |
| `AUTH_ADMIN_EMAILS` | Empty | Email addresses of admins (comma-separated, case-insensitive). Evaluated on every request, so nobody has to sign in again and no session has to be deleted (L-3, added 2026-09-27). The setting on the screen takes precedence |
| `AUTH_ALLOWED_EMAIL_DOMAINS` | Empty (no restriction) | Email domains allowed to sign in (comma-separated, e.g. `example.co.jp,example.com`). Always set this with an IdP where anyone can have an account, such as Google. People in `AUTH_ADMIN_EMAILS` are always allowed. Also evaluated on every request (L-3, added 2026-09-27). The setting on the screen takes precedence |
| `AUTH_SESSION_HOURS` | `720` | Hours from sign-in until the session expires. Must be between 1 and 720 (30 days) (I-10, added 2026-09-27). The default is 30 days (revised 2026-10-01; it was 12 before). The setting on the screen takes precedence |
| `AUTH_SECRET` | None | Signing key for the temporary cookie used during sign-in. If unset, it is generated at startup and saved in `DATA_DIR/secrets.json`. Not available on the screen |

You can also configure authentication under "Authentication" in the admin settings (`/settings/authentication`) (ADR-0034). The authentication variables other than `AUTH_MODE` (`OIDC_*`, `PUBLIC_BASE_URL`, `AUTH_ADMIN_EMAILS`, `AUTH_ALLOWED_EMAIL_DOMAINS`, `AUTH_SESSION_HOURS`) are the initial values for items not saved on the screen. When you enable authentication on the screen, the values that came from `.env` are copied to the database (the secret goes to `secrets.json`), and GAKEI keeps working even if you later remove them from `.env`. `AUTH_MODE` is the only one where `.env` takes precedence over the screen (it is used for an emergency disable; see "If you are locked out" in [auth.md](auth.md)).

If the effective mode is oidc and the issuer, client ID, or `PUBLIC_BASE_URL` is missing (`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `PUBLIC_BASE_URL`, counting both the settings on the screen and `.env`), GAKEI refuses to start and lists what is missing. If the mode comes from the setting on the screen, the message tells you to add `AUTH_MODE=none` to `.env` and restart. GAKEI also checks the format of `OIDC_ISSUER` and `PUBLIC_BASE_URL` at startup (each must be an `http`/`https` URL that includes a host) and refuses to start if either is invalid. With an `http` URL to any host other than loopback (`127.0.0.1` and so on), GAKEI still starts but prints a warning (L-4, added 2026-09-27).

A relative path in `DATA_DIR` is interpreted from the server's working directory (`backend/`).

Originals in `DATA_DIR/assets/` are stored in folders by provider and model, then by month (e.g. `assets/openai/gpt-image-2.5/2026-09/20260929-093015_1a2b3c4d.png`. Uploads go to `assets/uploads/`, masks to `assets/masks/`, and sketches to `assets/sketches/`. ADR-0026). Images saved by earlier versions stay in `assets/{2 characters}/` and are not moved. Images with the same content share one file, in the place where it was first saved.

Models downloaded from the Settings screen are stored in `DATA_DIR/models/` (WD Tagger for automatic tags in `models/wd/`, CLIP for image embeddings in `models/clip/`. [auto-tags.md](auto-tags.md), [embeddings.md](embeddings.md)). Models stay in `DATA_DIR` even if you change `STORAGE_BACKEND`. If you delete them, you can download them again from the Settings screen. Image embeddings have no environment variables. Configure them under "Embeddings" in the admin settings.

**Do not delete, move, or rename files inside `DATA_DIR` directly, for example with a file manager.** They would no longer match the locations recorded in the database, and the images would stop displaying. Delete images from the screen instead. Backing up `DATA_DIR` as a whole folder is fine. To reset images and history but keep the settings, stop GAKEI, delete the images (or move them away), and then run the tool that brings the database in line ([reconcile-storage.md](reconcile-storage.md)).

If you set `STORAGE_BACKEND` to `azure_blob` or `s3`, originals and derived images are stored under the same keys in the container (bucket) instead of `DATA_DIR`. At startup, GAKEI checks that it can connect, read, and write, and refuses to start if it cannot. There is also a tool to move images from local storage ([object-storage.md](object-storage.md)).

## Parallel runs and rate limits

GAKEI runs OpenAI generations in parallel, within limits you set (ADR-0065). Set them under "Parallel runs" on the "OpenAI" page of the admin settings. Saved changes apply from the next run that starts. There is no environment variable for this. ComfyUI and SD WebUI run one at a time.

| Item | Default | Description |
|---|---|---|
| Concurrent runs | 4 | 1 to 100. Higher values use more memory and connections |
| Requests (Shared) | No limit | Requests per minute (RPM) |
| Images (Shared) | 20 | Images per minute (IPM). A generation that makes several images counts as that many |
| Per-model values | Shared | A model with its own value is counted separately. The other models are counted together against the shared value |

- **OpenAI:** the limit for image models is the number of images (IPM). Enter the value from your organization's [Limits](https://platform.openai.com/settings/organization/limits) page in "Images". If a model has its own limit, enter it in that model's row.
- **Proxies such as LiteLLM, and Azure OpenAI:** enter the RPM set for your deployment or API key in "Requests". If it differs between deployments, enter it in each model's row. If there is no limit on images, leave "Images" empty.
- When several people are waiting, GAKEI starts with the person who has the fewest runs in progress. When only one person is using it, that person can use all the slots.
- If a limit is exceeded and 429 comes back, GAKEI stops starting new runs for that model, waits, and sends the request again. If it is still not accepted after 10 minutes, the run fails. If the cause is an exhausted balance or budget, the run fails right away without waiting.

## Docker (ADR-0016, ADR-0021)

When you start with `compose.yaml`, `HOST`/`PORT`/`DATA_DIR` inside the container are fixed to `0.0.0.0`/`8000`/`/data`, and values in `.env` do not override them. To set the address and port published on the host, use these Compose-only variables instead.

The same applies to the published image `ghcr.io/zolgear/gakei` (no clone needed): environment variables passed with `docker run -e` or `--env-file` work as they are. For the steps, see the Docker section of the README.

| Variable | Default | Description |
|---|---|---|
| `GAKEI_BIND` | `127.0.0.1` | Listen address on the host |
| `GAKEI_PORT` | `8000` | Listen port on the host |
| `POSTGRES_PASSWORD` | None (required) | Password for the PostgreSQL bundled in the repository's `compose.yaml` (ADR-0027). `docker compose up` refuses to start without it. To use SQLite instead, see [postgresql.md](postgresql.md) |
