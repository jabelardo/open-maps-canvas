// A small stand-in for the parts of Foundry the module touches. Every test gets a fresh one (tests/setup.mjs).
import { vi } from "vitest";

export const MODULE_ID = "open-maps-canvas";

/** The canvas classes the pin layer builds on; the tests only need them to exist. */
class InteractionLayer {
  static get layerOptions() {
    return { name: "", zIndex: 0 };
  }

  active = false;
}
class Container {}

/** Foundry as the module sees it: v14, unless `generation` says otherwise. */
export function installFoundry({ isGM = true, generation = 14 } = {}) {
  const stored = new Map();
  const defaults = new Map();
  const registered = new Map();

  class ApplicationV2 {}
  globalThis.foundry = {
    canvas: {
      layers: { InteractionLayer },
      containers: { PreciseText: class PreciseText {} },
      interaction: { MouseInteractionManager: class MouseInteractionManager {} },
      loadTexture: vi.fn(async () => null)
    },
    utils: {
      deepClone: value => structuredClone(value),
      mergeObject: (target, source) => ({ ...target, ...source }),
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
    release: { generation },
    activeTool: "select",
    user: { id: "gm-user", isGM },
    userId: "gm-user",
    // The world's data, as Foundry has it during init, before game.user
    data: { users: [{ _id: "gm-user", role: isGM ? 4 : 1 }] },
    settings: {
      settings: registered,
      register: (mod, key, config) => {
        registered.set(`${mod}.${key}`, config);
        defaults.set(`${mod}.${key}`, config.default);
      },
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
  globalThis.CONST = {
    GRID_TYPES: { GRIDLESS: 0, SQUARE: 1 },
    TEXT_ANCHOR_POINTS: { BOTTOM: 1 },
    USER_ROLES: { PLAYER: 1, TRUSTED: 2, ASSISTANT: 3, GAMEMASTER: 4 }
  };
  globalThis.CONFIG = { Canvas: { layers: {} } };
  globalThis.ui = { notifications: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
  globalThis.canvas = { stage: { scale: { x: 1 } }, tokens: { active: false }, scene: null };
  globalThis.PIXI = { Container };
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
