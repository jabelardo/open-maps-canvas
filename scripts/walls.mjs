// Walls from buildings: the building outlines in the map's own vector tiles become walls on the scene. They are
// read from the off-screen map that draws the scene's picture, so they lie on the buildings it shows.
//
// 1. Each tile's outlines are cut to the tile: a building across two tiles is in both, each copy reaching a little
//    past the tile's edge, and cut there the two halves meet.
// 2. The edges go to the scene's pixels, through the projection the pins use, rounded to whole pixels.
// 3. They are cut to the scene's edges, and the pieces along those edges dropped.
// 4. An edge found twice is a wall two buildings share, inside a block: neither copy is kept.
// 5. Nearly straight runs are merged, and stray pieces too short to matter are dropped.
import { MODULE_ID } from "./constants.mjs";
import { metresAcross, metresPerPixel, worldX, worldY } from "./geo.mjs";

/** Walls are made for maps this many metres across or less: a street, a neighbourhood. */
export const WALLS_MAX_METRES = 1000;

/** A run of walls bends less than this many metres from straight is merged into one wall. */
const TOLERANCE_METRES = 0.25;

/** A wall standing on its own and shorter than this many metres is dropped. */
const MIN_METRES = 0.5;

/** Whether a map with these edges is small enough for walls. A little slack covers rounding between two renders. */
export function wallsAllowed(bounds, slack = 1) {
  return metresAcross(bounds) <= WALLS_MAX_METRES * slack;
}

/* -------------------------------------------- */
/*  Geometry                                    */
/* -------------------------------------------- */

/**
 * The part of a segment inside a rectangle, or null. The ends that are inside are kept as they are.
 * @param {number[]} segment  [x0, y0, x1, y1]
 * @param {number[]} box      [xmin, ymin, xmax, ymax]
 * @returns {number[]|null}
 */
export function clipSegment([x0, y0, x1, y1], [xmin, ymin, xmax, ymax]) {
  const dx = x1 - x0,
    dy = y1 - y0;
  const p = [-dx, dx, -dy, dy];
  const q = [x0 - xmin, xmax - x0, y0 - ymin, ymax - y0];
  let t0 = 0,
    t1 = 1;
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
      continue;
    }
    const t = q[i] / p[i];
    if (p[i] < 0) {
      if (t > t1) return null;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return null;
      if (t < t1) t1 = t;
    }
  }
  const at = t => (t === 0 ? [x0, y0] : t === 1 ? [x1, y1] : [x0 + t * dx, y0 + t * dy]);
  return [...at(t0), ...at(t1)];
}

/**
 * The edges of a tile's outlines, cut to the tile. An edge on the tile's right or bottom side belongs to the next
 * tile, which has it on its left or top side: it is left to that tile, so that it is counted once.
 * @param {Array<Array<{x: number, y: number}>>} rings  outlines in the tile's units
 * @param {number} extent  the tile's size in its units
 * @returns {number[][]}  [x0, y0, x1, y1] in the tile's units
 */
export function tileEdges(rings, extent) {
  const box = [0, 0, extent, extent];
  const edges = [];
  for (const ring of rings) {
    if (ring.length < 2) continue;
    const first = ring[0],
      last = ring.at(-1);
    const points = first.x === last.x && first.y === last.y ? ring : [...ring, first];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      const edge = clipSegment([a.x, a.y, b.x, b.y], box);
      if (!edge) continue;
      const [x0, y0, x1, y1] = edge;
      if ((x0 === extent && x1 === extent) || (y0 === extent && y1 === extent)) continue;
      edges.push(edge);
    }
  }
  return edges;
}

/**
 * From a tile's units to the pixels of a scene whose picture covers the bounds.
 * @param {{z: number, x: number, y: number, extent: number}} tile
 * @returns {(px: number, py: number) => number[]}  [x, y] in the scene's pixels
 */
export function tileToScene({ z, x, y, extent }, bounds, width, height) {
  const n = 2 ** z;
  const x0 = worldX(bounds.west),
    y0 = worldY(bounds.north);
  const sx = width / (worldX(bounds.east) - x0),
    sy = height / (worldY(bounds.south) - y0);
  return (px, py) => [((x + px / extent) / n - x0) * sx, ((y + py / extent) / n - y0) * sy];
}

const pointKey = (x, y) => `${x},${y}`;

/** Distance from a point to a segment, squared. */
function distanceToSegment2([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax,
    dy = by - ay;
  const length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length2)) : 0;
  const ex = ax + t * dx - px,
    ey = ay + t * dy - py;
  return ex * ex + ey * ey;
}

