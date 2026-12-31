# ADR-0019: User authentication with OIDC and an admin role (personal mode stays the default)

**Status:** Proposed
**Date:** 2026-09-27

## Context

- The local MVP (ADR-0008) has no authentication and has made up for that by listening only on `127.0.0.1` by default. This is enough for an individual on their own PC (ADR-0012). But when it is put on a server with Docker (ADR-0016) or exposed to a LAN, anyone on the same network can generate images and replace the API key. The README asks users to "put a reverse proxy with authentication in front", but even then there is no record of who ran something (ADR-0001 goal 3).
- ADR-0006 (`docs/adr/0006-auth-and-audit.md`) assumes trust in the header added by Azure's Easy Auth (`X-MS-CLIENT-PRINCIPAL`), so it cannot be used for self-hosting outside Azure (ADR-0011, 0012, 0016).
- Users asked for sign-in with OIDC (Keycloak, for example) and for an admin role that separates permissions for settings. Along with this, we want to split the settings screen into "what admins decide" and "what each user may change".

## Decision

### 1. The authentication mode is switched in `.env`, and the default is personal mode

> **Added 2026-10-04 (ADR-0034):** the authentication mode and the OIDC items are now set on the "Authentication" page of the admin settings and switched without a restart. Values in `.env` become initial values for items that have no value in the DB. Only `AUTH_MODE`, when set explicitly in `.env`, takes precedence over the DB (to disable authentication in an emergency, restart with `AUTH_MODE=none`). Enabling oidc requires a successful test sign-in by an admin from the screen.

