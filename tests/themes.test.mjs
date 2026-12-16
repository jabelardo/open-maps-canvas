import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MODULE_ID, THEMES } from "../scripts/constants.mjs";
import { OHM_PALETTES, translateColours, translateHide, translateLayers } from "../scripts/ohm-theme.mjs";
import {
  applyTheme,
  clearThemeCache,
  isColour,
  isStyleError,
  listThemes,
  themeFor,
  validateTheme,
  WORLD_FILE
} from "../scripts/themes.mjs";

const LIBERTY = "https://tiles.openfreemap.org/styles/liberty";
const OHM_HISTORICAL = `/modules/${MODULE_ID}/styles/ohm/historical.json`;
/** The ported OHM Historical style, as the module serves it: the layers the dual-mode themes are drawn on. */
const OHM_STYLE = JSON.parse(readFileSync(new URL("../styles/ohm/historical.json", import.meta.url), "utf8"));

/** An OpenHistoricalMap style with the layers the theme tests need: buildings, the hillshade and a place label. */
function ohmStyle(over = {}) {
  return {
    version: 8,
    sources: {
      ohm: {
        type: "vector",
        tiles: ["https://vtiles.openhistoricalmap.org/maps/ohm/{z}/{x}/{y}.pbf"],
        attribution: '<a href="https://www.openhistoricalmap.org/copyright">OpenHistoricalMap</a>'
      },
      ohm_landcover_hillshade: {
        type: "raster",
        tiles: ["https://static-tiles.openhistoricalmap.org/{z}/{x}/{y}.png"]
      }
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#f8f4f0" } },
      { id: "buildings_flat", type: "fill", "source-layer": "buildings", paint: { "fill-color": "#d9d0c9" } },
      { id: "ohm_landcover_hillshade", type: "raster", source: "ohm_landcover_hillshade" },
      { id: "city_labels_z11", type: "symbol", "source-layer": "place_points_centroids" }
    ],
    ...over
  };
}

/** A style with the layers a theme may name, one a palette cannot colour, and the three faults the module
 *  corrects in OpenFreeMap's styles. */
function style(over = {}) {
  return {
    version: 8,
    sprite: "https://tiles.openfreemap.org/sprites/ofm_f384/ofm",
    sources: { openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#f8f4f0" } },
      { id: "water", type: "fill", "source-layer": "water", paint: { "fill-color": "#a0c8f0" } },
      { id: "waterway", type: "line", "source-layer": "waterway", paint: { "line-color": "#a0c8f0" } },
      { id: "building", type: "fill", "source-layer": "building", paint: { "fill-color": "#d9d0c9" } },
      {
        id: "place_label_city",
        type: "symbol",
        "source-layer": "place",
        layout: { "text-field": "{name}", visibility: "visible", "icon-image": ["step", ["zoom"], "circle-11", 9, ""] },
        paint: { "text-color": "#333333", "text-halo-color": "#ffffff" }
      },
      {
        id: "poi_r1",
        type: "symbol",
        "source-layer": "poi",
        filter: [">=", ["get", "rank"], 1],
        layout: { "icon-image": "circle_11" },
        paint: { "text-color": "#666666" }
      },
      {
        id: "landcover_wood",
        type: "fill",
        "source-layer": "landcover",
        paint: { "fill-color": "rgb(32,32,32)", "fill-pattern": "wood-pattern" }
      },
      { id: "natural_earth", type: "raster", source: "ne2_shaded", paint: { "raster-opacity": 1 } }
    ],
    ...over
  };
}

/** A stand-in for fetch: a body per url, a number for a failure, 404 for a url that is not listed. */
function stubFetch(routes) {
  const calls = [];
  globalThis.fetch = vi.fn(async url => {
    calls.push(url);
    const found = routes[url];
    if (found === undefined) return { ok: false, status: 404 };
    if (typeof found === "number") return { ok: false, status: found };
    return { ok: true, status: 200, json: async () => structuredClone(found) };
  });
  return calls;
}

/** A module offering the themes given, as module.json does. */
function moduleWith(themes, id = "pack") {
  game.modules = [{ id, active: true, flags: { [MODULE_ID]: { themes } } }];
}

function layerIn(style_, id) {
  return style_.layers.find(layer => layer.id === id);
}

async function entryFor(key, themes) {
  moduleWith(themes);
  return (await listThemes()).find(theme => theme.key === key);
}

beforeEach(() => clearThemeCache());

