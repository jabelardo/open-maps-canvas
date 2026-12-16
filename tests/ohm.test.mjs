import { describe, expect, it } from "vitest";
import { applyDateToMap, buildingDateFilter, dateError, isDate, isOhmStyle } from "../scripts/ohm.mjs";
import { constrainLayerToDateRange } from "../vendor/maplibre-gl-dates.mjs";

const NOW = new Date("2026-12-16T12:00:00Z");

function fakeMap() {
  const state = {};
  const filters = new Map();
  const calls = [];
  const layers = [
    { id: "background", type: "background" },
    { id: "water", type: "fill", "source-layer": "water", filter: ["==", ["get", "type"], "water"] },
    { id: "land", type: "fill", "source-layer": "land" }
  ];
  const map = {
    calls,
    getStyle: () => ({ layers }),
    getFilter: id => (filters.has(id) ? filters.get(id) : (layers.find(layer => layer.id === id)?.filter ?? null)),
    setFilter: (id, filter) => {
      filters.set(id, filter);
      calls.push(["filter", id]);
    },
    getGlobalState: () => ({ ...state }),
    setGlobalStateProperty: (name, value) => {
      state[name] = value;
      calls.push(["state", name]);
      return map;
    }
  };
  return map;
}

describe("isOhmStyle", () => {
  it("recognises OHM's tiles, by their pattern or their TileJSON", () => {
    const tiles = {
      sources: { ohm: { type: "vector", tiles: ["https://vtiles.openhistoricalmap.org/maps/ohm/{z}/{x}/{y}.pbf"] } }
    };
    const tilejson = {
      sources: { ohm: { type: "vector", url: "https://vtiles.openhistoricalmap.org/maps/ohm.json" } }
    };
    expect(isOhmStyle(tiles)).toBe(true);
    expect(isOhmStyle(tilejson)).toBe(true);
  });

  it("does not mistake an OpenMapTiles style, or a malformed style, for OHM", () => {
    const openmaptiles = {
      sources: { openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" } }
    };
    expect(isOhmStyle(openmaptiles)).toBe(false);
    expect(
      isOhmStyle({
        sources: { ne: { type: "vector", tiles: ["https://vtiles.openhistoricalmap.org/maps/ne/{z}/{x}/{y}.pbf"] } }
      })
    ).toBe(false);
    expect(isOhmStyle(null)).toBe(false);
    expect(isOhmStyle({})).toBe(false);
  });
});

describe("dates", () => {
  it("accepts years, months and days, BCE and year zero, and leap days that exist", () => {
    for (const value of [
      "1700",
      "1700-05",
      "1700-05-12",
      "-500",
      "0",
      "0000",
      "2000-02-29",
      "2026",
      "2026-12",
      "2026-12-16"
    ]) {
      expect(isDate(value, { now: NOW }), value).toBe(true);
    }
  });

  it("refuses dates that do not exist rather than letting the plugin roll them over", () => {
    for (const value of [
      "1700-13",
      "1700-00",
      "1700-02-30",
      "1700-02-29",
      "1900-02-29",
      "1700-5",
      "1700-05-1",
      "abc",
      "",
      " 1700"
    ]) {
      expect(dateError(value, { now: NOW }), value).toBe("Date.Bad");
    }
    expect(dateError(null, { now: NOW })).toBe("Date.Bad");
    expect(dateError(1700, { now: NOW })).toBe("Date.Bad");
  });

  it("refuses dates in the future on the UTC calendar, and allows today", () => {
    expect(dateError("2026-12-16", { now: NOW })).toBeNull();
    expect(dateError("2026-12-17", { now: NOW })).toBe("Date.Future");
    expect(dateError("2027", { now: NOW })).toBe("Date.Future");
    expect(dateError("2027-01", { now: NOW })).toBe("Date.Future");
  });
});

describe("applyDateToMap", () => {
  it("constrains the style's layers once, leaves the background alone, and sets the plugin's global state", () => {
    const map = fakeMap();
    applyDateToMap(map, "1700", { now: NOW });
    expect(map.calls.filter(([kind]) => kind === "filter").map(([, id]) => id)).toEqual(["water", "land"]);
    const water = map.getFilter("water");
    expect(water[0]).toBe("all");
    expect(water.at(-1)).toEqual(["==", ["get", "type"], "water"]);
    expect(JSON.stringify(water)).toContain("global-state");
    expect(map.getFilter("background")).toBeNull();
    expect(map.getGlobalState()).toMatchObject({
      maplibre_gl_dates__startDecimalYear: 1700,
      maplibre_gl_dates__endDecimalYear: 1701,
      maplibre_gl_dates__startISODate: "1700-01-01",
      maplibre_gl_dates__endISODate: "1701-01-01"
    });
  });

  it("only updates the global state on a later date, without constraining again", () => {
    const map = fakeMap();
    applyDateToMap(map, "1700", { now: NOW });
    const water = map.getFilter("water");
    const filtersBefore = map.calls.filter(([kind]) => kind === "filter").length;
    applyDateToMap(map, "1800-05", { now: NOW });
    expect(map.calls.filter(([kind]) => kind === "filter").length).toBe(filtersBefore);
    expect(map.getFilter("water")).toBe(water);
    expect(map.getGlobalState().maplibre_gl_dates__startISODate).toBe("1800-05-01");
  });

  it("keeps a full date as the instant the plugin makes of it", () => {
    const map = fakeMap();
    applyDateToMap(map, "1700-05-12", { now: NOW });
    const state = map.getGlobalState();
    expect(state.maplibre_gl_dates__startDecimalYear).toBe(state.maplibre_gl_dates__endDecimalYear);
    expect(state.maplibre_gl_dates__startISODate).toBe("1700-05-12");
    expect(state.maplibre_gl_dates__endISODate).toBe("1700-05-12");
  });

  it("refuses an invalid or future date before touching the map", () => {
    const map = fakeMap();
    expect(() => applyDateToMap(map, "1700-13", { now: NOW })).toThrow(/OMC\.Date\.Bad/);
    expect(() => applyDateToMap(map, "2999", { now: NOW })).toThrow(/OMC\.Date\.Future/);
    expect(map.calls).toEqual([]);
  });

  it("asks the building query with the plugin's own date expression", () => {
    expect(buildingDateFilter()).toEqual(constrainLayerToDateRange(null));
    expect(JSON.stringify(buildingDateFilter())).toContain("global-state");
  });
});
