// Map themes: the styles the map window offers, and the ones a world or a module brings. A theme is either the
// URL of a MapLibre style, or a palette over the layers of a base style, applied here and handed to MapLibre as
// a style object. The themes built in are the module's own: palettes over OpenFreeMap's Liberty and Bright, with
// those styles' faults corrected as they are read (style-fixes.mjs) and the names on the map set in a lighter
// colour. Themes come from those, the flags of the active modules, and the world's own themes.json, in that order:
// the first to claim a key wins it.
import { loc, MODULE_ID, THEMES } from "./constants.mjs";
import { isOhmStyle } from "./ohm.mjs";
import { OHM_BASE, ohmBuiltinTheme, translateTheme } from "./ohm-theme.mjs";
import { fixStyle } from "./style-fixes.mjs";

/** Where a world keeps its own themes, beside the scene images the module makes. */
export const WORLD_FILE = "themes.json";

/** A theme's key is what a scene stores: a slug. `custom` belongs to the setting kept from before themes. */
const KEY = /^[a-z0-9][a-z0-9-]*$/;
const RESERVED = "custom";

/** An absolute URL, as against a path inside the module that brought the theme. */
const ABSOLUTE = /^[a-z][a-z0-9+.-]*:/i;

/** The paint property a colour sets, by layer type. Others are left alone: a raster is not a palette. */
const COLOUR_BY_TYPE = {
  background: "background-color",
  fill: "fill-color",
  line: "line-color",
  symbol: "text-color",
  "fill-extrusion": "fill-extrusion-color"
};

const isPlainObject = value => !!value && typeof value === "object" && !Array.isArray(value);

/** How long a style, or the world's themes file, may take to answer: a host that drops packets would otherwise hold
 *  the map window for as long as the browser waits. */
const FETCH_TIMEOUT_MS = 10000;

/** How long a style that could not be read is not asked for again, so a host that is down costs one wait, not one
 *  each time the window opens. */
const RETRY_AFTER_MS = 5 * 60 * 1000;

/* -------------------------------------------- */
/*  Colours and layers as a theme writes them   */
/* -------------------------------------------- */

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNCTIONAL = /^(?:rgba?|hsla?)\(\s*[-+0-9.%\s,/]*(?:deg|turn|rad|grad)?[-+0-9.%\s,/]*\)$/i;
const NAMED = /^[a-z]+$/i;

/**
 * Whether MapLibre can read a colour: a hex colour, rgb() or hsl(), or a CSS colour name. MapLibre refuses a whole
 * style for one colour it cannot read, so a theme's colours are checked before they reach it.
 */
export function isColour(value) {
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (HEX.test(text) || FUNCTIONAL.test(text)) return true;
  if (!NAMED.test(text)) return false;
  return globalThis.CSS?.supports ? globalThis.CSS.supports("color", text) : true;
}

/** Paint and layout properties that take a number, by the end of their name: a string there is refused. */
const NUMBER_PROPERTY = /-(?:opacity|width|blur|radius|size|gap|height|base)$/;

/** Whether a value written for a paint or layout property is one MapLibre could take for it. An expression or a
 *  function is passed on: only MapLibre can read those. */
function fitsProperty(property, value) {
  if (Array.isArray(value) || isPlainObject(value)) return true;
  if (property === "visibility") return value === "visible" || value === "none";
  if (property.endsWith("-color")) return isColour(value);
  if (NUMBER_PROPERTY.test(property)) return typeof value === "number";
  return ["string", "number", "boolean"].includes(typeof value);
}

/* -------------------------------------------- */
/*  A palette over a base style                 */
/* -------------------------------------------- */

/** The keys a layer answers to: its own id, and the source-layer it draws from. */
function keysOf(layer) {
  return layer["source-layer"] ? [layer.id, layer["source-layer"]] : [layer.id];
}

/** The layers that write a road's number on its shield, as OpenMapTiles styles name them. */
const SHIELD = /shield/;

/** A key with `*` in it names layers by their ids, as `*_casing` names every casing: `*` stands for any text. */
function patternOf(key) {
  const text = key.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*");
  return new RegExp(`^${text}$`);
}

/**
 * The colour a palette gives a layer, if any: its group's, then that of a pattern its id matches, then its own id's,
 * each more particular than the one before and taking its place.
 */
