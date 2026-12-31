# IP materials

English | [日本語](ja/ip-materials.md)

This feature is for copyrighted materials entrusted to you by your own company or by others (IP materials). Only the teams and people you permit can use them, and only for the purposes you permit. Their use is recorded, and you can use the records for reports to the rights holder. The design is in ADR-0058 (teams), ADR-0059 (IP materials), and ADR-0060 (locks).

IP materials and teams are a beta feature. How they work and the format of the records may change in later versions.

## Requirements

- GAKEI must run in authentication mode (OIDC) (`docs/auth.md`). It is not available in personal mode, because GAKEI could not show who used a material.
- "Use IP materials" must be on, on the "IP materials" page of the admin settings (off by default).

If you turn it off again, the records of imported materials and the restrictions on images made from them remain.

## Roles

| Role | What they can do |
|---|---|
| Administrator | Enable or disable the feature. Create IPs, and change their name and state (active, suspended, terminated). Assign managers. Create teams and choose their leads |
| IP manager | For their IP: import and withdraw materials, add versions of the contract terms, grant and revoke permission, and view the audit log |
| Team lead | Add and remove members of their own team |
| Person with a grant | View materials (and use them as input, if the grant allows it) |

## Workflow

1. An administrator creates a team under "Teams" (admin settings) and chooses its leads and members.
2. An administrator creates an IP under "IP materials" (admin settings), entering its name, whether it is your own or a third party's, the rights holder, and the first contract terms (contract number, period, permitted purposes, sending to external AI, notes).
3. An administrator assigns managers under "Managers" on the IP's page.
4. A manager imports materials under "Materials". They do not appear in the normal stock, but on the IP shelf (the shield icon in the icon rail).
5. A manager grants permission to a team or a person under "Grants", choosing the permitted purposes and whether the materials can be used as input. A period can also be set.

## Using materials

- If you use an IP material, or an image made from one (a derivative), as input, a declaration appears near the submit button in the generation form. Check the IP's name and the contract notes, choose a purpose, then submit. You can write anything in the work note, such as the project or order (optional).
- GAKEI checks the grant, the purpose, the contract period, and the destination twice: when you submit, and just before the run is executed. If something does not match, nothing is sent and the refusal is recorded.
- Derivatives are visible to the person who made them and to people with a grant for the same IP (such as members of the team), who can also use them as input for the purposes in their grant. An IP manager can see all derivatives of that IP, including ones mixed with other IPs ("Derivatives" on the IP's page).
- IP materials and derivatives cannot be shared with share links. You can export their lineage, but the export is recorded.
- When generating through MCP, pass `ip_purpose` (the purpose) and `ip_work_note` (the work note).

## Contract terms

- To change the terms, create a new version with "Revise terms". Old versions remain, so you can show later which terms applied and when.
- Choose one of three options for sending to external AI:
  - Allowed: materials can also be sent to external connections.
  - Local connections only: materials are sent only to connections set to "Local" in the admin settings (the connection type in ADR-0051).
  - Not sent to any AI: materials are not used as input for generating or editing images, nor for automatic titles and tags or embeddings.
- Unless the option is "Allowed", materials and their derivatives are not used for automatic titles and tags, embeddings, region detection, or assistant attachments (for now, this applies to local connections too). They are not passed to Mods on import either.

## Records

- The audit log ("Audit log" on the IP's page) records changes to the IP and its terms, materials imported and withdrawn, grants added and revoked, views of a material's details, and downloads of originals.
- Downloads of originals are not blocked. Anything that can be shown on screen can be taken out some other way, such as a screenshot, so GAKEI records downloads instead of blocking them.
- The audit log cannot be changed or deleted.

## Reports

Under "Report" on the IP's page (managers and administrators), choose a period to see how the IP was used.

- It shows the number of uses; counts by purpose, by work note, by grantee, by person, and by destination; uses per material; the number of derivatives; downloads of originals; lineage exports; and the reasons for denials.
- "Report (HTML)" is a single HTML file to give to the rights holder. It contains no images. The names of the people who ran the generations are included only if you select "Include names" (by default, placeholder names such as "User 1" are used).
- "CSV" is a list with one row per use (it opens in Excel).
- Exporting a report is recorded in the audit log.

## States

- Suspended: all grants stop working for the time being. You can resume the IP.
- Terminated: all grants stop working, and this cannot be undone. Derivatives are visible only to the people who made them and to managers and administrators.
- Destroyed: for a terminated IP, "Destroy material originals" deletes the originals and reduced-size images of its materials. The records (what was imported when, and what it was used for) remain, and the report shows "Destroyed". If someone added an image with the same content outside this IP, that file is not deleted.