/** Douglas–Peucker: the points of a line that keep it within `tolerance` of where it was. */
export function simplifyLine(points, tolerance) {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  const limit = tolerance * tolerance;
  while (stack.length) {
    const [first, last] = stack.pop();
    let far = -1,
      farthest = limit;
    for (let i = first + 1; i < last; i++) {
      const d = distanceToSegment2(points[i], points[first], points[last]);
      if (d > farthest) {
        farthest = d;
        far = i;
      }
    }
    if (far < 0) continue;
    keep[far] = 1;
    stack.push([first, far], [far, last]);
  }
  return points.filter((_, i) => keep[i]);
}

/**
 * Simplify a chain. A closed one is split at the point farthest from its start, so that both halves have two
 * distinct ends. A loop that touches no other wall may start anywhere, such as halfway along a side: then its start
 * goes too, when the line stays within `tolerance` without it.
 */
function simplifyChain(points, tolerance, loop = false) {
  const [sx, sy] = points[0];
  const [ex, ey] = points.at(-1);
  if (sx !== ex || sy !== ey || points.length < 4) return simplifyLine(points, tolerance);
  let far = 1,
    farthest = -1;
  for (let i = 1; i < points.length - 1; i++) {
    const d = (points[i][0] - sx) ** 2 + (points[i][1] - sy) ** 2;
    if (d > farthest) {
      farthest = d;
      far = i;
    }
  }
  const head = simplifyLine(points.slice(0, far + 1), tolerance);
  const tail = simplifyLine(points.slice(far), tolerance);
  const line = [...head, ...tail.slice(1)];
  // A loop of at least three corners whose start lies on the line between its neighbours
  if (loop && line.length >= 5 && distanceToSegment2(line[0], line.at(-2), line[1]) <= tolerance * tolerance) {
    return [...line.slice(1, -1), line[1]];
  }
  return line;
}

/**
 * Join segments into chains: lines that run from an end or a crossing to the next, through points where only two
 * segments meet, and loops made only of such points.
 * @param {number[][]} segments  [x0, y0, x1, y1], whole numbers
 * @returns {{points: number[][], free: boolean, loop: boolean}[]}  free: neither end touches another wall; loop: a
 *   closed line that touches no other wall
 */
function chainSegments(segments) {
  const ends = new Map();
  segments.forEach((s, i) => {
    for (const key of [pointKey(s[0], s[1]), pointKey(s[2], s[3])]) {
      if (!ends.has(key)) ends.set(key, []);
      ends.get(key).push(i);
    }
  });
  const used = new Uint8Array(segments.length);
  const walk = (start, i, loop = false) => {
    const points = [start];
    let key = pointKey(...start);
    for (;;) {
      used[i] = 1;
      const s = segments[i];
      const next = pointKey(s[0], s[1]) === key ? [s[2], s[3]] : [s[0], s[1]];
      points.push(next);
      key = pointKey(...next);
      const there = ends.get(key);
      if (there.length !== 2) break;
      const j = there[0] === i ? there[1] : there[0];
      if (used[j]) break;
      i = j;
    }
    const free = ends.get(pointKey(...points[0])).length === 1 && ends.get(key).length === 1;
    return { points, free, loop };
  };
  const chains = [];
  for (const [key, list] of ends) {
    if (list.length === 2) continue;
    const start = key.split(",").map(Number);
    for (const i of list) if (!used[i]) chains.push(walk(start, i));
  }
  // What is left are loops
  segments.forEach((s, i) => {
    if (!used[i]) chains.push(walk([s[0], s[1]], i, true));
  });
  return chains;
}

/**
 * A segment as a wall of a scene: cut to the scene and rounded to whole pixels. Null when nothing is left of it, or
 * when it runs along the scene's edge, which is the edge of the picture and not of anything on the map.
 * @param {number[]} edge  [x0, y0, x1, y1] in the scene's pixels
 * @returns {number[]|null}
 */
export function sceneSegment(edge, width, height) {
  const cut = clipSegment(edge, [0, 0, width, height]);
  if (!cut) return null;
  const [x0, y0, x1, y1] = cut.map(Math.round);
  if (x0 === x1 && y0 === y1) return null;
  if (x0 === x1 && (x0 === 0 || x0 === width)) return null;
  if (y0 === y1 && (y0 === 0 || y0 === height)) return null;
  return [x0, y0, x1, y1];
}

