// The pins of a map scene, drawn by the module on a canvas layer of its own from the scene's pin set: they are not
// Note documents. Players see the pins shown to them, on every layer. The GM sees the hidden ones too, fainter, on
// the module's layer, and on every layer while the client setting «Show hidden pins on every layer» is on. On the
// module's layer the GM sees only the types of pins they work with (type-filter.mjs). Resting the pointer on a pin
// shows its card (pin-tooltip.mjs). The layer has its own group in the scene controls, with the module's tools.
import { esc, iconPath, isMapScene, loc, MODULE_ID } from "./constants.mjs";
import { contains, project, unproject } from "./geo.mjs";
import { MapDialog } from "./map-dialog.mjs";
import { editPin } from "./pin-editor.mjs";
import { getSet, saveSet, togglePinsVisible } from "./pin-sets.mjs";
import { hoverPin, leavePin, pinTooltipData, pinTooltipHtml } from "./pin-tooltip.mjs";
import { FILTER_HOOK, filterOn, hiddenTypes, openTypeFilter, typeShown } from "./type-filter.mjs";

/** The layer's name (canvas.openMapsCanvas), which is also the name of its group in the scene controls. */
export const LAYER = "openMapsCanvas";

/** The tools of the group: move and open pins, show or hide them. */
export const TOOLS = { pins: "pins", visibility: "visibility" };

/** A pin's size and the size of its name on the canvas: those of a new Foundry note. */
export const ICON_SIZE = 40;
const FONT_SIZE = 32;

/** The pin's disc: a fill like the Open Maps window's markers, a white ring, a white glyph. */
const PIN_FILL = 0x5a5a5a;
const HIDDEN_ALPHA = 0.45;
const RING = 0xffffff;

/* -------------------------------------------- */
/*  Where and to whom                           */
/* -------------------------------------------- */

/** Where a point of the map is on a scene, in canvas pixels. */
export function pinPosition(scene, lat, lng) {
  const { bounds } = scene.flags[MODULE_ID];
  const d = scene.dimensions ?? {};
  const p = project(bounds, scene.width, scene.height, lat, lng);
  return { x: Math.round((d.sceneX ?? 0) + p.x), y: Math.round((d.sceneY ?? 0) + p.y) };
}

/**
 * The pins of a scene's set that lie on the scene, each with its place on the canvas: [{setId, pin, x, y}].
 * Players get only the pins shown to them.
 */
export function scenePins(scene, { isGM = game.user.isGM } = {}) {
  const flags = scene?.flags?.[MODULE_ID];
  if (!flags?.bounds || !flags.setId) return [];
  const set = getSet(flags.setId);
  if (!set) return [];
  return set.pins
    .filter(pin => (isGM || pin.visible) && contains(flags.bounds, pin.lat, pin.lng))
    .map(pin => ({ setId: set.id, pin, ...pinPosition(scene, pin.lat, pin.lng) }));
}

/** Whether the user sees the hidden pins: the GM, on the module's layer or anywhere with «Show hidden pins» on. */
export function hiddenPinsOnView(layerActive) {
  return !!game.user.isGM && (layerActive || !!game.settings.get(MODULE_ID, "showHiddenPins"));
}

/**
 * Whether a pin is drawn for the user: shown to the players, or hidden while the user sees hidden pins; on the
 * module's layer, only if the GM works with its type. Elsewhere the filter by type plays no part.
 */
export function pinDrawn(pin, layerActive, hidden = hiddenTypes("canvas")) {
  if (!pin.visible && !hiddenPinsOnView(layerActive)) return false;
  return !layerActive || typeShown(pin.type, hidden);
}

/** Whether pins answer the mouse: on the module's layer, and on the Tokens layer with its select tool, as notes do. */
export function pinsInteractive(layerActive) {
  return !!layerActive || (!!globalThis.canvas?.tokens?.active && game.activeTool === "select");
}

/** The pins inside a rectangle of the canvas. */
export function pinsInRect(entries, { x, y, width, height }) {
  return entries.filter(e => e.x >= x && e.x <= x + width && e.y >= y && e.y <= y + height);
}

/**
 * How much smaller than its size a pin is drawn at a zoom, so that it is never more than `cap` pixels wide on screen.
 * Below the cap a pin follows the zoom; above it the pin keeps its size and zooming in spreads a cluster of pins
 * apart, as on a web map. A cap of 0 lets pins grow with the map.
 */
