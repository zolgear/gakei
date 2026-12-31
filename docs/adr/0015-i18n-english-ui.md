# ADR-0015: Multilingual UI (Japanese and English)

**Status:** Proposed
**Date:** 2026-09-24

> **Amended 2026-12-31:** English becomes the primary language of the repository. Commit messages, PR titles and descriptions, and newly written code comments and documents (including ADRs) are written in English. Existing Japanese is moved to English gradually. A document is translated as a whole, without mixing two languages in one file. This replaces the part of Decision 6 that keeps ADRs, CLAUDE.md, supplementary documents, and code comments in Japanese. The UI and server text (Decisions 1 to 5) does not change; the Japanese JSON remains the source. The detailed rules are in "Language" in CLAUDE.md.
>
> For the user guides in `docs/*.md`, the English `docs/<name>.md` is the authoritative version, and the Japanese one is kept separately in `docs/ja/<name>.md`. When you change one, update the other in the same PR. `development.md`, `release.md`, `localization.md`, and the ADRs are in English only, with no Japanese version.

## Context

With the source being published (ADR-0011) and easy self-hosting for individuals (ADR-0012), we want people who cannot read Japanese to be able to use GAKEI too. At present the UI text, the errors returned by the server, the form labels (`label` / `choice_labels` in `capabilities()`), the start script output, and the README are written only in Japanese.

The UI text is written directly in about 80 frontend files. The server side also has text that users see.

- The parameter labels and display names of choices returned by `capabilities()` (ADR-0005. The form is built from these).
- API errors (`detail` of `HTTPException`). The frontend shows them in notifications as they are.
- Warnings from analyzing ComfyUI workflows, and connection test results (ADR-0013).
- `error_message` when a Run fails. The worker (the runner inside the api process) writes it outside any request.
- The guidance that the launcher (`run.sh`, `backend/app/launch.py`) prints to the terminal.

## Decision

1. **Two languages are supported: Japanese (`ja`) and English (`en`).** Other languages are accepted, but no translations are provided for them.
2. **Text is kept in one resource file (JSON) per language (amended 2026-09-24).** No library (such as i18next) is added.
   - The frontend uses `frontend/src/i18n/locales/{ja,en}.json` and the server uses `backend/app/locales/{ja,en}.json`. Each has one file per language, with nested keys by screen or module area. Japanese is the source.
   - Interpolation uses named placeholders such as `{count}`. Text that changes with a number (English singular and plural) is an object of the form `{"one": "...", "other": "..."}`, selected by `count`. Japanese uses the same shape (both can be the same sentence). Where the sentence changes with a condition, split the keys and choose in the code.
   - The frontend imports the JSON and applies the type of the Japanese JSON to the English one. A missing key fails type checking (`tsc -b`). Tests check for extra keys, mismatched placeholder names, and Japanese mixed into the English. Components get the dictionary from `t` in `useI18n()`, functions outside React get it from `msg()`, and interpolation uses `fmt()`.
   - The server looks up keys in the form `t("runs.missingApiKey", count=...)`. Tests check that keys written in the code exist in both JSON files and that the placeholders match.
   - Originally the frontend had TypeScript files per area (18 files × 2 languages) with interpolation by functions, and the server used `tr("Japanese", "English")` with both languages side by side at the point of use. Many files meant frequent conflicts when merging branches, and neither human translators nor translation tools could work with them, so we changed to one JSON file.
   - Only the guidance in `run.sh` (a few lines asking to confirm the uv installation) is written in the script with Japanese and English side by side, because it is printed before Python can run.
   - The default language is decided from the browser's language (Japanese if it starts with `ja`, otherwise English). It can be switched with a combo box at the top of the settings screen, and the chosen language is saved in localStorage (`gakei.locale`). The label and choices of this switch are fixed strings containing both Japanese and English, so that they can be read whichever language is displayed ("表示言語 / Language", "日本語 (Japanese)", "English (英語)"). When the language is switched, the screen is redrawn and data fetched from the server (such as capabilities) is fetched again. `<html lang>` is updated too.
   - Display of dates, times, and numbers is left to `Intl` in the chosen language.