- `AUTH_MODE=none` (default): no authentication, as before. A single implicit user is treated as an admin and can operate all settings.
- `AUTH_MODE=oidc`: `/api/*` cannot be used without signing in through an OIDC issuer (Keycloak, Entra ID, and others that support OpenID Connect Discovery). The SPA's `index.html` and `/static/*` stay public, and the frontend shows the sign-in screen.
- In oidc mode, startup is aborted if any of `OIDC_ISSUER`, `OIDC_CLIENT_ID`, or `PUBLIC_BASE_URL` is missing (handled like the migration safeguard for `PROVIDER` in ADR-0017). The Discovery document is fetched at the first sign-in and cached, so GAKEI can start even if the IdP is down.
- The settings are listed in `docs/configuration.md`: `AUTH_MODE`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` (public client if empty), `OIDC_SCOPES` (default `openid profile email`), `PUBLIC_BASE_URL`, `AUTH_ADMIN_EMAILS`, `AUTH_SESSION_HOURS` (default 720. Changed from 12 on 2026-10-01), `AUTH_SECRET` (if not set, it is generated and saved in `DATA_DIR/secrets.json`).

### 2. The server performs Authorization Code + PKCE, and the session is held in a cookie (BFF)

- The server mediates the sign-in: `GET /api/auth/login` → IdP → `GET /api/auth/callback`. Exchanging the code and validating the ID token (signature, `iss`, `aud`, `nonce`, expiry) are left to Authlib. We do not write our own token validation (following the point in the trade-offs of ADR-0006 that there is "no chance of mistakes in implementing token validation").
- After sign-in, a **server-side session** is kept in the `auth_session` table, and the browser receives only a random token in the HttpOnly cookie `gakei_session` (the DB holds its hash). Logging out revokes it immediately, and sessions past their expiry (`AUTH_SESSION_HOURS`) are cleaned up at the next sign-in. **The same user can be signed in on several devices at once, with at most 10 sessions per user (amended 2026-09-28).** Signing in does not delete sessions in other browsers or on other devices. Just before the callback creates a new session, if there are 10 or more sessions for the same `app_user.id`, the oldest are deleted so that the total including the new one is 10.
  - On 2026-09-27 this had been "one session per user", in response to finding I-3 of the security audit. The aim was to prevent an old session left on another device from staying in use after signing in again.
  - **The default session length is 30 days (amended 2026-10-01).** The former default of 12 hours meant signing in again every day, so it was changed by the user's decision. The expiry counts from the time of sign-in and is not extended by use. The IdP's access token and refresh token are not stored, and the IdP is not asked again before the expiry (about the same as OIDC in Open WebUI, which uses its own JWT with a default of 4 weeks). So even if a user is disabled at the IdP, the GAKEI session can be used until it expires. Organizations that want to shut people out sooner shorten `AUTH_SESSION_HOURS`. The upper limit stays at 720 hours (30 days).
  - On 2026-09-28, it became a problem that signing in on another device ended the existing sign-in, and this was changed by the user's decision. The concern about leftover sessions is contained by the expiry (`AUTH_SESSION_HOURS`) and the limit on their number.
- Why a cookie: image delivery (`<img src="/api/assets/{id}/content">`) and progress SSE (`EventSource`) cannot carry request headers. Bearer tokens would not work on these two paths (the delivery policy of ADR-0004).
- Cookie attributes: `HttpOnly`, `SameSite=Lax`, `Path=/`. `Secure` is set only when `PUBLIC_BASE_URL` is `https` (so that it can also be tried on a local `http://127.0.0.1`).
- Authlib needs a place to keep state / nonce / code_verifier temporarily. For this, Starlette's `SessionMiddleware` (signed cookie `gakei_oidc`, valid for 10 minutes) is added only in oidc mode. This cookie is used only during the sign-in procedure and is separate from the signed-in session. `SessionMiddleware` is pure ASGI and does not buffer the body, so it does not affect SSE (the policy of avoiding `BaseHTTPMiddleware` is the same as for `LocaleMiddleware` in `main.py`).
- CSRF: ~~the cookie is `SameSite=Lax`, and all updating calls are `fetch` (JSON or multipart), so no separate token is introduced.~~
  - **Added 2026-10-19 (security review):** the premise above held only in oidc mode. Personal mode (`none`) has no cookie, so the `SameSite` defense does not work, and an HTML form on another site (multipart) or a POST without a body went straight through. Also, even when listening on `127.0.0.1`, DNS rebinding (repointing the attacker's domain name to `127.0.0.1` to make it same-origin) allowed the admin API to be called (for example, changing the OpenAI-compatible endpoint to the attacker's URL and making GAKEI send a check request with the saved key). We still do not introduce CSRF tokens. Instead, a single pure ASGI middleware at the entrance of all requests (`app/http_guard.py`) checks the following.
    1. **`Host` check (personal mode only, all paths):** when the effective authentication mode is `none`, the request is refused with 421 Misdirected Request unless the host part of `Host` is an IP address (IPv6 such as `[::1]` too), `localhost`, the host of `PUBLIC_BASE_URL`, or one of `ALLOWED_HOSTS` (comma-separated, case-insensitive). Requests without `Host` are also refused. In rebinding, `Host` is the attacker's domain name, so it stops here. To open GAKEI by a host name, write that host name in `ALLOWED_HOSTS`. This is not checked in oidc mode (a reverse proxy may rewrite `Host`, and the sign-in cookie is bound to the host name, so rebinding does not send the cookie).
    2. **`Origin` check (all modes, updating methods only):** if a POST / PUT / PATCH / DELETE has an `Origin` header that is not GAKEI's own origin, it gets a 403. GAKEI's own origin means the origin of `PUBLIC_BASE_URL`, or the same host:port as `Host` where the host is an IP address, `localhost`, or one of `ALLOWED_HOSTS` (the same decision as `/mcp`. ADR-0023). `Origin: null` is refused. Requests without `Origin` (non-browsers such as curl and the Mod verdict endpoint `POST /api/mods/{id}/verdicts`) pass.
    3. The effective mode and `PUBLIC_BASE_URL` are read from `AuthRuntime` on every request (they can be switched on the screen without a restart. ADR-0034). `BaseHTTPMiddleware` is not used (it breaks SSE). A refusal is JSON of the form `{"detail": ...}`, and the reason is logged in one line.
  - **Added 2026-10-20 (security review):** for routes that take the body as an argument (a JSON schema, `File` / `Form`), FastAPI reads the whole body before resolving dependencies (including `require_user`); multipart is written out to temporary files. So even in oidc mode, the body of a request that was not signed in was read, with no size limit. A single pure ASGI middleware at the entrance of all requests (`app/body_guard.py`, just inside `HostOriginGuardMiddleware`) checks the following before the body is read.
    1. **Body limit (all modes):** the default is 16MiB (for JSON. Images are sent as multipart or as an Asset id and not placed in JSON, so no JSON route legitimately exceeds this). Routes that accept a large body widen the limit with a mark on the endpoint (`body_policy(max_bytes=...)`). The value is built from the constant for each route's existing limit, and multipart adds a margin for the envelope (1MiB): image import, search by image, and one-time upload URLs (`MAX_UPLOAD_BYTES` + margin), avatars (`MAX_AVATAR_BYTES` + margin), lineage import (`MAX_ZIP_BYTES` + margin), tag dictionaries and reading SD WebUI generation info (each route's existing body limit), and `/mcp` (the same limit as passed to the SDK). The verdict endpoint, by contrast, is narrowed to 1MiB. If `Content-Length` exceeds the limit, a 413 is returned without reading the body. For a body without `Content-Length` (chunked), the amount read is counted, and a 413 is returned at the point it exceeds the limit (if a response has already started, the connection is cut without passing any more through).
    2. **Early authentication check (oidc mode only):** for a request with a body (`Content-Length` > 0 or with `Transfer-Encoding`), before reading the body, check whether the session in the cookie `gakei_session` or a Bearer access token (one that `require_user_or_api_token` accepts) is valid. If neither is valid, return 401 (with the same message as `require_user`). The check uses existing functions, and permission decisions (`require_user` / `require_admin`) stay as they are. The only exceptions are routes that need to read the body before sign-in and authenticate inside the route in another way: `POST /api/auth/logout`, the verdict endpoint `POST /api/mods/{mod_id}/verdicts` (signature), one-time upload URLs `/api/uploads/{token}` (the token in the URL), and `/mcp` (checks the Bearer token inside the route). Share links (`/api/public/*`), the liveness check, and download URLs do not read a body.
    3. The link to routes is decided by marks on the endpoints, not by a list of paths. The middleware runs before routing, so it wraps `receive`, and when the app first tries to read the body (after routing and, in FastAPI, before dependencies are resolved), it looks up the mark on the endpoint that the router has set. Routes without a mark fall to the side of the default limit with the early check. Tests check that multipart routes and routes that read the body themselves state a limit explicitly, and that the list of marks is as expected.
