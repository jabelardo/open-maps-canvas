// Renders a map view to an image in the browser and makes a 16:9 scene of it. Asked for walls, it gives the scene
// those of its buildings (walls.mjs), and OpenStreetMap's doors, garden walls and fences (osm-extras.mjs). The scene's
// pins are drawn by the module's canvas layer (pin-layer.mjs), from the set the scene is attached to.
import { BASE_HEIGHT, BASE_WIDTH, loc, MODULE_ID } from "./constants.mjs";
import { boundsWithin, metresPerPixel, padBounds, pageBounds } from "./geo.mjs";
import {
  describeSquare,
  GRIDS,
  MAX_SQUARE_PX,
  MIN_SQUARE_PX,
  rulerGrid,
  snapToSquares,
  squareFits,
  squareGrid,
  squareOf,
  squarePixels,
  systemSquare
} from "./grid.mjs";
import { applyDetails, detailLayers, keptDetails, leftOut } from "./map-details.mjs";
import { applyDateToMap, buildingDateFilter, isOhmStyle } from "./ohm.mjs";
import { fetchExtras, sceneWalls } from "./osm-extras.mjs";
import { slugify } from "./pin-sets.mjs";
import { isStyleError } from "./themes.mjs";
import { buildingTiles, replaceBuildingWalls, wallsAllowed } from "./walls.mjs";

const FilePickerImpl = () => foundry.applications.apps.FilePicker.implementation;

/* -------------------------------------------- */
/*  Rendering                                   */
/* -------------------------------------------- */

/** A credit as a style writes it, in HTML, as plain text. */
function plainCredit(text) {
  return String(text ?? "")
    .replace(/<[^>]+>/g, "")
    .replace(/&copy;/g, "©")
    .replace(/&amp;/g, "&")
    .trim();
}

/**
 * The credit drawn on a scene: those of the map's sources, and the one its theme adds. A theme that adds one says
 * whose data the map is; otherwise it is OpenStreetMap's, and the credit says so when the sources do not.
 * @param {string[]} credits  the sources' credits, as they write them
 * @param {string|null} [extra]  the theme's
 */
export function creditLine(credits, extra = null) {
  const own = plainCredit(extra);
  const all = [...new Set([...credits.map(plainCredit), own].filter(Boolean))].join(" ");
  if (own || all.includes("OpenStreetMap")) return all;
  return `${all} © OpenStreetMap contributors`.trim();
}

function attributionOf(map, extra) {
  const credits = [];
  try {
    for (const id of Object.keys(map.getStyle().sources ?? {})) credits.push(map.getSource(id)?.attribution);
  } catch {
    /* the credit is made of what was found */
  }
  return creditLine(credits.filter(Boolean), extra);
}

/**
 * The ink of the credit, for the map under it: light on a dark map and dark on a light one, each with a halo of the
 * other, so it reads on any theme without a box over the map.
 * @param {Uint8ClampedArray} pixels  RGBA, as getImageData gives them
 * @returns {{text: string, halo: string}}
 */
export function creditInk(pixels) {
  let sum = 0;
  for (let i = 0; i < pixels.length; i += 4)
    sum += 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
  const dark = pixels.length > 0 && sum / (pixels.length / 4) < 128;
  return dark
    ? { text: "rgba(255,255,255,0.75)", halo: "rgba(0,0,0,0.5)" }
    : { text: "rgba(0,0,0,0.7)", halo: "rgba(255,255,255,0.5)" };
}

/** The credit the map data's licence asks for, set small in the corner of the image. */
function drawCredit(ctx, credit, width, height) {
  const size = Math.max(9, Math.round(height / 108));
  ctx.font = `${size}px sans-serif`;
  const pad = Math.round(size * 0.6);
  const textWidth = Math.max(1, Math.ceil(ctx.measureText(credit).width));
  const x = Math.max(0, width - textWidth - pad);
  const y = height - pad;
  const ink = creditInk(ctx.getImageData(x, y - size, textWidth, size).data);
  ctx.textBaseline = "bottom";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(2, Math.round(size / 4));
  ctx.strokeStyle = ink.halo;
  ctx.strokeText(credit, x, y);
  ctx.fillStyle = ink.text;
  ctx.fillText(credit, x, y);
}

