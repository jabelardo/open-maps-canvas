import { beforeEach, describe, expect, it, vi } from "vitest";
import { PinPlacing } from "../scripts/pin-placing.mjs";

/** An element's classes and attributes, as far as the toggle uses them. */
function element() {
  const classes = new Set();
  const attributes = {};
  return {
    classes,
    attributes,
    classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) },
    setAttribute: (name, value) => {
      attributes[name] = value;
    }
  };
}

/** A MapLibre map: its container, and the click it fires. */
function fakeMap() {
  const container = element();
  const handlers = {};
  return {
    container,
    getContainer: () => container,
    on: (type, fn) => {
      handlers[type] = fn;
    },
    click: lngLat => handlers.click?.({ lngLat })
  };
}

/** The document, with the keydown listeners it has; `press` sends them a key, as from `target`. */
function fakeDocument() {
  const listeners = new Set();
  return {
    listeners,
    addEventListener: (type, fn) => type === "keydown" && listeners.add(fn),
    removeEventListener: (type, fn) => type === "keydown" && listeners.delete(fn),
    press(key, target) {
      const event = { key, target, preventDefault: vi.fn(), stopPropagation: vi.fn() };
      for (const fn of [...listeners]) fn(event);
      return event;
    }
  };
}

/** Where a key comes from: the map window, another window, or the page with no window focused. */
const IN_MAP_WINDOW = { inMapWindow: true, closest: () => ({}) };
const IN_OTHER_WINDOW = { closest: selector => (selector.includes(".application") ? {} : null) };
const ON_PAGE = { closest: () => null };
const mapWindow = { contains: target => !!target?.inMapWindow };

describe("the map window's Add pins button", () => {
  let placed;
  let doc;
  let placing;
  let map;
  let button;

  beforeEach(() => {
    placed = [];
    doc = fakeDocument();
    placing = new PinPlacing(at => placed.push(at), doc);
    map = fakeMap();
    button = element();
    placing.attach(map, button, mapWindow);
  });

  it("starts off: a click on the map adds no pin, the cursor and button are as usual, and Escape is Foundry's", () => {
    map.click({ lng: 1, lat: 2 });
    expect(placed).toEqual([]);
    expect(map.container.classes.has("maplibregl-crosshair")).toBe(false);
    expect(button.classes.has("omc-active")).toBe(false);
    expect(button.attributes["aria-pressed"]).toBe("false");
    expect(doc.listeners.size).toBe(0);
    expect(placing.keepsOpen({ closeKey: true })).toBe(false);
  });

  it("turned on, shows a crosshair and a pressed button, and adds a pin at each point clicked", () => {
    placing.toggle();
    expect(placing.on).toBe(true);
    expect(map.container.classes.has("maplibregl-crosshair")).toBe(true);
    expect(button.classes.has("omc-active")).toBe(true);
    expect(button.attributes["aria-pressed"]).toBe("true");
    map.click({ lng: 1, lat: 2 });
    map.click({ lng: 3, lat: 4 });
    expect(placed).toEqual([
      { lng: 1, lat: 2 },
      { lng: 3, lat: 4 }
    ]);
  });

  it("turned off again, takes the crosshair away, adds no more pins and stops listening for Escape", () => {
    placing.toggle();
    placing.toggle();
    map.click({ lng: 1, lat: 2 });
    expect(placed).toEqual([]);
    expect(map.container.classes.has("maplibregl-crosshair")).toBe(false);
    expect(button.attributes["aria-pressed"]).toBe("false");
    expect(doc.listeners.size).toBe(0);
  });

  it("stops with Escape from the page or the map window, which goes no further, so Foundry closes nothing", () => {
    for (const target of [ON_PAGE, IN_MAP_WINDOW]) {
      placing.toggle(true);
      const event = doc.press("Escape", target);
      expect(placing.on).toBe(false);
      expect(event.stopPropagation).toHaveBeenCalled();
      expect(event.preventDefault).toHaveBeenCalled();
    }
  });

  it("leaves Escape in another window to Foundry, which closes that one; the map window stays, still adding", () => {
    placing.toggle(true);
    const event = doc.press("Escape", IN_OTHER_WINDOW);
    expect(event.stopPropagation).not.toHaveBeenCalled();
    expect(placing.on).toBe(true);
    expect(placing.keepsOpen({ closeKey: true })).toBe(true);
  });

  it("lets the map window close by its own button while adding, and leaves other keys alone", () => {
    placing.toggle(true);
    expect(placing.keepsOpen({})).toBe(false);
    expect(placing.keepsOpen()).toBe(false);
    const event = doc.press("Enter", ON_PAGE);
    expect(event.stopPropagation).not.toHaveBeenCalled();
    expect(placing.on).toBe(true);
  });

  it("stays on when the window draws its map again, on the new map and button", () => {
    placing.toggle(true);
    const again = fakeMap();
    const newButton = element();
    placing.attach(again, newButton, mapWindow);
    expect(again.container.classes.has("maplibregl-crosshair")).toBe(true);
    expect(newButton.attributes["aria-pressed"]).toBe("true");
    again.click({ lng: 5, lat: 6 });
    expect(placed).toEqual([{ lng: 5, lat: 6 }]);
  });
});
