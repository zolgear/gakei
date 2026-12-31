# ADR-0034: Configure authentication from the admin settings screen

**Status:** Proposed
**Date:** 2026-10-04

On 2026-10-04 the user gave these instructions (Issue #73).

- Add "Authentication" to the admin settings, so that authentication mode can be enabled, and operated after it is enabled, from the screen.
- When OIDC is chosen, do not show the sign-in screen until the admin users are set and a test sign-in by an admin from the settings screen succeeds.
- Normally the settings in the DB take precedence. However, provide a workaround in the configuration file for disabling OIDC in an emergency.

On the same day, the user also decided these four points.

- If `AUTH_MODE` is written in `.env`, it takes precedence over the DB (whether none or oidc).
- Existing `OIDC_*`, `AUTH_ADMIN_EMAILS`, and similar values in `.env` are used as initial values for items that have no value in the DB.
- All OIDC items can be set on the screen (except `AUTH_SECRET`).
- The test sign-in happens in a popup.

## Context

- In ADR-0019 section 1, the authentication mode is switched in `.env`. The mode is fixed at startup.
  - `main.py` assembles `SessionMiddleware` (`gakei_oidc`), whether `/docs` exists, and `app.state.oidc_client` according to the mode.
  - Users cannot use OIDC without writing `.env` and restarting.
- If it is enabled with wrong settings, nobody can sign in, admins included.
  - Examples of wrong settings: a typo in the issuer URL, the redirect URI, or an admin email.
  - The mistake is noticed only after the restart, and the only fix is to edit `.env` and restart again.
- Other admin settings can already be changed on the screen (ADR-0017, 0024, 0029, 0031). Only authentication remains in `.env`.

## Decision

### 1. Where values come from, and precedence

| Item | Precedence |
|---|---|
| Authentication mode | `.env` if `AUTH_MODE` is set there **explicitly** → DB → default `none` |
| Issuer, client ID, scopes, `PUBLIC_BASE_URL`, admin emails, allowed domains, session length | DB → `.env` → default |
| Client secret | `oidc_client_secret` in `DATA_DIR/secrets.json` → `OIDC_CLIENT_SECRET` in `.env` |
| `AUTH_SECRET` | As before (not handled on the screen) |

- In the DB, values go in the `auth.*` keys of `app_setting`. The secret is not put in the DB (the same as the OpenAI key. ADR-0012).
- While `AUTH_MODE` is set explicitly in `.env`, the mode switch on the screen is disabled and the source is shown as ".env" (handled the same as the Base URL in ADR-0017).
- **Emergency disabling:** write `AUTH_MODE=none` in `.env` and restart. The authentication settings in the DB are not deleted, so removing the line from `.env` and restarting restores them.
- The screen shows where each value comes from (screen / .env / default).
- No part of the client secret is returned. Only "is it configured" and its source are returned (ADR-0019 section 5).
- Existing users who run oidc with `.env` alone keep working as before without doing anything.

### 2. Steps to enable it (preventing lockout)

1. **Register the connection.** The admin enters the following in a dialog.
   - Issuer, client ID, secret, scopes, `PUBLIC_BASE_URL`
   - What is entered becomes a **draft**. The format is checked and the Discovery document is fetched at this point.
   - The screen shows the redirect URI to register at the IdP (`{PUBLIC_BASE_URL}/api/auth/callback`).
2. **Set the admin emails.**
3. **Do a test sign-in.** In a popup, sign in to the IdP with the draft settings.
   - The return URL is the same `/api/auth/callback` as for a normal sign-in. A mark in `gakei_oidc`, the cookie used during the procedure, tells them apart. This avoids adding another URI to register at the IdP.
   - It succeeds when both of these hold.
     - The ID token passes validation (ADR-0019 section 2).
     - The email is verified (ADR-0019 section 3, M-1) and is included in the admin emails.
   - On success, the following happens.
     - The draft becomes the registered connection.
     - The fingerprint of the connection settings (issuer, client ID, hash of the secret, scopes, `PUBLIC_BASE_URL`) and the email that signed in are recorded.
4. **Set the authentication mode to oidc and save.** Saving is possible only when both of these hold.
   - The recorded fingerprint matches the current connection settings.
   - The email that signed in during the test is included in the admin emails as they will be after saving.

- When a test sign-in is done in personal mode (none), a session is created for that sign-in and its cookie is handed over in advance.
  - The cookie is not used while in personal mode.
  - From the moment of switching to oidc, the admin who was operating the screen stays signed in.
- When a test sign-in is done while oidc is enabled, no session is created. The current session stays as it is.
- On enabling, values that came from `.env` are copied to the DB. After that, it keeps working even if they are removed from `.env`.

### 3. Operations after it is enabled

- **Replace the connection.** Do steps 1 and 3 of section 2 again (the connection is not replaced until the test succeeds).
  - If the issuer changes, `app_user` rows (unique by issuer and subject) are created anew, as different people.
  - Data is not reassigned. The dialog shows a caution.
- **Change the admins, allowed domains, or session length.** These are applied with "Save" on the page ("applied on save" in ADR-0031).
  - While oidc is enabled, the admin emails after saving must include **the person making the change**.
- **Disable it (oidc → none).** A confirmation dialog appears before saving.
  - Sessions and `app_user` are not deleted.
  - If it is enabled again, they can be used as they are.

### 4. Switching without a restart

- The effective settings and the finished OIDC client are kept in the process (`app.state.auth_runtime`).
  - They are read from the DB at startup.
  - They are rebuilt when a save through the settings API succeeds. The api is one process, and the worker runs inside it.
- Every request looks at this. All places that used to read the mode or `AUTH_ADMIN_EMAILS` from `Settings` are switched to it.
- `SessionMiddleware` is always installed. Outside the sign-in procedure its content is empty, so no cookie is sent.
- The routes `/docs`, `/redoc`, and `/openapi.json` always exist. They return 404 while oidc is in effect.
- The startup check (ADR-0019 section 1) is made against the effective settings, after reading the DB.
  - If the mode is oidc and a required value is missing, startup is aborted.
  - When aborting, it tells the user to write `AUTH_MODE=none` in `.env` and restart.

### 5. Screens

- Add "Authentication" (`/settings/authentication`) to the admin settings (add it to the table in ADR-0031 section 1).
  - It is always shown in personal mode. In oidc it is shown only to admins.
- The items fit the types in ADR-0031 section 2.
  - Connection: "connection". It is handled with a card and a dialog, and the test sign-in is also done here.
  - Mode, admin emails, allowed domains, session length: "applied on save".
- The mode switch is disabled until the conditions are met. The reason is written near the switch.
  - The conditions are that the test is done, that the admin emails include the person who did the test, and that `.env` does not lock the mode.

## Options Considered

### Emergency disabling

| Option | Assessment |
|---|---|
| `AUTH_MODE` in `.env` takes precedence over the DB (adopted) | The user's choice. Uses the existing variable as is. Can pin the mode to either none or oidc |
| A dedicated variable (such as `AUTH_FORCE_NONE=1`) | The meaning is clear, but it adds a variable. It offers no way to pin the mode to oidc |
| Listen only on 127.0.0.1 when the mode is none | Keeps people on the LAN from using it without authentication. But with Docker, because of how `-p` works, it would become unreachable |

### Form of the test sign-in

| Option | Assessment |
|---|---|
| Popup (adopted) | Input on the settings screen is not lost. The result can be returned to the original screen |
| Navigate in the same tab | No need to worry about popup blocking. But the user leaves the screen until they come back |

## Consequences

- These sections of ADR-0019 are changed by this ADR.
  - Section 1, "The authentication mode is switched in `.env`"
  - Section 3, "Admin is determined by the email list in `.env`"
  - `.env` becomes a source of initial values and a means for emergencies. The rule for determining admins (a list of emails, re-evaluated on every request) does not change.
- The mode is no longer fixed at startup. Every place that looks at authentication goes through `auth_runtime`.
- `docs/auth.md` puts the procedure on the screen first and gets a section on what to do "if you are locked out".

## Action Items

1. [ ] `domain/auth_settings.py`, `auth_runtime`, replacing the places that read the mode, and the startup check
2. [ ] `/api/settings/auth`, `/api/auth/test-login`, and the branch in the callback
3. [ ] Screens (the authentication page, the connection dialog, the test sign-in popup) and their text
4. [ ] `docs/auth.md`, `docs/configuration.md`, `.env.example`, README, CLAUDE.md
5. [ ] On real instances of mock-oauth2-server and Keycloak, enable it from personal mode using only the screen, and check everything through emergency disabling
