import { loc, MODULE_ID, SIZES } from "./constants.mjs";
import { MapDialog } from "./map-dialog.mjs";
import { registerExtrasSettings } from "./osm-extras.mjs";
import { registerPinLayer, removeOldPinNotes } from "./pin-layer.mjs";
import * as pinSets from "./pin-sets.mjs";
import { registerSearchSettings } from "./place-search.mjs";
import { createMapScene, regenerateScene } from "./scene-builder.mjs";
import * as themes from "./themes.mjs";
import { registerTypeFilter } from "./type-filter.mjs";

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
  registerExtrasSettings();
  registerSearchSettings();
  game.settings.register(MODULE_ID, "lastView", { scope: "client", config: false, type: Object, default: {} });
  // Which of the map window's panels are open: the pins, and the map's details
  game.settings.register(MODULE_ID, "windowPanels", { scope: "client", config: false, type: Object, default: {} });

  registerTypeFilter();
  registerPinLayer();

  game.modules.get(MODULE_ID).api = {
    open: options => MapDialog.open(options),
    pinSets,
    themes,
    createMapScene,
    regenerateScene
  };
});

// Before 0.3.0 the pins were Note documents; the active GM removes them, the module's layer draws the pins now
Hooks.once("ready", () => {
  if (!game.users?.activeGM?.isSelf) return;
  removeOldPinNotes()
    .then(count => count && console.info(`${MODULE_ID} | ${count} pin notes of an earlier version removed`))
    .catch(err => console.error(err));
});

// An adventure imported from a dataset module brings the module's pin sets with it: its scenes get their pins and
// the pins open its journals, which are in the world by now
Hooks.on("importAdventure", async adventure => {
  if (!game.user.isGM) return;
  const owner = game.packs?.get(adventure?.pack)?.metadata?.packageName;
  if (!owner) return;
  for (const entry of pinSets.listModuleDatasets().filter(d => d.module === owner)) {
    try {
      const set = await pinSets.importModuleDataset(entry);
      ui.notifications.info(loc("Import.Done", { name: set.name, count: set.pins.length }));
    } catch (err) {
      console.error(err);
      ui.notifications.error(err.message);
    }
  }
});