describe("applyTheme", () => {
  it("colours a layer by its source-layer, and the background by its layer id", () => {
    const themed = applyTheme(style(), { colours: { water: "#123456", background: "#eeeeee" } });
    expect(layerIn(themed, "water").paint["fill-color"]).toBe("#123456");
    expect(layerIn(themed, "background").paint["background-color"]).toBe("#eeeeee");
    // waterway is not water: a key is a whole name, not the start of one
    expect(layerIn(themed, "waterway").paint["line-color"]).toBe("#a0c8f0");
  });

  it("gives a symbol layer its text colour, and leaves its halo to the theme's own paint", () => {
    const themed = applyTheme(style(), { colours: { place: "#101010" } });
    expect(layerIn(themed, "place_label_city").paint["text-color"]).toBe("#101010");
    expect(layerIn(themed, "place_label_city").paint["text-halo-color"]).toBe("#ffffff");
  });

  it("gives a layer named by its id that colour over its group's, whichever is written first", () => {
    for (const colours of [
      { place: "#111111", place_label_city: "#222222" },
      { place_label_city: "#222222", place: "#111111" }
    ]) {
      expect(layerIn(applyTheme(style(), { colours }), "place_label_city").paint["text-color"]).toBe("#222222");
    }
  });

  it("names layers by their ids with *: over their group's colour, and under a layer's own", () => {
    const themed = applyTheme(style(), { colours: { "place_*": "#222222", place: "#111111" } });
    expect(layerIn(themed, "place_label_city").paint["text-color"]).toBe("#222222");
    const own = applyTheme(style(), { colours: { place_label_city: "#444444", "place_*": "#222222" } });
    expect(layerIn(own, "place_label_city").paint["text-color"]).toBe("#444444");
  });

  it("reads a pattern's other characters as they are, against the whole id", () => {
    const themed = applyTheme(style(), { colours: { "place.label*": "#aaaaaa", "label*": "#bbbbbb" } });
    expect(layerIn(themed, "place_label_city").paint["text-color"]).toBe("#333333");
  });

  it("gives every name the theme's halo, and a layer with no text none", () => {
    const themed = applyTheme(style(), { halo: "rgba(0,0,0,0.7)" });
    expect(layerIn(themed, "place_label_city").paint["text-halo-color"]).toBe("rgba(0,0,0,0.7)");
    expect(layerIn(themed, "poi_r1").paint["text-halo-color"]).toBeUndefined();
  });

  it("colours a fill's outline with the fill, and drops a pattern that would be drawn over it", () => {
    const base = style();
    layerIn(base, "water").paint["fill-outline-color"] = "#0000ff";
    const themed = applyTheme(base, { colours: { water: "#123456", landcover: "#654321" } });
    expect(layerIn(themed, "water").paint["fill-outline-color"]).toBe("#123456");
    expect(layerIn(themed, "landcover_wood").paint).toEqual({ "fill-color": "#654321" });
  });

  it("leaves the number on a road's shield as it is, unless the shield is named by its id", () => {
    const base = style();
    base.layers.push({
      id: "highway-shield-non-us",
      type: "symbol",
      "source-layer": "transportation_name",
      layout: { "text-field": "{ref}" },
      paint: { "text-color": "#000000" }
    });
    const themed = applyTheme(base, { colours: { transportation_name: "#eeeeee" } });
    expect(layerIn(themed, "highway-shield-non-us").paint["text-color"]).toBe("#000000");
    const own = applyTheme(base, { colours: { "highway-shield-non-us": "#333333" } });
    expect(layerIn(own, "highway-shield-non-us").paint["text-color"]).toBe("#333333");
  });

  it("leaves a layer a palette cannot colour as it is", () => {
    const themed = applyTheme(style(), { colours: { natural_earth: "#ff0000" } });
    expect(layerIn(themed, "natural_earth").paint).toEqual({ "raster-opacity": 1 });
  });

  it("lets a theme write a layer's own paint, over the colour it was given", () => {
    const themed = applyTheme(style(), {
      colours: { water: "#123456" },
      layers: { water: { paint: { "fill-color": "#abcdef", "fill-opacity": 0.5 } } }
    });
    expect(layerIn(themed, "water").paint).toEqual({ "fill-color": "#abcdef", "fill-opacity": 0.5 });
  });

  it("takes a layer out of the drawing with hide, keeping the rest of its layout", () => {
    const themed = applyTheme(style(), { hide: ["place"] });
    const layout = layerIn(themed, "place_label_city").layout;
    expect(layout.visibility).toBe("none");
    expect(layout["text-field"]).toBe("{name}");
    expect(layout["icon-image"]).toEqual(["step", ["zoom"], "circle-11", 9, ""]);
  });

  it("hides layers named by a pattern of their ids", () => {
    const themed = applyTheme(style(), { hide: ["water*", "place_label_*"] });
    expect(layerIn(themed, "water").layout.visibility).toBe("none");
    expect(layerIn(themed, "waterway").layout.visibility).toBe("none");
    expect(layerIn(themed, "place_label_city").layout.visibility).toBe("none");
    expect(layerIn(themed, "building").layout).toBeUndefined();
  });

  it("does not change the style it is given", () => {
    const base = style();
    applyTheme(base, { colours: { water: "#123456" }, hide: ["building"] });
    expect(layerIn(base, "water").paint["fill-color"]).toBe("#a0c8f0");
    expect(layerIn(base, "building").layout).toBeUndefined();
  });
});

