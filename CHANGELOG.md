# Changelog

Notable changes to Open Maps Canvas. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and versions follow [Semantic Versioning](https://semver.org/).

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
