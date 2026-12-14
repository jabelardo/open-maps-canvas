// A small stand-in for the parts of Foundry the module touches. Every test gets a fresh one (tests/setup.mjs).
import { vi } from "vitest";

export const MODULE_ID = "open-maps-canvas";

/** A PIXI.Graphics that records what is drawn. */
function graphics() {
  const g = { calls: [], tint: 0, alpha: 0.4 };
  for (const m of ["clear", "lineStyle", "beginFill", "drawCircle", "endFill"]) {
    g[m] = (...args) => {
      g.calls.push([m, ...args]);
      return g;
    };
  }
  return g;
}

/** Foundry's ControlIcon, as far as the pins' icon builds on it. */
class ControlIcon {
  constructor({ texture, size = 40 } = {}) {
    this.texture = texture;
    this.size = size;
    this.alpha = 1;
    this.bg = graphics();
    this.border = graphics();
    this.icon = {
      position: {
        set(x, y) {
          Object.assign(this, { x, y });
        }
      }
    };
  }

  _refresh() {
    this.coreRefreshed = true;
  }
}

export function installFoundry({ isGM = true } = {}) {
  const stored = new Map();
  const defaults = new Map();

  class ApplicationV2 {}
  globalThis.foundry = {
    canvas: { containers: { ControlIcon } },
    utils: {
      deepClone: value => structuredClone(value),
      randomID: () => Math.random().toString(36).slice(2, 18),
      getRoute: path => `/${path}`,
      saveDataToFile: vi.fn()
    },
    abstract: { Document: class Document {} },
    applications: {
      api: {
        ApplicationV2,
        HandlebarsApplicationMixin: Base => class extends Base {},
        DialogV2: { wait: vi.fn(async () => "close"), prompt: vi.fn(), confirm: vi.fn() }
      }
    }
  };

  globalThis.game = {
    user: { id: "gm-user", isGM },
    settings: {
      register: (mod, key, config) => defaults.set(`${mod}.${key}`, config.default),
      get: (mod, key) => {
        const k = `${mod}.${key}`;
        return stored.has(k) ? structuredClone(stored.get(k)) : defaults.get(k);
      },
      set: vi.fn(async (mod, key, value) => {
        stored.set(`${mod}.${key}`, structuredClone(value));
        return value;
      })
    },
    i18n: { localize: key => key, format: (key, data) => `${key} ${JSON.stringify(data)}` },
    modules: [],
    scenes: []
  };

  globalThis.Hooks = { on: vi.fn(), once: vi.fn(), callAll: vi.fn(), call: vi.fn(() => true) };
  globalThis.CONST = { GRID_TYPES: { GRIDLESS: 0 }, TEXT_ANCHOR_POINTS: { BOTTOM: 1 } };
  globalThis.CONFIG = { Note: { objectClass: class {} } };
  globalThis.ui = { notifications: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  globalThis.canvas = { notes: { controlled: [] }, stage: { scale: { x: 1 } } };
  globalThis.PIXI = {
    Rectangle: class Rectangle {
      constructor(x, y, width, height) {
        Object.assign(this, { x, y, width, height });
      }
    },
    Circle: class Circle {
      constructor(x, y, radius) {
        Object.assign(this, { x, y, radius });
      }
    }
  };
  globalThis.fromUuid = vi.fn(async () => null);
  globalThis.fromUuidSync = vi.fn(() => null);
}

/** A pin with the fields the module writes. */
export function pin(id, lat, lng, extra = {}) {
  return {
    id,
    lat,
    lng,
    label: id,
    type: "generic",
    note: "",
    secret: "",
    visible: false,
    journalUuid: null,
    sceneUuid: null,
    ...extra
  };
}
