// One mod in the row. `isBusy` is one the app still turns on or off. `icon` is a single character, `path` a picture in its place: lines on a field of 24 by 24.
export type Mod = { name: string; label: string; icon: string; path?: string; isOn: boolean; isBusy?: boolean }
// A mod's place in the panel these mods share (hooks/panel.tsx): `label` is its tab's name and `path` the picture on it, and one without a label has none and is
// opened from elsewhere. `pick` is what was opened last and `from` what was open before, null for the panel closed. One mod `holds` the pane. `asked` is when
// the mod started: the others answer by saying theirs once more. One that `opens` has a
// button for the whole panel, so the others need none of their own.
export type Tab = { label?: string; path?: string; place: number; isOn: boolean; pick: { name: string | null; at: number; from?: string }; holds: boolean; asked?: number; isPlaced?: boolean; isShown?: boolean; opens?: boolean }

declare module 'claude-code' {
  interface PluginState {
    // The mods that are turned off here and still loaded: for some seconds more, for minutes, with `rests` in their
    // dock.json, or for good, since the session has them from a folder. The dock hides what they draw above and beside the message box; a mod that does more
    // reads this and rests: `$.state.get({ plugin: 'mod-dock', key: 'off' })`.
    // `height` is how many lines the dock's own row takes at the top of the panel above the message box, for a mod that lays
    // something over that panel. It takes more while it asks which mods a new project is to have.
    // `page` is the mod whose settings the settings panel shows, or null for the list of all.
    // `tested` is the mod whose test button was pressed or whose setting was changed last, and its settings as the page has them.
    // A mod with a `test` in its dock.json hears of it with a hook on `state.set`.
    // `waiting` is what this mod tells Claude once the mods picked in a new project are there, so that it goes on.
    // `wantsKeys` is the mod whose field for keys listens now, or null. That mod can say what is held in its own state, as often as it changes:
    // `heldKeys: { id, held: 'Ctrl+Shift', isShort, isDone }`. `isDone` comes once all are let go, with none in `held` when it was given up.
    // `isShort` says that they were let go without a key beside Ctrl, Shift and Alt. A mod that says nothing gets the first complete keys pressed.
    'mod-dock': { waiting: string | null; wantsKeys: { id: string; name: string } | null; tab: Tab; off: string[]; height: number; page: string | null; seen: string[]; tested: { name: string; values: Record<string, string | number | boolean> } }
  }
}
