// Ports OpenHistoricalMap's map styles into the module: fetches the pinned upstream styles and TileJSONs, applies
// the module's corrections, and writes styles/ohm/*.json with the provenance note. Run by hand when bumping
// @openhistoricalmap/map-styles, then review the generated files and run the tests.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { guardFilter } from "../scripts/style-fixes.mjs";

/** The upstream @openhistoricalmap/map-styles version this port is derived from. */
export const UPSTREAM_VERSION = "0.9.24";

const UPSTREAM_BASE = `https://unpkg.com/@openhistoricalmap/map-styles@${UPSTREAM_VERSION}/dist`;
const TILEJSON_BASE = "https://vtiles.openhistoricalmap.org/maps";

/** The four styles, by the key the module gives them and the directory upstream uses. */
export const STYLES = [
  { key: "historical", upstream: "historical" },
  { key: "railway", upstream: "railway" },
  { key: "japanese-scroll", upstream: "japanese_scroll" },
  { key: "woodblock", upstream: "woodblock" }
];

/** The vector sources whose credit comes from their TileJSON. */
const CREDITED_SOURCES = ["ohm", "ne", "osm_land"];

/** The layer alone in a style that drew from the removed Natural Earth layer. */
const STALE_SOURCE_LAYER = "populated_places";

/** The Japanese Scroll city labels whose house icons belong to Woodblock's sprite, which is not its own. */
const JAPANESE_SCROLL_CITY_LAYERS = new Set(["city_labels_z6", "city_capital_labels"]);

/**
 * The corrections applied to a ported style, in place: the sprite name that exists only in the 18 px size, the
 * Japanese Scroll icons its sprite has not got, the comparisons on `area` that need a `has` guard, and the layer
 * whose source layer OHM no longer publishes.
 * @param {object} style  an upstream style, as read
 * @param {string} key  the module's style key
 * @returns {object}  the same style
 */
export function fixOhmStyle(style, key) {
  style.layers = (style.layers ?? []).filter(layer => layer["source-layer"] !== STALE_SOURCE_LAYER);
  for (const layer of style.layers) {
    if (layer.filter) layer.filter = guardFilter(layer.filter);
    const image = layer.layout?.["icon-image"];
    if (image === "power_tower-12") layer.layout["icon-image"] = "power_tower-18";
    if (key === "japanese-scroll" && JAPANESE_SCROLL_CITY_LAYERS.has(layer.id) && typeof image === "string") {
      if (image.startsWith("woodblock-")) delete layer.layout["icon-image"];
    }
  }
  return style;
}

/** The names in a sprite that end with a suffix, with the suffix taken off: the values that make an icon name. */
function suffixBases(spriteKeys, suffix) {
  return [...new Set([...spriteKeys].filter(key => key.endsWith(suffix)).map(key => key.slice(0, -suffix.length)))];
}

/**
 * An icon-image expression that draws an icon only when the property and suffix name an image the sprite has, and
 * draws nothing (the empty string) otherwise. OHM's upstream expressions build names from feature properties, so
 * a missing or unknown value asks for images such as `-18`, `square-18` or `crossing-18` that the sprite has not.
 */
function safeIconExpression(property, suffix, bases) {
  const value = ["coalesce", ["to-string", ["get", property]], ""];
  return ["case", ["in", value, ["literal", bases]], ["concat", value, suffix], ""];
}

/**
 * Guard the icon-image properties built from feature properties: legacy `{property}-18` strings and
 * `["concat", ["get", property], "-18"]` expressions become expressions that fall back to no icon unless the
 * resulting name exists in the style's sprite.
 * @param {object} style
 * @param {Set<string>} spriteKeys  the images the style's sprite has
 */
export function guardDynamicIcons(style, spriteKeys) {
  for (const layer of style.layers ?? []) {
    const image = layer.layout?.["icon-image"];
    if (typeof image === "string") {
      const match = /^\{([a-zA-Z0-9_]+)\}(.*)$/.exec(image);
      if (match) layer.layout["icon-image"] = safeIconExpression(match[1], match[2], suffixBases(spriteKeys, match[2]));
      continue;
    }
    if (
      Array.isArray(image) &&
      image[0] === "concat" &&
      Array.isArray(image[1]) &&
      image[1][0] === "get" &&
      typeof image[1][1] === "string" &&
      image.slice(2).every(part => typeof part === "string")
    ) {
      const suffix = image.slice(2).join("");
      layer.layout["icon-image"] = safeIconExpression(image[1][1], suffix, suffixBases(spriteKeys, suffix));
    }
  }
  return style;
}

