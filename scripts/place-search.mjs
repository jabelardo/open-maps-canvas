// Finding a place in the map window. Coordinates, typed or pasted in any of the usual forms, are read here, with no
// server. A name is looked up in OpenStreetMap's Nominatim, whose usage policy allows no search as you type: it is
// asked only when the GM presses Enter, and at most once a second. The server is a setting, so that another one, or
// none, can be used.
import { esc, loc, MODULE_ID } from "./constants.mjs";

export const DEFAULT_PLACE_SEARCH = "https://nominatim.openstreetmap.org/search";

export function registerSearchSettings() {
  game.settings.register(MODULE_ID, "placeSearch", {
    name: "OMC.Settings.PlaceSearch.Name",
    hint: "OMC.Settings.PlaceSearch.Hint",
    scope: "world",
    config: true,
    type: String,
    default: DEFAULT_PLACE_SEARCH
  });
}

/* -------------------------------------------- */
/*  Coordinates                                 */
/* -------------------------------------------- */

const NUM = String.raw`[-+]?\d+(?:\.\d+)?`;

/** Coordinates in the addresses of web maps; their zooms are for 256-pixel tiles, one more than the window's. */
const IN_LINKS = [
  // Google Maps: …/@10.5061,-66.9146,17z
  { re: new RegExp(String.raw`@(${NUM}),(${NUM})(?:,(\d+(?:\.\d+)?)z)?`), lat: 1, lng: 2, zoom: 3 },
  // OpenStreetMap's marker, before the view the link also has: ?mlat=10.5061&mlon=-66.9146
  { re: new RegExp(`mlat=(${NUM})&mlon=(${NUM})`), lat: 1, lng: 2 },
  // OpenStreetMap: …#map=17/10.5061/-66.9146
  { re: new RegExp(String.raw`[#&?]map=(\d+(?:\.\d+)?)/(${NUM})/(${NUM})`), zoom: 1, lat: 2, lng: 3 },
  // geo:10.5061,-66.9146, and ?q=, ?ll=, ?query=, ?center= of many maps
  { re: new RegExp(String.raw`(?:^geo:|[?&](?:q|ll|query|center)=)(${NUM})(?:,|%2C)\s*(${NUM})`, "i"), lat: 1, lng: 2 }
];

const valid = (lat, lng) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/**
 * The parts of coordinates written with degrees, minutes and seconds, or with N, S, E and W: numbers, each with the
 * mark after it, hemisphere letters, and the commas between the two.
 */
