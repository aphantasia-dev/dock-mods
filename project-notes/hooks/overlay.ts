// What this mod draws beside the chat and above the message box, drawn a second time for the game overlay, if that mod is there. This
// file is the same in all of these mods, and none needs the overlay. Under `look` in its `$.state` the overlay says that it shows this
// chat, how much room it has and what the person did there. This mod answers with a file: its drawing. What the buttons in it do stays here.
import type { EngineInterface } from 'claude-code'

import { SELF } from './panel'

// `act` is the name of what the element was given for it, such as onPress, or `post` for what a Client says.
type Act = { mod: string; place: string; key: string; act: string; value?: unknown }
export type Look = { isOpen: boolean; folder: string; opened: string; columns: number; rows: number; barColumns: number; isFocused: boolean; acts: Act[] }
type Place = 'Pane' | 'AbovePrompt'
type Does = Map<string, (value: unknown, e: object) => unknown>

const TYPES = ['Box', 'Text', 'Button', 'Input', 'Select', 'Svg', 'Client']
let isOver = false
let does: Does = new Map() // what the elements last drawn do
let found: Does = new Map()
let written = ''
let last = Promise.resolve()
let newest: Look | undefined
export const none = async () => null // there is nothing beneath

// Whether the overlay shows this chat, and with it the panel, wherever the app is.
export const isInOverlay = () => isOver
// The elements while it is drawn for the overlay, or none: then the app's own are to be taken. The type is for the `??` behind it.
export const tableOf = (e: object) => (e as { table?: undefined }).table

export const inTurn = (look: Look, work: () => Promise<void>) => {
  newest = look
  last = last.then(work).catch(() => undefined)
}

// Does what the person did, and gives back what the mod's Clients said.
export function take($: EngineInterface, look: Look) {
  const mine = look.acts.filter(one => one.mod === SELF)
  // Not waited for: some take as long as the person does.
  for (const { place, key, act, value } of mine) void Promise.resolve(does.get(`${place} ${key} ${act}`)?.(value, {})).catch(() => undefined)
  if (isOver !== look.isOpen) $.ui.invalidate('ui.render')
  isOver = look.isOpen
  found = new Map()
  return mine.filter(one => one.act === 'post').map(({ place, key, value }) => ({ plugin: SELF, component: place, element: key, data: value }))
}

// What the app would ask a drawing with. A Client comes as the text of the function that makes it, one of `sources`, which the overlay runs.
export const eventOf = (component: Place, look: Look, sources: Record<string, () => unknown> = {}) => {
  const element = (type: string) => ({ children, ...given }: Record<string, unknown>) => {
    const props: Record<string, unknown> = {}
    for (const [name, value] of Object.entries(given)) {
      if (typeof value === 'function') found.set(`${component} ${given.key} ${name}`, value as never)
      else if (name !== 'value' || !given.secret) props[name] = value
    }
    if (type === 'Client') props.source = String(sources[String(given.module).split('/').at(-1)!]) // the app writes the module's path anew
    return { type, props, children }
  }
  return {
    surface: 'desktop',
    component,
    table: Object.fromEntries(TYPES.map(type => [type, element(type)])),
    props: { bodyColumns: component === 'Pane' ? look.columns : look.barColumns, scroll: { bodyRows: look.rows }, isFocused: look.isFocused, hasSurvey: false },
  }
}

export async function send($: EngineInterface, look: Look, drawn: Record<Place, unknown>) {
  does = found
  const text = JSON.stringify({ mod: SELF, drawn })
  if (look !== newest || written === look.opened + text) return
  await $.fs.write(`${look.folder}/${SELF}.json`, text)
  written = look.opened + text
}
