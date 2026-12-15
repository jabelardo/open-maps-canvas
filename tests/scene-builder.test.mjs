import { describe, expect, it } from "vitest";
import { metresPerPixel } from "../scripts/geo.mjs";
import { gridFor, scaleChanged, visionChanges } from "../scripts/scene-builder.mjs";

const CENTRO = { west: -66.94, south: 10.49, east: -66.87, north: 10.52 };

describe("gridFor", () => {
  it("has no grid and measures 100 pixels in metres, or in kilometres past 1000", () => {
    const grid = gridFor(CENTRO, 1920);
    expect(grid).toMatchObject({ type: CONST.GRID_TYPES.GRIDLESS, size: 100, units: "m" });
    expect(grid.distance).toBeCloseTo(metresPerPixel(CENTRO, 1920) * 100, 0);
    const wide = { west: -67.4, south: 10.1, east: -66.2, north: 10.7 };
    expect(gridFor(wide, 1920).units).toBe("km");
  });

  it("measures the grid size a GM chose", () => {
    expect(gridFor(CENTRO, 1920, 50).distance).toBeCloseTo(gridFor(CENTRO, 1920).distance / 2, 1);
  });
});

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
