import { describe, expect, it } from "vitest";
import { metresPerPixel, pageBounds } from "../scripts/geo.mjs";
import { squarePixels } from "../scripts/grid.mjs";
import {
  chosenSquare,
  creditInk,
  creditLine,
  gridChanges,
  scaleChanged,
  squaresFor,
  visionChanges
} from "../scripts/scene-builder.mjs";

const CENTRO = { west: -66.94, south: 10.49, east: -66.87, north: 10.52 };

describe("scaleChanged", () => {
  it("is false for the same map drawn again, in another style", () => {
    expect(scaleChanged(CENTRO, 3840, { ...CENTRO }, 3840)).toBe(false);
  });

  it("is true for a larger image of the same view, whose pixels each cover less ground", () => {
    expect(scaleChanged(CENTRO, 3840, CENTRO, 1920)).toBe(true);
  });

  it("is true when the view zooms in or out, or for a scene that had no edges", () => {
    const closer = { west: -66.92, south: 10.5, east: -66.89, north: 10.513 };
    expect(scaleChanged(CENTRO, 3840, closer, 3840)).toBe(true);
    expect(scaleChanged(null, 3840, CENTRO, 3840)).toBe(true);
  });
});

describe("visionChanges", () => {
  it("turns token vision on, with the scene lit, when the scene gets walls", () => {
    expect(visionChanges(false, true)).toEqual({ tokenVision: true, "environment.globalLight.enabled": true });
    expect(visionChanges(undefined, true)).toEqual({ tokenVision: true, "environment.globalLight.enabled": true });
  });

  it("turns token vision off when the scene loses its walls", () => {
    expect(visionChanges(true, false)).toEqual({ tokenVision: false });
  });

  it("leaves vision as the GM set it while the walls stay or stay away", () => {
    expect(visionChanges(true, true)).toEqual({});
    expect(visionChanges(false, false)).toEqual({});
    expect(visionChanges(undefined, false)).toEqual({});
  });
});

describe("chosenSquare", () => {
  it("reads the square a scene is asked for, as text or {distance, units}", () => {
    expect(chosenSquare("2 m")).toEqual({ distance: 2, units: "m", metres: 2 });
    expect(chosenSquare({ distance: 5, units: "ft" })).toEqual({ distance: 5, units: "ft", metres: 1.524 });
  });

  it("is none when none is asked for: the game system's is used", () => {
    expect(chosenSquare(undefined)).toBeNull();
    expect(chosenSquare(null)).toBeNull();
    expect(chosenSquare("")).toBeNull();
  });

  it("refuses a square not understood", () => {
    expect(() => chosenSquare("two metres")).toThrow("OMC.Grid.Bad");
    expect(() => chosenSquare({ distance: 2, units: "hexes" })).toThrow("OMC.Grid.Bad");
  });
});

describe("squaresFor", () => {
  const CENTRE = [-66.9146, 10.5061];

  it("is nothing for a scene with no grid", () => {
    expect(squaresFor("none", CENTRE, 20, 3840)).toBeNull();
  });

  it("draws the map a little closer or farther, so that a square is a whole number of pixels", () => {
    game.system = { grid: { distance: 5, units: "ft" } };
    const squares = squaresFor("square", CENTRE, 20, 3840);
    expect(Number.isInteger(squares.size)).toBe(true);
    expect(Math.abs(squares.zoom - 20)).toBeLessThan(0.05);
    const px = squarePixels(pageBounds(CENTRE, squares.zoom, 1920, 1080), 3840, 5 * 0.3048);
    expect(px).toBeCloseTo(squares.size, 6);
    expect(squares.square).toEqual({ distance: 5, units: "ft", metres: 1.524 });
  });

  it("takes the square chosen in the map window, 2 m in some games, whatever the system says", () => {
    game.system = { grid: { distance: 5, units: "ft" } };
    const square = { distance: 2, units: "m", metres: 2 };
    const squares = squaresFor("square", CENTRE, 20.5, 3840, square);
    expect(squares.square).toBe(square);
    const px = squarePixels(pageBounds(CENTRE, squares.zoom, 1920, 1080), 3840, 2);
    expect(px).toBeCloseTo(squares.size, 6);
  });

  it("refuses a map too far, or too close, for tokens", () => {
    expect(() => squaresFor("square", CENTRE, 15, 3840)).toThrow("OMC.Grid.TooFar");
    expect(() => squaresFor("square", CENTRE, 24, 3840)).toThrow("OMC.Grid.TooClose");
  });
});