function tokens(text, westO) {
  const out = [];
  const re = /\s*(?:([-+]?\d+(?:[.,]\d+)?)\s*(°|º|''|'|′|’|"|″|”)?|([NSEWO])(?![A-Z])|([,;]))/iy;
  let rest = text.trim();
  while (rest) {
    re.lastIndex = 0;
    const m = re.exec(rest);
    if (!m) return null;
    rest = rest.slice(m[0].length).trim();
    if (m[1] !== undefined) {
      const mark = m[2] ?? "";
      const unit = /[°º]/.test(mark) ? "deg" : /^(''|"|″|”)$/.test(mark) ? "sec" : mark ? "min" : null;
      out.push({ number: Number(m[1].replace(",", ".")), negative: m[1].startsWith("-"), unit });
    } else if (m[3]) {
      const letter = m[3].toUpperCase();
      out.push({ hemisphere: letter === "O" ? (westO ? "W" : "E") : letter });
    } else out.push({ comma: true });
  }
  return out;
}

/** The two angles the parts make, each {degrees, hemisphere}; null when they make no two. */
function angles(parts) {
  const groups = [];
  let current = null;
  const close = () => {
    if (current?.numbers.length) groups.push(current);
    current = null;
  };
  for (const part of parts) {
    if (part.comma) close();
    else if (part.hemisphere) {
      // A letter after an angle ends it; one before starts the next
      if (current?.numbers.length && !current.hemisphere) {
        current.hemisphere = part.hemisphere;
        close();
      } else {
        close();
        current = { numbers: [], hemisphere: part.hemisphere };
      }
    } else {
      if (current && (current.numbers.length === 3 || (part.unit === "deg" && current.numbers.length))) close();
      current ??= { numbers: [], hemisphere: null };
      current.numbers.push(part);
    }
  }
  close();
  if (groups.length !== 2) return null;

  const read = ({ numbers, hemisphere }) => {
    let degrees = 0;
    const order = ["deg", "min", "sec"];
    const seen = new Set();
    for (const [i, n] of numbers.entries()) {
      const unit = n.unit ?? order[i];
      if (seen.has(unit) || (unit !== "deg" && (n.negative || n.number >= 60))) return null;
      seen.add(unit);
      degrees += Math.abs(n.number) / { deg: 1, min: 60, sec: 3600 }[unit];
    }
    const negative = numbers[0].negative || hemisphere === "S" || hemisphere === "W";
    return { degrees: negative ? -degrees : degrees, hemisphere };
  };
  const [a, b] = groups.map(read);
  if (!a || !b) return null;
  const isLng = h => h === "E" || h === "W";
  // With letters, they say which is which; without, latitude comes first
  if (isLng(a.hemisphere) && !isLng(b.hemisphere)) return { lat: b.degrees, lng: a.degrees };
  if (isLng(a.hemisphere) === isLng(b.hemisphere) && a.hemisphere && b.hemisphere) return null;
  return { lat: a.degrees, lng: b.degrees };
}

/**
 * Coordinates in a text: "10.5061, -66.9146", "10,5061 -66,9146", "10°30′22″N 66°54′53″W", "N 10° 30.37′ W 66° 54.88′",
 * or a link of Google Maps, OpenStreetMap or a geo: address.
 * @param {string} text
 * @param {object} [options]
 * @param {string} [options.lang]  the language of the game: in German, O is east (Ost); in the others, west (oeste)
 * @returns {{lat: number, lng: number, zoom: number|null}|null}  zoom: that of the link, for the window's map
 */
export function parseCoordinates(text, { lang = "en" } = {}) {
  const value = String(text ?? "").trim();
  if (!value) return null;
  const done = (lat, lng, zoom = null) => (valid(lat, lng) ? { lat, lng, zoom } : null);

  for (const link of IN_LINKS) {
    const m = value.match(link.re);
    if (!m) continue;
    const zoom = link.zoom && m[link.zoom] ? Math.max(0, Number(m[link.zoom]) - 1) : null;
    return done(Number(m[link.lat]), Number(m[link.lng]), zoom);
  }

  // Two plain numbers, with points for decimals; or with commas for decimals, then not separated by a comma
  let m = value.match(new RegExp(String.raw`^(${NUM})\s*[,;\s]\s*(${NUM})$`));
  if (m) return done(Number(m[1]), Number(m[2]));
  m = value.match(/^([-+]?\d+,\d+)\s*[;\s]\s*([-+]?\d+,\d+)$/);
  if (m) return done(Number(m[1].replace(",", ".")), Number(m[2].replace(",", ".")));

  const parts = tokens(value, !String(lang).startsWith("de"));
  const found = parts && angles(parts);
  return found ? done(found.lat, found.lng) : null;
}

/** Coordinates as the window shows them, and as parseCoordinates reads them. */
export function formatCoordinates(lat, lng) {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

/* -------------------------------------------- */
/*  Names                                       */
/* -------------------------------------------- */

/** Nominatim asks for no more than one question a second. */
const GAP = 1100;
let lastAsked = 0;
const answers = new Map();

/** A place of Nominatim's answer: its name, the rest of its address, where it is and the box around it. */
export function readPlace(item) {
  const lat = Number(item?.lat),
    lng = Number(item?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const full = String(item.display_name ?? "");
  const name = item.name || full.split(",")[0] || formatCoordinates(lat, lng);
  const detail = full.startsWith(name) ? full.slice(name.length).replace(/^,\s*/, "") : full;
  const [south, north, west, east] = (item.boundingbox ?? []).map(Number);
  const bounds = [south, north, west, east].every(Number.isFinite) ? { south, north, west, east } : null;
  return { name, detail, kind: item.addresstype ?? item.type ?? "", lat, lng, bounds };
}

/**
 * Look a name up. The places in or near the area the map shows come first.
 * @param {string} query
 * @param {object} [options]
 * @param {string} [options.url]  the server's search address
 * @param {object} [options.near]  the bounds the map shows
 * @param {string} [options.lang]  the language the names are wanted in
 * @returns {Promise<object[]>}  places, as readPlace gives them
 */
export async function searchPlaces(
  query,
  {
    url = DEFAULT_PLACE_SEARCH,
    near = null,
    lang = "en",
    fetcher = globalThis.fetch,
    now = Date.now,
    wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  } = {}
) {
  const params = new URLSearchParams({ q: query.trim(), format: "jsonv2", limit: "8", "accept-language": lang });
  if (near) params.set("viewbox", [near.west, near.north, near.east, near.south].map(v => v.toFixed(5)).join(","));
  const address = `${url}?${params}`;
  if (answers.has(address)) return answers.get(address);

  const gap = lastAsked + GAP - now();
  if (gap > 0) await wait(gap);
  lastAsked = now();
  const response = await fetcher(address, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const json = await response.json();
  if (!Array.isArray(json)) throw new Error("the answer is not a list of places");
  const places = json.map(readPlace).filter(Boolean);
  answers.set(address, places);
  return places;
}

/* -------------------------------------------- */
/*  The box on the map                          */
/* -------------------------------------------- */

/** Keys the list of places answers to, kept from Foundry, which would pan the canvas or close the window. */
const LIST_KEYS = new Set(["ArrowDown", "ArrowUp", "Escape", "Home", "End"]);

/**
 * A MapLibre control: a box to find a place by its name or its coordinates. The map goes there and marks it; a click
 * on the mark adds a pin there, named after the place.
 */
export class PlaceFinder {
  /**
   * @param {object} options
   * @param {(at: {lat: number, lng: number, label: string}) => void} options.onPin  a pin is to be added at a place
   */
  constructor({ onPin }) {
    this.onPin = onPin;
  }

  #map = null;
  #el = null;
  #marker = null;
  #places = [];
  #found = null;
  /** Counts the searches, so that the answer to one that was given up is dropped. */
  #asked = 0;
  #closeOnMap = null;

  onAdd(map) {
    this.#map = map;
    const el = document.createElement("div");
    el.className = "maplibregl-ctrl omc-find";
    el.innerHTML = `
      <div class="omc-find-box">
        <i class="fa-solid fa-magnifying-glass omc-find-icon"></i>
        <input type="search" placeholder="${esc(loc("Find.Placeholder"))}" aria-label="${esc(loc("Find.Placeholder"))}"
          data-tooltip="${esc(loc("Find.Hint"))}" data-tooltip-direction="LEFT" spellcheck="false" autocomplete="off">
      </div>
      <div class="omc-find-out" hidden>
        <p class="omc-find-note" hidden></p>
        <ul class="omc-find-results"></ul>
        <p class="omc-find-credit" hidden>${esc(loc("Find.Credit"))}</p>
      </div>`;
    const input = el.querySelector("input");
    input.addEventListener("keydown", event => {
      if (event.key === "Enter") {
        event.preventDefault();
        this.find(input.value);
      } else if (event.key === "ArrowDown" && this.#places.length) {
        event.preventDefault();
        this.#open(true);
        this.#focusResult(0);
      } else if (event.key === "Escape" && (input.value || this.#isOpen())) {
        // First the list closes, then the box is cleared
        event.preventDefault();
        event.stopPropagation();
        if (this.#isOpen()) return this.#open(false);
        input.value = "";
        this.clear();
      }
    });
    input.addEventListener("input", () => {
      if (!input.value.trim()) this.clear();
    });
    // The list closed on a choice opens again with a click in the box
    input.addEventListener("click", () => {
      if (this.#places.length) this.#open(true);
    });
    const list = el.querySelector(".omc-find-results");
    list.addEventListener("click", event => {
      const button = event.target.closest("button[data-index]");
      if (!button) return;
      const place = this.#places[Number(button.dataset.index)];
      input.value = place.name;
      this.#open(false);
      input.focus();
      this.#go(place);
    });
    // A click or a drag on the map closes the list
    this.#closeOnMap = () => this.#open(false);
    map.getCanvasContainer().addEventListener("pointerdown", this.#closeOnMap);
    list.addEventListener("keydown", event => {
      if (!LIST_KEYS.has(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const buttons = [...list.querySelectorAll("button")];
      const at = buttons.indexOf(document.activeElement);
      if (event.key === "Escape" || (event.key === "ArrowUp" && at <= 0)) return input.focus();
      const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[event.key];
      this.#focusResult(Math.min(buttons.length - 1, next));
    });
    this.#el = el;
    return el;
  }

  onRemove() {
    this.#map?.getCanvasContainer().removeEventListener("pointerdown", this.#closeOnMap);
    this.#marker?.remove();
    this.#marker = null;
    this.#el?.remove();
    this.#el = null;
    this.#map = null;
  }

  /** Find what the text names: coordinates at once, a name by asking the server. */
  async find(text) {
    const query = String(text ?? "").trim();
    if (!query || !this.#map) return this.clear();
    const asked = ++this.#asked;
    const lang = game.i18n?.lang ?? "en";
    const point = parseCoordinates(query, { lang });
    if (point) {
      this.#show({ places: [] });
      return this.#go({ ...point, name: formatCoordinates(point.lat, point.lng), coordinates: true });
    }
    const url = String(game.settings.get(MODULE_ID, "placeSearch") ?? "").trim();
    if (!url) return this.#show({ note: loc("Find.Off") });
    this.#show({ note: loc("Find.Searching") });
    try {
      const b = this.#map.getBounds();
      const near = { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
      const places = await searchPlaces(query, { url, near, lang });
      if (asked !== this.#asked || !this.#map) return;
      if (!places.length) return this.#show({ note: loc("Find.None", { query }) });
      this.#show({ places });
      this.#go(places[0]);
    } catch (err) {
      if (asked !== this.#asked) return;
      console.warn(`${MODULE_ID} | the place search failed`, err);
      this.#show({ note: loc("Find.Failed", { error: err.message }) });
    }
  }

  /** Take the list and the mark away. */
  clear() {
    this.#asked++;
    this.#show({ places: [] });
    this.#marker?.remove();
    this.#marker = null;
    this.#found = null;
  }

  /** The list of places, or a note in its place; nothing hides the list. */
  #show({ places = [], note = "" }) {
    if (!this.#el) return;
    this.#places = places;
    const out = this.#el.querySelector(".omc-find-out");
    const noteEl = this.#el.querySelector(".omc-find-note");
    noteEl.textContent = note;
    noteEl.hidden = !note;
    this.#el.querySelector(".omc-find-credit").hidden = !places.length;
    this.#el.querySelector(".omc-find-results").innerHTML = places
      .map(
        (p, i) => `<li><button type="button" data-index="${i}">
          <span class="omc-find-name">${esc(p.name)}</span>
          ${p.detail ? `<span class="omc-find-detail">${esc(p.detail)}</span>` : ""}
        </button></li>`
      )
      .join("");
    out.hidden = !note && !places.length;
  }

  /** Whether the list, or a note, shows under the box. */
  #isOpen() {
    return !!this.#el && !this.#el.querySelector(".omc-find-out").hidden;
  }

  /** Show or hide the list, keeping what it holds. */
  #open(on) {
    const out = this.#el?.querySelector(".omc-find-out");
    if (!out) return;
    const something = this.#places.length || !this.#el.querySelector(".omc-find-note").hidden;
    out.hidden = !(on && something);
  }

  #focusResult(index) {
    this.#el?.querySelectorAll(".omc-find-results button")[index]?.focus();
  }

  /** Go to a place and mark it. A place with a box around it fills the map; a point keeps the zoom, or comes closer. */
  #go(place) {
    if (!place || !this.#map) return;
    this.#found = place;
    const index = this.#places.indexOf(place);
    this.#el?.querySelectorAll(".omc-find-results button").forEach((b, i) => {
      b.classList.toggle("omc-active", i === index);
    });

    if (!this.#marker) {
      this.#marker = new maplibregl.Marker({ color: "#d9480f" });
      const mark = this.#marker.getElement();
      mark.classList.add("omc-found");
      mark.addEventListener("click", event => {
        event.stopPropagation();
        const found = this.#found;
        if (found) this.onPin({ lat: found.lat, lng: found.lng, label: found.coordinates ? "" : found.name });
      });
    }
    this.#marker.setLngLat([place.lng, place.lat]).addTo(this.#map);
    this.#marker.getElement().dataset.tooltip = loc("Find.AddPin", { name: place.name });

    const b = place.bounds;
    const sized = b && b.west < b.east && b.south < b.north && (b.east - b.west > 1e-4 || b.north - b.south > 1e-4);
    if (sized) {
      this.#map.fitBounds(
        [
          [b.west, b.south],
          [b.east, b.north]
        ],
        { padding: 40, maxZoom: 17, maxDuration: 2500 }
      );
    } else {
      const zoom = place.zoom ?? Math.max(this.#map.getZoom(), 16);
      this.#map.flyTo({ center: [place.lng, place.lat], zoom, maxDuration: 2500 });
    }
  }
}