export function pinScale(iconSize, zoom, cap) {
  if (!(cap > 0) || !(zoom > 0) || !(iconSize > 0)) return 1;
  return Math.min(1, cap / (iconSize * zoom));
}

const screenSize = () => Number(game.settings.get(MODULE_ID, "pinScreenSize")) || 0;

/* -------------------------------------------- */
/*  What a click does                           */
/* -------------------------------------------- */

/** Whether a key was held during a canvas event: PIXI's event, the browser's under it, or a plain object. */
function held(event, key) {
  const source = event?.nativeEvent ?? event?.data?.originalEvent ?? event;
  return !!(source?.[key] ?? event?.[key]);
}

/** Ctrl, or ⌘ on a Mac, as Foundry counts them. */
function ctrlHeld(event) {
  return held(event, "ctrlKey") || held(event, "metaKey");
}

/**
 * What a single click on a pin does: "edit" (the GM's Ctrl / ⌘ + click, on any layer where pins answer), "toggle"
 * (the GM's click with the Show or hide tool), "grab" (the GM's click with the Pins tool, which may start a drag)
 * or null: the click is not the pin's, and a double click may still open it.
 */
export function clickAction(event, { layerActive, tool = game.activeTool } = {}) {
  if (!game.user.isGM) return null;
  if (ctrlHeld(event)) return "edit";
  if (!layerActive) return null;
  return tool === TOOLS.visibility ? "toggle" : "grab";
}

/** Whether the GM may drag a pin: with the Pins tool on the module's layer. */
export function canDrag(event, { layerActive, tool = game.activeTool } = {}) {
  return clickAction(event, { layerActive, tool }) === "grab";
}

function reportError(err) {
  console.error(err);
  ui.notifications.error(err.message);
}

async function resolve(uuid) {
  if (!uuid) return null;
  try {
    return await fromUuid(uuid);
  } catch {
    return null;
  }
}

async function openJournal(doc) {
  if (!doc) return;
  if (doc.documentName === "JournalEntryPage") return doc.parent.sheet.render(true, { pageId: doc.id });
  return doc.sheet.render(true);
}

const mayRead = journal => !!journal && (game.user.isGM || !!journal.testUserPermission?.(game.user, "OBSERVER"));

/** A card with what the user may know of a pin: its note; for the GM also its secret and its scene. */
export async function showCard({ pin }) {
  const isGM = game.user.isGM;
  const scene = isGM ? await resolve(pin.sceneUuid) : null;
  const journal = await resolve(pin.journalUuid);

  let content = '<div class="omc-card">';
  content += pin.note
    ? `<p>${esc(pin.note).replace(/\n/g, "<br>")}</p>`
    : `<p class="omc-muted">${loc("Card.NoNote")}</p>`;
  if (isGM && pin.secret) {
    content += `<p class="omc-secret"><strong>${loc("Pin.Secret")}:</strong> ${esc(pin.secret).replace(/\n/g, "<br>")}</p>`;
  }
  if (scene) content += `<p><i class="fa-solid fa-map"></i> ${esc(scene.name)}</p>`;
  content += "</div>";

  const buttons = [{ action: "close", label: loc("Close"), default: true }];
  if (mayRead(journal))
    buttons.unshift({ action: "journal", label: loc("Card.Journal"), icon: "fa-solid fa-book-open" });
  if (scene) {
    buttons.unshift({ action: "activate", label: loc("Card.Activate"), icon: "fa-solid fa-bullseye" });
    buttons.unshift({ action: "view", label: loc("Card.View"), icon: "fa-solid fa-eye" });
  }
  const action = await foundry.applications.api.DialogV2.wait({
    window: { title: pin.label, icon: "fa-solid fa-location-dot" },
    classes: ["open-maps-canvas"],
    position: { width: 420 },
    content,
    buttons,
    rejectClose: false
  });
  if (action === "view") return scene.view();
  if (action === "activate") return scene.activate();
  if (action === "journal") return openJournal(journal);
}