/**
 * Turn the edges of the buildings, in the scene's pixels, into walls.
 * @param {number[][]} edges  [x0, y0, x1, y1]
 * @param {object} options
 * @param {number} options.width       the scene's width in pixels
 * @param {number} options.height      the scene's height in pixels
 * @param {number} [options.tolerance] how far, in pixels, a merged run may stray from the walls it replaces
 * @param {number} [options.minLength] the shortest wall, in pixels, kept when it touches no other
 * @returns {number[][]}  walls, [x0, y0, x1, y1] in whole pixels
 */
export function buildWalls(edges, { width, height, tolerance = 1, minLength = 2 }) {
  const counts = new Map();
  for (const edge of edges) {
    const wall = sceneSegment(edge, width, height);
    if (!wall) continue;
    const [x0, y0, x1, y1] = wall;
    const key = x0 < x1 || (x0 === x1 && y0 < y1) ? `${x0},${y0},${x1},${y1}` : `${x1},${y1},${x0},${y0}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const segments = [];
  for (const [key, count] of counts) if (count % 2) segments.push(key.split(",").map(Number));

  const walls = new Map();
  for (const { points, free, loop } of chainSegments(segments)) {
    const line = simplifyChain(points, tolerance, loop);
    if (free) {
      let length = 0;
      for (let i = 1; i < line.length; i++)
        length += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
      if (length < minLength) continue;
    }
    for (let i = 1; i < line.length; i++) {
      const [x0, y0] = line[i - 1],
        [x1, y1] = line[i];
      if (x0 === x1 && y0 === y1) continue;
      const key = x0 < x1 || (x0 === x1 && y0 < y1) ? `${x0},${y0},${x1},${y1}` : `${x1},${y1},${x0},${y0}`;
      walls.set(key, [x0, y0, x1, y1]);
    }
  }
  return [...walls.values()];
}

/* -------------------------------------------- */
/*  The map and the scene                       */
/* -------------------------------------------- */

/** The source-layer names a style draws its building outlines from: OpenMapTiles' and OHM's. */
const BUILDING_LAYERS = ["building", "buildings"];

/**
 * The building outlines of the tiles a map has loaded, tile by tile, in each tile's units.
 * @param {maplibregl.Map} map
 * @param {object} [options]
 * @param {object|null} [options.filter]  a MapLibre filter to query the buildings with, such as the plugin's date
 *   expression on a dated map
 * @returns {{z: number, x: number, y: number, extent: number, rings: object[][]}[]}
 */
export function buildingTiles(map, { filter = null } = {}) {
  const layers = map.getStyle()?.layers ?? [];
  const layer = layers.find(l => BUILDING_LAYERS.includes(l["source-layer"]));
  if (!layer) return [];
  const sourceLayer = layer["source-layer"];
  const query = { sourceLayer, ...(filter ? { filter } : {}) };
  const tiles = new Map();
  for (const feature of map.querySourceFeatures(layer.source, query)) {
    // The public geometry is in degrees, with no tile to cut it to. MapLibre 5.24 keeps the tile coordinates on
    // the GeoJSONFeature (_z, _x, _y); older 4.x/5.x builds put them on the vector tile feature, so both are read.
    const raw = feature._vectorTileFeature;
    const z = feature._z ?? raw?._z;
    const x = feature._x ?? raw?._x;
    const y = feature._y ?? raw?._y;
    if (raw?.type !== 3 || !Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y)) continue;
    const key = `${z}/${x}/${y}`;
    if (!tiles.has(key)) tiles.set(key, { z, x, y, extent: raw.extent, rings: [] });
    tiles.get(key).rings.push(...raw.loadGeometry());
  }
  return [...tiles.values()];
}

/**
 * The walls of the buildings in a map's tiles, for a scene whose picture covers the bounds.
 * @param {object[]} tiles  as buildingTiles gives them
 * @param {object} [options]
 * @param {(ring: number[][]) => boolean} [options.skip]  whether to leave out a building, given its outline in the
 *   scene's pixels: a roof or a carport, which has no walls
 * @returns {number[][]}  [x0, y0, x1, y1] in the scene's pixels, from its top left corner
 */
export function wallsFromTiles(tiles, bounds, width, height, { skip = null } = {}) {
  const edges = [];
  for (const tile of tiles) {
    const toScene = tileToScene(tile, bounds, width, height);
    const rings = skip ? tile.rings.filter(ring => !skip(ring.map(p => toScene(p.x, p.y)))) : tile.rings;
    for (const [x0, y0, x1, y1] of tileEdges(rings, tile.extent)) {
      edges.push([...toScene(x0, y0), ...toScene(x1, y1)]);
    }
  }
  const metres = metresPerPixel(bounds, width);
  return buildWalls(edges, { width, height, tolerance: wallTolerance(metres), minLength: MIN_METRES / metres });
}

/** How far, in pixels, a simplified wall may stray from the outline it follows, on a scene of this scale. */
export function wallTolerance(metresPerPixel) {
  return Math.max(0.75, TOLERANCE_METRES / metresPerPixel);
}

/** The walls of the buildings a map shows, for a scene whose picture covers the bounds. */
export function wallsFromMap(map, bounds, width, height, options) {
  return wallsFromTiles(buildingTiles(map), bounds, width, height, options);
}

/* -------------------------------------------- */
/*  Walls on the scene                          */
/* -------------------------------------------- */

/** NONE, LIMITED and NORMAL of CONST.EDGE_SENSE_TYPES (v14), or of CONST.WALL_SENSE_TYPES (v13). */
const NONE = 0,
  LIMITED = 10,
  NORMAL = 20;

/**
 * What each kind of wall the module makes blocks: buildings, the doors in them and high garden walls block all;
 * fences and low walls only movement; hedges movement, and sight and light in part.
 */
export const WALL_KINDS = {
  building: { move: NORMAL, sight: NORMAL, light: NORMAL, sound: NORMAL },
  door: { move: NORMAL, sight: NORMAL, light: NORMAL, sound: NORMAL },
  wall: { move: NORMAL, sight: NORMAL, light: NORMAL, sound: NORMAL },
  "low-wall": { move: NORMAL, sight: NONE, light: NONE, sound: NONE },
  fence: { move: NORMAL, sight: NONE, light: NONE, sound: NONE },
  hedge: { move: NORMAL, sight: LIMITED, light: LIMITED, sound: NONE }
};

/** CONST.WALL_DOOR_TYPES.DOOR and CONST.WALL_DOOR_STATES.LOCKED. */
const DOOR = 1,
  LOCKED_STATE = 2;

/** Whether a wall is one this module made: from the buildings, or from OpenStreetMap's walls, fences and doors. */
export function isMadeWall(wall) {
  const flags = wall?.flags?.[MODULE_ID];
  return !!(flags?.made || flags?.building);
}

/** The kind of wall the module made, as WALL_KINDS names it; null for one drawn by hand. Walls of 0.4.0 are buildings. */
export function madeKind(wall) {
  const flags = wall?.flags?.[MODULE_ID];
  return flags?.made ?? (flags?.building ? "building" : null);
}

/**
 * A wall's data for the scene.
 * @param {number[]|{c: number[], kind?: string, door?: boolean, locked?: boolean}} wall  [x0, y0, x1, y1], or a
 *   wall of a kind, which may be a door, in the scene's pixels from its top left corner
 * @param {number} ox  where the scene's picture starts, after its padding
 * @param {number} oy
 */
export function wallData(wall, ox = 0, oy = 0) {
  const { c, kind = "building", door = false, locked = false } = Array.isArray(wall) ? { c: wall } : wall;
  const [x0, y0, x1, y1] = c;
  return {
    c: [x0 + ox, y0 + oy, x1 + ox, y1 + oy],
    ...(WALL_KINDS[kind] ?? WALL_KINDS.building),
    ...(door ? { door: DOOR, ds: locked ? LOCKED_STATE : 0 } : {}),
    flags: { [MODULE_ID]: { made: kind } }
  };
}

/**
 * Put the module's walls on a scene, in place of those it made before; walls drawn by hand stay. With no walls, only
 * those the module made are removed.
 * @param {Scene} scene
 * @param {Array<number[]|object>|null} walls  as wallData takes them
 * @returns {Promise<number>}  how many walls the module made on the scene
 */
export async function replaceBuildingWalls(scene, walls) {
  const old = scene.walls.filter(isMadeWall).map(w => w.id);
  if (old.length) await scene.deleteEmbeddedDocuments("Wall", old);
  if (!walls?.length) return 0;
  // The scene's picture starts after its padding
  const d = scene.dimensions ?? {};
  const data = walls.map(wall => wallData(wall, d.sceneX ?? 0, d.sceneY ?? 0));
  for (let i = 0; i < data.length; i += 2000) {
    await scene.createEmbeddedDocuments("Wall", data.slice(i, i + 2000));
  }
  return data.length;
}
