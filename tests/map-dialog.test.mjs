// The map window's list of themes, as the window builds it. The window itself needs a browser (the map, the
// pins), but what it decides before it draws can be asked of it here: which themes it offers, which of them it
// disables, and which one it shows.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clearThemeCache, WORLD_FILE } from "../scripts/themes.mjs";
import { installFoundry, MODULE_ID } from "./foundry.mjs";

const LIBERTY = "https://tiles.openfreemap.org/styles/liberty";
const FIORD = "https://tiles.openfreemap.org/styles/fiord";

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
    expect(context.styles.map(theme => theme.key)).toEqual(["liberty", "bright", "positron", "dark", "fiord"]);
    expect(context.styles[0]).toMatchObject({ selected: true, disabled: false, label: "Liberty" });
    expect(context.styles.filter(theme => theme.selected)).toHaveLength(1);
    // None of them is checked: only the base of the theme the window shows is read, once
    expect(calls).toEqual([LIBERTY]);
  });

  it("still opens, without a map, when the base of the theme it shows cannot be read", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    stubFetch({ [LIBERTY]: 500 });
    const context = await openedOn("liberty");
    expect(context.styles).toHaveLength(5);
    expect(context.styles[0]).toMatchObject({ selected: true, disabled: false });
    expect(error).toHaveBeenCalled();
  });

  it("offers a theme the world brought, and chooses the one the map was left showing", async () => {
    const themes = [{ key: "sepia", label: "Sepia", base: "fiord", colours: { water: "#123456" } }];
    stubFetch({ ...worldThemes(themes), [FIORD]: basemap() });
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
    const calls = stubFetch({ ...worldThemes(themes), [FIORD]: basemap() });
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
});