/** The image names a style's sprite publishes. */
async function fetchSpriteKeys(style, fetchJsonWith) {
  const sprite = Array.isArray(style.sprite) ? style.sprite[0]?.url : style.sprite;
  if (typeof sprite !== "string") return new Set();
  return new Set(Object.keys(await fetchJsonWith(`${sprite}.json`)));
}

/** Give each vector source the credit its TileJSON publishes. */
export function setSourceCredits(style, credits) {
  for (const id of CREDITED_SOURCES) {
    if (style.sources?.[id] && credits[id]) style.sources[id].attribution = credits[id];
  }
  return style;
}

function provenanceNote(credits) {
  return `# OpenHistoricalMap styles

These four MapLibre styles are adapted copies of the OpenHistoricalMap styles in
[\`@openhistoricalmap/map-styles\`](https://www.npmjs.com/package/@openhistoricalmap/map-styles) version
${UPSTREAM_VERSION}, which is CC0 1.0 Universal. Upstream repository:
<https://github.com/OpenHistoricalMap/map-styles>.

They are generated by \`tools/port-ohm-styles.mjs\`; change that tool and re-run it rather than editing the JSON by
hand.

## Changes from upstream

- Historical and Railway: the \`points_powertower\` layer asks for \`power_tower-18\`, since the sprites have that
  image and not \`power_tower-12\`.
- Japanese Scroll: the two city label layers (\`city_labels_z6\`, \`city_capital_labels\`) no longer ask for the
  Woodblock house icons, which are not in Japanese Scroll's sprite.
- Every layer filter whose numeric comparison read an attribute without checking it has it is guarded with
  \`has\`, as for OpenFreeMap's styles in \`scripts/style-fixes.mjs\`.
- Icon names built from feature properties (\`{type}-18\`, \`["concat", ["get", "type"], "-18"]\`) are guarded
  against the style's sprite: an absent property or a value with no matching image draws no icon instead of
  requesting one the sprite has not got.
- Historical and Railway: the stale \`statecapital_labels_z10\` layer, drawn from \`populated_places\` which OHM's
  current TileJSON no longer lists, is removed.
- Vector sources carry the credit their TileJSON publishes:
  - \`ohm\`: ${credits.ohm ?? "(none)"}
  - \`ne\`: ${credits.ne ?? "(none)"}
  - \`osm_land\`: ${credits.osm_land ?? "(none)"}

The modern \`ohm_landcover_hillshade\` raster layer is left in place; the module's themes hide it by default and a
world theme can turn it back on.
`;
}

/** Port all four styles into styles/ohm, returning what was written. */
export async function portOhmStyles({ outDir = new URL("../styles/ohm/", import.meta.url), fetcher = fetch } = {}) {
  const fetchJsonWith = async url => {
    const response = await fetcher(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return response.json();
  };
  const credits = {};
  for (const id of CREDITED_SOURCES) {
    const tilejson = await fetchJsonWith(`${TILEJSON_BASE}/${id}.json`);
    if (tilejson.attribution) credits[id] = tilejson.attribution;
  }
  const dir = fileURLToPath(outDir);
  await mkdir(dir, { recursive: true });
  const written = [];
  for (const { key, upstream } of STYLES) {
    const style = await fetchJsonWith(`${UPSTREAM_BASE}/${upstream}/${upstream}.json`);
    fixOhmStyle(style, key);
    guardDynamicIcons(style, await fetchSpriteKeys(style, fetchJsonWith));
    setSourceCredits(style, credits);
    await writeFile(join(dir, `${key}.json`), `${JSON.stringify(style, null, 2)}\n`);
    written.push(`${key}.json`);
  }
  await writeFile(join(dir, "README.md"), provenanceNote(credits));
  written.push("README.md");
  return written;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const written = await portOhmStyles({ fetcher: fetch });
  console.log(`styles/ohm: ${written.join(", ")}`);
}
