# ADR-0059: IP materials (managing entrusted copyrighted materials, declaring their use, records, and reports)

**Status:** Proposed
**Date:** 2026-11-01

On 2026-11-01 the user decided the following.

- Let administrators and team leads (ADR-0058) provide IP (copyrighted works) of their own company or of others as materials for editing images. Keep this separate from the casual uploads to the stock, with strict access control, records, and status reports.
- The unit of users is a flat team (ADR-0058).
- Images made from materials (derivatives) are shared within the teams that have the same permission.
- Rights holders at other companies are given an exported report. GAKEI is not normally opened to rights holders.
- Projects and units of work can be written freely, to suit the user's organization. They are not constrained by a list or a format.
- There is no "delivered" state. Instead, a lock is added that can be placed on things that were delivered, shared, or submitted, to prevent deletion (ADR-0060).
- A derivative that mixes several IPs can be seen by the managers of any of the IPs mixed into it. This is so that unintended mixing or combining of IPs can be found.
- Taking originals out (downloads, lineage export) is not restricted, because it is not possible to strictly stop people from taking out what they can display on their own screen. The fact that something was taken out is recorded.

## Context

GAKEI has been built so that it can record that entrusted materials were used properly. Provenance records are append-only (ADR-0003), and a Run keeps its inputs, outputs, the person who ran it, and the time (ADR-0006, ADR-0019). Exporting the lineage with the scope "this image and descendants" shows what a material was used for (ADR-0037).

Work that involves copyrighted materials entrusted by other companies has further requirements.

- Entrusted materials are used only by permitted people and only for permitted purposes, and the rights holder can be shown that they were not used outside those purposes.
- It is possible to report, for a given period, which materials were used, for what purposes, how much, and what was made.
- The contract terms (who may use them, for what purposes, whether they may be sent to an external AI) are enforced by the system, without relying on users being careful.
- When the contract ends, the materials can no longer be used, can be destroyed if necessary, and it can be shown that they were destroyed.

Today's stock is a place where users casually put their own images, visible only to the owner (ADR-0025). Anyone can add images, delete them, and have them sent to external AIs (automatic titles and tags, embeddings). Mixing entrusted materials into it cannot meet the requirements above.

## Decision

### 1. Scope and enabling

- **IP materials are kept on a separate shelf from the normal stock.** The rules for importing, visibility, checks on use, and records are separate from those for normal images.
- **They can be used only in authentication mode (`AUTH_MODE=oidc`),** because personal mode cannot show who used them.
- **They are enabled in the admin settings (disabled by default).** While disabled, the IP screens and API are not available (ADR-0009, "hide disabled features from the user's screens"). If the feature is disabled after IP materials have been imported even once, the records and restrictions (section 6) stay in effect.

### 2. IPs and contract terms

- An **IP** is a unit of a work or a copyright. It has a name, a category (own / third party), the name of the rights holder, a description, managers, and a state (active / suspended / terminated).
  - A manager is a person who imports the materials of that IP, grants permission, and views the records and reports. An administrator decides who this is. Usually it is a team lead.
- **Contract terms** are kept in versions, per IP. Changing the terms creates a new version, and old versions are not rewritten. The declaration of a Run (section 5) points to the version that was in effect at the time. The items of the terms:

| Item | Content |
|---|---|
| Contract number, period of validity | Cannot be used outside the period (even if the state is "active") |
| Permitted purposes | A list of purpose names. The manager decides them freely (for example: product design mockups, storyboards for ordering, order instructions, final deliverables) |
| Sending to external AI | `allow` (allowed) / `local_only` (local connections only) / `deny` (not sent to any AI). The type of a connection is `locality` from ADR-0051 |
| Notes | Agreements the system cannot enforce, such as credit lines and prohibited uses (free text). Shown on the screens where the material is used |

- **Suspended** stops use temporarily (grants stop working too). **Terminated** means the contract has ended, and it cannot be undone (section 9).

### 3. Importing materials

- **Only the managers of that IP and administrators can import.** The entry point (`POST /api/ip/{ip_id}/materials`) is separate from normal uploads (`POST /api/assets`).
- As usual, the original of an imported image is stored by sha256 (ADR-0004). Even if someone's stock has an image with the same content, the IP material is created as a separate Asset (duplicate detection does not return the existing Asset).
- An IP material is represented by `ip_material` (asset_id, ip_id, who imported it, when, when it was withdrawn). Its owner is not a person but the IP, and its visibility is decided by sections 4 and 6.
- **Materials cannot be deleted with the normal delete.** When a manager withdraws one (`withdrawn_at`), it can no longer be newly used. The records and the derivatives made so far remain. Destroying originals is covered in section 9.
- **Automatic processing after import follows the contract terms.** Unless sending to external AI is `allow`, automatic titles and tags (ADR-0024) and embeddings (ADR-0033) do not run on external connections (with `local_only`, only local connections are used). The `asset.ingested` event for Mods (ADR-0051) is sent, but no image is attached for Mods with an external connection.

