import { describe, expect, it, vi } from "vitest";
import {
  barrierKind,
  barrierWalls,
  continentOf,
  cutDoors,
  DEFAULT_SERVERS,
  fetchExtras,
  metres,
  overpassQuery,
  readExtras,
  roofTest,
  samePlace,
  serverList
} from "../scripts/osm-extras.mjs";

const BOUNDS = { west: -66.92, south: 10.5, east: -66.91, north: 10.51 };

describe("the servers", () => {
  it("sends a map to its continent's server", () => {
    expect(continentOf(10.5, -66.9)).toBe("api-sa"); // Caracas
    expect(continentOf(-34.6, -58.4)).toBe("api-sa"); // Buenos Aires
    expect(continentOf(19.4, -99.1)).toBe("api-na"); // Mexico City
    expect(continentOf(40.7, -74)).toBe("api-na"); // New York
    expect(continentOf(18.5, -69.9)).toBe("api-ca"); // Santo Domingo
    expect(continentOf(9.9, -84.1)).toBe("api-ca"); // San José
    expect(continentOf(41.9, 12.5)).toBe("api"); // Rome
    expect(continentOf(64.1, -21.9)).toBe("api"); // Reykjavík
    expect(continentOf(30, 31.2)).toBe("api-af"); // Cairo
    expect(continentOf(-1.3, 36.8)).toBe("api-af"); // Nairobi
    expect(continentOf(35.7, 139.7)).toBe("api-as"); // Tokyo
    expect(continentOf(25.2, 55.3)).toBe("api-as"); // Dubai
    expect(continentOf(-33.9, 151.2)).toBe("api-oc"); // Sydney
  });

  it("lists the setting's servers in turn, for the map's continent", () => {
    expect(serverList(DEFAULT_SERVERS, { lat: 41.9, lng: 12.5 })).toEqual([
      { url: "https://ovp.dresel.systems/api/interpreter", regional: true },
      { url: "https://maps.vk.com/osm/tools/overpass/api/interpreter", regional: false },
      { url: "https://overpass.private.coffee/api/interpreter", regional: false }
    ]);
    expect(serverList(" a, b\n c ", { lat: 0, lng: 0 }).map(s => s.url)).toEqual(["a", "b", "c"]);
    expect(serverList("", { lat: 0, lng: 0 })).toEqual([]);
  });

  it("asks for the map's area", () => {
    const query = overpassQuery(BOUNDS);
    expect(query).toContain("[bbox:10.500000,-66.920000,10.510000,-66.910000]");
    expect(query).toContain('way["barrier"~"^(wall|');
    expect(query).toContain("out tags geom qt;");
  });
});

describe("fetchExtras", () => {
  const answer = (body, status = 200) => ({ ok: status < 400, status, text: async () => body });
  const data = JSON.stringify({ osm3s: { timestamp_osm_base: "2026-12-14T00:00:00Z" }, elements: [] });

  it("goes on to the next server when one fails, and says why each failed", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(answer("", 504))
      .mockResolvedValueOnce(answer("<html>The database is down</html>"))
      .mockResolvedValueOnce(answer(data));
    const result = await fetchExtras(BOUNDS, { servers: "https://a/i https://b/i https://c/i", fetcher });
    expect(result.server).toBe("https://c/i");
    expect(result.osmTime).toBe("2026-12-14T00:00:00Z");
    expect(fetcher).toHaveBeenCalledTimes(3);
    const [, init] = fetcher.mock.calls[0];
    expect(init.method).toBe("POST");
    expect(init.body.get("data")).toContain("[bbox:");
  });

  it("does not trust a continent's server that has nothing there", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(answer(data)).mockResolvedValueOnce(answer(data));
    const result = await fetchExtras(BOUNDS, { servers: "https://x/{continent}/i https://y/i", fetcher });
    expect(fetcher.mock.calls[0][0]).toBe("https://x/api-sa/i");
    expect(result.server).toBe("https://y/i");
  });

  it("fails with every server's reason", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(answer(JSON.stringify({ elements: [], remark: "runtime error: timeout" })))
      .mockRejectedValueOnce(Object.assign(new Error("aborted"), { name: "AbortError" }));
    await expect(fetchExtras(BOUNDS, { servers: "https://a/i https://b/i", fetcher })).rejects.toThrow(
      "a: runtime error: timeout; b: no answer in time"
    );
    await expect(fetchExtras(BOUNDS, { servers: "", fetcher })).rejects.toThrow("no Overpass server is set");
  });
});

