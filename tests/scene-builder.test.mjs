import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { metresPerPixel, pageBounds } from "../scripts/geo.mjs";
import { squarePixels } from "../scripts/grid.mjs";
import { buildingDateFilter } from "../scripts/ohm.mjs";
import { fetchExtras } from "../scripts/osm-extras.mjs";
import {
  chosenSquare,
  createMapScene,
  creditInk,
  creditLine,
  gridChanges,
  regenerateScene,
  renderMapImage,
  scaleChanged,
  squaresFor,
  visionChanges
} from "../scripts/scene-builder.mjs";
import { MODULE_ID } from "./foundry.mjs";

// The Overpass server is never asked: the tests only need to know whether the extras were asked for
vi.mock("../scripts/osm-extras.mjs", async original => ({ ...(await original()), fetchExtras: vi.fn() }));

const CENTRO = { west: -66.94, south: 10.49, east: -66.87, north: 10.52 };

describe("scaleChanged", () => {
  it("is false for the same map drawn again, in another style", () => {
    expect(scaleChanged(CENTRO, 3840, { ...CENTRO }, 3840)).toBe(false);
  });

  it("is true for a larger image of the same view, whose pixels each cover less ground", () => {
    expect(scaleChanged(CENTRO, 3840, CENTRO, 1920)).toBe(true);
  });

  it("is true when the view zooms in or out, or for a scene that had no edges", () => {
    const closer = { west: -66.92, south: 10.5, east: -66.89, north: 10.513 };
    expect(scaleChanged(CENTRO, 3840, closer, 3840)).toBe(true);
    expect(scaleChanged(null, 3840, CENTRO, 3840)).toBe(true);
  });
});

describe("visionChanges", () => {
  it("turns token vision on, with the scene lit, when the scene gets walls", () => {
    expect(visionChanges(false, true)).toEqual({ tokenVision: true, "environment.globalLight.enabled": true });
    expect(visionChanges(undefined, true)).toEqual({ tokenVision: true, "environment.globalLight.enabled": true });
  });

  it("turns token vision off when the scene loses its walls", () => {
    expect(visionChanges(true, false)).toEqual({ tokenVision: false });
  });

  it("leaves vision as the GM set it while the walls stay or stay away", () => {
    expect(visionChanges(true, true)).toEqual({});
    expect(visionChanges(false, false)).toEqual({});
    expect(visionChanges(undefined, false)).toEqual({});
  });
});

describe("chosenSquare", () => {
  it("reads the square a scene is asked for, as text or {distance, units}", () => {
    expect(chosenSquare("2 m")).toEqual({ distance: 2, units: "m", metres: 2 });
    expect(chosenSquare({ distance: 5, units: "ft" })).toEqual({ distance: 5, units: "ft", metres: 1.524 });
  });

  it("is none when none is asked for: the game system's is used", () => {
    expect(chosenSquare(undefined)).toBeNull();
    expect(chosenSquare(null)).toBeNull();
    expect(chosenSquare("")).toBeNull();
  });

  it("refuses a square not understood", () => {
    expect(() => chosenSquare("two metres")).toThrow("OMC.Grid.Bad");
    expect(() => chosenSquare({ distance: 2, units: "hexes" })).toThrow("OMC.Grid.Bad");
  });
});

describe("squaresFor", () => {
  const CENTRE = [-66.9146, 10.5061];

  it("is nothing for a scene with no grid", () => {
    expect(squaresFor("none", CENTRE, 20, 3840)).toBeNull();
  });

  it("draws the map a little closer or farther, so that a square is a whole number of pixels", () => {
    game.system = { grid: { distance: 5, units: "ft" } };
    const squares = squaresFor("square", CENTRE, 20, 3840);
    expect(Number.isInteger(squares.size)).toBe(true);
    expect(Math.abs(squares.zoom - 20)).toBeLessThan(0.05);
    const px = squarePixels(pageBounds(CENTRE, squares.zoom, 1920, 1080), 3840, 5 * 0.3048);
    expect(px).toBeCloseTo(squares.size, 6);
    expect(squares.square).toEqual({ distance: 5, units: "ft", metres: 1.524 });
  });

  it("takes the square chosen in the map window, 2 m in some games, whatever the system says", () => {
    game.system = { grid: { distance: 5, units: "ft" } };
    const square = { distance: 2, units: "m", metres: 2 };
    const squares = squaresFor("square", CENTRE, 20.5, 3840, square);
    expect(squares.square).toBe(square);
    const px = squarePixels(pageBounds(CENTRE, squares.zoom, 1920, 1080), 3840, 2);
    expect(px).toBeCloseTo(squares.size, 6);
  });

  it("refuses a map too far, or too close, for tokens", () => {
    expect(() => squaresFor("square", CENTRE, 15, 3840)).toThrow("OMC.Grid.TooFar");
    expect(() => squaresFor("square", CENTRE, 24, 3840)).toThrow("OMC.Grid.TooClose");
  });
});

