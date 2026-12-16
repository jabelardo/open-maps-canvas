import { describe, expect, it } from "vitest";
import {
  applyDetails,
  DETAILS,
  detailLayers,
  drawnDetails,
  FLAT,
  keptDetails,
  leftOut
} from "../scripts/map-details.mjs";

/** The layers of Liberty that draw details, and some that draw none, as OpenFreeMap's style has them. */
function liberty() {
  const layer = (id, type, group, more = {}) => ({ id, type, "source-layer": group, ...more });
  return {
    layers: [
      { id: "background", type: "background" },
      layer("water", "fill", "water"),
      layer("waterway_river", "line", "waterway"),
      layer("road_minor", "line", "transportation"),
      layer("road_one_way_arrow", "symbol", "transportation", { layout: { "icon-image": "arrow" } }),
      layer("building-3d", "fill-extrusion", "building", {
        paint: {
          "fill-extrusion-height": ["get", "render_height"],
          "fill-extrusion-base": ["get", "render_min_height"]
        }
      }),
      layer("boundary_2", "line", "boundary"),
      layer("waterway_line_label", "symbol", "waterway"),
      layer("water_name_point_label", "symbol", "water_name"),
      layer("poi_r1", "symbol", "poi"),
      layer("highway-name-minor", "symbol", "transportation_name"),
      layer("highway-shield-non-us", "symbol", "transportation_name"),
      layer("airport", "symbol", "aerodrome_label"),
      layer("label_city", "symbol", "place")
    ]
  };
}

/** A stand-in for a MapLibre map: what is set on its layers. */
function fakeMap() {
  const set = [];
  return {
    set,
    setLayoutProperty: (id, name, value) => set.push([id, name, value]),
    setPaintProperty: (id, name, value) => set.push([id, name, value])
  };
}

describe("the details of a map", () => {
  it("finds each detail by the group its layers are drawn from, whatever the theme calls them", () => {
    const byId = Object.fromEntries(detailLayers(liberty()).map(layer => [layer.id, layer.keys]));
    expect(byId).toEqual({
      road_one_way_arrow: ["oneway"],
      "building-3d": [FLAT],
      boundary_2: ["boundaries"],
      waterway_line_label: ["water"],
      water_name_point_label: ["water"],
      poi_r1: ["poi"],
      "highway-name-minor": ["streets"],
      "highway-shield-non-us": ["shields"],
      airport: ["poi"],
      label_city: ["places"]
    });
  });

  it("finds Bright's one-way arrows too, which it spells otherwise", () => {
    const style = { layers: [{ id: "road_oneway", type: "symbol", "source-layer": "transportation" }] };
    expect(detailLayers(style)[0].keys).toEqual(["oneway"]);
  });

  it("finds the details of an OpenHistoricalMap style by its source-layer groups", () => {
    const layer = (id, type, group) => ({ id, type, "source-layer": group });
    const style = {
      layers: [
        layer("background", "background", undefined),
        layer("buildings_flat", "fill", "buildings"),
        layer("road_labels_z14", "symbol", "transport_lines"),
        layer("water_areas_labels_z12", "symbol", "water_areas_centroids"),
        layer("water_lines_labels", "symbol", "water_lines"),
        layer("points_of_interest_buildings", "symbol", "buildings_points_centroids"),
        layer("city_labels_z11", "symbol", "place_points_centroids"),
        layer("state_points_labels_centroids", "symbol", "land_ohm_centroids"),
        layer("admin_country_lines_z10", "line", "land_ohm_lines"),
        layer("transport_lines_motorway", "line", "transport_lines")
      ]
    };
    const byId = Object.fromEntries(detailLayers(style).map(entry => [entry.id, entry.keys]));
    expect(byId).toEqual({
      road_labels_z14: ["streets"],
      water_areas_labels_z12: ["water"],
      water_lines_labels: ["water"],
      points_of_interest_buildings: ["poi"],
      city_labels_z11: ["places"],
      state_points_labels_centroids: ["places"],
      admin_country_lines_z10: ["boundaries"]
    });
  });

  it("offers the details a theme draws, and not one it hides or has no layer for", () => {
    const style = liberty();
    style.layers.find(layer => layer.id === "poi_r1").layout = { visibility: "none" };
    style.layers = style.layers.filter(layer => layer.id !== "boundary_2");
    const drawn = drawnDetails(detailLayers(style));
    expect(drawn.has("poi")).toBe(true); // the airport still draws it
    expect(drawn.has("boundaries")).toBe(false);
    expect(drawn.has(FLAT)).toBe(true);
    style.layers = style.layers.filter(layer => layer.id !== "airport");
    expect(drawnDetails(detailLayers(style)).has("poi")).toBe(false);
  });

  it("hides the layers of a detail left out, and shows them again as the theme has them", () => {
    const style = liberty();
    style.layers.find(layer => layer.id === "label_city").layout = { visibility: "none" };
    const layers = detailLayers(style);
    const map = fakeMap();
    applyDetails(map, layers, new Set(["poi", "places"]));
    const visibility = id => map.set.findLast(([at, name]) => at === id && name === "visibility")?.[2];
    expect(visibility("poi_r1")).toBe("none");
    expect(visibility("airport")).toBe("none");
    expect(visibility("highway-name-minor")).toBe("visible");
    applyDetails(map, layers, new Set());
    expect(visibility("poi_r1")).toBe("visible");
    // A layer the theme hides stays hidden
    expect(visibility("label_city")).toBe("none");
  });

  it("draws buildings in 3D flat, and at their own height again", () => {
    const layers = detailLayers(liberty());
    const map = fakeMap();
    applyDetails(map, layers, new Set([FLAT]));
    const paint = () =>
      Object.fromEntries(map.set.filter(([id]) => id === "building-3d").map(([, name, value]) => [name, value]));
    expect(paint()).toEqual({ "fill-extrusion-height": 0, "fill-extrusion-base": 0 });
    // Still drawn: the scene's walls are found along them
    expect(map.set.some(([id, name]) => id === "building-3d" && name === "visibility")).toBe(false);
    applyDetails(map, layers, new Set());
    expect(paint()).toEqual({
      "fill-extrusion-height": ["get", "render_height"],
      "fill-extrusion-base": ["get", "render_min_height"]
    });
  });

  it("leaves buildings in 3D out when the scene gets walls, so they lie on their walls", () => {
    expect([...leftOut(["poi"], { walls: true })].sort()).toEqual([FLAT, "poi"].sort());
    expect([...leftOut(["poi"])]).toEqual(["poi"]);
  });

  it("keeps the details a scene leaves out: known ones, each once, in the window's order", () => {
    expect(keptDetails(["shields", "nonsense", "poi", "shields"])).toEqual(["poi", "shields"]);
    expect(keptDetails(undefined)).toEqual([]);
    expect(keptDetails("poi")).toEqual([]);
  });

  it("has a string for every detail, in every language", async () => {
    const { readFileSync } = await import("node:fs");
    for (const lang of ["en", "es"]) {
      const strings = JSON.parse(readFileSync(new URL(`../lang/${lang}.json`, import.meta.url), "utf8")).OMC.Details;
      for (const { key } of DETAILS) expect(strings[key], `${lang}: ${key}`).toBeTruthy();
    }
  });
});
