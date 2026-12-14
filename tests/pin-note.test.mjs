import { beforeEach, describe, expect, it, vi } from "vitest";
import { project } from "../scripts/geo.mjs";
import { fitPinsToZoom, pinScale, registerPinNote, toggleSelectedPinsVisible } from "../scripts/pin-note.mjs";
import { getSet, registerPinSetSetting, saveSet } from "../scripts/pin-sets.mjs";
import { MODULE_ID, pin } from "./foundry.mjs";

/** The core Note placeable, as far as the module's subclass leans on it. */
class CoreNote {
  constructor(document) {
    this.document = document;
    this.isPreview = false;
    this.hasPreview = false;
    this.controlled = false;
    this.isFilteredOut = false;
    this.controlIcon = { alpha: 1 };
    this.coreClicked = false;
    // On the Journal Notes layer unless a test says otherwise
    this.layer = { active: true };
    this.scale = {
      x: 1,
      set(x) {
        this.x = x;
      }
    };
    this._updateQuadtree = vi.fn();
  }

  get bounds() {
    const { x, y, iconSize } = this.document;
    return new PIXI.Rectangle(x - iconSize / 2, y - iconSize / 2, iconSize, iconSize);
  }

  async _draw() {
    this.controlIcon = this._drawControlIcon();
  }

  _drawControlIcon() {
    return { core: true, alpha: 1, border: { tint: 0 } };
  }

  _applyRenderFlags() {}

  get isVisible() {
    return "core";
  }

  _canView() {
    return "core";
  }

  _canControl() {
    return "core";
  }

  _onClickLeft() {
    this.coreLeftClicked = true;
  }

  _onClickLeft2() {
    this.coreClicked = true;
  }

  _refreshState() {}
}

let PinNote;
const scene = { view: vi.fn(), activate: vi.fn(), name: "La plaza (escena)" };
const journal = { documentName: "JournalEntry", sheet: { render: vi.fn() }, testUserPermission: () => true };

const MAP_SCENE = { flags: { [MODULE_ID]: { bounds: { west: 0, south: 0, east: 1, north: 1 } } } };

function note(pinId, { visible = false, setId = "caracas", entry = null, parent = MAP_SCENE, onLayer = true } = {}) {
  const flags = pinId ? { [MODULE_ID]: { pinId, setId, visible, note: visible ? "El centro." : "" } } : {};
  const n = new PinNote({
    flags,
    label: pinId ?? "A note",
    entry,
    page: null,
    parent,
    x: 500,
    y: 300,
    iconSize: 40,
    texture: { src: "modules/open-maps-canvas/assets/pins/town.svg" }
  });
  n.layer.active = onLayer;
  return n;
}

const doubleClick = (n, keys = {}) => n._onClickLeft2({ data: { originalEvent: keys } });
const DialogV2 = () => foundry.applications.api.DialogV2;

beforeEach(async () => {
  CONFIG.Note.objectClass = CoreNote;
  registerPinNote();
  PinNote = CONFIG.Note.objectClass;
  registerPinSetSetting();
  scene.view.mockClear();
  scene.activate.mockClear();
  journal.sheet.render.mockClear();
  fromUuid.mockImplementation(async uuid => ({ "Scene.plaza": scene, "JournalEntry.j": journal })[uuid] ?? null);
  await saveSet({
    id: "caracas",
    name: "Caracas",
    region: null,
    pins: [
      pin("plaza", 10.5, -66.9, {
        note: "El centro.",
        secret: "Aquí hay algo.",
        sceneUuid: "Scene.plaza",
        visible: true
      }),
      pin("journal-only", 10.5, -66.9, { journalUuid: "JournalEntry.j" }),
      pin("bare", 10.5, -66.9),
      pin("other", 10.5, -66.9)
    ]
  });
});

describe("registerPinNote", () => {
  it("puts its class in place of the core one", () => {
    expect(PinNote.prototype).toBeInstanceOf(CoreNote);
  });
});

