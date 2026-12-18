# Open Maps Canvas

A Foundry VTT module (v13 and v14) that turns a view of a real-world map into a 16:9 scene and puts pins on it. Pins belong
to named sets, one per city or region; they can link to scenes and journals, and each one can be shown to or hidden
from the players.

![The map window over Gamla stan, in Stockholm, with a set of pins: green for those the players see, grey for the
hidden ones](docs/images/map-window.webp)

The maps are OpenStreetMap's, drawn in your browser from the free tiles of [OpenFreeMap](https://openfreemap.org):
there is no account to open, no licence key and no server to set up. The idea comes from
[ofm-map-canvas](https://github.com/openfantasymap/ofm-map-canvas).

With it you can:

- make a scene of any place in the world, from a whole city to one street, in one of six themes or in one of your
  own;
- mark the places of your game with pins, link them to its scenes and journals, and show each one to the players
  when they find it;
- make scenes for tokens, with squares true to the map and walls and doors along the buildings;
- leave out of a scene what you don't want under your tokens, such as the icons of shops or the names of streets.

This page is for GMs. How to write themes and dataset modules, the API, and how to work on the module are in the
[technical reference](docs/technical.md).

## Install

In Foundry, go to **Add-on Modules**, click **Install Module** and paste this manifest URL:

```text
https://github.com/jabelardo/open-maps-canvas/releases/latest/download/module.json
```

## Making a map scene

1. Open the **Open Maps Canvas** group in the scene controls and click **New map scene** (GM only).
2. Move the map, or find a place with the box in its corner. The view is always 16:9: what it shows is what the
   scene will show. A larger window shows the same map larger, not more of it.
3. Choose the **Map style** and the **Scene size**: 1920 × 1080, 2560 × 1440 or 3840 × 2160.
4. Click **Make a scene**. The scene gets a new pin set of its own, named after it, unless you choose a set in the
   list to share its pins with the scenes already made of it. The image is saved under
   `worlds/<world>/open-maps-canvas/`.

The window's left side has two panels, **Pins** and **Map details**, each opened and closed by its head and left as
you leave it. The ⓘ on a head says what the panel is for. The bar above the map has what the scene is made of on its
first row, and on the second the buttons, then the coordinates of the map's centre.

### Drawing a scene again

On a map scene, **This scene's map** opens the window with the view, style, size, grid, walls, map details and pin
set the scene was made with. Change any of them and click **Update the scene** to draw it again: the pins follow the
map, and tokens, walls drawn by hand, drawings and the rest stay where they are on the canvas. With nothing changed,
it draws the map again from the latest map data. **Make a new scene** makes another scene of what the window shows.

### Finding a place

![The box in the corner of the map, which found two squares named Plaza Bolívar: the one in the centre of Caracas
first, marked on the map](docs/images/find-a-place.webp)

The box in the corner of the map finds a place by its name, or by its coordinates:

- **A name**, then Enter: the places of that name, those in or near the area the map shows first, from OpenStreetMap's
  search, Nominatim. The map goes to the first; choose another in the list, with the mouse or the arrow keys.
- **Coordinates**, such as `59.3251, 18.0708`, `10,5061 -66,9146`, `10°30′22″N 66°54′53″W` (O for west, as in
  Spanish; in German, O is east), `N 10° 30.37′ W 66° 54.88′`, or a link of Google Maps, OpenStreetMap or a `geo:`
  address, whose zoom is kept.

The place found is marked; click the mark to add a pin there, named after it. Escape clears the box and the mark.
Click the coordinates in the bar to copy those of the centre of the map.

## Themes

![Gamla stan, in Stockholm, in the six themes: Liberty, Bright, Positron, Dark, Fiord and Neon](docs/images/themes.webp)

**Map style** in the window's bar is the theme the map is drawn in. With the **Date** box empty, the module brings
six modern themes:

- **Liberty**, in full colour, with blue water and buildings in 3D, and **Bright**, in the soft colours of a printed
  street map: the two are OpenFreeMap's own styles.
- **Positron**, pale grey, under which pins and tokens stand out.
- **Dark**, in dark greys, for a scene at night.
- **Fiord**, in the blues of slate.
- **Neon**, roads of pink and purple light on a black ground: the larger the road, the hotter its pink.

All six draw the same things: the names of shops, schools and parks with their icons, the numbers of roads, and the
grounds of schools and hospitals. The names on the map are set in a lighter colour than OpenFreeMap's, so that a
scene reads at a distance under pins, tokens and walls. A map scene keeps the theme it was made with, and **Update
the scene** draws it again in another.

### Historical maps

**Date** in the window's bar is optional. Left empty, the map is modern and the themes are the six above. Given a
date in the past, the map is drawn from [OpenHistoricalMap](https://www.openhistoricalmap.org/) data at that date.
The six themes above keep their colours and their look on the historical map, and four more styles are offered:

- **Historical**, **Railway**, **Japanese Scroll** and **Woodblock** — OpenHistoricalMap's own styles, ported into
  the module with their faults fixed. Only the legends and features that existed at the chosen date are drawn.
- A date is a year (`1492`), a year and month (`1492-10`) or a full date (`1492-10-12`). A negative year counts
  BCE: `-500` is 501 BCE. A future date is refused.
- Clearing the date returns to the modern themes. A historical scene keeps its date, so **Update the scene** draws it
  at the same date, or at another one typed in the box.

OpenHistoricalMap has historical coverage where people have mapped it, so some places and periods are sparse;
features with no recorded dates are drawn at every date. Walls on a historical scene follow the buildings standing at
the chosen date; modern OpenStreetMap doors, garden walls and fences are not added to historical scenes. The modern
hillshade layer in OpenHistoricalMap's Historical and Railway styles is hidden by default.

The **Map style** list is grouped under headings: **Modern** for the module's six themes, **Historical** for
OpenHistoricalMap's four styles (shown when a date is set), and **Custom / Imported** for themes a world or a module
brings. One that cannot be read is listed but greyed out, with the reason in its tooltip. To make your own, see
[Themes](docs/technical.md#themes) in the technical reference: it walks through a whole theme, Crimson, which
`examples/themes.json` has with two more to copy. Crimson works in both modern and historical maps, with the same
colours.

## Map details

![Plaza Bolívar, in Caracas, with every detail, and without shops, street names, road numbers and one-way
arrows](docs/images/map-details.webp)

**Map details**, the panel under the pins, lists what the map draws over its ground, roads and buildings: shops,
schools and stops; names of places; street names; road numbers; names of rivers and lakes; one-way arrows;
boundaries; and buildings in 3D. Untick one to leave it out of the map, and of the scene's picture with it: a scene
for tokens may want no icons under them, or streets without their names.

A scene's picture is one flat image, so a detail is left out as it is drawn. The scene keeps the choice, and
**Update the scene** draws it again the same way, or with another choice. A new map starts with the choice the last
one was left with.

- A detail the theme does not draw is greyed out. A theme a world brings from other tiles may offer few details, or
  none.
- **Buildings in 3D** are drawn flat while the scene gets walls, and cannot be ticked. A tall building's roof is drawn
  away from its outline on the ground, more so near the edges of the map, and the walls follow the outline: drawn
  flat, the building lies on its walls.

## Scenes for tokens

![The window's bar with Walls and doors ticked and squares of 1.5 m, which are 44 px on the scene, drawn over the lanes
of Gamla stan](docs/images/grid.webp)

### The grid

**Grid** in the window's bar is the side of a square for tokens: type it, such as `2 m`, `5 ft` or `1,5 m`, or
choose **1.5 m** or **5 ft** from its list. Games measure in squares of their own: 5 ft in D&D and Pathfinder, 2 m
in others, whatever their Foundry system says.

- **Empty**, or anything that is not a square (**None: ruler in metres** in the list): no grid is drawn, and the
  ruler measures in metres or kilometres, at any scale. When an update changes the scale, the grid keeps its type and
  size and its distance follows.
- **A square**: squares for tokens, so that a token of one square is as large as a person on the map. Beside the box,
  the window says how large a square will be on the scene, such as **44 px**, and draws the squares over the map,
  following what is typed. The map is drawn a little closer or farther, by less than a pixel in a square, so that the
  squares lie true on it. Tokens need squares of **40 to 300 px**: on a map too far or too close for that, the window
  says **zoom in** or **zoom out**, a button that asks whether to draw the map at the nearest scale where they fit;
  choosing a square, making the scene or updating it asks the same. The scene keeps its size in pixels, and covers
  less ground, or more.

The scene keeps its grid, and the next new map starts with the last one chosen.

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

Doors, garden walls and fences are asked for from OpenStreetMap's servers while the picture is drawn. Public servers
are sometimes busy or down: when none answers, the scene still gets the walls of its buildings, with a warning. The
setting **OpenStreetMap servers for doors and fences** says which are asked; left empty, none is.

- Walls are made for maps **1 km across or less**: a street or a neighbourhood. The bar shows how far the map is
  across; while it is wider, the box is greyed out and says **Walls: zoom in**, and its tooltip says how far.
- Walls are made along the buildings the theme draws. A theme that draws none, such as one a world brings from other
  tiles, greys the box and says **Walls: no buildings**.
- Each building, or each block of buildings that touch, is a solid outline, with no rooms. Where OpenStreetMap has
  few buildings or entrances mapped, there are few walls or doors.
- **Update the scene** makes the walls again for the new map, and keeps the walls drawn by hand. Untick the box and
  update to take the walls away; token vision is turned off with them.
- On a scene with walls, buildings are drawn flat, so that they lie on their walls: see [Map details](#map-details).
- On a historical map (with a **Date** set), walls follow only the buildings standing at that date, and no modern
  OpenStreetMap doors, garden walls or fences are added.

## Pins

### Pin sets

A set is a named list of pins attached to one region. A scene is attached to the set chosen when it was made
and shows the set's pins that fall inside it. Change a pin and every scene of its set follows.

A new scene starts with **A new set of its own**, so its pins show on no other scene. Adding a pin before the
scene is made asks for the set's name; otherwise the set is made with the scene and takes its name. To share pins
between scenes, such as several maps of one city, choose the same set for each of them.

- Turn on **Add pins**, the pin button beside the search, and click the map where each pin goes: the cursor is a
  crosshair while it is on. Click the button again, or press Escape, to stop. **Right-click the map** adds a pin
  too. Click a pin (or its pencil in the list) to edit it.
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

The secret is never copied to the scene, but pin sets are kept in a world setting, which Foundry sends to every
client: a player who reads settings from the browser console can find it.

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

Only the GM follows a pin to its scene. Hold **Alt** to see the names of all the pins.

### Pins that are close together

A Foundry note grows with the zoom, so zooming in never separates two notes that overlap. Pins don't: they follow
the zoom until they are 24 pixels wide on screen, then keep that size, and zooming in pulls a cluster apart the way
a web map does. The client setting **Largest pin size on screen** changes the size for each person; 0 lets pins
grow with the map. A pin is drawn as a disc with a white ring, like the markers in the window.

### Working with some types of pins

To work with only some types of pins, say the churches, choose them: under the search in the map window, or with
**Pin types** in the module's group. Click a type to show only that type; click it again to show them all.
**Shift + click** adds a type to those shown, or takes it away. The window and the canvas each have their own
filter, kept on this computer. The window's hides the other pins in its list and map; the canvas's hides them in
the module's group, so clicks, boxes and Alt reach only the types shown. The Tokens layer and the players are not
filtered. While the canvas's filter is on, the **Pin types** button has a dot; Foundry 13 puts no dots on buttons, so
there its icon gets a cross instead.

### Sharing pins

Pins travel as files. **Export** writes the chosen set; **Import from a file** reads one. Importing a set the world
already has updates it: its links to scenes and journals, what the players see and the pins added by hand are kept.
`examples/landmarks.json` is a small set to try it with.

**Import from a dataset module** lists the sets that the active modules bring. A module can also bring an adventure
whose scenes and journals come with their pins. Making such a module is in the
[technical reference](docs/technical.md#pin-sets-and-dataset-modules).

## The scene controls

The module has its own group in the scene controls, for the GM, below Journal Notes:

| Tool                  | What it does                                                                              |
| --------------------- | ----------------------------------------------------------------------------------------- |
| **Pins**              | double-click a pin to open it, drag it to move it on the map, Ctrl / ⌘ + click to edit it |
| **Show or hide pins** | click a pin, or drag a box around several, to show it to the players or hide it           |
| **Pin types**         | the types of pins this group and the map window show; a dot on the button while filtering |
| **This scene's map**  | the map window with how the scene was made, to change it and draw it again; on map scenes |
| **New map scene**     | the map window, to make a new scene                                                       |

## Settings

| Setting                                        | What it does                                                      |
| ---------------------------------------------- | ----------------------------------------------------------------- |
| **Scene size**                                 | the size of new scenes in pixels, also chosen in the window's bar |
| **Place search server**                        | the server that finds places by name; empty: by coordinates only  |
| **OpenStreetMap servers for doors and fences** | the servers asked for doors, garden walls and fences; empty: none |
| **Custom map style**                           | a style kept from before themes, offered as the theme `custom`    |
| **Largest pin size on screen**                 | how large pins grow as you zoom in; 0 lets them grow with the map |
| **Show hidden pins on every layer**            | for the GM: hidden pins, drawn fainter, on every layer            |

The last two apply only on this computer, for each person.

## Credits

Map data © OpenStreetMap contributors (ODbL); modern styles and tiles by OpenFreeMap and OpenMapTiles, with
corrections this module applies to their styles as it reads them. Historical styles and tiles by OpenHistoricalMap
(CC0, with Natural Earth and OpenStreetMap-derived layers credited on the map). The credit is drawn in the corner of
every scene image, with a theme's own when it has one. MapLibre GL JS 5.24.2 (BSD-3-Clause) is in `vendor/`, and the
OpenHistoricalMap `maplibre-gl-dates` plugin (CC0) is in `vendor/maplibre-gl-dates.mjs`.

## License

MIT: see [LICENSE](LICENSE). MapLibre GL JS keeps its own BSD-3-Clause licence, in
`vendor/maplibre-gl.LICENSE.txt`, and the dates plugin its CC0 note in `vendor/maplibre-gl-dates.LICENSE.txt`.
