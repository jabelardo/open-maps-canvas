import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { detailLayers, drawnDetails } from "../scripts/map-details.mjs";
import { guardFilter } from "../scripts/style-fixes.mjs";

const KEYS = ["historical", "railway", "japanese-scroll", "woodblock"];

const readStyle = key => JSON.parse(readFileSync(new URL(`../styles/ohm/${key}.json`, import.meta.url), "utf8"));

/** Whether a filter is in the legacy syntax the plugin does not support. */
function legacyFilter(filter) {
  if (!Array.isArray(filter)) return false;
  const [op, first] = filter;
  if (["all", "any", "none", "!", "case"].includes(op)) return filter.slice(1).some(legacyFilter);
  if (["==", "!=", "<", ">", "<=", ">="].includes(op)) return !Array.isArray(first);
  // Expression `in` is [in, needle, haystack]; legacy `in` names an attribute then lists values.
  if (["in", "!in"].includes(op)) {
    if (typeof first !== "string") return false;
    return filter.length !== 3 || !Array.isArray(filter[2]);
  }
  return false;
}

describe("the ported OHM styles", () => {
  it("are MapLibre styles with expression filters only, every one already guarded", () => {
    for (const key of KEYS) {
      const style = readStyle(key);
      expect(style.version, key).toBe(8);
      expect(style.layers.length, key).toBeGreaterThan(0);
      for (const layer of style.layers) {
        if (!layer.filter) continue;
        expect(legacyFilter(layer.filter), `${key} ${layer.id}`).toBe(false);
        expect(guardFilter(structuredClone(layer.filter)), `${key} ${layer.id}`).toEqual(layer.filter);
      }
    }
  });

  it("drop the stale populated_places layers", () => {
    for (const key of KEYS) {
      const style = readStyle(key);
      expect(
        style.layers.some(layer => layer["source-layer"] === "populated_places"),
        key
      ).toBe(false);
      expect(
        style.layers.some(layer => layer.id === "statecapital_labels_z10"),
        key
      ).toBe(false);
    }
  });

  it("give every vector source the credit its TileJSON publishes", () => {
    for (const key of KEYS) {
      const style = readStyle(key);
      for (const [id, source] of Object.entries(style.sources)) {
        if (source.type === "vector") expect(source.attribution, `${key} ${id}`).toBeTruthy();
      }
      expect(style.sources.ohm.attribution, key).toContain("OpenHistoricalMap");
      expect(style.sources.ne.attribution, key).toContain("Natural Earth");
      expect(style.sources.osm_land.attribution, key).toContain("OpenStreetMap");
    }
  });

  it("guard dynamic icon names against the sprite and fall back to no icon", () => {
    for (const key of KEYS) {
      for (const layer of readStyle(key).layers) {
        const image = layer.layout?.["icon-image"];
        if (typeof image === "string") expect(image, `${key} ${layer.id}`).not.toMatch(/^\{/);
        if (Array.isArray(image)) {
          expect(image[0], `${key} ${layer.id}`).not.toBe("concat");
          if (image[0] === "case") {
            expect(image.at(-1), `${key} ${layer.id}`).toBe("");
            expect(JSON.stringify(image), `${key} ${layer.id}`).toContain('"literal"');
          } else {
            expect(image[0], `${key} ${layer.id}`).toBe("match");
          }
        }
      }
    }
    const shop = readStyle("historical").layers.find(layer => layer.id === "points_of_interest_shop");
    expect(shop.layout["icon-image"][0]).toBe("case");
    const stations = readStyle("railway").layers.find(layer => layer.id === "transport_points_centroids");
    expect(stations.layout["icon-image"][0]).toBe("case");
  });

  it("fix the power tower icon to the one the sprites have", () => {
    for (const key of ["historical", "railway"]) {
      const layer = readStyle(key).layers.find(l => l.id === "points_powertower");
      expect(layer.layout["icon-image"], key).toBe("power_tower-18");
    }
  });

  it("remove Japanese Scroll's city icons from the Woodblock atlas", () => {
    const style = readStyle("japanese-scroll");
    for (const id of ["city_labels_z6", "city_capital_labels"]) {
      const layer = style.layers.find(l => l.id === id);
      expect(layer.layout["icon-image"], id).toBeUndefined();
      expect(layer.layout["text-field"], id).toBeTruthy();
    }
    for (const layer of style.layers) {
      if (typeof layer.layout?.["icon-image"] === "string")
        expect(layer.layout["icon-image"]).not.toMatch(/^woodblock-/);
    }
  });

  it("keep the modern hillshade layer in the styles that had it, for the themes to hide", () => {
    for (const key of ["historical", "railway"]) {
      const style = readStyle(key);
      expect(
        style.layers.some(layer => layer.id === "ohm_landcover_hillshade"),
        key
      ).toBe(true);
      expect(style.sources.ohm_landcover_hillshade, key).toBeTruthy();
    }
  });

  it("offer the OHM detail groups on Historical, and none the style does not draw", () => {
    const drawn = drawnDetails(detailLayers(readStyle("historical")));
    expect([...drawn].sort()).toEqual(["boundaries", "places", "poi", "streets", "water"]);
  });

  it("record the upstream version, licence and changes", () => {
    const readme = readFileSync(new URL("../styles/ohm/README.md", import.meta.url), "utf8");
    expect(readme).toContain("@openhistoricalmap/map-styles");
    expect(readme).toContain("0.9.24");
    expect(readme).toContain("CC0");
    expect(readme).toContain("power_tower-18");
    expect(readme).toContain("populated_places");
  });
});
