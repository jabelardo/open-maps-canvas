// The map window: a 16:9 view of the map (what it shows is what the scene will show), the pin sets and their pins.
import { BASE_WIDTH, esc, iconPath, loc, MODULE_ID, SIZES, STYLES } from "./constants.mjs";
import { editPin } from "./pin-editor.mjs";
import * as sets from "./pin-sets.mjs";
import { createMapScene, regenerateScene } from "./scene-builder.mjs";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;

const DEFAULT_VIEW = { center: [-66.9036, 10.4806], zoom: 11, styleKey: "liberty", setId: null };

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
      regenerate: MapDialog.#onRegenerate
    }
  };

  static PARTS = { main: { template: `modules/${MODULE_ID}/templates/map-dialog.hbs` } };

  static #instance = null;

  static open() {
    if (!game.user.isGM) return;
    MapDialog.#instance ??= new MapDialog();
    MapDialog.#instance.render({ force: true });
    return MapDialog.#instance;
  }

  #map = null;
  #markers = new Map();
  #observer = null;
  #view = null;
  #busy = false;
  #hook = null;
  #selected = new Set();

  /* -------------------------------------------- */

  get view() {
    this.#view ??= { ...DEFAULT_VIEW, ...(game.settings.get(MODULE_ID, "lastView") ?? {}) };
    return this.#view;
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
    const size = game.settings.get(MODULE_ID, "sceneSize");
    const sizes = Object.keys(SIZES).map(key => ({ key, label: key.replace("x", " × "), selected: key === size }));
    return { styles, sizes };
  }

  /** @override */
  _onRender(context, options) {
    super._onRender?.(context, options);
    const root = this.element;
    this.#destroyMap();

    const known = sets.getSets();
    if (!(this.view.setId in known)) this.view.setId = Object.keys(known)[0] ?? null;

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
      this.#map?.resize();
    };
    fitMap();
    this.#observer = new ResizeObserver(fitMap);
    this.#observer.observe(stage);

    this.#map = new maplibregl.Map({
      container: holder,
      style: styleUrl(this.view.styleKey),
      center: this.view.center,
      zoom: this.view.zoom,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false
    });
    this.#map.touchZoomRotate.disableRotation();
    this.#map.keyboard.disableRotation();
    this.#map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-left");
    this.#map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    this.#map.on("moveend", () => this.#onMove());
    this.#map.on("contextmenu", event => this.#editPin(null, event.lngLat));
    this.#map.on("error", event => console.warn(`${MODULE_ID} |`, event.error ?? event));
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
      game.settings.set(MODULE_ID, "sceneSize", event.target.value);
    });
    root.querySelector(".omc-search").addEventListener("input", () => this.#filterList());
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

    this.#refreshSets();
    this.#refreshPins();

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
    this.#saveView();
    this.#destroyMap();
    if (this.#hook !== null) Hooks.off(`${MODULE_ID}.setChanged`, this.#hook);
    this.#hook = null;
  }

  #destroyMap() {
    this.#observer?.disconnect();
    this.#observer = null;
    for (const marker of this.#markers.values()) marker.remove();
    this.#markers.clear();
    this.#map?.remove();
    this.#map = null;
  }

  #saveView() {
    if (this.#map) {
      const c = this.#map.getCenter();
      this.view.center = [c.lng, c.lat];
      this.view.zoom = this.#map.getZoom();
    }
    game.settings.set(MODULE_ID, "lastView", { ...this.view });
  }

  #onMove() {
    const c = this.#map.getCenter();
    this.view.center = [c.lng, c.lat];
    this.view.zoom = this.#map.getZoom();
    const el = this.element.querySelector(".omc-coords");
    if (el) el.textContent = `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)} · z${this.view.zoom.toFixed(2)}`;
  }

  /* -------------------------------------------- */
  /*  Sets and pins in the window                 */
  /* -------------------------------------------- */

  #refreshSets() {
    const select = this.element.querySelector("select[name=set]");
    const known = Object.values(sets.getSets()).sort((a, b) => a.name.localeCompare(b.name));
    if (!known.some(s => s.id === this.view.setId)) this.view.setId = known[0]?.id ?? null;
    select.innerHTML = known.length
      ? known
          .map(
            s =>
              `<option value="${esc(s.id)}" ${s.id === this.view.setId ? "selected" : ""}>${esc(s.name)} (${s.pins.length})</option>`
          )
          .join("")
      : `<option value="">${esc(loc("Set.None"))}</option>`;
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
      <li data-pin-id="${esc(p.id)}" data-search="${esc(p.label.toLowerCase())}" class="${p.visible ? "omc-shown" : ""}">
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
    this.#filterList();

    for (const pin of pins) {
      const el = document.createElement("div");
      el.className = `omc-marker${pin.visible ? " omc-visible" : ""}${pin.sceneUuid ? " omc-linked" : ""}`;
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
  }

  #filterList() {
    const query = this.element.querySelector(".omc-search").value.trim().toLowerCase();
    for (const li of this.element.querySelectorAll(".omc-pins li")) {
      li.hidden = !!query && !li.dataset.search.includes(query);
    }
    this.#refreshCount();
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

  #editPin(pinId, lngLat = null) {
    if (!this.set) return ui.notifications.warn(loc("Set.NeedOne"));
    return editPin(this.set.id, pinId, lngLat);
  }

  /* -------------------------------------------- */
  /*  Actions                                     */
  /* -------------------------------------------- */

  #currentRegion() {
    const b = this.#map.getBounds();
    return { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
  }

  static async #onNewSet() {
    const name = await DialogV2.prompt({
      window: { title: loc("Set.New") },
      content: `<div class="form-group"><label>${esc(loc("Set.Name"))}</label>
        <div class="form-fields"><input type="text" name="name" autofocus></div>
        <p class="hint">${esc(loc("Set.RegionHint"))}</p></div>`,
      ok: { callback: (_event, button) => button.form.elements.name.value.trim() },
      rejectClose: false
    });
    if (!name) return;
    const set = await sets.createSet(name, this.#currentRegion());
    this.view.setId = set.id;
    this.#refreshSets();
    this.#refreshPins();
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
    this.#editPin(null, this.#map.getCenter());
  }

  static #onEditPin(_event, target) {
    this.#editPin(target.closest("[data-pin-id]").dataset.pinId);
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
    const holder = this.element.querySelector(".omc-map");
    const c = this.#map.getCenter();
    const [width, height] = SIZES[game.settings.get(MODULE_ID, "sceneSize")] ?? SIZES["3840x2160"];
    return {
      styleKey: this.view.styleKey,
      style: styleUrl(this.view.styleKey),
      center: [c.lng, c.lat],
      zoom: this.#map.getZoom() + Math.log2(BASE_WIDTH / holder.clientWidth),
      width,
      height
    };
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

  static async #onGenerate() {
    const set = this.set;
    const suggestion = set
      ? `${set.name} ${game.scenes.filter(s => s.flags?.[MODULE_ID]?.setId === set.id).length + 1}`
      : loc("Generate.DefaultName");
    const name = await DialogV2.prompt({
      window: { title: loc("Generate.Label") },
      content: `<div class="form-group"><label>${esc(loc("Generate.Name"))}</label>
        <div class="form-fields"><input type="text" name="name" value="${esc(suggestion)}" autofocus></div>
        <p class="hint">${esc(set ? loc("Generate.WithSet", { name: set.name }) : loc("Generate.NoSet"))}</p></div>`,
      ok: { label: loc("Generate.Label"), callback: (_event, button) => button.form.elements.name.value.trim() },
      rejectClose: false
    });
    if (!name) return;
    const view = this.#exportView();
    const scene = await this.#run(loc("Generate.Working"), () =>
      createMapScene({ name, setId: set?.id ?? null, ...view })
    );
    if (scene) ui.notifications.info(loc("Generate.Done", { name: scene.name }));
  }

  static async #onRegenerate() {
    const scene = canvas.scene;
    if (!scene?.flags?.[MODULE_ID]?.view) return ui.notifications.warn(loc("Regenerate.NotOurs"));
    const ok = await DialogV2.confirm({
      window: { title: loc("Regenerate.Label") },
      content: `<p>${esc(loc("Regenerate.Confirm", { name: scene.name, style: this.view.styleKey }))}</p>`,
      rejectClose: false
    });
    if (!ok) return;
    const changes = { styleKey: this.view.styleKey, style: styleUrl(this.view.styleKey) };
    const done = await this.#run(loc("Generate.Working"), () => regenerateScene(scene, changes));
    if (done) ui.notifications.info(loc("Generate.Done", { name: scene.name }));
  }
}
