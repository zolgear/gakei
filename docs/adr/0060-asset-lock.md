# ADR-0060: Locks (preventing delivered, shared, or submitted images from being deleted)

**Status:** Proposed
**Date:** 2026-11-01

On 2026-11-01 the user decided the following.

- There is no state such as "delivered".
- Instead, things that were delivered, shared, or submitted can be locked to prevent deletion.
- The ancestors of a locked image (the images and Runs it came from) cannot be deleted either.

## Context

For images made from entrusted materials (ADR-0059) and images handed to a client, it must be possible to show what was handed over and how it was made, even after the handover. Today the owner can delete Runs and images at any time (soft delete. ADR-0003, ADR-0008). The rows remain after deletion, but they are no longer visible on screen and drop out of the lineage graph. If an image that was handed over, or one of its sources, is among the things deleted while tidying up, showing it later takes extra work.

Having a "delivered" state would move toward a flow of approval and confirmation (a non-goal in ADR-0001), and what the state means differs between organizations. What is needed is not a state but a mark that says "do not delete this".

## Decision

### 1. What is locked, and the effect

- **A lock is placed on an Asset.** It works in both personal mode and authentication mode.
- **A locked Asset cannot be deleted.** Deleting the Asset, and deleting the Run that output it, are refused (409, with the reason).
- **The ancestors of a locked Asset cannot be deleted either.** This is not limited to the primary parent: it covers all input Assets found by following the lineage, and the Runs that made them (ADR-0003). This is so that how the image was made can be shown. The delete button of an ancestor is disabled, and a tooltip gives the reason (section 4).
- A lock only stops deletion. Adding to and removing from groups, editing titles and tags, and favorites work as before.

### 2. Locking and unlocking

- **Who can lock:** anyone who can see the Asset (ADR-0025; for IP derivatives, ADR-0059, section 6).
- **What is entered when locking:** the kind (`delivered` / `shared` / `submitted` / `other`) and a note (optional: who it was handed to, a reference number, and so on. The format is free).
- **Who can unlock:** the person who locked it and administrators. For an IP derivative, the managers of that IP can also unlock it.
- Locks are kept in `asset_lock` (asset_id, kind, note, locked_by_user_id, locked_at, unlocked_by_user_id, unlocked_at). Unlocking does not delete the row; it writes who unlocked it and when (a state transition, treated the same as under the append-only rule of ADR-0003). An Asset can have at most one lock that has not been removed. Locking again creates a new row.
- Locking and unlocking are also kept in the audit log (`audit_event` in ADR-0059, section 7: `asset.lock`, `asset.unlock`).

### 3. Handling in other processing

| Processing | Handling |
|---|---|
| `reconcile_storage` (ADR-0046) | Locked Assets with no original, and their ancestors, are only reported and not deleted |
| "Not keeping the image" after a denial by a Mod (ADR-0051, section 4) | Takes precedence over the lock (it is a safety measure). The lock remains, and the display shows that there is no image |
| Destroying the originals of IP materials (ADR-0059, section 9) | Materials cannot be locked. Even if a material is protected as an ancestor, it can be destroyed under the contract (the row and the provenance remain) |
| Lineage export (ADR-0037), share links (ADR-0029) | Whether an image is locked, and the kind of lock, are not included (they are internal information of the organization) |

### 4. Screens

- Locking and unlocking are done in the viewer. A padlock button is placed in the row of actions at the top (to the right of the favorite button). Pressing it opens a small dialog for the kind and the note. While the image is locked the padlock is filled in, and the same button shows the contents (kind, note, date and time, who locked it), with "Unlock" for people who can unlock it.
- A locked image shows a lock mark below the favorite mark on history cards and stock tiles.
- The delete buttons of locked images and their ancestors are disabled, with the reason in a tooltip (viewer, history cards, stock tiles).
- "Locked" is added to the history filters (in the row of filters from ADR-0054).
- Locking and unlocking must also work at narrow widths (ADR-0009).

## Options Considered

### Option A: Have a "delivered" state
**Pros:** The state can be seen in lists.
**Cons:** The meaning of the state differs between organizations, and it tends to grow into a flow of confirmation and approval (a non-goal in ADR-0001).

### Option B: Locks (adopted)
**Pros:** The meaning is clear, because there is only one: "do not delete". The kind and the note record what the lock is for.
**Cons:** Ancestors are protected too, so the screen has to show users why something cannot be deleted.

### Option C: Remove deletion (nothing can be deleted)
**Pros:** Records are certain to remain.
**Cons:** Images from trial and error cannot be tidied up. The stock and the history become hard to use.

### Whether to protect ancestors

| Option | Assessment |
|---|---|
| Protect only the locked image | Simple, but if a source image or material is deleted, how the image was made can no longer be shown on screen |
| Protect ancestors too (adopted) | The lineage has no gaps. The reason something cannot be deleted has to be shown |

## Trade-off Analysis

The deciding factor is the user's decision: a mark, not a state. Protection extends to the ancestors because the purpose of this mark is to be able to show later how an image that was handed over was made. Deletion is a soft delete, so the rows do not disappear, but once they are off the screen, showing them takes extra work.

## Consequences

- The table `asset_lock` is added (migration).
- The APIs for deleting Assets and Runs check for locks, and for whether the target is an ancestor of a locked Asset.
- `reconcile_storage` no longer deletes locked Assets and their ancestors.
- "Locked" is added to the history filters.

## Action Items

1. [x] `asset_lock` and the migration
2. [x] The API for locking and unlocking, and the refusal in the delete APIs (including ancestors)
3. [x] Exclusion from `reconcile_storage`
4. [x] Locking and unlocking in the viewer, the lock mark and delete restriction in the history and the stock, and the history filter
5. [x] Recording in the audit log (`audit_event`) (in the same PR as ADR-0059, or added by whichever goes in later)
