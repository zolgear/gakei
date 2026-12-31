# Localization

Everything users see (the UI, messages returned by the server, launcher output, the README, and the guides in `docs/`) is available in Japanese (`ja`) and English (`en`). For UI and server strings, Japanese is the source of truth. Code comments and documents are written primarily in English, and the existing Japanese ones are being moved to English gradually (ADR-0015).

## How it works

Strings live in one JSON file per language. The Japanese JSON is the source of truth, and the other languages follow the same key structure.

| Target | Location | How to look up |
|---|---|---|
| UI | `frontend/src/i18n/locales/{ja,en}.json` | `t` from `useI18n()` in components, `msg()` outside React. Use `fmt()` to fill in values |
| Server | `backend/app/locales/{ja,en}.json` | `t("area.key", name=...)`. The launcher uses `console_t()` |
| `run.sh` / `run.bat` | Inside the scripts | Only the few lines printed before Python runs, written in both Japanese and English |
| `.env.example` | Repository root | English is the source of truth (`.env.example`), and the Japanese version is `.env.example.ja`. Keep the same set of setting lines (`KEY=`) in the same order |

- The JSON is split into nested keys by area of the UI or by module. Name keys by area and meaning (for example, `runs.notFound`).
- Write values to fill in as named placeholders such as `{count}`.
- For strings that change with a number (English singular and plural), use `{"one": "...", "other": "..."}` and select with `count`. Japanese uses the same form (both can be the same sentence).
- When the sentence itself changes with a condition, use separate keys and choose between them in the code.

How the language is chosen:

- **UI:** the language selected on the settings screen (`gakei.locale` in localStorage). If none is selected, Japanese when the browser's language starts with `ja`, and English otherwise.
- **Server:** the request's `Accept-Language`. The UI sends the selected language explicitly with every API call. Without the header (from `curl`, for example), Japanese.
- **Launcher:** the OS locale (`LC_ALL`, `LC_MESSAGES`, and `LANG` are checked in that order; Japanese if the value starts with `ja`).

What is not translated:

- Text entered by users (prompts, prompt sets, workflow names, and so on).
- `error_message` in the record of a run. It stays in the language it was recorded in (Japanese, the server's default). When the UI knows the `error_code`, it shows that in the selected language and adds `error_message` as detail.

## Adding or fixing strings

1. Write the string in both the Japanese and the English JSON, under the same key.
2. Look it up by key in the code. Do not write strings directly in code.
3. Make the tests pass.

```bash
cd frontend && npm test && npm run build    # tsc detects missing English keys
cd backend && uv run pytest -q tests/test_i18n.py
```

The tests check that:

- Japanese and English have the same key structure (on the frontend, `tsc -b` fails too).
- Placeholder names (`{name}`) match between the languages.
- The English JSON contains no Japanese characters.
- Every key used in the server code exists in both JSON files.

English tends to be longer than Japanese. The UI widths are tuned for Japanese, so after adding a string, check how it looks in English too. To check, start GAKEI with `FAKE_PROVIDER=1`, which costs nothing, and switch the language on the settings screen.

## Adding a language

Let `xx` be the language code. Parts of the current implementation assume two languages, so adding a dictionary file alone does not make the language selectable.

**UI (`frontend/src/i18n/`)**

1. Copy `locales/en.json` to `locales/xx.json` and translate it.
2. Add `xx` to the `Locale` type, `LOCALES`, and `isLocale()` in `locale.ts`.
3. Add a display name to `LOCALE_LABELS` in `locale.ts`, giving the language's own name together with its name in Japanese or English (for example, `'Français (French)'`). The language selector does not use the dictionaries, so that people can switch back even from a language they cannot read.
4. Change `detectLocale()` in `locale.ts` so that it can select `xx` from the browser's language.
5. In `index.ts`, import the JSON, give it the `Messages` type as is done for English, and add it to `DICTIONARIES` (with the type, `tsc` detects missing keys). Add the locale name used to format dates and numbers (for example, `fr-FR`) to `intlLocale()`.
6. Add `xx` to the key structure and placeholder comparisons in `locales.test.ts`.

**Server (`backend/app/`)**

7. Copy `locales/en.json` to `locales/xx.json` and translate it.
8. Add `xx` to the `Locale` type and `parse_accept_language()` in `i18n.py`.
9. To translate the launcher output too, change the locale detection in `console_t()` in `i18n.py`, and `msg` in `run.sh` / `run.bat`.
10. Add `xx` to the comparisons and the `Accept-Language` tests in `tests/test_i18n.py`.

**Checking**

```bash
cd backend && uv run pytest -q && uv run ruff check . && uv run ruff format --check .
cd frontend && npm test && npm run lint && npm run build
```

Finally, start GAKEI with `FAKE_PROVIDER=1`, switch to `xx` on the settings screen, and go through the forms, history, error messages, and settings. The source of truth for the README is the English `README.md`, and the Japanese version is `docs/ja/README.md`. The guides in `docs/` work the same way: `docs/<name>.md` is the source and `docs/ja/<name>.md` is the Japanese version. When you change one, change the other in the same PR. This page, `docs/release.md`, and the ADRs in `docs/adr/` are for developers and are English only (some ADRs are not translated yet). To translate the README or a guide into another language, add `docs/xx/README.md` or `docs/xx/<name>.md`, and add it to the language links at the top of each version.