- Logout is `POST /api/auth/logout`. It deletes the session and returns the IdP's `end_session_endpoint` URL with `post_logout_redirect_uri` and `client_id`, and the screen navigates there (Keycloak accepts `client_id` even without `id_token_hint`. The ID token is not stored on the server). For IdPs without an `end_session_endpoint`, it only returns to `/`.

### 3. There are two roles, `user` and `admin`. Admin is determined by the email list in `.env`

> **Added 2026-10-04 (ADR-0034):** the admin emails and allowed domains can now also be set on the screen (the DB takes precedence, then `.env` if there is no value). The rule of deciding by a list of emails and re-evaluating on every request does not change.

- A user whose email address is in `AUTH_ADMIN_EMAILS` (comma-separated, case-insensitive) is `admin`. Everyone else is `user`.
- `app_user.role` is re-evaluated and updated at every sign-in (for display. It is used by the sign-in list, the display of who ran a Run, and so on).
- **A change to the list takes effect from the next request (sessions do not have to be deleted. Added 2026-09-27).** The API's authorization (`require_user`/`require_admin`) does not use the `app_user.role` stored in the DB. Each time it looks up the user from the cookie session, it re-evaluates with the current values of `AUTH_ADMIN_EMAILS` and `AUTH_ALLOWED_EMAIL_DOMAINS` (`auth/sessions.py::find_user_for_token`). If the admin list changes, or an email address drops out of the allowed domains, this applies from the next request after the server restarts (there is no need to sign in again or delete sessions). People who drop out of the allowed domains are treated as not signed in (401) even if they have a valid session (finding L-3 of the security audit).
- **Who can sign in is limited by `AUTH_ALLOWED_EMAIL_DOMAINS` (a list of email domains) (added 2026-09-27).** If it is empty, anyone the IdP authenticates can sign in. It can be empty when users are managed at the IdP, as with Keycloak. With an IdP where anyone can have an account, such as Google, it must always be set (otherwise anyone in the world can sign in as a `user` and generate images with the organization's key). People in `AUTH_ADMIN_EMAILS` are always allowed. People outside the domains are refused without creating an `app_user`, and the sign-in screen shows the reason.
- Role and group claims from the IdP are not used. Each IdP places the claim differently (`realm_access.roles` in Keycloak, `roles` in Entra ID), and mappers have to be configured. With an email list, no configuration is needed at the IdP, and `.env` shows who is an admin.
- The `app_user` table: `id`, `issuer`, `subject` (these two are unique together), `email`, `name`, `role`, `created_at`, `last_login_at`. Rows are created at the first sign-in (as in ADR-0006). Users whose email cannot be obtained are refused sign-in (400).
- **An email address whose `email_verified` claim is explicitly `false` is not trusted (M-1, added 2026-09-27).** Some IdPs put an unverified email address in the `email` claim as is, for example just after it was changed. Trusting it would mean using an unverified address (which may not belong to the person) for the `AUTH_ADMIN_EMAILS` and `AUTH_ALLOWED_EMAIL_DOMAINS` decisions and for creating accounts (room for privilege escalation). So `oidc.py::complete_login` drops `email` when `email_verified is False` and refuses the sign-in in the same way as when there is no email (with its own message, `email_unverified`). IdPs that do not return the claim at all (no `email_verified`) pass as before.
- The table is not named `user` (a reserved word in PostgreSQL. The main track, ADR-0002). It is `app_user`, in line with the existing `app_setting`.

### 4. Record who ran it on Runs and Assets

- Add `run.created_by_user_id` and `asset.created_by_user_id` (both nullable, referencing `app_user.id`). These correspond to `created_by`, which ADR-0008 said "can be added as a column later".
- Runs record it at creation; uploads, masks, and sketches record it at upload. Generated output Assets are created by the runner, so they inherit the person who ran the Run.
- In none mode it is always NULL. Existing data also stays NULL (it is not backfilled).
- The API adds `created_by: {id, name, email} | null` to `RunSummary` / `RunDetail` / `AssetDetail`. The screen shows the person's name in the run details and the history.
- ~~Visibility is everything for everyone (for a single organization. ADR-0006 Action Item 1, "by membership, or everyone sees everything", is settled as "everyone sees everything" for the local version).~~ **Changed by ADR-0025 on 2026-09-28: in authentication mode, only what the person created is visible (the same for admins. Data from personal mode with no recorded creator is visible only to admins). Other people's items are 404.** Projects and member management are not built.
- ~~**Anyone can also delete, cancel, and edit prompt sets (no ownership check. Added 2026-09-27).**~~ Ordinary users could delete and cancel other people's Runs and Assets and edit other people's prompt sets (finding I-6 of the security audit). **Changed by ADR-0025 on 2026-09-28: deleting, canceling, re-running, and editing apply only to the person's own items (other people's items give the same 404 as items that do not exist).**