function colourFor(layer, colours, patterns) {
  // A road's number is written on its shield, an image no palette colours: a group's colour leaves it as it is
  const group = layer["source-layer"] && !SHIELD.test(layer.id) ? layer["source-layer"] : null;
  let colour = group ? colours[group] : undefined;
  for (const [pattern, value] of patterns) if (pattern.test(layer.id)) colour = value;
  return colours[layer.id] ?? colour;
}

/**
 * Apply a theme to a base style. A layer whose group (source-layer), id, or a pattern of ids is a key of `colours`
 * gets that colour, the most particular key winning: on a fill, the outline is coloured too and a pattern gives way
 * to it. `halo` is the halo of every name, a layer of `hide` is not drawn, and one of `layers` gets its paint and
 * layout as written, last. The base is not touched.
 * @param {object} base  a MapLibre style, as fetched
 * @param {object} theme  {colours, halo, layers, hide}
 * @returns {object}  a style to hand to MapLibre
 */
export function applyTheme(base, theme) {
  const style = foundry.utils.deepClone(base);
  const colours = theme.colours ?? {};
  const patterns = Object.entries(colours)
    .filter(([key]) => key.includes("*"))
    .map(([key, value]) => [patternOf(key), value]);
  const written = theme.layers ?? {};
  const hidePatterns = (theme.hide ?? []).filter(key => key.includes("*")).map(patternOf);
  const hidden = new Set((theme.hide ?? []).filter(key => !key.includes("*")));
  for (const layer of style.layers ?? []) {
    const property = COLOUR_BY_TYPE[layer.type];
    const colour = property && colourFor(layer, colours, patterns);
    if (typeof colour === "string") {
      layer.paint = { ...layer.paint, [property]: colour };
      // A fill is its colour: an outline of the old palette, or a pattern drawn over it, would undo it
      if (layer.type === "fill") {
        if (layer.paint["fill-outline-color"] !== undefined) layer.paint["fill-outline-color"] = colour;
        delete layer.paint["fill-pattern"];
      }
    }
    if (theme.halo && layer.type === "symbol" && layer.layout?.["text-field"] !== undefined)
      layer.paint = { ...layer.paint, "text-halo-color": theme.halo };
    if (keysOf(layer).some(key => hidden.has(key)) || hidePatterns.some(pattern => pattern.test(layer.id)))
      layer.layout = { ...layer.layout, visibility: "none" };
    // What a theme writes for a layer itself is applied last, so it has the last word
    const over = written[layer.id];
    if (over?.paint) layer.paint = { ...layer.paint, ...over.paint };
    if (over?.layout) layer.layout = { ...layer.layout, ...over.layout };
  }
  return style;
}

/** The keys of a theme that name no layer of the style it is applied to. */
function unmatched(theme, style) {
  const keys = new Set();
  for (const layer of style.layers ?? []) for (const key of keysOf(layer)) keys.add(key);
  const ids = (style.layers ?? []).map(layer => layer.id);
  const named = key => (key.includes("*") ? ids.some(id => patternOf(key).test(id)) : keys.has(key));
  return [
    ...Object.keys(theme.colours ?? {}).filter(k => !named(k)),
    ...(theme.hide ?? []).filter(k => !named(k)),
    ...Object.keys(theme.layers ?? {}).filter(k => !keys.has(k))
  ];
}

/* -------------------------------------------- */
/*  Base styles                                 */
/* -------------------------------------------- */

/** The base styles read this session: the same base serves every theme built on it. */
const bases = new Map();

/** Forget the base styles read: the tests ask for a style twice, and a session never needs to. */
export function clearThemeCache() {
  bases.clear();
}

/** A style is read by URL, so every way it can fail is made to name that URL in one line. */
async function loadStyle(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`${response.status}`);
    return await response.json();
  } catch (err) {
    throw new Error(`${url}: ${err.message}`);
  }
}

/** A style by URL, read once and corrected for the faults of OpenFreeMap's styles. A failure is kept for a while,
 *  then the server is asked again, in case it has come back. */
function fetchStyle(url) {
  const kept = bases.get(url);
  if (kept && !(kept.failed && Date.now() - kept.failed > RETRY_AFTER_MS)) return kept.read;
  const entry = { read: loadStyle(url).then(style => fixStyle(style)), failed: null };
  entry.read.catch(() => {
    entry.failed = Date.now();
  });
  bases.set(url, entry);
  return entry.read;
}

/** Where a style written as a path inside the module is served from. */
function moduleUrl(path) {
  return foundry.utils.getRoute(`modules/${MODULE_ID}/${path}`);
}

