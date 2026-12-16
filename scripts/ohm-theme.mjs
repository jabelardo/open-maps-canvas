// Historical counterparts for the module's themes: the same palettes applied to OpenHistoricalMap's historical
// style. OpenHistoricalMap uses its own source-layer and layer names, so modern OpenMapTiles palette keys are
// translated to the OHM layers they stand for; a world theme written for a modern base (Crimson, Sepia) gets the
// same treatment when a date is set.
import { THEMES } from "./constants.mjs";

/** The OHM style the dual-mode themes are drawn from. */
export const OHM_BASE = "styles/ohm/historical.json";

/**
 * What each OpenMapTiles palette key means in the ported OHM Historical style: source-layer groups, layer ids, or
 * patterns of layer ids (with `*`), as `applyTheme` reads them.
 */
const SELECTORS = {
  background: ["background", "land"],
  water: ["water_areas"],
  waterway: ["water_lines"],
  landuse: [
    "landuse_areas",
    "amenity_areas",
    "place_areas",
    "other_areas",
    "water_lines_cliff_line",
    "water_lines_cliff_line_triangles",
    "water_lines_waterfall_triangle"
  ],
  landuse_cemetery: ["landuse_areas_cemetery_pattern"],
  park: [
    "landuse_areas_all_z6-12",
    "landuse_areas_z12_park_outlines",
    "landuse_areas_developed_open_space_larger_types",
    "landuse_areas_developed_open_space_smaller_types",
    "nature_reserve_fill_6-24",
    "landuse_nature_reserve_outline"
  ],
  landcover: [
    "landuse_areas_landcover_short",
    "landuse_areas_z12_landcover_tall",
    "landuse_areas_ood_and_farming",
    "landuse_areas_z12_natural",
    "landuse_areas_z12_watercover",
    "wetlands_z11_pattern",
    "landuse_areas_z12_glacier-outline",
    "landuse_areas_all_z6-12"
  ],
  building: ["buildings"],
  aeroway: ["aero*", "airports"],
  boundary: ["land_ohm_lines"],
  transportation: ["transport_lines", "transport_areas", "other_lines"],
  "*motorway*": ["*motorway*"],
  "*trunk_primary*": ["roads_*primary*"],
  "*secondary_tertiary*": ["roads_*secondary*", "roads_*tertiary*"],
  "*service_track*": ["roads_service*", "roads_track*"],
  "*path_pedestrian*": ["roads_footway*", "roads_pedestrian*", "roads_steps*", "roads_living_street*"],
  "*_casing": ["roads_*cas*"],
  road_area_pattern: ["pedestrian_area", "place_areas_square"],
  "*_rail*": ["roads_rail*", "roads_subway*"],
  place: ["place_points_centroids", "land_ohm_centroids"],
  label_city: ["city_labels_z11", "city_labels_z6"],
  label_city_capital: ["city_capital_labels_z6"],
  label_town: ["city_labels_town_z8"],
  label_other: ["city_labels_other_z11", "city_locality_labels_other_z11"],
  transportation_name: ["road_labels*"],
  water_name: ["water_areas_centroids", "water_point_labels*"],
  waterway_line_label: ["water_lines_labels*"],
  poi: [
    "buildings_points_centroids",
    "amenity_points_centroids",
    "landuse_points_centroids",
    "other_points_centroids",
    "transport_points_centroids"
  ],
  aerodrome_label: ["transport_points_labels_airports"]
};

/** The OHM layers a modern palette key stands for; none for a key OHM does not draw separately. */
function selectorsFor(key) {
  return SELECTORS[key] ?? null;
}

/**
 * A modern palette translated to OHM selectors. Group keys stay groups; modern layer ids that only exist in
 * OpenMapTiles are mapped to the OHM layers they stand for, and patterns are rewritten to OHM ids. Later entries
 * keep the last word, as in the modern palette.
 */
export function translateColours(colours = {}) {
  const out = {};
  for (const [key, colour] of Object.entries(colours)) {
    const selectors = selectorsFor(key);
    if (!selectors) continue;
    for (const selector of selectors) {
      if (selector in out) delete out[selector];
      out[selector] = colour;
    }
  }
  return out;
}

/** A modern `hide` list translated to OHM selectors, always hiding the modern hillshade layer. */
export function translateHide(hide = []) {
  const out = new Set(["ohm_landcover_hillshade"]);
  for (const key of hide) {
    const selectors = selectorsFor(key);
    if (!selectors) continue;
    for (const selector of selectors) out.add(selector);
  }
  return [...out];
}

