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
 * Map providers. Each returns a MapLibre style URL. Only keyless OpenStreetMap styles are built in;
 * a FantasyMaps provider can be added here later.
 */
export const STYLES = {
  liberty: { label: "OpenFreeMap Liberty", url: "https://tiles.openfreemap.org/styles/liberty" },
  bright: { label: "OpenFreeMap Bright", url: "https://tiles.openfreemap.org/styles/bright" },
  positron: { label: "OpenFreeMap Positron", url: "https://tiles.openfreemap.org/styles/positron" },
  dark: { label: "OpenFreeMap Dark", url: "https://tiles.openfreemap.org/styles/dark" },
  fiord: { label: "OpenFreeMap Fiord", url: "https://tiles.openfreemap.org/styles/fiord" }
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