describe("gridChanges", () => {
  const closer = { west: -66.92, south: 10.5, east: -66.89, north: 10.513 };
  const base = { oldBounds: CENTRO, oldWidth: 3840, bounds: closer, width: 3840, size: 100 };

  it("sets squares whole", () => {
    const squares = { size: 64, square: { distance: 5, units: "ft", metres: 1.524 } };
    expect(gridChanges({ ...base, had: "none", squares })).toEqual({
      "grid.type": CONST.GRID_TYPES.SQUARE,
      "grid.size": 64,
      "grid.distance": 5,
      "grid.units": "ft"
    });
  });

  it("gives the ruler back to a scene that loses its squares", () => {
    const changes = gridChanges({ ...base, had: "square", squares: null, size: 64 });
    expect(changes).toMatchObject({ "grid.type": CONST.GRID_TYPES.GRIDLESS, "grid.size": 100, "grid.units": "m" });
  });

  it("otherwise keeps the grid, its distance following the scale", () => {
    const changes = gridChanges({ ...base, had: "none", squares: null, size: 50 });
    expect(Object.keys(changes)).toEqual(["grid.distance", "grid.units"]);
    expect(changes["grid.distance"]).toBeCloseTo(metresPerPixel(closer, 3840) * 50, 1);
    expect(gridChanges({ ...base, bounds: CENTRO, had: undefined, squares: null })).toEqual({});
  });
});

/** RGBA pixels of one colour, as getImageData gives them. */
const pixelsOf = (r, g, b, count = 4) => Uint8ClampedArray.from({ length: count * 4 }, (_, i) => [r, g, b, 255][i % 4]);

describe("creditInk", () => {
  it("is light, on a dark halo, over a dark map", () => {
    const ink = creditInk(pixelsOf(36, 27, 27));
    expect(ink.text).toMatch(/^rgba\(255,255,255,/);
    expect(ink.halo).toMatch(/^rgba\(0,0,0,/);
  });

  it("is dark, on a light halo, over a light map", () => {
    const ink = creditInk(pixelsOf(242, 239, 233));
    expect(ink.text).toMatch(/^rgba\(0,0,0,/);
    expect(ink.halo).toMatch(/^rgba\(255,255,255,/);
  });

  it("weighs green as the eye does: a pure green is light, a pure blue dark", () => {
    expect(creditInk(pixelsOf(0, 255, 0)).text).toMatch(/^rgba\(0,0,0,/);
    expect(creditInk(pixelsOf(0, 0, 255)).text).toMatch(/^rgba\(255,255,255,/);
  });
});

describe("creditLine", () => {
  it("is the credits of the map's sources, as plain text", () => {
    expect(creditLine(['<a href="https://openfreemap.org">OpenFreeMap</a> &copy; OpenStreetMap contributors'])).toBe(
      "OpenFreeMap © OpenStreetMap contributors"
    );
  });

  it("credits OpenStreetMap when the sources do not, and the theme adds no credit of its own", () => {
    expect(creditLine([])).toBe("© OpenStreetMap contributors");
    expect(creditLine(["OpenMapTiles"])).toBe("OpenMapTiles © OpenStreetMap contributors");
  });

  it("adds the credit of the theme, which says whose data it is: no OpenStreetMap credit is made up", () => {
    expect(creditLine(["Some Tiles"], "© Some Provider")).toBe("Some Tiles © Some Provider");
    expect(creditLine([], "© Some Provider")).toBe("© Some Provider");
  });

  it("says a credit once", () => {
    expect(creditLine(["© OpenStreetMap contributors"], "© OpenStreetMap contributors")).toBe(
      "© OpenStreetMap contributors"
    );
  });
});