describe("who sees a pin", () => {
  it("the GM sees every pin on the Journal Notes layer", () => {
    expect(note("bare").isVisible).toBe(true);
    expect(note("plaza", { visible: true }).isVisible).toBe(true);
  });

  it("a player sees only the pins shown to them", () => {
    game.user.isGM = false;
    expect(note("bare").isVisible).toBe(false);
    expect(note("plaza", { visible: true }).isVisible).toBe(true);
  });

  it("a filter hides even a shown pin", () => {
    game.user.isGM = false;
    const n = note("plaza", { visible: true });
    n.isFilteredOut = true;
    expect(n.isVisible).toBe(false);
  });

  it("notes that are not pins keep the core rules", () => {
    game.user.isGM = false;
    expect(note(null).isVisible).toBe("core");
    expect(note(null)._canView()).toBe("core");
  });

  describe("away from the Journal Notes layer, with Toggle Notes Display off", () => {
    beforeEach(() => {
      game.settings.register("core", "notesDisplayToggle", { default: false });
    });

    it("the GM still sees the pins shown to the players, but not the hidden ones", () => {
      expect(note("plaza", { visible: true, onLayer: false }).isVisible).toBe(true);
      expect(note("bare", { onLayer: false }).isVisible).toBe(false);
    });

    it("a player still sees the pins shown to them", () => {
      game.user.isGM = false;
      expect(note("plaza", { visible: true, onLayer: false }).isVisible).toBe(true);
      expect(note("bare", { onLayer: false }).isVisible).toBe(false);
    });

    it("other notes on a map scene are hidden, as Foundry would hide them", () => {
      expect(note(null, { onLayer: false }).isVisible).toBe(false);
    });

    it("other notes on other scenes are left to Foundry", () => {
      expect(note(null, { onLayer: false, parent: { flags: {} } }).isVisible).toBe("core");
    });
  });

  describe("away from the Journal Notes layer, with Toggle Notes Display on (v14's default)", () => {
    beforeEach(() => {
      game.settings.register("core", "notesDisplayToggle", { default: true });
    });

    it("a GM or an assistant GM sees the shown and the hidden pins", () => {
      // Foundry's isGM is true for assistant GMs too
      expect(note("plaza", { visible: true, onLayer: false }).isVisible).toBe(true);
      expect(note("bare", { onLayer: false }).isVisible).toBe(true);
    });

    it("other notes follow Foundry's rule and stay on view", () => {
      expect(note(null, { onLayer: false }).isVisible).toBe("core");
    });

    it("a player sees only the shown pins", () => {
      game.user.isGM = false;
      expect(note("bare", { onLayer: false }).isVisible).toBe(false);
      expect(note("bare", { onLayer: true }).isVisible).toBe(false);
      expect(note("plaza", { visible: true, onLayer: false }).isVisible).toBe(true);
    });
  });

  it("the GM sees hidden pins fainter", () => {
    const hidden = note("bare");
    const shown = note("plaza", { visible: true });
    hidden._refreshState();
    shown._refreshState();
    expect(hidden.controlIcon.alpha).toBe(0.45);
    expect(shown.controlIcon.alpha).toBe(1);
  });
});

describe("a double click by the GM", () => {
  it("views the pin's scene", async () => {
    doubleClick(note("plaza", { visible: true }));
    await vi.waitFor(() => expect(scene.view).toHaveBeenCalled());
    expect(scene.activate).not.toHaveBeenCalled();
  });

  it("activates it with Shift", async () => {
    doubleClick(note("plaza", { visible: true }), { shiftKey: true });
    await vi.waitFor(() => expect(scene.activate).toHaveBeenCalled());
    expect(scene.view).not.toHaveBeenCalled();
  });

  it("opens the card with Alt, secret and scene buttons included", async () => {
    doubleClick(note("plaza", { visible: true }), { altKey: true });
    await vi.waitFor(() => expect(DialogV2().wait).toHaveBeenCalled());
    const { content, buttons } = DialogV2().wait.mock.calls[0][0];
    expect(content).toContain("Aquí hay algo.");
    expect(buttons.map(b => b.action)).toEqual(expect.arrayContaining(["view", "activate"]));
    expect(scene.view).not.toHaveBeenCalled();
  });

  it("opens the journal of a pin without a scene", async () => {
    doubleClick(note("journal-only"));
    await vi.waitFor(() => expect(journal.sheet.render).toHaveBeenCalled());
  });

  it("opens the card of a pin with no link", async () => {
    doubleClick(note("bare"));
    await vi.waitFor(() => expect(DialogV2().wait).toHaveBeenCalled());
  });

  it("leaves notes that are not pins to the core", () => {
    const n = note(null);
    doubleClick(n);
    expect(n.coreClicked).toBe(true);
  });
});