describe("listThemes", () => {
  it("offers the module's own themes first: OpenFreeMap's styles, with the names on them lightened", async () => {
    const themes = await listThemes();
    expect(themes.map(theme => theme.key)).toEqual([
      "liberty",
      "bright",
      "positron",
      "dark",
      "fiord",
      "neon",
      "historical",
      "railway",
      "japanese-scroll",
      "woodblock"
    ]);
    expect(themes[0]).toMatchObject({ label: "Liberty", source: "builtin", base: LIBERTY });
    expect(themes[0].colours.place).toBe("#4f4f4f");
    expect(themes.find(theme => theme.key === "historical")).toMatchObject({
      label: "Historical",
      source: "builtin",
      dated: true,
      base: "styles/ohm/historical.json",
      hide: ["ohm_landcover_hillshade"]
    });
  });

  it("reads the themes of an active module, a url inside it from the module", async () => {
    moduleWith([
      { key: "parchment", label: "Parchment", base: "liberty", colours: { water: "#a9c4cc" } },
      { key: "own", url: "styles/own.json" },
      { key: "away", url: "https://example.org/style.json" }
    ]);
    const themes = await listThemes();
    expect(themes.find(t => t.key === "parchment")).toMatchObject({
      source: "module",
      module: "pack",
      base: "liberty",
      colours: { water: "#a9c4cc" }
    });
    expect(themes.find(t => t.key === "own").url).toBe("/modules/pack/styles/own.json");
    expect(themes.find(t => t.key === "away").url).toBe("https://example.org/style.json");
  });

  it("leaves out the themes of a module that is not active", async () => {
    game.modules = [
      { id: "pack", active: false, flags: { [MODULE_ID]: { themes: [{ key: "parchment", base: "liberty" }] } } }
    ];
    expect((await listThemes()).some(theme => theme.key === "parchment")).toBe(false);
  });

  it("reads the world's own themes", async () => {
    game.world = { id: "w1" };
    stubFetch({
      [`/worlds/w1/${MODULE_ID}/${WORLD_FILE}`]: {
        themes: [{ key: "sepia", label: "Sepia", base: "fiord", colours: { landcover: "#e8dcc0" } }]
      }
    });
    const themes = await listThemes();
    expect(themes.find(theme => theme.key === "sepia")).toMatchObject({ source: "world", label: "Sepia" });
  });

  it("has none when the world has no themes file", async () => {
    game.world = { id: "w1" };
    const calls = stubFetch({});
    const themes = await listThemes();
    expect(calls).toContain(`/worlds/w1/${MODULE_ID}/${WORLD_FILE}`);
    expect(themes.some(theme => theme.source === "world")).toBe(false);
  });

  it("has none when the world's themes file cannot be read", async () => {
    game.world = { id: "w1" };
    stubFetch({ [`/worlds/w1/${MODULE_ID}/${WORLD_FILE}`]: 500 });
    expect((await listThemes()).length).toBe(Object.keys(THEMES).length);
  });

  it("keeps the first theme to claim a key", async () => {
    moduleWith([{ key: "liberty", url: "https://example.org/other.json" }]);
    const themes = await listThemes();
    expect(themes.filter(theme => theme.key === "liberty")).toHaveLength(1);
    expect(themes.find(theme => theme.key === "liberty").base).toBe(LIBERTY);
  });

  it("leaves out a theme with no key, or a key that is not a slug", async () => {
    moduleWith([{ url: "https://example.org/a.json" }, { key: "Not A Slug", url: "https://example.org/b.json" }]);
    const themes = await listThemes();
    expect(themes.filter(theme => theme.source === "module")).toEqual([]);
  });

  it("leaves out a theme that is neither a url nor a base, or whose base is no style of this module", async () => {
    moduleWith([{ key: "nothing" }, { key: "nowhere", base: "streets" }, { key: "empty", url: "  " }]);
    expect((await listThemes()).filter(theme => theme.source === "module")).toEqual([]);
  });

  it("keeps the key custom for the setting from before themes", async () => {
    moduleWith([{ key: "custom", url: "https://example.org/mine.json" }]);
    expect((await listThemes()).some(theme => theme.key === "custom")).toBe(false);
  });

  it("offers the setting from before themes as the entry custom", async () => {
    await game.settings.set(MODULE_ID, "customStyle", "https://example.org/mine.json");
    const themes = await listThemes();
    expect(themes.at(-1)).toMatchObject({ key: "custom", source: "legacy", url: "https://example.org/mine.json" });
  });
});

