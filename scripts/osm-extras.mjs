// The OpenStreetMap extras of a scene with walls: doors at the buildings' entrances, garden walls, fences and hedges
// with their gates, and no walls for roofs and carports. The map's tiles have none of these, so they come from an
// Overpass API server, asked once for the scene's area while its picture is drawn. Public servers are often busy or
// down: several are tried in turn, and the answer is kept on the scene, so that drawing it again asks nothing. When
// no server answers, the scene still gets the walls of its buildings.
import { MODULE_ID } from "./constants.mjs";
import { metresPerPixel, project } from "./geo.mjs";
import { sceneSegment, simplifyLine, wallsFromTiles, wallTolerance } from "./walls.mjs";

/**
 * The servers tried, in turn. `{continent}` is the part of the address of dresel.systems' servers for the map's
 * continent: they answer in a second or two, with yesterday's data. The main server, overpass-api.de, asks apps
 * that only read the map not to use it, so it is not in the list; a GM may add it, or a server of their own.
 */
export const DEFAULT_SERVERS = [
  "https://ovp.dresel.systems/{continent}/interpreter",
  "https://maps.vk.com/osm/tools/overpass/api/interpreter",
  "https://overpass.private.coffee/api/interpreter"
].join(" ");

/** How long a server has to answer, in seconds. */
const QUERY_SECONDS = 40;

/** The barriers that become walls, and those on them that become doors or gaps. */
const BARRIERS = ["wall", "city_wall", "retaining_wall", "fence", "railing", "guard_rail", "hedge"];
const GATES = ["gate", "lift_gate", "swing_gate", "sliding_gate", "door", "entrance"];

/** Fences of these kinds are solid: they block sight as a wall does. */
const SOLID_FENCES = new Set(["board", "brick", "concrete", "panel", "stone", "wall"]);

/** A wall lower than this many metres blocks movement but not sight. */
const LOW_WALL = 1.2;

/** Default widths in metres: a door, a garage door, a gate, an opening in a barrier. */
const WIDTHS = { door: 1.2, garage: 2.5, gate: 2, opening: 1.5 };

/** How far from a wall, in metres, an entrance may be and still become a door in it. */
const DOOR_REACH = 1.5;

/* -------------------------------------------- */
/*  Asking a server                             */
/* -------------------------------------------- */

export function registerExtrasSettings() {
  game.settings.register(MODULE_ID, "overpassServers", {
    name: "OMC.Settings.OverpassServers.Name",
    hint: "OMC.Settings.OverpassServers.Hint",
    scope: "world",
    config: true,
    type: String,
    default: DEFAULT_SERVERS
  });
}

/**
 * The part of the address of dresel.systems' server for the continent a point is on: api (Europe), api-na, api-ca
 * (Central America and the Caribbean), api-sa, api-as, api-af or api-oc. The boxes are rough: a map near the edge of
 * two continents may go to the wrong one, which has nothing there, and the next server is asked instead.
 */
export function continentOf(lat, lng) {
  if (lng < -25) {
    if (lat < 0 || (lat < 7.2 && lng > -82) || (lat < 12.6 && lng > -77.2)) return "api-sa";
    if (lat < 27 && lng > -92.5) return "api-ca";
    return "api-na";
  }
  if (lng < 60 && (lat >= 36 || (lat >= 34.5 && lng >= 12 && lng < 35))) return "api";
  if (lng < 52 && lat < 37.5 && !(lng > 34.5 && lat > 12)) return "api-af";
  if ((lat < -10 && lng >= 110) || (lat < 0 && lng >= 141) || lng >= 165 || lng < -168) return "api-oc";
  return "api-as";
}

/**
 * The servers of the setting, in order, for a map centred on a point. Addresses are separated by spaces or commas.
 * @returns {{url: string, regional: boolean}[]}  regional: a continent's server, whose empty answer proves nothing
 */
