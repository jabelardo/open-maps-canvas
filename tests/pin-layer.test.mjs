import { beforeEach, describe, expect, it, vi } from "vitest";
import { project } from "../scripts/geo.mjs";
import { MapDialog } from "../scripts/map-dialog.mjs";
import {
  activatePin,
  canDrag,
  clickAction,
  defineLayer,
  hiddenPinsOnView,
  LAYER,
  movePin,
  pinDrawn,
  pinPosition,
  pinScale,
  pinsInRect,
  pinsInteractive,
  pinTooltip,
  registerPinLayer,
  removeOldPinNotes,
  sceneControls,
  scenePins,
  togglePins
} from "../scripts/pin-layer.mjs";
import { getSet, registerPinSetSetting, saveSet } from "../scripts/pin-sets.mjs";
import { FILTER_HOOK, openTypeFilter, registerTypeFilter, setHiddenTypes } from "../scripts/type-filter.mjs";
import { installFoundry, MODULE_ID, pin } from "./foundry.mjs";

// No map is drawn and no window opened in these tests
vi.mock("../scripts/scene-builder.mjs", () => ({ createMapScene: vi.fn(), regenerateScene: vi.fn(async () => {}) }));
vi.mock("../scripts/map-dialog.mjs", () => ({ MapDialog: { open: vi.fn() } }));
vi.mock("../scripts/type-filter.mjs", async original => ({ ...(await original()), openTypeFilter: vi.fn() }));

const BOUNDS = { west: -67.0, south: 10.4, east: -66.8, north: 10.55 };

function mapScene({ setId = "caracas", offset = [0, 0], view = {} } = {}) {
  return {
    id: "map",
    name: "Caracas",
    width: 1920,
    height: 1080,
    dimensions: { sceneX: offset[0], sceneY: offset[1] },
    flags: { [MODULE_ID]: { setId, bounds: BOUNDS, view } }
  };
}

const placeScene = { view: vi.fn(), activate: vi.fn(), name: "La plaza (escena)" };
const journal = {
  documentName: "JournalEntry",
  name: "Diario de la plaza",
  sheet: { render: vi.fn() },
  testUserPermission: () => true
};
const DialogV2 = () => foundry.applications.api.DialogV2;
const entryOf = id => ({ setId: "caracas", pin: getSet("caracas").pins.find(p => p.id === id) });
const visible = id => getSet("caracas").pins.find(p => p.id === id).visible;

beforeEach(async () => {
  registerPinSetSetting();
  registerTypeFilter();
  registerPinLayer();
  placeScene.view.mockClear();
  placeScene.activate.mockClear();
  journal.sheet.render.mockClear();
  fromUuid.mockImplementation(async uuid => ({ "Scene.plaza": placeScene, "JournalEntry.j": journal })[uuid] ?? null);
  await saveSet({
    id: "caracas",
    name: "Caracas",
    region: null,
    pins: [
      pin("plaza", 10.506, -66.9146, {
        label: "La plaza Bolívar",
        note: "El centro.",
        secret: "Aquí hay algo.",
        sceneUuid: "Scene.plaza",
        visible: true
      }),
      pin("journal-only", 10.5, -66.9, { journalUuid: "JournalEntry.j" }),
      pin("bare", 10.45, -66.95),
      pin("far", 10.6, -66.5)
    ]
  });
});

describe("pinPosition", () => {
  it("puts a pin where the map image shows it", () => {
    const expected = project(BOUNDS, 1920, 1080, 10.506, -66.9146);
    expect(pinPosition(mapScene(), 10.506, -66.9146)).toEqual({ x: Math.round(expected.x), y: Math.round(expected.y) });
  });

  it("counts the scene's padding", () => {
    const plain = pinPosition(mapScene(), 10.5, -66.9);
    const padded = pinPosition(mapScene({ offset: [200, 100] }), 10.5, -66.9);
    expect(padded).toEqual({ x: plain.x + 200, y: plain.y + 100 });
  });
});