describe("gridChanges", () => {
  const closer = { west: -66.92, south: 10.5, east: -66.89, north: 10.513 };
  const base = { oldBounds: CENTRO, oldWidth: 3840, bounds: closer, width: 3840, size: 100 };

  it("sets squares whole", () => {
    const squares = { size: 64, square: { distance: 5, units: "ft", metres: 1.524 } };
    expect(gridChanges({ ...base, had: "none", squares })).toEqual({
      "grid.type": CONST.GRID_TYPES.SQUARE,
      "grid.size": 64,
      "grid.distance": 5,
      "grid.units": "ft"
    });
  });

  it("gives the ruler back to a scene that loses its squares", () => {
    const changes = gridChanges({ ...base, had: "square", squares: null, size: 64 });
    expect(changes).toMatchObject({ "grid.type": CONST.GRID_TYPES.GRIDLESS, "grid.size": 100, "grid.units": "m" });
  });

  it("otherwise keeps the grid, its distance following the scale", () => {
    const changes = gridChanges({ ...base, had: "none", squares: null, size: 50 });
    expect(Object.keys(changes)).toEqual(["grid.distance", "grid.units"]);
    expect(changes["grid.distance"]).toBeCloseTo(metresPerPixel(closer, 3840) * 50, 1);
    expect(gridChanges({ ...base, bounds: CENTRO, had: undefined, squares: null })).toEqual({});
  });
});

/** RGBA pixels of one colour, as getImageData gives them. */
const pixelsOf = (r, g, b, count = 4) => Uint8ClampedArray.from({ length: count * 4 }, (_, i) => [r, g, b, 255][i % 4]);