/**
 * Render a map view off screen. The view is laid out as a 1920 × 1080 page, whatever the size of the image,
 * so names and roads keep the weight they have on a screen.
 * @param {object} view  {style, center: [lng, lat], zoom, width, height, walls, attribution, details, date}; zoom is
 *   for a 1920 px wide page; attribution is the theme's credit, added to the map's; details, the keys of the details
 *   left out of the map (map-details.mjs); date, for an OHM style
 * @param {boolean} [view.inheritDate]  whether the date came from a scene rather than this call: a date inherited
 *   by a modern style is dropped instead of refused
 * @returns {Promise<{blob: Blob, bounds: object, tiles: object[]|null, dated: boolean}>}  tiles: the outlines of
 *   the buildings, when walls are asked for and the map is small enough for them; dated: whether the style is OHM's
 */
export async function renderMapImage({
  style,
  center,
  zoom,
  width,
  height,
  walls = false,
  attribution = null,
  details = [],
  date = null,
  inheritDate = false
}) {
  const holder = document.createElement("div");
  holder.style.cssText =
    `position:fixed;left:-99999px;top:0;width:${BASE_WIDTH}px;height:${BASE_HEIGHT}px;` +
    "visibility:hidden;pointer-events:none;";
  document.body.appendChild(holder);
  let map;
  try {
    map = new maplibregl.Map({
      container: holder,
      style,
      center,
      zoom,
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      canvasContextAttributes: { preserveDrawingBuffer: true },
      pixelRatio: width / BASE_WIDTH
    });
    // The details left out and the date are applied as soon as the style is there, before the map can be idle:
    // the map is idle only once it has drawn the style as they leave it
    const left = leftOut(details, { walls });
    const when = date || null;
    let datedStyle = false;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The map took too long to load.")), 90000);
      const fail = err => {
        clearTimeout(timer);
        reject(err);
      };
      map.on("error", event => {
        console.warn(`${MODULE_ID} |`, event.error ?? event);
        // A style MapLibre refuses never loads: there is no point waiting for it
        if (!isStyleError(event.error)) return;
        fail(new Error(loc("Themes.StyleError", { error: event.error.message })));
      });
      map.once("style.load", () => {
        const loaded = map.getStyle();
        datedStyle = isOhmStyle(loaded);
        if (datedStyle && !when) return fail(new Error(loc("Date.Needed")));
        if (!datedStyle && when && !inheritDate) return fail(new Error(loc("Date.Modern")));
        try {
          if (datedStyle) applyDateToMap(map, when);
        } catch (err) {
          return fail(err);
        }
        if (left.size) applyDetails(map, detailLayers(loaded), left);
      });
      map.once("idle", () => {
        clearTimeout(timer);
        resolve();
      });
    });

    const b = map.getBounds();
    const bounds = { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };

    // The window offers walls only for small maps; this one may have been measured a little differently
    let tiles = null;
    if (walls && wallsAllowed(bounds, 1.05))
      tiles = buildingTiles(map, { filter: datedStyle ? buildingDateFilter() : null });
    else if (walls) console.warn(`${MODULE_ID} | no walls: the map is too large for them`);

    const out = document.createElement("canvas");
    out.width = width;
    out.height = height;
    const ctx = out.getContext("2d");
    ctx.drawImage(map.getCanvas(), 0, 0, width, height);

    drawCredit(ctx, attributionOf(map, attribution), width, height);

    const blob = await new Promise(resolve => out.toBlob(resolve, "image/webp", 0.9));
    if (!blob) throw new Error("The map image could not be written.");
    return { blob, bounds, tiles, dated: datedStyle };
  } finally {
    map?.remove();
    holder.remove();
  }
}

async function uploadImage(blob, name) {
  const dir = `worlds/${game.world.id}/${MODULE_ID}`;
  const FP = FilePickerImpl();
  try {
    await FP.createDirectory("data", dir);
  } catch {
    /* it is there already */
  }
  const file = new File([blob], `${slugify(name)}-${Date.now()}.webp`, { type: "image/webp" });
  const response = await FP.upload("data", dir, file, {}, { notify: false });
  if (!response?.path) throw new Error("The map image could not be uploaded.");
  return response.path;
}

/* -------------------------------------------- */
/*  Scenes                                      */
/* -------------------------------------------- */

/**
 * The square a scene is asked for, as the map window or a call gives it ("2 m", or {distance, units}); null for none.
 * @throws {Error}  for a square not understood
 */
export function chosenSquare(value) {
  if (value === undefined || value === null || value === "") return null;
  const square = squareOf(value);
  if (!square) throw new Error(loc("Grid.Bad", { value: typeof value === "object" ? describeSquare(value) : value }));
  return square;
}

