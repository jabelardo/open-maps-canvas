import { describe, expect, it } from "vitest";
import { esc, iconPath, PIN_TYPES, SIZES } from "../scripts/constants.mjs";

describe("iconPath", () => {
  it("has an icon for every pin type", () => {
    for (const type of PIN_TYPES) expect(iconPath(type)).toBe(`modules/open-maps-canvas/assets/pins/${type}.svg`);
  });

  it("falls back to the generic icon", () => {
    expect(iconPath("castle")).toBe("modules/open-maps-canvas/assets/pins/generic.svg");
    expect(iconPath(undefined)).toBe("modules/open-maps-canvas/assets/pins/generic.svg");
  });
});

describe("esc", () => {
  it("escapes HTML", () => {
    expect(esc(`<b title="x">'&'</b>`)).toBe("&lt;b title=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/b&gt;");
  });

  it("turns null and undefined into an empty string", () => {
    expect(esc(null)).toBe("");
    expect(esc(undefined)).toBe("");
  });
});

describe("SIZES", () => {
  it("are all 16:9", () => {
    for (const [width, height] of Object.values(SIZES)) expect(width / height).toBeCloseTo(16 / 9, 10);
  });
});