describe("creditInk", () => {
  it("is light, on a dark halo, over a dark map", () => {
    const ink = creditInk(pixelsOf(36, 27, 27));
    expect(ink.text).toMatch(/^rgba\(255,255,255,/);
    expect(ink.halo).toMatch(/^rgba\(0,0,0,/);
  });

  it("is dark, on a light halo, over a light map", () => {
    const ink = creditInk(pixelsOf(242, 239, 233));
    expect(ink.text).toMatch(/^rgba\(0,0,0,/);
    expect(ink.halo).toMatch(/^rgba\(255,255,255,/);
  });

  it("weighs green as the eye does: a pure green is light, a pure blue dark", () => {
    expect(creditInk(pixelsOf(0, 255, 0)).text).toMatch(/^rgba\(0,0,0,/);
    expect(creditInk(pixelsOf(0, 0, 255)).text).toMatch(/^rgba\(255,255,255,/);
  });
});

describe("creditLine", () => {
  it("is the credits of the map's sources, as plain text", () => {
    expect(creditLine(['<a href="https://openfreemap.org">OpenFreeMap</a> &copy; OpenStreetMap contributors'])).toBe(
      "OpenFreeMap © OpenStreetMap contributors"
    );
  });

  it("credits OpenStreetMap when the sources do not, and the theme adds no credit of its own", () => {
    expect(creditLine([])).toBe("© OpenStreetMap contributors");
    expect(creditLine(["OpenMapTiles"])).toBe("OpenMapTiles © OpenStreetMap contributors");
  });

  it("adds the credit of the theme, which says whose data it is: no OpenStreetMap credit is made up", () => {
    expect(creditLine(["Some Tiles"], "© Some Provider")).toBe("Some Tiles © Some Provider");
    expect(creditLine([], "© Some Provider")).toBe("© Some Provider");
  });

  it("says a credit once", () => {
    expect(creditLine(["© OpenStreetMap contributors"], "© OpenStreetMap contributors")).toBe(
      "© OpenStreetMap contributors"
    );
  });
});

/* -------------------------------------------- */
/*  Drawing a map, and scenes, with a date      */
/* -------------------------------------------- */

/** The module's ported OHM Historical style, as the module ships it. */
const HISTORICAL = JSON.parse(readFileSync(new URL("../styles/ohm/historical.json", import.meta.url), "utf8"));

/** A modern style on OpenMapTiles' schema, with no credit of its own. */
const MODERN = {
  version: 8,
  sources: { openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
  layers: [
    { id: "background", type: "background" },
    { id: "building", type: "fill", source: "openmaptiles", "source-layer": "building" }
  ]
};

/** Styles a map is given by URL, which MapLibre would fetch. */
const STYLES = { "https://example.com/ohm.json": HISTORICAL };

/** The Colosseum, close enough for walls. */
const ROME = [12.4924, 41.8902];
const ZOOM = 18;

/** The XYZ tile a point falls in. */
function tileAt([lng, lat], z) {
  const n = 2 ** z;
  const r = (lat * Math.PI) / 180;
  return {
    x: Math.floor(((lng + 180) / 360) * n),
    y: Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)
  };
}

/** A building outline in the tile under the map's centre, as MapLibre 5.24 gives it: the tile on the feature. */
function building() {
  const { x, y } = tileAt(ROME, ZOOM);
  const ring = [
    { x: 1000, y: 1000 },
    { x: 3000, y: 1000 },
    { x: 3000, y: 3000 },
    { x: 1000, y: 3000 },
    { x: 1000, y: 1000 }
  ];
  return {
    _z: ZOOM,
    _x: x,
    _y: y,
    properties: {},
    _vectorTileFeature: { type: 3, extent: 4096, loadGeometry: () => [ring] }
  };
}

/** The parts of a MapLibre map the module draws a scene with. It loads its style once its handlers are on. */
class FakeMap {
  static made = [];

  constructor(options) {
    this.options = options;
    this.handlers = new Map();
    this.state = {};
    this.filters = new Map();
    this.queries = [];
    FakeMap.made.push(this);
    queueMicrotask(() => {
      this.fire("style.load");
      this.fire("idle");
    });
  }

  get style() {
    const { style } = this.options;
    return typeof style === "string" ? STYLES[style] : style;
  }

  on(type, fn) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), { fn, once: false }]);
    return this;
  }

  once(type, fn) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), { fn, once: true }]);
    return this;
  }

  fire(type) {
    const list = this.handlers.get(type) ?? [];
    this.handlers.set(
      type,
      list.filter(h => !h.once)
    );
    for (const h of list) h.fn({});
  }

  getStyle() {
    return this.style;
  }

  getGlobalState() {
    return this.state;
  }

  setGlobalStateProperty(name, value) {
    this.state[name] = value;
  }

  getFilter(id) {
    return this.filters.has(id) ? this.filters.get(id) : this.style.layers.find(layer => layer.id === id)?.filter;
  }

  setFilter(id, filter) {
    this.filters.set(id, filter);
  }

  setLayoutProperty() {}

  setPaintProperty() {}

  getBounds() {
    const b = pageBounds(this.options.center, this.options.zoom, 1920, 1080);
    return { getWest: () => b.west, getSouth: () => b.south, getEast: () => b.east, getNorth: () => b.north };
  }

  querySourceFeatures(source, params) {
    this.queries.push({ source, params });
    return [building()];
  }

  getSource(id) {
    return this.style.sources[id];
  }

  getCanvas() {
    return {};
  }

  remove() {}
}

/** The page the map is drawn on, and the text written on the image. */
function installDocument() {
  const written = [];
  const ctx = {
    drawImage() {},
    measureText: text => ({ width: text.length * 6 }),
    getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h) * 4).fill(255) }),
    strokeText() {},
    fillText: text => written.push(text)
  };
  globalThis.document = {
    body: { appendChild() {} },
    createElement: tag =>
      tag === "canvas"
        ? { getContext: () => ctx, toBlob: done => done(new Blob(["webp"])) }
        : { style: {}, remove() {} }
  };
  return written;
}

