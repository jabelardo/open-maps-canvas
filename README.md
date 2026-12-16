# Open Maps Canvas

A Foundry VTT module (v14) that turns a view of a real-world map into a 16:9 scene and puts
pins on it. Pins belong to named sets, one per city or region; they can link to scenes and journals, and each
one can be shown to or hidden from the players.

The idea comes from [ofm-map-canvas](https://github.com/openfantasymap/ofm-map-canvas). This module draws the
map in the browser with MapLibre and the keyless [OpenFreeMap](https://openfreemap.org) styles (OpenStreetMap
data), so it needs no licence key or render server. Its five themes are built on those styles, with the faults
those styles have corrected as they are read and the names on the map set in a lighter colour, so that a scene
reads at a distance under pins and tokens. `THEMES` in `scripts/constants.mjs` is where they are, and where
another provider would go; FantasyMaps worlds are not supported yet.

## Install

In Foundry, go to **Add-on Modules**, click **Install Module** and paste this manifest URL:

```text
https://github.com/jabelardo/open-maps-canvas/releases/latest/download/module.json
```

## Use

1. Open the **Open Maps Canvas** group in the scene controls and click **New map scene** (GM only).
2. Move the map, or find a place with the box in its corner. The view is always 16:9: what it shows is what the
   scene will show. A larger window shows the same map larger, not more of it.
3. Click **Make a scene**. The scene gets a new pin set of its own, named after it, unless you choose a set in the
   list to share its pins with the scenes already made of it. The image is saved under
   `worlds/<world>/open-maps-canvas/`. Scene size is 1920 × 1080, 2560 × 1440 or 3840 × 2160.

On a map scene, **This scene's map** opens the window with the view, style, size, grid, walls and pin set the scene
was made with. Change any of them and click **Update the scene** to draw it again: the pins follow the map, and
tokens, walls drawn by hand, drawings and the rest stay where they are on the canvas. With nothing changed, it draws
the map again from the latest map data. **Make a new scene** makes another scene of what the window shows.

### Finding a place

The box in the corner of the map finds a place by its name, or by its coordinates:

- **A name**, then Enter: the places of that name, those in or near the area the map shows first, from OpenStreetMap's
  search, Nominatim. The map goes to the first; choose another in the list, with the mouse or the arrow keys.
  Nominatim is asked only on Enter, as its usage policy asks, and at most once a second.
- **Coordinates**, read without asking any server: `10.5061, -66.9146`, `10,5061 -66,9146`,
  `10°30′22″N 66°54′53″W` (O for west, as in Spanish; in German, O is east), `N 10° 30.37′ W 66° 54.88′`, or a link of
  Google Maps, OpenStreetMap or a `geo:` address, whose zoom is kept.

The place found is marked; click the mark to add a pin there, named after it. Escape clears the box and the mark.
Click the coordinates in the bar to copy those of the centre of the map. The setting **Place search server** takes
another Nominatim server, or none: then places are found by their coordinates only.

### The grid, and tokens

**Grid** in the window's bar is the side of a square for tokens: type it, such as `2 m`, `5 ft` or `1,5 m`, or
choose **1.5 m** or **5 ft** from its list. Games measure in squares of their own: 5 ft in D&D and Pathfinder, 2 m
in others, whatever their Foundry system says.

- **Empty**, or anything that is not a square (**None: ruler in metres** in the list): no grid is drawn, and the
  ruler measures in metres or kilometres, at any scale. When an update changes the scale, the grid keeps its type and
  size and its distance follows.
- **A square**: squares for tokens, so that a token of one square is as large as a person on the map. Beside the box,
  the window says how large a square will be on the scene, such as **64 px**, and draws the squares over the map,
  following what is typed. The map is drawn a little closer or farther, by less than a pixel in a square, so that the
  squares lie true on it. Tokens need squares of **40 to 300 px**: on a map too far or too close for that, the window
  says **zoom in** or **zoom out**, and choosing a square, making the scene or updating it asks whether to draw the
  map at the nearest scale where they fit. The scene keeps its size in pixels, and covers less ground, or more.

The scene keeps its grid, and the next new map starts with the last one chosen. A scene made by a call with
`grid: "square"` and no `square` gets the game system's (1.5 m for a system that measures in no length).

Squares for tokens make small scenes: on a 3840 × 2160 scene, squares of 2 m and 100 px cover about 77 m across, and
squares of 50 px about 154 m. That is a street, a square or a building with its yard, with its walls and doors.

### Walls and doors

Tick **Walls and doors** in the window's bar to give the scene walls along the outlines of its buildings. They
come from the same OpenStreetMap data as the picture, so they lie on the buildings it shows. They block movement,
sight, light and sound, and the scene gets token vision, lit all over: a token sees down the street, not through
the houses.

OpenStreetMap also gives the scene what the map's tiles do not have:

- a **door** at each entrance of a building, closed, or locked when the entrance is mapped as locked;
- **garden walls, fences and hedges**, with a door for each gate and a gap for each opening. A wall blocks
  everything, a wall lower than 1.2 m and a fence only movement, a hedge movement and, in part, sight and light;
- **no walls** for roofs and carports, which are open at the sides.

These come from an Overpass API server, asked while the picture is drawn. The answer is kept on the scene, so
updating it again asks nothing unless the map moves out of it. Public servers are sometimes busy or down: the module
tries those of the setting **OpenStreetMap servers for doors and fences** in turn, and when none answers the scene
still gets the walls of its buildings, with a warning. The first server, of dresel.systems, has one server per
continent (`{continent}` in its address). The main server, overpass-api.de, asks apps that only read the map not to
use it, so it is not in the list; add it, or a server of your own, if you like. Leave the setting empty to ask no
server.

- Walls are made for maps **1 km across or less**: a street or a neighbourhood. The bar shows how far the map is
  across; while it is wider, the box is greyed out and says **Walls: zoom in**, and its tooltip says how far.
- Walls are made along the buildings the **theme** draws. A theme that draws none, such as one from another
  provider's tiles, greys the box and says **Walls: no buildings**: see [Themes](#themes).
- Each building, or each block of buildings that touch, is a solid outline, with no rooms. Where OpenStreetMap has
  few buildings or entrances mapped, there are few walls or doors.
- **Update the scene** makes the walls again for the new map, and keeps the walls drawn by hand. Untick the box and
  update to take the walls away; token vision is turned off with them.

### Themes

**Map style** in the window's bar is the theme the map is drawn in: the five the module brings, **Liberty**,
**Bright**, **Positron**, **Dark** and **Fiord**, and any a world or a module adds.

The five are built on [OpenFreeMap](https://openfreemap.org)'s styles, drawn from their tiles, with two changes the
module makes for a game map: the faults those styles have are corrected as they are read, and the names written on
the map are set in a lighter colour, so a scene reads at a distance under pins, tokens and walls. A map scene keeps
the theme it was made with, and **Update the scene** draws it again in another.

A world brings its own in `worlds/<world>/open-maps-canvas/themes.json`, next to the scene images it makes;
`examples/themes.json` is one to copy. A module brings them the same way a dataset module brings pins:

```json
"flags": { "open-maps-canvas": { "themes": [
  { "key": "sepia", "label": "Sepia", "base": "positron", "colours": { "water": "#b9c6c4" }, "hide": ["aeroway"] }
] } }
```

Themes are taken in order — the five built in, then those of the active modules, then the world's own — and the
first to claim a key keeps it. A theme that cannot be read in ten seconds is still listed, but not offered, with the
reason in its tooltip, and it is asked for again five minutes later. One that MapLibre will not draw says why when it
is chosen, and there is no scene to make of it until another is chosen.

A theme is one of two kinds.

- **A style of its own**, with `url`: a MapLibre style (style.json) anywhere it can be read from. It brings its own
  tiles, so it has to be a style drawn from the tiles it names: one written for MapTiler's or Carto's tiles draws
  nothing on OpenFreeMap's, and the other way about. Carto Positron, in `examples/themes.json`, is one: drawn from
  Protomaps' tiles, it has no buildings, so its scenes can have no walls.
- **A palette over a base**, with `base` and `colours`. A `base` is a style URL, or the key of one of the five,
  which keeps its look and its corrections under the palette. A colour is set by **group**: a group is a
  `source-layer` name that any OpenMapTiles style shows — `water`, `waterway`, `landcover`, `landuse`, `park`,
  `building`, `transportation`, `transportation_name`, `place`, `poi`, `boundary`, `aeroway`, `aerodrome_label`,
  `water_name`, `housenumber` — or `background`, which is the layer of that name. It colours every layer of that
  group, and a name that matches no layer, or a colour that is not one, is logged and left out.

Three keys say what a palette cannot:

- `layers`: paint and layout written for one layer id, as `{ "water": { "paint": { "fill-opacity": 0.8 } } }`.
  Written after `colours` and `hide`, so it has the last word. A layer's entry with a value its property cannot take,
  such as a word where a number goes, is logged and left out, and the layer is drawn as the base has it.
- `hide`: layer ids or group names not to draw at all.
- `attribution`: an extra credit line, for a base that is not OpenStreetMap data. It is drawn on the scene image
  with the map's own credits, and a style of its own can have one too.

### The scene controls

The module has its own group in the scene controls, for the GM, below Journal Notes:

| Tool                  | What it does                                                                              |
| --------------------- | ----------------------------------------------------------------------------------------- |
| **Pins**              | double-click a pin to open it, drag it to move it on the map, Ctrl / ⌘ + click to edit it |
| **Show or hide pins** | click a pin, or drag a box around several, to show it to the players or hide it           |
| **Pin types**         | the types of pins this group and the map window show; a dot on the button while filtering |
| **This scene's map**  | the map window with how the scene was made, to change it and draw it again; on map scenes |
| **New map scene**     | the map window, to make a new scene                                                       |

Hold **Alt** to see the names of all the pins.

### Working with some types of pins

To work with only some types of pins, say the churches, choose them: under the search in the map window, or with
**Pin types** in the module's group. Click a type to show only that type; click it again to show them all.
**Shift + click** adds a type to those shown, or takes it away. The window and the canvas each have their own
filter, kept on this computer. The window's hides the other pins in its list and map; the canvas's hides them in
the module's group, so clicks, boxes and Alt reach only the types shown. The Tokens layer and the players are not
filtered.

## Pin sets

A set is a named list of pins attached to one region. A scene is attached to the set chosen when it was made
and shows the set's pins that fall inside it. Change a pin and every scene of its set follows.

A new scene starts with **A new set of its own**, so its pins show on no other scene. Adding a pin before the
scene is made asks for the set's name; otherwise the set is made with the scene and takes its name. To share pins
between scenes, such as several maps of one city, choose the same set for each of them.

- **Right-click the map** to add a pin; click a pin (or its pencil in the list) to edit it.
- On a scene, the GM opens the same form with **Ctrl + click** on a pin (**⌘ + click** on a Mac), in the module's
  group or on the token layer.
- Tick **Pins can be dragged** to move pins on the map. On a scene, dragging a pin with the **Pins** tool moves it
  on the map too.
- A pin has a name, a type (its icon), a note for the players, a secret for the GM, a scene and a journal.

### Showing pins to the players

Pins start hidden. In the window, the eye beside a pin shows or hides it. To change several at once, tick them
(the box at the top ticks every pin the search leaves in the list) and use the eye button above the list.
On a scene, the **Show or hide pins** tool does the same with a click on a pin or a box around several. Each
turns over every pin on its own: the shown ones are hidden and the hidden ones shown.

A shown pin is part of the map: the GM and the players see it on every layer. Hidden pins are for GMs and
assistant GMs, drawn fainter, in the module's group, and on every layer while the client setting **Show hidden pins
on every layer** is on, as it is at first.

Pins are not notes: the module draws them on a canvas layer of its own, from the scene's set, so a change to a set
shows at once on every client. Pins have the size Foundry gives a new note. The pin notes of scenes made before
0.3.0 are removed when the GM next loads the world; notes made by hand stay.

### Pins that are close together

A Foundry note grows with the zoom, so zooming in never separates two notes that overlap. Pins don't: they follow
the zoom until they are 24 pixels wide on screen, then keep that size, and zooming in pulls a cluster apart the way
a web map does. The client setting **Largest pin size on screen** changes the size for each person; 0 lets pins
grow with the map. A pin is drawn as a disc with a white ring, like the markers in the window.

### Pins on a scene

Rest the pointer on a pin, in the module's group or on the Tokens layer, to see its card: its name, type and note,
and what a double click does. The GM's card also says whether the pin is hidden from the players, and shows its
secret and its scene. A journal is named only to those who may read it.

| Who    | Pin                    | Result                                                                   |
| ------ | ---------------------- | ------------------------------------------------------------------------ |
| GM     | double click, scene    | views the pin's scene (Shift: activates it)                              |
| GM     | double click, no scene | opens the pin's journal, or else its card                                |
| GM     | Alt + double click     | the pin's card: note, secret, scene and journal buttons                  |
| GM     | Ctrl / ⌘ + click       | the pin form                                                             |
| Player | double click           | the journal if they may read it, otherwise a card with the name and note |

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
(`tests/foundry.mjs`). They cover the map projection, pin sets and datasets, where a scene's pins go, the module's
group in the scene controls, and the pin rules: who sees a pin, what its card tells each user and where the card goes,
what a click and a double click do for the GM and for a player, moving pins, showing or hiding them, and the filter
by type; also the grid of a scene drawn again, how building outlines become walls, and how OpenStreetMap's
entrances, barriers and roofs become doors, walls and gaps, asking one server after another; and the reading of
coordinates and links, the place search, and the squares for tokens: the square chosen, the scale that makes
it whole pixels, and the grid of a scene drawn again. The map window, the image
rendering and the drawing of the pins need a browser and are not covered.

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

`game.modules.get("open-maps-canvas").api`: `open()` (or `open({ scene })` for a map scene), `pinSets`, `themes`
(`listThemes()` and `themeFor(key)`, what the map window's list is built from), `createMapScene(options)`,
`regenerateScene(scene, changes)`. The changes may give another `styleKey` and `style`,
`center`, `zoom` (that of a 1920 px wide page), `width` and `height`, `setId`, `walls` (true or false), `grid`
(`"square"` or `"none"`) and `square` (the side of a square, such as `"2 m"` or `{ distance: 5, units: "ft" }`; the
game system's when the scene has none); left out, the scene keeps what it had. `createMapScene` takes the same, with a `name`.
The pins of the scene on the canvas are `canvas.openMapsCanvas.markers`. The module's walls carry the flag
`flags["open-maps-canvas"].made`, the kind of wall: `building`, `door`, `wall`, `low-wall`, `fence` or `hedge`
(those of 0.4.0 have `building: true`). The OpenStreetMap answer a scene keeps is its flag `osm`.

## Credits

Map data © OpenStreetMap contributors (ODbL); styles and tiles by OpenFreeMap and OpenMapTiles, with corrections
this module applies to their styles as it reads them. The credit is drawn in the corner of every scene image, with
a theme's own when it has one. MapLibre GL JS 4.7.1 (BSD-3-Clause) is in `vendor/`.

## License

MIT: see [LICENSE](LICENSE). MapLibre GL JS keeps its own BSD-3-Clause licence, in
`vendor/maplibre-gl.LICENSE.txt`.
