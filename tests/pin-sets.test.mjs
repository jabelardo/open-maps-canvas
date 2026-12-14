import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { contains } from "../scripts/geo.mjs";
import * as sets from "../scripts/pin-sets.mjs";
import { MODULE_ID, pin } from "./foundry.mjs";

const readJson = path => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

beforeEach(() => {
  sets.registerPinSetSetting();
});

describe("slugify", () => {
  it("drops accents and anything that is not a letter or a digit", () => {
    expect(sets.slugify("La plaza Bolívar (centro)")).toBe("la-plaza-bolivar-centro");
  });

  it("never gives an empty id", () => {
    expect(sets.slugify("¡¿!")).toBe("set");
  });
});

describe("normalizePin", () => {
  it("fills in the missing fields", () => {
    const p = sets.normalizePin({ id: "a", lat: 10, lng: -66 });
    expect(p).toMatchObject({
      label: "",
      type: "generic",
      note: "",
      secret: "",
      visible: false,
      journalUuid: null,
      sceneUuid: null
    });
  });

  it("reads coordinates written as text and a name instead of a label", () => {
    const p = sets.normalizePin({ id: "a", lat: "10.5", lng: "-66.9", name: "Chacao" });
    expect(p.lat).toBe(10.5);
    expect(p.lng).toBe(-66.9);
    expect(p.label).toBe("Chacao");
  });

  it("turns an unknown type into the generic one", () => {
    expect(sets.normalizePin({ id: "a", lat: 1, lng: 1, type: "castle" }).type).toBe("generic");
  });

  it("keeps the fields it does not know, for the export", () => {
    expect(sets.normalizePin({ id: "a", lat: 1, lng: 1, nameDisplay: "always" }).nameDisplay).toBe("always");
  });

  it("gives a pin without an id a new one", () => {
    expect(sets.normalizePin({ lat: 1, lng: 1 }).id).toMatch(/\w+/);
  });

  it("refuses a pin without coordinates", () => {
    expect(sets.normalizePin({ id: "a", lat: null, lng: 1 })).toBeNull();
    expect(sets.normalizePin({ id: "a", lat: "", lng: 1 })).toBeNull();
    expect(sets.normalizePin({ id: "a", lat: 1 })).toBeNull();
    expect(sets.normalizePin({ id: "a", lat: "north", lng: 1 })).toBeNull();
  });

  it("refuses coordinates off the globe", () => {
    expect(sets.normalizePin({ id: "a", lat: 91, lng: 1 })).toBeNull();
    expect(sets.normalizePin({ id: "a", lat: 1, lng: -181 })).toBeNull();
    expect(sets.normalizePin({ id: "a", lat: 0, lng: 0 })).not.toBeNull();
  });
});

describe("parseDataset", () => {
  it("reads this module's format", () => {
    const d = sets.parseDataset({
      format: "open-maps-canvas",
      id: "valle",
      name: "El valle",
      region: { west: -67, south: 10, east: -66, north: 11 },
      markers: [pin("a", 10.5, -66.5)]
    });
    expect(d).toMatchObject({ id: "valle", name: "El valle", region: { west: -67, south: 10, east: -66, north: 11 } });
    expect(d.pins).toHaveLength(1);
  });

  it("reads an osm-world-map pins file and works out its region from the pins", () => {
    const d = sets.parseDataset(
      { module: "osm-world-map", markers: [pin("a", 10, -67), pin("b", 11, -66)] },
      "Mis pines"
    );
    expect(d.id).toBe("mis-pines");
    expect(d.name).toBe("Mis pines");
    expect(d.region.west).toBeLessThan(-67);
    expect(d.region.north).toBeGreaterThan(11);
  });

  it("reads a bare list of markers", () => {
    expect(sets.parseDataset([pin("a", 1, 1)]).pins).toHaveLength(1);
  });

  it("leaves out repeated ids and pins without coordinates", () => {
    const d = sets.parseDataset({ markers: [pin("a", 1, 1), pin("a", 2, 2), { id: "b", lat: null, lng: 1 }] });
    expect(d.pins.map(p => p.id)).toEqual(["a"]);
    expect(d.pins[0].lat).toBe(1);
  });

  it("replaces a region whose edges are crossed with the bounds of the pins", () => {
    const d = sets.parseDataset({ region: { west: 5, south: 0, east: 1, north: 1 }, markers: [pin("a", 1, 1)] });
    expect(d.region.west).toBeLessThan(1);
  });

  it("refuses a file without markers", () => {
    expect(() => sets.parseDataset({ name: "x" })).toThrow(/markers/);
  });
});

