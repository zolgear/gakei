# Setting up authentication (OIDC)

English | [日本語](ja/auth.md)

By default GAKEI has no authentication and can be opened only from the same PC (`HOST=127.0.0.1`). When several people use it, you can require sign-in through an OIDC (OpenID Connect) issuer (ADR-0019). Any issuer that supports OpenID Connect Discovery works. This guide covers **Google**, which you can try right away, and **Keycloak**, for organizations that manage their own users.

You configure and enable authentication on the "Authentication" page of the admin settings (`/settings/authentication`) (ADR-0034). No restart is needed. GAKEI requires an admin to complete a test sign-in before you can turn it on, so a wrong setting cannot lock you out. You can still configure everything in `.env` alone, as before (see "Configuring with .env").

## How it works

- The server handles the sign-in (Authorization Code + PKCE). The browser goes from `/api/auth/login` to the IdP and comes back to `/api/auth/callback`.
- After sign-in, the session is kept on the server, and the browser receives only an HttpOnly cookie (`gakei_session`). Image requests and progress updates (SSE) use this cookie too.
- A session lasts 30 days by default (1 to 720 hours), counted from the time of sign-in. A change to the length applies from the next sign-in. GAKEI does not keep the IdP's tokens and does not check with the IdP again during the session, so a user disabled at the IdP can keep using GAKEI until the session expires. Shorten the session if you need to shut people out sooner.
- There are two roles, `user` and `admin`. People listed in "Admin emails" become `admin` and can change the admin settings, such as the API key, the ComfyUI connection, and authentication. Everyone else can generate and view images but cannot change the admin settings. The admin emails are evaluated on every request, so a change takes effect from the next request.
- **Use "Allowed sign-in domains" to limit who can sign in.** If it is empty, anyone the IdP authenticates can sign in. That is fine when you manage users at the IdP, as with Keycloak. With an IdP where anyone can have an account, such as Google, always set it. Otherwise anyone in the world can sign in as a `user` and generate images with your organization's key. People in the admin emails can always sign in.
- GAKEI records who created each run and who uploaded each image, and shows it in the history and in the run details.

## Visibility (who can see what)

In authentication mode, you can see and act on **only what you created yourself** (ADR-0025). This applies to admins too: they cannot see other people's runs or images.

- This covers runs (history, run details, cancel, delete, re-run), images (stock, viewer, delivery of originals, previews, and thumbnails, lineage graph, compare, delete), groups, prompt sets, search, progress updates (SSE), the running and queued counts in the app bar, and all MCP tools.
- Opening the URL of something that belongs to someone else returns "not found" (404). You cannot even tell whether it exists.
- For a generation, you can choose only your own input images, masks, and destination group.
- If you upload an image that someone else downloaded and gave you, it is imported as a separate image of your own. You cannot see the source image. The embedded lineage shows it as "Another Asset in this instance (cannot be shown)".
- Data created in personal mode (no authentication) has no recorded creator, so after you switch to authentication mode **only admins** can see it.
- To show something to people without sign-in, use a share link (ADR-0029, [sharing.md](sharing.md)). Share links can be created only when an admin has enabled them under "Public share links".
- In personal mode, everything is visible, as before.

## Where settings come from, and precedence

| Item | Precedence |
|---|---|
| Authentication mode | `AUTH_MODE` in `.env` if it is set (then it cannot be changed on the screen) → the setting on the screen → default `none` |
| Issuer, client ID, scopes, `PUBLIC_BASE_URL`, admin emails, allowed sign-in domains, session length | The setting on the screen → `.env` → default |
| Client secret | `DATA_DIR/secrets.json` → `OIDC_CLIENT_SECRET` in `.env`. Once you have registered a connection on the screen (or enabled authentication on the screen), only `secrets.json` is read and the value in `.env` is not used |
| `AUTH_SECRET` | `.env` (not available on the screen. If unset, it is generated automatically and saved in `secrets.json`) |

- The screen shows where each value comes from (screen / .env / default).
- Values saved on the screen are stored in the database, and the secret in `DATA_DIR/secrets.json`. No part of the secret ever appears on the screen or in API responses, only whether it is configured and where it comes from.
- When you enable authentication on the screen, the values that came from `.env` are copied to the database and `secrets.json`. After that, GAKEI keeps working even if you remove them from `.env`.
- Installations that use oidc through `.env` alone keep working as they are, with no action needed.

