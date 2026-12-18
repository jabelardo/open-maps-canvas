// The map window: a 16:9 view of the map (what it shows is what the scene will show), the pin sets and their pins.
// Opened for a new scene, it is where the last new map was left, and the scene gets a new pin set of its own unless
// the GM chooses one to share. Opened for a map scene, it shows that scene's map as it was made (view, style, size and
// pin set), and can draw the scene again with what was changed.
import { BASE_WIDTH, esc, iconPath, isMapScene, loc, MODULE_ID, SIZES } from "./constants.mjs";
import { formatDistance, metresAcross, zoomForWidth } from "./geo.mjs";
import {
  describeSquare,
  fitSquare,
  MAX_SQUARE_PX,
  MIN_SQUARE_PX,
  squareFits,
  squareOf,
  squarePixels,
  systemSquare
} from "./grid.mjs";
import { applyDetails, DETAILS, detailLayers, drawnDetails, FLAT, keptDetails, leftOut } from "./map-details.mjs";
import { applyDateToMap, dateError, isDate } from "./ohm.mjs";
import { editPin } from "./pin-editor.mjs";
import { PinPlacing } from "./pin-placing.mjs";
import * as sets from "./pin-sets.mjs";
import { formatCoordinates, PlaceFinder } from "./place-search.mjs";
import { createMapScene, regenerateScene } from "./scene-builder.mjs";
import { hasBuildings, isStyleError, listThemes, themeFor, validateTheme } from "./themes.mjs";
import { FILTER_HOOK, hiddenTypes, onTypeClick, typeButtonsHtml, typeShown } from "./type-filter.mjs";
import { isMadeWall, WALLS_MAX_METRES, wallsAllowed } from "./walls.mjs";

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;

/** Keys the grid's list answers to, kept from Foundry, which would pan the canvas or close the window. */
const LIST_KEYS = new Set(["ArrowDown", "ArrowUp", "Escape", "Home", "End"]);

/**
 * Where the window starts the first time. A view's zoom is the zoom of the 1920 px wide page a scene is drawn from, so
 * the window shows the same page at any size: a larger window shows the same map larger, not more of it.
 */
const DEFAULT_VIEW = {
  center: [-66.9036, 10.4806],
  pageZoom: 12,
  styleKey: "liberty",
  setId: null,
  walls: false,
  grid: "none",
  // The square for tokens, {distance, units}; none for the game system's
  square: null,
  // The keys of the details left out of the map (map-details.mjs)
  details: [],
  // An optional OpenHistoricalMap date; empty for a modern map
  date: null
};

/** The window's panels, open unless the GM closed them. */
const PANELS = { pins: true, details: true };

