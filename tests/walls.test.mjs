import { describe, expect, it, vi } from "vitest";
import { project, worldX, worldY } from "../scripts/geo.mjs";
import {
  buildingTiles,
  buildWalls,
  clipSegment,
  isMadeWall,
  madeKind,
  replaceBuildingWalls,
  tileEdges,
  tileToScene,
  WALL_KINDS,
  WALLS_MAX_METRES,
  wallData,
  wallsAllowed,
  wallsFromMap
} from "../scripts/walls.mjs";
import { MODULE_ID } from "./foundry.mjs";

/** Walls as sorted keys, whichever way each was drawn. */
const keys = walls =>
  walls
    .map(([x0, y0, x1, y1]) => (x0 < x1 || (x0 === x1 && y0 < y1) ? [x0, y0, x1, y1] : [x1, y1, x0, y0]).join(","))
    .sort();

/** The four sides of a rectangle, as a building's outline gives them. */
const box = (x0, y0, x1, y1) => [
  [x0, y0, x1, y0],
  [x1, y0, x1, y1],
  [x1, y1, x0, y1],
  [x0, y1, x0, y0]
];

/** The edges of a z14 tile, in degrees. */
function tileBounds(z, x, y) {
  const n = 2 ** z;
  const lat = t => (Math.atan(Math.sinh(Math.PI * (1 - 2 * t))) * 180) / Math.PI;
  return { west: (x / n) * 360 - 180, east: ((x + 1) / n) * 360 - 180, north: lat(y / n), south: lat((y + 1) / n) };
}

describe("clipSegment", () => {
  const rect = [0, 0, 100, 100];

  it("keeps a segment inside as it is", () => {
    expect(clipSegment([10.1, 20.2, 30.3, 40.4], rect)).toEqual([10.1, 20.2, 30.3, 40.4]);
  });

  it("cuts a segment where it leaves the rectangle", () => {
    expect(clipSegment([50, 50, 150, 50], rect)).toEqual([50, 50, 100, 50]);
    expect(clipSegment([-50, -50, 50, 50], rect)).toEqual([0, 0, 50, 50]);
  });

  it("drops a segment outside, and keeps one along a side", () => {
    expect(clipSegment([110, 0, 120, 50], rect)).toBeNull();
    expect(clipSegment([-10, 50, -1, 60], rect)).toBeNull();
    expect(clipSegment([0, 10, 0, 90], rect)).toEqual([0, 10, 0, 90]);
  });
});

describe("tileEdges", () => {
  it("gives every edge of an outline, closing it when the tile left it open", () => {
    const ring = [
      { x: 10, y: 10 },
      { x: 20, y: 10 },
      { x: 20, y: 20 }
    ];
    expect(keys(tileEdges([ring], 4096))).toEqual(
      keys([
        [10, 10, 20, 10],
        [20, 10, 20, 20],
        [20, 20, 10, 10]
      ])
    );
  });

  it("cuts an outline to the tile, leaving out the part past its edge", () => {
    const ring = [
      { x: 4000, y: 100 },
      { x: 4150, y: 100 },
      { x: 4150, y: 200 },
      { x: 4000, y: 200 },
      { x: 4000, y: 100 }
    ];
    expect(keys(tileEdges([ring], 4096))).toEqual(
      keys([
        [4000, 100, 4096, 100],
        [4096, 200, 4000, 200],
        [4000, 200, 4000, 100]
      ])
    );
  });

  it("leaves an edge on the tile's right or bottom side to the next tile, and keeps one on its left or top", () => {
    const right = [
      { x: 4096, y: 10 },
      { x: 4096, y: 50 }
    ];
    const left = [
      { x: 0, y: 10 },
      { x: 0, y: 50 }
    ];
    // Two points: the outline goes there and back
    expect(tileEdges([right], 4096)).toEqual([]);
    expect(tileEdges([left], 4096)).toHaveLength(2);
  });
});