describe("a double click by a player", () => {
  beforeEach(() => {
    game.user.isGM = false;
  });

  it("never takes them to the pin's scene, and shows them only the name and the note", async () => {
    doubleClick(note("plaza", { visible: true }));
    await vi.waitFor(() => expect(DialogV2().wait).toHaveBeenCalled());
    expect(scene.view).not.toHaveBeenCalled();
    expect(scene.activate).not.toHaveBeenCalled();
    const { content, buttons, window } = DialogV2().wait.mock.calls[0][0];
    expect(window.title).toBe("plaza");
    expect(content).toContain("El centro.");
    expect(content).not.toContain("Aquí hay algo.");
    expect(content).not.toContain(scene.name);
    expect(buttons.map(b => b.action)).toEqual(["close"]);
  });

  it("opens the note's journal when they may read it", async () => {
    doubleClick(note("plaza", { visible: true, entry: journal }));
    await vi.waitFor(() => expect(journal.sheet.render).toHaveBeenCalled());
    expect(scene.view).not.toHaveBeenCalled();
  });

  it("may open any pin they can see, even without a journal", () => {
    expect(note("plaza", { visible: true })._canView(game.user)).toBe(true);
  });
});

describe("toggleSelectedPinsVisible", () => {
  const visible = id => getSet("caracas").pins.find(p => p.id === id).visible;

  it("turns over each selected pin on its own: a shown one is hidden and a hidden one shown", async () => {
    // plaza is shown, bare is hidden
    canvas.notes.controlled = [note("plaza", { visible: true }), note("bare")];
    await toggleSelectedPinsVisible();
    expect(visible("plaza")).toBe(false);
    expect(visible("bare")).toBe(true);
    expect(ui.notifications.info).toHaveBeenCalledWith('OMC.Visibility.Toggled {"shown":1,"hidden":1}');
  });

  it("shows hidden pins and leaves the others alone", async () => {
    canvas.notes.controlled = [note("bare"), note("other"), note(null)];
    await toggleSelectedPinsVisible();
    expect(visible("bare")).toBe(true);
    expect(visible("other")).toBe(true);
    expect(visible("journal-only")).toBe(false);
    expect(visible("plaza")).toBe(true);
  });

  it("gives back the first state when used twice", async () => {
    canvas.notes.controlled = [note("plaza", { visible: true }), note("bare")];
    await toggleSelectedPinsVisible();
    await toggleSelectedPinsVisible();
    expect([visible("plaza"), visible("bare")]).toEqual([true, false]);
  });

  it("works across several sets", async () => {
    await saveSet({ id: "valle", name: "Valle", region: null, pins: [pin("x", 1, 1)] });
    canvas.notes.controlled = [note("plaza", { visible: true }), note("x", { setId: "valle" })];
    await toggleSelectedPinsVisible();
    expect(visible("plaza")).toBe(false);
    expect(getSet("valle").pins[0].visible).toBe(true);
  });

  it("asks for a selection first", async () => {
    canvas.notes.controlled = [note(null)];
    await toggleSelectedPinsVisible();
    expect(ui.notifications.warn).toHaveBeenCalled();
  });

  it("is left to the GM", async () => {
    game.user.isGM = false;
    canvas.notes.controlled = [note("bare")];
    await toggleSelectedPinsVisible();
    expect(visible("bare")).toBe(false);
  });
});

describe("dragging a pin on its scene", () => {
  const BOUNDS = { west: -67.0, south: 10.4, east: -66.8, north: 10.55 };
  const mapScene = {
    width: 1920,
    height: 1080,
    dimensions: { sceneX: 100, sceneY: 50 },
    flags: { [MODULE_ID]: { bounds: BOUNDS } }
  };
  const dragHook = () => Hooks.on.mock.calls.filter(([name]) => name === "updateNote")[1][1];

  function moved(x, y) {
    return { x, y, parent: mapScene, flags: { [MODULE_ID]: { pinId: "bare", setId: "caracas" } } };
  }

  it("moves the pin on the map too", async () => {
    const target = project(BOUNDS, 1920, 1080, 10.45, -66.95);
    dragHook()(moved(Math.round(target.x) + 100, Math.round(target.y) + 50), { x: 1 }, {}, "gm-user");
    await vi.waitFor(() => expect(getSet("caracas").pins.find(p => p.id === "bare").lat).toBeCloseTo(10.45, 3));
    expect(getSet("caracas").pins.find(p => p.id === "bare").lng).toBeCloseTo(-66.95, 3);
  });

  it("ignores the module's own updates and other users' changes", () => {
    game.settings.set.mockClear();
    dragHook()(moved(500, 500), { x: 1 }, { [MODULE_ID]: { sync: true } }, "gm-user");
    dragHook()(moved(500, 500), { x: 1 }, {}, "someone-else");
    dragHook()(moved(500, 500), { text: "renamed" }, {}, "gm-user");
    expect(game.settings.set).not.toHaveBeenCalled();
  });
});