/** A square as a scene's view keeps it. */
function keptSquare(square) {
  return square ? { distance: square.distance, units: square.units } : null;
}

/**
 * For a scene of squares for tokens: the zoom that makes a square a whole number of the scene's pixels, that number,
 * and the square. Null for a scene with no grid.
 * @param {string} grid  "square" or "none"
 * @param {number[]} center
 * @param {number} zoom  the zoom of the 1920 px wide page
 * @param {number} width  the scene's width
 * @param {object} [square]  the square, as squareOf gives it; the game system's by default
 * @returns {{zoom: number, size: number, square: object}|null}
 * @throws {Error}  when the map is too far, or too close, for squares tokens can be placed on
 */
export function squaresFor(grid, center, zoom, width, square = systemSquare()) {
  if (grid !== "square") return null;
  const px = squarePixels(pageBounds(center, zoom, BASE_WIDTH, BASE_HEIGHT), width, square.metres);
  if (!squareFits(px)) {
    const data = { px: Math.round(px), min: MIN_SQUARE_PX, max: MAX_SQUARE_PX };
    throw new Error(loc(px < MIN_SQUARE_PX ? "Grid.TooFar" : "Grid.TooClose", data));
  }
  return { ...snapToSquares(zoom, px), square };
}

/**
 * Token vision follows the walls of the buildings: it is turned on, with the whole scene lit, when the scene gets
 * them, and off when it loses them. Otherwise it is left as the GM set it.
 * @returns {object}  changes to the scene
 */
export function visionChanges(had, withWalls) {
  if (!!had === !!withWalls) return {};
  return withWalls ? { tokenVision: true, "environment.globalLight.enabled": true } : { tokenVision: false };
}

/**
 * The OpenStreetMap extras for a map: those kept on the scene when they cover it, else a server's answer for a
 * little more than the map, so that a map moved a little needs no new question.
 * @param {object} bounds  the map's edges
 * @param {object|null} kept  the scene's flags.osm: {bbox, server, osmTime, data}
 * @returns {Promise<{osm: object|null, warning?: string}>}
 */
async function extrasFor(bounds, kept) {
  // No server set: the GM wants no extras
  const servers = game.settings.get(MODULE_ID, "overpassServers");
  if (!String(servers ?? "").trim()) return { osm: null };
  if (kept?.data && kept.bbox && boundsWithin(bounds, kept.bbox)) return { osm: kept };
  const bbox = padBounds(bounds, 0.1);
  try {
    const { data, server, osmTime } = await fetchExtras(bbox, { servers });
    return { osm: { bbox, server, osmTime, data } };
  } catch (err) {
    console.warn(`${MODULE_ID} | no OpenStreetMap extras:`, err);
    // What was kept still holds where it reaches
    return { osm: kept?.data ? kept : null, warning: err.message };
  }
}

/**
 * The walls of a map, when it has building tiles: the buildings' and the extras'. The extras are asked for while the
 * map is drawn, from the edges its centre and zoom give.
 * @returns {Promise<{walls: object[]|null, osm: object|null, warning?: string}>}
 */
async function mapWalls(rendered, job, { width, height, doors, noDoors }) {
  if (!rendered.tiles) return { walls: null, osm: null };
  const extras = (await job) ?? { osm: null };
  const walls = sceneWalls({
    tiles: rendered.tiles,
    bounds: rendered.bounds,
    width,
    height,
    extras: extras.osm?.data ?? null,
    doors,
    noDoors
  });
  return { walls, osm: extras.osm, warning: extras.warning };
}

function warnNoExtras(warning) {
  if (warning) ui.notifications.warn(loc("Walls.NoExtras", { error: warning }));
}

/**
 * Make a scene of a map view. With `walls`, and a map small enough for them, the buildings get walls, which block
 * sight, and the scene gets OpenStreetMap's doors, garden walls and fences: the scene has token vision, and is lit
 * all over. A dated style (OpenHistoricalMap) needs `date` and gets walls only from its buildings at that date,
 * with no modern OpenStreetMap extras. With `grid: "square"`, it gets squares for tokens, of `square` ("2 m", or
 * {distance, units}; the game system's when left out), and the map is drawn a little closer or farther, so that a
 * square is a whole number of pixels.
 * @param {object} options  {name, setId, styleKey, style, center, zoom, width, height, walls, grid, square,
 *   attribution, details, date}
 * @returns {Promise<Scene>}
 */
