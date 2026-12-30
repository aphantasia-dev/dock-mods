import { expect, test } from 'claude-code/testing'

import { heldKeys, hearKeys, tellKeys } from '../hooks/listen'

// The test kit cannot speak as another mod, so this stands for what comes from the one the keys are for.
test('what a mod says is held shows at once and counts only when all is let go', async () => {
  let wants: any
  const took: string[] = [], waits: (() => void)[] = []
  const $ = { ui: { invalidate: () => undefined }, state: { set: async (_: any, value: any) => void (wants = value) }, clock: { sleep: () => new Promise<void>(done => waits.push(done)) } } as any
  const say = (more: object, plugin = 'clock') => tellKeys($, plugin, { id: wants?.id, held: '', isShort: false, isDone: false, ...more })
  const field = (said: string) => hearKeys($, 'clock', said, async keys => void took.push(keys))
  const shown = () => { const { held, isShort } = heldKeys(); return [held, isShort] }

  await field('listen')
  expect(wants.name).toBe('clock')
  await say({ held: 'Alt+X' }, 'timer') // not its field
  await say({ held: 'Alt+X', id: 'old' })
  expect(shown()).toEqual([null, false])
  await say({})
  const typed = field('Ctrl+O') // Claude tells of it as well
  waits.forEach(done => done())
  await typed
  expect(took).toEqual([])
  for (const held of ['Ctrl', 'Ctrl+Shift', 'Ctrl+Shift+F9']) {
    await say({ held })
    expect(shown()).toEqual([held, false])
  }
  await say({ isShort: true })
  expect(shown()).toEqual(['', true])
  const { turn } = heldKeys()
  await say({ held: 'Ctrl+F9', isDone: true })
  expect([took, wants, shown(), heldKeys().turn === turn]).toEqual([['Ctrl+F9'], null, [null, false], false])

  await field('listen')
  await say({ held: 'Alt' })
  await say({ isDone: true }) // given up
  expect([took, wants]).toEqual([['Ctrl+F9'], null])
})