describe("themeFor", () => {
  it("gives the url of a theme that is a url", async () => {
    moduleWith([{ key: "away", url: "https://example.org/style.json" }]);
    expect(await themeFor("away")).toMatchObject({ key: "away", style: "https://example.org/style.json" });
  });

  it("gives one of the module's own themes: the style read, corrected, and its names lightened", async () => {
    stubFetch({ [LIBERTY]: style() });
    const theme = await themeFor("liberty");
    expect(theme.style.version).toBe(8);
    // Ours, over the base's own #333333
    expect(layerIn(theme.style, "place_label_city").paint["text-color"]).toBe("#4f4f4f");
    // The dot the sprite spells with an underscore, and the pattern it has not got
    expect(layerIn(theme.style, "place_label_city").layout["icon-image"]).toEqual([
      "step",
      ["zoom"],
      "circle_11",
      9,
      ""
    ]);
    expect(layerIn(theme.style, "landcover_wood").paint["fill-pattern"]).toBeUndefined();
    expect(layerIn(theme.style, "landcover_wood").paint["fill-color"]).toBe("rgb(32,32,32)");
    // A feature without the attribute checked for first, rather than throwing for every one of them
    expect(layerIn(theme.style, "poi_r1").filter).toEqual(["all", ["has", "rank"], [">=", ["get", "rank"], 1]]);
  });

  it("lays a theme built on one of ours over it, so the base keeps its look", async () => {
    moduleWith([{ key: "sepia", base: "liberty", colours: { water: "#a9c4cc" } }]);
    stubFetch({ [LIBERTY]: style() });
    const theme = await themeFor("sepia");
    expect(layerIn(theme.style, "water").paint["fill-color"]).toBe("#a9c4cc");
    expect(layerIn(theme.style, "place_label_city").paint["text-color"]).toBe("#4f4f4f");
  });

  it("lays a theme over one of ours whole: its group's colour wins over one ours gave a single layer", async () => {
    const ours = THEMES.liberty.colours;
    THEMES.liberty.colours = { ...ours, place_label_city: "#010101" };
    try {
      moduleWith([{ key: "chalk", base: "liberty", colours: { place: "#fefefe" } }]);
      stubFetch({ [LIBERTY]: style() });
      expect(layerIn((await themeFor("chalk")).style, "place_label_city").paint["text-color"]).toBe("#fefefe");
      clearThemeCache();
      expect(layerIn((await themeFor("liberty")).style, "place_label_city").paint["text-color"]).toBe("#010101");
    } finally {
      THEMES.liberty.colours = ours;
    }
  });

  it("draws Positron, Dark, Fiord and Neon on Liberty's layers, so they show all it shows", async () => {
    stubFetch({ [LIBERTY]: style() });
    for (const key of ["positron", "dark", "fiord", "neon"]) {
      expect((await listThemes()).find(theme => theme.key === key).base).toBe(LIBERTY);
      expect((await themeFor(key)).style.layers.map(layer => layer.id)).toEqual(style().layers.map(layer => layer.id));
    }
  });

  it("keeps the halo of the one of ours a theme is built on, unless the theme has its own", async () => {
    moduleWith([
      { key: "ink", base: "dark" },
      { key: "ember", base: "dark", halo: "#200000" }
    ]);
    stubFetch({ [LIBERTY]: style() });
    expect(layerIn((await themeFor("ink")).style, "place_label_city").paint["text-halo-color"]).toBe(THEMES.dark.halo);
    expect(layerIn((await themeFor("ember")).style, "place_label_city").paint["text-halo-color"]).toBe("#200000");
  });

  it("gives a style made of the base and the palette", async () => {
    moduleWith([{ key: "parchment", base: "liberty", colours: { water: "#a9c4cc" } }]);
    stubFetch({ [LIBERTY]: style() });
    const theme = await themeFor("parchment");
    expect(theme.style.version).toBe(8);
    expect(layerIn(theme.style, "water").paint["fill-color"]).toBe("#a9c4cc");
    expect(layerIn(theme.style, "building").paint["fill-color"]).toBe("#d9d0c9");
  });

  it("is null for a key no theme claims", async () => {
    expect(await themeFor("nothing")).toBeNull();
  });

  it("says whether the theme draws buildings, for a palette and for a style of its own", async () => {
    moduleWith([
      { key: "bare", base: "liberty", hide: ["building"] },
      { key: "away", url: "https://example.org/plain.json" }
    ]);
    stubFetch({ [LIBERTY]: style(), "https://example.org/plain.json": style({ layers: [style().layers[0]] }) });
    expect((await themeFor("liberty")).buildings).toBe(true);
    expect((await themeFor("bare")).buildings).toBe(false);
    expect((await themeFor("away")).buildings).toBe(false);
  });

  it("leaves it to the map whether a style of its own that cannot be read draws buildings", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    moduleWith([{ key: "away", url: "https://example.org/gone.json" }]);
    stubFetch({});
    expect(await themeFor("away")).toMatchObject({ style: "https://example.org/gone.json", buildings: true });
  });

  it("gives the credit a theme adds, a style of its own as much as a palette", async () => {
    moduleWith([
      { key: "away", url: "https://example.org/style.json", attribution: "© Some Provider" },
      { key: "tinted", base: "liberty", attribution: "Palette © Someone" }
    ]);
    stubFetch({ [LIBERTY]: style(), "https://example.org/style.json": style() });
    expect((await themeFor("away")).attribution).toBe("© Some Provider");
    expect((await themeFor("tinted")).attribution).toBe("Palette © Someone");
    expect((await themeFor("liberty")).attribution).toBeNull();
  });

  it("reads no list again when it is given the one just read", async () => {
    game.world = { id: "w1" };
    const calls = stubFetch({ [LIBERTY]: style() });
    const themes = await listThemes();
    calls.length = 0;
    await themeFor("liberty", themes);
    expect(calls).toEqual([LIBERTY]);
  });

  it("resolves a ported OHM theme from the module's own path, dated, with its hillshade hidden", async () => {
    const calls = stubFetch({ [OHM_HISTORICAL]: ohmStyle() });
    const theme = await themeFor("historical");
    expect(calls).toEqual([OHM_HISTORICAL]);
    expect(theme).toMatchObject({ key: "historical", dated: true, buildings: true });
    expect(layerIn(theme.style, "ohm_landcover_hillshade").layout).toEqual({ visibility: "none" });
    expect(layerIn(theme.style, "buildings_flat")).toBeTruthy();
  });

  it("lets a world theme be built on an OHM theme, inheriting its path, date behaviour and hide", async () => {
    moduleWith([{ key: "map-1500", base: "historical", colours: { background: "#ffffff" } }]);
    stubFetch({ [OHM_HISTORICAL]: ohmStyle() });
    const entry = (await listThemes()).find(theme => theme.key === "map-1500");
    expect(entry).toMatchObject({ base: "historical", dated: true });
    const theme = await themeFor("map-1500");
    expect(theme).toMatchObject({ dated: true, buildings: true });
    expect(layerIn(theme.style, "background").paint["background-color"]).toBe("#ffffff");
    expect(layerIn(theme.style, "ohm_landcover_hillshade").layout).toEqual({ visibility: "none" });
  });

  it("tells a URL theme that is OHM by the style it reads", async () => {
    moduleWith([{ key: "away-ohm", url: "https://example.org/ohm.json" }]);
    stubFetch({ "https://example.org/ohm.json": ohmStyle() });
    const entry = (await listThemes()).find(theme => theme.key === "away-ohm");
    expect(await validateTheme(entry)).toEqual({ ok: true, buildings: true, dated: true });
    expect(await themeFor("away-ohm")).toMatchObject({
      style: "https://example.org/ohm.json",
      dated: true,
      buildings: true
    });
  });
});