export async function createMapScene({
  name,
  setId,
  styleKey,
  style,
  center,
  zoom,
  width,
  height,
  walls = false,
  grid = "none",
  square = null,
  attribution = null,
  details = [],
  date = null
}) {
  const chosen = chosenSquare(square);
  const kept = keptDetails(details);
  const squares = squaresFor(grid, center, zoom, width, chosen ?? systemSquare());
  if (squares) zoom = squares.zoom;
  const expected = pageBounds(center, zoom, BASE_WIDTH, BASE_HEIGHT);
  const when = date || null;
  const job = walls && wallsAllowed(expected, 1.05) && !when ? extrasFor(expected, null) : null;
  const rendered = await renderMapImage({
    style,
    center,
    zoom,
    width,
    height,
    walls,
    attribution,
    details: kept,
    date: when
  });
  const { blob, bounds } = rendered;
  const made = await mapWalls(rendered, job, { width, height });
  const withWalls = !!made.walls;
  const src = await uploadImage(blob, name);
  const scene = await Scene.create({
    name,
    width,
    height,
    padding: 0,
    grid: squares ? squareGrid(squares.size, squares.square) : rulerGrid(bounds, width),
    tokenVision: withWalls,
    environment: { globalLight: { enabled: withWalls } },
    flags: {
      [MODULE_ID]: {
        setId: setId ?? null,
        bounds,
        view: {
          styleKey,
          style,
          center,
          zoom,
          width,
          height,
          walls: withWalls,
          grid: squares ? "square" : "none",
          square: keptSquare(squares?.square ?? chosen),
          attribution,
          details: kept,
          ...(rendered.dated ? { date: when } : {})
        },
        osm: made.osm
      }
    }
  });
  await setBackground(scene, src);
  if (withWalls) await replaceBuildingWalls(scene, made.walls);
  await refreshThumbnail(scene);
  warnNoExtras(made.warning);
  return scene;
}

async function refreshThumbnail(scene) {
  try {
    const { thumb } = await scene.createThumbnail();
    if (thumb) await scene.update({ thumb });
  } catch (err) {
    console.warn(`${MODULE_ID} | no thumbnail`, err);
  }
}

/**
 * Put the map on the scene. From v14 the background belongs to the scene's first Level, which Foundry gives every new
 * scene; v13 has no Levels and keeps it on the scene.
 */
async function setBackground(scene, src) {
  const level = scene.firstLevel;
  if (level) return scene.updateEmbeddedDocuments("Level", [{ _id: level.id, background: { src, color: "#dddddd" } }]);
  return scene.update({ background: { src }, backgroundColor: "#dddddd" });
}

/**
 * The change that sets a flag of the module whole, instead of merging it into the value it had: v14 has an operator
 * for it, v13 only the "==" key, which v14 deprecates.
 */
function replaceFlag(key, value) {
  const Forced = foundry.data.operators?.ForcedReplacement;
  if (Forced) return { [`flags.${MODULE_ID}.${key}`]: Forced.create(value) };
  return { [`flags.${MODULE_ID}.==${key}`]: value };
}

/**
 * Draw a scene's map again, from the view it was made of with the changes given: another style, centre, zoom or size;
 * none after a change of the map data. A scene brought by a dataset module may have no view: then the changes must
 * give all of it. `setId` attaches the scene to another pin set, or to none with null. `walls` gives the buildings
 * walls, or takes away those the module made; left out, the scene keeps what it had, made again for the new map.
 * `grid` gives it squares for tokens, or takes them away, and `square` another square; left out, the scene keeps what
 * it had. Tokens, drawings, walls drawn by hand and the rest stay where they are on the canvas. See gridChanges for
 * the grid.
 * @param {Scene} scene
 * @param {object} [changes]  {setId, styleKey, style, center, zoom, width, height, walls, grid, square,
 *   attribution, details, date}
 * @returns {Promise<Scene>}
 */