function reportError(err) {
  console.error(err);
  ui.notifications.error(err.message);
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
      fitGrid: MapDialog.#onFitGrid,
      togglePanel: MapDialog.#onTogglePanel,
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
  /** What the map draws for the theme chosen: {key, label, style, attribution, buildings}, as themes.mjs resolves
   *  it; null while there is no style the map can draw. */
  #theme = null;
  /** The themes as listThemes() gave them when the window was drawn, so a theme chosen is not looked up again. */
  #entries = null;
  /** Every theme, validated and marked with its source and whether it is dated, for filtering by mode. */
  #allThemes = null;
  /** The theme last used in each mode, to return to when the date field is filled or cleared. */
  #last = { modern: "liberty", dated: "historical" };
  /** Counts the themes asked for, so that one that resolves after another was chosen is dropped. */
  #styleAsked = 0;
  #busy = false;
  #hook = null;
  #typeHook = null;
  #selected = new Set();
  /** The Add pins button: while on, a click on the map adds a pin there. */
  #placing = new PinPlacing(at => this.#editPin(null, at).catch(reportError));
  /** Whether the map is small enough for walls, as the window shows it now. */
  #wallsOk = false;
  /** Whether the theme the map draws draws buildings: without them there is nothing to put walls along. */
  #buildingsOk = true;
  /** The square for tokens on the scene, in its pixels, at the window's zoom and the scene's size. */
  #squarePx = 0;
  /** The question whether to draw the map at a scale the squares fit, while it is asked. */
  #fitting = null;
  /** The grid's box as it was last left: the square chosen, or empty for none. */
  #chosenGrid = "";
  /** The layers of the style the map has loaded that draw a detail; null until it has loaded one. */
  #detailLayers = null;
  /** The details the map leaves out now, as a string, so that it is changed only when they change. */
  #detailsShown = null;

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
    // The map of the scene shown before goes now, not when the window is drawn again: until then it would still
    // move, and write where it is into the view of the scene shown next
    this.#destroyMap();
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
    last.details = keptDetails(last.details);
    last.date = isDate(last.date) ? last.date : null;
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
      walls: !!made?.walls,
      grid: made?.grid === "square" ? "square" : "none",
      square: made?.square ?? null,
      // A scene made before details were left out draws all of them
      details: keptDetails(made?.details),
      date: made?.date ?? null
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
    const saved = game.settings.get(MODULE_ID, "lastView") ?? {};
    this.#last = { modern: saved.lastModern || "liberty", dated: saved.lastDated || "historical" };
    this.#entries = await listThemes();
    this.#allThemes = await this.#themes(this.#entries);
    const themes = this.#modeThemes(this.#allThemes, !!this.view.date);
    this.#last[this.view.date ? "dated" : "modern"] = this.view.styleKey;
    // The theme the window shows is resolved here, so that the map is made without awaiting anything. Its base
    // style is read the first time in a session, and a base that cannot be read leaves the window without a map
    // rather than without a window: the pins, the sets and the rest of it still work.
    this.#theme = await themeFor(this.view.styleKey, this.#entries, { dated: !!this.view.date }).catch(err => {
      reportError(err);
      return null;
    });
    const size = this.size;
    const sizes = Object.keys(SIZES).map(key => ({ key, label: key.replace("x", " × "), selected: key === size }));
    const details = DETAILS.map(({ key }) => ({
      key,
      label: loc(`Details.${key}`),
      shown: !this.view.details.includes(key)
    }));
    return {
      styles: themes,
      styleGroups: this.#styleGroups(themes),
      sizes,
      details,
      panels: this.#panels(),
      scene: this.scene?.name ?? null,
      date: this.view.date ?? ""
    };
  }

  /** Which of the window's panels are open, as the GM left them. */
  #panels() {
    return { ...PANELS, ...(game.settings.get(MODULE_ID, "windowPanels") ?? {}) };
  }

  /**
   * The themes the window offers, in the order the registry gives them, each marked with whether it can be
   * drawn. One that cannot is listed but not offered, so a theme the world brought that is broken, or that names
   * a style that is not there, says so in the list rather than after a scene is asked for. The themes built in
   * are not checked: they are the module's own, checking them would fetch six styles before the window opened,
   * and the one the window shows is read anyway. The theme the window shows must be one that can be drawn; a
   * scene whose own theme is gone falls back to the first that can, keeping the URL in its flags for the scene to
   * be drawn again. The themes are checked all at once, each with a time limit (themes.mjs).
   */
  async #themes(entries) {
    const checks = await Promise.all(
      entries.map(entry => (entry.source === "builtin" ? { ok: true, dated: !!entry.dated } : validateTheme(entry)))
    );
    return entries.map((entry, i) => ({
      ...entry,
      dated: !!(checks[i].dated ?? entry.dated),
      disabled: !checks[i].ok,
      reason: checks[i].ok ? null : loc(checks[i].reason)
    }));
  }

  /**
   * The themes of one mode: the dated ones while a date is set, the modern ones when it is empty. A theme that
   * cannot be drawn is listed with its reason, and if the one the window shows is gone or in the other mode, the
   * last theme of this mode is chosen, or the first that can be drawn.
   */
  #modeThemes(themes, hasDate) {
    const list = themes
      .filter(theme => (hasDate ? theme.dated || theme.dual : !theme.dated))
      .map(theme => ({ ...theme, selected: false }));
    if (!list.some(theme => theme.key === this.view.styleKey && !theme.disabled)) {
      const remembered = hasDate ? this.#last.dated : this.#last.modern;
      const shown =
        list.find(theme => theme.key === remembered && !theme.disabled) ?? list.find(theme => !theme.disabled);
      if (shown) {
        // Switching between modern and dated themes is not a missing theme: only warn when one of this mode's is gone
        const previous = themes.find(theme => theme.key === this.view.styleKey);
        const otherMode = previous && (hasDate ? !previous.dated && !previous.dual : previous.dated);
        if (this.view.styleKey && !otherMode)
          console.warn(`${MODULE_ID} | ${this.view.styleKey}: no such theme, or it cannot be drawn: ${shown.key}`);
        this.view.styleKey = shown.key;
      }
    }
    for (const theme of list) theme.selected = theme.key === this.view.styleKey;
    return list;
  }

  /**
   * The theme list's headings: the module's modern themes, its OHM-native historical styles, and the themes a
   * module, the world or the old custom style setting brings. Empty headings are left out.
   */
  #styleGroups(themes) {
    const groups = [
      { key: "modern", styles: themes.filter(theme => theme.source === "builtin" && !theme.dated) },
      { key: "historical", styles: themes.filter(theme => theme.source === "builtin" && theme.dated) },
      { key: "custom", styles: themes.filter(theme => theme.source !== "builtin") }
    ];
    return groups
      .filter(group => group.styles.length)
      .map(group => ({ ...group, label: loc(`StyleGroups.${group.key[0].toUpperCase()}${group.key.slice(1)}`) }));
  }

  /** The style list's options, as the template writes them, for the list to be changed without drawing the window. */
  #themeOptions(themes) {
    return this.#styleGroups(themes)
      .map(
        group =>
          `<optgroup label="${esc(group.label)}">${group.styles
            .map(
              theme =>
                `<option value="${esc(theme.key)}"${theme.selected ? " selected" : ""}${
                  theme.disabled ? ` disabled title="${esc(theme.reason ?? "")}"` : ""
                }>${esc(theme.label)}</option>`
            )
            .join("")}</optgroup>`
      )
      .join("");
  }

  /** Switch the list between the dated themes and the modern ones, and load the theme chosen in it. */
  async #switchMode(dated) {
    if (!this.#allThemes) return;
    const themes = this.#modeThemes(this.#allThemes, dated);
    const select = this.element?.querySelector("select[name=style]");
    if (select) {
      select.innerHTML = this.#themeOptions(themes);
      select.value = this.view.styleKey;
    }
    await this.#setStyle(this.view.styleKey);
  }

  /**
   * A date typed in the bar: empty keeps the modern map; a valid date switches to the dated themes (or, if a dated
   * theme is already shown, updates the map's date in place); a malformed or future one is refused and the box
   * goes back to what it showed.
   */
  async #onDateInput(input) {
    const value = input.value.trim();
    if (!value) {
      input.value = "";
      if (!this.view.date) return;
      this.view.date = null;
      await this.#switchMode(false);
      return;
    }
    const problem = dateError(value);
    if (problem) {
      ui.notifications.warn(loc(problem, { value }));
      input.value = this.view.date ?? "";
      return;
    }
    input.value = value;
    if (value === this.view.date) return;
    const previous = this.view.date;
    this.view.date = value;
    if (this.#theme?.dated) {
      if (!this.#map) return;
      try {
        applyDateToMap(this.#map, value);
      } catch (err) {
        this.view.date = previous ?? null;
        reportError(err);
        input.value = previous ?? "";
      }
      return;
    }
    await this.#switchMode(true);
  }

  /**
   * Draw the theme chosen in the list. One that cannot be resolved leaves the map as it was, and says why. A theme
   * that resolves after another was chosen, or after the map is gone, is dropped. The style is set whole rather
   * than as a diff of the one before: a diff loads no style, and the map says what it draws when a style loads.
   */
  async #setStyle(key) {
    const asked = ++this.#styleAsked;
    let theme;
    try {
      theme = await themeFor(key, this.#entries, { dated: !!this.view.date });
    } catch (err) {
      if (asked !== this.#styleAsked) return;
      console.warn(`${MODULE_ID} | themes: ${key}: ${err.message}`);
      throw new Error(loc("Themes.Failed", { key }));
    }
    if (asked !== this.#styleAsked || !this.#map) return;
    if (!theme) throw new Error(loc("Themes.Unknown", { key }));
    if (theme.dated && !isDate(this.view.date)) throw new Error(loc("Date.Needed"));
    if (!theme.dated && this.view.date) throw new Error(loc("Date.Modern"));
    this.view.styleKey = key;
    this.#last[theme.dated ? "dated" : "modern"] = key;
    this.#theme = theme;
    this.#buildingsOk = theme.buildings;
    // The layers of the style before are gone with it; those of this one are read once it has loaded
    this.#detailLayers = null;
    this.#map.setStyle(theme.style, { diff: false });
    this.#onMove();
  }

  /** @override */
  _onRender(context, options) {
    super._onRender?.(context, options);
    const root = this.element;
    this.#destroyMap();
    // What the map draws is known before it loads, from the theme; the style it loads says it again
    this.#buildingsOk = this.#theme?.buildings ?? false;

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
      style: this.#theme?.style,
      center: this.view.center,
      zoom: this.#windowZoom(),
      // The window resizes the map itself, keeping the page it shows
      trackResize: false,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false
    });
    this.#map.touchZoomRotate.disableRotation();
    this.#map.keyboard.disableRotation();
    this.#map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-left");
    this.#map.addControl(new PlaceFinder({ onPin: at => this.#editPin(null, at).catch(reportError) }), "top-right");
    // The map's credit starts folded, as an ⓘ button, to leave the view clear; each scene's picture carries it in full
    this.#map.once("idle", () =>
      holder.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show")
    );
    this.#map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    this.#map.on("moveend", () => this.#onMove());
    this.#map.on("move", () => this.#refreshGrid());
    // A theme that draws no buildings gives the scene no walls: the style the map has loaded is what says so, and
    // it says it again every time another theme is drawn
    this.#map.on("style.load", () => {
      const style = this.#map.getStyle();
      if (this.#theme?.dated && this.view.date) {
        try {
          applyDateToMap(this.#map, this.view.date);
        } catch (err) {
          reportError(err);
        }
      }
      this.#buildingsOk = hasBuildings(style);
      // The details the theme draws, as it draws them, before any is left out
      this.#detailLayers = detailLayers(style);
      this.#detailsShown = null;
      this.#onMove();
    });
    // MapLibre refuses a whole style for one fault in it, and draws nothing: say so, once, and leave the window
    // without a style to make scenes of, rather than one that never loads
    this.#map.on("error", event => {
      if (!this.#theme || !isStyleError(event.error)) return;
      const key = this.#theme.key;
      this.#theme = null;
      this.#buildingsOk = false;
      this.#detailLayers = null;
      this.#onMove();
      reportError(new Error(loc("Themes.Refused", { key, error: event.error.message })));
    });
    // The squares the scene will have, drawn over the map, under its pins
    const preview = document.createElement("div");
    preview.className = "omc-grid-preview";
    preview.hidden = true;
    this.#map.getCanvas().after(preview);
    this.#map.on("contextmenu", event => this.#editPin(null, event.lngLat).catch(reportError));
    this.#placing.attach(this.#map, root.querySelector("[data-action=addPin]"), root);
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
      const select = event.target;
      this.#setStyle(select.value).catch(err => {
        // The map keeps the style it had, and the list goes back to it
        select.value = this.view.styleKey;
        reportError(err);
      });
    });
    const dateInput = root.querySelector("input[name=date]");
    dateInput.addEventListener("change", () => this.#onDateInput(dateInput).catch(reportError));
    dateInput.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        event.preventDefault();
        dateInput.blur();
      } else if (event.key === "Escape") {
        // The box's own Escape: Foundry would close every window with it
        event.preventDefault();
        event.stopPropagation();
        dateInput.value = this.view.date ?? "";
        dateInput.blur();
      }
    });
    root.querySelector("select[name=size]").addEventListener("change", event => {
      // A scene's size changes when it is drawn again; for new scenes it is the world's setting
      if (this.#sceneId) this.#size = event.target.value;
      else game.settings.set(MODULE_ID, "sceneSize", event.target.value);
      // The same map on a larger scene has larger squares; the setting is saved after this
      this.#refreshGrid(event.target.value);
    });
    this.#setUpGrid(root.querySelector(".omc-grid"));
    root.querySelector("input[name=walls]").addEventListener("change", event => {
      this.view.walls = event.target.checked;
      // Buildings in 3D are drawn flat under walls
      this.#refreshDetails();
    });
    root.querySelector(".omc-details").addEventListener("change", event => {
      const box = event.target.closest("input[data-detail]");
      if (!box) return;
      const out = new Set(this.view.details);
      if (box.checked) out.delete(box.dataset.detail);
      else out.add(box.dataset.detail);
      this.view.details = keptDetails([...out]);
      this.#refreshDetails();
    });
    root.querySelector(".omc-coords").addEventListener("click", () => {
      const c = this.#map?.getCenter();
      if (!c) return;
      const text = formatCoordinates(c.lat, c.lng);
      game.clipboard
        .copyPlainText(text)
        .then(() => ui.notifications.info(loc("Find.Copied", { coords: text })))
        .catch(reportError);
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
  async close(options = {}) {
    // Foundry closes every window on Escape: while adding pins, a pin's editor closes and the map window stays
    if (this.#placing.keepsOpen(options)) return this;
    return super.close(options);
  }

  /** @override */
  _onClose(options) {
    super._onClose?.(options);
    // The window opens again with adding pins off
    this.#placing.toggle(false);
    // A scene keeps its own view; the next new map starts where the last one was left
    if (!this.#sceneId) this.#saveView();
    this.#destroyMap();
    if (this.#hook !== null) Hooks.off(`${MODULE_ID}.setChanged`, this.#hook);
    this.#hook = null;
    if (this.#typeHook !== null) Hooks.off(FILTER_HOOK, this.#typeHook);
    this.#typeHook = null;
  }

  #destroyMap() {
    // A theme still being read is for a map that is gone
    this.#styleAsked++;
    this.#observer?.disconnect();
    this.#observer = null;
    for (const marker of this.#markers.values()) marker.remove();
    this.#markers.clear();
    this.#map?.remove();
    this.#map = null;
    this.#detailLayers = null;
    this.#detailsShown = null;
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
    const { center, pageZoom, styleKey, walls, grid, square, details, date } = this.view;
    game.settings.set(MODULE_ID, "lastView", {
      center,
      pageZoom,
      styleKey,
      walls,
      grid,
      square,
      details,
      date: date ?? null,
      lastModern: this.#last.modern,
      lastDated: this.#last.dated
    });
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
      el.textContent = `${formatCoordinates(c.lat, c.lng)} · z${this.view.pageZoom.toFixed(2)} · ${formatDistance(across)}`;
    }
    this.#wallsOk = wallsAllowed(bounds);
    this.#refreshWalls(across);
    this.#refreshGrid();
  }

  /** The square for tokens: the one chosen in the window, or the game system's. */
  #square() {
    return squareOf(this.view.square) ?? systemSquare();
  }

  /** The grid as its box shows it: the side of the square, or nothing for no grid. */
  #gridText() {
    return this.view.grid === "square" ? describeSquare(this.#square()) : "";
  }

  /** Squares of this side for the scene, or no grid for none. */
  #takeSquare(square) {
    this.view.grid = square ? "square" : "none";
    this.view.square = square ? { distance: square.distance, units: square.units } : null;
  }

  /**
   * The grid's box: the side of a square for tokens, typed or chosen from its list; empty, or not a square, no grid.
   * The squares on the map follow what is typed. Leaving the box chooses what it holds.
   */
  #setUpGrid(grid) {
    const input = grid.querySelector("input");
    const list = grid.querySelector(".omc-grid-list");
    const buttons = [...list.querySelectorAll("button")];
    const open = on => {
      list.hidden = !on;
      input.setAttribute("aria-expanded", String(on));
      const text = this.#gridText();
      for (const button of buttons) button.classList.toggle("omc-active", button.dataset.square === text);
    };
    input.value = this.#chosenGrid = this.#gridText();
    input.addEventListener("input", () => {
      this.#takeSquare(squareOf(input.value));
      this.#refreshGrid();
    });
    input.addEventListener("change", () => this.#chooseGrid(input));
    input.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        // Enter leaves the box, which chooses what it holds
        event.preventDefault();
        open(false);
        input.blur();
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        open(true);
        (buttons.find(b => b.classList.contains("omc-active")) ?? buttons[0]).focus();
      } else if (event.key === "Escape" && !list.hidden) {
        event.preventDefault();
        event.stopPropagation();
        open(false);
      }
    });
    const arrow = grid.querySelector(".omc-grid-open");
    arrow.addEventListener("click", () => {
      open(list.hidden);
      input.focus();
    });
    // A click on the arrow or the list keeps the focus in the box, so that what is typed is not chosen before it
    for (const el of [arrow, list]) el.addEventListener("mousedown", event => event.preventDefault());
    list.addEventListener("click", event => {
      const button = event.target.closest("button[data-square]");
      if (!button) return;
      input.value = button.dataset.square;
      open(false);
      input.focus();
      this.#chooseGrid(input);
    });
    list.addEventListener("keydown", event => {
      if (!LIST_KEYS.has(event.key)) return;
      // Kept from Foundry, which would pan the canvas or close the window
      event.preventDefault();
      event.stopPropagation();
      const at = buttons.indexOf(document.activeElement);
      if (event.key === "Escape" || (event.key === "ArrowUp" && at <= 0)) {
        open(false);
        return input.focus();
      }
      const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[event.key];
      buttons[Math.min(buttons.length - 1, next)]?.focus();
    });
    grid.addEventListener("focusout", event => {
      if (!grid.contains(event.relatedTarget)) open(false);
    });
  }

  /**
   * What the grid's box holds is chosen: a square, written as the module writes squares, with the map offered at a
   * scale it fits; or no grid, for an empty box or one that holds no square, which is told.
   */
  #chooseGrid(input) {
    const text = input.value.trim();
    const square = squareOf(text);
    if (text && !square) ui.notifications.warn(loc("Grid.Bad", { value: text }));
    this.#takeSquare(square);
    input.value = this.#gridText();
    this.#refreshGrid();
    if (input.value === this.#chosenGrid) return;
    this.#chosenGrid = input.value;
    if (square) this.#fitSquares().catch(reportError);
  }

  /**
   * With squares for tokens, the grid says how large a square would be on the scene, or that the map is too far or
   * too close for it, and the map shows the squares. They follow the map as it zooms, and the scene's size.
   * @param {string} [size]  the scene's size, as a key of SIZES, when it has just been chosen
   */
  #refreshGrid(size = this.size) {
    const grid = this.element?.querySelector(".omc-grid");
    if (!grid || !this.#map || !this.#width()) return;
    const square = this.#square();
    const [width] = SIZES[size] ?? SIZES["3840x2160"];
    const b = this.#map.getBounds();
    const bounds = { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
    const px = squarePixels(bounds, width, square.metres);
    this.#squarePx = px;
    const ok = squareFits(px);
    const far = px < MIN_SQUARE_PX;
    const squares = this.view.grid === "square";
    grid.classList.toggle("omc-unavailable", squares && !ok);
    // How large a square is; or, for a map too far or too close, a button that offers the scale where they fit
    const measure = grid.querySelector(".omc-grid-px");
    measure.hidden = !squares;
    measure.disabled = ok;
    if (ok) measure.textContent = `${Math.round(px)} px`;
    else {
      const icon = far ? "fa-magnifying-glass-plus" : "fa-magnifying-glass-minus";
      measure.innerHTML = `<i class="fa-solid ${icon}"></i> ${esc(loc(far ? "Grid.ZoomIn" : "Grid.ZoomOut"))}`;
    }
    // Why a map is too far or too close, beside the box: a tooltip over it would hide its list
    const data = { px: Math.round(px), min: MIN_SQUARE_PX, max: MAX_SQUARE_PX };
    if (ok) delete measure.dataset.tooltip;
    else measure.dataset.tooltip = `${loc(far ? "Grid.TooFar" : "Grid.TooClose", data)} ${loc("Grid.FitClick")}`;
    const preview = this.element.querySelector(".omc-grid-preview");
    if (!preview) return;
    const shown = (px * this.#width()) / width;
    preview.hidden = !squares || shown < 4;
    preview.style.backgroundSize = `${shown}px ${shown}px`;
  }

  /**
   * With squares chosen on a map too far or too close for tokens, offer to draw the map at the nearest scale where
   * they fit, and zoom the window's map to it, keeping its centre. The scene keeps its size in pixels: it covers less
   * ground, or more.
   * @returns {Promise<boolean>}  whether the squares fit now
   */
  #fitSquares() {
    // Asked once at a time: a click on Make that leaves the grid's box asks for both
    this.#fitting ??= this.#askToFit().finally(() => {
      this.#fitting = null;
    });
    return this.#fitting;
  }

  async #askToFit() {
    const px = this.#squarePx;
    if (this.view.grid !== "square" || !this.#map || !(px > 0) || squareFits(px)) return true;
    const fit = fitSquare(px);
    const square = describeSquare(this.#square());
    const b = this.#map.getBounds();
    const across = metresAcross({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() });
    const ok = await DialogV2.confirm({
      window: { title: loc("Grid.Fit.Title") },
      content: `<p>${esc(
        loc("Grid.Fit.Content", {
          square,
          px: Math.round(px),
          min: MIN_SQUARE_PX,
          max: MAX_SQUARE_PX,
          fit,
          now: formatDistance(across),
          after: formatDistance((across * px) / fit)
        })
      )}</p>`,
      rejectClose: false
    });
    if (!ok || !this.#map) return false;
    this.#map.jumpTo({ zoom: this.#map.getZoom() + Math.log2(fit / px) });
    this.#onMove();
    return true;
  }

  /**
   * The walls box says whether walls can be made: it can be ticked only when the map is small enough and the theme
   * draws buildings, and it says which of the two stands in the way. The GM's choice is kept while the box cannot
   * be ticked, so choosing another theme, or zooming in, gives the walls back.
   */
  #refreshWalls(across) {
    const box = this.element?.querySelector("input[name=walls]");
    if (!box) return;
    const label = box.closest("label");
    const can = this.#wallsOk && this.#buildingsOk;
    box.disabled = !can;
    box.checked = can && !!this.view.walls;
    label.classList.toggle("omc-unavailable", !can);
    label.querySelector("span").textContent = loc(
      can ? "Walls.Label" : this.#buildingsOk ? "Walls.ZoomIn" : "Walls.NoBuildings"
    );
    // A theme that draws no buildings comes first: zooming in would not mend that one
    label.dataset.tooltip = can
      ? loc(this.#theme?.dated ? "Walls.HintHistorical" : "Walls.Hint")
      : this.#buildingsOk
        ? loc("Walls.TooWide", { now: formatDistance(across), max: formatDistance(WALLS_MAX_METRES) })
        : loc("Walls.NoBuildingsHint");
    // Whether the scene gets walls decides whether its buildings are drawn in 3D
    this.#refreshDetails();
  }

  /**
   * The details the map draws, as the GM chose them, and the boxes that choose them. A detail the theme does not
   * draw cannot be chosen. Nor can buildings in 3D while the scene gets walls: they are drawn flat, so that they lie
   * on their walls. The map is changed only when what it leaves out changes, since this is asked every time it moves.
   */
  #refreshDetails() {
    const root = this.element;
    if (!root) return;
    const walls = this.#withWalls();
    const out = leftOut(this.view.details, { walls });
    // Until the map has loaded its style, every detail is offered
    const drawn = this.#detailLayers ? drawnDetails(this.#detailLayers) : null;
    for (const box of root.querySelectorAll("input[data-detail]")) {
      const key = box.dataset.detail;
      const label = box.closest("label");
      const none = !!drawn && !drawn.has(key);
      const flat = key === FLAT && walls;
      box.disabled = none || flat;
      box.checked = !none && !out.has(key);
      label.classList.toggle("omc-unavailable", none || flat);
      if (none || flat) label.dataset.tooltip = loc(none ? "Details.None" : "Details.Flat");
      else delete label.dataset.tooltip;
    }
    if (!this.#map || !this.#detailLayers) return;
    const shown = [...out].sort().join();
    if (shown === this.#detailsShown) return;
    this.#detailsShown = shown;
    applyDetails(this.#map, this.#detailLayers, out);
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
  /** Edit a pin, or add one at a point, {lat, lng} and maybe a `label` to start with. */
  async #editPin(pinId, at = null) {
    const set = this.set ?? (await this.#makeOwnSet());
    if (!set) return;
    return editPin(set.id, pinId, at);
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
    this.#placing.toggle();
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
      // What the map draws: the URL of a style, or the style made of a base and a palette, which the scene keeps
      style: this.#theme.style,
      // The credit the theme adds to that of the map's data
      attribution: this.#theme.attribution ?? null,
      center: [c.lng, c.lat],
      zoom: zoomForWidth(this.#map.getZoom(), this.#width(), BASE_WIDTH),
      width,
      height,
      walls: this.#withWalls(),
      grid: this.view.grid === "square" ? "square" : "none",
      square: this.view.grid === "square" ? (this.view.square ?? null) : null,
      details: keptDetails(this.view.details),
      date: this.#theme?.dated ? (this.view.date ?? null) : null
    };
  }

  /** Whether the scene gets walls: the box is ticked, the map is small enough, and the theme draws buildings. */
  #withWalls() {
    return this.#wallsOk && this.#buildingsOk && !!this.view.walls;
  }

  /** What the scene will be made with: its pins, and its walls when it gets them, or loses those it had. */
  #madeWithHtml(set) {
    const dated = !!this.#theme?.dated;
    const hints = [this.#setHint(set)];
    if (dated && this.view.date) hints.push(loc("Date.With", { date: this.view.date }));
    if (this.view.grid === "square") {
      hints.push(loc("Grid.With", { square: describeSquare(this.#square()), px: Math.round(this.#squarePx) }));
    }
    if (this.#withWalls()) hints.push(loc(dated ? "Walls.WithHistorical" : "Walls.With"));
    else if (this.scene?.walls.some(isMadeWall)) hints.push(loc("Walls.Removed"));
    // The details left out that the theme draws; buildings drawn flat under walls go without saying
    const drawn = this.#detailLayers ? drawnDetails(this.#detailLayers) : null;
    const without = keptDetails(this.view.details).filter(
      key => (!drawn || drawn.has(key)) && (key !== FLAT || !this.#withWalls())
    );
    // A semicolon between them, as a detail's name may have a comma or an "and" of its own
    if (without.length)
      hints.push(loc("Details.Without", { details: without.map(key => loc(`Details.${key}`)).join("; ") }));
    return hints.map(h => `<p class="hint">${esc(h)}</p>`).join("");
  }

  /** The scene is ready; with walls, how many, and how many of them are doors. */
  #reportDone(scene) {
    const made = scene.walls.filter(isMadeWall);
    const doors = made.filter(w => w.door).length;
    ui.notifications.info(
      made.length
        ? loc("Generate.DoneWalls", { name: scene.name, count: made.length, doors })
        : loc("Generate.Done", { name: scene.name })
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

  /** Whether the window has a map, in a style it can draw, to make a scene of; if not, the GM is told why. */
  #canDraw() {
    if (this.#map && this.#theme) return true;
    ui.notifications.warn(loc("Themes.NoMap"));
    return false;
  }

  /** Open or close one of the window's panels, which stays so the next time the window opens. */
  static #onTogglePanel(_event, target) {
    const panel = target.closest("[data-panel]");
    const open = !panel.classList.contains("omc-open");
    panel.classList.toggle("omc-open", open);
    target.setAttribute("aria-expanded", String(open));
    panel.querySelector(".omc-panel-body").hidden = !open;
    game.settings.set(MODULE_ID, "windowPanels", { ...this.#panels(), [panel.dataset.panel]: open }).catch(reportError);
  }

  /** The grid's button on a map too far or too close: the same offer as when the square is chosen. */
  static #onFitGrid() {
    this.#fitSquares().catch(reportError);
  }

  static async #onGenerate() {
    if (!this.#canDraw()) return;
    if (!(await this.#fitSquares())) return;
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
    if (!this.#canDraw()) return;
    if (!(await this.#fitSquares())) return;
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
