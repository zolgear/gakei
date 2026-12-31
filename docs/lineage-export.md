# Lineage export and import

English | [日本語](ja/lineage-export.md)

You can pack an image's lineage (which images were made from which) into a ZIP, with the original images and the run records, and import it into another GAKEI. Use it to hand work to another user of the same instance, or to move it to GAKEI on another PC. You can also give it to a client who does not use GAKEI, as a record of how the delivered images were made (for delivery, section 4). The UI calls a run "Generated". The design is in [ADR-0037](adr/0037-lineage-export-import.md).

If you only want to show a lineage through a link that needs no sign-in, use [share links](sharing.md). A share link cannot be imported into the other person's GAKEI.

## 1. Export

1. In the viewer (the screen with an image open), press "Export lineage" (the box icon) among the actions at the top right. The same action is in the inspector that appears when you select a node in the lineage graph.
2. Choose the purpose.
   | Purpose | What the ZIP contains |
   |---|---|
   | Import into GAKEI | `manifest.json` and `assets/`. The recipient can import it into their own GAKEI and continue editing |
   | For delivery | The above, plus `index.html`, a record that opens in a browser, and `README.txt`, a description (section 4). It can also be imported into GAKEI |
3. Choose the scope. "This image and ancestors" and "Whole lineage" are calculated in the same way as "With ancestors" and "Ancestors and descendants" for share links. "This image and descendants" exists only for export, not for share links.
   | Scope | What it shows | Images included |
   |---|---|---|
   | This image and ancestors | How the delivered image was made | That image and the images it was edited from, followed back through the parents (including masks, reference images, and sketch bases used as input) |
   | This image and descendants | What a source image was used for | That image and the images made from it (toward the children). The images it came from are not included. Use this, for example, to hand over a record of the images you made from material a client gave you |
   | Whole lineage | Both of the above | Both ancestors and descendants |

   With "This image and descendants", the run that made the image itself (on the ancestor side) is not included. Even if the image is a generated one, its kind in `manifest.json` stays `generated`, and the ID of the run that made it and the output number are `null`. If the runs that made the descendants had inputs outside the scope (such as other reference images), only the number of inputs not included is written.
4. If needed, turn on "Include who ran each Generated" (off by default).
5. The dialog shows the number of images and runs included and the total size of the originals. Check them, then press "Download ZIP".
   "Preview lineage" draws the images and runs that go into the ZIP for the chosen scope, inside the dialog and in the same style as the lineage graph. It redraws when you change the scope. The starting image is marked with a frame. The edges are the same provenance that is written to `manifest.json` in the ZIP (edit inputs, outputs, and sketch bases). Inputs outside the scope are not drawn. Only their number is shown, as in "N inputs outside the scope are not included". Pressing a node does not take you anywhere (the preview is read-only). With many images, the preview stops at a readable zoom level with the starting image in the center. Use "Fit to view" to see everything.

What the ZIP contains:

- `manifest.json`: the format name and version (`gakei.lineage-export/1`), when it was exported, the GAKEI version, the scope, the starting image, the list of images, and the list of runs.
  Each image has its sha256, kind, dimensions, creation time, and which output of which run it is. Each run has its provider, model, operation, prompt, parameters as sent, status, error, usage, creation and finish times, the display name of the person who ran it, and inputs. In ComfyUI parameters, values that look secret, such as API keys, are replaced with `***`, as in share links. The display name is written only when "Include who ran each Generated" is on; otherwise it is `null`.
- `assets/{image ID}.{extension}`: the originals, byte for byte as stored. Unlike downloaded PNGs, they have no lineage embedded.

What it does not contain:

- Deleted images and other people's images (those you cannot see in authentication mode). If a run used them as input, their IDs are not written, only the number of inputs not included.
- Titles, tags, groups, and the embeddings used to search for similar images (the importing side can create these again).
- Runs that did not produce any image in the scope (such as runs that failed without output). Runs that did produce an image in the scope are included even if they are recorded as failed.

The display name of the person who ran each run (the name of the signed-in user) is included only when "Include who ran each Generated" is on. It is off by default, for both import and delivery ZIPs. When it is off, no names are written to `manifest.json` or `index.html`. Email addresses are never included in either case. If you import a ZIP that was exported without names, "Original creator" is empty on the imported runs.

## 2. Import

1. In Stock (the image icon in the sidebar), open "⋯" (More actions), press "Import lineage", and choose the ZIP.
2. The upload progress is shown. When the import finishes, the starting image of the imported lineage opens in the viewer.