describe("reading the answer", () => {
  it("reads lengths in metres only", () => {
    expect(metres("1.5")).toBe(1.5);
    expect(metres("2,5 m")).toBe(2.5);
    expect(metres("6'")).toBeNull();
    expect(metres("3 ft")).toBeNull();
    expect(metres("")).toBeNull();
    expect(metres(undefined)).toBeNull();
  });

  it("tells the kinds of barrier apart", () => {
    expect(barrierKind({ barrier: "wall" })).toBe("wall");
    expect(barrierKind({ barrier: "wall", height: "0.5" })).toBe("low-wall");
    expect(barrierKind({ barrier: "fence" })).toBe("fence");
    expect(barrierKind({ barrier: "fence", fence_type: "concrete" })).toBe("wall");
    expect(barrierKind({ barrier: "hedge" })).toBe("hedge");
    expect(barrierKind({ barrier: "bollard" })).toBeNull();
  });

  it("keeps entrances, barriers with their gates, and roofs", () => {
    const g = (lat, lon) => ({ lat, lon });
    const extras = readExtras({
      elements: [
        { type: "node", id: 1, lat: 10.5, lon: -66.9, tags: { entrance: "main" } },
        { type: "node", id: 2, lat: 10.501, lon: -66.9, tags: { entrance: "garage", locked: "yes" } },
        { type: "node", id: 3, lat: 10.502, lon: -66.902, tags: { barrier: "gate", width: "3" } },
        { type: "node", id: 4, lat: 10.502, lon: -66.904, tags: { barrier: "entrance" } },
        {
          type: "way",
          id: 5,
          tags: { barrier: "fence" },
          geometry: [g(10.502, -66.9), g(10.502, -66.902), g(10.502, -66.904), g(10.502, -66.906)]
        },
        { type: "way", id: 6, tags: { barrier: "bollard" }, geometry: [g(10.5, -66.9), g(10.5, -66.91)] },
        {
          type: "way",
          id: 7,
          tags: { building: "roof" },
          geometry: [g(10.5, -66.9), g(10.5, -66.901), g(10.501, -66.901), g(10.5, -66.9)]
        }
      ]
    });
    expect(extras.entrances).toEqual([
      { lat: 10.5, lng: -66.9, width: 1.2, locked: false },
      { lat: 10.501, lng: -66.9, width: 2.5, locked: true }
    ]);
    expect(extras.barriers).toEqual([
      {
        kind: "fence",
        points: [
          [10.502, -66.9],
          [10.502, -66.902],
          [10.502, -66.904],
          [10.502, -66.906]
        ],
        gates: [
          { i: 1, width: 3, locked: false, open: false },
          { i: 2, width: 1.5, locked: false, open: true }
        ]
      }
    ]);
    expect(extras.roofs).toHaveLength(1);
    expect(readExtras(null)).toEqual({ entrances: [], barriers: [], roofs: [] });
  });
});

