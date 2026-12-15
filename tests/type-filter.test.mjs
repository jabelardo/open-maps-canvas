import { beforeEach, describe, expect, it } from "vitest";
import { PIN_TYPES } from "../scripts/constants.mjs";
import {
  clickType,
  FILTER_HOOK,
  filterOn,
  hiddenTypes,
  onTypeClick,
  registerTypeFilter,
  setHiddenTypes,
  typeButtonsHtml,
  typeShown
} from "../scripts/type-filter.mjs";
import { MODULE_ID } from "./foundry.mjs";

const others = type => PIN_TYPES.filter(t => t !== type);

/** A click on a button of a row: what onTypeClick reads of it. */
function click(dataset, { shiftKey = false, disabled = false, where = "canvas" } = {}) {
  const button = { dataset, disabled };
  return onTypeClick({ shiftKey, target: { closest: () => button } }, where);
}

beforeEach(() => registerTypeFilter());

describe("clickType", () => {
  it("shows only that type, and every type when it was the only one shown", () => {
    expect(clickType(new Set(), "church")).toEqual(others("church"));
    expect(clickType(new Set(["port"]), "church")).toEqual(others("church"));
    expect(clickType(new Set(others("church")), "church")).toEqual([]);
  });

  it("with Shift adds a type to those shown, or takes it away", () => {
    expect(clickType(new Set(others("church")), "port", { add: true })).toEqual(
      others("church").filter(t => t !== "port")
    );
    expect(clickType(new Set(["port"]), "church", { add: true })).toEqual(["church", "port"]);
  });
});

describe("the filter", () => {
  it("shows every type at first", () => {
    expect(hiddenTypes().size).toBe(0);
    expect(filterOn()).toBe(false);
    expect(PIN_TYPES.every(type => typeShown(type))).toBe(true);
  });

  it("counts a type the module does not know as a place, as its icon does", () => {
    expect(typeShown("castle", new Set(["generic"]))).toBe(false);
    expect(typeShown("castle", new Set(["church"]))).toBe(true);
  });

  it("is kept on this computer only, one for the canvas and one for the map window, and says which changed", () => {
    for (const [where, key] of [
      ["canvas", "canvasHiddenTypes"],
      ["window", "windowHiddenTypes"]
    ]) {
      const config = game.settings.settings.get(`${MODULE_ID}.${key}`);
      expect(config).toMatchObject({ scope: "client", config: false, default: [] });
      config.onChange();
      expect(Hooks.callAll).toHaveBeenLastCalledWith(FILTER_HOOK, where, new Set());
    }
  });

  it("of the map window and of the canvas are apart", async () => {
    await setHiddenTypes(["church"], "window");
    expect([...hiddenTypes("window")]).toEqual(["church"]);
    expect(hiddenTypes("canvas").size).toBe(0);
    await click({ omcType: "port" }, { where: "canvas" });
    expect([...hiddenTypes("window")]).toEqual(["church"]);
    expect(hiddenTypes("canvas").has("port")).toBe(false);
  });
});

describe("the row of type buttons", () => {
  it("has a button for each type, lit while its pins are shown, and one to show them all", () => {
    const html = typeButtonsHtml(new Set(["church"]));
    expect(html.match(/data-omc-type="/g)).toHaveLength(PIN_TYPES.length);
    expect(html).toContain('class="omc-type omc-off" data-omc-type="church" aria-pressed="false"');
    expect(html).toContain('class="omc-type" data-omc-type="port" aria-pressed="true"');
    expect(html).not.toMatch(/data-omc-type-all\s+disabled/);
  });

  it("has nothing to show again while every type is shown", () => {
    expect(typeButtonsHtml(new Set())).toMatch(/data-omc-type-all\s+disabled/);
  });

  it("changes the filter on a click: only one type, another added with Shift, all of them", async () => {
    await click({ omcType: "church" });
    expect([...hiddenTypes()]).toEqual(others("church"));
    await click({ omcType: "port" }, { shiftKey: true });
    expect(hiddenTypes().has("church") || hiddenTypes().has("port")).toBe(false);
    expect(hiddenTypes().size).toBe(PIN_TYPES.length - 2);
    await click({});
    expect(hiddenTypes().size).toBe(0);
  });

  it("does nothing outside a button, or on a disabled one", () => {
    expect(onTypeClick({ target: { closest: () => null } })).toBe(null);
    expect(click({}, { disabled: true })).toBe(null);
  });
});
