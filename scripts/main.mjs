import { MODULE_ID, SIZES } from "./constants.mjs";
import { MapDialog } from "./map-dialog.mjs";
import { registerPinNote, toggleSelectedPinsVisible } from "./pin-note.mjs";
import * as pinSets from "./pin-sets.mjs";
import { createMapScene, regenerateScene, syncScenePins, syncScenesOfSet } from "./scene-builder.mjs";

Hooks.once("init", () => {
  pinSets.registerPinSetSetting();

  game.settings.register(MODULE_ID, "sceneSize", {
    name: "OMC.Settings.SceneSize.Name",
    hint: "OMC.Settings.SceneSize.Hint",
    scope: "world",
    config: true,
    type: String,
    default: "3840x2160",
    choices: Object.fromEntries(Object.keys(SIZES).map(k => [k, k.replace("x", " × ")]))
  });
  game.settings.register(MODULE_ID, "customStyle", {
    name: "OMC.Settings.CustomStyle.Name",
    hint: "OMC.Settings.CustomStyle.Hint",
    scope: "world",
    config: true,
    type: String,
    default: ""
  });
  game.settings.register(MODULE_ID, "lastView", { scope: "client", config: false, type: Object, default: {} });

  registerPinNote();

  game.modules.get(MODULE_ID).api = {
    open: () => MapDialog.open(),
    pinSets,
    toggleSelectedPinsVisible,
    createMapScene,
    regenerateScene,
    syncScenePins,
    syncScenesOfSet
  };
});

// One sync at a time
let syncing = Promise.resolve();
function queueSync(setId) {
  syncing = syncing.then(() => syncScenesOfSet(setId)).catch(err => console.error(err));
  return syncing;
}

// The GM who changed a set brings its scenes' pins up to date
Hooks.on(`${MODULE_ID}.setChanged`, setId => {
  if (game.user.isGM) queueSync(setId);
});

// Scenes made by an earlier version get the pins of this one (their size, icons, links); only notes that differ
// are written
Hooks.once("ready", () => {
  if (game.users?.activeGM?.isSelf) queueSync(null);
});

Hooks.on("getSceneControlButtons", controls => {
  if (!game.user.isGM) return;
  const notes = controls.notes;
  if (!notes?.tools) return;
  notes.tools.openMapsCanvas = {
    name: "openMapsCanvas",
    title: "OMC.Title",
    icon: "fa-solid fa-map-location-dot",
    order: Object.keys(notes.tools).length + 1,
    button: true,
    visible: true,
    onChange: () => MapDialog.open()
  };
  // Notes can be selected on a scene from v14 on
  if (game.release.generation < 14) return;
  notes.tools.omcTogglePins = {
    name: "omcTogglePins",
    title: "OMC.Visibility.ToggleSelected",
    icon: "fa-solid fa-eye-slash",
    order: notes.tools.openMapsCanvas.order + 1,
    button: true,
    visible: true,
    onChange: () => toggleSelectedPinsVisible()
  };
});