describe("the module's themes on historical maps", () => {
  it("draws all six over OHM's Historical style when a date is set, keeping their key and hillshade hidden", async () => {
    const calls = stubFetch({ [OHM_HISTORICAL]: OHM_STYLE });
    for (const key of ["liberty", "bright", "positron", "dark", "fiord", "neon"]) {
      const theme = await themeFor(key, null, { dated: true });
      expect(theme, key).toMatchObject({ key, dated: true, buildings: true });
      expect(theme.style.sources.ohm, key).toBeTruthy();
      expect(layerIn(theme.style, "ohm_landcover_hillshade").layout, key).toEqual({ visibility: "none" });
    }
    // One base style read, not one per theme
    expect(calls).toEqual([OHM_HISTORICAL]);
  });

  it("puts each theme's palette on the OHM layers that stand for the modern ones", async () => {
    stubFetch({ [OHM_HISTORICAL]: OHM_STYLE });

    const liberty = (await themeFor("liberty", null, { dated: true })).style;
    expect(layerIn(liberty, "background").paint["background-color"]).toBe("#f8f4f0");
    expect(layerIn(liberty, "land").paint["fill-color"]).toBe("#f8f4f0");
    expect(layerIn(liberty, "water_areas").paint["fill-color"]).toBe("#9ebdff");
    expect(layerIn(liberty, "water_lines_river").paint["line-color"]).toBe("#a0c8f0");
    expect(layerIn(liberty, "landuse_areas_earth").paint["fill-color"]).toBe("#ece4d8");
    expect(layerIn(liberty, "landuse_areas_z12_park_outlines").paint["line-color"]).toBe("#d8e8c8");
    expect(layerIn(liberty, "landuse_areas_landcover_short").paint["fill-color"]).toBe("#dce9cb");
    expect(layerIn(liberty, "buildings_flat").paint["fill-color"]).toBe("#dedad5");
    expect(layerIn(liberty, "aero_aerodrome_area").paint["fill-color"]).toBe("#e5e4e0");
    expect(layerIn(liberty, "state_lines_admin_4").paint["line-color"]).toBe("#9a9a9a");
    expect(layerIn(liberty, "roads_primary").paint["line-color"]).toBe("#ffeeaa");
    expect(layerIn(liberty, "roads_primary-case").paint["line-color"]).toBe("#e9ac77");
    expect(layerIn(liberty, "roads_rail").paint["line-color"]).toBe("#bbbbbb");
    expect(layerIn(liberty, "city_labels_z11").paint["text-color"]).toBe("#4f4f4f");
    expect(layerIn(liberty, "road_labels_z14").paint["text-color"]).toBe("#7a7a7a");
    expect(layerIn(liberty, "water_areas_labels_z12").paint["text-color"]).toBe("#5d759e");
    expect(layerIn(liberty, "water_lines_labels").paint["text-color"]).toBe("#74aee9");
    expect(layerIn(liberty, "points_of_interest_shop").paint["text-color"]).toBe("#6f6f6f");
    expect(layerIn(liberty, "transport_points_labels_airports").paint["text-color"]).toBe("#7a7a7a");

    const bright = (await themeFor("bright", null, { dated: true })).style;
    expect(layerIn(bright, "background").paint["background-color"]).toBe("#f8f4f0");
    expect(layerIn(bright, "water_areas").paint["fill-color"]).toBe("#aecfe2");
    expect(layerIn(bright, "buildings_flat").paint["fill-color"]).toBe("#f2eae2");
    expect(layerIn(bright, "roads_footway").paint["line-color"]).toBe("#ccbbaa");

    const dark = (await themeFor("dark", null, { dated: true })).style;
    expect(layerIn(dark, "background").paint["background-color"]).toBe("#2a2b2f");
    expect(layerIn(dark, "land").paint["fill-color"]).toBe("#2a2b2f");
    expect(layerIn(dark, "water_areas").paint["fill-color"]).toBe("#1b1e26");
    expect(layerIn(dark, "water_lines_river").paint["line-color"]).toBe("#1b1e26");
    expect(layerIn(dark, "landuse_areas_earth").paint["fill-color"]).toBe("#2e2f34");
    expect(layerIn(dark, "landuse_areas_z12_park_outlines").paint["line-color"]).toBe("#2f3a30");
    expect(layerIn(dark, "landuse_areas_landcover_short").paint["fill-color"]).toBe("#2d362e");
    expect(layerIn(dark, "buildings_flat").paint["fill-color"]).toBe("#3b3c42");
    expect(layerIn(dark, "aero_aerodrome_area").paint["fill-color"]).toBe("#36373d");
    expect(layerIn(dark, "state_lines_admin_4").paint["line-color"]).toBe("#5a5b63");
    expect(layerIn(dark, "roads_primary").paint["line-color"]).toBe("#55565d");
    expect(layerIn(dark, "roads_primary-case").paint["line-color"]).toBe("#3a3b40");
    expect(layerIn(dark, "roads_rail").paint["line-color"]).toBe("#4f5056");
    expect(layerIn(dark, "city_labels_z11").paint["text-color"]).toBe("#f2f2f2");
    expect(layerIn(dark, "road_labels_z14").paint["text-color"]).toBe("#e6e6e6");
    expect(layerIn(dark, "water_areas_labels_z12").paint["text-color"]).toBe("#cddcf0");
    expect(layerIn(dark, "points_of_interest_shop").paint["text-color"]).toBe("#d8d8d8");
    expect(layerIn(dark, "city_labels_z11").paint["text-halo-color"]).toBe("rgba(0,0,0,0.7)");

    const positron = (await themeFor("positron", null, { dated: true })).style;
    expect(layerIn(positron, "background").paint["background-color"]).toBe("#f2f3f0");
    expect(layerIn(positron, "water_areas").paint["fill-color"]).toBe("#c2c8ca");
    expect(layerIn(positron, "buildings_flat").paint["fill-color"]).toBe("#dcdcd7");

    const fiord = (await themeFor("fiord", null, { dated: true })).style;
    expect(layerIn(fiord, "background").paint["background-color"]).toBe("#45516e");
    expect(layerIn(fiord, "water_areas").paint["fill-color"]).toBe("#38435c");
    expect(layerIn(fiord, "buildings_flat").paint["fill-color"]).toBe("#3a4660");
    expect(layerIn(fiord, "city_labels_z11").paint["text-halo-color"]).toBe("hsla(228,60%,21%,0.7)");

    const neon = (await themeFor("neon", null, { dated: true })).style;
    expect(layerIn(neon, "background").paint["background-color"]).toBe("#050308");
    expect(layerIn(neon, "water_areas").paint["fill-color"]).toBe("#24105c");
    expect(layerIn(neon, "water_lines_river").paint["line-color"]).toBe("#6a2bd9");
    expect(layerIn(neon, "buildings_flat").paint["fill-color"]).toBe("#1e1030");
    expect(layerIn(neon, "roads_motorway").paint["line-color"]).toBe("#ff2bd6");
    expect(layerIn(neon, "roads_primary").paint["line-color"]).toBe("#ff3aa8");
    expect(layerIn(neon, "roads_primary-case").paint["line-color"]).toBe("rgba(255, 40, 200, 0.45)");
    expect(layerIn(neon, "pedestrian_area").paint["fill-color"]).toBe("#1c0f2e");
    expect(layerIn(neon, "roads_rail").paint["line-color"]).toBe("#8a3cff");
    expect(layerIn(neon, "city_labels_z11").paint["text-color"]).toBe("#ff6ee0");
  });

  it("layers a world theme's own palette, halo, layer paint and hide over its base's historical look", async () => {
    const background = ["interpolate", ["linear"], ["zoom"], 10, "#3a0b0b", 12, "#170f0f"];
    moduleWith([
      {
        key: "crimson",
        base: "dark",
        colours: { water: "#8a1c1c", waterway: "#8a1c1c", "*_casing": "#4a2222", label_city: "#ff5a4e" },
        halo: "rgba(23, 15, 15, 0.8)",
        layers: { background: { paint: { "background-color": background } } },
        hide: ["boundary", "road_one_way_arrow", "road_one_way_arrow_opposite"]
      }
    ]);
    stubFetch({ [OHM_HISTORICAL]: OHM_STYLE });
    const entry = (await listThemes()).find(theme => theme.key === "crimson");
    expect(entry).toMatchObject({ base: "dark", dual: true });
    const theme = await themeFor("crimson", null, { dated: true });
    expect(theme).toMatchObject({ key: "crimson", dated: true, buildings: true });
    // Its base's historical colours remain where the theme does not override them
    expect(layerIn(theme.style, "buildings_flat").paint["fill-color"]).toBe(THEMES.dark.colours.building);
    expect(layerIn(theme.style, "roads_rail").paint["line-color"]).toBe(THEMES.dark.colours["*_rail*"]);
    // Its own colours, halo, background paint (also on the land fill) and hides are translated
    expect(layerIn(theme.style, "water_areas").paint["fill-color"]).toBe("#8a1c1c");
    expect(layerIn(theme.style, "water_lines_river").paint["line-color"]).toBe("#8a1c1c");
    expect(layerIn(theme.style, "roads_primary-case").paint["line-color"]).toBe("#4a2222");
    expect(layerIn(theme.style, "city_labels_z11").paint["text-color"]).toBe("#ff5a4e");
    expect(layerIn(theme.style, "city_labels_z11").paint["text-halo-color"]).toBe("rgba(23, 15, 15, 0.8)");
    expect(layerIn(theme.style, "background").paint["background-color"]).toEqual(background);
    expect(layerIn(theme.style, "land").paint["fill-color"]).toEqual(background);
    expect(layerIn(theme.style, "state_lines_admin_4").layout.visibility).toBe("none");
    expect(layerIn(theme.style, "ohm_landcover_hillshade").layout.visibility).toBe("none");
  });

  it("leaves its base's own colours alone where a world theme colours only one group", async () => {
    moduleWith([{ key: "dusk", base: "dark", colours: { landuse: "#111111" } }]);
    stubFetch({ [OHM_HISTORICAL]: OHM_STYLE });
    const style = (await themeFor("dusk", null, { dated: true })).style;
    // Parks and woodland are still the base's, as they are on the modern style
    expect(layerIn(style, "landuse_areas_z12_park_outlines").paint["line-color"]).toBe(
      OHM_PALETTES.dark.landuse_areas_z12_park_outlines
    );
    expect(layerIn(style, "landuse_areas_landcover_short").paint["fill-color"]).toBe(
      OHM_PALETTES.dark.landuse_areas_landcover_short
    );
    expect(layerIn(style, "landuse_areas_earth").paint["fill-color"]).toBe("#111111");
  });

  it("translates palettes, hides and layer overrides to OHM selectors", () => {
    expect(translateColours({ water: "#111111", landuse_pitch: "#222222", "*_rail*": "#333333" })).toEqual({
      water_areas: "#111111",
      "roads_rail*": "#333333",
      "roads_subway*": "#333333"
    });
    expect(translateHide(["aeroway", "road_one_way_arrow"])).toEqual(["ohm_landcover_hillshade", "aero*", "airports"]);
    expect(translateLayers({ natural_earth: { paint: { "raster-opacity": 0.5 } } })).toEqual({});
    expect(translateLayers({ background: { paint: { "background-opacity": 0.5 } } })).toEqual({
      background: { paint: { "background-opacity": 0.5 } },
      land: { paint: { "fill-opacity": 0.5 } }
    });
    expect(Object.keys(OHM_PALETTES)).toEqual(["liberty", "bright", "positron", "dark", "fiord", "neon"]);
  });
});