describe("scenePins", () => {
  it("gives the GM every pin of the set that lies on the scene, with its place on the canvas", () => {
    const pins = scenePins(mapScene());
    expect(pins.map(e => e.pin.id)).toEqual(["plaza", "journal-only", "bare"]);
    expect(pins[0]).toMatchObject({ setId: "caracas", ...pinPosition(mapScene(), 10.506, -66.9146) });
  });

  it("gives a player only the pins shown to them", () => {
    game.user.isGM = false;
    expect(scenePins(mapScene()).map(e => e.pin.id)).toEqual(["plaza"]);
  });

  it("gives nothing on a scene without a set, with a set that is gone, or not made by the module", () => {
    expect(scenePins(mapScene({ setId: null }))).toEqual([]);
    expect(scenePins(mapScene({ setId: "gone" }))).toEqual([]);
    expect(scenePins({ flags: {} })).toEqual([]);
    expect(scenePins(null)).toEqual([]);
  });
});

describe("who sees the hidden pins", () => {
  it("the GM on the module's layer", () => {
    game.settings.set(MODULE_ID, "showHiddenPins", false);
    expect(hiddenPinsOnView(true)).toBe(true);
    expect(hiddenPinsOnView(false)).toBe(false);
  });

  it("the GM on every layer with «Show hidden pins» on, as it is at first", () => {
    expect(game.settings.get(MODULE_ID, "showHiddenPins")).toBe(true);
    expect(hiddenPinsOnView(false)).toBe(true);
  });

  it("never a player", () => {
    game.user.isGM = false;
    expect(hiddenPinsOnView(true)).toBe(false);
    expect(hiddenPinsOnView(false)).toBe(false);
  });
});

describe("pinDrawn, with the filter by type", () => {
  const church = pin("c", 0, 0, { type: "church", visible: true });
  const hiddenChurch = { ...church, visible: false };

  it("leaves out the types the GM does not work with, on the module's layer", async () => {
    await setHiddenTypes(["church"]);
    expect(pinDrawn(church, true)).toBe(false);
    expect(pinDrawn(hiddenChurch, true)).toBe(false);
    expect(pinDrawn({ ...church, type: "port" }, true)).toBe(true);
  });

  it("plays no part on other layers, nor for the players", async () => {
    await setHiddenTypes(["church"]);
    expect(pinDrawn(church, false)).toBe(true);
    expect(pinDrawn(hiddenChurch, false)).toBe(true);
    game.user.isGM = false;
    expect(pinDrawn(church, false)).toBe(true);
    expect(pinDrawn(hiddenChurch, false)).toBe(false);
  });
});

describe("pinsInteractive", () => {
  it("on the module's layer", () => {
    expect(pinsInteractive(true)).toBe(true);
  });

  it("on the Tokens layer with its select tool only, as notes are", () => {
    canvas.tokens.active = true;
    game.activeTool = "select";
    expect(pinsInteractive(false)).toBe(true);
    game.activeTool = "ruler";
    expect(pinsInteractive(false)).toBe(false);
  });

  it("not on other layers", () => {
    canvas.tokens.active = false;
    expect(pinsInteractive(false)).toBe(false);
  });
});

describe("pinsInRect", () => {
  it("keeps the pins inside the rectangle, edges included", () => {
    const entries = [
      { id: "a", x: 10, y: 10 },
      { id: "b", x: 50, y: 50 },
      { id: "c", x: 100, y: 20 }
    ];
    expect(pinsInRect(entries, { x: 10, y: 0, width: 40, height: 50 }).map(e => e.id)).toEqual(["a", "b"]);
  });
});

