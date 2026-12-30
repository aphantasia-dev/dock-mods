import type { EngineInterface } from 'claude-code'

import type { Held } from '../types'

export const parse = (text: string | undefined) => { try { return JSON.parse(text ?? '') } catch { return undefined } } // half written, or none
export async function readJson($: EngineInterface, path: string) {
  return parse(await $.fs.read(path).then(String, () => undefined))
}

const LOOK_MS = 20
const KEYS_MS = 20_000 // the window gives up sooner
let asked = ''

// While the settings ask for keys: the window hears which are held and let go, which Claude tells no mod. Without an `id` it stops.
export async function listen($: EngineInterface, folder: string, id: string) {
  if (id === asked) return
  asked = id
  await $.fs.write(`${folder}/ask.json`, JSON.stringify({ id }))
  const until = (await $.clock.now()) + KEYS_MS
  for (let last = ''; id !== '' && asked === id && (await $.clock.now()) < until; await $.clock.sleep(LOOK_MS)) {
    const held: Held | undefined = await readJson($, `${folder}/held.json`)
    if (held?.id !== id || JSON.stringify(held) === last) continue
    last = JSON.stringify(held)
    await $.state.set({ plugin: 'game-overlay', key: 'heldKeys' }, held)
    if (held.isDone) return
  }
}
