// The map window's list of themes, as the window builds it. The window itself needs a browser (the map, the
// pins), but what it decides before it draws can be asked of it here: which themes it offers, which of them it
// disables, and which one it shows.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DETAILS } from "../scripts/map-details.mjs";
import { clearThemeCache, WORLD_FILE } from "../scripts/themes.mjs";
import { installFoundry, MODULE_ID } from "./foundry.mjs";

const LIBERTY = "https://tiles.openfreemap.org/styles/liberty";
const OHM_HISTORICAL = `/modules/${MODULE_ID}/styles/ohm/historical.json`;

/** An OpenHistoricalMap style with the layers the window needs. */
function ohmBasemap() {
  return {
    version: 8,
    sources: {
      ohm: {
        type: "vector",
        tiles: ["https://vtiles.openhistoricalmap.org/maps/ohm/{z}/{x}/{y}.pbf"],
        attribution: '<a href="https://www.openhistoricalmap.org/copyright">OpenHistoricalMap</a>'
      }
    },
    layers: [
      { id: "background", type: "background" },
      { id: "buildings_flat", type: "fill", "source-layer": "buildings" }
    ]
  };
}

let MapDialog;

/** A style with the layers a theme may name. */
function basemap(over = {}) {
  return {
    version: 8,
    sources: { openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#f8f4f0" } },
      { id: "water", type: "fill", "source-layer": "water", paint: { "fill-color": "#a0c8f0" } },
      { id: "building", type: "fill", "source-layer": "building", paint: { "fill-color": "#d9d0c9" } }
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

/** The world's own themes, as the file it keeps them in: a route for that file, with what it holds. */
function worldThemes(themes) {
  game.world = { id: "w1" };
  return { [`/worlds/w1/${MODULE_ID}/${WORLD_FILE}`]: { themes } };
}

/** The window as it is when it opens, on the theme the map was last left showing. */
async function openedOn(styleKey) {
  await game.settings.set(MODULE_ID, "lastView", { styleKey, center: [-66.9, 10.5], pageZoom: 12 });
  return new MapDialog()._prepareContext();
}

beforeAll(async () => {
  installFoundry();
  ({ MapDialog } = await import("../scripts/map-dialog.mjs"));
});

beforeEach(() => clearThemeCache());

describe("the window's list of themes", () => {
  it("offers the module's own themes, the first chosen, and reads only the one it shows", async () => {
    const calls = stubFetch({ [LIBERTY]: basemap() });
    const context = await openedOn("liberty");
    expect(context.styles.map(theme => theme.key)).toEqual(["liberty", "bright", "positron", "dark", "fiord", "neon"]);
    expect(context.styles[0]).toMatchObject({ selected: true, disabled: false, label: "Liberty" });
    expect(context.styles.filter(theme => theme.selected)).toHaveLength(1);
    // None of them is checked: only the base of the theme the window shows is read, once
    expect(calls).toEqual([LIBERTY]);
  });

  it("still opens, without a map, when the base of the theme it shows cannot be read", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    stubFetch({ [LIBERTY]: 500 });
    const context = await openedOn("liberty");
    expect(context.styles).toHaveLength(6);
    expect(context.styles[0]).toMatchObject({ selected: true, disabled: false });
    expect(error).toHaveBeenCalled();
  });

  it("offers a theme the world brought, and chooses the one the map was left showing", async () => {
    const themes = [{ key: "sepia", label: "Sepia", base: "fiord", colours: { water: "#123456" } }];
    stubFetch({ ...worldThemes(themes), [LIBERTY]: basemap() });
    const context = await openedOn("sepia");
    expect(context.styles.find(theme => theme.key === "sepia")).toMatchObject({
      selected: true,
      disabled: false,
      source: "world",
      label: "Sepia"
    });
    expect(context.styles.find(theme => theme.key === "liberty").selected).toBe(false);
  });

  it("reads the world's themes file once as it opens", async () => {
    const themes = [{ key: "sepia", label: "Sepia", base: "fiord", colours: { water: "#123456" } }];
    const calls = stubFetch({ ...worldThemes(themes), [LIBERTY]: basemap() });
    await openedOn("sepia");
    expect(calls.filter(url => url.endsWith(WORLD_FILE))).toHaveLength(1);
  });

  it("checks the themes a world brings all at once, not one after another", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const themes = ["one", "two", "three"].map(key => ({ key, url: `https://example.org/${key}.json` }));
    const routes = worldThemes(themes);
    let open = 0;
    let most = 0;
    globalThis.fetch = vi.fn(async url => {
      open++;
      most = Math.max(most, open);
      await new Promise(resolve => setTimeout(resolve, 5));
      open--;
      const found = routes[url] ?? basemap();
      return { ok: true, status: 200, json: async () => structuredClone(found) };
    });
    await openedOn("liberty");
    expect(most).toBe(3);
  });

  it("groups the list under the module's modern themes and the themes a world brings", async () => {
    const themes = [
      { key: "sepia", label: "Sepia", base: "liberty", colours: { water: "#123456" } },
      { key: "ink", label: "Ink", base: "dark" }
    ];
    stubFetch({ ...worldThemes(themes), [LIBERTY]: basemap() });
    const context = await openedOn("liberty");
    expect(context.styleGroups.map(group => group.key)).toEqual(["modern", "custom"]);
    expect(context.styleGroups.map(group => group.label)).toEqual(["OMC.StyleGroups.Modern", "OMC.StyleGroups.Custom"]);
    expect(context.styleGroups[0].styles.map(theme => theme.key)).toEqual([
      "liberty",
      "bright",
      "positron",
      "dark",
      "fiord",
      "neon"
    ]);
    expect(context.styleGroups[1].styles.map(theme => theme.key)).toEqual(["sepia", "ink"]);
  });

  it("has only the modern group when the module's own themes are all there is", async () => {
    stubFetch({ [LIBERTY]: basemap() });
    expect((await openedOn("liberty")).styleGroups.map(group => group.key)).toEqual(["modern"]);
  });

  it("offers a world theme built on one of ours in both modes", async () => {
    const themes = [{ key: "sepia", label: "Sepia", base: "liberty", colours: { water: "#123456" } }];
    stubFetch({ ...worldThemes(themes), [LIBERTY]: basemap(), [OHM_HISTORICAL]: ohmBasemap() });
    await game.settings.set(MODULE_ID, "lastView", {
      styleKey: "sepia",
      center: [-66.9, 10.5],
      pageZoom: 12,
      date: "1500"
    });
    const context = await new MapDialog()._prepareContext();
    expect(context.styleGroups.map(group => group.key)).toEqual(["modern", "historical", "custom"]);
    expect(context.styles.find(theme => theme.key === "sepia")).toMatchObject({
      selected: true,
      disabled: false,
      dual: true
    });
  });

  it("lists a theme that cannot be drawn, says why, and offers one that can instead", async () => {
    stubFetch({ ...worldThemes([{ key: "broken", label: "Broken", base: "liberty" }]), [LIBERTY]: 500 });
    const context = await openedOn("broken");
    // A theme over a style that is not there is a line in the list, not a map that never loads
    const entry = context.styles.find(theme => theme.key === "broken");
    expect(entry).toMatchObject({ disabled: true, selected: false });
    expect(entry.reason).toBe("OMC.Themes.Unreachable");
    expect(context.styles.find(theme => theme.key === "liberty").selected).toBe(true);
  });

  it("falls back to a theme that can be drawn when the one the map shows is gone", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    stubFetch({});
    const context = await openedOn("gone");
    expect(context.styles.find(theme => theme.key === "liberty").selected).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("gone"));
  });

  it("offers the setting kept from before themes, and keeps it for a map that used it", async () => {
    await game.settings.set(MODULE_ID, "customStyle", "https://example.org/mine.json");
    stubFetch({ "https://example.org/mine.json": basemap() });
    const context = await openedOn("custom");
    expect(context.styles.find(theme => theme.key === "custom")).toMatchObject({
      selected: true,
      disabled: false,
      source: "legacy"
    });
  });

  it("offers the module's themes and OHM's own historical styles when a date is set", async () => {
    stubFetch({ [OHM_HISTORICAL]: ohmBasemap() });
    await game.settings.set(MODULE_ID, "lastView", {
      styleKey: "historical",
      center: [-66.9, 10.5],
      pageZoom: 12,
      date: "1500"
    });
    const context = await new MapDialog()._prepareContext();
    expect(context.styles.map(theme => theme.key)).toEqual([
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
    expect(context.styleGroups.map(group => group.key)).toEqual(["modern", "historical"]);
    expect(context.styleGroups[1].styles.map(theme => theme.key)).toEqual([
      "historical",
      "railway",
      "japanese-scroll",
      "woodblock"
    ]);
    expect(context.styles.find(theme => theme.key === "historical")).toMatchObject({
      selected: true,
      disabled: false,
      dated: true
    });
    expect(context.date).toBe("1500");
  });

  it("keeps a module theme shown when a date is given, resolving its historical look", async () => {
    const calls = stubFetch({ [OHM_HISTORICAL]: ohmBasemap() });
    await game.settings.set(MODULE_ID, "lastView", {
      styleKey: "liberty",
      center: [-66.9, 10.5],
      pageZoom: 12,
      date: "1500"
    });
    const context = await new MapDialog()._prepareContext();
    expect(context.styles.map(theme => theme.key)).toEqual([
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
    expect(context.styles.find(theme => theme.key === "liberty")).toMatchObject({
      selected: true,
      disabled: false,
      dual: true
    });
    expect(calls).toEqual([OHM_HISTORICAL]);
  });

  it("ignores a saved date that is invalid or in the future, showing the modern themes instead", async () => {
    stubFetch({ [LIBERTY]: basemap() });
    await game.settings.set(MODULE_ID, "lastView", {
      styleKey: "liberty",
      center: [-66.9, 10.5],
      pageZoom: 12,
      date: "2999"
    });
    const context = await new MapDialog()._prepareContext();
    expect(context.date).toBe("");
    expect(context.styles.map(theme => theme.key)).toEqual(["liberty", "bright", "positron", "dark", "fiord", "neon"]);
  });

  it("restores a historical scene's date and its dated theme list", async () => {
    stubFetch({ [OHM_HISTORICAL]: ohmBasemap() });
    const made = {
      id: "history",
      name: "history",
      width: 3840,
      height: 2160,
      flags: {
        [MODULE_ID]: {
          setId: null,
          bounds: { west: 0, south: 0, east: 1, north: 1 },
          view: { styleKey: "historical", center: [-66.9, 10.5], zoom: 16, date: "1492" }
        }
      }
    };
    game.scenes = Object.assign([made], { get: id => (id === "history" ? made : null) });
    MapDialog.prototype.render ??= vi.fn();
    const context = await MapDialog.open({ scene: made })._prepareContext();
    expect(context.date).toBe("1492");
    expect(context.styles.map(theme => theme.key)).toEqual([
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
    expect(context.styles.find(theme => theme.key === "historical")).toMatchObject({
      selected: true,
      disabled: false,
      dated: true
    });
  });
});

describe("the window's map details", () => {
  it("offers every detail, without those the last new map was left without", async () => {
    stubFetch({ [LIBERTY]: basemap() });
    await game.settings.set(MODULE_ID, "lastView", {
      styleKey: "liberty",
      center: [-66.9, 10.5],
      pageZoom: 12,
      details: ["poi", "nonsense"]
    });
    const context = await new MapDialog()._prepareContext();
    expect(context.details.map(detail => detail.key)).toEqual(DETAILS.map(detail => detail.key));
    expect(context.details.filter(detail => !detail.shown).map(detail => detail.key)).toEqual(["poi"]);
    expect(context.details[0].label).toBe("OMC.Details.poi");
  });

  it("shows a scene's map without the details it was made without, and all of an older scene's", async () => {
    stubFetch({ [LIBERTY]: basemap() });
    const scene = (id, view) => ({
      id,
      name: id,
      width: 3840,
      height: 2160,
      flags: { [MODULE_ID]: { setId: null, bounds: { west: 0, south: 0, east: 1, north: 1 }, view } }
    });
    const made = scene("made", { styleKey: "liberty", center: [-66.9, 10.5], zoom: 16, details: ["shields"] });
    const older = scene("older", { styleKey: "liberty", center: [-66.9, 10.5], zoom: 16 });
    game.scenes = Object.assign([made, older], { get: id => [made, older].find(s => s.id === id) });
    MapDialog.prototype.render ??= vi.fn();
    const hidden = async s => {
      const context = await MapDialog.open({ scene: s })._prepareContext();
      return context.details.filter(detail => !detail.shown).map(detail => detail.key);
    };
    expect(await hidden(made)).toEqual(["shields"]);
    expect(await hidden(older)).toEqual([]);
  });

  it("opens its panels as the GM left them, and both the first time", async () => {
    stubFetch({ [LIBERTY]: basemap() });
    expect((await openedOn("liberty")).panels).toEqual({ pins: true, details: true });
    await game.settings.set(MODULE_ID, "windowPanels", { details: false });
    expect((await openedOn("liberty")).panels).toEqual({ pins: true, details: false });
  });
});
