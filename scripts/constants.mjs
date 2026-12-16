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
 * The themes the module offers, out of the box. Each is one of OpenFreeMap's styles, drawn from their tiles, with
 * two changes this module makes for a game map: the faults of that style are corrected when it is read
 * (style-fixes.mjs), and the names written on the map are set in a lighter colour, since OpenFreeMap's near-black
 * reads heavy under pins, tokens and walls. `colours` is keyed by source-layer (themes.mjs).
 *
 * A theme names only the groups its base style actually has: a key that matches no layer is logged and ignored.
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
  positron: {
    label: "Positron",
    base: `${OPENFREEMAP}/positron`,
    colours: {
      place: "#575757",
      transportation_name: "#828282",
      water_name: "#62789f",
      aerodrome_label: "#828282"
    }
  },
  dark: {
    label: "Dark",
    base: `${OPENFREEMAP}/dark`,
    colours: {
      // The dark style writes these in greys that all but vanish on its own background
      place: "#b9b9b9",
      transportation_name: "#9c9c9c",
      water_name: "#93a9c6"
    }
  },
  fiord: {
    label: "Fiord",
    base: `${OPENFREEMAP}/fiord`,
    colours: {
      place: "#e6ecf4",
      transportation_name: "#c3cede",
      water_name: "#9fb3d0"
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
