import { beforeAll, describe, expect, it, vi } from "vitest";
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
  it("get the map window and, on v14, one tool to show or hide the selected pins", () => {
    expect(controls()).toEqual(["select", "journal", "openMapsCanvas", "omcTogglePins"]);
  });

  it("get only the map window on v13, which cannot select notes", () => {
    game.release.generation = 13;
    expect(controls()).toEqual(["select", "journal", "openMapsCanvas"]);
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
