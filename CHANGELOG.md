# Changelog

Notable changes to Open Maps Canvas. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and versions follow [Semantic Versioning](https://semver.org/).

## 0.8.0 - 2026-12-18

### Added

- **Foundry VTT 13**: the module runs on v13 again, with everything it does on v14. On v13 a map scene's picture is
  the scene's background (v13 has no Levels), and the **Pin types** button shows that the canvas's filter is on with
  another icon, as v13 draws no dot on a button. Nothing changes on v14.

### Changed

- The pin button beside the search in the map window is now **Add pins**, a toggle: while it is on, the cursor over
  the map is a crosshair and a click adds a pin where it falls, instead of at the centre of the map. Click it again,
  or press Escape, to stop. Right-clicking the map still adds a pin.

### Fixed

- Escape in the map window's **Date** box puts the date back without closing every open window as well.

## 0.7.0 - 2026-12-16

### Added

- **Historical maps**: an optional **Date** field in the map window draws OpenHistoricalMap data at that date in four
  ported themes — **Historical**, **Railway**, **Japanese Scroll** and **Woodblock** — adapted from OHM's CC0 map
  styles with their sprite, filter, dynamic-icon, stale-layer and credit faults fixed. A date is a year, year-month or full date,
  with negative years for BCE (`-500` is 501 BCE); malformed and future dates are rejected. The OHM themes and date
  filter appear only while a date is set; without one the map window and scenes behave as before. Historical scenes
  keep their date and draw walls only from buildings standing at that date, without modern OpenStreetMap doors,
  fences and garden walls. `date` is on `createMapScene` and `regenerateScene`; `themes.themeFor` reports `dated`
  and takes `{ dated: true }` for a theme's historical style.
- **Theme parity**: the module's six themes — Liberty, Bright, Positron, Dark, Fiord and Neon — are offered on
  historical maps too, with the same palettes, halos and hides translated onto OHM's Historical style (and
  background paint carried to OHM's background and land).
  World themes built on them, such as Crimson and Sepia, keep their look with and without a date. The map style list
  is grouped under **Modern**, **Historical** and **Custom / Imported** headings.
- The module's map details understand OHM's source-layer groups, and the OHM sources carry the credits their
  TileJSONs publish (OpenHistoricalMap, Natural Earth and OpenStreetMap contributors).

### Changed

- MapLibre GL JS is updated to 5.24.2 (still the classic-script build in `vendor/`), with the WebGL context options
  moved under `canvasContextAttributes` and the wall tile coordinates read from MapLibre 5.24's feature shape.
- The OpenHistoricalMap `maplibre-gl-dates` plugin is vendored as an ES module in `vendor/maplibre-gl-dates.mjs`
  (CC0, final block adapted to exports) and used only for dated maps.

## 0.6.0 - 2026-12-16

### Added

- **Themes**: **Map style** in the map window's bar offers the six themes the module brings, and below a line, any
  a world or a module adds. A world keeps its own in `worlds/<world>/open-maps-canvas/themes.json`; a module in
  `flags["open-maps-canvas"].themes`, as a dataset module brings pins. A theme is a style of its own, by URL, or a
  palette over a base style, by group of layers, by layer id, or by a pattern of ids such as `*_casing`; `halo`,
  `layers`, `hide` and `attribution` say what a palette cannot. A theme that cannot be read is listed but not
  offered, with the reason in its tooltip, and asked for again five minutes later. A colour or a layer's entry
  that does not fit is logged and left out, and a theme's `attribution` is drawn on the scene image with the map's
  own credits. `examples/themes.json` has three to copy: a palette, a style by URL, and Crimson, a whole theme on
  Dark that the technical reference walks through. `themes` is on the module's `api`.
- The walls box says **Walls: no buildings** and cannot be ticked when the theme draws none, since zooming in would
  not mend that one. The GM's choice is kept, so choosing another theme gives the walls back.
- **Map details**: a panel of the map window to leave out of a scene's picture what the map draws over its ground,
  roads and buildings: shops, schools and stops, names of places, street names, road numbers, names of rivers and
  lakes, one-way arrows, boundaries, and buildings in 3D. The scene keeps the choice, and **Update the scene** draws
  it again with it; a new map starts with the last one. A detail the theme does not draw is greyed out. Buildings
  are drawn flat while the scene gets walls, so that they lie on them. `details` on `createMapScene` and
  `regenerateScene`.
- **Neon**, a theme of the module's own: roads of pink and purple light on a black ground, the larger the road the
  hotter its pink, by water of deep indigo, on Liberty's layers.

### Changed

- The styles the module draws with are its own now. Liberty and Bright are OpenFreeMap's; Positron, Dark and
  Fiord are the colours of OpenFreeMap's styles of those names, laid on Liberty's layers, so they draw all that
  Liberty draws and those styles leave out: the names of shops, schools and parks with their icons, the numbers of
  roads, and the grounds of schools and hospitals. OpenFreeMap's styles are corrected as they are read — the dots
  beside city names in Dark and Fiord, the woodland Dark draws with a pattern its sprite has not got, and the
  filters that threw for every feature that lacked an attribute — and the names written on the map are set in a
  lighter colour, which reads better under pins, tokens and walls. A scene keeps the style it was drawn with, so it
  draws again as it was made.
- The setting **Custom map style** is offered as the theme `custom`, kept for worlds that used it before themes.
- The credit in the corner of a scene image is set smaller and without its white box: light on a dark map, dark on
  a light one.
- Dark draws its ground, roads and buildings a step lighter, so a scene shows its streets, and its names nearly
  white, with dark halos. A theme built on one of the module's is laid over it whole, so its colour for a group
  wins over the one the module's gave a single layer.
- **zoom in** or **zoom out** beside **Grid** is a button: it asks whether to draw the map at the nearest scale where
  the squares fit, as choosing the square does. **Walls and doors** comes before **Grid** in the bar, with its box
  after its name, so it stays put as the map zooms.
- The map window's bar has two rows: what the scene is made of, then the buttons followed by the coordinates of the
  map's centre, so the coordinates, which change as the map moves, move nothing else.
- The pins in the map window are a panel, **Pins**, opened and closed by its head, above **Map details**; each
  stays as it is left. The hints of both are in the ⓘ on their heads.

## 0.5.0 - 2026-12-15

### Added

- **Doors, garden walls and fences** from OpenStreetMap for scenes with walls: a door at each entrance of a
  building, locked when it is mapped so; garden walls, fences and hedges, each blocking what it should, with a door
  for each gate and a gap for each opening; and no walls for roofs and carports. They come from an Overpass API
  server, asked while the picture is drawn; the answer is kept on the scene. Several servers are tried in turn, and
  when none answers the scene still gets the walls of its buildings, with a warning.
- The setting **OpenStreetMap servers for doors and fences**.
- **Find a place** by its name or its coordinates, with the box in the corner of the map window's map. Names come
  from OpenStreetMap's Nominatim, asked on Enter, those near the map first; coordinates are read in decimal degrees,
  in degrees, minutes and seconds, or from a link of Google Maps or OpenStreetMap. The place is marked, and a click
  on the mark adds a pin there, named after it. The setting **Place search server** changes or turns off Nominatim.
- Click the coordinates in the map window's bar to copy them.
- **Squares for tokens**: **Grid** in the map window's bar is the side of a square, such as 2 m or 5 ft, typed or
  chosen from its list, for games that measure in squares of their own, whatever their Foundry system says; empty,
  the scene has no grid, as before. The map is drawn at the scale that makes a square a whole number of pixels, so
  that a token of one square is as large as a person on the map. The window shows how large a square will be, and
  draws the squares over its map. Tokens need squares of 40 to 300 px: on a map too far or too close, the window asks
  whether to draw it at the nearest scale where they fit. The scene keeps its square. `grid` and `square` in
  `createMapScene` and `regenerateScene`.

### Changed

- The box in the map window's bar is now **Walls and doors**. The notice when a scene is ready says how many of
  its walls are doors.
- The map's credit in the map window starts folded, as an ⓘ button, to leave the view clear; the picture of each
  scene still carries it in full.
- The module's walls carry the flag `made`, the kind of wall, in place of `building`; walls of 0.4.0 are still
  known as the module's.

## 0.4.0 - 2026-12-15

### Added

- **Walls from buildings**, a box in the map window's bar: the scene gets walls along the outlines of the buildings
  it shows, which block movement, sight, light and sound, and token vision is turned on. Walls are made for maps
  1 km across or less; the bar shows how far the map is across, and while it is wider the box is greyed out and
  says to zoom in. Updating the scene makes the walls again and keeps those drawn by hand.
- `walls` in `createMapScene` and `regenerateScene`.

### Changed

- A new map scene no longer starts with the pin set of the last one: it gets **A new set of its own**, named after
  it, so its pins show on no other scene. Choose a set in the list to share its pins on purpose. A scene that has
  no set gets one when it is updated or when its first pin is added in the map window.

## 0.3.0 - 2026-12-15

### Added

- Resting the pointer on a pin shows its card: name, type and note, and what a double click does. The GM's card also
  says whether the pin is hidden and shows its secret and its scene. A journal is named only to those who may read
  it.
- **This scene's map**, on a map scene, opens the map window with the view, style, size and pin set the scene was
  made with. **Update the scene** draws it again with what was changed; when the scale changes, the grid's distance
  follows.
- Filters by pin type for the GM, kept on this computer: buttons under the search in the map window, and **Pin
  types** in the module's group for the canvas. Each has its own filter. A click shows only one type; Shift + click
  adds a type, or takes it away. The Tokens layer and the players are not filtered.
- `open({ scene })` in the API opens the window for a map scene.

### Changed

- The module has its own group in the scene controls, for the GM, instead of two tools in Journal Notes. Its tools:
  **Pins** (open, move and edit pins), **Show or hide pins** (a click on a pin or a box around several), **Pin
  types**, **This scene's map** and **New map scene**.
- Pins are no longer Note documents: the module draws them on a canvas layer of its own, from the scene's pin set.
  A change to a set shows at once for everyone, with no notes to write. Hold Alt to see every pin's name.
- The pin notes of scenes made by earlier versions are removed when the GM loads the world. Notes made by hand stay.
- The map window keeps the zoom of the page a scene is drawn from: a larger window shows the same map larger, not
  more of it.
- **Show hidden pins on every layer** is a client setting, offered to GMs in the module's settings.
- `regenerateScene(scene, changes)` also takes a new centre, zoom, size and `setId`.

### Removed

- **Redraw this scene** in the map window: **Update the scene** does it for the scene the window shows.
- `syncScenePins`, `syncScenesOfSet` and `toggleSelectedPinsVisible` from the API: there are no pin notes to keep
  in step.

## 0.2.0 - 2026-12-15

### Added

- Importing an adventure from a dataset module imports the module's pin sets too: its map scenes get their pins and
  the pins open its journals.
- `examples/landmarks.json`, a small dataset to try the import with.

### Removed

- The `open-maps-canvas-caracas` dataset module, which was only an example. Its last release is 0.1.1.

## 0.1.1 - 2026-12-14

### Added

- MIT license, included in both release zips. MapLibre GL JS's own licence now ships beside it in `vendor/`.

## 0.1.0 - 2026-12-14

Initial import. Needs Foundry VTT 14.

### Added

- **Open Maps Canvas** window in the Journal Notes controls (GM only): move a real-world map and make a 16:9
  scene of the view, 1920 × 1080, 2560 × 1440 or 3840 × 2160 pixels. Keyless OpenFreeMap styles (Liberty,
  Bright, Positron, Dark, Fiord), or a MapLibre style of your own in the module settings.
- **Redraw this scene** draws a map scene again from the view it was made of, in another style if wanted.
- Map scenes have no grid; their ruler measures in metres or kilometres.
- Named pin sets, one per city or region. A scene shows the pins of its set that fall inside it, and follows
  every change to the set.
- Pins with a name, a type, a note for the players, a secret for the GM, and a link to a scene or a journal.
  Add one with a right click on the map; edit it in the window or, on a scene, with Ctrl + click (⌘ + click on a
  Mac). Dragging a pin, in the window or on a scene, moves it on the map.
- Ten pin types with their own icons: generic, town, church, danger, tower, occult, anomaly, archive, port and
  airport.
- Showing pins to the players, one by one or several at once: from the window, or on a scene with the **Show or
  hide the selected pins** tool. Each selected pin is turned over on its own.
- On a map scene, a shown pin stays on view on every layer. Hidden pins are for GMs and assistant GMs, drawn
  fainter.
- Double click on a pin: the GM views the linked scene (Shift activates it) or opens the linked journal, and
  Alt + double click shows the pin's card. A player gets the journal if they may read it, otherwise a card with
  the name and the note. Only the GM follows a pin to its scene.
- Pins stay small on screen: they follow the zoom until they are 24 pixels wide, so zooming in pulls pins that are
  close together apart. The client setting **Largest pin size on screen** changes the size; 0 lets pins grow with
  the map like other notes.
- Pin sets travel as JSON files: export a set, import a file, or import from a dataset module. Importing a set
  the world already has keeps its links, what the players see and the pins added by hand.
- `open-maps-canvas-caracas`, a dataset module with the 194 places of Caracas 2010.
- English and Spanish.
- An API on `game.modules.get("open-maps-canvas").api`.
