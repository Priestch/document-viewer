// @document-kits/shell — framework-free reader chrome for any
// DocumentEngine. Presentation only: the host adapter supplies document
// state (update()/engine events) and owns the commands (engine interface).
//
// NOTE: this module is intentionally free of module-level mutable state.
// The viewer package bundles its own copy (webpack) while engine hosts
// import this source copy; unlike the engine-core registry there is
// deliberately nothing here that needs to be shared across copies.

export { createShell } from "./shell.js";
export { mountShellChrome } from "./chrome.js";
export { mountToolbarControls } from "./controls.js";
export { icon } from "./icons.js";
export { mountOutline } from "./outline.js";
export { mountOverflowMenu } from "./menu.js";
export { mountShortcuts } from "./shortcuts.js";
export { attachKeyNav } from "./keyboard.js";
export { createThemeController } from "./theme.js";
export { createFormatPrefs, createPositionStore } from "./prefs.js";

/** Hook class on every shell root (pairs with shell.css). */
export const SHELL_ROOT_CLASS = "dk-shell";