describe("examples/themes.json", () => {
  const example = JSON.parse(readFileSync(new URL("../examples/themes.json", import.meta.url), "utf8"));

  it("is read as a world's own file, with nothing in it left out", async () => {
    game.world = { id: "w1" };
    stubFetch({ [`/worlds/w1/${MODULE_ID}/${WORLD_FILE}`]: example });
    const warn = vi.spyOn(console, "warn");
    const themes = (await listThemes()).filter(theme => theme.source === "world");
    expect(warn).not.toHaveBeenCalled();
    expect(themes.map(theme => theme.key)).toEqual(["sepia", "crimson", "carto-positron"]);
    for (const written of example.themes) {
      const { key, label, ...rest } = written;
      expect(themes.find(theme => theme.key === key)).toMatchObject({ label, ...rest });
    }
  });

  it("is the Crimson the technical reference walks through", () => {
    const readme = readFileSync(new URL("../docs/technical.md", import.meta.url), "utf8");
    const block = readme.match(/```json\n(\{\n {2}"key": "crimson"[\s\S]*?\n\})\n```/);
    expect(JSON.parse(block[1])).toEqual(example.themes.find(theme => theme.key === "crimson"));
  });

  it("draws the same Crimson on OHM's historical layers when a date is set", async () => {
    game.world = { id: "w1" };
    stubFetch({
      [`/worlds/w1/${MODULE_ID}/${WORLD_FILE}`]: example,
      [LIBERTY]: style(),
      [OHM_HISTORICAL]: OHM_STYLE
    });
    const themes = await listThemes();
    const crimson = example.themes.find(theme => theme.key === "crimson");
    const modern = await themeFor("crimson", themes);
    expect(modern).toMatchObject({ dated: false });
    expect(layerIn(modern.style, "water").paint["fill-color"]).toBe("#8a1c1c");
    const dated = await themeFor("crimson", themes, { dated: true });
    expect(dated).toMatchObject({ dated: true, buildings: true });
    expect(layerIn(dated.style, "water_areas").paint["fill-color"]).toBe("#8a1c1c");
    expect(layerIn(dated.style, "water_lines_river").paint["line-color"]).toBe("#8a1c1c");
    expect(layerIn(dated.style, "landuse_areas_earth").paint["fill-color"]).toBe("#170f0f");
    expect(layerIn(dated.style, "landuse_areas_z12_park_outlines").paint["line-color"]).toBe("#4a1212");
    expect(layerIn(dated.style, "landuse_areas_landcover_short").paint["fill-color"]).toBe("#3a0b0b");
    expect(layerIn(dated.style, "buildings_flat").paint["fill-color"]).toBe("#2a1d1d");
    expect(layerIn(dated.style, "aero_aerodrome_area").paint["fill-color"]).toBe("#3a1c1c");
    expect(layerIn(dated.style, "roads_primary").paint["line-color"]).toBe("#6a3030");
    expect(layerIn(dated.style, "roads_primary-case").paint["line-color"]).toBe("#4a2222");
    expect(layerIn(dated.style, "roads_rail").paint["line-color"]).toBe("#5a2a2a");
    expect(layerIn(dated.style, "city_labels_z11").paint["text-color"]).toBe("#ff5a4e");
    expect(layerIn(dated.style, "road_labels_z14").paint["text-color"]).toBe("#ecd6d6");
    expect(layerIn(dated.style, "points_of_interest_shop").paint["text-color"]).toBe("#e0c4c4");
    expect(layerIn(dated.style, "water_areas_labels_z12").paint["text-color"]).toBe("#ffc8c0");
    expect(layerIn(dated.style, "water_lines_labels").paint["text-color"]).toBe("#ffc8c0");
    expect(layerIn(dated.style, "city_labels_z11").paint["text-halo-color"]).toBe("rgba(23, 15, 15, 0.8)");
    expect(layerIn(dated.style, "state_lines_admin_4").layout.visibility).toBe("none");
    expect(layerIn(dated.style, "ohm_landcover_hillshade").layout.visibility).toBe("none");
    expect(layerIn(dated.style, "background").paint["background-color"]).toEqual(
      crimson.layers.background.paint["background-color"]
    );
    expect(layerIn(dated.style, "land").paint["fill-color"]).toEqual(
      crimson.layers.background.paint["background-color"]
    );
  });
});

