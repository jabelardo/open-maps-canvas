import { beforeEach, describe, expect, it, vi } from "vitest";
import { project } from "../scripts/geo.mjs";
import { registerPinSetSetting, saveSet } from "../scripts/pin-sets.mjs";
import { pinPosition, syncScenePins, syncScenesOfSet } from "../scripts/scene-builder.mjs";
import { MODULE_ID, pin } from "./foundry.mjs";

const BOUNDS = { west: -67.0, south: 10.4, east: -66.8, north: 10.55 };

function makeScene({ id = "scene", setId = "caracas", bounds = BOUNDS, notes = [], offset = [0, 0] } = {}) {
  const calls = { create: [], update: [], delete: [], options: [] };
  return {
    id,
    calls,
    width: 1920,
    height: 1080,
    dimensions: { sceneX: offset[0], sceneY: offset[1] },
    flags: { [MODULE_ID]: { setId, bounds } },
    notes,
    createEmbeddedDocuments: vi.fn(async (_type, data, options) => {
      calls.create.push(...data);
      calls.options.push(options);
    }),
    updateEmbeddedDocuments: vi.fn(async (_type, data, options) => {
      calls.update.push(...data);
      calls.options.push(options);
    }),
    deleteEmbeddedDocuments: vi.fn(async (_type, ids, options) => {
      calls.delete.push(...ids);
      calls.options.push(options);
    })
  };
}

const pinNote = (id, pinId) => ({ id, flags: { [MODULE_ID]: { pinId, setId: "caracas" } } });

beforeEach(async () => {
  registerPinSetSetting();
  await saveSet({
    id: "caracas",
    name: "Caracas",
    region: null,
    pins: [
      pin("plaza", 10.506, -66.9146, {
        label: "La plaza Bolívar",
        type: "town",
        note: "El centro.",
        secret: "Aquí hay algo."
      }),
      pin("hidden", 10.5, -66.85, { note: "Players must not read this yet." }),
      pin("far", 10.6, -66.5)
    ]
  });
});

describe("pinPosition", () => {
  it("puts a pin where the map image shows it", () => {
    const scene = makeScene();
    const expected = project(BOUNDS, 1920, 1080, 10.506, -66.9146);
    expect(pinPosition(scene, 10.506, -66.9146)).toEqual({ x: Math.round(expected.x), y: Math.round(expected.y) });
  });

  it("counts the scene's padding", () => {
    const plain = pinPosition(makeScene(), 10.5, -66.9);
    const padded = pinPosition(makeScene({ offset: [200, 100] }), 10.5, -66.9);
    expect(padded).toEqual({ x: plain.x + 200, y: plain.y + 100 });
  });
});

