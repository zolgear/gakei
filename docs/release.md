# Release process

ADR-0021 decided how GAKEI versions are numbered and how releases are automated. This document covers only the actual steps. For the reasons behind the design, see ADR-0021.

## Choosing a version

- Versions follow SemVer (`X.Y.Z`). The only source of truth is `version` in `backend/pyproject.toml` (`version` in `frontend/package.json` is not used).
- While GAKEI is a local MVP, versions are `0.y.z`.
  - Raise `y` for new features users can see and for incompatible changes (such as when the name of a setting or the meaning of something in the database changes).
  - Raise `z` for fixes and small improvements.
  - Move to `1.0.0` when we decide the local MVP is complete, not when work on the main track (Azure) begins.
- Tags are `vX.Y.Z` (with a leading `v`). Tag only commits on main (main points only to released states; development happens on dev. See "Branches" below). Prereleases are `vX.Y.Z-rc.N` (a candidate for the upcoming `X.Y.Z`. `pyproject.toml` stays at `X.Y.Z`, and only the part of the tag before `-` is compared).

## Branches

- **`main` (default branch):** points only to released states. This is what users get from `git clone` and the launch scripts. It is updated only by PRs from `dev`. Tags go only on main.
- **`dev`:** where development comes together. Features and fixes are collected as Issues, built on a working branch cut from `dev`, and sent as a PR to `dev` (`gh pr create --base dev ...`. GitHub's PR screen defaults to `main`, so change the base to `dev`).
- `main` and `dev` are protected by rulesets: changes only through PRs (0 approvals required), CI must pass (`test (ubuntu-latest)` and `docker build & smoke test`), and force pushes and deletion are not allowed. `v*` tags cannot be deleted or overwritten (admins can bypass this).
- CI runs on PRs, on pushes to `main` / `dev`, on a weekly schedule, and when started manually. Windows tests do not run on PRs from working branches (where the base is not `main`). A push to `dev` runs only the tests where the OS makes a difference (the pytest marker `windows`). The release PR (`dev` → `main`), pushes to `main`, scheduled runs, and manual runs run all the Windows tests (ADR-0012).

## Release steps

1. On `dev`, create a PR that raises `version` in `backend/pyproject.toml`, and merge it.
2. Create a `dev` → `main` PR and merge it (use a title such as `Release vX.Y.Z`. The body can be empty, because the GitHub Release notes are generated from the list of PRs).

   ```bash
   gh pr create --base main --head dev --title "Release vX.Y.Z" --body ""
   ```

3. Bring main up to date, tag it, and push the tag.

   ```bash
   git switch main && git pull
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

4. The `Release` workflow runs in GitHub Actions (triggered by the tag push). It takes about 10 minutes, including the multi-architecture build for `linux/amd64` and `linux/arm64`. Watch the Actions log to make sure nothing fails partway.
5. When it finishes, check these two things.
   - `vX.Y.Z` is listed in GitHub Releases, with `THIRD_PARTY_NOTICES.txt` attached.
   - `ghcr.io/zolgear/gakei` has the tags `X.Y.Z`, `X.Y`, and `latest` (a prerelease has only `X.Y.Z-rc.N`).

## Prereleases

If a tag contains a hyphen, as in `vX.Y.Z-rc.N`, the workflow treats it as a prerelease.

- The GitHub Release is marked as a Pre-release.
- The image gets only the `X.Y.Z-rc.N` tag. `X.Y` and `latest` do not move, so that a prerelease that is ahead does not overwrite the stable `latest`.

## When something fails

- **The tag and the version do not match (the workflow fails at its first step):** nothing has been published. Delete the tag, then fix `pyproject.toml` or push the correct tag.

  ```bash
  git tag -d vX.Y.Z
  git push origin :refs/tags/vX.Y.Z
  ```

- **The smoke test fails (the `linux/amd64` build and the checks of `/api/health`, `/api/capabilities`, and `/`):** this comes before the push to GHCR, so nothing has been published at this point either. Merge a PR that fixes the cause, then redo the tag with the same steps.
- **The push to GHCR finished, but a problem was found afterward:** never overwrite a tag once it is published (this includes `latest` and `X.Y`: do not delete or replace tags that have moved). Fix the problem and release the next patch version (`vX.Y.(Z+1)`).

## Dev images

To try the state of dev on a server before a release, build a dev image (ADR-0021, section 2a).

```bash
git fetch origin
git push -f origin origin/dev:dev-image   # pushing dev's current commit to the dev-image branch builds the image
gh run watch "$(gh run list --workflow dev-image.yml --limit 1 --json databaseId --jq '.[0].databaseId')"
```

- The `dev-image` branch is used only to trigger the build. Pushing a commit that is not in dev fails.
- Once the workflow is in `main` (from the next release on), you can also build from Actions → Dev image → Run workflow (Branch: `dev`).

- The resulting tags are `ghcr.io/zolgear/gakei:dev` (moves to the latest dev image on every run) and `ghcr.io/zolgear/gakei:dev-<first 7 characters of the SHA>`. `latest` and the numbered tags do not move.
- `commit` in `/api/about` ("About GAKEI" on the settings screen) tells you which commit it is. `version` stays at the number of the last release.
- A dev image runs `upgrade head` on the database at startup. If you may go back to a released version, back up the database before you switch. If you open a database migrated by a dev image with a released version, GAKEI reports that the database "has been used by a newer version of GAKEI" and refuses to start, without changing the database (Issue #84). In that case, restore the backup.
- Old `dev-<SHA>` tags are not deleted automatically. When they pile up, delete them on the package page.

## Visibility of the GHCR package

A package first pushed from Actions in a public repository is linked to the repository and becomes public automatically (confirmed with `v0.1.0` on 2026-09-27; no manual step was needed). The package page is `https://github.com/users/zolgear/packages/container/package/gakei`.

It becomes private only when pushed from a private repository. To make it public in that case, go to the package page → Package settings → Danger Zone and use Change visibility.

## Rehearsal before going public

The public repository is created from scratch (ADR-0011), so run the workflow once while the repository is still private to make sure it works.

1. While the repository is private, tag a prerelease such as `v0.1.0-rc.1` and push it (when `pyproject.toml` is at `0.1.0`).
2. Check the Actions log and the resulting GitHub Release and GHCR package.
3. When you are done checking, delete these three things.
   - The GitHub Release (`vX.Y.Z-rc.N`)
   - The tag itself (the same commands as for deleting a tag under "The tag and the version do not match" above)
   - The GHCR package (run `gh auth refresh -s read:packages,delete:packages`, then `gh api -X DELETE /user/packages/container/gakei`. On the web, Package settings → Delete this package)

   Reason: the public repository will use the same name, `ghcr.io/zolgear/gakei`. If packages or releases linked to the old (private) repository remain, it will be unclear after going public which ones are official.

## Pinning Actions and base images

- `uses:` in workflows is pinned to the commit SHA of the Action, with the version in a comment at the end of the line (`uses: actions/checkout@<SHA> # v5.1.0`).
- The base images in the `Dockerfile` (and uv in `COPY --from`) are pinned as `image:tag@sha256:...`. The digest is that of the index that includes `linux/amd64` and `linux/arm64` (`Digest` in `docker buildx imagetools inspect <image:tag>`).
- Do not update these by hand. Updates come as PRs from Dependabot (`.github/dependabot.yml`, weekly, to `dev`). Make sure CI passes, then merge. Node major versions and Python minor versions are excluded from Dependabot, so create a PR by hand when you raise them.

## Relation to `compose.yaml`

The repository's `compose.yaml` stays as it is, for people who clone the repository and build from source (do not change `image:`). To start from the published image (`ghcr.io/zolgear/gakei`), use the `docker run` example or the minimal compose example in the README.