- The imported images and runs belong to **the person who imported them**. In authentication mode, only that person can see them. You can use them as input right away and continue editing.
- If the same person imports the same ZIP again, nothing is added (the earlier import opens). If another person imports it, a separate copy is created for them.
- If the person importing already has an upload, mask, or sketch with the same content, that one is used.
- If a ZIP exported with "This image and descendants" starts from a generated image, the run that made it is not in the ZIP. The starting image is therefore imported as an **upload** (GAKEI does not make up a run for it). The descendants and the runs that made them are imported as usual, linked from the starting image.
- An import is all or nothing. If there is a problem anywhere in the ZIP, GAKEI shows an error and imports nothing.

ZIPs that are rejected:

| Reason | Limit or condition |
|---|---|
| Too large | The ZIP can be up to 1 GiB, with up to 1000 images, and each file must be under 50 MB |
| Wrong format | `manifest.json` is missing, the format name and version are not `gakei.lineage-export/1`, or the content has a different structure |
| Modified | An image's size or sha256 does not match `manifest.json` |
| Suspicious ZIP | The compression ratio is extremely high, several files have the same name, or the ZIP is encrypted |

## 3. How imported records are treated

An imported run is **not a record of something this GAKEI ran**. Anyone can modify a ZIP, so its contents (prompts, parameters, the person who originally ran it, dates) are not verified. The UI sets imported records apart as follows.

- Run details: they show an "Imported" badge, who originally ran it, when it was originally created and finished, the version of the GAKEI that exported it, when it was imported, and the original ID, and state that the record is not verified. `queued_at` and `finished_at` are the time of the import.
- Lineage graph: nodes of imported runs have a dashed frame and an "Imported" mark.
- Cost: the usage of an imported run is kept as a record but is not counted in the estimated cost. It does not count toward the hourly MCP generation limit either.
- You can import records whose provider or model this GAKEI does not have (nothing is run). "Re-run with same settings" works only if the model is available on this GAKEI.

You cannot export or import with MCP tools, and exports cannot be signed.

## 4. For delivery

This export gives a client who does not use GAKEI the lineage as a record for the main image (the image you started the export from). The main image can be the work you deliver (with the scope "This image and ancestors") or a source asset used for generation (with the scope "This image and descendants" or "Whole lineage", where the descendants are the record). The table shows what the record covers for each scope. The top of `index.html` also has one sentence that depends on the scope.

| Scope | Main image | What the record shows (the sentence at the top of `index.html`) |
|---|---|---|
| This image and ancestors | The work you deliver | This records how the main image was made (the main image, the images it came from, and the generation runs). |
| This image and descendants | A source asset (the field at the top is named "Main image (source asset)") | This records what the main image (a source asset) was used for (the main image, the images made from it, and the generation runs). |
| Whole lineage | Either | This records both what the main image came from and what was made from it. |

With "This image and descendants", the main image is at the top of the lineage graph. If the main image is a generated one, its "Produced by" field says that the run is outside the scope.

In addition to the same `manifest.json` and `assets/` as the import ZIP, the delivery ZIP contains two more files.

- `index.html`: a single page to open in a browser after you extract the ZIP. It works without an internet connection (it loads no external CSS, JS, or fonts, refers to the images in `assets/` in the same ZIP, and uses no JS). It is readable at smartphone width and can be printed.
  - At the top: the one-sentence purpose of the record for the scope (see the table above), the main image, when it was exported, the GAKEI version, the scope, and the number of images and generation runs included.
  - A note that this ZIP has no tamper detection or signature. The sha256 of every image is listed on this page and in `manifest.json`, so you can compute an image file's sha256 and compare it to confirm that the image has not been replaced. This does not guarantee that the page or `manifest.json` itself has not been modified.
  - The lineage graph (images and generation runs, with ancestors at the top and the main image in a thick gold frame). Press a box to jump to its detailed record.
  - For each image: a reduced image (press it for the original), file name, sha256, dimensions, format, size, creation time, and kind (Upload / Generated / Mask / Sketch).
  - For each generation run: provider, model, operation (Generate / Edit), status, start and finish times, inputs and outputs, prompt, and parameters. Values that look secret in ComfyUI parameters are replaced with `***`, as in the import ZIP. Records imported from another GAKEI have an "Imported, unverified" mark and an explanation, and show the original dates recorded by the GAKEI that exported them (and who originally ran them, only when names are included).
  - The language is the UI language of the person who exported it (Japanese or English). Dates use the time zone of that person's browser (UTC if unknown).
- `README.txt`: a short description of GAKEI (a self-hosted image generation tool; repository https://github.com/zolgear/gakei), what the ZIP contains, and how to check a sha256. It is written in both Japanese and English, whatever the UI language.

The file name is `gakei-delivery-{main image ID}-{date}.zip` (import ZIPs are named `gakei-lineage-…`). A delivery ZIP can also be imported into GAKEI as is (`index.html` and `README.txt` are not used for the import).

How the scope works, and what is left out (deleted images, other people's images, runs that did not produce an image in the scope, titles, tags, and groups), are the same as for the import ZIP.
