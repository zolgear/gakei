# ADR-0058: Teams (a working unit of users, with leads)

**Status:** Proposed
**Date:** 2026-11-01

On 2026-11-01 the user decided the following.

- Create a unit that groups users, in order to decide who may use IP materials (ADR-0059).
- The unit is flat (no hierarchy).
- Each unit has leads, who manage their own unit and the IPs they are responsible for.

## Context

In authentication mode, users cannot see each other's Runs or images (ADR-0025). The only thing that groups users is the roles `user` and `admin` (ADR-0019). ADR-0006 designed "per-project authorization", but it was never built, and ADR-0025 changed the rule to "the owner only".

Copyrighted materials entrusted by other companies (ADR-0059) may be used only by people with permission, and it must be possible to show the scope of that permission later. If permission were granted to people one by one, it would have to be granted again at every transfer or addition of staff, and the list of grants would be hard to read. In practice the work is done by "the group in charge of this project", so permission can be granted to that group as a unit.

"Groups" for organizing images (ADR-0022) already exist, so the unit of people is called a "team" to keep them apart.

## Decision

### 1. Scope

- **A team is a set of users and has no hierarchy.** Nesting, department hierarchies, and parent-child relations between teams are not built. One person may belong to several teams.
- **Teams are used only in authentication mode (`AUTH_MODE=oidc`).** Personal mode has one user, so the team screens are not shown.
- **A team is a classification of users, not provenance.** Renaming, adding and removing members, and deleting a team (soft delete) can be done freely. However, additions, removals, and deletions are kept in the audit log (`audit_event` in ADR-0059, section 7), because knowing who was in which team and when is needed to show the scope of permission for an IP.

### 2. Roles

| Role | What they can do |
|---|---|
| Administrator (`admin`) | Create, rename, and delete teams. Choose leads. Add and remove members of any team |
| Lead | Add and remove members of their own team. Cannot add or remove leads (administrators only) |
| Member | Receives the permission granted to the team by belonging to it. Can see the list of teams and the members |

- A lead is expressed as a mark on a team member (`team_member.role = 'lead'`). One team may have several leads.
- A lead can also be a manager of an IP (ADR-0059, section 2). Being the lead of a team and being the manager of an IP are decided separately.

### 3. Data model

| Table | Columns |
|---|---|
| `team` | id, name, description, created_by_user_id, created_at, updated_at, deleted_at |
| `team_member` | team_id, user_id, role (`member` / `lead`), added_by_user_id, added_at. The primary key is (team_id, user_id) |

- Removing a member deletes the row. The history of additions and removals is kept in `audit_event`.
- When a team is deleted, the IP permission granted to that team (ADR-0059, section 4) stops working.

### 4. API

`/api/teams` (404 when not in authentication mode). List (`scope=mine` for the teams the user belongs to, `scope=all` for administrators only), create, rename, and delete (administrators), details (administrators and members; 404 for others), and add a member (by email address), change a role (administrators), and remove a member.

### 5. Choosing users

- Only people who have signed in once and have an `app_user` can be added as members. They are looked up by email address.
- Syncing from IdP groups (the `groups` claim) is not built this time. If it becomes necessary, it will be added to this ADR.

### 6. Screens

- Add a "Teams" page (`/settings/teams-admin`) to the admin settings: the list of teams, creating, renaming, deleting (with confirmation), and members and leads.
- Add a "Teams" page (`/settings/teams`) to the user settings. Users see the teams they belong to and the members. Leads add and remove members here.
- Both are a single list. Pressing a team's row opens its members below it.
- The list, and adding and removing members, must also work at narrow widths (ADR-0009).

### 7. Relation to ADR-0025

Joining a team does not let members see each other's Runs or images; that stays as it is. Teams have an effect only on IP materials and their derivatives (ADR-0059, section 6).

## Options Considered

### Option A: Grant permission per person
**Pros:** One table fewer.
**Cons:** Permission has to be granted again at every transfer or addition of staff. The list of grants grows with the number of people and is hard to explain to the rights holder.

### Option B: Flat teams (adopted)
**Pros:** Fits how the work is actually done (a group per project). Permission can be read per team.
**Cons:** Organizations that want permission inherited through a department hierarchy have to create teams side by side.

### Option C: A hierarchical organization (company > department > team)
**Pros:** Mirrors the structure of a large organization as it is.
**Cons:** Needs rules for inheriting permission, and the scope becomes hard to explain. Too large for a tool aimed at a single organization (ADR-0001).

### Option D: Use IdP groups as they are
**Pros:** People are managed in one place, the IdP.
**Cons:** IdPs differ in how they expose groups, and a group cannot be made without asking the IdP administrator. Leave room to add syncing later, and pass on it this time.

## Trade-off Analysis

The deciding factor is the user's decision: teams are flat. Granting permission to teams instead of people reduces the work at transfers and also keeps the list of grants readable. So that a hierarchy and IdP syncing can be added when needed, permission checks go through one function that returns "the set of teams the user belongs to".

## Consequences

- The admin settings and the user settings gain a "Teams" page.
- The tables `team` and `team_member` are added (migration).
- IP permission (ADR-0059) can be granted to a team or a person.
- The "per-project authorization" of ADR-0006 stays unbuilt and is replaced by teams and IP permission (a note is added to ADR-0006).

## Action Items

1. [x] `team`, `team_member`, and the migration
2. [x] The administrators' API (create, change, delete, leads) and the leads' API (adding and removing members)
3. [x] The function that returns the teams a user belongs to (`domain/teams.py`)
4. [x] The "Teams" pages in the admin settings and the user settings
5. [x] Keep additions, removals, and deletions in `audit_event` (ADR-0059, section 7)
6. [x] The note in ADR-0006