describe("what a click on a pin does", () => {
  it("Ctrl or ⌘ + click edits the pin, on any layer where pins answer, for the GM", () => {
    expect(clickAction({ ctrlKey: true }, { layerActive: false })).toBe("edit");
    expect(clickAction({ metaKey: true }, { layerActive: true })).toBe("edit");
    expect(clickAction({ nativeEvent: { ctrlKey: true } }, { layerActive: false })).toBe("edit");
  });

  it("on the module's layer, the Show or hide tool turns the pin over and the Pins tool grabs it", () => {
    expect(clickAction({}, { layerActive: true, tool: "visibility" })).toBe("toggle");
    expect(clickAction({}, { layerActive: true, tool: "pins" })).toBe("grab");
  });

  it("elsewhere a plain click is not the pin's (a double click still opens it)", () => {
    expect(clickAction({}, { layerActive: false, tool: "select" })).toBe(null);
  });

  it("is nothing for a player", () => {
    game.user.isGM = false;
    expect(clickAction({ ctrlKey: true }, { layerActive: true })).toBe(null);
    expect(clickAction({}, { layerActive: true, tool: "visibility" })).toBe(null);
  });

  it("drags a pin only with the Pins tool, without Ctrl", () => {
    expect(canDrag({}, { layerActive: true, tool: "pins" })).toBe(true);
    expect(canDrag({ ctrlKey: true }, { layerActive: true, tool: "pins" })).toBe(false);
    expect(canDrag({}, { layerActive: true, tool: "visibility" })).toBe(false);
    expect(canDrag({}, { layerActive: false, tool: "pins" })).toBe(false);
  });
});

describe("a double click by the GM", () => {
  it("views the pin's scene", async () => {
    await activatePin(entryOf("plaza"), {});
    expect(placeScene.view).toHaveBeenCalled();
    expect(placeScene.activate).not.toHaveBeenCalled();
  });

  it("activates it with Shift", async () => {
    await activatePin(entryOf("plaza"), { shiftKey: true });
    expect(placeScene.activate).toHaveBeenCalled();
    expect(placeScene.view).not.toHaveBeenCalled();
  });

  it("opens the card with Alt, secret and scene buttons included", async () => {
    await activatePin(entryOf("plaza"), { altKey: true });
    const { content, buttons, window } = DialogV2().wait.mock.calls[0][0];
    expect(window.title).toBe("La plaza Bolívar");
    expect(content).toContain("Aquí hay algo.");
    expect(buttons.map(b => b.action)).toEqual(expect.arrayContaining(["view", "activate"]));
    expect(placeScene.view).not.toHaveBeenCalled();
  });

  it("opens the journal of a pin without a scene", async () => {
    await activatePin(entryOf("journal-only"), {});
    expect(journal.sheet.render).toHaveBeenCalled();
  });

  it("opens the card of a pin with no link", async () => {
    await activatePin(entryOf("bare"), {});
    expect(DialogV2().wait).toHaveBeenCalled();
  });
});

describe("a double click by a player", () => {
  beforeEach(() => {
    game.user.isGM = false;
  });

  it("never takes them to the pin's scene, and shows them only the name and the note", async () => {
    await activatePin(entryOf("plaza"), { shiftKey: true });
    expect(placeScene.view).not.toHaveBeenCalled();
    expect(placeScene.activate).not.toHaveBeenCalled();
    const { content, buttons } = DialogV2().wait.mock.calls[0][0];
    expect(content).toContain("El centro.");
    expect(content).not.toContain("Aquí hay algo.");
    expect(content).not.toContain(placeScene.name);
    expect(buttons.map(b => b.action)).toEqual(["close"]);
  });

  it("opens the pin's journal when they may read it", async () => {
    await activatePin(entryOf("journal-only"), {});
    expect(journal.sheet.render).toHaveBeenCalled();
  });

  it("shows the card when they may not", async () => {
    const closed = { ...journal, testUserPermission: () => false };
    fromUuid.mockImplementation(async () => closed);
    await activatePin(entryOf("journal-only"), {});
    expect(journal.sheet.render).not.toHaveBeenCalled();
    expect(DialogV2().wait.mock.calls[0][0].buttons.map(b => b.action)).toEqual(["close"]);
  });
});