describe("the Caracas dataset module", () => {
  const manifest = readJson("../datasets/open-maps-canvas-caracas/module.json");
  const entry = manifest.flags[MODULE_ID].datasets[0];

  it("requires the core module, with its manifest so Foundry can install it too", () => {
    const core = readJson("../module.json");
    expect(manifest.relationships.requires).toContainEqual({ id: MODULE_ID, type: "module", manifest: core.manifest });
  });

  it("has the version of the core module, as both are released together", () => {
    expect(manifest.version).toBe(readJson("../module.json").version);
  });

  it("has 194 valid pins, all inside its region", () => {
    const d = sets.parseDataset(readJson(`../datasets/open-maps-canvas-caracas/${entry.path}`));
    expect(d.id).toBe(entry.id);
    expect(d.pins).toHaveLength(194);
    for (const p of d.pins) expect(contains(d.region, p.lat, p.lng), p.id).toBe(true);
  });
});

describe("the set store", () => {
  it("gives two sets of the same name different ids", async () => {
    const a = await sets.createSet("Caracas");
    const b = await sets.createSet("Caracas");
    expect([a.id, b.id]).toEqual(["caracas", "caracas-2"]);
    expect(Object.keys(sets.getSets())).toEqual(["caracas", "caracas-2"]);
  });

  it("announces every change", async () => {
    const set = await sets.createSet("Caracas");
    expect(Hooks.callAll).toHaveBeenCalledWith(`${MODULE_ID}.setChanged`, set.id);
    await sets.deleteSet(set.id);
    expect(sets.getSet(set.id)).toBeNull();
    expect(Hooks.callAll).toHaveBeenCalledTimes(2);
  });

  it("hands out copies: changing one does not change the store", async () => {
    await sets.saveSet({ id: "s", name: "S", region: null, pins: [pin("a", 1, 1)] });
    sets.getSet("s").pins[0].label = "changed";
    expect(sets.getSet("s").pins[0].label).toBe("a");
  });
});

describe("importDataset", () => {
  it("saves a new set with where it came from", async () => {
    const set = await sets.importDataset(sets.parseDataset({ id: "c", markers: [pin("a", 1, 1)] }), { module: "m" });
    expect(set.source).toEqual({ module: "m" });
    expect(sets.getSet("c").pins).toHaveLength(1);
  });

  it("updates a set the world has, keeping what was decided in the world", async () => {
    await sets.saveSet({
      id: "c",
      name: "Old name",
      region: null,
      source: null,
      pins: [
        pin("plaza", 10, -66, { visible: true, sceneUuid: "Scene.x", journalUuid: "JournalEntry.y" }),
        pin("gone", 10, -66),
        pin("by-hand", 10.1, -66.1, { label: "Added in the world" })
      ]
    });
    const dataset = sets.parseDataset({
      id: "c",
      name: "New name",
      markers: [pin("plaza", 10.5, -66.5, { label: "La plaza" }), pin("new", 10.2, -66.2)]
    });
    const set = await sets.importDataset(dataset);
    const byId = Object.fromEntries(set.pins.map(p => [p.id, p]));

    expect(set.name).toBe("New name");
    // The dataset's own data wins…
    expect(byId.plaza).toMatchObject({ label: "La plaza", lat: 10.5, lng: -66.5 });
    // …but the world's choices are kept
    expect(byId.plaza).toMatchObject({ visible: true, sceneUuid: "Scene.x", journalUuid: "JournalEntry.y" });
    expect(byId["by-hand"].label).toBe("Added in the world");
    expect(byId.new).toBeDefined();
    // A pin the dataset dropped stays in the world
    expect(byId.gone).toBeDefined();
  });

  it("takes the dataset's links when it has them", async () => {
    await sets.saveSet({ id: "c", name: "C", region: null, pins: [pin("a", 1, 1, { sceneUuid: "Scene.old" })] });
    const set = await sets.importDataset(
      sets.parseDataset({ id: "c", markers: [pin("a", 1, 1, { sceneUuid: "Scene.new" })] })
    );
    expect(set.pins[0].sceneUuid).toBe("Scene.new");
  });
});

