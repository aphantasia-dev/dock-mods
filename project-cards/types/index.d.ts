// `file` is the name of the mod's own copy, `preview` a small JPEG of it in base64.
// `part` is the part of a combined card it belongs to, the last one without it.
export type Picture = { file: string; preview: string; part?: number }
// `original` is what the person wrote, on a card whose `text` Claude rewrote.
// `done` is there once Claude finished a reply to it.
// `waits` is what outside holds its work up, such as GitHub, on a card that Claude offered.
// `chat` is the one it was made in, by the app's id, and it goes with it. Without one, as outside the app, it stays.
// `parts` are the cards it was combined from, as they were. Its text has theirs with a line --- between them.
export type Card = { id: number; text: string; original?: string; done?: true; waits?: string; chat?: string; images?: Picture[]; parts?: Omit<Card, 'images'>[] }
export type Place = { card: Card; index: number }
// What Undo takes back, one press each: `was` are the cards that were deleted, moved or changed, as they were and where they
// stood. After combining or splitting, `made` are the ones that go again.
export type Step = { kind: 'deleted' | 'replaced' | 'moved' | 'changed'; was: Place[]; made?: number[] }
// `archive` are the deleted cards, the newest first, and `archived` the version of that list in the store.
export type Deck = { key: string; cards: Card[]; version: number; steps: Step[]; archive: Card[]; archived: number }
// The cards put into the message box, those sent since, and those Claude works on: hooks/register.tsx says more.
// What a session tells the others about the cards Claude works on in it: `name` and `host`, the app's own id for it, where
// they are known, and when it said so last.
export type Run = { cardsKey: string; ids: number[]; name?: string; host?: string; at: number }
export type Flow = { used: [number, string][]; sent: [number, { text: string; over?: string }][]; running: number[] }
// A mod's place in the panel these mods share (hooks/panel.tsx): `label` is its tab's name and `path` the picture on it, and one without a label has none and is
// opened from elsewhere. `pick` is what was opened last and `from` what was open before, null for the panel closed. One mod `holds` the pane. `asked` is when
// the mod started: the others answer by saying theirs once more. One that `opens` has a
// button for the whole panel, so the others need none of their own.
export type Tab = { label?: string; path?: string; place: number; isOn: boolean; pick: { name: string | null; at: number; from?: string }; holds: boolean; asked?: number; isPlaced?: boolean; isShown?: boolean; opens?: boolean }

declare module 'claude-code' {
  interface PluginState {
    'project-cards': { deck: Shaped<Deck>; tab: Tab; isAdjusting: boolean; flow: Flow }
  }
}
