// Which types of pins the GM works with: filters by type, kept on this computer. The map window and the canvas have
// one each. The window lists and draws only the pins of the types it shows; the canvas, only while the module's group
// is chosen. The Tokens layer and the players are never filtered.
import { esc, iconPath, loc, MODULE_ID, PIN_TYPES } from "./constants.mjs";

/** The filters, each with the setting that keeps the types it hides. */
export const FILTERS = { canvas: "canvasHiddenTypes", window: "windowHiddenTypes" };

/** Called with the filter ("canvas" or "window") and its hidden types whenever one changes. */
export const FILTER_HOOK = `${MODULE_ID}.typeFilter`;

export function registerTypeFilter() {
  for (const [where, key] of Object.entries(FILTERS)) {
    game.settings.register(MODULE_ID, key, {
      scope: "client",
      config: false,
      type: Array,
      default: [],
      onChange: () => Hooks.callAll(FILTER_HOOK, where, hiddenTypes(where))
    });
  }
}

/** The types a filter leaves out. */
export function hiddenTypes(where = "canvas") {
  return new Set(game.settings.get(MODULE_ID, FILTERS[where]) ?? []);
}

/** Whether the pins of a type are shown; a type the module does not know counts as a place, as its icon does. */
export function typeShown(type, hidden = hiddenTypes()) {
  return !hidden.has(PIN_TYPES.includes(type) ? type : "generic");
}

/** Whether some types are filtered out. */
export function filterOn(hidden = hiddenTypes()) {
  return PIN_TYPES.some(type => hidden.has(type));
}

/**
 * The hidden types after a click on a type. A click shows only that type, or every type if it was the only one shown
 * already. Shift + click adds the type to those shown, or takes it away.
 */
export function clickType(hidden, type, { add = false } = {}) {
  if (!add) {
    const alone = PIN_TYPES.every(t => (t === type) !== hidden.has(t));
    return alone ? [] : PIN_TYPES.filter(t => t !== type);
  }
  return PIN_TYPES.filter(t => (t === type ? !hidden.has(t) : hidden.has(t)));
}

export function setHiddenTypes(types, where = "canvas") {
  return game.settings.set(MODULE_ID, FILTERS[where], [...types]);
}

/** A button for each type, lit while its pins are shown, and one that shows them all. */
export function typeButtonsHtml(hidden = hiddenTypes()) {
  const hint = loc("Types.Toggle");
  const buttons = PIN_TYPES.map(type => {
    const shown = !hidden.has(type);
    const tooltip = `${esc(loc(`Type.${type}`))}<br>${esc(hint)}`;
    return `<button type="button" class="omc-type${shown ? "" : " omc-off"}" data-omc-type="${type}" aria-pressed="${shown}"
      data-tooltip="${esc(tooltip)}"><img src="${iconPath(type)}" alt="${esc(loc(`Type.${type}`))}"></button>`;
  });
  const all = `<button type="button" class="omc-type-all" data-omc-type-all ${filterOn(hidden) ? "" : "disabled"}
    data-tooltip="${esc(loc("Types.All"))}"><i class="fa-solid fa-filter-circle-xmark"></i></button>`;
  return `${buttons.join("")}${all}`;
}

/** A click in the row of type buttons of a filter. */
export function onTypeClick(event, where = "canvas") {
  const button = event.target?.closest?.("[data-omc-type], [data-omc-type-all]");
  if (!button || button.disabled) return null;
  if (button.dataset.omcType === undefined) return setHiddenTypes([], where);
  const types = clickType(hiddenTypes(where), button.dataset.omcType, { add: !!event.shiftKey });
  return setHiddenTypes(types, where);
}

/* -------------------------------------------- */
/*  The window of the canvas                    */
/* -------------------------------------------- */

let FilterWindow = null;

/** The small window the module's group opens to choose the types, made once Foundry's classes exist. */
function filterWindow() {
  if (FilterWindow) return FilterWindow;
  const { ApplicationV2 } = foundry.applications.api;
  FilterWindow = class TypeFilterWindow extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      id: "open-maps-canvas-types",
      classes: ["open-maps-canvas", "omc-types-window"],
      window: { title: "OMC.Types.Title", icon: "fa-solid fa-filter" },
      position: { width: 340, height: "auto" }
    };

    #hook = null;

    /** @override */
    async _renderHTML() {
      return `<p class="omc-hint">${esc(loc("Types.Hint"))}</p><div class="omc-types">${typeButtonsHtml(hiddenTypes("canvas"))}</div>`;
    }

    /** @override */
    _replaceHTML(result, content) {
      content.innerHTML = result;
    }

    /** @override */
    _onFirstRender(context, options) {
      super._onFirstRender?.(context, options);
      this.element.addEventListener("click", event => onTypeClick(event, "canvas")?.catch?.(err => console.error(err)));
    }

    /** @override */
    _onRender(context, options) {
      super._onRender?.(context, options);
      this.#hook ??= Hooks.on(FILTER_HOOK, where => where === "canvas" && this.rendered && this.render());
    }

    /** @override */
    _onClose(options) {
      super._onClose?.(options);
      if (this.#hook !== null) Hooks.off(FILTER_HOOK, this.#hook);
      this.#hook = null;
    }
  };
  return FilterWindow;
}

let opened = null;

/** Open the window of the types, or bring it to the front. */
export function openTypeFilter() {
  opened ??= new (filterWindow())();
  if (opened.rendered) opened.bringToFront();
  else opened.render({ force: true });
  return opened;
}