describe("setPinsVisible", () => {
  beforeEach(async () => {
    await sets.saveSet({
      id: "c",
      name: "C",
      region: null,
      pins: [pin("a", 1, 1), pin("b", 1, 1, { visible: true }), pin("c", 1, 1)]
    });
    game.settings.set.mockClear();
  });

  const visibility = () => Object.fromEntries(sets.getSet("c").pins.map(p => [p.id, p.visible]));

  it("shows several pins at once and says how many changed", async () => {
    expect(await sets.setPinsVisible("c", ["a", "b"], true)).toBe(1);
    expect(visibility()).toEqual({ a: true, b: true, c: false });
  });

  it("hides pins", async () => {
    expect(await sets.setPinsVisible("c", ["b"], false)).toBe(1);
    expect(visibility()).toEqual({ a: false, b: false, c: false });
  });

  it("turns each pin over when told neither", async () => {
    expect(await sets.setPinsVisible("c", ["a", "b"], null)).toBe(2);
    expect(visibility()).toEqual({ a: true, b: false, c: false });
  });

  it("does not save when nothing changes", async () => {
    expect(await sets.setPinsVisible("c", ["b"], true)).toBe(0);
    expect(game.settings.set).not.toHaveBeenCalled();
  });

  it("does nothing for a set that is not there", async () => {
    expect(await sets.setPinsVisible("nope", ["a"], true)).toBe(0);
  });
});

describe("togglePinsVisible", () => {
  beforeEach(async () => {
    await sets.saveSet({
      id: "c",
      name: "C",
      region: null,
      pins: [pin("a", 1, 1, { visible: true }), pin("b", 1, 1), pin("c", 1, 1, { visible: true })]
    });
  });

  const visibility = () => Object.fromEntries(sets.getSet("c").pins.map(p => [p.id, p.visible]));

  it("turns over each pin on its own: a shown one is hidden and a hidden one shown", async () => {
    expect(await sets.togglePinsVisible({ c: ["a", "b"] })).toEqual({ shown: 1, hidden: 1 });
    expect(visibility()).toEqual({ a: false, b: true, c: true });
  });

  it("leaves the pins outside the selection alone", async () => {
    await sets.togglePinsVisible({ c: ["b"] });
    expect(visibility()).toEqual({ a: true, b: true, c: true });
  });

  it("gives back the first state when done twice", async () => {
    await sets.togglePinsVisible({ c: ["a", "b", "c"] });
    await sets.togglePinsVisible({ c: ["a", "b", "c"] });
    expect(visibility()).toEqual({ a: true, b: false, c: true });
  });

  it("changes nothing for an empty selection", async () => {
    expect(await sets.togglePinsVisible({})).toEqual({ shown: 0, hidden: 0 });
    expect(visibility()).toEqual({ a: true, b: false, c: true });
  });
});

describe("dataset modules", () => {
  beforeEach(() => {
    game.modules = [
      {
        id: "omc-caracas",
        title: "Caracas",
        version: "1.0.0",
        active: true,
        flags: { [MODULE_ID]: { datasets: [{ id: "caracas-2010", name: "Caracas 2010", path: "data/c.json" }] } }
      },
      { id: "off", active: false, flags: { [MODULE_ID]: { datasets: [{ id: "x", path: "x.json" }] } } },
      { id: "other", active: true, flags: {} }
    ];
  });

  it("lists the datasets of the active modules", () => {
    expect(sets.listModuleDatasets()).toEqual([
      {
        key: "omc-caracas:caracas-2010",
        module: "omc-caracas",
        moduleTitle: "Caracas",
        version: "1.0.0",
        id: "caracas-2010",
        name: "Caracas 2010",
        url: "/modules/omc-caracas/data/c.json"
      }
    ]);
  });

  it("imports one under the id the module gives it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({ id: "something-else", markers: [pin("a", 1, 1)] }) }))
    );
    const set = await sets.importModuleDataset(sets.listModuleDatasets()[0]);
    expect(fetch).toHaveBeenCalledWith("/modules/omc-caracas/data/c.json");
    expect(set.id).toBe("caracas-2010");
    expect(set.source).toEqual({ module: "omc-caracas", dataset: "caracas-2010", version: "1.0.0" });
    vi.unstubAllGlobals();
  });

  it("reports a file that cannot be fetched", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 404 }))
    );
    await expect(sets.importModuleDataset(sets.listModuleDatasets()[0])).rejects.toThrow(/404/);
    vi.unstubAllGlobals();
  });
});

describe("exportSet", () => {
  it("writes a file that imports back to the same set", async () => {
    await sets.saveSet({
      id: "c",
      name: "C",
      region: { west: 0, south: 0, east: 2, north: 2 },
      pins: [pin("a", 1, 1, { visible: true })]
    });
    sets.exportSet("c");
    const [json, type, filename] = foundry.utils.saveDataToFile.mock.calls[0];
    expect(type).toBe("application/json");
    expect(filename).toBe("c.json");
    const back = sets.parseDataset(JSON.parse(json));
    expect(back).toMatchObject({ id: "c", name: "C", region: { west: 0, south: 0, east: 2, north: 2 } });
    expect(back.pins).toEqual(sets.getSet("c").pins);
  });
});