### 5. Split the settings into "User settings" and "Admin settings"

| Category | Items | Stored in | Server-side restriction |
|---|---|---|---|
| User settings | Display language, display (progress in the favicon, placement of the input fields on the generation screen) | Browser (localStorage) | None (does not go through the server) |
| Admin settings | OpenAI API key and endpoint (Base URL), generation (moderation), ComfyUI (connection, timeout, workflow registration) | `secrets.json` / `app_setting` / `comfy_workflow` | Updates are `admin` only (403) |

- Endpoints limited to admins: `PUT/DELETE /api/settings/openai-key`, `PUT/DELETE /api/settings/openai-base-url`, `PATCH /api/settings/general`, `PUT/DELETE /api/comfyui/connection`, `POST /api/comfyui/connection/test`, `POST /api/comfyui/workflows/analyze`, `POST/PATCH/DELETE /api/comfyui/workflows*`.
- Read-only GETs can be called by anyone who is signed in (they are used by the missing-key banner, model selection, and the workflow list). `GET /api/settings/openai-key` returns no part of the key (only whether it is configured and where it comes from. On 2026-09-30, `hint`, the last 4 characters, which had been hidden only from non-admins, was changed so that it is not returned to admins either. ADR-0012).
- On screen, the settings page is grouped under the headings "User settings" and "Admin settings", and the admin settings are shown only to `admin` (always in none mode). The same goes for the workflow registration screens (`/settings/comfyui*`). For non-admins, the missing-key notice changes to "contact an admin".
- "On the main track, only `admin` can change this setting" in ADR-0013 section 7 is implemented by this ADR.
- The settings icon becomes a gear (the previous circle with eight lines looked like a sun).
- Added 2026-10-01: the settings page was split into one page per section (`/settings/{page}`), with the table of contents grouped under the headings "User settings" and "Admin settings". The way of saving was also made consistent per page (ADR-0031). The workflow registration screens moved to `/settings/comfyui/workflows*`.

### 6. How authorization is applied

