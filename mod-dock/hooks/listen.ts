import type { EngineInterface } from 'claude-code'

// The field for keys that listens. The mod they are for hears of it in `wantsKeys`, and can say in `heldKeys` of its own what is held.
// Without an answer the first complete keys that Claude tells of count.
const ANSWER_MS = 400
let listening: { id: string; name: string; held: string | null; isShort: boolean; take: (keys: string) => Promise<void> } | undefined
let turn = crypto.randomUUID() // another one each time the field stops listening

// What the field shows.
export const heldKeys = () => ({ turn, held: listening?.held ?? null, isShort: listening?.isShort ?? false })

async function want($: EngineInterface, wish: { id: string; name: string } | null) {
  return $.state.set({ plugin: 'mod-dock', key: 'wantsKeys' }, wish)
}
async function end($: EngineInterface, keys = '') {
  const one = listening
  if (!one) return
  listening = undefined
  if (keys) await one.take(keys)
  turn = crypto.randomUUID()
  $.ui.invalidate('ui.render')
  await want($, null)
}

// What the field says: listen, stop, or keys it was told of.
export async function hearKeys($: EngineInterface, name: string, said: string, take: (keys: string) => Promise<void>) {
  if (said === 'listen') {
    listening = { id: crypto.randomUUID(), name, held: null, isShort: false, take }
    return want($, { id: listening.id, name })
  }
  if (said === 'stop') return end($)
  const one = listening
  await $.clock.sleep(ANSWER_MS)
  if (one && listening === one && one.held === null) await end($, said)
}

// What a mod says is held.
export async function tellKeys($: EngineInterface, plugin: string, told: { id?: string; held?: string; isShort?: boolean; isDone?: boolean } | undefined) {
  if (!listening || !told || plugin !== listening.name || told.id !== listening.id) return
  if (told.isDone) return end($, told.held)
  Object.assign(listening, { held: String(told.held), isShort: told.isShort === true })
  $.ui.invalidate('ui.render')
}
