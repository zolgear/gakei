# Content rating (rating and masking images)

English | [日本語](content-rating.ja.md)

GAKEI can rate images with WD Tagger and blur images at the levels you choose in the history, the stock, and elsewhere (ADR-0049).

## Levels

| Level | Rough guide |
|---|---|
| Green | No sexual content |
| R | Swimwear, underwear, cleavage, and similar |
| X | Partial nudity |
| XX | Explicit content (genitals and similar) |
| XXX | Same as XX, and also depicts sexual acts |

Violence and gore are not rated.

## How images are rated

- The base level comes from the four rating probabilities of WD Tagger v3 (general, sensitive, questionable, explicit). GAKEI adds them up from the strongest side and picks the level at which the total reaches 0.5 or more.
- If general tags (swimwear, nude, genitals, sexual acts, and so on) have a high probability, the level is raised. It is never lowered. It is raised to XXX only if the level so far is XX or higher.
- The rules (the tag table and thresholds) are in the code at `backend/app/domain/content_rating.py` and are versioned. They cannot be changed in the settings.
- Rating runs inside GAKEI, and images are not sent anywhere. WD Tagger is made for illustrations and is not suited to photos.

## Turning it on

1. On the "Auto titles and tags" page of the admin settings, download a WD Tagger model ([auto-tags.md](auto-tags.md)). Rating works even if tagging (the ONNX tagger) is not enabled. It uses the model selected for the ONNX tagger.
2. Under "Rating" on the same page, turn on "Rate images" and save.
3. To rate existing images, use "Rate all". It covers unrated images and images rated with an older version of the rules.

Once it is on, every generated, uploaded, or sketched image is rated when it is added (always, regardless of "Infer automatically when images are added" for automatic titles and tags). Rating uses the CPU for one WD Tagger inference. If the ONNX tagger runs to suggest titles and tags, the rating is taken from that same inference.

For the few seconds until rating finishes, the image counts as unrated. By default, unrated images are not masked.

## Viewing and correcting a rating

"Rating" in the information panel of the image viewer (below the tags) shows the level and whether it was set automatically or by a person.

- "Show details" shows the four rating probabilities, the tags that raised the level, the model, the version of the rules, and when the image was rated.
- A person can choose a level with the level buttons. A level chosen by a person does not change when the image is rated again. "Revert to automatic" goes back to the automatic level.
- "Re-rate" rates the image again.

## Masking

Choose which levels to blur in the user settings under "Display" > "Rating mask". The default is R and above. With "Also mask unrated images", images that have not been rated yet are blurred too.

- This setting is stored on the server and is the same on every device. If sign-in is enabled, each user has their own.
- Click a blurred image to show just that image. It is blurred again when you reload the page. In the viewer, press "Show".
- An image you have revealed has a closed-eye icon (in the corner of a thumbnail, at the bottom right in the viewer and in Compare). Press it to blur that image again.
- Images are blurred in the history, Studio, the stock, the viewer, search, duplicates, the lineage, Compare, the assistant's image cards, and the map. They are not blurred on the public pages of share links.

### Map

The map also blurs images at the levels in the same setting (levels are not shown on the map). The card for the selected image and the image in the large preview panel are blurred too.

- You cannot reveal images one at a time on the map. Pressing an image selects it, as before.
- The eye button at the top removes or restores the blur for the whole map. The button is not shown if the map has no images to blur.
- The switch goes back when you reload the page. Removing the blur on the map does not affect images you have revealed one at a time in the history and elsewhere.

**Masking only changes how images are displayed. It does not restrict access.** The unblurred image also reaches the browser, and opening the image's URL shows it as it is. Do not rely on it to protect images that others must not see.

## API and MCP

- List and detail responses include `content_rating` (`g`, `r`, `x`, `xx`, `xxx`, or `null` if unrated).
- Search results and image information from MCP and the assistant also include `content_rating`. Images passed to an AI are not blurred.
