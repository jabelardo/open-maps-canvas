import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  doubleClickHint,
  hoverPin,
  leavePin,
  pinTooltipData,
  pinTooltipHtml,
  TOOLTIP_CLASS,
  tooltipDirection
} from "../scripts/pin-tooltip.mjs";
import { pin } from "./foundry.mjs";

const plaza = pin("plaza", 10.5, -66.9, {
  label: "La plaza Bolívar",
  type: "church",
  note: "El centro.\nDe noche, vacía.",
  secret: "Aquí hay algo.",
  visible: true
});

describe("what a double click does, as the card tells it", () => {
  it("takes the GM to the pin's scene first, then to its journal", () => {
    expect(doubleClickHint({ isGM: true, scene: {}, journal: {} })).toBe("Tooltip.OpenScene");
    expect(doubleClickHint({ isGM: true, journal: {} })).toBe("Tooltip.OpenJournal");
  });

  it("never takes a player to a scene", () => {
    expect(doubleClickHint({ isGM: false, scene: {} })).toBe("Tooltip.OpenCard");
    expect(doubleClickHint({ isGM: false, scene: {}, journal: {} })).toBe("Tooltip.OpenJournal");
  });
});

describe("pinTooltipData", () => {
  it("gives the GM the note, the secret, the scene and the journal", () => {
    const data = pinTooltipData(plaza, { isGM: true, scene: { name: "El Centro" }, journal: { name: "Plaza" } });
    expect(data).toMatchObject({
      icon: "modules/open-maps-canvas/assets/pins/church.svg",
      title: "La plaza Bolívar",
      subtitle: "OMC.Type.church",
      hidden: false,
      note: "El centro.\nDe noche, vacía.",
      secret: "Aquí hay algo.",
      scene: "El Centro",
      journal: "Plaza",
      hints: ["OMC.Tooltip.OpenScene", "OMC.Tooltip.Edit"]
    });
  });

  it("gives a player neither the secret nor the scene, nor the edit hint", () => {
    const data = pinTooltipData(plaza, { isGM: false, scene: { name: "El Centro" } });
    expect(data).toMatchObject({ secret: "", scene: "", journal: "", hints: ["OMC.Tooltip.OpenCard"] });
  });

  it("marks a hidden pin for the GM", () => {
    expect(pinTooltipData({ ...plaza, visible: false }, { isGM: true }).hidden).toBe(true);
  });

  it("names a journal page with its journal, and an unknown type as a place", () => {
    const page = { documentName: "JournalEntryPage", name: "La plaza", parent: { name: "Caracas" } };
    const data = pinTooltipData({ ...plaza, type: "castle" }, { journal: page });
    expect(data.journal).toBe("Caracas: La plaza");
    expect(data.subtitle).toBe("OMC.Type.generic");
  });
});

describe("pinTooltipHtml", () => {
  it("escapes every text and keeps the note's lines", () => {
    const html = pinTooltipHtml(pinTooltipData({ ...plaza, label: "<b>Plaza</b>", note: "a & b\nc" }, { isGM: true }));
    expect(html).toContain("&lt;b&gt;Plaza&lt;/b&gt;");
    expect(html).toContain("a &amp; b<br>c");
    expect(html).not.toContain("<b>Plaza</b>");
  });

  it("says so when nothing is known of the place", () => {
    expect(pinTooltipHtml(pinTooltipData({ ...plaza, note: "  " }))).toContain("OMC.Card.NoNote");
  });

  it("shows the secret and the hidden mark only when there is one", () => {
    const gm = pinTooltipHtml(pinTooltipData({ ...plaza, visible: false }, { isGM: true }));
    expect(gm).toContain("omc-secret");
    expect(gm).toContain("OMC.Tooltip.Hidden");
    const player = pinTooltipHtml(pinTooltipData(plaza));
    expect(player).not.toContain("omc-secret");
    expect(player).not.toContain("OMC.Tooltip.Hidden");
  });
});

