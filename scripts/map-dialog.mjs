// The map window: a 16:9 view of the map (what it shows is what the scene will show), the pin sets and their pins.
// Opened for a new scene, it is where the last new map was left, and the scene gets a new pin set of its own unless
// the GM chooses one to share. Opened for a map scene, it shows that scene's map as it was made (view, style, size and
// pin set), and can draw the scene again with what was changed.
import { BASE_WIDTH, esc, iconPath, isMapScene, loc, MODULE_ID, SIZES, STYLES } from "./constants.mjs";
import { formatDistance, metresAcross, zoomForWidth } from "./geo.mjs";
import { editPin } from "./pin-editor.mjs";
import * as sets from "./pin-sets.mjs";
import { createMapScene, regenerateScene } from "./scene-builder.mjs";
import { FILTER_HOOK, hiddenTypes, onTypeClick, typeButtonsHtml, typeShown } from "./type-filter.mjs";
import { isBuildingWall, WALLS_MAX_METRES, wallsAllowed } from "./walls.mjs";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;

/**
 * Where the window starts the first time. A view's zoom is the zoom of the 1920 px wide page a scene is drawn from, so
 * the window shows the same page at any size: a larger window shows the same map larger, not more of it.
 */
const DEFAULT_VIEW = { center: [-66.9036, 10.4806], pageZoom: 12, styleKey: "liberty", setId: null, walls: false };

function reportError(err) {
  console.error(err);
  ui.notifications.error(err.message);
}

function styleUrl(key) {
  if (key === "custom") return game.settings.get(MODULE_ID, "customStyle") || STYLES.liberty.url;
  return (STYLES[key] ?? STYLES.liberty).url;
}

