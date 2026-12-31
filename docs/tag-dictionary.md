# Tag dictionary (tag completion and Japanese translations)

English | [日本語](ja/tag-dictionary.md)

When an administrator registers tag dictionary files, GAKEI takes tag suggestions for prompts (ADR-0039) from the dictionary and can show Japanese translations next to tags (ADR-0041). You can also type in Japanese and get English tags. Dictionaries are shared across the whole instance, and only administrators can register, enable, disable, or delete them.

GAKEI does not include any dictionary data. You need to provide it. **Distribution terms (license, whether redistribution is allowed) differ by dictionary, so check the terms of each one before you use it.**

## Dictionary formats

Both kinds are CSV without a header (UTF-8, with or without a BOM, with LF or CRLF line endings). GAKEI tells them apart by the number of columns.

| Kind | Columns | Example |
|---|---|---|
| Tag list | 4 columns: tag name, category, count, aliases | `long_hair,0,1234567.0,"longhair,ロングヘア"` |
| Translations | 2 columns: tag name, translations | `cat_ears,"猫耳,ねこみみ"` |

- Write tag names with `_` as the separator (suggestions show `_` as a space).
- Counts can be integers or decimals (`1234.0`). Aliases (in a tag list) and translations can hold several values in one field, separated by commas (put the field in quotes). The first translation is the main one.
- A file with 3 columns and no alias column is also read as a tag list.
- Category numbers are interpreted according to the "Category scheme" you choose when registering. In `danbooru`, 0 is general, 1 is artist, 3 is copyright (the work), 4 is character, and 5 is meta. Dictionaries from other sites use the numbers differently, so choose `other` for them (the numbers are kept as they are).
- The kind is decided by majority over the first few hundred rows. A file in which more than 10% of the rows cannot be read cannot be registered. Otherwise, unreadable rows are skipped. If the same tag appears more than once, the first row is used.

You can also register a zip of CSV files. GAKEI reads only the CSV files in it (other files are ignored) and creates one dictionary per CSV. The extracted files can total up to 100MB, with up to 16 CSV files, and password-protected zips cannot be read. An uploaded file can be up to 100MB.

## Registering and importing

- On the "Tag dictionaries" page of the admin settings, choose the category scheme, then choose a file (or drop it) to register it. In the list, you can enable or disable a dictionary, change its scheme, or delete it (each takes effect immediately). The API is `POST /api/settings/tag-dictionaries` (`file` in multipart, with an optional `category_scheme`).
- The uploaded file itself is not kept. Its contents are imported into database tables (the same for SQLite and PostgreSQL).
- The import runs on the server after registration. A dictionary with hundreds of thousands of rows takes from over ten seconds to several tens of seconds. During that time the status is "Importing...", and suggestions and translations use the dictionaries registered earlier. If the server stops during an import, the status becomes "Failed" at the next start. Register the file again.
- A dictionary cannot be deleted while it is being imported.

## How dictionaries are used

- **Suggestion list:** Each tag has a colored category mark in front (Danbooru: general = blue, artist = red, copyright = purple, character = green, meta = orange; hover over the mark to see the category name), and its count (shortened, like 1.2M or 45K) and translation after it. If the match was on an alias or a translation, the matched word is shown, as in "ねこみみ → cat ears". Choosing it inserts the English tag.
- **Input assist in text mode:** In prompt fields written as text (including other prompt fields such as the negative prompt), GAKEI suggests tags for the word at the cursor (words are separated by commas or parentheses). Use the up and down arrows to select, Enter / Tab to accept, and Esc to close. Typing `<lora:` suggests from the LoRAs in SD WebUI (only when using SD WebUI). Choose when suggestions appear in the user settings under "Display" > "Tag completion in prompts" (by default, only for SD WebUI and ComfyUI). The tag-mode input always shows suggestions, regardless of this setting.
- **Suggestions:** If a tag list dictionary is enabled, suggestions come from the dictionary (the WD Tagger vocabulary and GAKEI's own tags are not used). The order is: tag names that start with the text, aliases that start with it, translations that start with it, then translations that contain it. Within each group, higher counts come first. Up to 20 are shown. If several dictionaries are enabled, they are combined, and for a tag that is in more than one, the entry with the higher count is shown.
- **Translations:** If there is a translation dictionary, the main translation is shown next to suggestions and tags (chips in tag mode, and image tags). This is display only; tags and prompts do not change. It appears only when the display language is Japanese, and you can turn it off in the user settings under "Display" > "Show Japanese translations of tags". If there are several translation dictionaries, the one registered first takes priority.
- **Translating automatic tags:** When "Tag language" for automatic titles and tags is "Match the language of titles and tags", the main translation in the dictionary is used for the ONNX tagger's English tags, and the LLM or VLM is asked only for tags that are not in the dictionary. Translations longer than 100 characters are not used ([auto-tags.md](auto-tags.md)).

A disabled dictionary is used for neither suggestions nor translations. Deleting a dictionary also deletes its imported contents.