## Preparing the IdP

### Google (quick to try)

1. Select a project in the [Google Cloud Console](https://console.cloud.google.com/), or create one.
2. Set up the consent screen under **APIs & Services → OAuth consent screen** (it may appear as "Google Auth Platform"). To try it on your own, leave User type as **External**, set the publishing status to **Testing**, and add your Google account to **Test users**. While the status is Testing, only the people listed there can sign in.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**
   - Authorized redirect URIs: `{PUBLIC_BASE_URL}/api/auth/callback` (for example, `http://127.0.0.1:8000/api/auth/callback`. Google accepts `http` for loopback addresses. GAKEI's connection dialog also shows the URI to register)
   - "Authorized JavaScript origins" can stay empty. GAKEI exchanges the code on the server and does not use it.
   - When you create the client, the **Client ID** and **Client secret** are shown.

Values to enter in GAKEI:

- Issuer: `https://accounts.google.com`
- Client ID / secret: the values shown above
- Allowed sign-in domains: your organization's domain (with Google Workspace, your company's domain). If you are only trying it with a personal Gmail account, list yourself in the admin emails. You can then leave this empty: while the consent screen is in Testing, only test users can sign in.

Google has no `end_session_endpoint`, so logging out of GAKEI only ends the GAKEI session. You stay signed in to Google, and the next time you press "Log in" you go to the account chooser.

### Keycloak (for an organization)

#### 1. Start Keycloak (to try it locally)

```bash
docker run --rm -p 127.0.0.1:8080:8080 \
  -e KC_BOOTSTRAP_ADMIN_USERNAME=admin -e KC_BOOTSTRAP_ADMIN_PASSWORD=admin \
  quay.io/keycloak/keycloak:26.2 start-dev
```

Sign in to the admin console at `http://localhost:8080` with `admin` / `admin`. (This `http://localhost:8080` is for local testing. Use https in production.) The example is for testing on the same PC, so it listens only on `127.0.0.1`. Do not expose it to a LAN or the internet with the default admin password (`admin`).

#### 2. Create a realm and a client

1. Create a **realm** (for example, `gakei`).
2. **Clients → Create client**:
   - Client type: `OpenID Connect`
   - Client ID: `gakei`
   - Client authentication: **On** for use in an organization (a confidential client; enter the secret from the Credentials tab in GAKEI). **Off** makes it a public client, which works without a secret (PKCE only).
   - Authentication flow: turn on only `Standard flow`
   - Valid redirect URIs: `{PUBLIC_BASE_URL}/api/auth/callback` (for example, `http://127.0.0.1:8000/api/auth/callback`)
   - Valid post logout redirect URIs: `{PUBLIC_BASE_URL}/*`
   - Web origins: `+`
3. Under **Realm settings → Login**, turn **Verify email** **ON**. GAKEI uses the email address to identify users and admins and to check allowed domains, so it does not trust an unverified address. When this is on, users are asked to verify their email the first time they sign in. Also make sure users cannot change their own email address in the Account Console. If someone could switch to a different address while it stays marked as verified, these checks would mean nothing.
4. Create users under **Users**. **Always fill in Email.** GAKEI tells users and admins apart by email, and refuses sign-in for a user without one. Set the password on the Credentials tab.

Values to enter in GAKEI:

- Issuer: `http://localhost:8080/realms/gakei`
- Client ID: `gakei`
- Secret: the value from the Credentials tab (empty for a public client)
- Allowed sign-in domains: can be empty (users are managed in the realm)

## Configuring on the screen

### Before you start

- **Open the settings screen at the same URL as `PUBLIC_BASE_URL`.** The result of the test sign-in is returned only to a window with the same origin. For example, if `PUBLIC_BASE_URL` will be `http://127.0.0.1:8000`, open `http://127.0.0.1:8000`, not `http://localhost:8000`.
- In personal mode, anyone who can open GAKEI is treated as an admin. Do not expose it to a LAN or the internet until you have finished the setup.
- If your browser blocks popups, allow them for the GAKEI URL.

### Steps to enable it

1. **Set up the connection.** Under Admin settings → "Authentication", open the connection dialog ("Set up OIDC connection") and enter the issuer, client ID, secret, scopes (default `openid profile email`), and `PUBLIC_BASE_URL`.
   - The values you enter are registered as **pending**. GAKEI checks their format and also checks that it can fetch the issuer's discovery document (`{issuer}/.well-known/openid-configuration`). The settings in use do not change at this point.
   - Register the redirect URI shown in the dialog (`{PUBLIC_BASE_URL}/api/auth/callback`) at the IdP.
2. **Save the admin emails.** Enter your own email address (the one registered at the IdP) and press "Save" at the top of the page. If needed, save the allowed sign-in domains and the session length here too. The email of the account you use for the test sign-in must be in this list.
3. **Run the test sign-in.** Sign in to the IdP in the popup. It succeeds when both of these are true:
   - The ID token passes verification.
   - The email is verified and is in the admin emails.

   On success, the pending connection becomes active. On failure, the popup shows the reason. Fix it and try again.
4. **Turn authentication mode on and save.** You can use the switch only while the connection is the one that passed the test and the person who did the test sign-in is in the admin emails. If the switch is unavailable, the reason is shown next to it.
   - The admin who did the test sign-in stays signed in (and is not locked out).
   - Everyone else sees the sign-in screen the next time they open GAKEI.

### After it is enabled

- **Replacing the connection.** Enter the new values in the connection dialog and run the test sign-in. Until it succeeds, GAKEI keeps using the current connection. If you change the issuer, users are treated as different people, because GAKEI identifies them by issuer and subject. Data created under the previous issuer is not reassigned.
- **Changing the admin emails, allowed sign-in domains, or session length.** Press "Save" on the page to apply the change. You cannot save a list of admin emails that leaves you out. To be removed, ask another admin. For people whose domain is no longer allowed, signed-in sessions, access tokens, and one-time upload and download URLs already issued (MCP) stop working from the next request.
- **Disabling it.** Turn authentication mode off, accept the confirmation dialog, and save. Sessions and user records are not deleted, so they work again if you re-enable it. From the moment you disable it, anyone who can open GAKEI is an admin. If it is exposed to a network, restrict the listen address first.

## Configuring with .env (as before, and for automation)

You can also configure everything in `.env` without using the screen. This suits setups that manage settings in files, such as Docker. For the meaning of each variable, see [configuration.md](configuration.md).

Google example:

```dotenv
AUTH_MODE=oidc
OIDC_ISSUER=https://accounts.google.com
OIDC_CLIENT_ID=xxxxxxxx.apps.googleusercontent.com
OIDC_CLIENT_SECRET=GOCSPX-...
PUBLIC_BASE_URL=http://127.0.0.1:8000
AUTH_ADMIN_EMAILS=you@gmail.com
AUTH_ALLOWED_EMAIL_DOMAINS=example.co.jp
```

Keycloak example:

```dotenv
AUTH_MODE=oidc
OIDC_ISSUER=http://localhost:8080/realms/gakei
OIDC_CLIENT_ID=gakei
OIDC_CLIENT_SECRET=<value from the Credentials tab; empty for a public client>
PUBLIC_BASE_URL=http://127.0.0.1:8000
AUTH_ADMIN_EMAILS=you@example.com
```

- Start GAKEI and open `PUBLIC_BASE_URL`, and the sign-in screen appears. `run.sh` / `run.bat` open `http://127.0.0.1:8000/`, so `PUBLIC_BASE_URL` and the redirect URI in these examples match that address. See also "About `PUBLIC_BASE_URL`" below.
- If you set `AUTH_MODE` in `.env`, the mode is fixed by `.env` and cannot be switched on the screen. For the other items, a value saved on the screen takes precedence.
- You can also set only `OIDC_*` and the like, leave `AUTH_MODE` out, and enable authentication on the screen. The values in `.env` become the initial values, and they are copied to the database when you enable authentication after the test sign-in.
- If the mode is oidc but `OIDC_ISSUER`, `OIDC_CLIENT_ID`, or `PUBLIC_BASE_URL` is missing (from both the settings on the screen and `.env`), GAKEI refuses to start and lists what is missing.

## If you are locked out (emergency disable)

If nobody can sign in, for example because the IdP is down or you lost the admin account, turn authentication off temporarily in `.env`.

1. Add `AUTH_MODE=none` to `.env` at the repository root (with Docker, to the environment variables you pass).
2. Restart GAKEI. It starts in personal mode, so you can fix the connection or the admin emails under "Authentication" in the admin settings.
3. When you have fixed it, remove `AUTH_MODE` from `.env` and restart. GAKEI goes back to the settings saved on the screen, with authentication enabled.

- Setting `AUTH_MODE=none` does not delete the authentication settings saved on the screen.
- While `AUTH_MODE` is in `.env`, the "Require sign-in (OIDC)" switch on the screen cannot be used.
- In personal mode, anyone who can open GAKEI is an admin. If it is exposed to a network, set `HOST=127.0.0.1` (with compose, `GAKEI_BIND=127.0.0.1`) while you work on it.
- If the settings on the screen say oidc but a required value (issuer, client ID, or `PUBLIC_BASE_URL`) is missing or malformed, GAKEI refuses to start and points you to these same steps.

## About `PUBLIC_BASE_URL`

`PUBLIC_BASE_URL` (it has the same name on the screen) is the URL users open in their browser. It must match the redirect URI registered at the IdP. `run.sh` / `run.bat` (and `python -m app`) open `http://{HOST}:{PORT}/` in the browser, which is `http://127.0.0.1:8000/` by default, so use that form (`127.0.0.1`, not `localhost`) when you try it locally. If you want to open GAKEI at `localhost`, set both `PUBLIC_BASE_URL` and the redirect URI at the IdP to `localhost`. Either works, as long as the browser URL, `PUBLIC_BASE_URL`, and the redirect URI all match. Behind a reverse proxy, use the URL on the outside of the proxy (`https://gakei.example.com`). With `https`, the session cookie gets `Secure`.

Behind a reverse proxy, set the proxy's body size limit (such as `client_max_body_size` in nginx) to the largest size you want to accept. GAKEI's own limits are 16 MiB for JSON, an image under 50 MB plus 1 MiB for image imports, and 1 GiB + 1 MiB for lineage ZIP imports. GAKEI rejects larger bodies with 413. While authentication is enabled, GAKEI rejects requests from people who are not signed in with 401, without reading the body (except for the endpoint that receives Mod verdicts, one-time upload URLs, and `/mcp`).

## Checking that it works

- Sign in as an admin (someone in the admin emails). The table of contents in Settings shows "Admin settings" (OpenAI, LLM connections, Auto titles and tags, ComfyUI, MCP, Public share links, Authentication).
- Sign in as another user. "Admin settings" does not appear, and calling the API directly returns 403.
- Log out from the user menu at the top right. You return to GAKEI by way of the IdP's logout, if it has one.

### Authorization codes and logs (I-8, added 2026-09-27)

The `code` (authorization code) in `/api/auth/callback?code=...` stays in uvicorn's access log. It can be used only once and is bound to PKCE (`code_verifier`), so seeing the log is not enough to abuse it (low risk). If this concerns you, drop the query string for this path from the logs at your reverse proxy, or turn off uvicorn's access log.

## Using it with Docker (compose)

The steps on the screen work as they are. The secret is stored in `secrets.json` in `DATA_DIR` (`/data` in the container), so do not delete the volume. To configure with `.env`, use the same variables as above: `compose.yaml` reads `.env` at the repository root.

Set `PUBLIC_BASE_URL` to the URL you open on the host side, which is determined by `GAKEI_BIND` / `GAKEI_PORT` (for example, `http://192.168.1.10:8000`). For an external IdP such as Google, that is all you need. If Keycloak runs on the host, both the container and the browser must be able to reach the IdP by the same name. `localhost` means something else inside the container, so use the host's IP address, such as `http://192.168.1.10:8080/realms/gakei`.

If you open the settings screen from another PC on the LAN to enable authentication, GAKEI is exposed to the LAN in personal mode during that time. Keep it short, and until you finish, do not expose it anywhere that people you don't trust can reach.

In personal mode, open GAKEI by IP address (for example, `http://192.168.1.10:8000`) or `localhost`. If you use a host name (for example, `http://gakei.lan:8000`), the request is rejected with 421 unless that name is the `PUBLIC_BASE_URL` host or is listed in `ALLOWED_HOSTS` (a defense against DNS rebinding; see [configuration.md](configuration.md)). Once authentication is enabled, `Host` is not checked. In either mode, update requests from another site (where `Origin` is not GAKEI itself) are rejected with 403.

## Entra ID

Entra ID is also an OIDC issuer, so the same steps should work once you create an app registration (Web platform, redirect URI `{PUBLIC_BASE_URL}/api/auth/callback`, client secret). The issuer has this form:

```
https://login.microsoftonline.com/<tenant ID>/v2.0
```

You may need to add the `email` claim under "Token configuration" in the app registration. This has not been tested against the real service yet.

## During development (Vite dev server)

The screen served by `npm run dev` (`http://localhost:5173` by default in Vite) proxies `/api` to the backend. The return from sign-in also goes through it, so set `PUBLIC_BASE_URL` to `http://localhost:5173` and the redirect URI at the IdP to `http://localhost:5173/api/auth/callback` (this is the one case that uses `localhost`, to match Vite). Open the settings screen at `http://localhost:5173` too.

## Troubleshooting

| Symptom | What to check |
|---|---|
| The connection dialog says "Could not fetch the discovery document" | The server cannot reach the issuer URL (wrong URL, IdP not running, or `localhost` used from inside a container). Check that you can open the issuer URL with `/.well-known/openid-configuration` appended |
| The test sign-in popup does not open | The browser is blocking popups. Allow them for the GAKEI URL |
| The test sign-in succeeded, but the settings screen shows no result | You opened the settings screen at a URL other than `PUBLIC_BASE_URL` (`localhost` and `127.0.0.1` count as different). Open it again at the same URL as `PUBLIC_BASE_URL` |
| The test sign-in says the email address "is not in the admin emails" | Save the admin emails first. Check that they match the user's email at the IdP (case is ignored) |
| The test sign-in says "Sign-in failed" | Check the issuer, the client ID, the secret (set for a public client, or missing for a confidential one), and the redirect URI registered at the IdP. The cause is in the server log |
| The "Require sign-in (OIDC)" switch cannot be used | Read the reason next to the switch. It is one of these: `AUTH_MODE` is set in `.env`, the test sign-in is not done (repeat it after changing the connection), or the person who did the test sign-in is not in the admin emails |
| GAKEI stops right after startup (authentication settings are incomplete) | The issuer, client ID, and `PUBLIC_BASE_URL` are all required. If the settings on the screen say oidc, add `AUTH_MODE=none` to `.env`, start GAKEI, and fix them on the screen ("If you are locked out") |
| Nobody can sign in | Disable authentication temporarily with the steps in "If you are locked out", then fix it |
| Pressing "Log in" shows "Cannot reach the identity provider" (502) | The server cannot reach the issuer (wrong URL, IdP not running, or `localhost` used from inside a container). The cause is in the server log |
| The IdP shows `redirect_uri_mismatch` / `Invalid parameter: redirect_uri` | The redirect URI registered at the IdP does not match `{PUBLIC_BASE_URL}/api/auth/callback` (`localhost` and `127.0.0.1` count as different) |
| Google shows "Google hasn't verified this app" / `access_denied` | The consent screen is in Testing and the account is not in Test users. Add it, or publish the app |
| "Login could not be completed" right after returning to GAKEI | Check the server log. Possible causes include a secret set for a public client (or missing for a confidential one), clock drift, and an IdP URL the container cannot reach. Once a connection is registered on the screen, `OIDC_CLIENT_SECRET` in `.env` is not used |
| "This email address is not allowed to sign in to GAKEI" | The domain is not in the allowed sign-in domains. For an admin, add the address to the admin emails |
| The admin settings do not appear after signing in | Check that the admin emails match the user's email at the IdP (case is ignored). The settings on the screen take precedence over `.env`, so if changing `AUTH_ADMIN_EMAILS` has no effect, look at the value on the screen |
| Sign-in repeats in a loop behind an `https` proxy | Check that `PUBLIC_BASE_URL` is `https://…` (this value decides whether the cookie gets `Secure`) |
| A user without an email is refused | Set an email for the user at the IdP, or add a scope that includes the `email` claim |
