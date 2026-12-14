// Renders a map view to an image in the browser, makes a 16:9 scene of it and keeps the scene's pins
// (Note documents) in step with its pin set.
import { BASE_HEIGHT, BASE_WIDTH, iconPath, MODULE_ID } from "./constants.mjs";
import { contains, metresPerPixel, project } from "./geo.mjs";
import { getSet, getSets, slugify } from "./pin-sets.mjs";

const FilePickerImpl = () => foundry.applications.apps.FilePicker.implementation;

/* -------------------------------------------- */
/*  Rendering                                   */
/* -------------------------------------------- */

function attributionOf(map) {
  const found = new Set();
  try {
    for (const id of Object.keys(map.getStyle().sources ?? {})) {
      const text = map.getSource(id)?.attribution;
      if (text)
        found.add(
          text
            .replace(/<[^>]+>/g, "")
            .replace(/&copy;/g, "©")
            .replace(/&amp;/g, "&")
            .trim()
        );
    }
  } catch {
    /* the fallback below is enough */
  }
  const all = [...found].join(" ");
  return all.includes("OpenStreetMap") ? all : `${all} © OpenStreetMap contributors`.trim();
}

/**
 * Render a map view off screen. The view is laid out as a 1920 × 1080 page, whatever the size of the image,
 * so names and roads keep the weight they have on a screen.
 * @param {object} view  {style, center: [lng, lat], zoom, width, height}; zoom is for a 1920 px wide page
 * @returns {Promise<{blob: Blob, bounds: object}>}
 */
export async function renderMapImage({ style, center, zoom, width, height }) {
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
      preserveDrawingBuffer: true,
      pixelRatio: width / BASE_WIDTH
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The map took too long to load.")), 90000);
      map.on("error", event => console.warn(`${MODULE_ID} |`, event.error ?? event));
      map.once("idle", () => {
        clearTimeout(timer);
        resolve();
      });
    });

    const b = map.getBounds();
    const bounds = { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };

    const out = document.createElement("canvas");
    out.width = width;
    out.height = height;
    const ctx = out.getContext("2d");
    ctx.drawImage(map.getCanvas(), 0, 0, width, height);

    // The credit the map data's licence asks for, set in the corner of the image
    const credit = attributionOf(map);
    const size = Math.round(height / 90);
    ctx.font = `${size}px sans-serif`;
    const pad = Math.round(size * 0.5);
    const textWidth = ctx.measureText(credit).width;
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.fillRect(width - textWidth - pad * 2, height - size - pad * 2, textWidth + pad * 2, size + pad * 2);
    ctx.fillStyle = "#222";
    ctx.textBaseline = "bottom";
    ctx.fillText(credit, width - textWidth - pad, height - pad);

    const blob = await new Promise(resolve => out.toBlob(resolve, "image/webp", 0.9));
    if (!blob) throw new Error("The map image could not be written.");
    return { blob, bounds };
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

function gridFor(bounds, width) {
  // No grid; the ruler measures in metres or kilometres
  const metres = metresPerPixel(bounds, width) * 100;
  const km = metres >= 1000;
  return {
    type: CONST.GRID_TYPES.GRIDLESS,
    size: 100,
    distance: Number((km ? metres / 1000 : metres).toPrecision(4)),
    units: km ? "km" : "m"
  };
}

/**
 * Make a scene of a map view.
 * @param {object} options  {name, setId, styleKey, style, center, zoom, width, height}
 * @returns {Promise<Scene>}
 */
export async function createMapScene({ name, setId, styleKey, style, center, zoom, width, height }) {
  const { blob, bounds } = await renderMapImage({ style, center, zoom, width, height });
  const src = await uploadImage(blob, name);
  // From v14 the background belongs to the scene's first Level, not to the scene
  const onLevels = game.release.generation >= 14;
  const scene = await Scene.create({
    name,
    width,
    height,
    padding: 0,
    ...(onLevels ? {} : { background: { src }, backgroundColor: "#dddddd" }),
    grid: gridFor(bounds, width),
    tokenVision: false,
    flags: { [MODULE_ID]: { setId: setId ?? null, bounds, view: { styleKey, style, center, zoom, width, height } } }
  });
  if (onLevels) await setBackground(scene, src);
  try {
    const { thumb } = await scene.createThumbnail();
    if (thumb) await scene.update({ thumb });
  } catch (err) {
    console.warn(`${MODULE_ID} | no thumbnail`, err);
  }
  await syncScenePins(scene);
  return scene;
}

async function setBackground(scene, src) {
  const level = scene.firstLevel ?? scene.levels?.contents?.[0];
  if (level) {
    return scene.updateEmbeddedDocuments("Level", [{ _id: level.id, background: { src, color: "#dddddd" } }]);
  }
  return scene.update({ "background.src": src }); // v13
}

