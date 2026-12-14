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

  class PinNote extends Base {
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
      // The GM sees the pins the players do not see, fainter
      if (flags && this.controlIcon) this.controlIcon.alpha = flags.visible ? 1 : 0.45;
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
