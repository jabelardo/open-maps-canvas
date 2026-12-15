// The card shown while the pointer rests on a pin of a scene: the pin's name, type and note, and for the GM whether
// players see it, its secret and its scene. Foundry's own tooltip draws it, placed against an invisible box laid over
// the pin on screen, since a pin is drawn on the canvas and has no HTML element of its own.
import { esc, iconPath, loc, PIN_TYPES } from "./constants.mjs";

/** The class of the card, for the module's styles. */
export const TOOLTIP_CLASS = "omc-tooltip";

/* -------------------------------------------- */
/*  What the card says                          */
/* -------------------------------------------- */

/**
 * What a double click on the pin does for the user, as the card tells it: the GM follows the pin to its scene, then
 * to its journal; a player opens the journal if they may read it. Otherwise it opens the pin's card in a window.
 * `journal` is a journal the user may open, or null.
 */
export function doubleClickHint({ isGM = false, scene = null, journal = null } = {}) {
  if (isGM && scene) return "Tooltip.OpenScene";
  if (journal) return "Tooltip.OpenJournal";
  return "Tooltip.OpenCard";
}

function journalName(doc) {
  if (!doc) return "";
  if (doc.documentName === "JournalEntryPage" && doc.parent?.name) return `${doc.parent.name}: ${doc.name}`;
  return doc.name ?? "";
}

/**
 * What the card of a pin says to the user. Players are shown only the pins they see, and of those the name, the type,
 * the note and a journal they may read. The GM also learns whether the pin is hidden, its secret and its scene.
 * `scene` and `journal` are the pin's linked documents, already resolved; `journal` only if the user may open it.
 */
export function pinTooltipData(pin, { isGM = false, scene = null, journal = null } = {}) {
  const type = PIN_TYPES.includes(pin.type) ? pin.type : "generic";
  const hints = [loc(doubleClickHint({ isGM, scene, journal }))];
  if (isGM) hints.push(loc("Tooltip.Edit"));
  return {
    icon: iconPath(type),
    title: pin.label || "—",
    subtitle: loc(`Type.${type}`),
    hidden: !!isGM && !pin.visible,
    note: String(pin.note ?? "").trim(),
    secret: isGM ? String(pin.secret ?? "").trim() : "",
    scene: isGM ? (scene?.name ?? "") : "",
    journal: journalName(journal),
    hints
  };
}

const lines = text => esc(text).replace(/\n/g, "<br>");

/** The card's HTML. Every text in it is escaped. */
export function pinTooltipHtml(data) {
  const hidden = data.hidden
    ? ` · <span class="omc-tooltip-hidden"><i class="fa-solid fa-eye-slash"></i> ${esc(loc("Tooltip.Hidden"))}</span>`
    : "";
  const body = [
    data.note ? `<p>${lines(data.note)}</p>` : `<p class="omc-muted">${esc(loc("Card.NoNote"))}</p>`,
    data.secret ? `<p class="omc-secret"><strong>${esc(loc("Pin.Secret"))}:</strong> ${lines(data.secret)}</p>` : "",
    data.scene ? `<p class="omc-tooltip-link"><i class="fa-solid fa-map"></i> ${esc(data.scene)}</p>` : "",
    data.journal ? `<p class="omc-tooltip-link"><i class="fa-solid fa-book-open"></i> ${esc(data.journal)}</p>` : ""
  ].join("");
  return `<section class="omc-tooltip-card">
  <header>
    <span class="omc-tooltip-glyph"><img src="${esc(data.icon)}" alt=""></span>
    <div class="omc-tooltip-title"><h4>${esc(data.title)}</h4><div class="omc-tooltip-subtitle">${esc(data.subtitle)}${hidden}</div></div>
  </header>
  <div class="omc-tooltip-body">${body}</div>
  <footer>${data.hints.map(esc).join("<br>")}</footer>
</section>`;
}

/* -------------------------------------------- */
/*  On screen                                   */
/* -------------------------------------------- */

/** The invisible box the card is placed against, laid over the hovered pin. */
let anchor = null;
/** The pin under the pointer, and the card on its way to it. */
let hovered = null;
let timer = null;

/**
 * Which side of the pin its card goes: under the pin and its name when there is room down to the bottom of the screen,
 * otherwise above. Foundry would place it under anything whose top leaves room, then push it up over the pin.
 */
export function tooltipDirection(box, cardHeight, viewportHeight, margin = 5) {
  return box.y + box.height + margin + cardHeight <= viewportHeight ? "DOWN" : "UP";
}

/** Whether the card on screen is a pin's. */
const showing = () => !!anchor && game.tooltip?.element === anchor;

function anchorOver({ x, y, width, height }) {
  if (!anchor) {
    anchor = document.createElement("div");
    anchor.className = "omc-tooltip-anchor";
    anchor.style.cssText = "position: fixed; pointer-events: none; visibility: hidden;";
  }
  if (!anchor.isConnected) document.body.append(anchor);
  Object.assign(anchor.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
  return anchor;
}

/**
 * The pointer came onto a pin: its card shows once the pointer has rested there as long as Foundry waits for its own
 * tooltips, or at once if another pin's card is on screen. `bounds()` gives the pin's box on screen, in CSS pixels;
 * `content()` the card's HTML, or a promise of it.
 */
export function hoverPin(target, { bounds, content }) {
  hovered = target;
  clearTimeout(timer);
  const html = Promise.resolve()
    .then(content)
    .catch(err => {
      console.error(err);
      return null;
    });
  const wait = showing() ? 0 : (game.tooltip?.constructor?.TOOLTIP_ACTIVATION_MS ?? 500);
  timer = setTimeout(async () => {
    const markup = await html;
    if (hovered !== target || !markup || !game.tooltip) return;
    const box = bounds();
    const element = anchorOver(box);
    const show = direction => game.tooltip.activate(element, { html: markup, cssClass: TOOLTIP_CLASS, direction });
    // The card's height is known once it holds the text: below first, above if it does not fit there
    show("DOWN");
    const height = game.tooltip.tooltip?.offsetHeight ?? 0;
    const margin = game.tooltip.constructor?.TOOLTIP_MARGIN_PX ?? 5;
    if (tooltipDirection(box, height, globalThis.innerHeight ?? Number.POSITIVE_INFINITY, margin) === "UP") show("UP");
  }, wait);
}

/** The pointer left a pin, or the pin was dragged, drawn again or moved on screen: its card goes. Any pin's, without one. */
export function leavePin(target = null) {
  if (target && hovered !== target) return;
  hovered = null;
  clearTimeout(timer);
  if (showing()) game.tooltip.deactivate();
}
