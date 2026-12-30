// `edition` names the field: a new one makes the surface draw a fresh field from `text`.
export type Pad = { key: string; text: string; version: number; edition: number }
// A mod's place in the panel these mods share (hooks/panel.tsx): `label` is its tab's name and `path` the picture on it, and one without a label has none and is
// opened from elsewhere. `pick` is what was opened last and `from` what was open before, null for the panel closed. One mod `holds` the pane. `asked` is when
// the mod started: the others answer by saying theirs once more. One that `opens` has a
// button for the whole panel, so the others need none of their own.
export type Tab = { label?: string; path?: string; place: number; isOn: boolean; pick: { name: string | null; at: number; from?: string }; holds: boolean; asked?: number; isPlaced?: boolean; isShown?: boolean; opens?: boolean }

declare module 'claude-code' {
  interface PluginState {
    'project-notes': { pad: Shaped<Pad>; tab: Tab }
  }
}