describe("a pin shown or hidden", () => {
  it("is drawn again at once", () => {
    const refreshHook = Hooks.on.mock.calls.filter(([name]) => name === "updateNote")[0][1];
    const object = { renderFlags: { set: vi.fn() } };
    refreshHook({ object }, { flags: { [MODULE_ID]: { visible: true } } });
    expect(object.renderFlags.set).toHaveBeenCalledWith({ refreshState: true });
  });
});

describe("keeping the notes layer on view on a map scene", () => {
  function layer() {
    return { objects: { visible: false }, interactiveChildren: false, setAllRenderFlags: vi.fn() };
  }
  const hook = name => Hooks.on.mock.calls.find(([n]) => n === name)[1];

  it("happens when the canvas is drawn and when the Journal Notes layer is left", () => {
    for (const name of ["canvasReady", "deactivateNotesLayer"]) {
      canvas.scene = MAP_SCENE;
      canvas.notes = layer();
      hook(name)();
      expect(canvas.notes.objects.visible).toBe(true);
      expect(canvas.notes.interactiveChildren).toBe(true);
      expect(canvas.notes.setAllRenderFlags).toHaveBeenCalledWith({ refreshVisibility: true });
    }
  });

  it("happens when Toggle Notes Display changes, and for no other setting", () => {
    canvas.scene = MAP_SCENE;
    canvas.notes = layer();
    hook("clientSettingChanged")("core.someOtherSetting", true);
    expect(canvas.notes.objects.visible).toBe(false);
    hook("clientSettingChanged")("core.notesDisplayToggle", false);
    expect(canvas.notes.objects.visible).toBe(true);
  });

  it("leaves the layer to Foundry on other scenes", () => {
    canvas.scene = { flags: {} };
    canvas.notes = layer();
    hook("deactivateNotesLayer")();
    expect(canvas.notes.objects.visible).toBe(false);
    expect(canvas.notes.setAllRenderFlags).not.toHaveBeenCalled();
  });
});