export function serverList(setting, { lat, lng }) {
  return String(setting ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(url => ({ url: url.replaceAll("{continent}", continentOf(lat, lng)), regional: url.includes("{continent}") }));
}

/** The Overpass query for the extras inside the bounds. */
export function overpassQuery({ south, west, north, east }) {
  const bbox = [south, west, north, east].map(v => v.toFixed(6)).join(",");
  return `[out:json][timeout:${QUERY_SECONDS}][bbox:${bbox}];
/* open-maps-canvas, a Foundry VTT module: doors, garden walls and fences for a map scene */
(
  node["entrance"];
  way["barrier"~"^(${BARRIERS.join("|")})$"];
  node["barrier"~"^(${GATES.join("|")})$"];
  way["building"~"^(roof|carport)$"];
);
out tags geom qt;`;
}

/**
 * Ask the servers, in turn, for the extras inside the bounds.
 * @param {object} bounds
 * @param {object} [options]
 * @param {string} [options.servers]  the setting's list
 * @param {Function} [options.fetcher]
 * @param {number} [options.timeout]  how long each server has, in milliseconds
 * @returns {Promise<{data: object, server: string, osmTime: string|null}>}
 * @throws {Error}  when no server answers, saying why for each
 */
export async function fetchExtras(
  bounds,
  { servers, fetcher = globalThis.fetch, timeout = (QUERY_SECONDS + 5) * 1000 } = {}
) {
  const centre = { lat: (bounds.north + bounds.south) / 2, lng: (bounds.east + bounds.west) / 2 };
  const failures = [];
  for (const { url, regional } of serverList(servers, centre)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      // A form body keeps the request simple: no preflight, which some servers do not answer
      const body = new URLSearchParams({ data: overpassQuery(bounds) });
      const response = await fetcher(url, { method: "POST", body, signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = await response.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        // A server whose database is down still answers 200, with a page saying so
        throw new Error("the answer is not data");
      }
      if (!Array.isArray(json.elements)) throw new Error("the answer has no elements");
      if (/error/i.test(json.remark ?? "")) throw new Error(json.remark);
      if (regional && !json.elements.length) throw new Error("nothing there: another continent?");
      return { data: readExtras(json), server: url, osmTime: json.osm3s?.timestamp_osm_base ?? null };
    } catch (err) {
      const host = URL.canParse(url) ? new URL(url).host : url;
      failures.push(`${host}: ${err.name === "AbortError" ? "no answer in time" : err.message}`);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(failures.length ? failures.join("; ") : "no Overpass server is set");
}

/* -------------------------------------------- */
/*  Reading the answer                          */
/* -------------------------------------------- */

/** A length in metres from a tag such as "1.5" or "1.5 m"; null for feet, or for nothing usable. */
export function metres(value) {
  const text = String(value ?? "").trim();
  if (!text || /'|"|ft|feet/i.test(text)) return null;
  const n = Number.parseFloat(text.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** The kind of wall a barrier makes, as WALL_KINDS names it, or null. */
export function barrierKind(tags = {}) {
  const barrier = tags.barrier;
  if (barrier === "hedge") return "hedge";
  if (["fence", "railing", "guard_rail"].includes(barrier)) return SOLID_FENCES.has(tags.fence_type) ? "wall" : "fence";
  if (["wall", "city_wall", "retaining_wall"].includes(barrier)) {
    const height = metres(tags.height);
    return height !== null && height < LOW_WALL ? "low-wall" : "wall";
  }
  return null;
}

const round7 = v => Math.round(v * 1e7) / 1e7;

/**
 * What the module keeps of an Overpass answer: points as [lat, lng], widths in metres.
 * @returns {{entrances: object[], barriers: object[], roofs: number[][][]}}
 *   entrances: {lat, lng, width, locked}; barriers: {kind, points, gates: {i, width, locked, open}[]}, a gate being
 *   at a point of its barrier; roofs: outlines of roofs and carports
 */
export function readExtras(json) {
  const gates = new Map();
  for (const e of json?.elements ?? []) {
    if (e.type === "node" && GATES.includes(e.tags?.barrier)) gates.set(`${e.lat},${e.lon}`, e.tags);
  }
  const entrances = [],
    barriers = [],
    roofs = [];
  for (const e of json?.elements ?? []) {
    const tags = e.tags ?? {};
    if (e.type === "node" && tags.entrance) {
      entrances.push({
        lat: round7(e.lat),
        lng: round7(e.lon),
        width: metres(tags.width) ?? (tags.entrance === "garage" ? WIDTHS.garage : WIDTHS.door),
        locked: tags.locked === "yes"
      });
      continue;
    }
    if (e.type !== "way" || !Array.isArray(e.geometry)) continue;
    const geometry = e.geometry.filter(g => Number.isFinite(g?.lat) && Number.isFinite(g?.lon));
    if (geometry.length < 2) continue;
    const points = geometry.map(g => [round7(g.lat), round7(g.lon)]);
    if (tags.building === "roof" || tags.building === "carport") {
      if (points.length >= 4) roofs.push(points);
      continue;
    }
    const kind = barrierKind(tags);
    if (!kind) continue;
    const onIt = [];
    geometry.forEach((g, i) => {
      const gate = gates.get(`${g.lat},${g.lon}`);
      if (!gate) return;
      const open = gate.barrier === "entrance";
      onIt.push({
        i,
        width: metres(gate.width) ?? (open ? WIDTHS.opening : WIDTHS.gate),
        locked: gate.locked === "yes",
        open
      });
    });
    barriers.push({ kind, points, gates: onIt });
  }
  return { entrances, barriers, roofs };
}

/* -------------------------------------------- */
/*  Geometry, in the scene's pixels             */
/* -------------------------------------------- */

/** Whether a point is inside a polygon. */
export function pointInPolygon([x, y], polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i],
      [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A polygon's area. */
export function polygonArea(polygon) {
  let twice = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    twice += polygon[j][0] * polygon[i][1] - polygon[i][0] * polygon[j][1];
  }
  return Math.abs(twice) / 2;
}

/**
 * Whether a building's outline is a roof or a carport: its middle is inside one, and it is not much larger. The tiles'
 * outlines are those of OpenStreetMap a little simplified, and a building cut by two tiles is in both, as two parts.
 * @param {number[][][]} roofs  outlines in the scene's pixels
 * @returns {(ring: number[][]) => boolean}
 */
export function roofTest(roofs) {
  const known = roofs.map(polygon => ({ polygon, area: polygonArea(polygon) }));
  return ring => {
    if (!known.length || ring.length < 3) return false;
    const middle = [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
    const area = polygonArea(ring);
    return known.some(r => area <= r.area * 1.5 && pointInPolygon(middle, r.polygon));
  };
}

/** The point at a distance along a line, given the distances of its points from its start. */
function pointAlong(points, along, s) {
  for (let i = 1; i < points.length; i++) {
    if (s > along[i] && i < points.length - 1) continue;
    const span = along[i] - along[i - 1];
    const t = span ? Math.min(1, Math.max(0, (s - along[i - 1]) / span)) : 0;
    return [
      points[i - 1][0] + t * (points[i][0] - points[i - 1][0]),
      points[i - 1][1] + t * (points[i][1] - points[i - 1][1])
    ];
  }
  return points[0];
}

/** The part of a line between two distances along it, with the points between. */
function lineBetween(points, along, s0, s1) {
  const part = [pointAlong(points, along, s0)];
  for (let i = 1; i < points.length - 1; i++) if (along[i] > s0 && along[i] < s1) part.push(points[i]);
  part.push(pointAlong(points, along, s1));
  return part;
}

/**
 * The walls of the barriers: garden walls, fences and hedges, with a door for each gate, of the barrier's kind, and a
 * gap for each opening. Each stretch between gates is simplified as the outlines of the buildings are, so that a hedge
 * mapped with a point every metre does not make a wall of each.
 * @param {object[]} barriers  as readExtras gives them
 * @param {(lat: number, lng: number) => number[]} toScene  a point of the map in the scene's pixels
 * @param {object} options  {width, height, metresPerPixel}
 * @returns {{c: number[], kind: string, door?: boolean, locked?: boolean}[]}
 */
export function barrierWalls(barriers, toScene, { width, height, metresPerPixel: mpp }) {
  const walls = [];
  const tolerance = wallTolerance(mpp);
  const add = (a, b, wall) => {
    const c = sceneSegment([...a, ...b], width, height);
    if (c) walls.push({ c, ...wall });
  };
  for (const { kind, points: latLngs, gates = [] } of barriers) {
    const points = latLngs.map(([lat, lng]) => toScene(lat, lng));
    const along = [0];
    for (let i = 1; i < points.length; i++) {
      along.push(along[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    }
    const total = along.at(-1);
    // Each gate takes its width out of the line, centred on its point
    const cuts = gates
      .filter(g => g.i < points.length)
      .map(g => {
        const half = g.width / mpp / 2;
        return { s0: Math.max(0, along[g.i] - half), s1: Math.min(total, along[g.i] + half), gate: g };
      })
      .sort((a, b) => a.s0 - b.s0);
    let from = 0;
    const run = (s0, s1, wall) => {
      if (s1 <= s0) return;
      const part = simplifyLine(lineBetween(points, along, s0, s1), tolerance);
      for (let i = 1; i < part.length; i++) add(part[i - 1], part[i], wall);
    };
    for (const { s0, s1, gate } of cuts) {
      if (s0 < from) continue;
      run(from, s0, { kind });
      if (!gate.open) run(s0, s1, { kind, door: true, locked: gate.locked });
      from = s1;
    }
    run(from, total, { kind });
  }
  return walls;
}

/** Distance from a point to a segment, and where along it the nearest point is, from 0 to 1. */
function nearestOn([px, py], [x0, y0, x1, y1]) {
  const dx = x1 - x0,
    dy = y1 - y0;
  const length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / length2)) : 0;
  return { distance: Math.hypot(x0 + t * dx - px, y0 + t * dy - py), t };
}

/**
 * Cut doors into walls: each door goes into the nearest wall within reach that is not a door already and is long
 * enough to hold it, centred where the door's point is nearest to it; when no wall within reach is long enough, into
 * the nearest, which becomes a door all along. A door into a building wall is a door; into a fence or a garden wall, a
 * gate of the same kind.
 * @param {object[]} walls  {c, kind, door?, locked?}, in whole pixels
 * @param {object[]} doors  {x, y, width, locked, any}: any may go into any wall; an entrance only into a building's
 * @param {object} options  {reach}: how far a door may be from its wall, in pixels
 * @returns {{walls: object[], placed: number}}
 */
export function cutDoors(walls, doors, { reach }) {
  const out = walls.slice();
  let placed = 0;
  for (const door of doors) {
    let best = -1,
      nearest = null;
    out.forEach((wall, i) => {
      if (wall.door || !(door.any || wall.kind === "building")) return;
      const here = nearestOn([door.x, door.y], wall.c);
      if (here.distance > reach) return;
      const [x0, y0, x1, y1] = wall.c;
      const fits = Math.hypot(x1 - x0, y1 - y0) >= door.width;
      // A sliver at a corner, nearer, does not win over a side that holds the door
      if (!nearest || (fits && !nearest.fits) || (fits === nearest.fits && here.distance < nearest.distance)) {
        best = i;
        nearest = { ...here, fits };
      }
    });
    if (best < 0) continue;
    const wall = out[best];
    const [x0, y0, x1, y1] = wall.c;
    const length = Math.hypot(x1 - x0, y1 - y0);
    const half = Math.min(0.5, door.width / 2 / length);
    // Kept whole on the wall: a door near an end is moved along it
    const t = Math.min(1 - half, Math.max(half, nearest.t));
    const at = s => [Math.round(x0 + s * (x1 - x0)), Math.round(y0 + s * (y1 - y0))];
    const a = at(t - half),
      b = at(t + half);
    const kind = wall.kind === "building" ? "door" : wall.kind;
    const pieces = [
      { c: [x0, y0, ...a], kind: wall.kind },
      { c: [...a, ...b], kind, door: true, locked: !!door.locked },
      { c: [...b, x1, y1], kind: wall.kind }
    ].filter(p => p.c[0] !== p.c[2] || p.c[1] !== p.c[3]);
    out.splice(best, 1, ...pieces);
    placed++;
  }
  return { walls: out, placed };
}

/* -------------------------------------------- */
/*  A scene's walls                             */
/* -------------------------------------------- */

/** Whether two points of the map are within a metre or so of each other. */
export function samePlace(a, b, within = 1) {
  const dy = (a.lat - b.lat) * 111320;
  const dx = (a.lng - b.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dx, dy) <= within;
}

/**
 * All the walls the module makes for a scene: its buildings, without roofs and carports; its garden walls, fences
 * and hedges, with their gates; and doors at its entrances and where the GM cut them.
 * @param {object} options
 * @param {object[]} options.tiles   the building tiles of the map that drew the scene
 * @param {object} options.bounds    the scene's edges
 * @param {number} options.width     the scene's size in pixels
 * @param {number} options.height
 * @param {object|null} [options.extras]  what readExtras keeps of the OpenStreetMap answer, if any
 * @param {object[]} [options.doors]    doors the GM cut, {lat, lng, width?, locked?}
 * @param {object[]} [options.noDoors]  entrances the GM closed, {lat, lng}
 * @returns {object[]}  walls, {c, kind, door?, locked?}, in the scene's pixels
 */
export function sceneWalls({ tiles, bounds, width, height, extras = null, doors = [], noDoors = [] }) {
  const mpp = metresPerPixel(bounds, width);
  const toScene = (lat, lng) => {
    const p = project(bounds, width, height, lat, lng);
    return [p.x, p.y];
  };
  const roofs = (extras?.roofs ?? []).map(outline => outline.map(([lat, lng]) => toScene(lat, lng)));
  const buildings = wallsFromTiles(tiles, bounds, width, height, { skip: roofTest(roofs) }).map(c => ({
    c,
    kind: "building"
  }));
  const barriers = barrierWalls(extras?.barriers ?? [], toScene, { width, height, metresPerPixel: mpp });
  const door = (point, any) => {
    const [x, y] = toScene(point.lat, point.lng);
    return { x, y, width: (point.width ?? WIDTHS.door) / mpp, locked: !!point.locked, any };
  };
  const entrances = (extras?.entrances ?? []).filter(e => !noDoors.some(n => samePlace(n, e))).map(e => door(e, false));
  return cutDoors([...buildings, ...barriers], [...entrances, ...doors.map(d => door(d, true))], {
    reach: DOOR_REACH / mpp
  }).walls;
}