- All existing routers except `/api/auth/*` get a router-level dependency (`require_user`) (with the exception of `GET /api/health`, a liveness check that returns only `{"status":"ok"}`. Added 2026-09-30, Issue #43). In oidc mode, not being signed in gives 401, and `user` on an admin-only endpoint gives 403. The body is in Japanese or English according to `Accept-Language` (ADR-0015).
- In none mode, `require_user` returns the implicit admin, so existing behavior does not change.

## Options Considered

### Where to implement authentication

| Option | Assessment |
|---|---|
| A: Code + PKCE on the server, cookie session (adopted) | `<img>` and SSE work as they are. Tokens are not visible to JS in the browser. Adds one Starlette session cookie |
| B: PKCE in the SPA, and the API validates a Bearer token | There is no way to pass a token for images and SSE (putting it in the query leaves it in logs and history). The same drawback as option B in ADR-0006 |
| C: Trust headers from a reverse proxy in front (oauth2-proxy or similar) | The self-hosted version of option A in ADR-0006. Needs the least app code, but adds a part, and the Docker Compose setup (ADR-0016) cannot stay at one service. A misconfigured proxy allows headers to be forged |

On the Azure main track (ADR-0006, 0007), Easy Auth sits in front, but Entra ID is also an OIDC issuer, so the implementation in this ADR can be used with Entra ID as is. An implementation that reads Easy Auth headers will be added if needed when work on the main track starts (this ADR does not replace ADR-0006).

### Token validation

| Option | Assessment |
|---|---|
| A: Authlib (adopted) | Has Discovery, PKCE, ID token validation, and JWKS caching. Has an integration for Starlette |
| B: Our own, with httpx + PyJWT | Lighter dependencies, but we carry the risk of gaps in validation (`aud`, `nonce`, key rotation) ourselves |

### How to determine admins

| Option | Assessment |
|---|---|
| A: An email list in `.env` (adopted) | No configuration at the IdP. `.env` shows who is an admin. Changes require signing in again. In the same spirit, who can sign in is a list of email domains |
| B: Role/group claims from the IdP | Can be managed at the IdP, but each IdP places the claim differently, and the mapper setup has to be documented for each IdP |
| C: The first person to sign in becomes the admin | No configuration needed, but in a shared environment it depends on who happens to sign in first |

### How to hold the session

| Option | Assessment |
|---|---|
| A: Server-side session (`auth_session` table) (adopted) | Logging out can revoke it immediately. Adds one table |
| B: Signed cookie only | Adds no table, but cannot be revoked before it expires |

## Trade-off Analysis

The deciding factor is that images and SSE go through with a cookie. If that fell apart, the delivery policy of ADR-0004 (no base64 in the body, streaming through the API) would have to change. Authlib and the Starlette session cookie are the parts added in exchange. They are active only in oidc mode, so users in personal mode do not see them.

Admins are decided by an email list to keep the per-IdP steps to a minimum. If an organization grows and wants to manage roles at the IdP, update this ADR and read the claims (the email list in `.env` can stay alongside them).

## Consequences

- Two dependencies are added (`authlib`, `itsdangerous`).
- Nothing changes for users in personal mode (except the headings on the settings screen and the gear icon).
- Where authentication is enabled, the run details and history show who ran it. For earlier data, this stays empty.
- `audit_event` from ADR-0006 (recording operations that do not appear in a Run) is not built yet. Uploads and deletions can be traced only as far as the columns of Runs and Assets allow.
- The statement "there is no authentication" in the README and `compose.yaml` is changed to "there is no authentication by default. It can be enabled with `AUTH_MODE=oidc`". When exposing it to a LAN, enable authentication, or put a reverse proxy with authentication in front as before.
- "On the main track, only admin can change it" in ADR-0013 section 7, and `created_by` from the "Not built in the MVP" list in ADR-0008, are now implemented by this ADR.
- `docs/auth.md` covers the steps for Google (quick to try) and Keycloak (for operation in an organization). Google has no `end_session_endpoint`, so logging out only deletes the GAKEI session (the person stays signed in to Google). For Entra ID, only an example issuer URL is given (not checked on a real instance).

## Action Items

1. [ ] Settings (`AUTH_MODE` and others), the `app_user` / `auth_session` tables, the `created_by_user_id` columns, and the migration
2. [ ] `backend/app/auth/` (sessions, the Authlib wrapper, `require_user` / `require_admin`) and `/api/auth/*`
3. [ ] Admin-only endpoints, recording who ran it, and `created_by` in responses
4. [ ] Screens (sign-in screen, user menu, grouping of settings, gear icon, showing who ran it. Japanese and English)
5. [ ] `docs/configuration.md`, `docs/auth.md` (Keycloak), `.env.example`, README, CLAUDE.md
6. [ ] On a real Keycloak, check sign-in, the difference between admins and ordinary users, SSE and images, and logout
