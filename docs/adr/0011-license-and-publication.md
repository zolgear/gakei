# ADR-0011: License and source publication

**Status:** Proposed
**Date:** 2026-09-23

## Context

We want to publish the GAKEI source as OSS. Until now the repository has been private and had no license.

What we checked before publishing:

- **Copyright holder:** an individual (Toru Suzuki). It is not a work made for hire.
- **Licenses of dependencies:** none of them constrain the license of GAKEI itself.
  - Direct backend dependencies are MIT (fastapi, sqlalchemy, alembic, pydantic-settings), BSD-3-Clause (uvicorn, httpx, websockets), MIT-CMU (pillow), and Apache-2.0 (openai, python-multipart).
  - The transitive dependency certifi is MPL-2.0. This is file-level copyleft and does not affect GAKEI as long as certifi is used unmodified.
  - The frontend bundle contains MIT packages (react, react-dom, react-router, @tanstack/react-query, @xyflow/react, react-zoom-pan-pinch) and OFL-1.1 fonts (IBM Plex Sans JP and JetBrains Mono from @fontsource).
  - lightningcss (MPL-2.0) is used only at build time and does not end up in the output.
  - Nothing is under GPL, LGPL, AGPL, or a proprietary license.
- **Secrets:** `.env` (API key) and `data/` (generated images and the DB) have been in gitignore from the start and have never been in the history.
- **History and PRs:** past commits and PRs contain documents from before they were cleaned up for publication (personal names, circumstances of a specific organization). Making the private repository public as it is would publish these too. Even if we rewrite the history and force-push, old commits remain in GitHub's PR refs (`refs/pull/*`).

## Decision

1. **The license is Apache License 2.0.** Put `LICENSE` (full text) and `NOTICE` (`Copyright 2026 Toru Suzuki`) at the repository root. Also write `Apache-2.0` in `backend/pyproject.toml` and `frontend/package.json`. Keep `"private": true` in `frontend/package.json` to prevent accidental publication to npm.
2. **Create a new repository for publication.** Squash main, as of the point where it is cleaned up for publication, into one commit and start the history from there. Rename and archive the current private repository, and keep it as the store for the pre-publication history and PRs. Development from then on happens in the public repository.
3. **Remove personal names and the circumstances of a specific organization from the published documents.** The design requirements in the ADRs (self-hosted, within Japan, for a single organization, Entra ID, audit trail) stay as they are; only the wording is generalized.
4. **The project name is GAKEI.** Write the display name in uppercase. Identifiers such as package names and localStorage keys stay lowercase `gakei`.

Publishing the source is separate from the non-goal "external publication" in ADR-0001. That one means we do not offer the service to external users, and it does not change with this decision.

## Options Considered

| Option | Assessment |
|---|---|
| A: Apache-2.0 (adopted) | Spells out the patent grant and its termination on patent litigation. Has the NOTICE mechanism. Same as the openai SDK, a dependency |
| B: MIT | Short and simple. No patent clause |
| C: GPL / AGPL | Would require users to publish their modifications. A poor fit for self-hosting and modifying within an organization |

How to publish:

| Option | Assessment |
|---|---|
| A: Start a new repository from one commit (adopted) | The old history and PRs are certain not to get out. Discussions in old PRs can be seen only on the private side |
| B: Rewrite the history and publish the same repository | PRs and history remain, but old commits stay in the PR refs and cannot be fully erased |

## Consequences

- Anyone can use, modify, and redistribute it. Those who redistribute it include LICENSE and NOTICE.
- `git log` and `git blame` in the public repository cannot go back before the point of publication. Use the ADRs to follow the background.
- When dist or a container image is released as a distributable, prepare the license notices of the bundled dependencies (React, the @fontsource fonts, and so on) separately.
- Put "About GAKEI" at the end of the settings screen, showing the copyright notice, the license (a link to LICENSE), a link to the GitHub repository, and credits for the main bundled dependencies (name, license, URL) (2026-09-24). The list of dependencies lives in the frontend code, and a test fails if it disagrees with the direct dependencies in `package.json` and `pyproject.toml`. This is information on screen and does not replace the full license texts that accompany a distributable (Action Item 4 remains).
- Amended 2026-09-25: the list of dependency credits was removed from the screen. For the licenses of dependencies, the LICENSE on GitHub is authoritative, and the screen shows only the copyright notice, the license, and a link to the GitHub repository (if we bundle a dependency with a commercial license, we will reconsider showing it). The list and the test that detected disagreement with the direct dependencies were also deleted.

## Action Items

1. [x] Add `LICENSE`, `NOTICE`, and the license fields of the packages
2. [x] Remove personal names and the circumstances of a specific organization from the ADRs, CLAUDE.md, and README
3. [ ] When ready to publish, rename and archive the private repository and create the public repository
4. [x] Prepare third-party license notices when releasing distributables (ADR-0021 section 4. Generated at build time, served by the API, and attached to the GitHub Release (2026-09-27))
5. [x] Put "About GAKEI" (copyright, license, GitHub) in the settings screen (2026-09-24. The dependency credits were removed on 2026-09-25)
