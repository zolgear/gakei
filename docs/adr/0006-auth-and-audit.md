# ADR-0006: Authentication and audit trail

**Status:** Proposed
**Date:** 2026-09-21

## Context

When an organization uses AI, it must be able to show later who entered what, when, and what was output. The tool is also for a single organization, so its users are limited to the organization's Entra ID users.

An audit trail needs three properties: everything is recorded, records are not altered later, and each execution is tied to the real person.

## Decision

### Authentication

- **Single sign-on with Entra ID.** The hosting platform's built-in authentication (Easy Auth in Container Apps / App Service) sits in front, so unauthenticated requests never reach the app.
- The API reads the user's oid, name, and email from the headers the platform adds (`X-MS-CLIENT-PRINCIPAL` and others), and registers the user in the `user` table on first access.
- There are only two roles, `user` and `admin`. They are assigned with Entra ID app roles (or groups).
- Local development uses a fixed development user, enabled by an environment variable. Startup checks that it is disabled in production.
- Connections to Azure OpenAI, Blob Storage, and PostgreSQL use a managed identity. The app holds no API keys or connection strings.

### Authorization

- Per project. The creator is the owner and can add members. Members can view and run.
- `admin` can view all projects (to check the audit trail).
- (To be confirmed) If it suits operations better for all employees to see all projects, member management can be dropped to make this even simpler.

### Audit trail

The audit trail has two layers.

1. **The Run record (authoritative).** `run` / `run_input` / `asset` from ADR-0003. It includes the prompt, the parameters sent to the API, input images, output images, the model and deployment name, usage, who ran it, times, and failure details. Append-only.
2. **The `audit_event` table.** Records operations that do not appear in a Run.

| Column | Content |
|---|---|
| id, occurred_at | |
| user_id | Who did it |
| action | `asset.upload`, `asset.download_original`, `asset.delete`, `project.create`, `project.member_add`, `export.create`, `admin.view`, and so on |
| target_type, target_id | Target |
| detail (JSONB) | Supplementary information |
| ip, user_agent | |

- The app's DB role is not allowed to UPDATE / DELETE either of them (`audit_event` allows only INSERT and SELECT).
- Deletion is soft delete only. Physical deletion will be defined separately, as a manual operation by admins, once the retention policy is decided.
- For admins, provide a list of Runs filtered by period, user, and project, and a CSV export (Phase 2).

### Added 2026-11-01

- `audit_event` was implemented in ADR-0059 section 7. The `ip` column in the table above became `client_ip`, and `ip_id` was added to filter by IP. Recording starts with operations on IP materials, teams (ADR-0058), and locks (ADR-0060).
- "Authorization per project" will not be built. Teams (ADR-0058) and IP permissions (ADR-0059) replace it.

## Options Considered

### Where to implement authentication

| Option | Assessment |
|---|---|
| A: The platform's built-in authentication (adopted) | Almost no app code. No chance of mistakes in implementing token validation. Local development needs a substitute |
| B: MSAL in the SPA, JWT validation in the API | Does not depend on the platform, but adds implementation and configuration (two app registrations, scopes, CORS) |
| C: Our own IDs and passwords | Out of the question for a tool used inside an organization. Accounts of people who leave would not be disabled along with their organization account |

### How to keep the audit trail

| Option | Assessment |
|---|---|
| A: Make the provenance data itself append-only, plus an operation log table (adopted) | The audit trail and the real data cannot diverge. No extra mechanism needed |
| B: Rely only on app logs (Log Analytics) | Weak retention and searchability. Hard to link to images |
| C: Event sourcing | Highly tamper-resistant, but overkill at this scale |
| D: Embed C2PA / IPTC in images | Useful for proving provenance after an image leaves the organization, but no substitute for an audit trail inside it. Phase 3 |

## Trade-off Analysis

Authentication option A depends on the Azure platform, but hosting on Azure is already decided (ADR-0007), so this does no real harm. If we move on-premises in the future, a reverse proxy (oauth2-proxy or similar) can add the same headers and the app does not have to change.

The audit trail is not met by building a special audit feature. It is met because everyday data cannot be erased or rewritten. This leaves the fewest gaps and is also the smallest implementation.

## Consequences

- People joining and leaving is handled through Entra ID.
- Requests to delete something are met with a soft delete. A procedure for cases that need complete deletion (such as a sensitive image uploaded by mistake) must be defined as part of operations.
- This does not prevent alteration by someone with DB admin privileges. If that becomes necessary, consider a hash chain over Runs or periodic export to immutable storage.

## Action Items

1. [ ] Decide the visibility (by membership, or everyone sees everything)
2. [ ] Decide the retention period according to the rules of the organization that runs the tool
3. [ ] Create the Entra ID app registration and app roles (`user` / `admin`)
4. [ ] Minimize the privileges of the app's DB role (`run_input` and `audit_event`: INSERT / SELECT only)