/** Draw a scene's map again from the view it was made of (after a change of style or of map data). */
export async function regenerateScene(scene, changes = {}) {
  const flags = scene.flags?.[MODULE_ID];
  if (!flags?.view) throw new Error("This scene was not made by Open Maps Canvas.");
  const view = { ...flags.view, ...changes };
  const { blob, bounds } = await renderMapImage(view);
  const src = await uploadImage(blob, scene.name);
  await setBackground(scene, src);
  await scene.update({ [`flags.${MODULE_ID}.bounds`]: bounds, [`flags.${MODULE_ID}.view`]: view });
  await syncScenePins(scene);
  return scene;
}

/* -------------------------------------------- */
/*  Pins                                        */
/* -------------------------------------------- */

function journalIds(uuid) {
  if (!uuid) return { entryId: null, pageId: null };
  let doc = null;
  try {
    doc = fromUuidSync(uuid);
  } catch {
    /* not in this world */
  }
  if (!(doc instanceof foundry.abstract.Document) || doc.pack) return { entryId: null, pageId: null };
  if (doc.documentName === "JournalEntryPage") return { entryId: doc.parent.id, pageId: doc.id };
  if (doc.documentName === "JournalEntry") return { entryId: doc.id, pageId: null };
  return { entryId: null, pageId: null };
}

/** Where a pin goes on a scene, in canvas pixels. */
export function pinPosition(scene, lat, lng) {
  const { bounds } = scene.flags[MODULE_ID];
  const d = scene.dimensions ?? {};
  const p = project(bounds, scene.width, scene.height, lat, lng);
  return { x: Math.round((d.sceneX ?? 0) + p.x), y: Math.round((d.sceneY ?? 0) + p.y) };
}

// The sizes Foundry gives a new note, so pins match the notes made by hand
const ICON_SIZE = 40;
const FONT_SIZE = 32;

function noteData(scene, set, pin) {
  return {
    ...pinPosition(scene, pin.lat, pin.lng),
    ...journalIds(pin.journalUuid),
    text: pin.label,
    global: true,
    iconSize: ICON_SIZE,
    fontSize: FONT_SIZE,
    textAnchor: CONST.TEXT_ANCHOR_POINTS.BOTTOM,
    texture: { src: iconPath(pin.type) },
    // What players may read of a pin; the GM's side (the secret, the scene) is read from the set
    flags: { [MODULE_ID]: { pinId: pin.id, setId: set.id, visible: pin.visible, note: pin.visible ? pin.note : "" } }
  };
}

/** Whether a document already holds every value of the data. */
function holds(target, data) {
  return Object.entries(data).every(([key, value]) =>
    value !== null && typeof value === "object" ? holds(target?.[key], value) : target?.[key] === value
  );
}

/**
 * Bring a scene's pins up to date with its set: one Note for each pin inside the scene's edges.
 * Notes made by hand are left alone.
 */
export async function syncScenePins(scene) {
  if (!game.user.isGM) return;
  const flags = scene.flags?.[MODULE_ID];
  if (!flags?.bounds) return;
  const set = flags.setId ? getSet(flags.setId) : null;
  const wanted = new Map();
  for (const pin of set?.pins ?? []) {
    if (contains(flags.bounds, pin.lat, pin.lng)) wanted.set(pin.id, pin);
  }

  const toDelete = [],
    toUpdate = [],
    toCreate = [];
  const present = new Set();
  for (const note of scene.notes) {
    const pinId = note.flags?.[MODULE_ID]?.pinId;
    if (!pinId) continue;
    const pin = wanted.get(pinId);
    if (!pin || present.has(pinId)) {
      toDelete.push(note.id);
      continue;
    }
    present.add(pinId);
    const data = noteData(scene, set, pin);
    if (!holds(note, data)) toUpdate.push({ _id: note.id, ...data });
  }
  for (const [id, pin] of wanted) if (!present.has(id)) toCreate.push(noteData(scene, set, pin));

  const options = { [MODULE_ID]: { sync: true } };
  if (toDelete.length) await scene.deleteEmbeddedDocuments("Note", toDelete, options);
  if (toUpdate.length) await scene.updateEmbeddedDocuments("Note", toUpdate, options);
  if (toCreate.length) await scene.createEmbeddedDocuments("Note", toCreate, options);
}

/** Bring up to date every scene attached to a set, or with null every map scene. */
export async function syncScenesOfSet(setId = null) {
  if (!game.user.isGM) return;
  const known = getSets();
  for (const scene of game.scenes) {
    const id = scene.flags?.[MODULE_ID]?.setId;
    if (!id) continue;
    if (setId === null || id === setId || !(id in known)) await syncScenePins(scene);
  }
}
