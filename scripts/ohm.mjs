// OpenHistoricalMap support: recognising OHM styles, checking the date the GM gives, and applying the vendored
// maplibre-gl-dates plugin to a map. The plugin owns the date expression semantics; this module owns the stricter
// input check (real dates, no future dates) and the small helpers the rest of the module calls.
import { constrainLayerToDateRange, dateRangeFromISODate, filterByDate } from "../vendor/maplibre-gl-dates.mjs";
import { loc } from "./constants.mjs";

/** OHM's vector tileset, in the styles' sources or through its TileJSON. */
const OHM_TILES = /^https:\/\/vtiles\.openhistoricalmap\.org\/maps\/ohm(?:\.json|\/)/;

/** YYYY, YYYY-MM or YYYY-MM-DD, with an optional leading minus sign for BCE. */
const DATE = /^(-?\d{1,4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Whether a style draws from OHM's tiles. */
export function isOhmStyle(style) {
  const sources = style?.sources;
  if (!sources || typeof sources !== "object") return false;
  return Object.values(sources).some(source => {
    const urls = [
      ...(Array.isArray(source?.tiles) ? source.tiles : []),
      ...(typeof source?.url === "string" ? [source.url] : [])
    ];
    return urls.some(url => typeof url === "string" && OHM_TILES.test(url));
  });
}

function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

/**
 * What is wrong with a date the GM gave, as the suffix of a localisation key, or null when it is valid. The format
 * is the plugin's; a month and day must exist (the plugin would roll them over), and the start of the chosen range
 * may not be later than now, on the UTC calendar. A year or a month is valid while its start is today or earlier.
 * @param {string} value
 * @param {object} [options]
 * @param {Date} [options.now]  the clock, for tests
 * @returns {"Date.Bad"|"Date.Future"|null}
 */
export function dateError(value, { now = new Date() } = {}) {
  if (typeof value !== "string") return "Date.Bad";
  const match = DATE.exec(value);
  if (!match) return "Date.Bad";
  const year = Number(match[1]);
  const month = match[2] === undefined ? null : Number(match[2]);
  const day = match[3] === undefined ? null : Number(match[3]);
  if (month !== null && (month < 1 || month > 12)) return "Date.Bad";
  if (day !== null) {
    const days = month === 2 && isLeapYear(year) ? 29 : MONTH_DAYS[(month ?? 1) - 1];
    if (day < 1 || day > days) return "Date.Bad";
  }
  const range = dateRangeFromISODate(value);
  if (!range || !(range.startDate instanceof Date) || Number.isNaN(range.startDate.getTime())) return "Date.Bad";
  if (range.startDate.getTime() > now.getTime()) return "Date.Future";
  return null;
}

/** Whether a GM's, or a call's, date is one the module accepts. */
export function isDate(value, options = {}) {
  return dateError(value, options) === null;
}

/**
 * Filter a loaded map's layers by a date, through the vendored plugin. The plugin constrains the style's layers
 * once and later only updates MapLibre's global state, so a date change needs no style reload.
 * @param {maplibregl.Map} map
 * @param {string} date
 * @param {object} [options]  { now } as isDate takes it
 */
export function applyDateToMap(map, date, options = {}) {
  const problem = dateError(date, options);
  if (problem) throw new Error(loc(problem, { value: date }));
  filterByDate(map, date);
  return map;
}

/**
 * The plugin's own date expression for querying building features at the map's current date. MapLibre 5.24.2
 * evaluates a source query's filter with the style's global state, so this selects the same buildings the style
 * draws.
 */
export function buildingDateFilter() {
  return constrainLayerToDateRange(null);
}
