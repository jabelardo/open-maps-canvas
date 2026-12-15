// Renders a map view to an image in the browser and makes a 16:9 scene of it. The scene's pins are drawn by the
// module's canvas layer (pin-layer.mjs), from the set the scene is attached to.
import { BASE_HEIGHT, BASE_WIDTH, MODULE_ID } from "./constants.mjs";
import { metresPerPixel } from "./geo.mjs";
import { slugify } from "./pin-sets.mjs";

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
  const scene = await Scene.create({
    name,
    width,
    height,
    padding: 0,
    grid: gridFor(bounds, width),
    tokenVision: false,
    flags: { [MODULE_ID]: { setId: setId ?? null, bounds, view: { styleKey, style, center, zoom, width, height } } }
  });
  await setBackground(scene, src);
  try {
    const { thumb } = await scene.createThumbnail();
    if (thumb) await scene.update({ thumb });
  } catch (err) {
    console.warn(`${MODULE_ID} | no thumbnail`, err);
  }
  return scene;
}

/** The background belongs to the scene's first Level, not to the scene; Scene.create drops one given there. */
async function setBackground(scene, src) {
  return scene.updateEmbeddedDocuments("Level", [{ _id: scene.firstLevel.id, background: { src, color: "#dddddd" } }]);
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
  return scene;
}
