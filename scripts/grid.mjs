// The grid of a map scene. With no grid, the ruler measures in metres or kilometres, whatever the scale. With squares
// for tokens, the GM chooses the square in the map window, the game system's to begin with, and the map is drawn at
// the scale that makes it a whole number of the scene's pixels, so that the grid lies true on the map and a token of
// one square is as large as a person on it. Games measure in squares of their own, 5 ft in some, 2 m in others,
// whatever their Foundry system says. Tokens need squares of some size on the screen: the map must be close enough.
import { metresPerPixel } from "./geo.mjs";

/** The grids a map scene may have. */
export const GRIDS = ["none", "square"];

/** The smallest square, in the scene's pixels, that tokens can be placed on. */
export const MIN_SQUARE_PX = 40;

/** The largest square, in the scene's pixels: past it, a token of one square fills the screen. */
export const MAX_SQUARE_PX = 300;

/** Whether tokens can be placed on squares of this size; within half a pixel, which the scene rounds away. */
export function squareFits(px) {
  return px >= MIN_SQUARE_PX - 0.5 && px <= MAX_SQUARE_PX + 0.5;
}

/** The size a square must have, of those tokens can be placed on, nearest to the one it would have. */
export function fitSquare(px) {
  return Math.min(MAX_SQUARE_PX, Math.max(MIN_SQUARE_PX, px));
}

/** The units of length the module knows, by their short names as Foundry shows them, in metres. */
const UNIT_METRES = { m: 1, ft: 0.3048, yd: 0.9144, km: 1000, mi: 1609.344 };

/** The names those units go by, in English and Spanish. */
const UNIT_NAMES = {
  m: ["m", "metre", "metres", "meter", "meters", "metro", "metros"],
  ft: ["ft", "foot", "feet", "pie", "pies"],
  yd: ["yd", "yard", "yards", "yarda", "yardas"],
  km: ["km", "kilometre", "kilometres", "kilometer", "kilometers", "kilómetro", "kilómetros"],
  mi: ["mi", "mile", "miles", "milla", "millas"]
};

/** The short name of a unit of length, or null for one the module does not know. */
export function lengthUnit(name) {
  const key = String(name ?? "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");
  return Object.keys(UNIT_NAMES).find(unit => UNIT_NAMES[unit].includes(key)) ?? null;
}

/**
 * The square of the game system: its distance and units, and how many metres that is. A system that measures in
 * something else than a length, or in nothing, gets squares of 1.5 m.
 * @param {object} [grid]  the system's grid, {distance, units}
 * @returns {{distance: number, units: string, metres: number}}
 */
export function systemSquare(grid = globalThis.game?.system?.grid) {
  const units = String(grid?.units ?? "").trim();
  const unit = lengthUnit(units);
  const distance = Number(grid?.distance);
  if (unit && distance > 0) return { distance, units, metres: distance * UNIT_METRES[unit] };
  return { distance: 1.5, units: "m", metres: 1.5 };
}

/**
 * A square written as a GM writes it: "2 m", "5 ft", "1,5 m", "2 metros".
 * @returns {{distance: number, units: string, metres: number}|null}  null for an empty text, or one not understood
 */
export function parseSquare(text) {
  const m = String(text ?? "")
    .trim()
    .match(/^(\d+(?:[.,]\d+)?)\s*([\p{L}.]+)$/u);
  if (!m) return null;
  const distance = Number(m[1].replace(",", "."));
  const units = lengthUnit(m[2]);
  if (!units || !(distance > 0)) return null;
  return { distance, units, metres: distance * UNIT_METRES[units] };
}

/**
 * A square as the map window and a scene's flags keep it: a text such as "2 m", or {distance, units}.
 * @returns {{distance: number, units: string, metres: number}|null}  null for none, or one not understood
 */
export function squareOf(value) {
  if (value && typeof value === "object") return parseSquare(`${value.distance} ${value.units}`);
  return parseSquare(value);
}

/** A square as people read it: "2 m", "5 ft". */
export function describeSquare({ distance, units }) {
  return `${distance} ${units}`;
}

/**
 * How many of the scene's pixels a square is, on a map of these bounds drawn `width` pixels wide.
 * @param {object} bounds
 * @param {number} width
 * @param {number} metres  the square's side
 */
export function squarePixels(bounds, width, metres) {
  return metres / metresPerPixel(bounds, width);
}

/**
 * The zoom that makes a square a whole number of pixels, and that number: the map is drawn a little closer or
 * farther, by less than one pixel in a square.
 * @param {number} zoom  the zoom of the view
 * @param {number} px  the square, in the scene's pixels, at that zoom
 * @returns {{zoom: number, size: number}}
 */
export function snapToSquares(zoom, px) {
  const size = Math.round(fitSquare(px));
  return { zoom: zoom + Math.log2(size / px), size };
}

/**
 * The scene's grid with no squares: none drawn, `size` pixels a unit of the ruler, in metres or kilometres.
 * @param {object} bounds
 * @param {number} width  the scene's width
 * @param {number} [size]
 */
export function rulerGrid(bounds, width, size = 100) {
  const metres = metresPerPixel(bounds, width) * size;
  const km = metres >= 1000;
  return {
    type: CONST.GRID_TYPES.GRIDLESS,
    size,
    distance: Number((km ? metres / 1000 : metres).toPrecision(4)),
    units: km ? "km" : "m"
  };
}

/**
 * The scene's grid of squares for tokens.
 * @param {number} size  a square, in pixels
 * @param {object} [square]  the square, as squareOf gives it; the game system's by default
 */
export function squareGrid(size, square = systemSquare()) {
  return { type: CONST.GRID_TYPES.SQUARE, size, distance: square.distance, units: square.units };
}