### 4. Permission to use (grants)

- **A grant gives an IP to a team (ADR-0058) or a person.** Managers and administrators can grant.
- Items of a grant: the period (start and end), the permitted purposes (a subset of the purposes in the contract), and the permission level. There are two levels.

| Level | What it allows |
|---|---|
| View | See materials and derivatives in lists and details. Downloading originals and exporting lineage are also possible (kept in the audit log) |
| Use as input | Use materials and derivatives as input to a Run (the declaration in section 5 is required). Includes "View" |

- **Taking originals out is not restricted.** Anything visible can be taken out with a screenshot or similar, so stopping only downloads would not protect it. Instead of stopping them, downloads of originals and lineage exports are kept in the audit log (section 7) and included in the report (section 8).

- To change a grant, revoke the old one and create a new one (to keep a record of who could use what, and when). Revocation and expiry take effect from the next operation.
- Requesting and approving use (a workflow in which people wait) is not built (a non-goal in ADR-0001). Grants are given in advance.

### 5. Declaration and checks at the time of use

- **A Run that uses an IP material, or a derivative of one (section 6), as input requires a declaration when it is submitted.**
  - **Purpose:** chosen from the purposes in the grant (required).
  - **Work note:** free text such as the project, the order, or the unit of work (optional). Neither a format nor a list is set. Notes written before are offered as candidates (only the user's own).
- The declaration is kept in `run_ip_use` (run_id, ip_id, version of the terms, grant, purpose, work note) and is append-only (ADR-0003). If the inputs span several IPs, there is one row per IP.
- **The server checks it** twice: when the Run is created, and just before the worker executes it (the same point as `ai.before_send` in ADR-0051), because a grant can expire in between. It is refused if any of the following applies.
  - The state of the IP is not "active", it is outside the contract period, or the material has been withdrawn
  - The person running it has no valid "Use as input" grant for that IP
  - The chosen purpose is not among the purposes in the grant
  - The provider's connection does not meet the terms for sending to external AI (with `deny`, nothing is sent anywhere)
- A refusal is a 422 before the Run is created, and sets the Run to failed (`error.code = ip_denied`) just before execution. Both are kept in the audit log (section 7).
- **Other paths that send images to an AI are stopped under the same terms.** Examples are attachments to the assistant, the VLM for region detection, and remote embeddings for searching similar images. Processing that calls an external AI goes through the entry points of `ai.before_send` (ADR-0051), so the IP terms are checked there.
- The same applies to Runs created through MCP (ADR-0023). The declaration is passed as tool arguments, and the Run is refused without it.

### 6. Inheritance by derivatives

- **An image made from an IP material is a derivative of that IP.** This is inherited by later generations too, following the lineage. Besides the outputs of Runs, sketches based on an IP image, masks, arrangements, and region images (ADR-0010, 0050, 0053) are derivatives as well.
- Which IPs an Asset is derived from is written to `asset_ip_lineage` (asset_id, ip_id) when the Asset is created, and is not changed afterwards. The lineage is not followed on every read.
- **Visibility:** the following people can see a derivative. This is the only exception to "the owner only" in ADR-0025.
  - The person who made it.
  - People with a valid "View" grant for **every IP** the Asset inherits (including members of a team with the grant). If even one IP without a grant is mixed in, they cannot see it.
  - Managers of **any IP** the Asset inherits. They can see it regardless of whether they have a grant and whether other IPs are mixed in. This is so that unintended mixing of an IP, or IPs being combined with each other, can be found. The IP's page lists the derivatives of that IP and marks those that have other IPs mixed in.
- **Use:** using a derivative as input requires the declaration and checks (section 5), the same as a material. Even the person who made it cannot use it as input once their grant has expired.
- **Taking out:** anyone who can see a derivative can download its original and export its lineage (ADR-0037) (kept in the audit log). Share links (ADR-0029) cannot be created. With a share link, GAKEI itself issues a public URL that needs no sign-in, which would show the material outside its visibility (the grants).
- **Organizing:** deleting derivatives, groups (ADR-0022), and favorites are done by the owner, as before. Preventing deletion is the job of locks (ADR-0060).

### 7. Audit log (`audit_event`)

This ADR implements `audit_event`, which was designed in ADR-0006. It is append-only (no UPDATE or DELETE).

| Column | Content |
|---|---|
| id, occurred_at | |
| user_id | The person who did it |
| action | See the table below |
| ip_id | The IP involved (null if none). Used to filter reports |
| target_type, target_id | The target |
| detail | Additional information (JSON) |
| ip, user_agent | Where the request came from |

| Recorded operation | action |
|---|---|
| Changes to an IP, versions of its terms, and its managers | `ip.create`, `ip.terms_add`, `ip.state_change`, `ip.manager_change` |
| Importing and withdrawing materials | `ip.material_add`, `ip.material_withdraw` |
| Adding and revoking grants | `ip.grant_add`, `ip.grant_revoke` |
| Opening the details of a material, downloading originals (materials and derivatives) | `asset.view_detail`, `asset.download_original` |
| Exporting lineage, exporting reports | `export.lineage`, `export.ip_report` |
| Refused operations | `ip.denied` (what and why) |
| Changes to teams (ADR-0058) | `team.create`, `team.member_add`, `team.member_remove`, `team.delete` |

- Use as input to a Run is not written to `audit_event` again, because the Run and `run_ip_use` are the source of truth for it.
- Displaying thumbnails and lists is not recorded, because there would be too many entries.
- The audit log can be viewed by administrators and by the managers of an IP (only the part for that IP).

### 8. Status report (stage 2)

- For each IP and a given period, the report shows: the number of uses of each material; breakdowns by purpose, work note, team, and person; the number of derivatives made; the number of times images were sent to external AIs (by connection); downloads of originals; refused attempts; and the history of grants.
- It is available on screen, as CSV, and as a report for the rights holder (a single HTML file, based on the delivery mode of ADR-0037). Whether the report includes the names of the people who ran the generations is chosen when exporting (not included by default, as in ADR-0037).
- That materials were "not used outside the permitted purposes" is shown by every use being listed with its declared purpose, and by attempts outside the scope being on record as refusals.

### 9. End of the contract and destruction (stage 2)

- When the state is set to "terminated", all grants stop working, and materials and derivatives cannot be newly used. Derivatives are visible only to the person who made them, the managers of that IP, and administrators (for reporting).
- **Destroying the originals of materials:** done by a manager or an administrator. The original and derived images are deleted by the same mechanism as "Not keeping the image" in ADR-0051, section 4, and the Asset row, the provenance, and the records remain. The destruction is kept in the audit log and included in the report. The originals of derivatives are not deleted (to protect deliverables that are locked (ADR-0060)). If they have to be deleted, the user deletes them in accordance with the agreement with the rights holder.

### 10. Handling in other features

- **ADR-0025:** only the visibility of derivatives (section 6) is an exception. The condition is added to the visibility functions (`domain/visibility.py`), and the decision stays in one place, as now.
- **ADR-0029 (share links):** IP materials and derivatives are not included in the scope of a share.
- **ADR-0037 (lineage export):** anyone who can see them can export them (kept in the audit log). The manifest includes the IP, the version of the terms, and the declaration.
- **ADR-0051 (Mods):** the `subject` of events includes the IP and the declaration. Images are attached for Mods with an external connection only when sending to external AI is `allow`.
- **ADR-0033, ADR-0056 (search, map, group suggestions):** only images within the user's visibility are used (as now).
- **ADR-0060 (locks):** derivatives can be locked. Materials cannot (withdrawal and destruction follow the rules in section 9).

### 11. Screens

- **IP materials panel** (the shield icon in the icon rail; shown only when it can be used): the list of IPs the user can see. Opening one lays out thumbnails of its materials, which can be dragged to use as input.
- **IP pages** (`/ip` is the list, `/ip/:id` is each IP): the name, category, rights holder, and state, plus tabs (materials, terms, managers; for managers and administrators, also grants and the audit log). Only administrators can change the state, and terminating asks for confirmation.
- **"IP materials" in the admin settings** (`/settings/ip`): enabling and disabling the feature, and creating IPs (including the first terms).
- **Stock:** images that are IP materials or derivatives get an IP mark. The details in the viewer show the name of the IP, the version of the terms, and the notes.
- **Generation form:** when an IP image is among the inputs, "Purpose" and "Work note" appear near the submit button, and the form cannot be submitted until a purpose is chosen. The notes from the terms are shown there too.
- Lists, declarations, and grant operations must also work at narrow widths (ADR-0009).

### 12. Stages

| Stage | Contents |
|---|---|
| 1 | Teams (ADR-0058), sections 1 to 7, section 10, section 11 |
| 2 | Section 8 (reports), section 9 (termination and destruction) |

Locks (ADR-0060) can be used independently of IP, so they proceed separately.

### 13. Details decided during implementation (added 2026-11-01)

- **Visibility is split in two:** under normal visibility (`asset_visible` and `get_visible_asset`, which operations that change things also go through), IP materials are visible only to administrators and managers. People with a grant read only the details and the served images, through `get_readable_asset`. This is so that people with a grant cannot change the titles, tags, or groups of a material, or delete it.
- **Materials are not subject to normal deletion or locks:** `DELETE /api/assets/{id}` and locking or unlocking return 409. Withdrawal is done on the IP's page. Materials do not appear in the normal stock list (`GET /api/assets`).
- **Processing after import:** unless sending to external AI is `allow`, the image is not passed to automatic titles and tags, embeddings, or Mods (including subscriptions that wait for a verdict). Only the focal point (computed locally) is calculated. The finer handling of `local_only`, sending only to local connections, belongs to the stage that checks the IP terms at the entry points for sending to external AIs (section 5). The route name passed to Mods is `upload`, a value from the Mod contract.
- **Teams that can be granted to:** managers grant permission even though they are not administrators, so `GET /api/ip/{id}/grant-targets` returns the list of team names (the teams API stays limited to administrators and members).
- **Operations added to the audit log:** `ip.settings` (enabled or disabled), `ip.update` (name, rights holder, description), `team.member_role`, `asset.lock` / `asset.unlock` (ADR-0060).
- **`reconcile_storage` (ADR-0046):** IP materials and their derivatives are not deleted even if the original is missing (only their number is shown, as with locks). Runs with a declaration of IP use are not deleted either.
- **One purpose per declaration, per Run:** even when the inputs inherit several IPs, one purpose is chosen, and the grants for all of the IPs must include that purpose. `run_ip_use` gets one row per IP (the version of the terms and the grant used). The work note is free text and optional.
- **Where inheritance is written:** `assets.ingest` (Run outputs inherit from the inputs; sketches and region images from their base), `compositions.save_composition` (from the materials of the arrangement), and the import of materials (the material itself).
- **Who can read derivatives (section 6):** people with a grant and managers read the details and the served images through `get_readable_asset`, and can also use them as input (subject to the declaration and checks). Only the person who made a derivative can change it: titles, tags, deletion, and so on. The "Derivatives" tab on the IP's page lists them and marks those that also inherit other IPs. Materials themselves are seen under the rules for materials (withdrawn ones are not shown to people with a grant).
- **Other paths that send to external AIs (section 5):** automatic titles and tags, embeddings, region detection, and image attachments to the assistant do not distinguish the type of the destination and, for now, treat it as external. Images of a `local_only` IP are not sent through these even to local connections (erring on the safe side). Telling the types apart so that images can be sent to local connections will be added if it becomes necessary.
- **Generation form:** when an IP image is among the inputs, a declaration area (the name of the IP, the notes from the contract, the purpose, the work note) appears near the submit button. The purposes that can be chosen, and the reasons an IP cannot be used, are requested from `POST /api/ip/usage-check` (images the user cannot read are not counted, and the names of IPs the user cannot see are not revealed).
- **MCP (section 10):** `ip_purpose` and `ip_work_note` are added to the generation tool.
- **Export (section 10):** a lineage ZIP leaves `export.lineage` in the audit log for each IP it contains. Putting the IP and the declaration in the manifest, and putting the IP in the `subject` of Mod events, would change the contract (the version for Mods), so this is not done at this stage. It will be added if it becomes necessary.
- **Marks in lists:** stock tiles, history cards, and the viewer details show a mark (a shield) for IP materials and derivatives. The viewer details show the names of the IPs the user can see and the notes from the contract.
- **Report (section 8):** `GET /api/ip/{id}/report` (the totals on screen. The default period is from the day the IP was created to today. Dates are in UTC and both ends are included) and `GET /api/ip/{id}/report/download?format=html|csv` (the report, and a CSV with one row per use. The CSV has a BOM so that it opens in Excel). Both are for managers and administrators only, and exporting leaves `export.ip_report` in the audit log. The report is a single HTML file and contains no images (materials are shown by their ID and the beginning of the sha256). When names of the people who ran the generations are not included, placeholder names such as "User 1" are used, and a grant to a person is written only as "Individual". The totals on screen are for viewing inside the organization, so they show names.
- **Destruction (section 9):** `POST /api/ip/{id}/materials/destroy`. Only after the IP has been terminated (409 otherwise). It sets `content_withheld_at` on the material Assets, deletes the original and derived images, and also deletes things made from the images (embeddings and so on). If an Asset that is not an IP material shares an original with the same content, that file is not deleted, and this is kept in the audit log (`ip.material_destroy`). Destruction is processing under a contract, not a verdict on the content, so it does not extend to Assets that later import the same content (it is excluded from the propagation to identical content in ADR-0051, section 4).

## Options Considered

### Option A: Only mark images in the normal stock
**Pros:** Little to build.
**Cons:** Anyone can add images, delete them, and have them sent to external AIs. Permission and purposes cannot be enforced, and the records depend on users being careful too.

### Option B: A separate shelf, with grants, declarations, inheritance, and an audit log (adopted)
**Pros:** The system enforces the contract terms, and use is recorded together with a declaration. Reports to the rights holder can be made from the records.
**Cons:** More tables and screens. The visibility rules gain an exception.

### Option C: A workflow for requesting and approving use
**Pros:** A manager can check each case before use.
**Cons:** Every generation involves waiting. This is a non-goal in ADR-0001 (approval workflows). Grants given in advance and a declaration at the time of use are enough, so this is not adopted.

### Visibility of derivatives

| Option | Assessment |
|---|---|
| Only the person who made it (ADR-0025 unchanged) | The rule is simple, but it does not fit how teams actually work with materials |
| People with the same grants, and the managers of the IP (adopted) | Teams can show each other their results. When a grant expires the image is no longer visible, so the scope of the contract and the visibility match. Managers can find mixing and combinations |
| The person who made it, plus only the managers of the IP | Enough for managers to check, but not enough for teamwork |

### Taking originals out

| Option | Assessment |
|---|---|
| Stop it through grants | Downloads can be stopped, but screenshots cannot. It looks protected but actually is not |
| Record it without stopping it (adopted) | It is possible to show who took out what, and when |

## Trade-off Analysis

The deciding factors are that the contract terms are enforced by the system rather than by users being careful, and that the records of use can later serve for reports. Provenance records are already append-only, so once the IP declaration is tied to a Run, the provenance itself becomes the source of truth for use. All that has to be added is grants, declarations, inheritance, and an audit log of operations that do not appear in Runs.

An exception to visibility easily becomes a cause of leaks. Keep the decision in one place, `visibility.py`, and protect it by adding cases for people with a grant, without one, and with an expired one to the ADR-0025 tests (all REST routes and all MCP tools).

## Consequences

- Tables are added for IPs, contract terms, materials, grants, declarations, inheritance, and the audit log (migration).
- In authentication mode, IP derivatives alone become visible to people other than the person who made them (an amendment to ADR-0025).
- The entry points that send to external AIs (ADR-0051) also check the IP terms.
- "Managing entrusted materials and recording their use" is added to the goals of ADR-0001. The non-goals "multi-tenancy" and "approval workflows" do not change (rights holders are not users of GAKEI, and grants are given in advance).
- The `audit_event` of ADR-0006 is implemented.
- Notes on the handling of IP are added to ADR-0029, 0037, and 0051.

## Action Items

1. [x] Enabling in the admin settings, and hiding the screens and API when disabled
2. [x] Tables and API for IPs, versions of the contract terms, and managers
3. [x] The entry point for importing materials, withdrawal, and limits on automatic processing after import
4. [x] The table and API for grants (teams and people)
5. [x] Declarations on Runs and the two checks, the IP terms in `ai.before_send`, and the MCP arguments
6. [x] `asset_ip_lineage` and the visibility of derivatives (`visibility.py`)
7. [x] Handling in share links, lineage export, and Mods
8. [x] `audit_event` and the operations to record
9. [x] The IP pages, the marks in the stock and the viewer details, and the declaration in the generation form
10. [x] Add cases for people with a grant, without one, and with an expired one to the visibility tests
11. [x] Amendments and notes in ADR-0001, 0006, 0025, 0029, 0037, and 0051, and `docs/ip-materials.md`
12. [x] Stage 2: reports (screen, CSV, report file), termination and destruction