describe("tileToScene", () => {
  it("puts a point of a tile where the pins' projection puts it", () => {
    const bounds = { west: -66.92, south: 10.5, east: -66.91, north: 10.506 };
    const [lat, lng] = [10.5031, -66.9137];
    const z = 14;
    const tx = worldX(lng) * 2 ** z,
      ty = worldY(lat) * 2 ** z;
    const tile = { z, x: Math.floor(tx), y: Math.floor(ty), extent: 4096 };
    const [x, y] = tileToScene(tile, bounds, 3840, 2160)((tx - tile.x) * 4096, (ty - tile.y) * 4096);
    const expected = project(bounds, 3840, 2160, lat, lng);
    expect(x).toBeCloseTo(expected.x, 6);
    expect(y).toBeCloseTo(expected.y, 6);
  });

  it("makes the halves of a building cut by two tiles meet", () => {
    const bounds = tileBounds(14, 4700, 7700);
    bounds.east = tileBounds(14, 4701, 7700).east;
    const west = tileToScene({ z: 14, x: 4700, y: 7700, extent: 4096 }, bounds, 2000, 1000);
    const east = tileToScene({ z: 14, x: 4701, y: 7700, extent: 4096 }, bounds, 2000, 1000);
    const [ax, ay] = west(4096, 300);
    const [bx, by] = east(0, 300);
    expect(ax).toBeCloseTo(bx, 6);
    expect(ay).toBeCloseTo(by, 6);
  });
});

describe("buildWalls", () => {
  const scene = { width: 200, height: 100 };

  it("keeps a block's outline and drops the wall two buildings share, merging the sides it leaves", () => {
    const edges = [...box(10, 10, 20, 20), ...box(20, 10, 30, 20)];
    expect(keys(buildWalls(edges, scene))).toEqual(keys(box(10, 10, 30, 20)));
  });

  it("merges a side cut in two by the tiles, wherever the outline starts", () => {
    // The outline starts halfway along its left side
    const edges = [
      [10, 20, 10, 15],
      [10, 15, 10, 10],
      [10, 10, 30, 10],
      [30, 10, 30, 20],
      [30, 20, 10, 20]
    ];
    expect(keys(buildWalls(edges, scene))).toEqual(keys(box(10, 10, 30, 20)));
  });

  it("cuts walls at the scene's edges, and drops those along them", () => {
    const walls = buildWalls([...box(-10, 10, 10, 20), [0, 40, 0, 60], [200, 40, 200, 60]], scene);
    expect(keys(walls)).toEqual(
      keys([
        [0, 10, 10, 10],
        [10, 10, 10, 20],
        [10, 20, 0, 20]
      ])
    );
  });

  it("rounds walls to whole pixels", () => {
    const walls = buildWalls([[1.4, 2.6, 10.5, 2.6]], scene);
    expect(walls).toEqual([[1, 3, 11, 3]]);
  });

  it("drops a short wall that touches no other, and keeps one that branches off another", () => {
    expect(buildWalls([[50, 50, 51, 50]], { ...scene, minLength: 2 })).toEqual([]);
    const branch = [
      [40, 50, 50, 50],
      [50, 50, 60, 50],
      [50, 50, 50, 51]
    ];
    expect(keys(buildWalls(branch, { ...scene, minLength: 2 }))).toEqual(keys(branch));
  });

  it("merges a run that bends less than the tolerance, and keeps a real corner", () => {
    const bent = [
      [0, 50, 50, 51],
      [50, 51, 100, 50]
    ];
    expect(buildWalls(bent, { ...scene, tolerance: 1.5 })).toEqual([[0, 50, 100, 50]]);
    const corner = [
      [0, 50, 50, 60],
      [50, 60, 100, 50]
    ];
    expect(buildWalls(corner, { ...scene, tolerance: 1.5 })).toHaveLength(2);
  });

  it("joins walls end to end, so that light cannot pass between them", () => {
    const walls = buildWalls([...box(10.2, 10.4, 40.6, 30.3), ...box(60, 10, 80, 30)], scene);
    const ends = new Map();
    for (const [x0, y0, x1, y1] of walls) {
      for (const k of [`${x0},${y0}`, `${x1},${y1}`]) ends.set(k, (ends.get(k) ?? 0) + 1);
    }
    expect([...ends.values()].every(n => n === 2)).toBe(true);
    expect(walls.flat().every(Number.isInteger)).toBe(true);
  });
});