describe("a theme as a file writes it", () => {
  it("knows a colour MapLibre can read from one it cannot", () => {
    for (const colour of ["#123", "#a1b2c3", "#a1b2c3cc", "rgb(1, 2, 3)", "rgba(1,2,3,0.5)", "hsl(120deg 50% 50%)"])
      expect(isColour(colour), colour).toBe(true);
    for (const colour of ["#12345", "#ggg", "blue-ish", "rgb(1, 2, 3", "", 12, null])
      expect(isColour(colour)).toBe(false);
  });

  it("leaves out a colour that is not one, and keeps the rest of the theme", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const entry = await entryFor("sepia", [
      { key: "sepia", base: "liberty", colours: { water: "#12345", park: "#dfe0c8" } }
    ]);
    expect(entry.colours).toEqual({ park: "#dfe0c8" });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('water: "#12345" is not a colour'));
  });

  it("leaves out a layer whose paint or layout MapLibre could not take, and keeps the others", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const entry = await entryFor("sepia", [
      {
        key: "sepia",
        base: "liberty",
        layers: {
          water: { paint: { "fill-opacity": "0.8" } },
          park: { paint: { "fill-color": "#dfe0c8", "fill-opacity": 0.5 } },
          building: { layout: { visibility: "hidden" } },
          road: "red",
          rail: { filter: ["==", 1, 1] }
        }
      }
    ]);
    expect(entry.layers).toEqual({ park: { paint: { "fill-color": "#dfe0c8", "fill-opacity": 0.5 } } });
    const said = warn.mock.calls.map(call => call[0]).join("\n");
    expect(said).toContain('layer water left out: paint.fill-opacity "0.8"');
    expect(said).toContain("layer building left out");
    expect(said).toContain("layer road left out");
    expect(said).toContain("layer rail left out");
  });

  it("keeps a halo that is a colour, and leaves out one that is not", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    moduleWith([
      { key: "ink", base: "dark", halo: " rgba(0,0,0,0.5) " },
      { key: "smudge", base: "dark", halo: "grey-ish", colours: { water: "#123456" } }
    ]);
    const themes = await listThemes();
    expect(themes.find(theme => theme.key === "ink").halo).toBe("rgba(0,0,0,0.5)");
    const smudge = themes.find(theme => theme.key === "smudge");
    expect(smudge.colours).toEqual({ water: "#123456" });
    expect(smudge.halo).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('smudge: halo: "grey-ish" is not a colour'));
  });

  it("passes an expression on as it is: only MapLibre can read one", async () => {
    const opacity = ["interpolate", ["linear"], ["zoom"], 10, 0, 14, 1];
    const entry = await entryFor("sepia", [
      { key: "sepia", base: "liberty", layers: { water: { paint: { "fill-opacity": opacity } } } }
    ]);
    expect(entry.layers.water.paint["fill-opacity"]).toEqual(opacity);
  });
});