/** Layer overrides: the background is both the background and the land fill in OHM; relief layers have no OHM twin. */
export function translateLayers(layers = {}) {
  const out = {};
  for (const [id, over] of Object.entries(layers)) {
    if (id === "natural_earth") continue;
    if (id === "background") {
      out.background = over;
      if (over?.paint) {
        const paint = { ...over.paint };
        if ("background-color" in paint) {
          paint["fill-color"] = paint["background-color"];
          delete paint["background-color"];
        }
        if ("background-opacity" in paint) {
          paint["fill-opacity"] = paint["background-opacity"];
          delete paint["background-opacity"];
        }
        out.land = { ...over, paint };
      }
      continue;
    }
    out[id] = over;
  }
  return out;
}

/** A theme written for a modern base, translated to be laid over the OHM Historical style. */
export function translateTheme(theme = {}) {
  const colours = translateColours(theme.colours);
  return {
    ...(Object.keys(colours).length ? { colours } : {}),
    ...(theme.halo ? { halo: theme.halo } : {}),
    ...(theme.layers ? { layers: translateLayers(theme.layers) } : {}),
    hide: translateHide(theme.hide)
  };
}

/** Liberty's colours over OpenFreeMap's Liberty, as a modern-style palette for translation to OHM. */
const LIBERTY_OHM_SOURCE = {
  background: "#f8f4f0",
  water: "#9ebdff",
  waterway: "#a0c8f0",
  landuse: "#ece4d8",
  landuse_cemetery: "#d3dbb8",
  park: "#d8e8c8",
  landcover: "#dce9cb",
  building: "#dedad5",
  aeroway: "#e5e4e0",
  boundary: "#9a9a9a",
  transportation: "#ffffff",
  "*motorway*": "#ffcc88",
  "*trunk_primary*": "#ffeeaa",
  "*secondary_tertiary*": "#ffeeaa",
  "*service_track*": "#ffffff",
  "*path_pedestrian*": "#ffffff",
  "*_casing": "#e9ac77",
  "*_rail*": "#bbbbbb",
  place: "#4f4f4f",
  transportation_name: "#7a7a7a",
  water_name: "#5d759e",
  waterway_line_label: "#74aee9",
  poi: "#6f6f6f",
  aerodrome_label: "#7a7a7a"
};

/** Bright's colours over OpenFreeMap's Bright, likewise. */
const BRIGHT_OHM_SOURCE = {
  background: "#f8f4f0",
  water: "#aecfe2",
  waterway: "#a0c8f0",
  landuse: "#ede7e1",
  landuse_cemetery: "#e0e4dd",
  park: "#d8e8c8",
  landcover: "#dfead2",
  building: "#f2eae2",
  aeroway: "#ffffff",
  boundary: "#a3a3b1",
  transportation: "#ffffff",
  "*motorway*": "#ffcc88",
  "*trunk_primary*": "#ffeeaa",
  "*secondary_tertiary*": "#ffeeaa",
  "*service_track*": "#ffffff",
  "*path_pedestrian*": "#ccbbaa",
  "*_casing": "#e9ac77",
  "*_rail*": "#bbbbbb",
  place: "#4f4f4f",
  transportation_name: "#7a7a7a",
  water_name: "#5d759e",
  waterway_line_label: "#74aee9",
  poi: "#6f6f6f",
  aerodrome_label: "#7a7a7a"
};

/** Each built-in modern theme's full OHM palette. */
export const OHM_PALETTES = {
  liberty: { ...translateColours(LIBERTY_OHM_SOURCE), ...translateColours(THEMES.liberty.colours) },
  bright: { ...translateColours(BRIGHT_OHM_SOURCE), ...translateColours(THEMES.bright.colours) },
  positron: translateColours(THEMES.positron.colours),
  dark: translateColours(THEMES.dark.colours),
  fiord: translateColours(THEMES.fiord.colours),
  neon: translateColours(THEMES.neon.colours)
};

/** The OHM palette, halo, layers and hide of one of the module's dual-mode themes. */
export function ohmBuiltinTheme(key) {
  const theme = THEMES[key];
  if (!theme?.dual || !OHM_PALETTES[key]) return null;
  return {
    colours: OHM_PALETTES[key],
    ...(theme.halo ? { halo: theme.halo } : {}),
    ...(theme.layers ? { layers: translateLayers(theme.layers) } : {}),
    hide: translateHide(theme.hide)
  };
}