describe("wallsAllowed", () => {
  it("allows walls on maps up to the limit across", () => {
    // About 0.009° of longitude is a kilometre near the equator
    expect(WALLS_MAX_METRES).toBe(1000);
    expect(wallsAllowed({ west: 0, south: -0.002, east: 0.008, north: 0.002 })).toBe(true);
    expect(wallsAllowed({ west: 0, south: -0.002, east: 0.014, north: 0.002 })).toBe(false);
    expect(wallsAllowed({ west: 0, south: -0.002, east: 0.0092, north: 0.002 }, 1.05)).toBe(true);
  });
});

describe("buildingTiles and wallsFromMap", () => {
  // MapLibre 5.24.2 keeps the tile coordinates on the GeoJSONFeature and the geometry on its vector tile feature.
  const raw = (z, x, y, rings, type = 3) => ({
    _z: z,
    _x: x,
    _y: y,
    _vectorTileFeature: { type, extent: 4096, loadGeometry: () => rings }
  });
  const legacyRaw = (z, x, y, rings, type = 3) => ({
    _vectorTileFeature: { type, _z: z, _x: x, _y: y, extent: 4096, loadGeometry: () => rings }
  });
  const square = (a, b) => [
    [
      { x: a, y: a },
      { x: b, y: a },
      { x: b, y: b },
      { x: a, y: b },
      { x: a, y: a }
    ]
  ];
  const fakeMap = (features, layers = [{ id: "building", source: "openmaptiles", "source-layer": "building" }]) => ({
    getStyle: () => ({ layers }),
    querySourceFeatures: vi.fn(() => features)
  });

  it("reads the outlines of the building layer, tile by tile, and leaves out what is not a polygon", () => {
    const map = fakeMap([
      raw(14, 1, 2, square(0, 10)),
      raw(14, 1, 2, square(20, 30)),
      raw(14, 1, 3, square(0, 5)),
      raw(14, 1, 2, [], 2)
    ]);
    const tiles = buildingTiles(map);
    expect(map.querySourceFeatures).toHaveBeenCalledWith("openmaptiles", { sourceLayer: "building" });
    expect(tiles.map(t => [t.z, t.x, t.y, t.rings.length])).toEqual([
      [14, 1, 2, 2],
      [14, 1, 3, 1]
    ]);
  });

  it("reads the tile coordinates from the vector tile feature on 4.x and 5.6 too", () => {
    const tiles = buildingTiles(fakeMap([legacyRaw(14, 1, 2, square(0, 10))]));
    expect(tiles.map(t => [t.z, t.x, t.y])).toEqual([[14, 1, 2]]);
  });

  it("reads OHM's buildings layer and passes the date filter to the query on a dated map", () => {
    const filter = ["all", ["has", "start_decdate"]];
    const map = fakeMap(
      [raw(14, 1, 2, square(0, 10))],
      [{ id: "buildings_flat", source: "ohm", "source-layer": "buildings" }]
    );
    const tiles = buildingTiles(map, { filter });
    expect(map.querySourceFeatures).toHaveBeenCalledWith("ohm", { sourceLayer: "buildings", filter });
    expect(tiles).toHaveLength(1);
  });

  it("finds no buildings in a style that has none", () => {
    expect(buildingTiles(fakeMap([raw(14, 1, 2, square(0, 10))], [{ id: "water", source: "openmaptiles" }]))).toEqual(
      []
    );
  });

  it("puts a building's walls where it is on the scene", () => {
    // A scene that is exactly one tile, a pixel for each of the tile's units
    const bounds = tileBounds(14, 4700, 7700);
    const walls = wallsFromMap(fakeMap([raw(14, 4700, 7700, square(1000, 2000))]), bounds, 4096, 4096);
    expect(keys(walls)).toEqual(keys(box(1000, 1000, 2000, 2000)));
  });
});