describe("togglePins", () => {
  it("turns over each pin on its own and tells how many were shown and hidden", async () => {
    const counts = await togglePins([entryOf("plaza"), entryOf("bare")]);
    expect(counts).toEqual({ shown: 1, hidden: 1 });
    expect([visible("plaza"), visible("bare")]).toEqual([false, true]);
  });

  it("works across several sets", async () => {
    await saveSet({ id: "valle", name: "Valle", region: null, pins: [pin("x", 1, 1)] });
    await togglePins([entryOf("bare"), { setId: "valle", pin: getSet("valle").pins[0] }]);
    expect(visible("bare")).toBe(true);
    expect(getSet("valle").pins[0].visible).toBe(true);
  });

  it("is left to the GM", async () => {
    game.user.isGM = false;
    expect(await togglePins([entryOf("bare")])).toBe(null);
    expect(visible("bare")).toBe(false);
  });
});

describe("movePin", () => {
  it("moves the pin on the map to the point it was dropped on", async () => {
    const scene = mapScene({ offset: [100, 50] });
    const target = project(BOUNDS, 1920, 1080, 10.45, -66.95);
    await movePin(scene, entryOf("journal-only"), target.x + 100, target.y + 50);
    const moved = getSet("caracas").pins.find(p => p.id === "journal-only");
    expect(moved.lat).toBeCloseTo(10.45, 5);
    expect(moved.lng).toBeCloseTo(-66.95, 5);
  });

  it("is left to the GM, on a map scene", async () => {
    game.settings.set.mockClear();
    await movePin({ flags: {} }, entryOf("bare"), 10, 10);
    game.user.isGM = false;
    await movePin(mapScene(), entryOf("bare"), 10, 10);
    expect(game.settings.set).not.toHaveBeenCalled();
  });
});

describe("the card shown while the pointer rests on a pin", () => {
  it("tells the GM the note, the secret, the scene and what a double click and Ctrl + click do", async () => {
    const html = await pinTooltip(entryOf("plaza"));
    expect(html).toContain("La plaza Bolívar");
    expect(html).toContain("El centro.");
    expect(html).toContain("Aquí hay algo.");
    expect(html).toContain(placeScene.name);
    expect(html).toContain("OMC.Tooltip.OpenScene");
    expect(html).toContain("OMC.Tooltip.Edit");
    expect(html).not.toContain("OMC.Tooltip.Hidden");
  });

  it("tells the GM that a pin is hidden from the players", async () => {
    expect(await pinTooltip(entryOf("bare"))).toContain("OMC.Tooltip.Hidden");
  });

  it("names the journal a double click opens", async () => {
    const html = await pinTooltip(entryOf("journal-only"));
    expect(html).toContain("Diario de la plaza");
    expect(html).toContain("OMC.Tooltip.OpenJournal");
  });

  it("tells a player only the name, the type and the note", async () => {
    game.user.isGM = false;
    const html = await pinTooltip(entryOf("plaza"));
    expect(html).toContain("La plaza Bolívar");
    expect(html).toContain("El centro.");
    expect(html).not.toContain("Aquí hay algo.");
    expect(html).not.toContain(placeScene.name);
    expect(html).not.toContain("OMC.Tooltip.Edit");
    expect(html).toContain("OMC.Tooltip.OpenCard");
  });

  it("names a journal to a player only if they may read it", async () => {
    game.user.isGM = false;
    expect(await pinTooltip(entryOf("journal-only"))).toContain("Diario de la plaza");
    fromUuid.mockImplementation(async () => ({ ...journal, testUserPermission: () => false }));
    const html = await pinTooltip(entryOf("journal-only"));
    expect(html).not.toContain("Diario de la plaza");
    expect(html).toContain("OMC.Tooltip.OpenCard");
  });
});