/** A scene, as Foundry gives one, recording what is done to it. */
function fakeScene(data) {
  const scene = {
    walls: [],
    firstLevel: { id: "level" },
    grid: { size: 100 },
    dimensions: { sceneX: 0, sceneY: 0 },
    ...data,
    updateEmbeddedDocuments: vi.fn(async () => []),
    createEmbeddedDocuments: vi.fn(async () => []),
    deleteEmbeddedDocuments: vi.fn(async () => []),
    createThumbnail: vi.fn(async () => ({ thumb: null })),
    update: vi.fn(async () => scene)
  };
  return scene;
}

/** What Foundry gives the scene builder: uploads, scenes, a world and an Overpass server to ask. */
function installScenes() {
  game.world = { id: "world" };
  game.settings.register(MODULE_ID, "overpassServers", { default: "https://overpass.example/api/interpreter" });
  foundry.applications.apps = {
    FilePicker: {
      implementation: {
        createDirectory: vi.fn(async () => {}),
        upload: vi.fn(async (_source, dir, file) => ({ path: `${dir}/${file.name}` }))
      }
    }
  };
  foundry.data = { operators: { ForcedReplacement: { create: value => value } } };
  globalThis.Scene = { create: vi.fn(async data => fakeScene(data)) };
}

const EXTRAS = { roofs: [], barriers: [], entrances: [] };

describe("renderMapImage with a date", () => {
  let written;
  const view = { center: ROME, zoom: ZOOM, width: 1920, height: 1080 };

  beforeEach(() => {
    FakeMap.made = [];
    globalThis.maplibregl = { Map: FakeMap };
    written = installDocument();
  });

  it("draws a modern style as before: no date filter, OpenStreetMap credited", async () => {
    const rendered = await renderMapImage({ ...view, style: MODERN });
    const map = FakeMap.made[0];
    expect(rendered.dated).toBe(false);
    expect(map.state).toEqual({});
    expect(map.filters.size).toBe(0);
    expect(written).toEqual(["© OpenStreetMap contributors"]);
  });

  it("asks MapLibre 5 for a drawing buffer it can read back, under canvasContextAttributes", async () => {
    await renderMapImage({ ...view, style: MODERN });
    const { options } = FakeMap.made[0];
    expect(options.canvasContextAttributes).toEqual({ preserveDrawingBuffer: true });
    expect(options).not.toHaveProperty("preserveDrawingBuffer");
  });

  it("filters every layer of an OHM style by the date, and credits the sources' own credits once", async () => {
    const rendered = await renderMapImage({ ...view, style: HISTORICAL, date: "1700" });
    const map = FakeMap.made[0];
    expect(rendered.dated).toBe(true);
    expect(map.state).toMatchObject({
      maplibre_gl_dates__startISODate: "1700-01-01",
      maplibre_gl_dates__endISODate: "1701-01-01"
    });
    expect(map.filters.size).toBe(HISTORICAL.layers.filter(layer => "source-layer" in layer).length);
    expect(written).toEqual(["OpenHistoricalMap Natural Earth © OpenStreetMap contributors"]);
  });

  it("refuses an OHM style with no date, even one given by URL and known only once loaded", async () => {
    await expect(renderMapImage({ ...view, style: HISTORICAL })).rejects.toThrow("OMC.Date.Needed");
    await expect(renderMapImage({ ...view, style: "https://example.com/ohm.json" })).rejects.toThrow("OMC.Date.Needed");
  });

  it("refuses a malformed or a future date before it reaches the plugin", async () => {
    await expect(renderMapImage({ ...view, style: HISTORICAL, date: "1700-13" })).rejects.toThrow("OMC.Date.Bad");
    await expect(renderMapImage({ ...view, style: HISTORICAL, date: "2999" })).rejects.toThrow("OMC.Date.Future");
  });

  it("refuses a date given with a modern style, but draws one a scene kept without it", async () => {
    await expect(renderMapImage({ ...view, style: MODERN, date: "1700" })).rejects.toThrow("OMC.Date.Modern");
    const rendered = await renderMapImage({ ...view, style: MODERN, date: "1700", inheritDate: true });
    expect(rendered.dated).toBe(false);
    expect(FakeMap.made.at(-1).state).toEqual({});
  });

  it("queries OHM's buildings with the plugin's date expression, and reads the tile off the feature", async () => {
    const rendered = await renderMapImage({ ...view, style: HISTORICAL, date: "1700", walls: true });
    const { x, y } = tileAt(ROME, ZOOM);
    expect(FakeMap.made[0].queries).toEqual([
      { source: "ohm", params: { sourceLayer: "buildings", filter: buildingDateFilter() } }
    ]);
    expect(rendered.tiles).toEqual([expect.objectContaining({ z: ZOOM, x, y, extent: 4096 })]);
  });

  it("queries a modern style's buildings with no filter", async () => {
    await renderMapImage({ ...view, style: MODERN, walls: true });
    expect(FakeMap.made[0].queries).toEqual([{ source: "openmaptiles", params: { sourceLayer: "building" } }]);
  });
});

