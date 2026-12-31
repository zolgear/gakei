# Gakei favicon progress

Assets and an implementation for showing generation progress in the browser tab's favicon.
Open `demo.html` in a browser, and the favicon of that page actually changes.

## Patterns

| # | Pattern | Meaning | Folder |
|---|---|---|---|
| 1 | Lid | The top edge (lid) of the "画" shape disappears and the box opens. When it comes back, the run is done | `frames/1-lid/` |
| 2a | Spin: tile | A lit tile moves clockwise (4 frames) | `frames/2-spin-tile/` |
| 2b | Spin: with trail | 2a plus an afterimage at the previous position (4 frames) | `frames/2-spin-trail/` |
| 2c | Spin: orbit | A light travels around the outer edge of "画" (lid → right → bottom → left) (12 frames) | `frames/2-spin-orbit/` |
| 3a | Light up | 0 / 25 / 50 / 75 / 100% is shown by the number of lit tiles | `frames/3-progress/` |
| 3b | Light up (smooth) | Between the 25% steps, a tile is filled from the bottom | `frames/3-progress-smooth/` |
| 4a | Fill up (recommended) | An empty box without a lid fills from the bottom row, like a rising water level (0–50% bottom row, 50–100% top row). The lid closes at the end | `frames/4-fill-liquid/` |
| 4b | Fill up: one cell at a time | Fills in 25% steps in the order bottom left → bottom right → top left → top right. The lid closes at the end | `frames/4-fill-tile/` |
| 4c | Fill up: spin | While progress is not available, spins with the lid off | `frames/4-fill-spin/` |
| — | States | Normal / waiting (empty box without a lid) / full box with the lid closed / done + notification dot / error | `frames/5-states/` |

- Flow of pattern 4: empty box (`queued`) → fills from the bottom (`fill`) → the lid closes when full (`sealed`, 0.7 seconds) → normal logo (top left Violet, bottom right Pink)
- Tile colors are a ramp by position, from Violet (top left) to Pink (bottom right).
- Spinning is clockwise (top left → top right → bottom right → bottom left).
- In every frame, the outline color follows `prefers-color-scheme` automatically.

## Usage

```js
import { createGakeiFavicon } from "./src/gakei-favicon.js";

const fav = createGakeiFavicon({ title: true }); // title: add [42%] to the tab name

fav.queued();                        // queued: empty box without a lid
fav.fill(42);                        // progress 0 to 100: fills from the bottom row
fav.spin({ style: "tile", lid: true }); // while progress is not available
fav.done();                          // the lid closes → normal logo (notification dot if the tab is hidden)
fav.error();
fav.restore();                       // restore the original <link rel="icon"> and title
```

### Example: connecting to WebSocket progress events

```js
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  switch (m.type) {
    case "queued":   fav.queued(); break;
    case "progress": fav.fill((m.value / m.max) * 100); break;
    case "running":  fav.tick({ style: "tile", lid: true }); break; // advance one frame per event
    case "done":     fav.done(); break;
    case "error":    fav.error(); break;
  }
};
```

### API

| API | Option | Description |
|---|---|---|
| `createGakeiFavicon()` | `title` | Add `[42%]` to `document.title` (default `false`) |
| | `spinInterval` | Frame interval of `spin()` in ms (default 250) |
| | `format` | `"svg"` (default) or `"png"` (converted to a 64px PNG with canvas) |
| | `onChange(svg)` | Receives the SVG that was applied. Use it to keep a logo inside the app in sync |
| `queued()` | | Empty box without a lid |
| `open()` | | Removes only the lid (the inside stays the normal logo) |
| `fill(pct, o)` | `mode` | `"liquid"`: the level rises row by row (default) / `"tile"`: one cell at a time |
| `progress(pct, o)` | `smooth` | Show the values between the 25% steps by filling a tile |
| | `lid` | `true` lights the tiles with the lid off |
| `spin(o)` / `tick(o)` | `style` | `"tile"` / `"trail"` / `"orbit"` |
| | `lid` | `true` spins with the lid off (`tile` / `trail`) |
| `done(o)` | `seal` | Show the full box with the lid closed before the normal logo (default `true`) |
| | `sealMs` | How long the closed lid is shown (default 700) |
| | `notify` | Show a notification dot if the run finishes in a hidden tab (default `true`) |
| `error()` / `idle()` / `restore()` | | Error / normal logo / restore the original |

If you need only an icon, `renderIcon(presets.fill(50))` returns an SVG string.

## Notes

- **Animation inside the SVG is not used.** Chrome-based browsers do not play SVG animation (CSS / SMIL) in favicons, so JS swaps the image one frame at a time.
- **Timers are throttled in hidden tabs.** In Chrome, `setInterval` in a background tab slows to about once a second, and further when the tab stays hidden for a long time. The favicon is mostly seen while the user is in another tab, so:
  - Spinning is based on the 4-frame styles (`tile` / `trail`), which can still be read when frames are skipped.
  - We recommend `progress()` when a progress value is available, and `tick()` on each server event when it is not.
- **If an SVG favicon does not appear, in Safari for example,** try `format: "png"`.
- **At 16px, the light of the orbit spin (2c) is only about 1 to 2px.** `tile` / `trail` are easier to see at small sizes.

## Contents

```
demo.html               Working demo (no dependencies, opens locally)
preview.gif             Animation of all patterns
src/gakei-favicon.js    Implementation (ES Module, no dependencies)
src/gakei-favicon.d.ts  Type definitions
frames/                 Still-frame SVGs of each pattern (58 files)
```
