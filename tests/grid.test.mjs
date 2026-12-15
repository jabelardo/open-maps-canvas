import { describe, expect, it } from "vitest";
import { metresPerPixel } from "../scripts/geo.mjs";
import {
  describeSquare,
  fitSquare,
  lengthUnit,
  MAX_SQUARE_PX,
  MIN_SQUARE_PX,
  parseSquare,
  rulerGrid,
  snapToSquares,
  squareFits,
  squareGrid,
  squareOf,
  squarePixels,
  systemSquare
} from "../scripts/grid.mjs";

const CENTRO = { west: -66.94, south: 10.49, east: -66.87, north: 10.52 };

describe("rulerGrid", () => {
  it("has no grid and measures 100 pixels in metres, or in kilometres past 1000", () => {
    const grid = rulerGrid(CENTRO, 1920);
    expect(grid).toMatchObject({ type: CONST.GRID_TYPES.GRIDLESS, size: 100, units: "m" });
    expect(grid.distance).toBeCloseTo(metresPerPixel(CENTRO, 1920) * 100, 0);
    const wide = { west: -67.4, south: 10.1, east: -66.2, north: 10.7 };
    expect(rulerGrid(wide, 1920).units).toBe("km");
  });

  it("measures the grid size a GM chose", () => {
    expect(rulerGrid(CENTRO, 1920, 50).distance).toBeCloseTo(rulerGrid(CENTRO, 1920).distance / 2, 1);
  });
});

describe("systemSquare", () => {
  it("takes the game system's square, in metres", () => {
    expect(systemSquare({ distance: 5, units: "ft" })).toEqual({ distance: 5, units: "ft", metres: 1.524 });
    expect(systemSquare({ distance: 1.5, units: "m" })).toEqual({ distance: 1.5, units: "m", metres: 1.5 });
    expect(systemSquare({ distance: 2, units: "Meters" }).metres).toBe(2);
    expect(systemSquare({ distance: 5, units: "ft." }).metres).toBeCloseTo(1.524);
  });

  it("makes squares of 1.5 m for a system that measures in no length", () => {
    expect(systemSquare({ distance: 1, units: "" })).toEqual({ distance: 1.5, units: "m", metres: 1.5 });
    expect(systemSquare({ distance: 1, units: "hexes" })).toEqual({ distance: 1.5, units: "m", metres: 1.5 });
    expect(systemSquare(undefined)).toEqual({ distance: 1.5, units: "m", metres: 1.5 });
  });

  it("asks the game system", () => {
    game.system = { grid: { distance: 5, units: "ft" } };
    expect(systemSquare().units).toBe("ft");
  });
});

describe("the world's square", () => {
  it("reads a square as a GM writes it", () => {
    expect(parseSquare("2 m")).toEqual({ distance: 2, units: "m", metres: 2 });
    expect(parseSquare("2m")).toEqual({ distance: 2, units: "m", metres: 2 });
    expect(parseSquare(" 1,5 metros ")).toEqual({ distance: 1.5, units: "m", metres: 1.5 });
    expect(parseSquare("5 ft")).toEqual({ distance: 5, units: "ft", metres: 1.524 });
    expect(parseSquare("5 Feet")).toMatchObject({ units: "ft" });
    expect(parseSquare("10 pies")).toMatchObject({ distance: 10, units: "ft" });
    expect(parseSquare("1 yd")).toMatchObject({ units: "yd", metres: 0.9144 });
  });

  it("understands no square without a length", () => {
    expect(parseSquare("")).toBeNull();
    expect(parseSquare("2")).toBeNull();
    expect(parseSquare("2 squares")).toBeNull();
    expect(parseSquare("0 m")).toBeNull();
    expect(parseSquare(undefined)).toBeNull();
    expect(lengthUnit("Metres")).toBe("m");
    expect(lengthUnit("hexes")).toBeNull();
  });

  it("is read as the map window and a scene's view keep it, as text or {distance, units}", () => {
    expect(squareOf("2 m")).toEqual({ distance: 2, units: "m", metres: 2 });
    expect(squareOf({ distance: 5, units: "ft" })).toEqual({ distance: 5, units: "ft", metres: 1.524 });
    expect(squareOf({ distance: 1.5, units: "metres" })).toEqual({ distance: 1.5, units: "m", metres: 1.5 });
    expect(squareOf(null)).toBeNull();
    expect(squareOf("")).toBeNull();
    expect(squareOf("two metres")).toBeNull();
    expect(squareOf({ distance: 2, units: "hexes" })).toBeNull();
    expect(describeSquare({ distance: 2, units: "m" })).toBe("2 m");
    expect(describeSquare(squareOf("1,5 metros"))).toBe("1.5 m");
  });
});

describe("squares", () => {
  it("measures a square in the scene's pixels", () => {
    const px = squarePixels(CENTRO, 3840, 1.5);
    expect(px).toBeCloseTo(1.5 / metresPerPixel(CENTRO, 3840), 6);
    expect(squarePixels(CENTRO, 1920, 1.5)).toBeCloseTo(px / 2, 6);
  });

  it("zooms to a whole number of pixels, no smaller than tokens can be placed on", () => {
    expect(snapToSquares(19, 64.4)).toEqual({ zoom: 19 + Math.log2(64 / 64.4), size: 64 });
    expect(snapToSquares(19, 99.6).size).toBe(100);
    expect(snapToSquares(19, 10).size).toBe(MIN_SQUARE_PX);
    expect(snapToSquares(19, 900)).toEqual({ zoom: 19 + Math.log2(MAX_SQUARE_PX / 900), size: MAX_SQUARE_PX });
  });

  it("knows the squares tokens can be placed on, and the nearest of them", () => {
    expect(squareFits(MIN_SQUARE_PX)).toBe(true);
    expect(squareFits(MIN_SQUARE_PX - 0.4)).toBe(true);
    expect(squareFits(MIN_SQUARE_PX - 1)).toBe(false);
    expect(squareFits(MAX_SQUARE_PX + 1)).toBe(false);
    expect(fitSquare(12)).toBe(MIN_SQUARE_PX);
    expect(fitSquare(77)).toBe(77);
    expect(fitSquare(1200)).toBe(MAX_SQUARE_PX);
  });

  it("gives the scene squares of the square chosen, or of the system's", () => {
    expect(squareGrid(64, squareOf("2 m"))).toEqual({
      type: CONST.GRID_TYPES.SQUARE,
      size: 64,
      distance: 2,
      units: "m"
    });
    game.system = { grid: { distance: 5, units: "ft" } };
    expect(squareGrid(64)).toEqual({ type: CONST.GRID_TYPES.SQUARE, size: 64, distance: 5, units: "ft" });
  });
});
