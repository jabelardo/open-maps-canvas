// Corrections for OpenFreeMap's styles. They are faults of those styles rather than of this module, and they are
// applied only to a style drawn with OpenFreeMap's sprite, which is what the names and images below are about: any
// other style, even one drawn from OpenFreeMap's tiles with a sprite of its own, is left exactly as its author wrote
// it, and if OpenFreeMap corrects one of these the correction becomes a no-op. Each was checked against the styles
// and their sprite on 2026-12-16.

/** A style is OpenFreeMap's when its sprite is theirs. */
const OPENFREEMAP_SPRITE = /^https:\/\/tiles\.openfreemap\.org\/sprites\//;

/** Images the dark style asks its sprite for, which the sprite does not have. A fill that names a missing image
 *  draws nothing at all, so the pattern is dropped and the layer's own colour draws instead: woodland, which is
 *  invisible in the dark style, comes back as a flat colour. */
const MISSING = new Set(["wood-pattern"]);

/** Images the dark and fiord styles name with a hyphen where the sprite spells them with an underscore, which is
 *  why the dots beside city names are missing there. */
const SPELLING = { "circle-11": "circle_11" };

/** The comparisons that need a number: given an attribute a feature lacks, they throw "Expected value to be of type
 *  number, but found null instead", for every feature of a tile that lacks it, and the feature is left out. */
const ORDER = new Set(["<", ">", "<=", ">="]);

/** The attributes an expression reads, by name. */
function attributesIn(node) {
  if (!Array.isArray(node)) return [];
  if (node[0] === "get" && node.length === 2 && typeof node[1] === "string") return [node[1]];
  return node.flatMap(attributesIn);
}

/** The conditions a filter holds only if all of them hold: the filter itself, or those of an `all` at its top,
 *  and of an `all` among those. */
function conditionsOf(filter) {
  if (!Array.isArray(filter)) return [];
  if (filter[0] !== "all") return [filter];
  return [filter, ...filter.slice(1).flatMap(conditionsOf)];
}

/**
 * The same filter, with a check that a feature has the attribute before a comparison reads it. A comparison that
 * reads an attribute a feature lacks makes the whole filter false, with an error; the check makes it false without
 * one. So the check is added only where a false comparison makes the whole filter false, which is the filter
 * itself or a condition of an `all` at its top: elsewhere, under `any`, `!` or `case`, a false comparison need not
 * leave the feature out, and the comparison is left as it is, error and all. The checks go first, since `all`
 * stops at the first condition that does not hold. A filter already checked, by its author or by this, is left
 * as it is.
 */
export function guardFilter(filter) {
  const conditions = conditionsOf(filter);
  const checked = new Set(conditions.filter(c => c[0] === "has" && typeof c[1] === "string").map(c => c[1]));
  const needed = [];
  for (const condition of conditions) {
    if (!ORDER.has(condition[0])) continue;
    for (const key of attributesIn(condition)) {
      if (checked.has(key)) continue;
      checked.add(key);
      needed.push(["has", key]);
    }
  }
  if (!needed.length) return filter;
  return ["all", ...needed, ...(filter[0] === "all" ? filter.slice(1) : [filter])];
}

/** The same image name, or expression naming one, as the sprite spells it. */
function spelled(node) {
  if (typeof node === "string") return SPELLING[node] ?? node;
  if (Array.isArray(node)) return node.map(spelled);
  return node;
}

/** Whether an image name, or an expression naming one, asks for an image the sprite has not got. */
function asksForMissing(node) {
  if (typeof node === "string") return MISSING.has(node);
  if (Array.isArray(node)) return node.some(asksForMissing);
  return false;
}

/**
 * Correct one of OpenFreeMap's styles, in place: the names on it that the sprite spells otherwise, the images it
 * asks for that the sprite has not got, and the filters that cannot read a feature without an attribute. Anything
 * else is left as it is.
 * @param {object} style  a MapLibre style, as read
 * @returns {object}  the same style
 */
export function fixStyle(style) {
  if (!drawnWithOpenFreeMapSprite(style)) return style;
  for (const layer of style.layers ?? []) {
    if (layer.filter) layer.filter = guardFilter(layer.filter);
    for (const [where, key] of [
      [layer.paint, "fill-pattern"],
      [layer.paint, "line-pattern"],
      [layer.layout, "icon-image"]
    ]) {
      if (!where || !(key in where)) continue;
      const name = spelled(where[key]);
      if (asksForMissing(name)) delete where[key];
      else where[key] = name;
    }
  }
  return style;
}

/** A style's sprite is one URL, or a list of them with ids. */
function drawnWithOpenFreeMapSprite(style) {
  const sprite = style?.sprite;
  const urls = Array.isArray(sprite) ? sprite.map(entry => entry?.url) : [sprite];
  return urls.some(url => typeof url === "string" && OPENFREEMAP_SPRITE.test(url));
}