describe("replaceBuildingWalls", () => {
  function fakeScene(walls) {
    return {
      walls,
      dimensions: { sceneX: 100, sceneY: 50 },
      deleteEmbeddedDocuments: vi.fn(async () => []),
      createEmbeddedDocuments: vi.fn(async (_type, data) => data)
    };
  }
  const made = { id: "made", flags: { [MODULE_ID]: { made: "fence" } } };
  const old = { id: "old", flags: { [MODULE_ID]: { building: true } } };
  const drawn = { id: "drawn", flags: {} };

  it("replaces the walls it made and keeps those drawn by hand, placed after the scene's padding", async () => {
    const scene = fakeScene([made, old, drawn]);
    expect(await replaceBuildingWalls(scene, [[0, 0, 10, 0]])).toBe(1);
    expect(scene.deleteEmbeddedDocuments).toHaveBeenCalledWith("Wall", ["made", "old"]);
    const [type, data] = scene.createEmbeddedDocuments.mock.calls[0];
    expect(type).toBe("Wall");
    expect(data).toEqual([
      { c: [100, 50, 110, 50], ...WALL_KINDS.building, flags: { [MODULE_ID]: { made: "building" } } }
    ]);
    expect(isMadeWall(data[0])).toBe(true);
    expect(isMadeWall(drawn)).toBe(false);
  });

  it("only takes its walls away when there are none to make", async () => {
    const scene = fakeScene([made, old, drawn]);
    expect(await replaceBuildingWalls(scene, null)).toBe(0);
    expect(scene.deleteEmbeddedDocuments).toHaveBeenCalledWith("Wall", ["made", "old"]);
    expect(scene.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it("makes many walls in batches", async () => {
    const scene = fakeScene([]);
    const walls = Array.from({ length: 4500 }, (_, i) => [i, 0, i, 10]);
    expect(await replaceBuildingWalls(scene, walls)).toBe(4500);
    expect(scene.deleteEmbeddedDocuments).not.toHaveBeenCalled();
    expect(scene.createEmbeddedDocuments.mock.calls.map(([, data]) => data.length)).toEqual([2000, 2000, 500]);
  });
});

describe("the kinds of walls", () => {
  it("knows the walls of 0.4.0 as buildings", () => {
    expect(madeKind({ flags: { [MODULE_ID]: { building: true } } })).toBe("building");
    expect(madeKind({ flags: { [MODULE_ID]: { made: "hedge" } } })).toBe("hedge");
    expect(madeKind({ flags: {} })).toBeNull();
  });

  it("gives each kind what it blocks", () => {
    expect(wallData({ c: [0, 0, 5, 0], kind: "fence" })).toMatchObject({ move: 20, sight: 0, light: 0, sound: 0 });
    expect(wallData({ c: [0, 0, 5, 0], kind: "hedge" })).toMatchObject({ move: 20, sight: 10, light: 10 });
    expect(wallData({ c: [0, 0, 5, 0], kind: "unknown" })).toMatchObject({ sight: 20 });
  });

  it("makes doors, closed or locked", () => {
    const door = wallData({ c: [0, 0, 5, 0], kind: "door", door: true }, 10, 20);
    expect(door).toMatchObject({ c: [10, 20, 15, 20], door: 1, ds: 0, flags: { [MODULE_ID]: { made: "door" } } });
    expect(wallData({ c: [0, 0, 5, 0], kind: "wall", door: true, locked: true })).toMatchObject({ door: 1, ds: 2 });
    expect(wallData([0, 0, 5, 0])).not.toHaveProperty("door");
  });
});