describe("isStyleError", () => {
  it("is MapLibre refusing a style, which names where the fault is", () => {
    expect(isStyleError(new Error("layers[3].paint.fill-opacity: number expected, string found"))).toBe(true);
    expect(isStyleError(new Error('sources.openmaptiles: source type "vectr" is not supported'))).toBe(true);
  });

  it("is not a tile or an image that could not be loaded", () => {
    expect(isStyleError(new Error("AJAXError: Not Found (404): https://tiles.example.org/1/2/3.pbf"))).toBe(false);
    expect(isStyleError(new Error("Failed to fetch"))).toBe(false);
    expect(isStyleError(undefined)).toBe(false);
  });
});

describe("validateTheme", () => {
  it("reads a base style once, for every theme built on it", async () => {
    moduleWith([
      { key: "one", base: "liberty", colours: { water: "#111111" } },
      { key: "two", base: "liberty", colours: { water: "#222222" } }
    ]);
    const calls = stubFetch({ [LIBERTY]: style() });
    const themes = await listThemes();
    expect(await validateTheme(themes.find(t => t.key === "one"))).toEqual({
      ok: true,
      buildings: true,
      dated: false
    });
    expect(await validateTheme(themes.find(t => t.key === "two"))).toEqual({
      ok: true,
      buildings: true,
      dated: false
    });
    expect(calls.filter(url => url === LIBERTY)).toHaveLength(1);
  });

  it("is no style when the file is not a MapLibre style", async () => {
    stubFetch({ "https://example.org/old.json": { version: 7, sources: {}, layers: [] } });
    const entry = await entryFor("old", [{ key: "old", url: "https://example.org/old.json" }]);
    expect(await validateTheme(entry)).toEqual({ ok: false, reason: "Themes.NotAStyle" });
  });

  it("does not ask again for a style that could not be read, for a while, then asks again", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const calls = stubFetch({ "https://example.org/gone.json": 500 });
    const entry = await entryFor("gone", [{ key: "gone", url: "https://example.org/gone.json" }]);
    await validateTheme(entry);
    await validateTheme(entry);
    expect(calls.filter(url => url.endsWith("gone.json"))).toHaveLength(1);
    now.mockReturnValue(1_000_000 + 6 * 60 * 1000);
    await validateTheme(entry);
    expect(calls.filter(url => url.endsWith("gone.json"))).toHaveLength(2);
  });

  it("gives up on a style that does not answer, rather than holding the window", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const signals = [];
    globalThis.fetch = vi.fn(async (_url, options) => {
      signals.push(options?.signal);
      return { ok: false, status: 500 };
    });
    const entry = await entryFor("slow", [{ key: "slow", url: "https://example.org/slow.json" }]);
    await validateTheme(entry);
    expect(signals.at(-1)).toBeInstanceOf(AbortSignal);
  });

  it("cannot be read when the style is not there", async () => {
    stubFetch({ "https://example.org/gone.json": 500 });
    const entry = await entryFor("gone", [{ key: "gone", url: "https://example.org/gone.json" }]);
    expect(await validateTheme(entry)).toEqual({ ok: false, reason: "Themes.Unreachable" });
  });

  it("says why in one line, naming the style, rather than a stack for an expected thing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    stubFetch({ "https://example.org/gone.json": 404 });
    const entry = await entryFor("gone", [{ key: "gone", url: "https://example.org/gone.json" }]);
    await validateTheme(entry);
    expect(warn).toHaveBeenCalledWith("open-maps-canvas | themes: gone: https://example.org/gone.json: 404");
    expect(warn.mock.calls[0]).toHaveLength(1);
  });

  it("knows whether a style draws buildings, which its scenes need for walls", async () => {
    stubFetch({ "https://example.org/plain.json": style({ layers: [style().layers[0]] }) });
    const entry = await entryFor("plain", [{ key: "plain", url: "https://example.org/plain.json" }]);
    expect(await validateTheme(entry)).toEqual({ ok: true, buildings: false, dated: false });
  });

  it("says which names of a theme no layer has, a pattern that matches no id among them", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const entry = await entryFor("sepia", [
      { key: "sepia", base: "liberty", colours: { "place_*": "#111111", "road_*": "#222222", parks: "#333333" } }
    ]);
    stubFetch({ [LIBERTY]: style() });
    expect((await validateTheme(entry)).ok).toBe(true);
    const said = warn.mock.calls.map(call => call[0]).join("\n");
    expect(said).toContain("sepia: no layer road_*");
    expect(said).toContain("sepia: no layer parks");
    expect(said).not.toContain("place_*");
  });

  it("has no buildings when the theme hides them", async () => {
    stubFetch({ [LIBERTY]: style() });
    const entry = await entryFor("bare", [{ key: "bare", base: "liberty", hide: ["building"] }]);
    expect(await validateTheme(entry)).toEqual({ ok: true, buildings: false, dated: false });
  });
});
