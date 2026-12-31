# ADR-0020: User avatars (upload, or choose from generated images)

**Status:** Proposed
**Date:** 2026-09-27

## Context

ADR-0019 added OIDC sign-in, and the user menu at the top right shows only the initial of the name. A user asked for more: this is an image generation tool, so it is dull that you cannot choose your avatar from your own generated images. We could use the `picture` claim from the IdP (such as Google), but whether it exists differs by IdP, and it does not answer the request to use generated images.

## Decision

### 1. Scope

- Avatars are a feature of **oidc mode only**. Personal mode (`AUTH_MODE=none`) has no users, so the settings screen does not show it either.
- You can change only your own avatar. We do not build a way for admins to change someone else's avatar.
- An image can come from two places: **uploading a file** (PNG / JPEG / WebP, up to 20 MB) and **choosing an image from the stock (an existing Asset)**. Both go through the same processing that makes it square.

### 2. Storage

- An avatar is **not an Asset.** It is not a work (a result or an input), it must not appear in the stock or the lineage graph, and replacing or deleting it may physically erase it because it is not part of the audit trail (outside the append-only rule of ADR-0003).
- It is saved at `DATA_DIR/avatars/{user_id}.webp`. The area the user chose (section 5) is cropped to a square and made into a 256×256 WebP (with Pillow on the server). If no area is given, the central square is used.
- `app_user.avatar_sha256` (nullable) holds the hash of the content, used for cache busting in the URL (`?v=`) and for the `ETag`.
- When chosen from an Asset, a copy made from the original at that point is saved. The avatar remains even if the source Asset is deleted later (no reference is kept).

### 3. API

| Method | Path | Content |
|---|---|---|
| `POST` | `/api/users/me/avatar` | Uploads multipart `file` and makes it your avatar. The optional form field `crop` (a JSON string `{x, y, width, height}` in pixel coordinates of the source image) sets the area to crop |
| `POST` | `/api/users/me/avatar/from-asset` | Makes an avatar from the Asset (not deleted) in `{ "asset_id", "crop"? }`. `crop` is in pixel coordinates of the original |
| `DELETE` | `/api/users/me/avatar` | Removes the avatar (the display goes back to the initial) |
| `GET` | `/api/users/{user_id}/avatar` | `image/webp`. Anyone signed in can see anyone's (it is shown in the history). 404 if there is none. `Cache-Control: private, max-age=31536000, immutable` (the URL carries `?v=<first 8 characters of sha256>`, so it can be treated as immutable) |

- Add `avatar_url: string | null` to `AuthUser` and `CreatedBy` (`/api/users/{id}/avatar?v=…`, or null if there is none). The screen looks only at whether the URL exists.
- In personal mode, `/api/users/me/avatar*` is 404 (handled the same as `t("auth.disabled")`).
- Image validation follows the same policy as existing uploads (`domain/sizes.py`, `ingest_upload`): Pillow must be able to decode it, the `Image.MAX_IMAGE_PIXELS` limit applies, and the type is judged by the content, not the extension. For animations, only the first frame is used.

### 4. Screens

- **Settings → User settings → "Profile"** (oidc mode only): the current avatar (or the initial if there is none), "Upload image", "Choose from stock", and "Remove". For choosing from the stock, the thumbnail list in the dialog for adding input images (ADR-0009 section 1, `AddInputImagesDialog`) is extracted into a shared component and used in a mode that picks a single image. Either way, after choosing, the cropping dialog (section 5) comes before confirming.
- The avatar in the user menu has no border (from the review on 2026-09-27: "no frame needed").
- The user menu (top right) shows the avatar if there is one, otherwise the initial.
- A small avatar (16 to 20px) is shown next to the name of the person who ran it on history cards and in the run details.

### 5. Cropping (shared component. Added 2026-09-27)

- The review showed that with fixed central cropping, an image with the face near the edge cannot be used. So we build **a dialog for choosing the area to crop**. It is a shared component, not only for avatars, so that it can serve other uses (such as cropping part of an input image in the future).
- Screen side: in `features/crop/`, a `CropEditor` takes an image and an aspect ratio (`1` for square, `null` for free) and returns **a rectangle in pixel coordinates of the source image** (drag the frame to move it, and use the four corner handles to resize it; the ratio is locked when one is given). An `ImageCropDialog` puts it in a modal. Coordinate conversion and keeping the aspect ratio live in pure functions (`cropMath.ts`) and are tested.
- Server side: the server does the cropping (no re-encoding in the browser, and originals of stock images do not have to be sent to the browser). The area is received in pixel coordinates of the source image. A rectangle that extends outside the image or is empty is a 422. Post-processing specific to a use (for avatars, making it square and shrinking it to 256px) is done by the function for that use.
- We do not build zoom, rotation, or free-form cropping (the "advanced image editing" non-goal in ADR-0001).

### What we do not build

- UI for choosing a zoom level or rotation, keeping several avatars, use of the IdP's `picture` claim, avatars in personal mode, and admins changing other people's avatars.

## Options Considered

| How to store it | Assessment |
|---|---|
| A: One WebP in `DATA_DIR/avatars/` (adopted) | Simple. Does not mix with the stock or lineage. Deletion can be physical |
| B: Save it as an Asset and reference it with `app_user.avatar_asset_id` | Can use the existing delivery path, but needs many workarounds: it appears in the stock, cannot be deleted (append-only), and needs derived images |
| C: The IdP's `picture` claim | The smallest implementation, but it depends on the IdP and cannot use generated images |

## Consequences

- This adds one column to `app_user`, four API endpoints, and one section in the settings screen.
- `DATA_DIR/avatars/` is added to what needs backing up (the README's description of `DATA_DIR` still applies as is).
- Avatars are visible to other users (as the person who ran something in the history). Dealing with offensive images is left to operations (an admin asks the person).

## Action Items

1. [x] Migration for `app_user.avatar_sha256`, `domain/avatars.py` (squaring, saving, deleting), `api/users.py`
5. [x] The shared cropping component (`features/crop/`) and accepting `crop` (section 5)
2. [x] `avatar_url` in `AuthUser` / `CreatedBy`
3. [x] "Profile" in the settings screen, turning the stock picker into a shared component, and showing avatars in the user menu, history, and run details (Japanese and English)
4. [x] Add it to `docs/adr/README.md`