describe("scenes with a date", () => {
  const view = { center: ROME, zoom: ZOOM, width: 1920, height: 1080, walls: true };

  beforeEach(() => {
    FakeMap.made = [];
    globalThis.maplibregl = { Map: FakeMap };
    installDocument();
    installScenes();
    fetchExtras.mockReset();
    fetchExtras.mockResolvedValue({ data: EXTRAS, server: "https://overpass.example", osmTime: "2026-12-16" });
  });

  /** A historical scene, made at 1700 with walls. */
  function historicalScene() {
    return fakeScene({
      name: "Rome",
      width: 1920,
      height: 1080,
      flags: {
        [MODULE_ID]: {
          bounds: pageBounds(ROME, ZOOM, 1920, 1080),
          view: { ...view, styleKey: "historical", style: HISTORICAL, grid: "none", details: [], date: "1700" },
          osm: null
        }
      }
    });
  }

  /** The view and the OpenStreetMap extras a scene was updated with. */
  function updated(scene) {
    const update = scene.update.mock.calls[0][0];
    return { view: update[`flags.${MODULE_ID}.view`], osm: update[`flags.${MODULE_ID}.osm`] };
  }

  it("makes a historical scene with its date, walls from its buildings and no modern extras", async () => {
    const scene = await createMapScene({
      ...view,
      name: "Rome",
      styleKey: "historical",
      style: HISTORICAL,
      date: "1700"
    });
    const flags = Scene.create.mock.calls[0][0].flags[MODULE_ID];
    expect(flags.view.date).toBe("1700");
    expect(flags.osm).toBeNull();
    expect(fetchExtras).not.toHaveBeenCalled();
    expect(scene.createEmbeddedDocuments).toHaveBeenCalledWith("Wall", expect.any(Array));
  });

  it("makes a modern scene with no date, asking for the extras", async () => {
    await createMapScene({ ...view, name: "Rome", styleKey: "liberty", style: MODERN });
    const flags = Scene.create.mock.calls[0][0].flags[MODULE_ID];
    expect(flags.view).not.toHaveProperty("date");
    expect(fetchExtras).toHaveBeenCalledTimes(1);
    expect(flags.osm).toMatchObject({ server: "https://overpass.example", data: EXTRAS });
  });

  it("refuses a modern scene with a date, and a historical one without, making no scene", async () => {
    await expect(
      createMapScene({ ...view, name: "Rome", styleKey: "liberty", style: MODERN, date: "1700" })
    ).rejects.toThrow("OMC.Date.Modern");
    await expect(createMapScene({ ...view, name: "Rome", styleKey: "historical", style: HISTORICAL })).rejects.toThrow(
      "OMC.Date.Needed"
    );
    expect(Scene.create).not.toHaveBeenCalled();
  });

  it("keeps a historical scene's date when it is drawn again in a dated style, with no extras", async () => {
    const scene = historicalScene();
    await regenerateScene(scene, { styleKey: "railway" });
    expect(updated(scene).view.date).toBe("1700");
    expect(updated(scene).osm).toBeNull();
    expect(fetchExtras).not.toHaveBeenCalled();
  });

  it("draws a historical scene again at a new date given", async () => {
    const scene = historicalScene();
    await regenerateScene(scene, { date: "1492-10" });
    expect(updated(scene).view.date).toBe("1492-10");
  });

  it("drops a kept date for a modern style, and asks for the extras the modern scene's walls need", async () => {
    const scene = historicalScene();
    await regenerateScene(scene, { styleKey: "liberty", style: MODERN });
    const { view: kept, osm } = updated(scene);
    expect(kept).not.toHaveProperty("date");
    expect(fetchExtras).toHaveBeenCalledTimes(1);
    expect(osm).toMatchObject({ server: "https://overpass.example", data: EXTRAS });
    expect(scene.createEmbeddedDocuments).toHaveBeenCalledWith("Wall", expect.any(Array));
  });

  it("refuses to clear the date of a dated style, or to give a modern style a date, changing nothing", async () => {
    const scene = historicalScene();
    await expect(regenerateScene(scene, { date: null })).rejects.toThrow("OMC.Date.Needed");
    await expect(regenerateScene(scene, { styleKey: "liberty", style: MODERN, date: "1700" })).rejects.toThrow(
      "OMC.Date.Modern"
    );
    expect(scene.update).not.toHaveBeenCalled();
  });
});