describe("the module's group in the scene controls", () => {
  it("is the GM's only", () => {
    game.user.isGM = false;
    expect(sceneControls()).toBe(null);
  });

  it("belongs to the module's layer and has its tools, the Pins tool first", () => {
    const group = sceneControls();
    expect(group).toMatchObject({ name: LAYER, layer: LAYER, activeTool: "pins", title: "OMC.Title" });
    expect(Object.keys(group.tools)).toEqual(["pins", "visibility", "typeFilter", "sceneMap", "newMap"]);
    expect(group.tools.sceneMap.button).toBe(true);
    expect(group.tools.newMap.button).toBe(true);
  });

  it("offers the window of the scene's map only on a map scene, and opens it for that scene", () => {
    canvas.scene = { flags: {} };
    expect(sceneControls().tools.sceneMap.visible).toBe(false);
    canvas.scene = mapScene();
    const tool = sceneControls().tools.sceneMap;
    expect(tool.visible).toBe(true);
    tool.onChange();
    expect(MapDialog.open).toHaveBeenCalledWith({ scene: canvas.scene });
  });

  it("opens the window of the pin types, whose button has a dot while some are filtered out", async () => {
    expect(sceneControls().tools.typeFilter).toMatchObject({ button: true, pip: false, icon: "fa-solid fa-filter" });
    sceneControls().tools.typeFilter.onChange();
    expect(openTypeFilter).toHaveBeenCalled();
    await setHiddenTypes(["port"]);
    expect(sceneControls().tools.typeFilter).toMatchObject({ pip: true, icon: "fa-solid fa-filter" });
  });

  it("on v13, which draws no dot on a tool, gives the filter's button another icon while some are filtered out", async () => {
    game.release.generation = 13;
    expect(sceneControls().tools.typeFilter.icon).toBe("fa-solid fa-filter");
    await setHiddenTypes(["port"]);
    expect(sceneControls().tools.typeFilter.icon).toBe("fa-solid fa-filter-circle-xmark");
  });

  it("opens the map window for a new scene", () => {
    MapDialog.open.mockClear();
    sceneControls().tools.newMap.onChange();
    expect(MapDialog.open).toHaveBeenCalledWith();
  });

  it("activates the layer when chosen", () => {
    canvas[LAYER] = { activate: vi.fn() };
    sceneControls().onChange({}, true);
    expect(canvas[LAYER].activate).toHaveBeenCalled();
  });

  it("is what the layer gives Foundry", () => {
    expect(defineLayer().prepareSceneControls()).toEqual(
      expect.objectContaining({ name: LAYER, tools: expect.any(Object) })
    );
  });
});

