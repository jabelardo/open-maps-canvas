// Pin sets: named lists of pins, each attached to one region (a city, a valley…). They are kept in a world
// setting, by set id. A scene made by this module is attached to one set.
import { MODULE_ID, PIN_TYPES } from "./constants.mjs";
import { boundsOf } from "./geo.mjs";

const SETTING = "pinSets";
export const DATASET_FORMAT = "open-maps-canvas";

export function registerPinSetSetting() {
  game.settings.register(MODULE_ID, SETTING, { scope: "world", config: false, type: Object, default: {} });
}

export function getSets() {
  return foundry.utils.deepClone(game.settings.get(MODULE_ID, SETTING) ?? {});
}

export function getSet(id) {
  return getSets()[id] ?? null;
}

export function slugify(text) {
  return (
    String(text)
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "set"
  );
}

/** Save a set, then bring the pins of its scenes up to date. */
export async function saveSet(set) {
  const sets = getSets();
  sets[set.id] = set;
  await game.settings.set(MODULE_ID, SETTING, sets);
  Hooks.callAll(`${MODULE_ID}.setChanged`, set.id);
  return set;
}

export async function deleteSet(id) {
  const sets = getSets();
  delete sets[id];
  await game.settings.set(MODULE_ID, SETTING, sets);
  Hooks.callAll(`${MODULE_ID}.setChanged`, id);
}

export async function createSet(name, region = null) {
  const sets = getSets();
  const base = slugify(name);
  let id = base;
  for (let n = 2; id in sets; n++) id = `${base}-${n}`;
  return saveSet({ id, name, region, source: null, pins: [] });
}

/**
 * Show or hide pins to the players. visible: true, false, or null to turn each one over.
 * @returns {Promise<number>} how many pins changed
 */
export async function setPinsVisible(setId, pinIds, visible = null) {
  const set = getSet(setId);
  if (!set) return 0;
  const ids = new Set(pinIds);
  let changed = 0;
  for (const pin of set.pins) {
    if (!ids.has(pin.id)) continue;
    const next = visible ?? !pin.visible;
    if (pin.visible === next) continue;
    pin.visible = next;
    changed++;
  }
  if (changed) await saveSet(set);
  return changed;
}

/**
 * Turn over each pin of a selection on its own: the shown ones are hidden, the hidden ones shown.
 * The selection may span several sets: {setId: [pinId, …]}.
 * @returns {Promise<{shown: number, hidden: number}>}  how many pins were shown and how many hidden
 */
export async function togglePinsVisible(selection) {
  const known = getSets();
  let shown = 0,
    hidden = 0;
  for (const [setId, ids] of Object.entries(selection)) {
    const wanted = new Set(ids);
    for (const p of known[setId]?.pins ?? []) {
      if (!wanted.has(p.id)) continue;
      if (p.visible) hidden++;
      else shown++;
    }
    await setPinsVisible(setId, ids, null);
  }
  return { shown, hidden };
}

/** A pin with every field this module reads; fields it does not know are kept for the export. */
function coordinate(value, limit) {
  // Number(null) and Number("") are 0: an empty coordinate is not the equator
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : null;
}

export function normalizePin(raw) {
  const lat = coordinate(raw.lat, 90),
    lng = coordinate(raw.lng, 180);
  if (lat === null || lng === null) return null;
  return {
    ...raw,
    id: String(raw.id ?? foundry.utils.randomID()),
    lat,
    lng,
    label: String(raw.label ?? raw.name ?? ""),
    type: PIN_TYPES.includes(raw.type) ? raw.type : "generic",
    note: String(raw.note ?? ""),
    secret: String(raw.secret ?? ""),
    visible: !!raw.visible,
    journalUuid: raw.journalUuid || null,
    sceneUuid: raw.sceneUuid || null
  };
}

function validRegion(region) {
  if (!region) return null;
  const { west, south, east, north } = region;
  if (![west, south, east, north].every(Number.isFinite)) return null;
  return west < east && south < north ? { west, south, east, north } : null;
}

/**
 * Read a dataset file: this module's own format, {format, id, name, region, markers}, or a bare list of markers
 * such as the osm-world-map pins file, {module, markers}.
 */
export function parseDataset(data, fallbackName = "Imported pins") {
  const markers = Array.isArray(data) ? data : data?.markers;
  if (!Array.isArray(markers)) throw new Error("No list of markers in the file.");
  const pins = [];
  const seen = new Set();
  for (const raw of markers) {
    const pin = normalizePin(raw);
    if (!pin || seen.has(pin.id)) continue;
    seen.add(pin.id);
    pins.push(pin);
  }
  const name = String(data?.name || fallbackName);
  return {
    id: slugify(data?.id || name),
    name,
    region: validRegion(data?.region) ?? boundsOf(pins),
    pins
  };
}

/**
 * Import a parsed dataset. A set with the same id is updated: the dataset's pins replace their older versions,
 * but the links to scenes and journals and the «visible to players» mark made in this world are kept, and so
 * are the pins added by hand.
 */
export async function importDataset(dataset, source = null) {
  const existing = getSet(dataset.id);
  if (!existing) return saveSet({ ...dataset, source });
  const old = new Map(existing.pins.map(p => [p.id, p]));
  const incoming = new Set(dataset.pins.map(p => p.id));
  const pins = dataset.pins.map(p => {
    const prev = old.get(p.id);
    if (!prev) return p;
    return {
      ...p,
      visible: prev.visible,
      sceneUuid: p.sceneUuid ?? prev.sceneUuid,
      journalUuid: p.journalUuid ?? prev.journalUuid
    };
  });
  for (const p of existing.pins) if (!incoming.has(p.id)) pins.push(p);
  return saveSet({
    ...existing,
    name: dataset.name,
    region: dataset.region ?? existing.region,
    source: source ?? existing.source,
    pins
  });
}

/** The set as a dataset file, ready to import elsewhere or to ship in a dataset module. */
export function exportSet(id) {
  const set = getSet(id);
  if (!set) return;
  const data = {
    format: DATASET_FORMAT,
    version: 1,
    id: set.id,
    name: set.name,
    region: set.region,
    markers: set.pins
  };
  foundry.utils.saveDataToFile(JSON.stringify(data, null, 1), "application/json", `${set.id}.json`);
}

/** Datasets offered by the active modules: module.json → flags["open-maps-canvas"].datasets. */
export function listModuleDatasets() {
  const list = [];
  for (const mod of game.modules) {
    if (!mod.active) continue;
    const datasets = mod.flags?.[MODULE_ID]?.datasets;
    if (!Array.isArray(datasets)) continue;
    for (const d of datasets) {
      if (!d?.path) continue;
      list.push({
        key: `${mod.id}:${d.id}`,
        module: mod.id,
        moduleTitle: mod.title,
        version: mod.version,
        id: d.id,
        name: d.name ?? d.id,
        url: foundry.utils.getRoute(`modules/${mod.id}/${d.path}`)
      });
    }
  }
  return list;
}

export async function importModuleDataset(entry) {
  const response = await fetch(entry.url);
  if (!response.ok) throw new Error(`${entry.url}: ${response.status}`);
  const dataset = parseDataset(await response.json(), entry.name);
  if (entry.id) dataset.id = slugify(entry.id);
  return importDataset(dataset, { module: entry.module, dataset: entry.id, version: entry.version });
}
