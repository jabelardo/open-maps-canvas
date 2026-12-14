import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { installFoundry, MODULE_ID } from "./foundry.mjs";

let hooks;

beforeAll(async () => {
  installFoundry();
  await import("../scripts/main.mjs");
  hooks = Object.fromEntries([...Hooks.once.mock.calls, ...Hooks.on.mock.calls]);
});

function controls() {
  const notes = { name: "notes", tools: { select: { name: "select" }, journal: { name: "journal" } } };
  hooks.getSceneControlButtons({ notes });
  return Object.keys(notes.tools);
}

describe("the Journal Notes controls", () => {
  it("get the map window and one tool to show or hide the selected pins", () => {
    expect(controls()).toEqual(["select", "journal", "openMapsCanvas", "omcTogglePins"]);
  });

  it("are left alone for players", () => {
    game.user.isGM = false;
    expect(controls()).toEqual(["select", "journal"]);
  });
});

describe("init", () => {
  it("registers the settings and the API", () => {
    const module = {};
    game.modules = new Map([[MODULE_ID, module]]);
    hooks.init();
    expect(game.settings.get(MODULE_ID, "sceneSize")).toBe("3840x2160");
    expect(game.settings.get(MODULE_ID, "pinSets")).toEqual({});
    expect(Object.keys(module.api)).toEqual(
      expect.arrayContaining(["open", "pinSets", "toggleSelectedPinsVisible", "createMapScene", "syncScenePins"])
    );
    expect(CONFIG.Note.objectClass.name).toBe("PinNote");
  });
});

describe("ready", () => {
  function mapScene() {
    return { flags: { [MODULE_ID]: { setId: "gone", bounds: { west: 0, south: 0, east: 1, north: 1 } } }, notes: [] };
  }

  it("has the active GM bring every map scene up to date", async () => {
    const scene = mapScene();
    scene.notes = [{ id: "n", flags: { [MODULE_ID]: { pinId: "p", setId: "gone" } } }];
    scene.deleteEmbeddedDocuments = vi.fn(async () => {});
    game.scenes = [scene];
    game.users = { activeGM: { isSelf: true } };
    game.settings.register(MODULE_ID, "pinSets", { default: {} });
    hooks.ready();
    await vi.waitFor(() => expect(scene.deleteEmbeddedDocuments).toHaveBeenCalled());
  });

  it("leaves it to the active GM when there are several", async () => {
    const scene = mapScene();
    scene.notes = [{ id: "n", flags: { [MODULE_ID]: { pinId: "p", setId: "gone" } } }];
    scene.deleteEmbeddedDocuments = vi.fn(async () => {});
    game.scenes = [scene];
    game.users = { activeGM: { isSelf: false } };
    hooks.ready();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(scene.deleteEmbeddedDocuments).not.toHaveBeenCalled();
  });
});

describe("an adventure imported from a dataset module", () => {
  const DATASET = { id: "valle", name: "Valle", markers: [{ id: "a", lat: 10.5, lng: -66.9, label: "A" }] };

  beforeEach(() => {
    game.settings.register(MODULE_ID, "pinSets", { default: {} });
    game.packs = new Map([["caracas.places", { metadata: { packageName: "caracas" } }]]);
    game.modules = [
      {
        id: "caracas",
        active: true,
        title: "Caracas",
        version: "1.0.0",
        flags: { [MODULE_ID]: { datasets: [{ id: "valle", name: "Valle", path: "data/valle.json" }] } }
      }
    ];
    globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => DATASET }));
  });

  it("brings the module's pin sets with it", async () => {
    await hooks.importAdventure({ pack: "caracas.places" });
    expect(fetch).toHaveBeenCalledWith("/modules/caracas/data/valle.json");
    expect(game.settings.get(MODULE_ID, "pinSets").valle.pins.map(p => p.id)).toEqual(["a"]);
    expect(ui.notifications.info).toHaveBeenCalled();
  });

  it("does nothing for an adventure of a module without pin sets, or one made in the world", async () => {
    game.packs.set("other.pack", { metadata: { packageName: "other" } });
    await hooks.importAdventure({ pack: "other.pack" });
    await hooks.importAdventure({ pack: null });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("is left to the GM", async () => {
    game.user.isGM = false;
    await hooks.importAdventure({ pack: "caracas.places" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports a file that cannot be read", async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: false, status: 404 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await hooks.importAdventure({ pack: "caracas.places" });
    expect(ui.notifications.error).toHaveBeenCalled();
  });
});
