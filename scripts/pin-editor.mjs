// The pin form. The map window opens it, and so does a GM's Ctrl (⌘ on a Mac) + click on a pin on a scene.
import { esc, loc, PIN_TYPES } from "./constants.mjs";
import * as sets from "./pin-sets.mjs";

/**
 * Edit a pin of a set, or make a new one at a point.
 * @param {string} setId
 * @param {string|null} pinId               the pin to edit; null for a new pin
 * @param {{lat: number, lng: number, label?: string}} [at]  where a new pin goes, and the name it starts with
 * @returns {Promise<object|"deleted"|null>}  the pin as saved, "deleted", or null when nothing changed
 */
export async function editPin(setId, pinId, at = null) {
  const set = sets.getSet(setId);
  if (!set) return null;
  const existing = pinId ? set.pins.find(p => p.id === pinId) : null;
  if (pinId && !existing) return null;
  if (!existing && !at) return null;
  const pin = existing ?? sets.normalizePin({ lat: at.lat.toFixed(6), lng: at.lng.toFixed(6), label: at.label ?? "" });

  const option = (value, label, current) =>
    `<option value="${esc(value)}" ${value === (current ?? "") ? "selected" : ""}>${esc(label)}</option>`;
  const scenes = game.scenes.contents.sort((a, b) => a.name.localeCompare(b.name));
  const journals = game.journal.contents.sort((a, b) => a.name.localeCompare(b.name));
  const group = (label, field, hint = "") => `<div class="form-group"><label>${esc(label)}</label>
    <div class="form-fields">${field}</div>${hint ? `<p class="hint">${esc(hint)}</p>` : ""}</div>`;

  const content = `
    ${group(loc("Pin.Label"), `<input type="text" name="label" value="${esc(pin.label)}" autofocus>`)}
    ${group(loc("Pin.Type"), `<select name="type">${PIN_TYPES.map(t => option(t, loc(`Type.${t}`), pin.type)).join("")}</select>`)}
    ${group(
      loc("Pin.Coords"),
      `<input type="number" name="lat" step="any" value="${pin.lat}">
      <input type="number" name="lng" step="any" value="${pin.lng}">`
    )}
    ${group(loc("Pin.Visible"), `<input type="checkbox" name="visible" ${pin.visible ? "checked" : ""}>`, loc("Pin.VisibleHint"))}
    ${group(loc("Pin.Note"), `<textarea name="note" rows="3">${esc(pin.note)}</textarea>`, loc("Pin.NoteHint"))}
    ${group(loc("Pin.Secret"), `<textarea name="secret" rows="2">${esc(pin.secret)}</textarea>`, loc("Pin.SecretHint"))}
    ${group(
      loc("Pin.Scene"),
      `<select name="sceneUuid">${option("", "—", pin.sceneUuid)}
      ${scenes.map(s => option(s.uuid, s.name, pin.sceneUuid)).join("")}</select>`,
      loc("Pin.SceneHint")
    )}
    ${group(
      loc("Pin.Journal"),
      `<select name="journalSelect">${option("", "—", pin.journalUuid)}
      ${journals.map(j => option(j.uuid, j.name, pin.journalUuid)).join("")}</select>`
    )}
    ${group(loc("Pin.JournalUuid"), `<input type="text" name="journalUuid" value="${esc(pin.journalUuid ?? "")}">`, loc("Pin.JournalUuidHint"))}`;

  const read = (_event, button) => {
    const f = button.form.elements;
    return {
      label: f.label.value.trim(),
      type: f.type.value,
      lat: f.lat.value,
      lng: f.lng.value,
      visible: f.visible.checked,
      note: f.note.value,
      secret: f.secret.value,
      sceneUuid: f.sceneUuid.value || null,
      journalUuid: f.journalUuid.value.trim() || null
    };
  };
  const buttons = [{ action: "save", label: loc("Save"), icon: "fa-solid fa-check", default: true, callback: read }];
  if (existing)
    buttons.push({ action: "delete", label: loc("Delete"), icon: "fa-solid fa-trash", callback: () => "delete" });
  buttons.push({ action: "cancel", label: loc("Cancel"), callback: () => null });

  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: existing ? loc("Pin.EditTitle", { name: pin.label }) : loc("Pin.NewTitle") },
    classes: ["open-maps-canvas", "omc-pin-form"],
    position: { width: 480 },
    content,
    buttons,
    rejectClose: false,
    render: (_event, dialog) => {
      // Picking a journal of this world fills in its UUID
      const el = dialog.element ?? dialog;
      const select = el.querySelector("select[name=journalSelect]");
      const input = el.querySelector("input[name=journalUuid]");
      select?.addEventListener("change", () => {
        input.value = select.value;
      });
    }
  });
  if (!result || result === "cancel") return null;

  // The set may have changed while the form was open
  const fresh = sets.getSet(set.id);
  if (!fresh) return null;
  if (result === "delete") {
    fresh.pins = fresh.pins.filter(p => p.id !== pin.id);
    await sets.saveSet(fresh);
    return "deleted";
  }
  const index = fresh.pins.findIndex(p => p.id === pin.id);
  const saved = sets.normalizePin({ ...(index >= 0 ? fresh.pins[index] : pin), ...result });
  if (!saved) {
    ui.notifications.error(loc("Pin.BadCoords"));
    return null;
  }
  if (index >= 0) fresh.pins[index] = saved;
  else fresh.pins.push(saved);
  await sets.saveSet(fresh);
  return saved;
}