describe("Ctrl + click (⌘ + click on a Mac) by the GM", () => {
  const pinForm = () => DialogV2().wait.mock.calls.find(([config]) => config.classes?.includes("omc-pin-form"));

  function click(n, keys) {
    const event = { ...keys, stopPropagation: vi.fn() };
    n._onClickLeft(event);
    return event;
  }

  beforeEach(() => {
    game.scenes = { contents: [] };
    game.journal = { contents: [] };
  });

  it("opens the pin form with Ctrl", async () => {
    const n = note("plaza", { visible: true });
    const event = click(n, { ctrlKey: true });
    await vi.waitFor(() => expect(pinForm()).toBeDefined());
    expect(pinForm()[0].content).toContain("Aquí hay algo.");
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(n.coreLeftClicked).toBeUndefined();
  });

  it("opens the pin form with ⌘", async () => {
    click(note("bare"), { metaKey: true });
    await vi.waitFor(() => expect(pinForm()).toBeDefined());
  });

  it("reads the keys from the browser event under PIXI's", async () => {
    click(note("bare"), { nativeEvent: { ctrlKey: true } });
    await vi.waitFor(() => expect(pinForm()).toBeDefined());
  });

  it("works away from the Journal Notes layer, where a plain click does not reach the pin", () => {
    const n = note("bare", { onLayer: false });
    expect(n._canControl(game.user, { ctrlKey: true })).toBe(true);
    expect(n._canControl(game.user, {})).toBe("core");
  });

  it("leaves a plain click to Foundry", () => {
    const n = note("bare");
    click(n, {});
    expect(n.coreLeftClicked).toBe(true);
    expect(DialogV2().wait).not.toHaveBeenCalled();
  });

  it("leaves notes that are not pins to Foundry", () => {
    const n = note(null);
    click(n, { ctrlKey: true });
    expect(n.coreLeftClicked).toBe(true);
    expect(n._canControl(game.user, { ctrlKey: true })).toBe("core");
  });

  it("does nothing for a player", () => {
    game.user.isGM = false;
    const n = note("plaza", { visible: true });
    click(n, { ctrlKey: true });
    expect(n.coreLeftClicked).toBe(true);
    expect(n._canControl(game.user, { ctrlKey: true })).toBe("core");
    expect(DialogV2().wait).not.toHaveBeenCalled();
  });

  it("does not also follow the pin to its scene on a Ctrl + double click", async () => {
    const n = note("plaza", { visible: true });
    doubleClick(n, { ctrlKey: true });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(scene.view).not.toHaveBeenCalled();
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

describe("the size of a pin on screen", () => {
  it("has a client setting, 24 pixels by default", () => {
    expect(game.settings.get(MODULE_ID, "pinScreenSize")).toBe(24);
  });

  it("is fitted when the pin is drawn", async () => {
    canvas.stage.scale.x = 2;
    const n = note("bare");
    await n._draw();
    expect(n.scale.x).toBeCloseTo(24 / 80);
  });

  it("goes for pins only", async () => {
    canvas.stage.scale.x = 2;
    const n = note(null);
    await n._draw();
    expect(n.scale.x).toBe(1);
  });

  it("follows the zoom of the canvas, and only when the zoom changes", () => {
    const pins = [note("bare"), note("plaza", { visible: true })];
    canvas.notes.placeables = pins;
    canvas.stage.scale.x = 3;
    Hooks.on.mock.calls.find(([name]) => name === "canvasPan")[1]();
    expect(pins.map(n => n.scale.x * 40 * 3)).toEqual([expect.closeTo(24), expect.closeTo(24)]);

    const fit = vi.spyOn(pins[0], "fitToZoom");
    fitPinsToZoom();
    expect(fit).not.toHaveBeenCalled();
    fitPinsToZoom({ force: true });
    expect(fit).toHaveBeenCalled();
  });

  it("gives the pin bounds of the size drawn, for selecting with a box", () => {
    const n = note("bare");
    n.fitToZoom(2, 24);
    expect(n._updateQuadtree).toHaveBeenCalled();
    expect(n.bounds).toEqual(new PIXI.Rectangle(494, 294, 12, 12));
    n.fitToZoom(0.5, 24);
    expect(n.bounds).toEqual(new PIXI.Rectangle(480, 280, 40, 40));
  });

  it("changes with the setting", () => {
    const n = note("bare");
    canvas.notes.placeables = [n];
    canvas.stage.scale.x = 2;
    game.settings.set(MODULE_ID, "pinScreenSize", 40);
    fitPinsToZoom({ force: true });
    expect(n.scale.x).toBeCloseTo(0.5);
    game.settings.set(MODULE_ID, "pinScreenSize", 0);
    fitPinsToZoom({ force: true });
    expect(n.scale.x).toBe(1);
  });
});

describe("the icon of a pin", () => {
  it("is a disc with the type's glyph in the middle", () => {
    const icon = note("bare")._drawControlIcon();
    expect(icon).toBeInstanceOf(foundry.canvas.containers.ControlIcon);
    expect(icon.texture).toContain("town.svg");
    icon._refresh();
    expect(icon.coreRefreshed).toBe(true);
    expect(icon.bg.calls).toContainEqual(["drawCircle", 20, 20, 20]);
    expect(icon.border.calls).toContainEqual(["drawCircle", 20, 20, 20]);
    expect(icon.hitArea).toEqual(new PIXI.Circle(20, 20, 20));
    expect(icon.icon.width).toBe(24);
    expect([icon.icon.position.x, icon.icon.position.y]).toEqual([8, 8]);
  });

  it("is Foundry's own for notes that are not pins", () => {
    expect(note(null)._drawControlIcon().core).toBe(true);
  });

  it("has a white ring, which Foundry's highlight still turns orange", async () => {
    const idle = note("bare");
    await idle._draw();
    idle._refreshState();
    expect(idle.controlIcon.border.tint).toBe(0xffffff);

    const hovered = note("bare");
    await hovered._draw();
    hovered.hover = true;
    hovered.controlIcon.border.tint = 0xff6400;
    hovered._refreshState();
    expect(hovered.controlIcon.border.tint).toBe(0xff6400);
  });
});
