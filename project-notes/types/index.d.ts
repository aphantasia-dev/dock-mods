// `edition` names the field: a new one makes the surface draw a fresh field from `text`.
export type Pad = { key: string; text: string; version: number; edition: number }
// `file` is the name of the mod's own copy, `preview` a small JPEG of it in base64.
// `part` is the part of a combined card it belongs to, the last one without it.
export type Picture = { file: string; preview: string; part?: number }
// `original` is what the person wrote, on a card whose `text` Claude rewrote.
// `done` is there once Claude finished a reply to it.
// `parts` are the cards it was combined from, as they were. Its text has theirs with a line --- between them.
export type Card = { id: number; text: string; original?: string; done?: true; images?: Picture[]; parts?: Omit<Card, 'images'>[] }
export type Place = { card: Card; index: number }
// `removed` is the card Undo brings back, and where it stood. After combining or splitting there can be more of them, and
// `made` are the cards that go again.
export type Deck = { key: string; cards: Card[]; version: number; removed: (Place & { more?: Place[]; made?: number[] }) | null }
// The cards put into the message box, those sent since, and those Claude works on: hooks/register.tsx says more.
// What a session tells the others about the cards Claude works on in it: `name` and `host`, the app's own id for it, where
// they are known, and when it said so last.
export type Run = { cardsKey: string; ids: number[]; name?: string; host?: string; at: number }
export type Flow = { used: [number, string][]; sent: [number, { text: string; over?: string }][]; running: number[] }

declare module 'claude-code' {
  interface PluginState {
    'project-notes': { pad: Shaped<Pad>; deck: Shaped<Deck>; isOpen: boolean; isCards: boolean; isAdjusting: boolean; flow: Flow }
  }
}