/** A style URL, or a module path such as styles/ohm/historical.json, made a URL; null for neither. */
function styleUrl(path) {
  if (typeof path !== "string") return null;
  if (ABSOLUTE.test(path)) return path;
  return path.startsWith("styles/") ? moduleUrl(path) : null;
}

/** Where a theme's base style is: one of the module's own themes, or a URL of its own. */
function baseUrl(entry) {
  const base = THEMES[entry.base] ? THEMES[entry.base].base : entry.base;
  const url = styleUrl(base);
  if (url) return url;
  throw new Error(`${MODULE_ID} | themes: ${entry.key}: no style called ${entry.base}`);
}

/* -------------------------------------------- */
/*  The registry                                */
/* -------------------------------------------- */

function drop(key, why) {
  console.warn(`${MODULE_ID} | themes: ${key}: ${why}`);
  return null;
}

/** The colours of a theme, as written: a key per group, a CSS colour per key. One that is not a colour is logged
 *  and left out, and the rest of the theme still draws. */
function coloursOf(value, theme) {
  if (!isPlainObject(value)) return null;
  const colours = {};
  for (const [key, colour] of Object.entries(value)) {
    if (isColour(colour)) colours[key] = colour.trim();
    else console.warn(`${MODULE_ID} | themes: ${theme}: ${key}: ${JSON.stringify(colour)} is not a colour`);
  }
  return Object.keys(colours).length ? colours : null;
}

/** The paint and layout a theme writes for layers, by layer id. A layer whose paint or layout MapLibre could not
 *  take is logged and left out, rather than costing the whole map. */
function layersOf(value, theme) {
  if (!isPlainObject(value)) return null;
  const layers = {};
  for (const [id, over] of Object.entries(value)) {
    const parts = isPlainObject(over)
      ? Object.entries(over).filter(([part]) => part === "paint" || part === "layout")
      : [];
    const bad = parts.flatMap(([part, properties]) =>
      isPlainObject(properties)
        ? Object.entries(properties)
            .filter(([property, written]) => !fitsProperty(property, written))
            .map(([property, written]) => `${part}.${property} ${JSON.stringify(written)}`)
        : [`${part} is not a list of properties`]
    );
    if (!parts.length) bad.push("neither paint nor layout");
    if (bad.length) {
      console.warn(`${MODULE_ID} | themes: ${theme}: layer ${id} left out: ${bad.join(", ")}`);
      continue;
    }
    layers[id] = Object.fromEntries(parts);
  }
  return Object.keys(layers).length ? layers : null;
}

/**
 * Read one theme as a file or a module writes it. A key is required and is a slug; a theme is either a style URL
 * or a base with a palette. Anything else is logged and left out, so a typo costs a line and not the window.
 * @param {object} raw
 * @param {string} source  "module", "world" or "builtin"
 * @param {string} [module]  the module that brought it: a url inside it is read from there
 */
function normalize(raw, source, module = null) {
  const key = String(raw?.key ?? "")
    .trim()
    .toLowerCase();
  if (!KEY.test(key)) return drop(key || raw?.key || "(no key)", "a key is a slug, such as parchment");
  if (key === RESERVED) return drop(key, `the key ${RESERVED} is kept for the setting from before themes`);
  let url = typeof raw.url === "string" ? raw.url.trim() : "";
  const base = typeof raw.base === "string" ? raw.base.trim() : "";
  if (url && module && !ABSOLUTE.test(url)) url = foundry.utils.getRoute(`modules/${module}/${url}`);
  if (!url && !base) return drop(key, "a theme is a url, or a base with colours");
  if (!url && !THEMES[base] && !ABSOLUTE.test(base)) return drop(key, `${base} is no style of this module`);
  const colours = coloursOf(raw.colours, key);
  const layers = layersOf(raw.layers, key);
  const halo =
    raw.halo === undefined || isColour(raw.halo)
      ? raw.halo
      : drop(`${key}: halo`, `${JSON.stringify(raw.halo)} is not a colour`);
  return {
    key,
    label: String(raw.label ?? raw.key),
    source,
    ...(module ? { module } : {}),
    ...(url ? { url } : {}),
    ...(base ? { base } : {}),
    ...(THEMES[base]?.dated || raw.dated ? { dated: true } : {}),
    ...(THEMES[base]?.dual ? { dual: true } : {}),
    ...(colours ? { colours } : {}),
    ...(halo ? { halo: halo.trim() } : {}),
    ...(layers ? { layers } : {}),
    ...(Array.isArray(raw.hide) ? { hide: raw.hide.map(String) } : {}),
    ...(raw.attribution ? { attribution: String(raw.attribution) } : {})
  };
}

