// Web Mercator helpers. Bounds are {west, south, east, north} in degrees.
const R = 6378137;
const RAD = Math.PI / 180;

export const mercX = lng => R * lng * RAD;
export const mercY = lat => R * Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));
const invX = x => x / R / RAD;
const invY = y => (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) / RAD;

/** Pixel position of a point on an image of the given size that covers the bounds. */
export function project(bounds, width, height, lat, lng) {
  const x0 = mercX(bounds.west),
    x1 = mercX(bounds.east);
  const y0 = mercY(bounds.north),
    y1 = mercY(bounds.south);
  return {
    x: ((mercX(lng) - x0) / (x1 - x0)) * width,
    y: ((mercY(lat) - y0) / (y1 - y0)) * height
  };
}

/** The inverse of project. */
export function unproject(bounds, width, height, x, y) {
  const x0 = mercX(bounds.west),
    x1 = mercX(bounds.east);
  const y0 = mercY(bounds.north),
    y1 = mercY(bounds.south);
  return {
    lat: invY(y0 + (y / height) * (y1 - y0)),
    lng: invX(x0 + (x / width) * (x1 - x0))
  };
}

export function contains(bounds, lat, lng) {
  return lng >= bounds.west && lng <= bounds.east && lat >= bounds.south && lat <= bounds.north;
}

/**
 * The zoom at which a map `toWidth` CSS pixels wide shows what one `fromWidth` wide shows at `zoom`. A scene keeps
 * the zoom of a 1920 px wide page, whatever the width of the window that made it.
 */
export function zoomForWidth(zoom, fromWidth, toWidth) {
  return zoom + Math.log2(toWidth / fromWidth);
}

/** Ground metres covered by one pixel at the middle latitude of the bounds. */
export function metresPerPixel(bounds, width) {
  const midLat = (bounds.north + bounds.south) / 2;
  return ((mercX(bounds.east) - mercX(bounds.west)) * Math.cos(midLat * RAD)) / width;
}

/** Ground metres from the west edge of the bounds to the east, at their middle latitude. */
export function metresAcross(bounds) {
  return metresPerPixel(bounds, 1);
}

/** A distance for people to read: 850 m, 1.13 km, 12.5 km. */
export function formatDistance(metres) {
  if (metres < 1000) return `${Math.round(metres)} m`;
  return `${(metres / 1000).toFixed(metres < 10000 ? 2 : 1)} km`;
}

/** Where a longitude falls across the whole world map, from 0 (180° W) to 1 (180° E), as map tiles count. */
export const worldX = lng => (lng + 180) / 360;

/** Where a latitude falls down the whole world map, from 0 (the top, near 85° N) to 1, as map tiles count. */
export const worldY = lat => 0.5 - mercY(lat) / (2 * Math.PI * R);

/** The longitude at a place across the world map: the inverse of worldX. */
const lngAt = x => x * 360 - 180;

/** The latitude at a place down the world map: the inverse of worldY. */
const latAt = y => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

/**
 * The edges of a map `width` × `height` CSS pixels centred on `center` at `zoom`, as MapLibre lays it out with
 * its 512-pixel tiles: what the scene drawn from that view will cover.
 */
export function pageBounds([lng, lat], zoom, width, height) {
  const size = 512 * 2 ** zoom;
  const x = worldX(lng),
    y = worldY(lat);
  const dx = width / 2 / size,
    dy = height / 2 / size;
  return { west: lngAt(x - dx), east: lngAt(x + dx), north: latAt(y - dy), south: latAt(y + dy) };
}

/** Bounds grown by a share of their size on every side. */
export function padBounds({ west, south, east, north }, share) {
  const dx = (east - west) * share,
    dy = (north - south) * share;
  return { west: west - dx, south: south - dy, east: east + dx, north: north + dy };
}

/** Whether the outer bounds hold all of the inner ones. */
export function boundsWithin(inner, outer) {
  return (
    !!inner &&
    !!outer &&
    inner.west >= outer.west &&
    inner.east <= outer.east &&
    inner.south >= outer.south &&
    inner.north <= outer.north
  );
}

/** The bounds of a list of {lat, lng}, grown by a share of their size. Null for an empty list. */
export function boundsOf(points, pad = 0.05) {
  if (!points.length) return null;
  let west = Infinity,
    south = Infinity,
    east = -Infinity,
    north = -Infinity;
  for (const p of points) {
    west = Math.min(west, p.lng);
    east = Math.max(east, p.lng);
    south = Math.min(south, p.lat);
    north = Math.max(north, p.lat);
  }
  const dx = Math.max((east - west) * pad, 0.002),
    dy = Math.max((north - south) * pad, 0.002);
  return { west: west - dx, south: south - dy, east: east + dx, north: north + dy };
}
