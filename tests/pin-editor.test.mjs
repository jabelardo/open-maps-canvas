import { beforeEach, describe, expect, it } from "vitest";
import { editPin } from "../scripts/pin-editor.mjs";
import { getSet, registerPinSetSetting, saveSet } from "../scripts/pin-sets.mjs";
import { pin } from "./foundry.mjs";

const wait = () => foundry.applications.api.DialogV2.wait;
const form = () => wait().mock.calls[0][0];

/** The values in the form, as the GM leaves them. */
function fields(values) {
  const elements = {};
  for (const [name, value] of Object.entries(values)) {
    elements[name] = typeof value === "boolean" ? { checked: value } : { value };
  }
  return { form: { elements } };
}

const FORM = {
  label: "La plaza Bolívar",
  type: "town",
  lat: "10.506",
  lng: "-66.9146",
  visible: false,
  note: "",
  secret: "",
  sceneUuid: "",
  journalUuid: ""
};

/** The GM presses a button of the form. */
function press(action, values = {}) {
  wait().mockImplementation(async config => {
    const button = config.buttons.find(b => b.action === action);
    return button.callback(null, fields({ ...FORM, ...values }));
  });
}

beforeEach(async () => {
  registerPinSetSetting();
  game.scenes = {
    contents: [
      { uuid: "Scene.b", name: "Bellas Artes" },
      { uuid: "Scene.a", name: "Altamira" }
    ]
  };
  game.journal = { contents: [{ uuid: "JournalEntry.j", name: "Caracas" }] };
  await saveSet({
    id: "caracas",
    name: "Caracas",
    region: null,
    pins: [
      pin("plaza", 10.506, -66.9146, {
        label: "La plaza",
        type: "town",
        note: "El centro.",
        secret: "Aquí hay algo.",
        sceneUuid: "Scene.a",
        nameDisplay: "always"
      }),
      pin("other", 10.5, -66.9)
    ]
  });
});

describe("the pin form", () => {
  it("shows the pin as it is, secret included, for the GM", async () => {
    await editPin("caracas", "plaza");
    const { content, window } = form();
    expect(window.title).toBe('OMC.Pin.EditTitle {"name":"La plaza"}');
    expect(content).toContain('value="La plaza"');
    expect(content).toContain("Aquí hay algo.");
    expect(content).toMatch(/<option value="Scene.a" selected>Altamira<\/option>/);
    expect(content).toMatch(/<option value="town" selected>/);
  });

  it("lists the scenes by name", async () => {
    await editPin("caracas", "plaza");
    const { content } = form();
    expect(content.indexOf("Altamira")).toBeLessThan(content.indexOf("Bellas Artes"));
  });

  it("saves the changes and keeps the fields the form does not show", async () => {
    press("save", { label: "La plaza Bolívar", visible: true, sceneUuid: "Scene.b" });
    const saved = await editPin("caracas", "plaza");
    expect(saved).toMatchObject({ label: "La plaza Bolívar", visible: true, sceneUuid: "Scene.b", lat: 10.506 });
    expect(getSet("caracas").pins.find(p => p.id === "plaza")).toMatchObject({
      label: "La plaza Bolívar",
      nameDisplay: "always"
    });
    expect(getSet("caracas").pins).toHaveLength(2);
  });

  it("makes a new pin where it was asked for", async () => {
    press("save", { label: "Nuevo", lat: "10.4", lng: "-66.8" });
    const saved = await editPin("caracas", null, { lat: 10.4, lng: -66.8 });
    expect(form().window.title).toBe("OMC.Pin.NewTitle");
    expect(form().buttons.map(b => b.action)).not.toContain("delete");
    expect(saved).toMatchObject({ label: "Nuevo", lat: 10.4, lng: -66.8 });
    expect(getSet("caracas").pins).toHaveLength(3);
  });

  it("deletes the pin", async () => {
    press("delete");
    expect(await editPin("caracas", "plaza")).toBe("deleted");
    expect(getSet("caracas").pins.map(p => p.id)).toEqual(["other"]);
  });

  it("changes nothing when cancelled or closed", async () => {
    press("cancel");
    expect(await editPin("caracas", "plaza")).toBeNull();
    wait().mockResolvedValue(null);
    expect(await editPin("caracas", "plaza")).toBeNull();
    expect(getSet("caracas").pins.find(p => p.id === "plaza").label).toBe("La plaza");
  });

  it("refuses coordinates that are not on the globe", async () => {
    press("save", { lat: "" });
    expect(await editPin("caracas", "plaza")).toBeNull();
    expect(ui.notifications.error).toHaveBeenCalledWith("OMC.Pin.BadCoords");
    expect(getSet("caracas").pins.find(p => p.id === "plaza").lat).toBe(10.506);
  });

  it("opens nothing for a set or a pin that is not there", async () => {
    expect(await editPin("nope", "plaza")).toBeNull();
    expect(await editPin("caracas", "nope")).toBeNull();
    expect(await editPin("caracas", null)).toBeNull();
    expect(wait()).not.toHaveBeenCalled();
  });
});
