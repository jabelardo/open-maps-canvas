// The pins on a scene are Note documents with this module's flags. This Note class gives them their own rules:
// players see the pins marked visible and can read their name and note; only the GM follows a pin to its scene,
// and only the GM edits one there with Ctrl (⌘ on a Mac) + click.
import { esc, loc, MODULE_ID } from "./constants.mjs";
import { unproject } from "./geo.mjs";
import { editPin } from "./pin-editor.mjs";
import { getSet, saveSet, togglePinsVisible } from "./pin-sets.mjs";

/** Whether a key was held during a canvas event: PIXI's event, the browser's under it, or a plain object. */
function held(event, key) {
  const source = event?.nativeEvent ?? event?.data?.originalEvent ?? event;
  return !!(source?.[key] ?? event?.[key]);
}

/** Ctrl, or ⌘ on a Mac, as Foundry counts them. */
function ctrlHeld(event) {
  return held(event, "ctrlKey") || held(event, "metaKey");
}

/** Whether a click on this note opens the pin form: the GM's Ctrl / ⌘ + click on a pin. */
function editsOnClick(note, event) {
  return game.user.isGM && !!pinFlags(note) && ctrlHeld(event);
}

function reportError(err) {
  console.error(err);
  ui.notifications.error(err.message);
}

function pinFlags(note) {
  const flags = note.document?.flags?.[MODULE_ID] ?? note.flags?.[MODULE_ID];
  return flags?.pinId ? flags : null;
}