describe("scenes on Foundry 14 and 13", () => {
  const view = { center: ROME, zoom: ZOOM, width: 1920, height: 1080, walls: false };
  const KEY = `flags.${MODULE_ID}`;

  beforeEach(() => {
    FakeMap.made = [];
    globalThis.maplibregl = { Map: FakeMap };
    installDocument();
    installScenes();
    fetchExtras.mockReset();
  });

  /** Foundry 13: scenes have no Levels, and there is no ForcedReplacement. */
  function asV13() {
    game.release.generation = 13;
    foundry.data = {};
    Scene.create.mockImplementation(async data => fakeScene({ ...data, firstLevel: undefined }));
  }

  /** A modern scene, made without walls. */
  function modernScene(data) {
    return fakeScene({
      name: "Rome",
      width: 1920,
      height: 1080,
      flags: {
        [MODULE_ID]: {
          bounds: pageBounds(ROME, ZOOM, 1920, 1080),
          view: { ...view, styleKey: "liberty", style: MODERN, grid: "none", details: [] },
          osm: null
        }
      },
      ...data
    });
  }

  /** The update that gave the scene its new view. */
  const viewUpdate = scene =>
    scene.update.mock.calls.map(([update]) => update).find(update => `${KEY}.bounds` in update);

  it("puts the map on a new scene's first Level on v14, and not on the scene", async () => {
    const scene = await createMapScene({ ...view, name: "Rome", styleKey: "liberty", style: MODERN });
    expect(scene.updateEmbeddedDocuments).toHaveBeenCalledWith("Level", [
      { _id: "level", background: { src: expect.stringMatching(/\.webp$/), color: "#dddddd" } }
    ]);
    expect(scene.update).not.toHaveBeenCalledWith(expect.objectContaining({ background: expect.anything() }));
  });

  it("puts the map on the scene itself on v13, which has no Levels", async () => {
    asV13();
    const scene = await createMapScene({ ...view, name: "Rome", styleKey: "liberty", style: MODERN });
    expect(scene.update).toHaveBeenCalledWith({
      background: { src: expect.stringMatching(/\.webp$/) },
      backgroundColor: "#dddddd"
    });
    expect(scene.updateEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it("sets the view of a scene drawn again whole with v14's ForcedReplacement", async () => {
    foundry.data.operators.ForcedReplacement.create = value => ({ forced: value });
    const scene = modernScene();
    await regenerateScene(scene, { zoom: 17 });
    const update = viewUpdate(scene);
    expect(update[`${KEY}.view`]).toEqual({ forced: expect.objectContaining({ zoom: 17, styleKey: "liberty" }) });
    expect(update).not.toHaveProperty([`${KEY}.==view`]);
    expect(scene.updateEmbeddedDocuments).toHaveBeenCalledWith("Level", expect.any(Array));
  });

  it("sets it whole with the == key on v13, and puts the new map on the scene", async () => {
    asV13();
    const scene = modernScene({ firstLevel: undefined });
    await regenerateScene(scene, { zoom: 17 });
    const update = viewUpdate(scene);
    expect(update[`${KEY}.==view`]).toEqual(expect.objectContaining({ zoom: 17, styleKey: "liberty" }));
    expect(update).not.toHaveProperty([`${KEY}.view`]);
    expect(scene.update).toHaveBeenCalledWith(expect.objectContaining({ backgroundColor: "#dddddd" }));
    expect(scene.updateEmbeddedDocuments).not.toHaveBeenCalled();
  });
});