function normalizeList(raw, source, module = null) {
  const list = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const entry = normalize(item, source, module);
    if (entry) list.push(entry);
  }
  return list;
}

/** The themes built in: what the module draws with, out of the box. */
function builtinThemes() {
  return Object.entries(THEMES).map(([key, theme]) => ({
    key,
    label: theme.label,
    source: "builtin",
    base: theme.base,
    ...(theme.dated ? { dated: true } : {}),
    ...(theme.dual ? { dual: true } : {}),
    ...(theme.colours ? { colours: theme.colours } : {}),
    ...(theme.halo ? { halo: theme.halo } : {}),
    ...(theme.layers ? { layers: theme.layers } : {}),
    ...(theme.hide ? { hide: theme.hide } : {})
  }));
}

/** The themes of the active modules: module.json → flags["open-maps-canvas"].themes. */
function moduleThemes() {
  const list = [];
  for (const mod of game.modules) {
    if (!mod.active) continue;
    list.push(...normalizeList(mod.flags?.[MODULE_ID]?.themes, "module", mod.id));
  }
  return list;
}

/** The world's own themes. No file, or one that cannot be read, is no themes: a world need not have any. */
async function worldThemes() {
  const world = game.world?.id;
  if (!world) return [];
  const url = foundry.utils.getRoute(`worlds/${world}/${MODULE_ID}/${WORLD_FILE}`);
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (response.status === 404) return [];
    if (!response.ok) {
      console.warn(`${MODULE_ID} | themes: ${url}: ${response.status}`);
      return [];
    }
    return normalizeList((await response.json())?.themes, "world");
  } catch (err) {
    console.warn(`${MODULE_ID} | themes: ${url}: ${err.message}`);
    return [];
  }
}

/** The style of the setting kept from before themes, offered as the entry `custom`. */
function legacyTheme() {
  let url = "";
  try {
    url = game.settings.get(MODULE_ID, "customStyle") ?? "";
  } catch {
    /* the setting is not registered: nothing kept from before themes */
  }
  if (!url) return null;
  return { key: RESERVED, label: loc("StyleCustom"), source: "legacy", url };
}

/** The first theme to claim a key keeps it; the ones after it are logged and left out. */
function firstOfEachKey(entries) {
  const taken = new Map();
  const list = [];
  for (const entry of entries) {
    const held = taken.get(entry.key);
    const where = entry.source + (entry.module ? ` ${entry.module}` : "");
    if (held) {
      console.warn(`${MODULE_ID} | themes: ${entry.key} is offered by ${held}, so ${where} is left out`);
      continue;
    }
    taken.set(entry.key, where);
    list.push(entry);
  }
  return list;
}

/**
 * Every theme the window may offer, in the order it shows them: the styles built in, then those of the active
 * modules, then the world's own, then the setting kept from before themes.
 * @returns {Promise<object[]>}
 */
export async function listThemes() {
  const legacy = legacyTheme();
  const entries = [...builtinThemes(), ...moduleThemes(), ...(await worldThemes()), ...(legacy ? [legacy] : [])];
  return firstOfEachKey(entries);
}

/* -------------------------------------------- */
/*  Reading a theme                             */
/* -------------------------------------------- */

/**
 * Whether a theme can be drawn, and whether its scenes can have walls. The style is read now, so a broken theme
 * is a line in the window's list rather than a scene that waits for a map that never loads.
 * @param {object} entry  a theme of listThemes()
 * @returns {Promise<{ok: boolean, reason?: string, buildings?: boolean}>}  reason is a key for loc(), to show
 *   the user why the theme is not offered
 */
export async function validateTheme(entry) {
  let style;
  try {
    style = await fetchStyle(entry.url ?? baseUrl(entry));
  } catch (err) {
    // One line: a theme that cannot be read is an expected thing, and its stack is not worth the console
    console.warn(`${MODULE_ID} | themes: ${entry.key}: ${err.message}`);
    return { ok: false, reason: "Themes.Unreachable" };
  }
  if (style?.version !== 8 || !isPlainObject(style.sources) || !style.layers?.length)
    return { ok: false, reason: "Themes.NotAStyle" };
  const dated = !!entry.dated || isOhmStyle(style);
  if (entry.url) return { ok: true, buildings: hasBuildings(style), dated };
  for (const key of unmatched(entry, style)) console.warn(`${MODULE_ID} | themes: ${entry.key}: no layer ${key}`);
  const applied = applyTheme(style, entry);
  return { ok: true, buildings: hasBuildings(applied), dated };
}

