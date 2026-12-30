// One mod in the row. `isBusy` is one that was turned on and is not loaded yet. `icon` is a single character, `path` a picture in its place: lines on a field of 24 by 24.
export type Mod = { name: string; label: string; icon: string; path?: string; isOn: boolean; isBusy?: boolean }

declare module 'claude-code' {
  interface PluginState {
    // The mods that were just turned off here and are loaded for some seconds more, or that cannot be unloaded, since the
    // session has them from a folder. The dock hides what they draw above and beside the message box; a mod that does more
    // reads this and rests: `$.state.get({ plugin: 'mod-dock', key: 'off' })`.
    // `height` is how many lines the dock's own row takes at the top of the panel above the message box, for a mod that lays
    // something over that panel. It takes more while it asks which mods a new project is to have.
    // `page` is the mod whose settings the settings panel shows, or null for the list of all.
    // `tested` is the mod whose test button was pressed or whose setting was changed last, and its settings as the page has them.
    // A mod with a `test` in its dock.json hears of it with a hook on `state.set`.
    'mod-dock': { off: string[]; height: number; page: string | null; seen: string[]; tested: { name: string; values: Record<string, string | number | boolean> } }
  }
}