describe("syncScenePins", () => {
  it("makes one note for each pin inside the scene", async () => {
    const scene = makeScene();
    await syncScenePins(scene);
    expect(scene.calls.create.map(n => n.flags[MODULE_ID].pinId).sort()).toEqual(["hidden", "plaza"]);
    expect(scene.calls.update).toEqual([]);
    expect(scene.calls.delete).toEqual([]);
  });

  it("writes the note from the pin", async () => {
    const scene = makeScene();
    await syncScenePins(scene);
    const note = scene.calls.create.find(n => n.flags[MODULE_ID].pinId === "plaza");
    expect(note).toMatchObject({
      ...pinPosition(scene, 10.506, -66.9146),
      text: "La plaza Bolívar",
      global: true,
      iconSize: 40,
      fontSize: 32,
      texture: { src: "modules/open-maps-canvas/assets/pins/town.svg" },
      entryId: null,
      pageId: null,
      flags: { [MODULE_ID]: { pinId: "plaza", setId: "caracas", visible: false } }
    });
  });

  it("never puts the secret on the scene, and the note only once the pin is shown", async () => {
    const scene = makeScene();
    await syncScenePins(scene);
    expect(JSON.stringify(scene.calls.create)).not.toContain("Aquí hay algo.");
    expect(JSON.stringify(scene.calls.create)).not.toContain("Players must not read this yet.");

    await saveSet({
      id: "caracas",
      name: "Caracas",
      region: null,
      pins: [pin("hidden", 10.5, -66.85, { visible: true, note: "Now they can." })]
    });
    const later = makeScene();
    await syncScenePins(later);
    expect(later.calls.create[0].flags[MODULE_ID]).toMatchObject({ visible: true, note: "Now they can." });
  });

  it("updates the notes it has, drops those of pins gone or repeated, and leaves hand-made notes alone", async () => {
    const scene = makeScene({
      notes: [
        pinNote("n1", "plaza"),
        pinNote("n2", "plaza"),
        pinNote("n3", "deleted-pin"),
        pinNote("n4", "far"),
        { id: "mine", flags: {} }
      ]
    });
    await syncScenePins(scene);
    expect(scene.calls.update.map(u => u._id)).toEqual(["n1"]);
    expect(scene.calls.delete.sort()).toEqual(["n2", "n3", "n4"]);
    expect(scene.calls.create.map(n => n.flags[MODULE_ID].pinId)).toEqual(["hidden"]);
  });

  it("gives pins the size of a new Foundry note, whatever the size of the scene", async () => {
    const small = makeScene();
    const large = { ...makeScene(), width: 3840, height: 2160 };
    large.calls = { create: [] };
    large.createEmbeddedDocuments = vi.fn(async (_t, data) => large.calls.create.push(...data));
    await syncScenePins(small);
    await syncScenePins(large);
    for (const n of [...small.calls.create, ...large.calls.create]) expect([n.iconSize, n.fontSize]).toEqual([40, 32]);
  });

  it("writes nothing for a note that is up to date", async () => {
    const first = makeScene();
    await syncScenePins(first);
    // The notes as Foundry would hold them after the first sync
    const notes = first.calls.create.map((data, i) => ({ id: `n${i}`, ...structuredClone(data) }));
    const again = makeScene({ notes });
    await syncScenePins(again);
    expect(again.updateEmbeddedDocuments).not.toHaveBeenCalled();

    // An older, larger pin is brought back to size
    notes[0].iconSize = 64;
    const resized = makeScene({ notes });
    await syncScenePins(resized);
    expect(resized.calls.update).toEqual([expect.objectContaining({ _id: "n0", iconSize: 40 })]);
  });

  it("marks its own changes, so moving the notes is not taken for a drag", async () => {
    const scene = makeScene({ notes: [pinNote("n1", "plaza"), pinNote("n3", "deleted-pin")] });
    await syncScenePins(scene);
    for (const options of scene.calls.options) expect(options).toEqual({ [MODULE_ID]: { sync: true } });
  });

  it("clears the pins of a scene whose set is gone", async () => {
    const scene = makeScene({ setId: "nope", notes: [pinNote("n1", "plaza"), { id: "mine", flags: {} }] });
    await syncScenePins(scene);
    expect(scene.calls.delete).toEqual(["n1"]);
    expect(scene.calls.create).toEqual([]);
  });

  it("links the note to the pin's journal page", async () => {
    class Page extends foundry.abstract.Document {
      documentName = "JournalEntryPage";
      id = "page1";
      parent = { id: "entry1" };
    }
    fromUuidSync.mockImplementation(uuid =>
      uuid === "JournalEntry.entry1.JournalEntryPage.page1" ? new Page() : null
    );
    await saveSet({
      id: "caracas",
      name: "Caracas",
      region: null,
      pins: [pin("plaza", 10.506, -66.9146, { journalUuid: "JournalEntry.entry1.JournalEntryPage.page1" })]
    });
    const scene = makeScene();
    await syncScenePins(scene);
    expect(scene.calls.create[0]).toMatchObject({ entryId: "entry1", pageId: "page1" });
  });

  it("does not link a journal from a compendium, which a note cannot hold", async () => {
    class Entry extends foundry.abstract.Document {
      documentName = "JournalEntry";
      id = "e";
      pack = "world.journals";
    }
    fromUuidSync.mockReturnValue(new Entry());
    await saveSet({
      id: "caracas",
      name: "C",
      region: null,
      pins: [pin("plaza", 10.5, -66.9, { journalUuid: "Compendium.x" })]
    });
    const scene = makeScene();
    await syncScenePins(scene);
    expect(scene.calls.create[0]).toMatchObject({ entryId: null, pageId: null });
  });

  it("is left to the GM", async () => {
    game.user.isGM = false;
    const scene = makeScene();
    await syncScenePins(scene);
    expect(scene.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it("leaves alone a scene this module did not make", async () => {
    const scene = makeScene();
    scene.flags = {};
    await syncScenePins(scene);
    expect(scene.createEmbeddedDocuments).not.toHaveBeenCalled();
  });
});

describe("syncScenesOfSet", () => {
  it("brings up to date the scenes of the set, and those whose set is gone, but no other", async () => {
    await saveSet({ id: "other", name: "Other", region: null, pins: [] });
    const ofSet = makeScene({ id: "a", setId: "caracas" });
    const orphan = makeScene({ id: "b", setId: "deleted", notes: [pinNote("n", "plaza")] });
    const otherSet = makeScene({ id: "c", setId: "other" });
    const plain = { id: "d", flags: {} };
    game.scenes = [ofSet, orphan, otherSet, plain];

    await syncScenesOfSet("caracas");
    expect(ofSet.createEmbeddedDocuments).toHaveBeenCalled();
    expect(orphan.deleteEmbeddedDocuments).toHaveBeenCalled();
    expect(otherSet.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it("brings up to date every map scene when given no set", async () => {
    await saveSet({ id: "other", name: "Other", region: null, pins: [pin("o", 10.5, -66.9)] });
    const a = makeScene({ id: "a", setId: "caracas" });
    const b = makeScene({ id: "b", setId: "other" });
    game.scenes = [a, b, { id: "plain", flags: {} }];
    await syncScenesOfSet(null);
    expect(a.createEmbeddedDocuments).toHaveBeenCalled();
    expect(b.createEmbeddedDocuments).toHaveBeenCalled();
  });
});