/** The card shown while the pointer rests on a pin: what the user may know of it, and what a double click does. */
export async function pinTooltip({ pin }) {
  const isGM = game.user.isGM;
  const [scene, journal] = await Promise.all([isGM ? resolve(pin.sceneUuid) : null, resolve(pin.journalUuid)]);
  return pinTooltipHtml(pinTooltipData(pin, { isGM, scene, journal: mayRead(journal) ? journal : null }));
}

/**
 * A double click on a pin. A player reads its journal, or its card. The GM follows it to its scene (Shift: activates
 * the scene), or else to its journal; Alt opens the card instead.
 */
export async function activatePin(entry, event) {
  const { pin } = entry;
  if (!game.user.isGM) {
    const journal = await resolve(pin.journalUuid);
    if (mayRead(journal)) return openJournal(journal);
    return showCard(entry);
  }
  if (held(event, "altKey")) return showCard(entry);
  const scene = await resolve(pin.sceneUuid);
  if (scene) return held(event, "shiftKey") ? scene.activate() : scene.view();
  const journal = await resolve(pin.journalUuid);
  if (journal) return openJournal(journal);
  return showCard(entry);
}

/** Turn over the pins given: the shown ones are hidden from the players, the hidden ones shown. */
export async function togglePins(entries) {
  if (!game.user.isGM || !entries.length) return null;
  const selection = {};
  for (const { setId, pin } of entries) {
    selection[setId] ??= [];
    selection[setId].push(pin.id);
  }
  return togglePinsVisible(selection);
}

/** Move a pin to a point of a scene: its place on the map changes too. */
export async function movePin(scene, { setId, pin }, x, y) {
  if (!game.user.isGM || !isMapScene(scene)) return;
  const set = getSet(setId);
  const target = set?.pins.find(p => p.id === pin.id);
  if (!target) return;
  const d = scene.dimensions ?? {};
  const { bounds } = scene.flags[MODULE_ID];
  const point = unproject(bounds, scene.width, scene.height, x - (d.sceneX ?? 0), y - (d.sceneY ?? 0));
  target.lat = Number(point.lat.toFixed(6));
  target.lng = Number(point.lng.toFixed(6));
  return saveSet(set);
}

/* -------------------------------------------- */
/*  The group in the scene controls             */
/* -------------------------------------------- */

/** The icon of the type filter's button. v13 draws no dot on a tool: there the icon says the filter is on. */
export function filterIcon(on) {
  return on && game.release.generation < 14 ? "fa-solid fa-filter-circle-xmark" : "fa-solid fa-filter";
}

/**
 * The module's group of tools, for the GM. Foundry asks for it again whenever a scene is drawn, so the window of the
 * scene's map is offered only on a scene the module made.
 */
export function sceneControls() {
  if (!game.user.isGM) return null;
  const scene = globalThis.canvas?.scene;
  const filtered = filterOn(hiddenTypes("canvas"));
  return {
    name: LAYER,
    order: 9,
    title: "OMC.Title",
    icon: "fa-solid fa-map-location-dot",
    layer: LAYER,
    activeTool: TOOLS.pins,
    onChange: (_event, active) => {
      if (active) globalThis.canvas?.[LAYER]?.activate();
    },
    onToolChange: () => globalThis.canvas?.[LAYER]?.refreshPins(),
    tools: {
      [TOOLS.pins]: {
        name: TOOLS.pins,
        order: 1,
        title: "OMC.Controls.Pins",
        icon: "fa-solid fa-location-dot"
      },
      [TOOLS.visibility]: {
        name: TOOLS.visibility,
        order: 2,
        title: "OMC.Controls.Visibility",
        icon: "fa-solid fa-eye-slash"
      },
      typeFilter: {
        name: "typeFilter",
        order: 3,
        title: "OMC.Controls.TypeFilter",
        icon: filterIcon(filtered),
        button: true,
        // The button says that some types are filtered out: v14 puts a dot on it, v13 changes its icon
        pip: filtered,
        onChange: () => openTypeFilter()
      },
      sceneMap: {
        name: "sceneMap",
        order: 4,
        title: "OMC.Controls.SceneMap",
        icon: "fa-solid fa-map",
        button: true,
        visible: isMapScene(scene),
        onChange: () => MapDialog.open({ scene: globalThis.canvas?.scene })
      },
      newMap: {
        name: "newMap",
        order: 5,
        title: "OMC.Controls.NewMap",
        icon: "fa-solid fa-square-plus",
        button: true,
        onChange: () => MapDialog.open()
      }
    }
  };
}

