// The map window's Add pins button: a toggle that, while on, turns the cursor over the map into a crosshair and adds
// a pin where the map is clicked.

/** MapLibre's own class for a crosshair over the map. */
const CROSSHAIR = "maplibregl-crosshair";

/**
 * Adding pins with a click on the map. A drag still moves the map, as MapLibre fires no click after one, and a click
 * on a pin or on the mark of a place found still does what it did: their clicks stop at them. The window draws its map
 * again on every render; `attach` takes the new map and button and keeps whether adding is on.
 *
 * Foundry closes every open window on Escape, wherever the focus is. While adding is on, Escape stops adding and goes
 * no further: it is heard on the document, after the map window's own boxes have had it (the place search keeps the
 * one that clears it) and before Foundry, which listens on the window. Escape in another window, such as a pin's
 * editor, is that window's: Foundry closes it, and the map window stays open (`keepsOpen`), still adding pins.
 */
export class PinPlacing {
  #on = false;
  #map = null;
  #button = null;
  #root = null;
  #onPlace;
  #document;
  #onKey = event => this.#keydown(event);

  /**
   * @param {(at: {lng: number, lat: number}) => void} onPlace  what to do with the point clicked
   * @param {Document} [doc]  where Escape is heard
   */
  constructor(onPlace, doc = globalThis.document) {
    this.#onPlace = onPlace;
    this.#document = doc;
  }

  get on() {
    return this.#on;
  }

  /** Take the window's map, its button and the window's element, as drawn again. */
  attach(map, button, root) {
    this.#map = map;
    this.#button = button;
    this.#root = root;
    map.on("click", event => {
      if (this.#on) this.#onPlace(event.lngLat);
    });
    this.#show();
  }

  /** Turn adding on or off; with no argument, the other way. */
  toggle(on = !this.#on) {
    this.#on = on;
    if (on) this.#document?.addEventListener("keydown", this.#onKey);
    else this.#document?.removeEventListener("keydown", this.#onKey);
    this.#show();
  }

  /** Whether a close of the map window must not happen: one asked by Escape while adding pins. */
  keepsOpen({ closeKey = false } = {}) {
    return closeKey && this.#on;
  }

  #keydown(event) {
    if (event.key !== "Escape" || !this.#on) return;
    const target = event.target;
    if (target?.closest?.(".application, .window-app") && !this.#root?.contains(target)) return;
    event.preventDefault();
    event.stopPropagation();
    this.toggle(false);
  }

  #show() {
    this.#map?.getContainer().classList.toggle(CROSSHAIR, this.#on);
    this.#button?.classList.toggle("omc-active", this.#on);
    this.#button?.setAttribute("aria-pressed", String(this.#on));
  }
}
