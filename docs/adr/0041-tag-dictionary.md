# ADR-0041: Tag dictionaries (tag completion and Japanese translations)

**Status:** Proposed
**Date:** 2026-10-10

## Context

Many users of SD WebUI (ADR-0038) write prompts with the extension a1111-sd-webui-tagcomplete (Tag Autocomplete), completing Danbooru-style tags as they type. The extension reads distributed dictionary CSVs and suggests tags that match the characters being typed, together with the category color, count, aliases, and Japanese translation. It is also possible to type in Japanese and get English tags.

GAKEI has tag editing for prompts (ADR-0039) and suggestions for it (the WD Tagger vocabulary, about 11,000 words). ADR-0039 said it would not build "translation of the vocabulary (typing in Japanese to get English tags)" or "importing vocabularies other than WD Tagger's". On 2026-10-10, the user asked for a feature similar to Tag Autocomplete: registering dictionary files and using them for tag completion and Japanese translations. The user also wanted to consider using them to translate WD Tagger's tags (ADR-0024).

Dictionary formats (checked against what Tag Autocomplete distributes. 2026-10-10):

- **Tag list:** A CSV without a header, 4 columns: `tag name, category, count, aliases`. Tag names are separated with `_` (`long_hair`). Aliases are comma-separated in one field (enclosed in quotes). Danbooru categories are 0 general, 1 artist, 3 copyright (the work), 4 character, and 5 meta. About 310,000 rows, about 8.7MB.
- **Translations:** A CSV without a header, 2 columns: `tag name, translations`. There can be several comma-separated translations in one field, and the first is the main one. About 42,000 rows, about 2MB. Line endings are sometimes CRLF.
- Both are sometimes distributed together in a zip. Dictionaries for other sites (e621 and others) have the same 4-column shape, but the category numbers have different meanings.
- Users provide the dictionary data. It is not put in the GAKEI repository (distribution terms differ by dictionary).

## Decision

### 1. Registering dictionaries (admin settings)

- Add a "Tag dictionaries" page (`/settings/tag-dictionary`) to the admin settings. Upload a CSV, or a zip that contains CSVs.
- **The kind is determined by the number of columns.** 4 columns is a tag list, and 2 columns is translations. Files with many rows that cannot be determined are rejected. In a zip, only CSVs are read and everything else is ignored. The total size after extraction has a limit (for example 100MB, to prevent zip bombs).
- A tag list has a "category scheme" (default `danbooru`. Used to map colors and names. Only danbooru for now. Others are shown by number).
- Registered dictionaries are shown in a list (file name, kind, number of rows, registration time), and can be enabled, disabled, and deleted. Several dictionaries can be registered, and the enabled ones are used together (for the same tag, the one with the higher count wins. For translations, the one registered first has priority).
- Importing takes time (hundreds of thousands of rows), so it runs inside the process after the upload, and the UI shows the status (importing, done, failed). During an import, the previous dictionaries keep working.
- They are stored in DB tables (`tag_dictionary`, `tag_dictionary_entry`, `tag_dictionary_alias`, `tag_dictionary_translation`), with indexes for prefix search. It must work on PostgreSQL too (ADR-0027). Dictionaries are not provenance, so deletion can be a hard delete. The uploaded file itself is not kept.
- Dictionaries are shared across the whole instance (not per user). Only administrators can register and delete them.

### 2. Completion (suggestions)

- Extend the suggestion API of ADR-0039 (`GET /api/tags/suggestions`) to answer from the dictionary when there is one. Without a dictionary, it uses the WD Tagger vocabulary and GAKEI's tags as before.
- What each item returns: the tag name (with `_` turned into a space), category, count, main translation, the kind of match (tag name, alias, or translation), and, for a match on an alias or translation, the matched word (to show "alias → tag").
- Order of matches: tag names that start with the text → aliases that start with it → translations that start with it → translations that contain it. Within the same step, higher counts come first. **Typing in Japanese gives English tags through the translations.** Up to 20 items.
- Suggestion UI: a category color mark (close to the colors of Tag Autocomplete. Not relying on color alone, the category name is also in the title), the count (short, for example 1.2M), and the translation in small text.

### 3. Input assist in text mode

