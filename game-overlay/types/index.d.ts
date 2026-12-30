// What the person did with something a mod drew: `key` is the element's, and `act` the name of what the mod gave it for that, such as
// onPress, or `post` for what a Client says. `place` is where it was drawn, Pane or AbovePrompt.
export type Act = { mod: string; place: string; key: string; act: string; value?: unknown }
// How much room the window has for the panel, and for the row above the message box, in lines and characters. `isFocused` while someone types there.
export type Room = { columns: number; rows: number; barColumns: number; isFocused: boolean }
// `folder` is where a mod puts its drawing, as <mod>.json: `{ mod, drawn: { Pane, AbovePrompt } }`, each a tree of `{ type, props, children }`
// or null. It is emptied when the window closes, and `opened` is another one after that.
export type Look = Room & { isOpen: boolean; folder: string; opened: string; acts: Act[] }

// What is held while the settings ask for keys: see `wantsKeys` in the toolbar's types.
export type Held = { id: string; held: string; isShort: boolean; isDone: boolean }

declare module 'claude-code' {
  interface PluginState {
    'game-overlay': { look: Look; heldKeys: Held }
  }
}
