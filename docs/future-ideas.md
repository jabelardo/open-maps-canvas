# Open Maps Canvas: future ideas

Ideas set aside while adding historical maps from OpenHistoricalMap (OHM), with what is known about each. None is
planned; each needs its own decision. How the historical maps work today is in [technical.md](technical.md).

## Historical maps

- **The OHM styles as game maps.** See how Historical, Railway, Japanese Scroll and Woodblock read under pins,
  tokens, walls and a grid, and whether their names need the lighter colours and halos the modern themes got.
- **Japanese Scroll's city icons.** The port removes the icons of `city_labels_z6` and `city_capital_labels`, which
  ask for `woodblock-3-tiered-house-small` and `-small-2`: those are in Woodblock's sprite, not Japanese Scroll's.
  They could come back by merging the two images into a Japanese Scroll sprite the module hosts.
- **Date ranges.** A `from`/`to` pair or a timeslider instead of a single date, and a friendlier way to give a BCE
  year: today `-500` means 501 BCE, which surprises. `flags.view.date` is a string, so a range can be added without
  breaking old scenes.
- **Doors, walls and fences from OHM.** A historical scene asks for none of OpenStreetMap's modern extras. OHM has an
  Overpass instance and its own barrier features, which could give dated doors, garden walls and fences.
- **The modern hillshade.** The built-in OHM themes hide `ohm_landcover_hillshade`, modern land cover and terrain
  that can pass for historical ground. It could become an option per theme. It carries no credit, and what credit it
  needs, should a world turn it on, is not known.
- **The modern coastline.** OHM's styles draw the land from `osm_land`, OpenStreetMap's present-day coastline. The
  README could say so.
- **Heavy boundaries.** OHM's administrative boundary tiles are large. If they slow the window or the drawing of
  scenes, the `boundaries` detail could be left out by default.
- **The size of historical scenes.** A scene keeps its whole style in `flags.view.style`: about 267 KB for
  Historical, in the scene data Foundry sends every client when the world loads. The module's own styles could be
  kept by reference instead (the theme's key and the style's path), at the cost of a scene drawn again picking up a
  re-ported style.

## Upstream

- **Report OHM's faults.** The port fixes faults of `@openhistoricalmap/map-styles`: the power-tower icon asks for
  `power_tower-12`, which the sprites lack; Japanese Scroll asks for city icons from Woodblock's sprite;
  `statecapital_labels_z10` reads `populated_places`, which the tiles no longer have; numeric comparisons of `area`
  have no `has` guard; and the sources carry no credit. `maplibre-gl-dates` filters a full date as an instant
  (midnight at the start of the day) rather than as the whole day. Reported to
  [OpenHistoricalMap's issue tracker](https://github.com/OpenHistoricalMap/issues/issues), they could be corrected
  upstream and the port's fixes dropped.

## Maintenance

- **A schedule for re-porting.** Re-run `tools/port-ohm-styles.mjs` for new releases of
  `@openhistoricalmap/map-styles`, and re-check the layers and credits of OHM's TileJSONs, at some regular interval.
  The port guards icon names built from feature properties against the sprite (live tiles of Rome at 1900 asked for
  `-18`, `square-18` and `military-18` in Historical, `-18` and `crossing-18` in Railway); a new dynamic icon upstream
  gets the same guard only through a re-port.
- **MapLibre 6.** v6 ships only ES modules, with no bundle Foundry's `scripts` can load, and needs WebGL2: moving to
  it is a change of its own. What the walls rely on in any MapLibre upgrade is in technical.md → Development.
