export const MODULE_ID = "open-maps-canvas";

/** Pin types; each has an icon in assets/pins/. */
export const PIN_TYPES = [
  "generic",
  "town",
  "church",
  "danger",
  "tower",
  "occult",
  "anomaly",
  "archive",
  "port",
  "airport"
];

/** Whether the module made a scene, or a dataset module brought it: it is a map whose edges are known. */
export function isMapScene(scene) {
  return !!scene?.flags?.[MODULE_ID]?.bounds;
}

export function iconPath(type) {
  return `modules/${MODULE_ID}/assets/pins/${PIN_TYPES.includes(type) ? type : "generic"}.svg`;
}

/**
 * The themes the module offers, out of the box: palettes over OpenFreeMap's styles, drawn from their tiles, with
 * two changes this module makes for a game map: the faults of a style are corrected when it is read
 * (style-fixes.mjs), and the names written on the map are set in a lighter colour, since OpenFreeMap's near-black
 * reads heavy under pins, tokens and walls. `colours` is keyed by source-layer, layer id or a pattern of ids
 * (themes.mjs).
 *
 * A theme names only the layers its base style actually has: a key that matches no layer is logged and ignored.
 */
const OPENFREEMAP = "https://tiles.openfreemap.org/styles";

export const THEMES = {
  liberty: {
    label: "Liberty",
    base: `${OPENFREEMAP}/liberty`,
    colours: {
      place: "#4f4f4f",
      transportation_name: "#7a7a7a",
      water_name: "#5d759e",
      poi: "#6f6f6f",
      aerodrome_label: "#7a7a7a"
    }
  },
  bright: {
    label: "Bright",
    base: `${OPENFREEMAP}/bright`,
    colours: {
      place: "#4f4f4f",
      transportation_name: "#7a7a7a",
      water_name: "#5d759e",
      poi: "#6f6f6f",
      aerodrome_label: "#7a7a7a"
    }
  },
  // Positron, Dark and Fiord are drawn on Liberty's layers, in the colours of OpenFreeMap's style of that name, so
  // they show what Liberty shows: places and their icons, parks, school grounds, road numbers. Their own styles leave
  // those out.
  positron: {
    label: "Positron",
    base: `${OPENFREEMAP}/liberty`,
    colours: {
      background: "#f2f3f0",
      water: "#c2c8ca",
      waterway: "#c2c8ca",
      landuse: "#eaeae6",
      landuse_pitch: "#e3e7e0",
      landuse_track: "#e3e7e0",
      landuse_cemetery: "#e3e7e0",
      landuse_school: "#ece9e4",
      landuse_hospital: "#ece9e4",
      park: "#e6e9e5",
      landcover: "#dce0dc",
      landcover_sand: "#eeebe2",
      landcover_ice: "#fafafa",
      // A roof a step darker than the ground: Liberty raises its buildings, and a roof the ground's colour shows
      // only its walls
      building: "#dcdcd7",
      aeroway: "#e6e6e3",
      boundary: "#b3b3b3",
      transportation: "#ffffff",
      "*_casing": "#d5d5d5",
      "*_rail*": "#d0d0d0",
      place: "#575757",
      transportation_name: "#828282",
      water_name: "#62789f",
      waterway_line_label: "#62789f",
      poi: "#6f6f6f",
      aerodrome_label: "#828282"
    }
  },
  dark: {
    label: "Dark",
    base: `${OPENFREEMAP}/liberty`,
    colours: {
      background: "#2a2b2f",
      water: "#1b1e26",
      waterway: "#1b1e26",
      landuse: "#2e2f34",
      landuse_pitch: "#2f3a33",
      landuse_track: "#2f3a33",
      landuse_cemetery: "#2f3530",
      landuse_school: "#36333a",
      landuse_hospital: "#36333a",
      park: "#2f3a30",
      landcover: "#2d362e",
      landcover_sand: "#3a3830",
      landcover_ice: "#3a3d44",
      building: "#3b3c42",
      aeroway: "#36373d",
      boundary: "#5a5b63",
      // Roads lighter than the ground, on casings a step darker than the road
      transportation: "#55565d",
      "*_casing": "#3a3b40",
      "*_rail*": "#4f5056",
      // Names nearly white, on a dark halo
      place: "#f2f2f2",
      transportation_name: "#e6e6e6",
      water_name: "#cddcf0",
      waterway_line_label: "#cddcf0",
      poi: "#d8d8d8",
      aerodrome_label: "#d8d8d8"
    },
    halo: "rgba(0,0,0,0.7)",
    layers: {
      // The shaded relief of the world, seen far out, is drawn light: dimmed to sit on a dark map
      natural_earth: { paint: { "raster-brightness-max": 0.3 } }
    }
  },
  fiord: {
    label: "Fiord",
    base: `${OPENFREEMAP}/liberty`,
    colours: {
      background: "#45516e",
      water: "#38435c",
      waterway: "#38435c",
      landuse: "#48546f",
      landuse_pitch: "#475a6c",
      landuse_track: "#475a6c",
      landuse_cemetery: "#475a6c",
      landuse_school: "#4d5470",
      landuse_hospital: "#4d5470",
      park: "#4a5a6b",
      landcover: "#46536a",
      building: "#3a4660",
      aeroway: "#4d5975",
      boundary: "#8fa3c4",
      transportation: "#5a6688",
      "*_casing": "#4b5676",
      "*_rail*": "#3a4152",
      place: "#e6ecf4",
      transportation_name: "#c3cede",
      water_name: "#9fb3d0",
      waterway_line_label: "#9fb3d0",
      poi: "#c3cede",
      aerodrome_label: "#c3cede"
    },
    halo: "hsla(228,60%,21%,0.7)",
    layers: {
      natural_earth: { paint: { "raster-brightness-max": 0.4 } }
    }
  },
  // Neon roads on a black ground, as the art maps of a city in light have them: the larger the road, the hotter its
  // pink, each on a pink glow. Of two patterns a layer matches, the later wins: the glow comes last.
  neon: {
    label: "Neon",
    base: `${OPENFREEMAP}/liberty`,
    colours: {
      background: "#050308",
      water: "#24105c",
      waterway: "#6a2bd9",
      landuse: "#08050d",
      landuse_pitch: "#0e0a18",
      landuse_track: "#0e0a18",
      landuse_cemetery: "#0e0a18",
      landuse_school: "#120a1c",
      landuse_hospital: "#120a1c",
      park: "#0c0714",
      landcover: "#0a0612",
      building: "#1e1030",
      aeroway: "#1a0d28",
      boundary: "#7a2a8a",
      transportation: "#9b35cf",
      "*motorway*": "#ff2bd6",
      "*trunk_primary*": "#ff3aa8",
      "*secondary_tertiary*": "#e83fd0",
      "*service_track*": "#6f2fb0",
      "*path_pedestrian*": "#5a2a95",
      "*_casing": "rgba(255, 40, 200, 0.45)",
      // Squares and other areas for people on foot: dim, or they would be blocks of the roads' purple
      road_area_pattern: "#1c0f2e",
      "*_rail*": "#8a3cff",
      place: "#ffd9f4",
      label_city: "#ff6ee0",
      label_city_capital: "#ff6ee0",
      transportation_name: "#f0c2ff",
      water_name: "#c4b2ff",
      waterway_line_label: "#c4b2ff",
      poi: "#eac6ff",
      aerodrome_label: "#eac6ff"
    },
    halo: "rgba(5,3,8,0.85)",
    layers: {
      natural_earth: { paint: { "raster-brightness-max": 0.2 } }
    }
  }
};

/** Scene sizes, all 16:9. */
export const SIZES = {
  "1920x1080": [1920, 1080],
  "2560x1440": [2560, 1440],
  "3840x2160": [3840, 2160]
};

/** The map is laid out as a 1920 × 1080 CSS-pixel page and scaled up to the scene size. */
export const BASE_WIDTH = 1920;
export const BASE_HEIGHT = 1080;

export function esc(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
}

export function loc(key, data) {
  return data ? game.i18n.format(`OMC.${key}`, data) : game.i18n.localize(`OMC.${key}`);
}
