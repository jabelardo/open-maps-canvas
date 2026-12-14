# Open Maps Canvas

A Foundry VTT module (v14) that turns a view of a real-world map into a 16:9 scene and puts
pins on it. Pins belong to named sets, one per city or region; they can link to scenes and journals, and each
one can be shown to or hidden from the players.

The idea comes from [ofm-map-canvas](https://github.com/openfantasymap/ofm-map-canvas). This module draws the
map in the browser with MapLibre and the keyless [OpenFreeMap](https://openfreemap.org) styles (OpenStreetMap
data), so it needs no licence key or render server. FantasyMaps worlds are not supported yet; `STYLES` in
`scripts/constants.mjs` is where another provider would go.

## Install

In Foundry, go to **Add-on Modules**, click **Install Module** and paste this manifest URL:

```text
https://github.com/jabelardo/open-maps-canvas/releases/latest/download/module.json
```

## Use

1. Open the **Journal Notes** controls and click **Open Maps Canvas** (GM only).
2. Move the map. The view is always 16:9: what it shows is what the scene will show.
3. Pick a pin set (or none) and click **Make a scene**. The image is saved under
   `worlds/<world>/open-maps-canvas/`. Scene size is 1920 × 1080, 2560 × 1440 or 3840 × 2160.
4. **Redraw this scene** draws the scene on the canvas again in the style chosen in the window.

The scene has no grid; its ruler measures in metres or kilometres.

## Pin sets

A set is a named list of pins attached to one region. A scene is attached to the set chosen when it was made
and shows the set's pins that fall inside it. Change a pin and every scene of its set follows.

- **Right-click the map** to add a pin; click a pin (or its pencil in the list) to edit it.
- On a scene, the GM opens the same form with **Ctrl + click** on a pin (**⌘ + click** on a Mac), on the Journal
  Notes layer or the token layer.
- Tick **Pins can be dragged** to move pins on the map. On a scene, dragging a pin moves it on the map too.
- A pin has a name, a type (its icon), a note for the players, a secret for the GM, a scene and a journal.
- Edit pins in this form, not in the note's own sheet: the next change to the set overwrites that sheet.

### Showing pins to the players

Pins start hidden. In the window, the eye beside a pin shows or hides it. To change several at once, tick them
(the box at the top ticks every pin the search leaves in the list) and use the eye button above the list.
On a scene, select pins with the Journal Notes tools and use the **Show or hide the selected pins** tool. Both
buttons turn over each selected pin on its own: the shown ones are hidden and the hidden ones shown.

On a map scene, a shown pin is part of the map: the GM and the players see it on every layer, whether or not
_Toggle Notes Display_ is on. Hidden pins are for GMs and assistant GMs, drawn fainter, where Foundry shows
notes: on the Journal Notes layer, or on every layer with _Toggle Notes Display_ on. Other notes keep Foundry's
rule.

Pins have the size Foundry gives a new note. When the world loads, the GM's client brings the pins of every map
scene up to date.

### Pins that are close together

A Foundry note grows with the zoom, so zooming in never separates two notes that overlap. Pins don't: they follow
the zoom until they are 24 pixels wide on screen, then keep that size, and zooming in pulls a cluster apart the way
a web map does. The client setting **Largest pin size on screen** changes the size for each person; 0 lets pins
grow with the map like other notes. A pin is drawn as a disc with a white ring, like the markers in the window.

### Clicking a pin on a scene

| Who    | Pin                      | Result                                                                   |
| ------ | ------------------------ | ------------------------------------------------------------------------ |
| GM     | linked to a scene        | views the scene (Shift: activates it)                                    |
| GM     | linked to a journal only | opens the journal                                                        |
| GM     | Alt + double click       | the pin's card: note, secret, scene and journal buttons                  |
| GM     | Ctrl / ⌘ + click         | the pin form                                                             |
| Player | visible pin              | the journal if they may read it, otherwise a card with the name and note |

Only the GM follows a pin to its scene.

The secret is never copied to the scene, but pin sets are kept in a world setting, which Foundry sends to every
client: a player who reads settings from the browser console can find it.

## Datasets

Pins travel as JSON files. **Export** writes the chosen set; **Import from a file** reads one. Importing a set
the world already has updates it: its links to scenes and journals, what the players see and the pins added by
hand are kept.

```json
{
  "format": "open-maps-canvas",
  "version": 1,
  "id": "caracas-2010",
  "name": "Caracas 2010",
  "region": { "west": -67.35, "south": 10.1, "east": -66.25, "north": 10.7 },
  "markers": [
    {
      "id": "plaza-bolivar",
      "lat": 10.506,
      "lng": -66.9146,
      "label": "La plaza Bolívar",
      "type": "town",
      "note": "",
      "secret": "",
      "visible": false,
      "journalUuid": null,
      "sceneUuid": null
    }
  ]
}
```

A bare `{ "markers": [...] }` file (the osm-world-map pins format) is read too; its region is worked out from
its pins. Types: `generic`, `town`, `church`, `danger`, `tower`, `occult`, `anomaly`, `archive`, `port`,
`airport`.

### Dataset modules

A dataset lives in its own module that requires this one and lists its files in `module.json`:

```json
"relationships": { "requires": [{ "id": "open-maps-canvas", "type": "module" }] },
"flags": { "open-maps-canvas": { "datasets": [
  { "id": "caracas-2010", "name": "Caracas 2010", "path": "data/caracas-2010.json" }
] } }
```

**Import from a dataset module** lists the datasets of the active modules. `examples/landmarks.json` is a small
dataset to try **Import from a file** with.

A dataset module can also carry an Adventure compendium with journals and map scenes. Importing that adventure
imports the module's pin sets too, so its scenes get their pins and the pins open its journals. For that, give
the journals fixed ids and put their UUIDs (`JournalEntry.<id>`, or `JournalEntry.<id>.JournalEntryPage.<id>`) in
the pins' `journalUuid`, and give each scene the flags of a map scene:

```json
"flags": { "open-maps-canvas": {
  "setId": "caracas-2010",
  "bounds": { "west": -66.94, "south": 10.49, "east": -66.87, "north": 10.52 }
} }
```

The bounds are the edges of the scene's map image, which must be a Web Mercator map such as the ones this module
draws.

## Development

Link the module into Foundry's data folder, so Foundry loads it straight from the repository:

```sh
ln -s "$PWD" <foundry data>/Data/modules/open-maps-canvas
```

The tools need Node 20 or later. They are only for development: Foundry does not use `package.json`,
`node_modules/` or `tests/`, and the release zips leave them out.

```sh
npm install                 # Biome and Vitest
npm run lint                # Biome: lint and formatting of JS, CSS, JSON and Markdown
npm run format              # Biome: format and apply the safe fixes
npm test                    # Vitest: unit tests
npm run test:watch          # tests again on every change
npm run check               # what CI would run: lint, then tests
npm run package -- 0.2.0    # the release files of version 0.2.0, in dist/
```

`biome.json` keeps `vendor/` and the dataset files out of the checks, and declares the Foundry globals, so an
undeclared name is an error. The unit tests run in Node against a small stand-in for Foundry
(`tests/foundry.mjs`). They cover the map projection, pin sets and datasets, keeping a scene's pins in step with
its set, and the pin rules: who sees a pin, what a double click does for the GM and for a player, and showing or
hiding pins. The map window and the image rendering need a browser and are not covered.

### Releasing

1. Put the new version in `module.json`, and give `CHANGELOG.md` a `## 0.2.0 - <date>` section (rename
   `## Unreleased`, if there is one).
2. Commit, then push the commit and a tag for the version: `git tag v0.2.0 && git push origin master v0.2.0`.

The tag starts the **Release** workflow (`.github/workflows/release.yml`). It runs the lint and the tests, builds
the release files with `tools/package.sh` and publishes a GitHub release with the changelog section as its notes.
The release carries the module's manifest and zip; the manifest URL under [Install](#install) always points at
the latest one. The workflow stops if the tag does not match the manifest, or if the changelog has no section
for the version. A tag with a hyphen, such as `v0.2.0-beta.1`, makes a pre-release, which those URLs skip.

## API

`game.modules.get("open-maps-canvas").api`: `open()`, `pinSets`, `createMapScene(options)`,
`regenerateScene(scene, changes)`, `syncScenePins(scene)`, `syncScenesOfSet(setId)`,
`toggleSelectedPinsVisible()`.

## Credits

Map data © OpenStreetMap contributors (ODbL); styles and tiles by OpenFreeMap and OpenMapTiles. The credit is
drawn in the corner of every scene image. MapLibre GL JS 4.7.1 (BSD-3-Clause) is in `vendor/`.

## License

MIT: see [LICENSE](LICENSE). MapLibre GL JS keeps its own BSD-3-Clause licence, in
`vendor/maplibre-gl.LICENSE.txt`.
