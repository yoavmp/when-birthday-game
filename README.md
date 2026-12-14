# When? -- a photo guessing party game

A "guess where and when this photo was taken" party game, playable on a
shared screen (TV/projector). Players see a photo, place a pin on a map
(world map, or a custom campus/venue map), and pick a month + year. Plain
HTML/CSS/JavaScript -- no build step, no accounts, no backend, no analytics.

**This is the app only.** It ships with no photos, no pins, no captions,
and no venue map preloaded -- it starts completely empty and asks you to
either import an existing `.json` game file or start adding your own
photos. Everything about a specific game (photos, answers, captions, any
custom map image) lives entirely in the one `.json` file you export and
import -- nothing is ever uploaded anywhere. Importing reads the file
locally in your browser; the only outside network request the app ever
makes is fetching world-map tiles from OpenStreetMap.

## Live app

- **Organizer Editor:** build or edit a game -- https://yoavmp.github.io/when-birthday-game/editor.html
- **Player:** load a game file and play it on the shared screen -- https://yoavmp.github.io/when-birthday-game/game.html

## How to use it

### Organizer Editor
1. Open the editor. It starts empty.
2. Either **Import File** an existing exported game to keep editing it, or
   click **+ Add Photos** to add your own and build a new one from scratch.
3. For each round: choose World Map or Campus Map, click the map to set the
   correct pin, enter the correct month + year, and optionally a place name
   and a reveal caption shown after guessing. Replace/remove photos,
   reorder, or shuffle at any time.
4. Upload a campus/venue map image under "Campus Map" -- none is included
   by default, but one is required for every game: players can answer
   *any* round on either map during play, not just rounds whose correct
   answer is set there, so the editor flags a missing campus map as a
   setup issue even for an all-world-locations game.
5. Click **Export Game File** to download the complete, self-contained
   `.json` file (it embeds every photo and the campus map as base64, so
   it's the only file you need to keep or share). You can export an
   incomplete draft at any time and finish it later.
6. **Autosave** keeps an in-progress draft in this browser only, tied to
   this exact browser and this exact website address (`localhost` and the
   published site are different addresses as far as the browser is
   concerned, so a draft never moves between them on its own). It is a
   convenience against accidental reloads, **not** a backup -- export is
   the only portable save, and the only way to move a game to another
   computer or back it up.

### Player
1. Open the player on the shared screen. It starts on a clean welcome
   screen with no answers visible.
2. Click **Load Game File** and select an exported `.json` game.
3. Click **Start Game** and play through the rounds as a group; use the
   fullscreen button for a projector/TV.
4. Each round has a **Skip →** button (available even with nothing entered
   yet) that moves straight to the next round -- or the final summary, on
   the last round -- with no points awarded and no answer revealed. A
   skipped round can't be revisited that game. **End Game** (top bar,
   visible throughout play) asks for confirmation, then jumps straight to
   the final summary; the round on screen counts only if its guess was
   already submitted. The final score and its denominator are based only
   on rounds you actually answered -- skipped/unplayed rounds don't shrink
   or pad either number, and the summary also reports how many rounds were
   answered, skipped, and unplayed. If nothing was answered, it says so
   instead of showing a score.

### A note on "online"
This app has no server-side game state -- editing a game in the Organizer
Editor on one computer does not change what anyone else sees. Each
computer/browser that opens the Player loads its own copy of whatever
`.json` file you give it. To update a game everyone plays, re-export it and
share the new file (or re-import it yourself before starting).

## Scoring (brief)

- Up to 100 location points (world: great-circle distance; campus: %
  of the uploaded map's diagonal) + up to 100 date points, 200 per
  *answered* round. The reveal screen and the final recap table both show
  these two component scores separately (**Location score: X / 100**,
  **Time score: Y / 100**) alongside the combined **Round total**. The
  final screen's total is out of `(answered rounds) x 200` -- a skipped or
  never-reached round never shrinks that denominator or counts toward the
  numerator.
- Every round starts on the World Map and offers a neutral toggle to
  switch to the Campus Map (and back) at any time before guessing --
  nothing before you guess hints at which map actually holds the correct
  answer. Answering on the "wrong" map type (relative to how the
  organizer set that round's correct answer) is scored against a fixed
  anchor coordinate (Tel Aviv University) you can see in the editor, with
  a 10-point penalty: a campus-image click is never treated as real
  latitude/longitude, so a wrong-map guess always reduces to "how close is
  the real-world point involved to TAU?" The Location score is still shown
  out of 100 (e.g. "90 / 100"), with a note revealed after guessing that
  explains the lowered 90-point ceiling (max round total 190 that way).
  While the World Map is selected, two small **Israel** / **Tel Aviv**
  shortcut buttons reposition the viewport to that area (they never place,
  move, or remove a pin) -- manual zoom/pan stays available either way, and
  they're shown on every round regardless of that round's correct answer,
  same as the map-type toggle itself.
- Campus guesses within a configurable **full-score tolerance** (default
  25 real-world meters) score a full 100, instead of the plain linear
  fall-off docking a couple of points for essentially-exact,
  GPS-click-level clicks; beyond the tolerance, score falls off linearly
  down to 0 at the existing "error for 0 points" distance, same as before.
  Only applies when both the round's correct answer and the player's
  guess are on the Campus Map, and only once the campus map's real-world
  diagonal (below) is set -- see "Campus map calibration" in the local
  project README for the full formula.
- Date score: `round(100 * max(0, 1 - monthError / maxErrorMonths))`,
  `monthError` = the absolute difference in calendar months. The default
  `maxErrorMonths` (and its year-only-mode equivalent) is **half of the
  allowed year range** -- e.g. 72 months for a 12-year range -- so an
  exact match scores 100 and a guess at the midpoint of the range scores
  0. All of these thresholds (including the allowed year range) are
  configurable in the editor's Scoring Settings, which also has an
  **"Apply default for current year range"** button to explicitly
  recompute the date/year threshold for whatever range you've set,
  without silently overwriting a value you've customized.

## Running it locally instead

Clone or download this repo and serve the folder with any static file
server, e.g. `python -m http.server 8000`, then open
`http://localhost:8000/editor.html`. No internet is needed except for
world-map tiles.

## Extracting photos from a PowerPoint (optional, local use only)

`tools/extract_pptx_photos.py` pulls the original embedded photo off each
slide of a PowerPoint (full resolution, no screenshots) into a folder you
choose, in randomized order:

```bash
python tools/extract_pptx_photos.py "your-deck.pptx" extracted_photos
```

Then use **+ Add Photos** in the editor to bulk-select everything in that
folder. This tool and its output are not part of the published app and
never touch a server -- run it locally and keep the extracted photos out
of version control.

## Privacy / what's in this repository

This repository intentionally contains **only application code**: the
HTML/CSS/JS, the vendored Leaflet mapping library, and the PowerPoint
extraction script. It does not and should never contain any exported game
file, extracted photo, campus/venue map image, or other personal content.
If you fork this to build your own game, keep your exported `.json` files
and any source photos/maps **out of git** -- see `.gitignore`.
