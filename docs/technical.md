# Open Maps Canvas: technical reference

For those who write themes or dataset modules for Open Maps Canvas, call it from a macro or a module, or work on it.
How to use the module is in the [README](../README.md).

- [How the maps are drawn](#how-the-maps-are-drawn)
- [Themes](#themes)
- [Map details](#map-details)
- [Walls and doors](#walls-and-doors)
- [Place search](#place-search)
- [Pin sets and dataset modules](#pin-sets-and-dataset-modules)
- [API](#api)
- [Development](#development)

## How the maps are drawn

The module draws the map in the browser with MapLibre and the keyless [OpenFreeMap](https://openfreemap.org) styles
(OpenStreetMap data), so it needs no licence key or render server. Its six themes are built on those styles, with
the faults those styles have corrected as they are read and the names on the map set in a lighter colour, so that a
scene reads at a distance under pins and tokens. `THEMES` in `scripts/constants.mjs` is where they are, and where
another provider would go; FantasyMaps worlds are not supported yet.

A scene's picture is the map drawn as a page of 1920 × 1080, at the pixel ratio of the scene's size, with the credits
of the map in its corner. It is saved as a WebP image under `worlds/<world>/open-maps-canvas/`.

## Themes

The six themes the module brings are drawn from [OpenFreeMap](https://openfreemap.org)'s tiles. Liberty and Bright
are OpenFreeMap's own styles. Positron, Dark and Fiord are the colours of its styles of those names, and Neon, roads
of pink and purple light on a black ground, is the module's own; all four are laid on Liberty's layers, so that all
six draw the same things: the names of shops, schools and parks with their icons, the numbers of roads, and the
grounds of schools and hospitals. The module makes two more changes for a game map: the faults those styles have are
corrected as they are read, and the names written on the map are set in a lighter colour, so a scene reads at a
distance under pins, tokens and walls.

A world brings its own in `worlds/<world>/open-maps-canvas/themes.json`, next to the scene images it makes;
`examples/themes.json` is one to copy. A module brings them the same way a dataset module brings pins:

```json
"flags": { "open-maps-canvas": { "themes": [
  { "key": "sepia", "label": "Sepia", "base": "positron", "colours": { "water": "#b9c6c4" }, "hide": ["aeroway"] }
] } }
```

Themes are taken in order — the six built in, then those of the active modules, then the world's own — and the
first to claim a key keeps it. The map window lists those a world or a module brings below a line. A theme that
cannot be read in ten seconds is still listed, but not offered, with the reason in its tooltip, and it is asked for
again five minutes later. One that MapLibre will not draw says why when it is chosen, and there is no scene to make of
it until another is chosen.

A theme is one of two kinds.

- **A style of its own**, with `url`: a MapLibre style (style.json) anywhere it can be read from. It brings its own
  tiles, so it has to be a style drawn from the tiles it names: one written for MapTiler's or Carto's tiles draws
  nothing on OpenFreeMap's, and the other way about. Carto Positron, in `examples/themes.json`, is one: drawn from
  Protomaps' tiles, it has no buildings, so its scenes can have no walls.
- **A palette over a base**, with `base` and `colours`. A `base` is a style URL, or the key of one of the six,
  which keeps its look and its corrections under the palette; what the theme writes has the last word. A key of
  `colours` is one of three things:
  - a **group**, which colours every layer drawn from it: a `source-layer` name that any OpenMapTiles style shows —
    `water`, `waterway`, `landcover`, `landuse`, `park`, `building`, `transportation`, `transportation_name`,
    `place`, `poi`, `boundary`, `aeroway`, `aerodrome_label`, `water_name`, `housenumber` — or `background`, which
    is the layer of that name;
  - the **id** of one layer, as `label_city`, which colours that layer alone;
  - a **pattern** of ids, in which `*` stands for any text: `*_casing` colours the casing of every road, which a
    group would give the colour of the road inside it.

  The most particular key wins, whatever the order they are written in: an id over a pattern, a pattern over a
  group. Of two patterns that match a layer, the one written later wins, which is why Neon writes the glow of its
  roads, `*_casing`, after the patterns of the roads. A fill's colour covers its outline too, and a fill drawn with
  a pattern, as Liberty draws marshes, is drawn in the colour instead. The numbers of roads keep their colour, as
  the shields they are written on are images no palette colours: a shield's layer takes a colour only when it is
  named by its id. A key that names no layer, or a colour that is not one, is logged and left out.

Four keys say what `colours` cannot:

- `halo`: the colour of the halo around every name. A dark theme wants dark halos, where Liberty's are white.
- `layers`: paint and layout written for one layer id, as `{ "water": { "paint": { "fill-opacity": 0.8 } } }`.
  Written after `colours`, `halo` and `hide`, so it has the last word. A layer's entry with a value its property
  cannot take, such as a word where a number goes, is logged and left out, and the layer is drawn as the base has it.
- `hide`: layer ids or group names not to draw at all.
- `attribution`: an extra credit line, for a base that is not OpenStreetMap data. It is drawn on the scene image
  with the map's own credits, and a style of its own can have one too.

### A whole theme: Crimson

**Crimson**, in `examples/themes.json`, shows each of those keys at work but `attribution`, which an OpenStreetMap
base does not need: a dark map with crimson water, streets in dark red, names in a light grey and the names of
cities in bright red.

```json
{
  "key": "crimson",
  "label": "Crimson",
  "base": "dark",
  "colours": {
    "water": "#8a1c1c",
    "waterway": "#8a1c1c",
    "landcover": "#3a0b0b",
    "park": "#4a1212",
    "landuse": "#170f0f",
    "building": "#2a1d1d",
    "aeroway": "#3a1c1c",
    "transportation": "#6a3030",
    "*_casing": "#4a2222",
    "*_rail*": "#5a2a2a",
    "place": "#f4ecec",
    "label_city": "#ff5a4e",
    "label_city_capital": "#ff5a4e",
    "transportation_name": "#ecd6d6",
    "poi": "#e0c4c4",
    "water_name": "#ffc8c0",
    "waterway_line_label": "#ffc8c0"
  },
  "halo": "rgba(23, 15, 15, 0.8)",
  "layers": {
    "background": {
      "paint": {
        "background-color": ["interpolate", ["linear"], ["zoom"], 10, "#3a0b0b", 12, "#170f0f"]
      }
    }
  },
  "hide": ["boundary", "road_one_way_arrow", "road_one_way_arrow_opposite"]
}
```

1. **The base.** `"base": "dark"` starts from the module's Dark: Liberty's layers, in Dark's colours, with its
   corrections. Crimson is laid over Dark whole, so a group it colours takes that colour on every layer of the
   group, even one that Dark coloured by its id, and what Crimson leaves out keeps Dark's colour, as the names of
   airports do.
2. **`colours`** does most of the work. Each group colours every layer drawn from it, whatever the layer is: the
   water's fill, the river's line, the colour of a name.
   - `landuse` is the ground of towns, schools and sports grounds alike, all one dark ground under the streets.
   - `*_casing` gives the casings of the roads a darker red than the roads, so that each road has an edge, and
     `*_rail*` names the railways together with the hatching Liberty draws over them.
   - `label_city` and `label_city_capital`, named by their ids, make the names of cities bright red, while every
     other name keeps the grey of `place`. `waterway_line_label`, the name of a river, is drawn from `waterway`, so
     without a colour of its own it would be the red of the river it names.
3. **`halo`** gives every name a halo of the ground's colour, where Liberty's would be white.
4. **`layers`** has the background's colour change with the zoom, written as a MapLibre expression: dark red country
   seen from far out, with the towns on it darker, and one dark ground close in.
5. **`hide`** takes out a whole group, `boundary`, and two layers by id: the arrows of one-way streets, which a game
   map does not want under its tokens.

The ids of a base's layers are in its style: `https://tiles.openfreemap.org/styles/liberty` for Liberty, Positron,
Dark, Fiord and Neon, and the same with `bright` for Bright. A key that names no layer, or a pattern that matches
none, is logged in the console, which is where a typo shows.

A theme colours what its base draws, but cannot add a layer or change the zooms a layer is drawn at. Liberty draws
towns only up to zoom 12, so Crimson turns the whole ground dark from there, where a scene is a town or closer, and
the open country around a village takes it too.

## Map details

The details the map window can leave out are found by the groups of layers every OpenMapTiles style draws them from,
so they work with any theme on those tiles; a style of its own from other tiles may offer few or none. Their keys:

| Key           | Detail                    | Layers                                                       |
| ------------- | ------------------------- | ------------------------------------------------------------ |
| `poi`         | Shops, schools and stops  | the groups `poi` and `aerodrome_label`                       |
| `places`      | Names of places           | the group `place`                                            |
| `streets`     | Street names              | the names of `transportation_name` that are not road numbers |
| `shields`     | Road numbers              | the shields of `transportation_name`                         |
| `water`       | Names of rivers and lakes | the names of `water_name` and `waterway`                     |
| `oneway`      | One-way arrows            | the layers whose id has `oneway` or `one_way` in it          |
| `boundaries`  | Boundaries                | the group `boundary`                                         |
| `buildings3d` | Buildings in 3D           | the buildings drawn in 3D (`fill-extrusion`), drawn flat     |

A detail left out is hidden, but for buildings in 3D, which are drawn at a height of 0. A scene keeps the keys it
leaves out in its flag `view.details`.

## Walls and doors

Doors, garden walls, fences and hedges come from an Overpass API server, asked while the picture is drawn. The
answer is kept on the scene, as its flag `osm`, so updating it again asks nothing unless the map moves out of it.
Public servers are sometimes busy or down: the module tries those of the setting **OpenStreetMap servers for doors
and fences** in turn, and when none answers the scene still gets the walls of its buildings, with a warning. The
first server, of dresel.systems, has one server per continent (`{continent}` in its address). The main server,
overpass-api.de, asks apps that only read the map not to use it, so it is not in the list; add it, or a server of
your own, if you like. Leave the setting empty to ask no server.

The module's walls carry the flag `flags["open-maps-canvas"].made`, the kind of wall: `building`, `door`, `wall`,
`low-wall`, `fence` or `hedge` (those of 0.4.0 have `building: true`). Walls without it are those drawn by hand,
which an update keeps.

## Place search

A name is looked up on a Nominatim server, OpenStreetMap's search unless the setting **Place search server** names
another. It is asked only on Enter, as its usage policy asks, and at most once a second. Coordinates and links are
read without asking any server.

## Pin sets and dataset modules

Pin sets are kept in a world setting, by set id. Pins are not notes: the module draws them on a canvas layer of its
own, from the scene's set, so a change to a set shows at once on every client. Pins have the size Foundry gives a new
note. The pin notes of scenes made before 0.3.0 are removed when the GM next loads the world; notes made by hand
stay.

### Datasets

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

## API

`game.modules.get("open-maps-canvas").api`: `open()` (or `open({ scene })` for a map scene), `pinSets`, `themes`
(`listThemes()` and `themeFor(key)`, what the map window's list is built from), `createMapScene(options)`,
`regenerateScene(scene, changes)`. The changes may give another `styleKey` and `style`,
`center`, `zoom` (that of a 1920 px wide page), `width` and `height`, `setId`, `walls` (true or false), `grid`
(`"square"` or `"none"`) and `square` (the side of a square, such as `"2 m"` or `{ distance: 5, units: "ft" }`; the
game system's when the scene has none) and `details` (the keys of the details left out: `poi`, `places`,
`streets`, `shields`, `water`, `oneway`, `boundaries`, `buildings3d`); left out, the scene keeps what it had.
`createMapScene` takes the same, with a `name`. A scene made by a call with `grid: "square"` and no `square` gets the
game system's (1.5 m for a system that measures in no length).

The pins of the scene on the canvas are `canvas.openMapsCanvas.markers`. The module's walls carry the flag
`flags["open-maps-canvas"].made` (see [Walls and doors](#walls-and-doors)), and the OpenStreetMap answer a scene keeps
is its flag `osm`.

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

The screenshots of the README are in `docs/images/`.

### Releasing

1. Put the new version in `module.json`, and give `CHANGELOG.md` a `## 0.2.0 - <date>` section (rename
   `## Unreleased`, if there is one).
2. Commit, then push the commit and a tag for the version: `git tag v0.2.0 && git push origin master v0.2.0`.

The tag starts the **Release** workflow (`.github/workflows/release.yml`). It runs the lint and the tests, builds
the release files with `tools/package.sh` and publishes a GitHub release with the changelog section as its notes.
The release carries the module's manifest and zip; the manifest URL under [Install](../README.md#install) always
points at the latest one. The workflow stops if the tag does not match the manifest, or if the changelog has no
section for the version. A tag with a hyphen, such as `v0.2.0-beta.1`, makes a pre-release, which those URLs skip.
