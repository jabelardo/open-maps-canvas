import { describe, expect, it } from "vitest";
import { fixStyle } from "../scripts/style-fixes.mjs";

const OPENFREEMAP_SPRITE = "https://tiles.openfreemap.org/sprites/ofm_f384/ofm";

/** One of OpenFreeMap's styles, drawn from their tiles with their sprite, with the three faults their styles have. */
function openFreeMapStyle(over = {}) {
  return {
    version: 8,
    sprite: OPENFREEMAP_SPRITE,
    sources: { openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
    layers: [
      {
        id: "place_city",
        type: "symbol",
        "source-layer": "place",
        layout: { "icon-image": ["step", ["zoom"], "circle-11", 9, ""] },
        paint: { "text-color": "#000000" }
      },
      {
        id: "landcover_wood",
        type: "fill",
        "source-layer": "landcover",
        paint: { "fill-color": "rgb(32,32,32)", "fill-pattern": "wood-pattern" }
      },
      { id: "landcover_grass", type: "fill", "source-layer": "landcover", paint: { "fill-pattern": "wetland_bg_11" } },
      { id: "poi_r1", type: "symbol", "source-layer": "poi", filter: [">=", ["get", "rank"], 1] },
      {
        id: "poi_r7",
        type: "symbol",
        "source-layer": "poi",
        filter: ["all", [">=", ["get", "rank"], 7], ["<", ["get", "rank"], 20], ["==", ["get", "class"], "park"]]
      },
      { id: "boundary_3", type: "line", "source-layer": "boundary", filter: ["<=", ["get", "admin_level"], 6] },
      {
        id: "poi_any",
        type: "symbol",
        "source-layer": "poi",
        filter: ["any", ["==", ["get", "class"], "park"], [">=", ["get", "rank"], 1]]
      },
      { id: "poi_not", type: "symbol", "source-layer": "poi", filter: ["!", [">=", ["get", "rank"], 1]] }
    ],
    ...over
  };
}

const layerIn = (style, id) => style.layers.find(layer => layer.id === id);

describe("fixStyle", () => {
  it("corrects the names the sprite spells otherwise, wherever an expression names them", () => {
    const style = fixStyle(openFreeMapStyle());
    expect(layerIn(style, "place_city").layout["icon-image"]).toEqual(["step", ["zoom"], "circle_11", 9, ""]);
  });

  it("drops an image the sprite has not got, so the layer's own colour draws instead of nothing", () => {
    const style = fixStyle(openFreeMapStyle());
    expect(layerIn(style, "landcover_wood").paint["fill-pattern"]).toBeUndefined();
    expect(layerIn(style, "landcover_wood").paint["fill-color"]).toBe("rgb(32,32,32)");
  });

  it("keeps a pattern the sprite does have", () => {
    expect(layerIn(fixStyle(openFreeMapStyle()), "landcover_grass").paint["fill-pattern"]).toBe("wetland_bg_11");
  });

  it("checks that a feature has an attribute before a comparison reads it, so the filter stops throwing", () => {
    const style = fixStyle(openFreeMapStyle());
    expect(layerIn(style, "poi_r1").filter).toEqual(["all", ["has", "rank"], [">=", ["get", "rank"], 1]]);
    expect(layerIn(style, "boundary_3").filter).toEqual([
      "all",
      ["has", "admin_level"],
      ["<=", ["get", "admin_level"], 6]
    ]);
  });

  it("checks once, first, among the conditions of an all, leaving the conditions as they were", () => {
    const style = fixStyle(openFreeMapStyle());
    expect(layerIn(style, "poi_r7").filter).toEqual([
      "all",
      ["has", "rank"],
      [">=", ["get", "rank"], 7],
      ["<", ["get", "rank"], 20],
      ["==", ["get", "class"], "park"]
    ]);
  });

  it("still leaves out a feature without the attribute, and no other: a missing one is not read as 0", () => {
    // The shield layers draw road_<ref_length>: read as 0, a road without one would ask for an image not there
    const shields = { id: "shield", type: "symbol", filter: ["<=", ["get", "ref_length"], 6] };
    const style = fixStyle(openFreeMapStyle({ layers: [shields] }));
    expect(JSON.stringify(style.layers[0].filter)).not.toContain("coalesce");
    expect(style.layers[0].filter).toEqual(["all", ["has", "ref_length"], ["<=", ["get", "ref_length"], 6]]);
  });

  it("leaves a comparison under any or ! as it is, where a false one need not leave the feature out", () => {
    const style = fixStyle(openFreeMapStyle());
    expect(layerIn(style, "poi_any").filter).toEqual([
      "any",
      ["==", ["get", "class"], "park"],
      [">=", ["get", "rank"], 1]
    ]);
    expect(layerIn(style, "poi_not").filter).toEqual(["!", [">=", ["get", "rank"], 1]]);
  });

  it("leaves a filter that needs no number alone", () => {
    const style = fixStyle(openFreeMapStyle());
    expect(layerIn(style, "poi_r7").filter.at(-1)).toEqual(["==", ["get", "class"], "park"]);
  });

  it("is the same correction twice: a filter already guarded is left as it is", () => {
    const once = fixStyle(openFreeMapStyle());
    const twice = fixStyle(structuredClone(once));
    expect(twice).toEqual(once);
  });

  it("leaves a style that is not drawn from OpenFreeMap's tiles exactly as its author wrote it", () => {
    const other = openFreeMapStyle({
      sprite: "https://api.maptiler.com/maps/streets/sprite",
      sources: { maptiler: { type: "vector", url: "https://api.maptiler.com/tiles" } }
    });
    const before = structuredClone(other);
    expect(fixStyle(other)).toEqual(before);
  });

  it("leaves a style of its own on OpenFreeMap's tiles alone: its sprite may well have those images", () => {
    const own = openFreeMapStyle({ sprite: "https://example.org/my-bright/sprite" });
    const before = structuredClone(own);
    expect(fixStyle(own)).toEqual(before);
  });

  it("knows OpenFreeMap's sprite in a list of sprites, and no host that only looks like theirs", () => {
    const listed = fixStyle(openFreeMapStyle({ sprite: [{ id: "default", url: OPENFREEMAP_SPRITE }] }));
    expect(layerIn(listed, "landcover_wood").paint["fill-pattern"]).toBeUndefined();
    const lookalike = openFreeMapStyle({ sprite: "https://tiles.openfreemap.org.example.com/sprites/ofm" });
    expect(fixStyle(structuredClone(lookalike))).toEqual(lookalike);
  });
});