export class MapDialog extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "open-maps-canvas-dialog",
    classes: ["open-maps-canvas"],
    window: { title: "OMC.Title", icon: "fa-solid fa-map-location-dot", resizable: true },
    position: { width: 1320, height: 720 },
    actions: {
      newSet: MapDialog.#onNewSet,
      editSet: MapDialog.#onEditSet,
      fitSet: MapDialog.#onFitSet,
      importModule: MapDialog.#onImportModule,
      importFile: MapDialog.#onImportFile,
      exportSet: MapDialog.#onExportSet,
      deleteSet: MapDialog.#onDeleteSet,
      addPin: MapDialog.#onAddPin,
      editPin: MapDialog.#onEditPin,
      flyPin: MapDialog.#onFlyPin,
      togglePin: MapDialog.#onTogglePin,
      togglePins: MapDialog.#onTogglePins,
      generate: MapDialog.#onGenerate,
      updateScene: MapDialog.#onUpdateScene
    }
  };

  static PARTS = { main: { template: `modules/${MODULE_ID}/templates/map-dialog.hbs` } };

  static #instance = null;

  /**
   * Open the window, for a new scene or, given a map scene, for that scene. Opened again for what it shows already,
   * it comes to the front as it is.
   * @param {object} [options]
   * @param {Scene|null} [options.scene]  a scene the module made, or a dataset module brought
   */
  static open({ scene = null } = {}) {
    if (!game.user.isGM) return;
    MapDialog.#instance ??= new MapDialog();
    const dialog = MapDialog.#instance;
    const sceneId = isMapScene(scene) ? scene.id : null;
    if (dialog.rendered && sceneId === dialog.#sceneId) {
      if (dialog.minimized) dialog.maximize();
      dialog.bringToFront();
      return dialog;
    }
    dialog.#show(sceneId);
    dialog.render({ force: true, window: { title: dialog.title } });
    return dialog;
  }

  /** The scene whose map the window shows, or null for a new scene. */
  #sceneId = null;
  /** The size of the scene's image, as a key of SIZES, while the window shows a scene. */
  #size = null;
  /** The edges of a scene that has no view (one from a dataset module), to fit once the window has its width. */
  #pending = null;
  #map = null;
  #markers = new Map();
  #observer = null;
  #view = null;
  #busy = false;
  #hook = null;
  #typeHook = null;
  #selected = new Set();
  /** Whether the map is small enough for walls, as the window shows it now. */
  #wallsOk = false;

  /* -------------------------------------------- */

  /** The scene whose map the window shows, while it is still there. */
  get scene() {
    return (this.#sceneId && game.scenes.get(this.#sceneId)) || null;
  }

  /** @override */
  get title() {
    const scene = this.scene;
    return scene ? loc("SceneTitle", { name: scene.name }) : super.title;
  }

  /** Show a scene's map, or the last new map without one. What the window showed for a new scene is kept first. */
  #show(sceneId) {
    if (this.rendered && !this.#sceneId) this.#saveView();
    this.#view = null;
    this.#size = null;
    this.#pending = null;
    this.#selected.clear();
    this.#sceneId = sceneId;
  }

  /**
   * What the map shows: centre, zoom of the page, style and set. A scene's comes from how it was made. A new scene
   * starts where the last one was left, with no set: it gets one of its own.
   */
  get view() {
    if (this.#view) return this.#view;
    const saved = game.settings.get(MODULE_ID, "lastView") ?? {};
    // Before 0.3.0 the window kept the zoom of its own map instead, which is near enough to start from
    const { zoom, ...rest } = saved;
    const last = { ...DEFAULT_VIEW, ...rest, pageZoom: saved.pageZoom ?? zoom ?? DEFAULT_VIEW.pageZoom, setId: null };
    const flags = this.scene?.flags?.[MODULE_ID];
    if (!flags) {
      this.#view = last;
      return this.#view;
    }
    const made = flags.view;
    const hasView = Array.isArray(made?.center) && Number.isFinite(made?.zoom);
    this.#view = {
      center: hasView ? made.center : last.center,
      pageZoom: hasView ? made.zoom : last.pageZoom,
      styleKey: made?.styleKey ?? last.styleKey,
      setId: flags.setId ?? null,
      walls: !!made?.walls
    };
    // A scene from a dataset module may have only its edges
    if (!hasView) this.#pending = flags.bounds;
    return this.#view;
  }

  /** The size of the scene to draw: the scene's own, or for a new scene the world's setting. */
  get size() {
    const fallback = game.settings.get(MODULE_ID, "sceneSize");
    const scene = this.scene;
    if (!scene) return fallback;
    const own = `${scene.width}x${scene.height}`;
    this.#size ??= own in SIZES ? own : fallback;
    return this.#size;
  }

  get set() {
    return this.view.setId ? sets.getSet(this.view.setId) : null;
  }

  /** @override */
  async _prepareContext() {
    const custom = game.settings.get(MODULE_ID, "customStyle");
    const styles = Object.entries(STYLES).map(([key, s]) => ({ key, label: s.label }));
    if (custom) styles.push({ key: "custom", label: loc("StyleCustom") });
    if (!styles.some(s => s.key === this.view.styleKey)) this.view.styleKey = "liberty";
    for (const s of styles) s.selected = s.key === this.view.styleKey;
    const size = this.size;
    const sizes = Object.keys(SIZES).map(key => ({ key, label: key.replace("x", " × "), selected: key === size }));
    return { styles, sizes, scene: this.scene?.name ?? null };
  }

  /** @override */
  _onRender(context, options) {
    super._onRender?.(context, options);
    const root = this.element;
    this.#destroyMap();

    // The map keeps the shape of the scene: 16:9, as large as the window allows
    const stage = root.querySelector(".omc-stage");
    const holder = root.querySelector(".omc-map");
    const fitMap = () => {
      const w = stage.clientWidth,
        h = stage.clientHeight;
      if (!w || !h) return;
      const width = Math.floor(Math.min(w, (h * 16) / 9));
      holder.style.width = `${width}px`;
      holder.style.height = `${Math.floor((width * 9) / 16)}px`;
      if (!this.#map) return;
      // A resize is not a move of the map: the window shows the same page, larger or smaller
      const { center, pageZoom } = this.view;
      this.#map.resize();
      Object.assign(this.view, { center, pageZoom });
      this.#place();
    };
    fitMap();
    this.#observer = new ResizeObserver(fitMap);
    this.#observer.observe(stage);

    this.#map = new maplibregl.Map({
      container: holder,
      style: styleUrl(this.view.styleKey),
      center: this.view.center,
      zoom: this.#windowZoom(),
      // The window resizes the map itself, keeping the page it shows
      trackResize: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false
    });
    this.#map.touchZoomRotate.disableRotation();
    this.#map.keyboard.disableRotation();
    this.#map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-left");
    this.#map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    this.#map.on("moveend", () => this.#onMove());
    this.#map.on("contextmenu", event => this.#editPin(null, event.lngLat).catch(reportError));
    this.#map.on("error", event => console.warn(`${MODULE_ID} |`, event.error ?? event));
    this.#place();
    this.#onMove();

    root.querySelector("select[name=set]").addEventListener("change", event => {
      this.view.setId = event.target.value || null;
      this.#selected.clear();
      this.#refreshPins();
      this.#fitSet();
    });
    root.querySelector("select[name=style]").addEventListener("change", event => {
      this.view.styleKey = event.target.value;
      this.#map.setStyle(styleUrl(this.view.styleKey));
    });
    root.querySelector("select[name=size]").addEventListener("change", event => {
      // A scene's size changes when it is drawn again; for new scenes it is the world's setting
      if (this.#sceneId) this.#size = event.target.value;
      else game.settings.set(MODULE_ID, "sceneSize", event.target.value);
    });
    root.querySelector("input[name=walls]").addEventListener("change", event => {
      this.view.walls = event.target.checked;
    });
    root.querySelector(".omc-search").addEventListener("input", () => this.#filterList());
    root
      .querySelector(".omc-types")
      .addEventListener("click", event => onTypeClick(event, "window")?.catch(reportError));
    root.querySelector(".omc-pins").addEventListener("change", event => {
      if (!event.target.matches(".omc-pick")) return;
      const id = event.target.closest("[data-pin-id]").dataset.pinId;
      if (event.target.checked) this.#selected.add(id);
      else this.#selected.delete(id);
      this.#refreshCount();
    });
    root.querySelector(".omc-all").addEventListener("change", event => {
      // Every pin the search leaves in the list
      for (const li of root.querySelectorAll(".omc-pins li:not([hidden])")) {
        li.querySelector(".omc-pick").checked = event.target.checked;
        if (event.target.checked) this.#selected.add(li.dataset.pinId);
        else this.#selected.delete(li.dataset.pinId);
      }
      this.#refreshCount();
    });
    root.querySelector(".omc-move").addEventListener("change", event => {
      for (const marker of this.#markers.values()) marker.setDraggable(event.target.checked);
    });
    root.querySelector(".omc-file").addEventListener("change", event => this.#onFileChosen(event));

    this.#refreshTypes();
    this.#refreshSets();
    this.#refreshPins();

    // The types the GM works with here; the canvas has a filter of its own
    this.#typeHook ??= Hooks.on(FILTER_HOOK, where => {
      if (where !== "window" || !this.rendered) return;
      this.#refreshTypes();
      this.#filterList();
    });

    // Sets change elsewhere too: a pin dragged on its scene, another GM
    this.#hook ??= Hooks.on(`${MODULE_ID}.setChanged`, () => {
      if (!this.rendered) return;
      this.#refreshSets();
      this.#refreshPins();
    });
  }

  /** @override */
  _onClose(options) {
    super._onClose?.(options);
    // A scene keeps its own view; the next new map starts where the last one was left
    if (!this.#sceneId) this.#saveView();
    this.#destroyMap();
    if (this.#hook !== null) Hooks.off(`${MODULE_ID}.setChanged`, this.#hook);
    this.#hook = null;
    if (this.#typeHook !== null) Hooks.off(FILTER_HOOK, this.#typeHook);
    this.#typeHook = null;
  }

  #destroyMap() {
    this.#observer?.disconnect();
    this.#observer = null;
    for (const marker of this.#markers.values()) marker.remove();
    this.#markers.clear();
    this.#map?.remove();
    this.#map = null;
  }

  /** The width of the map in the window, in CSS pixels; 0 before the window has its size. */
  #width() {
    return this.element?.querySelector(".omc-map")?.clientWidth ?? 0;
  }

  /** The zoom of the window's map that shows the view's page. */
  #windowZoom() {
    const width = this.#width();
    return width ? zoomForWidth(this.view.pageZoom, BASE_WIDTH, width) : this.view.pageZoom;
  }

  /** Show the view's page in the window, once the window has its width; a scene with only its edges, those. */
  #place() {
    if (!this.#map || !this.#width()) return;
    const bounds = this.#pending;
    this.#pending = null;
    if (!bounds) return this.#map.jumpTo({ center: this.view.center, zoom: this.#windowZoom() });
    this.#map.fitBounds(
      [
        [bounds.west, bounds.south],
        [bounds.east, bounds.north]
      ],
      { animate: false, padding: 0 }
    );
  }

  /** Keep where the map is for the next new scene; not its set, which belongs to the scene it was made for. */
  #saveView() {
    if (this.#map) this.#onMove();
    const { center, pageZoom, styleKey, walls } = this.view;
    game.settings.set(MODULE_ID, "lastView", { center, pageZoom, styleKey, walls });
  }

  #onMove() {
    const c = this.#map.getCenter();
    const width = this.#width();
    this.view.center = [c.lng, c.lat];
    if (width) this.view.pageZoom = zoomForWidth(this.#map.getZoom(), width, BASE_WIDTH);
    const b = this.#map.getBounds();
    const bounds = { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
    const across = metresAcross(bounds);
    const el = this.element?.querySelector(".omc-coords");
    if (el) {
      el.textContent = `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)} · z${this.view.pageZoom.toFixed(2)} · ${formatDistance(across)}`;
    }
    this.#wallsOk = wallsAllowed(bounds);
    this.#refreshWalls(across);
  }

  /**
   * The walls box says whether walls can be made at this zoom: it can be ticked only when the map is small enough,
   * and says how far it is across when it is not. The GM's choice is kept while the box cannot be ticked.
   */
  #refreshWalls(across) {
    const box = this.element?.querySelector("input[name=walls]");
    if (!box) return;
    const label = box.closest("label");
    box.disabled = !this.#wallsOk;
    box.checked = this.#wallsOk && !!this.view.walls;
    label.classList.toggle("omc-unavailable", !this.#wallsOk);
    label.querySelector("span").textContent = loc(this.#wallsOk ? "Walls.Label" : "Walls.ZoomIn");
    label.dataset.tooltip = this.#wallsOk
      ? loc("Walls.Hint")
      : loc("Walls.TooWide", { now: formatDistance(across), max: formatDistance(WALLS_MAX_METRES) });
  }

  /* -------------------------------------------- */
  /*  Sets and pins in the window                 */
  /* -------------------------------------------- */

  /** The sets to choose from, after a new set of its own for the scene, which is chosen while no set is. */
  #refreshSets() {
    const select = this.element.querySelector("select[name=set]");
    const known = Object.values(sets.getSets()).sort((a, b) => a.name.localeCompare(b.name));
    if (!known.some(s => s.id === this.view.setId)) this.view.setId = null;
    const own = `<option value="" ${this.view.setId ? "" : "selected"}>${esc(loc("Set.Own"))}</option>`;
    select.innerHTML =
      own +
      known
        .map(
          s =>
            `<option value="${esc(s.id)}" ${s.id === this.view.setId ? "selected" : ""}>${esc(s.name)} (${s.pins.length})</option>`
        )
        .join("");
  }

  #refreshPins() {
    const set = this.set;
    const list = this.element.querySelector(".omc-pins");
    const draggable = this.element.querySelector(".omc-move").checked;
    for (const marker of this.#markers.values()) marker.remove();
    this.#markers.clear();

    const pins = [...(set?.pins ?? [])].sort((a, b) => a.label.localeCompare(b.label));
    const ids = new Set(pins.map(p => p.id));
    for (const id of this.#selected) if (!ids.has(id)) this.#selected.delete(id);
    list.innerHTML = pins
      .map(
        p => `
      <li data-pin-id="${esc(p.id)}" data-type="${esc(p.type)}" data-search="${esc(p.label.toLowerCase())}" class="${p.visible ? "omc-shown" : ""}">
        <input type="checkbox" class="omc-pick" ${this.#selected.has(p.id) ? "checked" : ""}>
        <img src="${iconPath(p.type)}" alt="">
        <a data-action="flyPin" class="omc-name">${esc(p.label) || "—"}</a>
        <a data-action="togglePin" data-tooltip="${p.visible ? "OMC.Visibility.Hide" : "OMC.Visibility.Show"}"><i class="fa-solid ${p.visible ? "fa-eye" : "fa-eye-slash"}"></i></a>
        ${p.sceneUuid ? `<i class="fa-solid fa-map" data-tooltip="OMC.Pin.Scene"></i>` : ""}
        ${p.journalUuid ? `<i class="fa-solid fa-book-open" data-tooltip="OMC.Pin.Journal"></i>` : ""}
        <a data-action="editPin" data-tooltip="OMC.Pin.Edit"><i class="fa-solid fa-pen"></i></a>
      </li>`
      )
      .join("");

    for (const pin of pins) {
      const el = document.createElement("div");
      el.className = `omc-marker${pin.visible ? " omc-visible" : ""}${pin.sceneUuid ? " omc-linked" : ""}`;
      el.dataset.type = pin.type;
      el.title = pin.label;
      el.innerHTML = `<img src="${iconPath(pin.type)}" alt="">`;
      el.addEventListener("click", event => {
        event.stopPropagation();
        this.#editPin(pin.id);
      });
      el.addEventListener("contextmenu", event => event.stopPropagation());
      const marker = new maplibregl.Marker({ element: el, draggable }).setLngLat([pin.lng, pin.lat]).addTo(this.#map);
      marker.on("dragend", () => this.#onMarkerDragged(pin.id, marker.getLngLat()));
      this.#markers.set(pin.id, marker);
    }
    this.#filterList();
  }

  /** The list keeps the pins the search finds, of the types shown; the map draws the pins of the types shown. */
  #filterList() {
    const query = this.element.querySelector(".omc-search").value.trim().toLowerCase();
    const hidden = hiddenTypes("window");
    for (const li of this.element.querySelectorAll(".omc-pins li")) {
      li.hidden = (!!query && !li.dataset.search.includes(query)) || !typeShown(li.dataset.type, hidden);
    }
    for (const marker of this.#markers.values()) {
      const el = marker.getElement();
      el.classList.toggle("omc-filtered", !typeShown(el.dataset.type, hidden));
    }
    this.#refreshCount();
  }

  #refreshTypes() {
    this.element.querySelector(".omc-types").innerHTML = typeButtonsHtml(hiddenTypes("window"));
  }

  #refreshCount() {
    const total = this.set?.pins.length ?? 0;
    this.element.querySelector(".omc-count").textContent = loc("Visibility.Count", {
      count: this.#selected.size,
      total
    });
    // The box at the top speaks for the pins the search leaves in the list
    const shown = [...this.element.querySelectorAll(".omc-pins li:not([hidden])")];
    const picked = shown.filter(li => this.#selected.has(li.dataset.pinId)).length;
    const all = this.element.querySelector(".omc-all");
    all.checked = !!shown.length && picked === shown.length;
    all.indeterminate = !!picked && picked < shown.length;
  }

  async #toggleSelected() {
    if (!this.set) return;
    if (!this.#selected.size) return ui.notifications.warn(loc("Visibility.PickFirst"));
    ui.notifications.info(
      loc("Visibility.Toggled", await sets.togglePinsVisible({ [this.set.id]: [...this.#selected] }))
    );
  }

  #fitSet() {
    const set = this.set;
    const r = set?.region ?? null;
    if (!r) return;
    this.#map.fitBounds(
      [
        [r.west, r.south],
        [r.east, r.north]
      ],
      { animate: false }
    );
  }

  async #onMarkerDragged(pinId, lngLat) {
    const set = this.set;
    const pin = set?.pins.find(p => p.id === pinId);
    if (!pin) return;
    pin.lat = Number(lngLat.lat.toFixed(6));
    pin.lng = Number(lngLat.lng.toFixed(6));
    await sets.saveSet(set);
  }

  /* -------------------------------------------- */
  /*  The pin form                                */
  /* -------------------------------------------- */

  /** Open the pin form. The first pin of a scene with a set of its own makes that set. */
  async #editPin(pinId, lngLat = null) {
    const set = this.set ?? (await this.#makeOwnSet());
    if (!set) return;
    return editPin(set.id, pinId, lngLat);
  }

  /**
   * Make the new set of its own for the scene, named as the GM says, and choose it. A scene the window shows that has
   * no set yet is attached to it at once, so its pins show on the scene as they are added.
   * @returns {Promise<object|null>}  the set, or null when the GM gave no name
   */
  async #makeOwnSet() {
    const scene = this.scene;
    const set = await this.#askNewSet(scene?.name ?? this.#newSceneName());
    if (set && scene && !sets.getSet(scene.flags[MODULE_ID]?.setId)) {
      await scene.update({ [`flags.${MODULE_ID}.setId`]: set.id });
    }
    return set;
  }

  /** A name for a new scene with no set to name it after: Map 1, Map 2… */
  #newSceneName() {
    return `${loc("Generate.DefaultName")} ${game.scenes.filter(isMapScene).length + 1}`;
  }

  /* -------------------------------------------- */
  /*  Actions                                     */
  /* -------------------------------------------- */

  #currentRegion() {
    const b = this.#map.getBounds();
    return { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
  }

  /**
   * Ask for a name and make a set of it, attached to the region the map shows, then choose it.
   * @param {string} [suggestion]  the name the form starts with
   * @returns {Promise<object|null>}  the set, or null when the GM gave no name
   */
  async #askNewSet(suggestion = "") {
    const name = await DialogV2.prompt({
      window: { title: loc("Set.New") },
      content: `<div class="form-group"><label>${esc(loc("Set.Name"))}</label>
        <div class="form-fields"><input type="text" name="name" value="${esc(suggestion)}" autofocus></div>
        <p class="hint">${esc(loc("Set.RegionHint"))}</p></div>`,
      ok: { callback: (_event, button) => button.form.elements.name.value.trim() },
      rejectClose: false
    });
    if (!name) return null;
    const set = await sets.createSet(name, this.#currentRegion());
    this.view.setId = set.id;
    this.#refreshSets();
    this.#refreshPins();
    return set;
  }

  static async #onNewSet() {
    await this.#askNewSet();
  }

  static async #onEditSet() {
    const set = this.set;
    if (!set) return ui.notifications.warn(loc("Set.NeedOne"));
    const result = await DialogV2.prompt({
      window: { title: loc("Set.Edit") },
      content: `<div class="form-group"><label>${esc(loc("Set.Name"))}</label>
        <div class="form-fields"><input type="text" name="name" value="${esc(set.name)}" autofocus></div></div>
        <div class="form-group"><label>${esc(loc("Set.UseView"))}</label>
        <div class="form-fields"><input type="checkbox" name="region"></div>
        <p class="hint">${esc(loc("Set.UseViewHint"))}</p></div>`,
      ok: {
        callback: (_event, button) => ({
          name: button.form.elements.name.value.trim(),
          region: button.form.elements.region.checked
        })
      },
      rejectClose: false
    });
    if (!result) return;
    const fresh = sets.getSet(set.id);
    if (result.name) fresh.name = result.name;
    if (result.region) fresh.region = this.#currentRegion();
    await sets.saveSet(fresh);
  }

  static #onFitSet() {
    this.#fitSet();
  }

  static async #onImportModule() {
    const list = sets.listModuleDatasets();
    if (!list.length) return ui.notifications.warn(loc("Import.NoModules"));
    const known = sets.getSets();
    const key = await DialogV2.prompt({
      window: { title: loc("Set.ImportModule") },
      content: `<div class="form-group"><label>${esc(loc("Import.Dataset"))}</label><div class="form-fields">
        <select name="dataset">${list
          .map(
            d => `<option value="${esc(d.key)}">${esc(d.name)} — ${esc(d.moduleTitle)}
        ${sets.slugify(d.id) in known ? ` (${esc(loc("Import.Update"))})` : ""}</option>`
          )
          .join("")}</select></div>
        <p class="hint">${esc(loc("Import.Hint"))}</p></div>`,
      ok: { label: loc("Import.Do"), callback: (_event, button) => button.form.elements.dataset.value },
      rejectClose: false
    });
    const entry = list.find(d => d.key === key);
    if (!entry) return;
    try {
      const set = await sets.importModuleDataset(entry);
      this.view.setId = set.id;
      this.#refreshSets();
      this.#refreshPins();
      this.#fitSet();
      ui.notifications.info(loc("Import.Done", { name: set.name, count: set.pins.length }));
    } catch (err) {
      console.error(err);
      ui.notifications.error(loc("Import.Failed", { error: err.message }));
    }
  }

  static #onImportFile() {
    const input = this.element.querySelector(".omc-file");
    input.value = "";
    input.click();
  }

  async #onFileChosen(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await foundry.utils.readTextFromFile(file));
      const dataset = sets.parseDataset(data, file.name.replace(/\.json$/i, ""));
      if (sets.getSet(dataset.id)) {
        const ok = await DialogV2.confirm({
          window: { title: loc("Set.ImportFile") },
          content: `<p>${esc(loc("Import.Confirm", { name: sets.getSet(dataset.id).name }))}</p>`,
          rejectClose: false
        });
        if (!ok) return;
      }
      const set = await sets.importDataset(dataset);
      this.view.setId = set.id;
      this.#refreshSets();
      this.#refreshPins();
      this.#fitSet();
      ui.notifications.info(loc("Import.Done", { name: set.name, count: set.pins.length }));
    } catch (err) {
      console.error(err);
      ui.notifications.error(loc("Import.Failed", { error: err.message }));
    }
  }

  static #onExportSet() {
    if (!this.set) return ui.notifications.warn(loc("Set.NeedOne"));
    sets.exportSet(this.set.id);
  }

  static async #onDeleteSet() {
    const set = this.set;
    if (!set) return;
    const ok = await DialogV2.confirm({
      window: { title: loc("Set.Delete") },
      content: `<p>${esc(loc("Set.DeleteConfirm", { name: set.name, count: set.pins.length }))}</p>`,
      rejectClose: false
    });
    if (!ok) return;
    await sets.deleteSet(set.id);
  }

  static #onAddPin() {
    return this.#editPin(null, this.#map.getCenter());
  }

  static #onEditPin(_event, target) {
    return this.#editPin(target.closest("[data-pin-id]").dataset.pinId);
  }

  static async #onTogglePin(_event, target) {
    if (!this.set) return;
    await sets.setPinsVisible(this.set.id, [target.closest("[data-pin-id]").dataset.pinId], null);
  }

  static #onTogglePins() {
    return this.#toggleSelected();
  }

  static #onFlyPin(_event, target) {
    const pin = this.set?.pins.find(p => p.id === target.closest("[data-pin-id]").dataset.pinId);
    if (!pin) return;
    this.#map.flyTo({ center: [pin.lng, pin.lat], zoom: Math.max(this.#map.getZoom(), 14) });
  }

  /** The view as a 1920 px wide page: the same edges as the window shows, whatever the window's size. */
  #exportView() {
    const c = this.#map.getCenter();
    const [width, height] = SIZES[this.size] ?? SIZES["3840x2160"];
    return {
      styleKey: this.view.styleKey,
      style: styleUrl(this.view.styleKey),
      center: [c.lng, c.lat],
      zoom: zoomForWidth(this.#map.getZoom(), this.#width(), BASE_WIDTH),
      width,
      height,
      walls: this.#withWalls()
    };
  }

  /** Whether the scene gets walls: the box is ticked, and the map is small enough for it to be. */
  #withWalls() {
    return this.#wallsOk && !!this.view.walls;
  }

  /** What the scene will be made with: its pins, and its walls when it gets them, or loses those it had. */
  #madeWithHtml(set) {
    let walls = "";
    if (this.#withWalls()) walls = loc("Walls.With");
    else if (this.scene?.walls.some(isBuildingWall)) walls = loc("Walls.Removed");
    return `<p class="hint">${esc(this.#setHint(set))}</p>${walls ? `<p class="hint">${esc(walls)}</p>` : ""}`;
  }

  /** The scene is ready; with walls, how many. */
  #reportDone(scene) {
    const walls = scene.walls.filter(isBuildingWall).length;
    ui.notifications.info(
      walls ? loc("Generate.DoneWalls", { name: scene.name, count: walls }) : loc("Generate.Done", { name: scene.name })
    );
  }

  async #run(label, work) {
    if (this.#busy) return;
    this.#busy = true;
    this.element.classList.add("omc-busy");
    ui.notifications.info(label);
    try {
      return await work();
    } catch (err) {
      console.error(err);
      ui.notifications.error(loc("Generate.Failed", { error: err.message }));
    } finally {
      this.#busy = false;
      this.element?.classList.remove("omc-busy");
    }
  }

  /** What the scene's pins will be: those of the set chosen, shared with its other scenes, or a set of its own. */
  #setHint(set) {
    return set ? loc("Generate.WithSet", { name: set.name }) : loc("Generate.OwnSet");
  }

  /**
   * Run work with the id of the set chosen, or with a new set of its own named `name` and attached to the region
   * the map shows. The new set is deleted again if the work fails.
   */
  async #withSet(set, name, work) {
    if (set) return work(set.id);
    const own = await sets.createSet(name, this.#currentRegion());
    try {
      return await work(own.id);
    } catch (err) {
      await sets.deleteSet(own.id);
      throw err;
    }
  }

  static async #onGenerate() {
    const set = this.set;
    // A set's first scene is named after it; its next ones are numbered
    const made = set ? game.scenes.filter(s => s.flags?.[MODULE_ID]?.setId === set.id).length : 0;
    const suggestion = set ? (made ? `${set.name} ${made + 1}` : set.name) : this.#newSceneName();
    const name = await DialogV2.prompt({
      window: { title: loc("Generate.Label") },
      content: `<div class="form-group"><label>${esc(loc("Generate.Name"))}</label>
        <div class="form-fields"><input type="text" name="name" value="${esc(suggestion)}" autofocus></div>
        ${this.#madeWithHtml(set)}</div>`,
      ok: { label: loc("Generate.Label"), callback: (_event, button) => button.form.elements.name.value.trim() },
      rejectClose: false
    });
    if (!name) return;
    const view = this.#exportView();
    const scene = await this.#run(loc("Generate.Working"), () =>
      this.#withSet(set, name, setId => createMapScene({ name, setId, ...view }))
    );
    if (scene) this.#reportDone(scene);
  }

  /** Draw the scene the window shows again, from what the window shows: view, style, size and pin set. */
  static async #onUpdateScene() {
    const scene = this.scene;
    if (!scene) return ui.notifications.warn(loc("Update.Gone"));
    const set = this.set;
    const ok = await DialogV2.confirm({
      window: { title: loc("Update.Label") },
      content: `<p>${esc(loc("Update.Confirm", { name: scene.name }))}</p>
        ${this.#madeWithHtml(set)}`,
      rejectClose: false
    });
    if (!ok) return;
    const view = this.#exportView();
    const done = await this.#run(loc("Generate.Working"), () =>
      this.#withSet(set, scene.name, setId => regenerateScene(scene, { setId, ...view }))
    );
    if (done) this.#reportDone(done);
  }
}