describe("walls in the scene", () => {
  // One pixel is one metre; a point of the map is (lng, lat) in pixels
  const toScene = (lat, lng) => [lng, lat];
  const size = { width: 1000, height: 1000, metresPerPixel: 1 };

  it("makes a barrier's walls, with a door for a gate and a gap for an opening", () => {
    const walls = barrierWalls(
      [
        {
          kind: "fence",
          points: [
            [10, 0],
            [10, 20],
            [10, 40]
          ],
          gates: [
            { i: 1, width: 4, locked: true, open: false },
            { i: 2, width: 2, open: true }
          ]
        }
      ],
      toScene,
      size
    );
    expect(walls).toEqual([
      { c: [0, 10, 18, 10], kind: "fence" },
      { c: [18, 10, 22, 10], kind: "fence", door: true, locked: true },
      { c: [22, 10, 39, 10], kind: "fence" }
    ]);
  });

  it("makes one wall of a straight hedge mapped with a point every metre", () => {
    const points = Array.from({ length: 41 }, (_, i) => [10 + (i % 2) * 0.1, i]);
    expect(barrierWalls([{ kind: "hedge", points }], toScene, size)).toEqual([{ c: [0, 10, 40, 10], kind: "hedge" }]);
  });

  it("leaves out what is off the scene", () => {
    const walls = barrierWalls(
      [
        {
          kind: "wall",
          points: [
            [10, -50],
            [10, 50]
          ]
        }
      ],
      toScene,
      size
    );
    expect(walls).toEqual([{ c: [0, 10, 50, 10], kind: "wall" }]);
  });

  it("cuts an entrance into the nearest building wall, kept whole on it", () => {
    const walls = [
      { c: [0, 0, 100, 0], kind: "building" },
      { c: [0, 3, 100, 3], kind: "fence" }
    ];
    const { walls: out, placed } = cutDoors(walls, [{ x: 50, y: 1, width: 2, locked: false }], { reach: 2 });
    expect(placed).toBe(1);
    expect(out).toEqual([
      { c: [0, 0, 49, 0], kind: "building" },
      { c: [49, 0, 51, 0], kind: "door", door: true, locked: false },
      { c: [51, 0, 100, 0], kind: "building" },
      { c: [0, 3, 100, 3], kind: "fence" }
    ]);
    const nearEnd = cutDoors(walls, [{ x: 0, y: 0, width: 4 }], { reach: 2 }).walls;
    expect(nearEnd.slice(0, 2)).toEqual([
      { c: [0, 0, 4, 0], kind: "door", door: true, locked: false },
      { c: [4, 0, 100, 0], kind: "building" }
    ]);
  });

  it("prefers a wall that holds the whole door to a nearer sliver", () => {
    const walls = [
      { c: [0, 0, 1, 0], kind: "building" },
      { c: [1, 0, 1, 40], kind: "building" }
    ];
    const { walls: out } = cutDoors(walls, [{ x: 0.5, y: 0.5, width: 4 }], { reach: 2 });
    expect(out[0]).toEqual({ c: [0, 0, 1, 0], kind: "building" });
    expect(out[1]).toEqual({ c: [1, 0, 1, 4], kind: "door", door: true, locked: false });
    const alone = cutDoors([walls[0]], [{ x: 0.5, y: 0.5, width: 4 }], { reach: 2 }).walls;
    expect(alone).toEqual([{ c: [0, 0, 1, 0], kind: "door", door: true, locked: false }]);
  });

  it("puts an entrance in no fence, a door the GM cut in any wall, and none out of reach", () => {
    const fence = [{ c: [0, 0, 100, 0], kind: "fence" }];
    expect(cutDoors(fence, [{ x: 50, y: 0, width: 2 }], { reach: 2 }).placed).toBe(0);
    const gm = cutDoors(fence, [{ x: 50, y: 0, width: 2, any: true }], { reach: 2 }).walls;
    expect(gm[1]).toEqual({ c: [49, 0, 51, 0], kind: "fence", door: true, locked: false });
    expect(cutDoors(fence, [{ x: 50, y: 5, width: 2, any: true }], { reach: 2 }).placed).toBe(0);
  });

  it("knows a building under a roof", () => {
    const isRoof = roofTest([
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10]
      ]
    ]);
    expect(
      isRoof([
        [1, 1],
        [9, 1],
        [9, 9],
        [1, 9]
      ])
    ).toBe(true);
    expect(
      isRoof([
        [-20, -20],
        [30, -20],
        [30, 30],
        [-20, 30]
      ])
    ).toBe(false);
    expect(roofTest([])([[1, 1]])).toBe(false);
  });

  it("knows two points a metre apart as the same place", () => {
    expect(samePlace({ lat: 10.5, lng: -66.9 }, { lat: 10.500005, lng: -66.9 })).toBe(true);
    expect(samePlace({ lat: 10.5, lng: -66.9 }, { lat: 10.5001, lng: -66.9 })).toBe(false);
  });
});
