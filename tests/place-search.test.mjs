import { describe, expect, it, vi } from "vitest";
import { formatCoordinates, parseCoordinates, readPlace, searchPlaces } from "../scripts/place-search.mjs";

const near = (found, lat, lng, zoom = null) => {
  expect(found).not.toBeNull();
  expect(found.lat).toBeCloseTo(lat, 4);
  expect(found.lng).toBeCloseTo(lng, 4);
  expect(found.zoom).toBe(zoom);
};

describe("parseCoordinates", () => {
  it("reads decimal degrees, separated by a comma, a semicolon or a space", () => {
    near(parseCoordinates("10.5061, -66.9146"), 10.5061, -66.9146);
    near(parseCoordinates(" 10.5061;-66.9146 "), 10.5061, -66.9146);
    near(parseCoordinates("10.5061 -66.9146"), 10.5061, -66.9146);
    near(parseCoordinates("-33.8688,151.2093"), -33.8688, 151.2093);
    near(parseCoordinates("10,66"), 10, 66);
  });

  it("reads decimal commas", () => {
    near(parseCoordinates("10,5061 -66,9146"), 10.5061, -66.9146);
    near(parseCoordinates("10,5061; -66,9146"), 10.5061, -66.9146);
  });

  it("reads degrees, minutes and seconds, with hemispheres", () => {
    near(parseCoordinates(`10°30'22"N 66°54'53"W`), 10.50611, -66.91472);
    near(parseCoordinates("10°30′22″N, 66°54′53″W"), 10.50611, -66.91472);
    near(parseCoordinates("10°30′22.0″N 66°54′53.0″W"), 10.50611, -66.91472);
    near(parseCoordinates("N 10° 30.37′ W 66° 54.88′"), 10.50617, -66.91467);
    near(parseCoordinates("10.5061N 66.9146W"), 10.5061, -66.9146);
    near(parseCoordinates("33°52′S 151°12′E"), -33.86667, 151.2);
    near(parseCoordinates("10 30 22 N 66 54 53 W"), 10.50611, -66.91472);
    near(parseCoordinates("-10° 30' -66° 54'"), -10.5, -66.9);
  });

  it("takes the hemispheres' word for which is which", () => {
    near(parseCoordinates("66°54′53″W 10°30′22″N"), 10.50611, -66.91472);
    expect(parseCoordinates("10°N 20°S")).toBeNull();
  });

  it("reads O as west, but as east (Ost) in German", () => {
    near(parseCoordinates("10°30′N 66°55′O"), 10.5, -66.91667);
    near(parseCoordinates("52°31′N 13°24′O", { lang: "de" }), 52.51667, 13.4);
  });

  it("reads the links of web maps, with their zoom for the window", () => {
    near(
      parseCoordinates("https://www.google.com/maps/place/Caracas/@10.4683918,-66.9604059,17z/data=!3m1"),
      10.4683918,
      -66.9604059,
      16
    );
    near(parseCoordinates("https://www.google.com/maps/@10.5,-66.9,15.5z"), 10.5, -66.9, 14.5);
    near(parseCoordinates("https://www.openstreetmap.org/#map=18/10.50610/-66.91460"), 10.5061, -66.9146, 17);
    near(
      parseCoordinates("https://www.openstreetmap.org/?mlat=10.5061&mlon=-66.9146#map=18/10.5/-66.9"),
      10.5061,
      -66.9146
    );
    near(parseCoordinates("geo:10.5061,-66.9146"), 10.5061, -66.9146);
    near(parseCoordinates("https://maps.google.com/?q=10.5061,-66.9146"), 10.5061, -66.9146);
    near(parseCoordinates("https://maps.apple.com/?ll=10.5061%2C-66.9146"), 10.5061, -66.9146);
  });

  it("leaves names, and what is off the earth, to the search", () => {
    expect(parseCoordinates("Plaza Bolívar")).toBeNull();
    expect(parseCoordinates("Calle 5")).toBeNull();
    expect(parseCoordinates("Norte 10")).toBeNull();
    expect(parseCoordinates("95, 10")).toBeNull();
    expect(parseCoordinates("10, 190")).toBeNull();
    expect(parseCoordinates("10°75′N 66°W")).toBeNull();
    expect(parseCoordinates("10.5")).toBeNull();
    expect(parseCoordinates("")).toBeNull();
  });

  it("reads back the coordinates the window shows", () => {
    expect(formatCoordinates(10.506101, -66.914649)).toBe("10.50610, -66.91465");
    near(parseCoordinates(formatCoordinates(10.506101, -66.914649)), 10.5061, -66.91465);
  });
});

describe("searchPlaces", () => {
  const ITEM = {
    lat: "10.5061",
    lon: "-66.9146",
    name: "Plaza Bolívar",
    display_name: "Plaza Bolívar, Avenida Universidad, Catedral, Caracas, Venezuela",
    addresstype: "square",
    boundingbox: ["10.5056", "10.5066", "-66.9151", "-66.9141"]
  };

  it("reads a place of the answer", () => {
    expect(readPlace(ITEM)).toEqual({
      name: "Plaza Bolívar",
      detail: "Avenida Universidad, Catedral, Caracas, Venezuela",
      kind: "square",
      lat: 10.5061,
      lng: -66.9146,
      bounds: { south: 10.5056, north: 10.5066, west: -66.9151, east: -66.9141 }
    });
    expect(readPlace({ lat: "1", lon: "2", display_name: "Somewhere, Far" })).toMatchObject({
      name: "Somewhere",
      detail: "Far",
      bounds: null
    });
    expect(readPlace({ lat: "x", lon: "2" })).toBeNull();
  });

  it("asks once a second at most, near the map, in the game's language, and remembers the answers", async () => {
    let clock = 10_000;
    const wait = vi.fn(async ms => {
      clock += ms;
    });
    const fetcher = vi.fn(async () => ({ ok: true, json: async () => [ITEM] }));
    const options = {
      url: "https://search.test/search",
      near: { west: -67, south: 10, east: -66, north: 11 },
      lang: "es",
      fetcher,
      wait,
      now: () => clock
    };
    const first = await searchPlaces("plaza bolívar", options);
    expect(first.map(p => p.name)).toEqual(["Plaza Bolívar"]);
    const address = new URL(fetcher.mock.calls[0][0]);
    expect(address.origin + address.pathname).toBe("https://search.test/search");
    expect(Object.fromEntries(address.searchParams)).toMatchObject({
      q: "plaza bolívar",
      format: "jsonv2",
      "accept-language": "es",
      viewbox: "-67.00000,11.00000,-66.00000,10.00000"
    });
    expect(address.searchParams.has("bounded")).toBe(false);

    await searchPlaces("caracas", options);
    expect(wait).toHaveBeenCalledWith(1100);
    expect(fetcher).toHaveBeenCalledTimes(2);

    expect(await searchPlaces("plaza bolívar", options)).toBe(first);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("says why it failed", async () => {
    const options = { url: "https://search.test/search", wait: async () => {} };
    const busy = vi.fn(async () => ({ ok: false, status: 429 }));
    await expect(searchPlaces("x", { ...options, fetcher: busy })).rejects.toThrow("HTTP 429");
    const odd = vi.fn(async () => ({ ok: true, json: async () => ({ error: "?" }) }));
    await expect(searchPlaces("y", { ...options, fetcher: odd })).rejects.toThrow("not a list");
  });
});