/** The whole pin, from its set. The secret and the scene link are shown to the GM only. */
function fullPin(flags) {
  return getSet(flags.setId)?.pins.find(p => p.id === flags.pinId) ?? null;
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

/** A card with what the user may know of a pin. */
async function showCard(note) {
  const flags = pinFlags(note);
  const isGM = game.user.isGM;
  const pin = isGM ? fullPin(flags) : null;
  const text = pin?.note ?? flags.note ?? "";
  const scene = isGM ? await resolve(pin?.sceneUuid) : null;
  const journal = (await resolve(pin?.journalUuid)) ?? note.document.page ?? note.document.entry;
  const canReadJournal = !!journal && (isGM || journal.testUserPermission?.(game.user, "OBSERVER"));

  let content = '<div class="omc-card">';
  content += text ? `<p>${esc(text).replace(/\n/g, "<br>")}</p>` : `<p class="omc-muted">${loc("Card.NoNote")}</p>`;
  if (isGM && pin?.secret) {
    content += `<p class="omc-secret"><strong>${loc("Pin.Secret")}:</strong> ${esc(pin.secret).replace(/\n/g, "<br>")}</p>`;
  }
  if (scene) content += `<p><i class="fa-solid fa-map"></i> ${esc(scene.name)}</p>`;
  content += "</div>";

  const buttons = [{ action: "close", label: loc("Close"), default: true }];
  if (canReadJournal) buttons.unshift({ action: "journal", label: loc("Card.Journal"), icon: "fa-solid fa-book-open" });
  if (scene) {
    buttons.unshift({ action: "activate", label: loc("Card.Activate"), icon: "fa-solid fa-bullseye" });
    buttons.unshift({ action: "view", label: loc("Card.View"), icon: "fa-solid fa-eye" });
  }
  const action = await foundry.applications.api.DialogV2.wait({
    window: { title: note.document.label, icon: "fa-solid fa-location-dot" },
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

/** A double click on a pin. */
async function onActivate(note, event) {
  const flags = pinFlags(note);
  if (!game.user.isGM) {
    const journal = note.document.page ?? note.document.entry;
    if (journal?.testUserPermission(game.user, "OBSERVER")) return openJournal(journal);
    return showCard(note);
  }
  const pin = fullPin(flags);
  if (held(event, "altKey") || !pin) return showCard(note);
  const scene = await resolve(pin.sceneUuid);
  if (scene) return held(event, "shiftKey") ? scene.activate() : scene.view();
  const journal = await resolve(pin.journalUuid);
  if (journal) return openJournal(journal);
  return showCard(note);
}

/**
 * How much smaller than its size a pin is drawn at a zoom, so that it is never more than `cap` pixels wide on screen.
 * Below the cap a pin follows the zoom like any note; above it the pin keeps its size and zooming in spreads a
 * cluster of pins apart, as on a web map. A cap of 0 lets pins grow with the map.
 */
export function pinScale(iconSize, zoom, cap) {
  if (!(cap > 0) || !(zoom > 0) || !(iconSize > 0)) return 1;
  return Math.min(1, cap / (iconSize * zoom));
}

const screenSize = () => Number(game.settings.get(MODULE_ID, "pinScreenSize")) || 0;

/** The zoom the pins on the canvas were last fitted to. */
let fittedZoom = null;

/** Fit every pin on the canvas to the zoom; only when the zoom changed, unless forced. */
export function fitPinsToZoom({ force = false } = {}) {
  const zoom = canvas?.stage?.scale?.x;
  const notes = canvas?.notes?.placeables;
  if (!zoom || !notes) return;
  if (!force && zoom === fittedZoom) return;
  fittedZoom = zoom;
  const cap = screenSize();
  for (const note of notes) note.fitToZoom?.(zoom, cap);
}

/** The pin's disc: white ring, a white glyph, a fill like the Open Maps window's markers. */
const PIN_FILL = 0x5a5a5a;

/** The icon of a pin: a disc instead of Foundry's square, so that pins close together stay apart to the eye. */
function definePinIcon() {
  return class PinIcon extends foundry.canvas.containers.ControlIcon {
    /** @override */
    _refresh() {
      super._refresh();
      const r = this.size / 2;
      const ring = this.size / 14;
      this.bg.clear();
      this.bg.lineStyle({ width: ring / 2, color: 0x000000, alpha: 0.5, alignment: 1 });
      this.bg.beginFill(PIN_FILL);
      this.bg.drawCircle(r, r, r);
      this.bg.endFill();
      this.bg.tint = 0xffffff;
      this.bg.alpha = 1;
      // The ring is white; Foundry tints it orange when the pin is hovered or selected (PinNote#_refreshState)
      this.border.clear();
      this.border.lineStyle({ width: ring, color: 0xffffff, alignment: 0 });
      this.border.drawCircle(r, r, r);
      const glyph = this.size * 0.6;
      this.icon.width = this.icon.height = glyph;
      this.icon.position.set(r - glyph / 2, r - glyph / 2);
      this.hitArea = new PIXI.Circle(r, r, r);
    }
  };
}

/** Foundry's Toggle Notes Display: whether notes are on view away from the Journal Notes layer. */
const notesToggled = () => !!game.settings.get("core", "notesDisplayToggle");

const isMapScene = scene => !!scene?.flags?.[MODULE_ID]?.bounds;

/**
 * On a map scene the pins shown to the players belong to the map: they stay on view on every layer, whatever
 * Toggle Notes Display says. Foundry hides the whole notes layer away from the Journal Notes controls, so on a map
 * scene the layer is kept on view and each note decides for itself (PinNote#isVisible).
 */
export function keepPinsOnView() {
  const layer = canvas?.notes;
  if (!layer?.objects || !isMapScene(canvas.scene)) return;
  layer.objects.visible = true;
  layer.interactiveChildren = true;
  layer.setAllRenderFlags({ refreshVisibility: true });
}

export function registerPinNote() {
  const Base = CONFIG.Note.objectClass;
  const PinIcon = definePinIcon();

  game.settings.register(MODULE_ID, "pinScreenSize", {
    name: "OMC.Settings.PinScreenSize.Name",
    hint: "OMC.Settings.PinScreenSize.Hint",
    scope: "client",
    config: true,
    type: Number,
    range: { min: 0, max: 64, step: 2 },
    default: 24,
    onChange: () => fitPinsToZoom({ force: true })
  });

  class PinNote extends Base {
    /** How much smaller than its size the pin is drawn at the current zoom (pinScale). */
    #fit = 1;

    get fit() {
      return this.#fit;
    }

    /** Draw the pin no bigger on screen than the client setting allows. */
    fitToZoom(zoom = canvas.stage?.scale?.x, cap = screenSize()) {
      const fit = pinFlags(this) ? pinScale(this.document.iconSize, zoom, cap) : 1;
      if (fit === this.#fit) return;
      this.#fit = fit;
      this.scale.set(fit, fit);
      // Selecting with a box goes by the size drawn
      this._updateQuadtree?.();
    }

    /** @override */
    get bounds() {
      if (this.#fit === 1) return super.bounds;
      const { x, y, iconSize } = this.document;
      const r = (iconSize * this.#fit) / 2;
      return new PIXI.Rectangle(x - r, y - r, 2 * r, 2 * r);
    }

    /** @override */
    async _draw(options) {
      await super._draw(options);
      this.fitToZoom();
    }

    /** @override */
    _drawControlIcon() {
      if (!pinFlags(this)) return super._drawControlIcon();
      return new PinIcon({ texture: this.document.texture.src, size: this.document.iconSize });
    }

    /** @override */
    _applyRenderFlags(flags) {
      super._applyRenderFlags(flags);
      if (flags.refreshSize) this.fitToZoom();
    }

    /** @override */
    get isVisible() {
      const flags = pinFlags(this);
      // Where Foundry would show notes at all: on their own layer, or anywhere with Toggle Notes Display on
      const onView = !!this.layer?.active || notesToggled();
      if (!flags) {
        // Other notes keep Foundry's rule on a map scene, where the layer itself stays on view
        if (!onView && isMapScene(this.document.parent)) return false;
        return super.isVisible;
      }
      if (this.isPreview) return true;
      if (this.hasPreview) return false;
      if (this.controlled) return true;
      if (this.isFilteredOut) return false;
      // A shown pin is part of the map, for everyone and on every layer
      if (flags.visible) return true;
      // A hidden pin is for the GM and assistant GMs, where Foundry shows notes: on the Journal Notes layer, or on
      // every layer with Toggle Notes Display on
      return game.user.isGM && onView;
    }

    /** @override */
    _refreshState() {
      super._refreshState();
      const flags = pinFlags(this);
      if (!flags || !this.controlIcon) return;
      // The GM sees the pins the players do not see, fainter
      this.controlIcon.alpha = flags.visible ? 1 : 0.45;
      // Foundry draws an idle border black; a pin's ring stays white until hovered or selected
      const lit = this.controlled || this.hover || this.layer?.highlightObjects || this.isPreview;
      if (this.controlIcon instanceof PinIcon && !lit) this.controlIcon.border.tint = 0xffffff;
    }

    /** @override */
    _canView(user) {
      if (!pinFlags(this)) return super._canView(user);
      return true;
    }

    /** @override */
    _canControl(user, event) {
      // The GM's Ctrl / ⌘ + click reaches a pin on any layer where it can be clicked, not only Journal Notes
      if (editsOnClick(this, event)) return true;
      return super._canControl(user, event);
    }

    /** @override */
    _onClickLeft(event) {
      if (!editsOnClick(this, event)) return super._onClickLeft(event);
      event.stopPropagation?.();
      const { setId, pinId } = pinFlags(this);
      editPin(setId, pinId).catch(reportError);
    }

    /** @override */
    _onClickLeft2(event) {
      if (!pinFlags(this)) return super._onClickLeft2(event);
      // The second click of a Ctrl / ⌘ + double click: the form is open already
      if (editsOnClick(this, event)) return;
      onActivate(this, event).catch(reportError);
    }
  }

  CONFIG.Note.objectClass = PinNote;

  // Foundry hides the notes layer on these three occasions; on a map scene the shown pins come back
  Hooks.on("canvasReady", keepPinsOnView);
  Hooks.on("deactivateNotesLayer", keepPinsOnView);

  // Pins keep their size on screen as the canvas zooms
  Hooks.on("canvasReady", () => fitPinsToZoom({ force: true }));
  Hooks.on("canvasPan", () => fitPinsToZoom());
  Hooks.on("clientSettingChanged", key => {
    if (key === "core.notesDisplayToggle") keepPinsOnView();
  });

  // A pin shown or hidden is drawn again at once, for the GM and for the players
  Hooks.on("updateNote", (doc, changed) => {
    if (changed.flags?.[MODULE_ID] && doc.object) doc.object.renderFlags.set({ refreshState: true });
  });

  // A pin dragged on its scene by the GM moves on the map too
  Hooks.on("updateNote", (doc, changed, options, userId) => {
    if (userId !== game.user.id || options?.[MODULE_ID]?.sync) return;
    if (!("x" in changed) && !("y" in changed)) return;
    const flags = doc.flags?.[MODULE_ID];
    const scene = doc.parent;
    const bounds = scene?.flags?.[MODULE_ID]?.bounds;
    if (!flags?.pinId || !bounds) return;
    const set = getSet(flags.setId);
    const pin = set?.pins.find(p => p.id === flags.pinId);
    if (!pin) return;
    const d = scene.dimensions ?? {};
    const { lat, lng } = unproject(bounds, scene.width, scene.height, doc.x - (d.sceneX ?? 0), doc.y - (d.sceneY ?? 0));
    pin.lat = Number(lat.toFixed(6));
    pin.lng = Number(lng.toFixed(6));
    saveSet(set);
  });
}

/** Turn over each pin selected on the scene: the shown ones are hidden from the players, the hidden ones shown. */
export async function toggleSelectedPinsVisible() {
  if (!game.user.isGM) return;
  const selection = {};
  for (const note of canvas.notes?.controlled ?? []) {
    const flags = pinFlags(note);
    if (!flags) continue;
    selection[flags.setId] ??= [];
    selection[flags.setId].push(flags.pinId);
  }
  if (!Object.keys(selection).length) return ui.notifications.warn(loc("Visibility.SelectFirst"));
  ui.notifications.info(loc("Visibility.Toggled", await togglePinsVisible(selection)));
}