/**
 * Whether a style draws buildings: without them the scene gets no walls, whatever else it draws. The window asks
 * this of the style its map has loaded, so that it can say so rather than leave the walls box to be ticked. OHM's
 * tiles call their group `buildings`; OpenMapTiles' call it `building`.
 * @param {object} style  a MapLibre style, as read, or as a map has it loaded
 */
export function hasBuildings(style) {
  return (style?.layers ?? []).some(
    layer =>
      (layer["source-layer"] === "building" || layer["source-layer"] === "buildings") &&
      layer.layout?.visibility !== "none"
  );
}

/**
 * What MapLibre is given for a theme: the URL of a style, or a style made of the base and the palette; with the
 * credit the theme adds to the scene's, and whether it draws buildings, which a scene needs for walls.
 * @param {string} key
 * @param {object[]} [themes]  the themes, as listThemes() gave them just before: they are not read again
 * @param {object} [options]
 * @param {boolean} [options.dated]  whether a date is set: a dual-mode theme then draws OHM's Historical style
 *   with its palette translated, instead of its modern base. Left out, a dual theme is modern and a dated-only
 *   theme is dated.
 * @returns {Promise<{key: string, label: string, style: string|object, attribution: string|null,
 *   buildings: boolean, dated: boolean}|null>}  null when no theme has that key
 */
export async function themeFor(key, themes = null, { dated = null } = {}) {
  const entry = (themes ?? (await listThemes())).find(theme => theme.key === key);
  if (!entry) return null;
  const about = { key: entry.key, label: entry.label, attribution: entry.attribution ?? null };
  if (entry.url) {
    // MapLibre reads the style itself, from its URL; it is read here only to know whether it draws buildings and
    // whether it is an OHM style, and one that cannot be read is left for the map to say so
    const style = await fetchStyle(entry.url).then(
      style => style,
      () => null
    );
    return {
      ...about,
      style: entry.url,
      buildings: style ? hasBuildings(style) : true,
      dated: !!entry.dated || (style ? isOhmStyle(style) : false)
    };
  }
  const dual = !!entry.dual || !!THEMES[entry.base]?.dual;
  if ((dated ?? !!entry.dated) && dual) {
    // The same theme drawn historically: OHM's Historical layers with the theme's palette translated to them.
    const ohmBase = await fetchStyle(styleUrl(OHM_BASE));
    let style;
    if (entry.source === "builtin" && THEMES[entry.key]?.dual) {
      style = applyTheme(ohmBase, ohmBuiltinTheme(entry.key));
    } else {
      // A world theme is one palette with its base's, not two layers of paint: an entry that colours only
      // `landuse` must leave the base's parks and woodland as they were, as it does on the modern style
      const baseTheme = THEMES[entry.base]?.dual ? ohmBuiltinTheme(entry.base) : {};
      const own = translateTheme(entry);
      const baseLayers = baseTheme.layers ?? {};
      const ownLayers = own.layers ?? {};
      style = applyTheme(ohmBase, {
        colours: { ...baseTheme.colours, ...own.colours },
        ...(own.halo || baseTheme.halo ? { halo: own.halo ?? baseTheme.halo } : {}),
        ...(Object.keys(baseLayers).length || Object.keys(ownLayers).length
          ? { layers: { ...baseLayers, ...ownLayers } }
          : {}),
        hide: [...new Set([...(baseTheme.hide ?? []), ...(own.hide ?? [])])]
      });
    }
    return { ...about, style, buildings: hasBuildings(style), dated: true };
  }
  // A theme built on one of ours is laid over it, whole: what the theme writes has the last word, even a group's
  // colour over one that ours gave a single layer of that group
  const ours = THEMES[entry.base];
  const base = await fetchStyle(baseUrl(entry));
  const style = applyTheme(ours ? applyTheme(base, ours) : base, entry);
  return { ...about, style, buildings: hasBuildings(style), dated: !!entry.dated || isOhmStyle(style) };
}

/**
 * Whether an error MapLibre reports is its refusal of a style, as against a tile or an image it could not load.
 * It refuses a whole style for one fault in it, naming where the fault is: `layers[3].paint.fill-opacity: …`.
 */
export function isStyleError(error) {
  return /^(?:layers|sources|sprite|glyphs|light|sky|terrain|transition|projection|version)\b[^:]*: /.test(
    String(error?.message ?? "")
  );
}