export async function regenerateScene(scene, { setId, ...changes } = {}) {
  const flags = scene.flags?.[MODULE_ID];
  if (!flags?.bounds && !flags?.view) throw new Error("This scene was not made by Open Maps Canvas.");
  const explicitDate = Object.hasOwn(changes, "date");
  const view = { width: scene.width, height: scene.height, ...flags.view, ...changes };
  if (!view.style || !view.center || !Number.isFinite(view.zoom)) {
    throw new Error("The scene has no map view to draw again: open it in the map window.");
  }
  if (!GRIDS.includes(view.grid)) view.grid = "none";
  const chosen = chosenSquare(view.square);
  const squares = squaresFor(view.grid, view.center, view.zoom, view.width, chosen ?? systemSquare());
  if (squares) view.zoom = squares.zoom;
  view.square = keptSquare(squares?.square ?? chosen);
  view.details = keptDetails(view.details);
  const requested = view.date || null;
  const expected = pageBounds(view.center, view.zoom, BASE_WIDTH, BASE_HEIGHT);
  const wantsExtras = view.walls && wallsAllowed(expected, 1.05);
  // A dated map has no modern extras, so they are asked for while the map is drawn only when there is no date. A date
  // the scene kept is dropped if the new style is modern: the extras are asked for once the map has said so
  const job = wantsExtras && !requested ? extrasFor(expected, flags.osm) : null;
  const rendered = await renderMapImage({ ...view, date: requested, inheritDate: !explicitDate });
  const late = !job && wantsExtras && !rendered.dated && rendered.tiles ? extrasFor(expected, flags.osm) : null;
  const { blob, bounds } = rendered;
  const made = await mapWalls(rendered, job ?? late, {
    width: view.width,
    height: view.height,
    doors: flags.doors ?? [],
    noDoors: flags.noDoors ?? []
  });
  const src = await uploadImage(blob, scene.name);
  await setBackground(scene, src);

  if (rendered.dated) view.date = requested;
  else delete view.date;
  view.walls = !!made.walls;
  const update = {
    width: view.width,
    height: view.height,
    [`flags.${MODULE_ID}.bounds`]: bounds,
    // Set whole: merged into the view it had, the style it holds would keep the sources and keys of the one before
    ...replaceFlag("view", view),
    ...visionChanges(flags.view?.walls, view.walls),
    ...gridChanges({
      had: flags.view?.grid,
      squares,
      oldBounds: flags.bounds,
      oldWidth: scene.width,
      bounds,
      width: view.width,
      size: scene.grid?.size
    })
  };
  // Kept when the scene has no walls now, for when it has them again; a dated scene has no modern extras
  if (rendered.dated) update[`flags.${MODULE_ID}.osm`] = null;
  else if (made.osm) update[`flags.${MODULE_ID}.osm`] = made.osm;
  if (setId !== undefined) update[`flags.${MODULE_ID}.setId`] = setId ?? null;
  await scene.update(update);
  // After the update, so that the walls are placed on the scene's new size
  await replaceBuildingWalls(scene, made.walls);
  await refreshThumbnail(scene);
  warnNoExtras(made.warning);
  return scene;
}

/**
 * The changes to a scene's grid when its map is drawn again. Squares for tokens are set whole, with the square chosen
 * now. A scene that had squares and has none now gets the ruler. Otherwise the grid keeps its type and size, and its
 * distance follows the new scale; it is left alone when the scale is the same.
 * @param {object} options
 * @param {string} [options.had]  the grid the scene was made with: "square" or "none"
 * @param {object|null} options.squares  as squaresFor gives them
 * @param {object} [options.oldBounds]  the scene's edges before
 * @param {number} [options.oldWidth]
 * @param {object} options.bounds  the new edges
 * @param {number} options.width
 * @param {number} [options.size]  the scene's grid size
 * @returns {object}  changes to the scene
 */
export function gridChanges({ had, squares, oldBounds, oldWidth, bounds, width, size }) {
  const whole = grid => ({
    "grid.type": grid.type,
    "grid.size": grid.size,
    "grid.distance": grid.distance,
    "grid.units": grid.units
  });
  if (squares) return whole(squareGrid(squares.size, squares.square));
  if (had === "square") return whole(rulerGrid(bounds, width));
  if (!scaleChanged(oldBounds, oldWidth, bounds, width)) return {};
  const grid = rulerGrid(bounds, width, size ?? 100);
  return { "grid.distance": grid.distance, "grid.units": grid.units };
}

/** Whether a pixel of the new image covers more or less ground than one of the old. */
export function scaleChanged(oldBounds, oldWidth, bounds, width) {
  if (!oldBounds || !oldWidth) return true;
  const ratio = metresPerPixel(bounds, width) / metresPerPixel(oldBounds, oldWidth);
  return Math.abs(ratio - 1) > 1e-6;
}
