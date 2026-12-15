import { describe, expect, it } from "vitest";
import {
  boundsOf,
  contains,
  formatDistance,
  metresAcross,
  metresPerPixel,
  project,
  unproject,
  worldX,
  worldY,
  zoomForWidth
} from "../scripts/geo.mjs";

const CARACAS = { west: -67.0, south: 10.4, east: -66.8, north: 10.55 };

describe("project", () => {
  it("puts the north-west corner at the origin and the south-east corner at the far edge", () => {
    const nw = project(CARACAS, 1920, 1080, CARACAS.north, CARACAS.west);
    expect(nw.x).toBeCloseTo(0, 9);
    expect(nw.y).toBeCloseTo(0, 9);
    const se = project(CARACAS, 1920, 1080, CARACAS.south, CARACAS.east);
    expect(se.x).toBeCloseTo(1920, 6);
    expect(se.y).toBeCloseTo(1080, 6);
  });

  it("is linear in longitude", () => {
    const { x } = project(CARACAS, 1920, 1080, 10.5, -66.9);
    expect(x).toBeCloseTo(960, 6);
  });

  it("follows Web Mercator in latitude, not a straight line", () => {
    const bounds = { west: 0, south: 0, east: 10, north: 60 };
    const { y } = project(bounds, 1000, 1000, 30, 5);
    // Mercator stretches the map towards the pole, so 30° sits below the middle of the image
    expect(y).toBeGreaterThan(550);
    expect(y).toBeCloseTo(583.0, 0);
  });
});

describe("unproject", () => {
  it("undoes project", () => {
    for (const [lat, lng] of [
      [10.506, -66.9146],
      [10.41, -66.99],
      [10.549, -66.801]
    ]) {
      const p = project(CARACAS, 3840, 2160, lat, lng);
      const back = unproject(CARACAS, 3840, 2160, p.x, p.y);
      expect(back.lat).toBeCloseTo(lat, 9);
      expect(back.lng).toBeCloseTo(lng, 9);
    }
  });
});

describe("contains", () => {
  it("includes the edges and leaves out what is beyond them", () => {
    expect(contains(CARACAS, 10.4, -67.0)).toBe(true);
    expect(contains(CARACAS, 10.5, -66.9)).toBe(true);
    expect(contains(CARACAS, 10.6, -66.9)).toBe(false);
    expect(contains(CARACAS, 10.5, -66.7)).toBe(false);
  });
});

describe("metresPerPixel", () => {
  it("is the ground width of the image over its width in pixels", () => {
    // One degree of longitude on the equator is 111.32 km
    expect(metresPerPixel({ west: 0, south: -0.1, east: 1, north: 0.1 }, 1000)).toBeCloseTo(111.32, 1);
  });

  it("shrinks with the cosine of the latitude", () => {
    const equator = metresPerPixel({ west: 0, south: -0.1, east: 1, north: 0.1 }, 1000);
    const sixty = metresPerPixel({ west: 0, south: 59.9, east: 1, north: 60.1 }, 1000);
    expect(sixty / equator).toBeCloseTo(0.5, 3);
  });
});

describe("boundsOf", () => {
  it("is null for no points", () => {
    expect(boundsOf([])).toBeNull();
  });

  it("holds every point with a margin", () => {
    const b = boundsOf([
      { lat: 10, lng: -67 },
      { lat: 11, lng: -66 }
    ]);
    expect(b.west).toBeCloseTo(-67.05);
    expect(b.east).toBeCloseTo(-65.95);
    expect(b.south).toBeCloseTo(9.95);
    expect(b.north).toBeCloseTo(11.05);
  });

  it("gives a single point a small area around it", () => {
    const b = boundsOf([{ lat: 10.5, lng: -66.9 }]);
    expect(b.east - b.west).toBeCloseTo(0.004);
    expect(b.north - b.south).toBeCloseTo(0.004);
  });
});

describe("zoomForWidth", () => {
  it("gives a window half as wide one zoom level less, and back", () => {
    expect(zoomForWidth(15, 1920, 960)).toBeCloseTo(14, 9);
    expect(zoomForWidth(14, 960, 1920)).toBeCloseTo(15, 9);
    expect(zoomForWidth(zoomForWidth(13.37, 1920, 1234), 1234, 1920)).toBeCloseTo(13.37, 9);
  });
});

describe("metresAcross", () => {
  it("is the ground the bounds cover from west to east", () => {
    const bounds = { west: 0, south: -0.1, east: 1, north: 0.1 };
    expect(metresAcross(bounds)).toBeCloseTo(metresPerPixel(bounds, 1000) * 1000, 6);
    expect(metresAcross(bounds)).toBeCloseTo(111319.5, 0);
  });
});

describe("formatDistance", () => {
  it("gives metres under a kilometre, and kilometres past it", () => {
    expect(formatDistance(849.6)).toBe("850 m");
    expect(formatDistance(1000)).toBe("1.00 km");
    expect(formatDistance(1134)).toBe("1.13 km");
    expect(formatDistance(12500)).toBe("12.5 km");
  });
});

describe("worldX and worldY", () => {
  it("run from 0 to 1 across and down the world map, with the equator in the middle", () => {
    expect(worldX(-180)).toBe(0);
    expect(worldX(180)).toBe(1);
    expect(worldX(0)).toBe(0.5);
    expect(worldY(0)).toBeCloseTo(0.5, 12);
    expect(worldY(85.0511287798)).toBeCloseTo(0, 9);
    expect(worldY(-85.0511287798)).toBeCloseTo(1, 9);
  });
});
