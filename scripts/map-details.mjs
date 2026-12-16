// The details a map draws over its ground, roads and buildings: names, icons, arrows, and buildings in 3D. The GM can
// leave any of them out of a scene, in the map window, and the scene keeps the choice (flags view.details), so it is
// drawn again without them. A detail is found by the group its layers are drawn from, as OpenMapTiles and
// OpenHistoricalMap styles name them, so the details work for any theme drawn from those tiles; one that no layer of
// a theme draws is not offered with it. A detail left out has its layers hidden, except buildings in 3D, which are
// drawn flat instead.

/** The layers that write a road's number on its shield, as OpenMapTiles styles name them. */
const SHIELD = /shield/;
/** The arrows of one-way streets: road_one_way_arrow in Liberty, road_oneway in Bright. */
const ONE_WAY = /one_?way/;
/** The detail drawn flat rather than hidden. */
export const FLAT = "buildings3d";

const group = layer => layer["source-layer"];
const writes = layer => layer.type === "symbol";
const POI = [
  "poi",
  "aerodrome_label",
  "buildings_points_centroids",
  "landuse_points_centroids",
  "amenity_points_centroids",
  "other_points_centroids",
  "transport_points_centroids"
];
const PLACES = ["place", "place_points_centroids", "land_ohm_centroids"];
const STREETS = ["transportation_name", "transport_lines"];
const WATER = ["water_name", "waterway", "water_areas_centroids", "water_lines"];
const BOUNDARIES = ["boundary", "land_ohm_lines"];

/** The details, in the order the window lists them, each with the layers that draw it. */
export const DETAILS = [
  { key: "poi", draws: layer => POI.includes(group(layer)) },
  { key: "places", draws: layer => PLACES.includes(group(layer)) },
  {
    key: "streets",
    draws: layer => writes(layer) && STREETS.includes(group(layer)) && !SHIELD.test(layer.id)
  },
  {
    key: "shields",
    draws: layer => writes(layer) && group(layer) === "transportation_name" && SHIELD.test(layer.id)
  },
  { key: "water", draws: layer => writes(layer) && WATER.includes(group(layer)) },
  { key: "oneway", draws: layer => writes(layer) && ONE_WAY.test(layer.id) },
  { key: "boundaries", draws: layer => BOUNDARIES.includes(group(layer)) },
  { key: FLAT, draws: layer => layer.type === "fill-extrusion" && group(layer) === "building" }
];

const KEYS = new Set(DETAILS.map(detail => detail.key));

/**
 * The layers of a style that draw a detail, as the style has them before any detail is left out: what each draws,
 * whether the theme shows it, and for a building in 3D, its heights.
 * @param {object} style  a MapLibre style, as the map has it loaded
 * @returns {object[]}  {id, keys, visibility, height, base}
 */
export function detailLayers(style) {
  const layers = [];
  for (const layer of style?.layers ?? []) {
    const keys = DETAILS.filter(detail => detail.draws(layer)).map(detail => detail.key);
    if (!keys.length) continue;
    layers.push({
      id: layer.id,
      keys,
      visibility: layer.layout?.visibility ?? "visible",
      height: layer.paint?.["fill-extrusion-height"] ?? null,
      base: layer.paint?.["fill-extrusion-base"] ?? null
    });
  }
  return layers;
}

/** The details a style draws: those with a layer that the theme shows. */
export function drawnDetails(layers) {
  return new Set(layers.filter(layer => layer.visibility !== "none").flatMap(layer => layer.keys));
}

/**
 * The details left out of a map: those the GM left out, as a scene keeps them, and buildings in 3D when the scene gets
 * walls. Walls follow a building's outline on the ground, and a 3D building's roof is drawn away from its outline, the
 * more so the taller it is and the farther from the centre: drawn flat, the building lies on its walls.
 * @param {string[]} [details]  the keys of the details left out; any other is ignored
 * @param {object} [options]
 * @param {boolean} [options.walls]  whether the scene gets walls
 * @returns {Set<string>}
 */
export function leftOut(details, { walls = false } = {}) {
  const out = new Set((Array.isArray(details) ? details : []).filter(key => KEYS.has(key)));
  if (walls) out.add(FLAT);
  return out;
}

/** The keys of the details left out, as a scene keeps them: known ones only, each once, in the window's order. */
export function keptDetails(details) {
  const out = leftOut(details);
  return DETAILS.map(detail => detail.key).filter(key => out.has(key));
}

/**
 * Leave details out of a map, or put them back: a layer is hidden while a detail it draws is left out, and shown as
 * the theme has it otherwise; a building in 3D is drawn flat, then at its own height again.
 * @param {object} map  a MapLibre map, with its style loaded
 * @param {object[]} layers  as detailLayers() gave them, for the style the map has loaded
 * @param {Set<string>} out  as leftOut() gives it
 */
export function applyDetails(map, layers, out) {
  for (const layer of layers) {
    const left = layer.keys.some(key => out.has(key));
    if (layer.keys.includes(FLAT)) {
      map.setPaintProperty(layer.id, "fill-extrusion-height", left ? 0 : layer.height);
      map.setPaintProperty(layer.id, "fill-extrusion-base", left ? 0 : layer.base);
    } else {
      map.setLayoutProperty(layer.id, "visibility", left ? "none" : layer.visibility);
    }
  }
}