describe("tooltipDirection", () => {
  const box = { x: 0, y: 600, width: 40, height: 60 };

  it("puts the card under the pin and its name when it fits down to the bottom of the screen", () => {
    expect(tooltipDirection(box, 200, 900)).toBe("DOWN");
    expect(tooltipDirection(box, 235, 900)).toBe("DOWN");
  });

  it("puts it above when it does not", () => {
    expect(tooltipDirection(box, 236, 900)).toBe("UP");
  });
});

describe("the card on screen", () => {
  const box = { x: 100, y: 200, width: 40, height: 60 };
  const target = { name: "a" };
  const other = { name: "b" };

  beforeEach(() => {
    vi.useFakeTimers();
    globalThis.document = {
      createElement: () => ({ style: {}, isConnected: false }),
      body: {
        append(element) {
          element.isConnected = true;
        }
      }
    };
    globalThis.innerHeight = 900;
    game.tooltip = {
      constructor: { TOOLTIP_ACTIVATION_MS: 500, TOOLTIP_MARGIN_PX: 5 },
      tooltip: { offsetHeight: 200 },
      element: null,
      activate: vi.fn(element => {
        game.tooltip.element = element;
      }),
      deactivate: vi.fn(() => {
        game.tooltip.element = null;
      })
    };
  });

  afterEach(() => {
    leavePin();
    vi.useRealTimers();
  });

  it("shows once the pointer has rested on the pin as long as Foundry waits, over the pin", async () => {
    hoverPin(target, { bounds: () => box, content: () => "<p>card</p>" });
    await vi.advanceTimersByTimeAsync(400);
    expect(game.tooltip.activate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(game.tooltip.activate).toHaveBeenCalledTimes(1);
    const [anchor, options] = game.tooltip.activate.mock.calls[0];
    expect(options).toEqual({ html: "<p>card</p>", cssClass: TOOLTIP_CLASS, direction: "DOWN" });
    expect(anchor.style).toMatchObject({ left: "100px", top: "200px", width: "40px", height: "60px" });
  });

  it("goes above a pin near the bottom of the screen", async () => {
    hoverPin(target, { bounds: () => ({ ...box, y: 700 }), content: () => "<p>card</p>" });
    await vi.advanceTimersByTimeAsync(500);
    expect(game.tooltip.activate.mock.calls.at(-1)[1].direction).toBe("UP");
  });

  it("never shows if the pointer leaves first", async () => {
    hoverPin(target, { bounds: () => box, content: () => "<p>card</p>" });
    leavePin(target);
    await vi.advanceTimersByTimeAsync(1000);
    expect(game.tooltip.activate).not.toHaveBeenCalled();
  });

  it("moves at once to the next pin while a card is on screen, and stays when another pin is left", async () => {
    hoverPin(target, { bounds: () => box, content: async () => "<p>a</p>" });
    await vi.advanceTimersByTimeAsync(500);
    hoverPin(other, { bounds: () => box, content: async () => "<p>b</p>" });
    await vi.advanceTimersByTimeAsync(0);
    expect(game.tooltip.activate.mock.calls.at(-1)[1].html).toBe("<p>b</p>");
    leavePin(target);
    expect(game.tooltip.deactivate).not.toHaveBeenCalled();
    leavePin(other);
    expect(game.tooltip.deactivate).toHaveBeenCalled();
  });

  it("leaves Foundry's other tooltips alone", async () => {
    game.tooltip.element = { some: "button" };
    leavePin();
    expect(game.tooltip.deactivate).not.toHaveBeenCalled();
  });

  it("shows nothing when the card could not be made", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    hoverPin(target, {
      bounds: () => box,
      content: async () => {
        throw new Error("gone");
      }
    });
    await vi.advanceTimersByTimeAsync(500);
    expect(game.tooltip.activate).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
  });
});