3. **The server chooses the language from the request's `Accept-Language`.** The frontend sends the chosen language explicitly in `Accept-Language` on every API call. When the header is absent (`curl` and tests), the language is Japanese (as before).
   - The shape of API errors (`detail` is a string) and the OpenAPI schema do not change.
4. **Text recorded in a Run stays in the language it was recorded in.** `run.error_message` is written outside a request, so it is in the server's default (Japanese). The frontend shows errors whose `error_code` it knows in its own language, and adds `error_message` as detail. Run records are append-only (ADR-0003), so they are not translated again later. Strings entered by users, such as prompts, prompt sets, and workflow names, are not translated either.
5. **The launcher's guidance is in Japanese if the OS locale is Japanese, otherwise in English.**
6. **Among the documents, only the README gets an English version (`README.en.md`).** The Japanese `README.md` stays as it is, and the two link to each other. ADRs, CLAUDE.md, the supplementary documents referenced from the README (`docs/configuration.md`, `docs/localization.md`), and code comments stay in Japanese (supplementary documents added 2026-09-24). The exception is the start scripts `run.sh` and `run.bat`, whose comments are written in English. `run.bat` has to be limited to ASCII because cmd reads it in the console's code page, and its counterpart `run.sh` is maintained in the same language for consistency (added 2026-09-27. The guidance shown to users is in Japanese or English, as in Decision 3).
   - **Amended 2026-12-31:** the README's main version is English. `README.md` is in English and `docs/ja/README.md` is in Japanese, and they link to each other (`README.en.md` is removed). The feature list is split out of the README into `docs/features.md` (English) and `docs/ja/features.md` (Japanese).

## Options Considered

| Option | Assessment |
|---|---|
| A: Our own dictionary + type checking (adopted) | No added dependency. Missing keys are detected at compile time |
| B: i18next / react-i18next | Has all the features, but is large for two languages. Missing keys are not found until runtime (typing needs extra setup) |
| C: English only | Simple, but a step backward for current users (Japanese) |

| How to keep the dictionary | Assessment |
|---|---|
| A: One JSON file per language (adopted, amended 2026-09-24) | Merge conflicts are gathered in one place, and it works with translation tools as is. Types cannot guarantee that interpolation names match, so tests check that |
| B: TypeScript files per area + functions (original) | Types protect even the interpolation arguments, but there are many files and translators cannot read them |
| C: One TypeScript file per language | Fewer files, but translators and tools still cannot work with them |
| D: One JSON file shared by the frontend and the server | A single location, but it adds configuration for the frontend build (the hash check in ADR-0012) and for what Vite may read, and server text that the screen does not need would also be delivered |

| Server text | Assessment |
|---|---|
| A: Choose by `Accept-Language` and look up the server's dictionary (adopted) | The shape of the API does not change |
| B: The server returns only codes, and the frontend holds the text | Sound in principle, but the shape of every `detail` and warning would have to change, and there is a lot of variable text, such as ComfyUI analysis results |
| C: The server stays in Japanese | Errors alone would appear in Japanese on an English screen |

## Consequences

- When adding text, write it in both the Japanese and English JSON (if English is missing, the frontend does not build and the server fails the tests).
- The original sentence is not visible in the code, only the key. Name keys by area and meaning.
- `error_message` of a failed Run remains in Japanese. On an English screen, only known `error_code` values are shown in English.
- Screen widths are tuned for Japanese, so places where English text is longer need their display checked.

## Action Items

1. [x] The frontend dictionary and language switching (settings screen)
2. [x] `Accept-Language` support and `tr()` on the server
3. [x] English for the launcher's guidance
4. [x] `README.en.md`
5. [x] Consolidate the dictionaries into one JSON file per language (frontend and server)