- In addition to the chip input in tag mode (ADR-0039), **the prompt field in text mode** also shows suggestions for the comma-separated word being typed (the word at the caret). Choosing one replaces the word with the tag and adds `, `. Parentheses are escaped by the same rules as ADR-0039.
- It appears and works with the keyboard the same way as the existing popover for calling prompt sets with `@` (↑↓, Enter/Tab to accept, Esc to close). It must not clash with calling by `@`.
- So that it does not get in the way with models that take prose, "Tag completion in prompts" is added to the user settings (Display): "Only for SD WebUI and ComfyUI" (default), "Always", and "Off". The chip input in tag mode shows suggestions regardless of the setting (as in ADR-0039).
- Typing `<lora:` gives suggestions from the list of LoRAs in SD WebUI (ADR-0038 section 8) (only with SD WebUI).

### 4. Showing Japanese translations

- When the dictionary has a translation, it is added in small text to chips in tag mode, suggestions, and Asset tags (the chips of ADR-0024) (the tag itself does not change). Only when the display language is Japanese. It can be turned off in the user settings.
- Translations do not change how tags are written. They are only a display aid. They go into neither the prompt sent to a run nor the Asset's tags.

### 5. Translating WD Tagger's tags (relation to ADR-0024 section 6)

- With `tag_language = localized` in ADR-0024 section 6, a VLM or LLM translates WD Tagger's English tags, and the translations are added as tags. **For tags that have a translation in the dictionary, the dictionary's main translation is used and the LLM is not called.** Only tags not in the dictionary are given to the LLM as before (if the LLM is disabled, they are not translated).
- Dictionary translations can contain long titles of works and the like, so only translations that fit the length of one word (the tag limit in ADR-0024) are added as tags.
- Translated tags that are already attached are not changed (they are replaced under the rules of ADR-0024 when tags are inferred again).

### Not built

- Distributing or downloading dictionaries (users provide the files)
- Per-user dictionaries, or a UI for editing the contents of a dictionary
- Completion of wildcards (`__name__`) (because the files on the WebUI side cannot be seen)
- Showing explanations of what tags mean (wiki)
- Translation into languages other than English (if a translation CSV is registered, its translations can be shown as that language's, but no distinction between languages is kept)

## Options Considered

### Where to keep dictionaries

| Option | Assessment |
|---|---|
| A: Import into DB tables (adopted) | Prefix matches use an index, and it works the same with several processes. Uses no memory. Importing takes time |
| B: Save the CSV as a file and read it into memory at startup | A small implementation, but with 310,000 rows it constantly uses tens of MB to 100MB of memory. Heavy on small environments such as a Raspberry Pi |

### Completion in text mode

| Option | Assessment |
|---|---|
| A: A user setting, with the default being only SD WebUI and ComfyUI (adopted) | Appears naturally with providers where prompts are often written as tags, and does not get in the way of prose with OpenAI |
| B: Only when tag mode (ADR-0039) is remembered for the model | The judgment is accurate, but it does not appear for people who write in text mode |
| C: Always show | In a prose prompt, suggestions appear for every word and get in the way |

## Consequences

- Translation of the vocabulary (typing in Japanese to get English tags) and importing vocabularies other than WD Tagger's are removed from "Not built" in ADR-0039.
- The way translations are made in ADR-0024 section 6 gains the rule of using the dictionary first. Calls to the LLM decrease.
- New tables and a migration are needed. The provenance model is not touched.

## Action Items

1. [x] Add notes to ADR-0039 and ADR-0024
2. [x] Dictionary tables, importing, and the admin settings page (tables, importing, and the management API (migration 0029, `/api/settings/tag-dictionaries`), and "Tag dictionaries" in the admin settings (`/settings/tag-dictionary`). Every item on the page is an "action" (ADR-0031 section 2), so there is no save button. The enable switch and the category scheme are also actions on each row of the list and are sent immediately. During an import, the list is fetched again every 2 seconds)
3. [x] Extend the suggestion API, and the suggestion UI (color, count, translation) (also the translation API, `POST /api/tags/translations`. The UI is in `frontend/src/features/tag-dictionary/`)
4. [x] Input assist in text mode, and the user setting (the prompt field and prompt-type fields such as SD WebUI's negative prompt. The user setting is on the "Display" page. Enter / Tab accept the first suggestion, the same as `@`. Nothing is shown during IME conversion)
5. [x] Showing translations (chips in tag mode (also tags inside weight parentheses), suggestions, and the chips for Asset tags. The user setting "Show Japanese translations of tags" (on by default))
6. [x] Use the dictionary for translations of WD Tagger's tags