/* -------------------------------------------- */
/*  Canvas classes                              */
/* -------------------------------------------- */

function labelStyle() {
  const style = CONFIG.canvasTextStyle.clone();
  style.fontFamily = CONFIG.defaultFontFamily;
  style.fontSize = FONT_SIZE;
  style.fill = 0xffffff;
  style.stroke = 0x000000;
  style.strokeThickness = 4;
  return style;
}

let OpenMapsLayer = null;

/** The layer class, made once the canvas classes exist. */
export function defineLayer() {
  if (OpenMapsLayer) return OpenMapsLayer;
  const { InteractionLayer } = foundry.canvas.layers;
  const { PreciseText } = foundry.canvas.containers;
  const { MouseInteractionManager } = foundry.canvas.interaction;
  const lit = () => CONFIG.Canvas.dispositionColors?.CONTROLLED ?? 0xff9829;

  /** One pin on the canvas: a disc with its type's glyph, and its name under it while hovered. */
  class PinMarker extends PIXI.Container {
    constructor(layer, entry) {
      super();
      this.pinLayer = layer;
      this.entry = entry;
      this.hover = false;
      this.position.set(entry.x, entry.y);
      this.disc = this.addChild(new PIXI.Graphics());
      this.glyph = this.addChild(new PIXI.Sprite());
      this.glyph.anchor.set(0.5, 0.5);
      this.label = this.addChild(new PreciseText(entry.pin.label, labelStyle()));
      this.label.anchor.set(0.5, 0);
      this.label.position.set(0, ICON_SIZE / 2 + 12);
      this.label.eventMode = "none";
      this.hitArea = new PIXI.Circle(0, 0, ICON_SIZE / 2);
      this.cursor = "pointer";
      this.mouse = new MouseInteractionManager(
        this,
        layer,
        {
          hoverIn: true,
          clickLeft: (_user, event) => !!this.#click(event),
          clickLeft2: true,
          clickRight: false,
          clickRight2: false,
          dragStart: (_user, event) => canDrag(event, { layerActive: layer.active }),
          dragLeftStart: (_user, event) => canDrag(event, { layerActive: layer.active }),
          dragRightStart: false
        },
        {
          hoverIn: () => this.#setHover(true),
          hoverOut: () => this.#setHover(false),
          clickLeft: event => this.#onClick(event),
          clickLeft2: event => this.#onDoubleClick(event),
          dragLeftStart: () => leavePin(this),
          dragLeftMove: event => this.#onDragMove(event),
          dragLeftDrop: event => this.#onDrop(event),
          dragLeftCancel: () => this.position.set(this.entry.x, this.entry.y)
        }
      ).activate();
    }

    /** @override */
    destroy(options) {
      leavePin(this);
      super.destroy(options);
    }

    async draw() {
      const texture = await foundry.canvas.loadTexture(iconPath(this.entry.pin.type));
      if (this.destroyed) return;
      if (texture) this.glyph.texture = texture;
      this.glyph.width = this.glyph.height = ICON_SIZE * 0.6;
      this.refresh();
    }

    refresh(hidden = hiddenTypes("canvas")) {
      const { pin } = this.entry;
      const r = ICON_SIZE / 2;
      const ring = ICON_SIZE / 14;
      const highlighted = this.hover || this.pinLayer.highlighted;
      this.disc.clear();
      this.disc.lineStyle({ width: ring / 2, color: 0x000000, alpha: 0.5, alignment: 1 });
      this.disc.beginFill(PIN_FILL);
      this.disc.drawCircle(0, 0, r);
      this.disc.endFill();
      this.disc.lineStyle({ width: ring, color: this.hover ? lit() : RING, alignment: 0 });
      this.disc.drawCircle(0, 0, r);
      this.visible = pinDrawn(pin, this.pinLayer.active, hidden);
      this.alpha = pin.visible ? 1 : HIDDEN_ALPHA;
      this.label.visible = highlighted;
    }

    #click(event) {
      return clickAction(event, { layerActive: this.pinLayer.active });
    }

    #setHover(hover) {
      this.hover = hover;
      // Hovered, the pin and its name come above its neighbours
      this.zIndex = hover ? 1 : 0;
      this.refresh();
      if (!hover) return leavePin(this);
      // The card goes under the pin and its name, or above them near the bottom of the screen
      hoverPin(this, { bounds: () => this.getBounds(), content: () => pinTooltip(this.entry) });
    }

    #onClick(event) {
      const action = this.#click(event);
      if (action === "edit") editPin(this.entry.setId, this.entry.pin.id).catch(reportError);
      else if (action === "toggle") togglePins([this.entry]).catch(reportError);
    }

    #onDoubleClick(event) {
      // The second click of a Ctrl / ⌘ + double click, or of a double click with the Show or hide tool
      if (["edit", "toggle"].includes(this.#click(event))) return;
      activatePin(this.entry, event).catch(reportError);
    }

    #onDragMove(event) {
      const { destination } = event.interactionData;
      this.position.set(destination.x, destination.y);
    }

    #onDrop(event) {
      const { destination } = event.interactionData;
      movePin(globalThis.canvas.scene, this.entry, destination.x, destination.y).catch(reportError);
    }
  }

  OpenMapsLayer = class OpenMapsLayer extends InteractionLayer {
    /** The pins drawn, one PinMarker each. */
    markers = [];

    /** Whether the names of all pins are shown (Alt held, Foundry's highlight). */
    highlighted = false;

    #pins = null;
    #fit = 1;
    #box = null;

    static get layerOptions() {
      return foundry.utils.mergeObject(super.layerOptions, { name: LAYER, zIndex: 810 });
    }

    static prepareSceneControls() {
      return sceneControls();
    }

    /** @override */
    async _draw(options) {
      await super._draw(options);
      this.#pins = this.addChild(new PIXI.Container());
      this.#pins.sortableChildren = true;
      await this.drawPins();
    }

    /** @override */
    async _tearDown(options) {
      leavePin();
      this.markers = [];
      this.#pins = null;
      return super._tearDown(options);
    }

    /** Draw the pins of the scene again, from its set. A pin still loading its glyph when dropped stops there. */
    async drawPins() {
      const container = this.#pins;
      if (!container) return;
      for (const old of container.removeChildren()) old.destroy({ children: true });
      this.markers = scenePins(globalThis.canvas.scene).map(entry => container.addChild(new PinMarker(this, entry)));
      this.fitToZoom({ force: true });
      this.refreshInteractivity();
      await Promise.all(this.markers.map(m => m.draw()));
    }

    refreshPins() {
      const hidden = hiddenTypes("canvas");
      for (const m of this.markers) m.refresh(hidden);
    }

    /** Draw the pins no bigger on screen than the client setting allows; only when the zoom changed, unless forced. */
    fitToZoom({ force = false } = {}) {
      const fit = pinScale(ICON_SIZE, globalThis.canvas?.stage?.scale?.x, screenSize());
      if (!force && fit === this.#fit) return;
      this.#fit = fit;
      for (const m of this.markers) m.scale.set(fit, fit);
    }

    refreshInteractivity() {
      this.interactiveChildren = pinsInteractive(this.active);
    }

    /** @override */
    _activate() {
      this.refreshPins();
      this.refreshInteractivity();
    }

    /** @override */
    _deactivate() {
      this.refreshPins();
      this.refreshInteractivity();
    }

    /** @override */
    _highlightObjects(active) {
      this.highlighted = active;
      this.refreshPins();
    }

    /* With the Show or hide tool, a box dragged on the canvas turns over the pins inside it */

    /** @override */
    _onDragLeftStart() {
      this.#box = game.user.isGM && game.activeTool === TOOLS.visibility ? {} : null;
    }

    /** @override */
    _onDragLeftMove(event) {
      if (!this.#box) return;
      const { origin, destination } = event.interactionData;
      this.#box = {
        x: Math.min(origin.x, destination.x),
        y: Math.min(origin.y, destination.y),
        width: Math.abs(destination.x - origin.x),
        height: Math.abs(destination.y - origin.y)
      };
      globalThis.canvas.controls.drawSelect(this.#box);
    }

    /** @override */
    _onDragLeftDrop() {
      const box = this.#box;
      this.#box = null;
      globalThis.canvas.controls.select?.clear();
      if (!box?.width || !box?.height) return;
      const inside = pinsInRect(
        this.markers.filter(m => m.visible).map(m => m.entry),
        box
      );
      if (!inside.length) return;
      togglePins(inside)
        .then(counts => counts && ui.notifications.info(loc("Visibility.Toggled", counts)))
        .catch(reportError);
    }

    /** @override */
    _onDragLeftCancel() {
      this.#box = null;
      globalThis.canvas.controls.select?.clear();
    }
  };
  return OpenMapsLayer;
}

/* -------------------------------------------- */
/*  Set up                                      */
/* -------------------------------------------- */

const layer = () => globalThis.canvas?.[LAYER];

/** Whether the user is a GM (an assistant GM or more), during init: game.user is made later, from the world's data. */
function gmAtInit() {
  const role = game.data?.users?.find(u => u._id === game.userId)?.role ?? 0;
  return role >= (CONST.USER_ROLES?.ASSISTANT ?? 3);
}

/** Register the layer, its settings and the hooks that keep the pins in step with their sets. */
export function registerPinLayer() {
  game.settings.register(MODULE_ID, "pinScreenSize", {
    name: "OMC.Settings.PinScreenSize.Name",
    hint: "OMC.Settings.PinScreenSize.Hint",
    scope: "client",
    config: true,
    type: Number,
    range: { min: 0, max: 64, step: 2 },
    default: 24,
    onChange: () => layer()?.fitToZoom({ force: true })
  });
  // Offered in the settings to GMs only: players never see hidden pins
  game.settings.register(MODULE_ID, "showHiddenPins", {
    name: "OMC.Settings.ShowHiddenPins.Name",
    hint: "OMC.Settings.ShowHiddenPins.Hint",
    scope: "client",
    config: gmAtInit(),
    type: Boolean,
    default: true,
    onChange: () => layer()?.refreshPins()
  });

  CONFIG.Canvas.layers[LAYER] = { layerClass: defineLayer(), group: "interface" };

  // Pins keep their size on screen as the canvas zooms; a pin's card would be left behind, so it goes
  Hooks.on("canvasPan", () => {
    leavePin();
    layer()?.fitToZoom();
  });

  // Pins answer the mouse on the module's layer, and on the Tokens layer's select tool. Looked at again whenever
  // the layer or the tool may have changed: the scene controls say nothing when a scene opens on the same tool.
  for (const hook of ["canvasReady", "activateCanvasLayer", "activateSceneControls", "renderSceneControls"]) {
    Hooks.on(hook, () => layer()?.refreshInteractivity());
  }

  // The GM chose other types to work with on the canvas: the layer shows them, and the button of the filter says
  // whether it is on. The map window has a filter of its own.
  Hooks.on(FILTER_HOOK, (where, hidden) => {
    if (where !== "canvas") return;
    layer()?.refreshPins();
    const tool = globalThis.ui?.controls?.controls?.[LAYER]?.tools?.typeFilter;
    if (!tool) return;
    tool.pip = filterOn(hidden);
    tool.icon = filterIcon(tool.pip);
    ui.controls.render();
  });

  // A set changed, by this user or another: the pins are drawn again, for the GM and for the players
  const onSetting = setting => {
    if (setting?.key === `${MODULE_ID}.pinSets`) layer()?.drawPins();
  };
  Hooks.on("createSetting", onSetting);
  Hooks.on("updateSetting", onSetting);

  // The scene's map was drawn again, or the scene was given another set
  Hooks.on("updateScene", (scene, changed) => {
    if (scene?.id !== globalThis.canvas?.scene?.id) return;
    if (changed?.flags?.[MODULE_ID] || "width" in changed || "height" in changed || "padding" in changed) {
      layer()?.drawPins();
    }
  });
}

/**
 * Pins were Note documents before 0.3.0. Those notes are removed; the layer draws the pins now.
 * @returns {Promise<number>} how many notes were removed
 */
export async function removeOldPinNotes() {
  let removed = 0;
  for (const scene of game.scenes) {
    const ids = [...scene.notes].filter(n => n.flags?.[MODULE_ID]?.pinId).map(n => n.id);
    if (!ids.length) continue;
    await scene.deleteEmbeddedDocuments("Note", ids);
    removed += ids.length;
  }
  return removed;
}