describe("registerPinLayer", () => {
  const hook = name => Hooks.on.mock.calls.findLast(([n]) => n === name)[1];

  beforeEach(() => {
    canvas[LAYER] = { drawPins: vi.fn(), fitToZoom: vi.fn(), refreshInteractivity: vi.fn() };
    canvas.scene = mapScene();
  });

  it("puts the layer with the canvas's interface layers", () => {
    expect(CONFIG.Canvas.layers[LAYER]).toEqual({ layerClass: defineLayer(), group: "interface" });
  });

  it("has the pin size setting, 24 pixels by default", () => {
    expect(game.settings.get(MODULE_ID, "pinScreenSize")).toBe(24);
  });

  it("offers «Show hidden pins on every layer» in the settings to GMs only, on at first", () => {
    expect(game.settings.get(MODULE_ID, "showHiddenPins")).toBe(true);
    expect(game.settings.settings.get(`${MODULE_ID}.showHiddenPins`).config).toBe(true);
    installFoundry({ isGM: false });
    registerPinLayer();
    expect(game.settings.settings.get(`${MODULE_ID}.showHiddenPins`).config).toBe(false);
  });

  it("draws the pins again when the sets change, for every user, and for no other setting", () => {
    hook("updateSetting")({ key: `${MODULE_ID}.lastView` });
    expect(canvas[LAYER].drawPins).not.toHaveBeenCalled();
    hook("updateSetting")({ key: `${MODULE_ID}.pinSets` });
    hook("createSetting")({ key: `${MODULE_ID}.pinSets` });
    expect(canvas[LAYER].drawPins).toHaveBeenCalledTimes(2);
  });

  it("draws the pins again when the scene on the canvas gets a new map or a new set", () => {
    hook("updateScene")({ id: "other" }, { flags: { [MODULE_ID]: {} } });
    hook("updateScene")({ id: "map" }, { name: "Renamed" });
    expect(canvas[LAYER].drawPins).not.toHaveBeenCalled();
    hook("updateScene")({ id: "map" }, { flags: { [MODULE_ID]: { bounds: BOUNDS } } });
    expect(canvas[LAYER].drawPins).toHaveBeenCalled();
  });

  it("shows the types chosen and lights the dot of the filter's button when the canvas's filter changes", () => {
    canvas[LAYER].refreshPins = vi.fn();
    const tool = { pip: false };
    globalThis.ui.controls = { controls: { [LAYER]: { tools: { typeFilter: tool } } }, render: vi.fn() };
    hook(FILTER_HOOK)("window", new Set(["port"]));
    expect(canvas[LAYER].refreshPins).not.toHaveBeenCalled();
    expect(tool.pip).toBe(false);
    hook(FILTER_HOOK)("canvas", new Set(["port"]));
    expect(canvas[LAYER].refreshPins).toHaveBeenCalled();
    expect(tool.pip).toBe(true);
    expect(tool.icon).toBe("fa-solid fa-filter");
    expect(ui.controls.render).toHaveBeenCalled();
  });

  it("on v13, changes the icon of the filter's button instead, and back when the filter is off", () => {
    game.release.generation = 13;
    canvas[LAYER].refreshPins = vi.fn();
    const tool = { pip: false, icon: "fa-solid fa-filter" };
    globalThis.ui.controls = { controls: { [LAYER]: { tools: { typeFilter: tool } } }, render: vi.fn() };
    hook(FILTER_HOOK)("canvas", new Set(["port"]));
    expect(tool.icon).toBe("fa-solid fa-filter-circle-xmark");
    hook(FILTER_HOOK)("canvas", new Set());
    expect(tool.icon).toBe("fa-solid fa-filter");
    expect(ui.controls.render).toHaveBeenCalledTimes(2);
  });

  it("fits the pins to the zoom as the canvas pans", () => {
    hook("canvasPan")();
    expect(canvas[LAYER].fitToZoom).toHaveBeenCalled();
  });

  it("lets the pins answer the mouse or not when the canvas is ready and as the layer or the tool changes", () => {
    for (const name of ["canvasReady", "activateCanvasLayer", "activateSceneControls", "renderSceneControls"]) {
      canvas[LAYER].refreshInteractivity.mockClear();
      hook(name)();
      expect(canvas[LAYER].refreshInteractivity).toHaveBeenCalled();
    }
  });
});

describe("pinScale", () => {
  it("leaves a pin alone while it is smaller on screen than the cap", () => {
    expect(pinScale(40, 0.5, 24)).toBe(1);
    expect(pinScale(40, 0.6, 24)).toBe(1);
  });

  it("shrinks a pin past the cap so it keeps the cap's size on screen", () => {
    expect(pinScale(40, 1, 24)).toBeCloseTo(0.6);
    expect(40 * 3 * pinScale(40, 3, 24)).toBeCloseTo(24);
  });

  it("lets pins grow with the map with a cap of 0, and ignores nonsense", () => {
    expect(pinScale(40, 3, 0)).toBe(1);
    expect(pinScale(40, 0, 24)).toBe(1);
    expect(pinScale(0, 1, 24)).toBe(1);
    expect(pinScale(40, Number.NaN, 24)).toBe(1);
  });
});

describe("removeOldPinNotes", () => {
  it("removes the pin notes of earlier versions and leaves the other notes alone", async () => {
    const scene = {
      notes: [
        { id: "n1", flags: { [MODULE_ID]: { pinId: "plaza", setId: "caracas" } } },
        { id: "mine", flags: {} }
      ],
      deleteEmbeddedDocuments: vi.fn(async () => {})
    };
    const clean = { notes: [{ id: "x", flags: {} }], deleteEmbeddedDocuments: vi.fn() };
    game.scenes = [scene, clean];
    expect(await removeOldPinNotes()).toBe(1);
    expect(scene.deleteEmbeddedDocuments).toHaveBeenCalledWith("Note", ["n1"]);
    expect(clean.deleteEmbeddedDocuments).not.toHaveBeenCalled();
  });
});
