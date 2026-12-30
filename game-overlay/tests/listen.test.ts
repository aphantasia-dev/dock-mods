import { expect, test } from 'claude-code/testing'

import { listen } from '../hooks/listen'

test('what the window hears for a field is passed on once each, until it is done or given up', async () => {
  const told: any[] = [], asked: string[] = []
  let now = 0
  const one = (more: object) => ({ id: 'a', held: '', isShort: false, isDone: false, ...more })
  const files = [undefined, one({ id: 'old', held: 'O', isDone: true }), '{"id":"a","he', one({}), one({}), one({ held: 'Ctrl' }), one({ held: 'Ctrl+F9' }), one({ held: 'Ctrl+F9', isDone: true }), one({ held: 'S' })]
  const read = async () => { const file = files.shift(); if (file === undefined) throw new Error('ENOENT'); return typeof file === 'string' ? file : JSON.stringify(file) }
  const $ = { clock: { now: async () => now, sleep: async (ms: number) => void (now += ms) }, fs: { read, write: async (path: string, text: string) => void asked.push(`${path} ${text}`) }, state: { set: async (_: any, value: any) => void told.push(value) } } as any
  await listen($, 'C:/live', '')
  expect(asked).toEqual([]) // nobody listens
  await listen($, 'C:/live', 'a')
  expect(told).toEqual([one({}), one({ held: 'Ctrl' }), one({ held: 'Ctrl+F9' }), one({ held: 'Ctrl+F9', isDone: true })])
  await listen($, 'C:/live', '')
  expect(asked).toEqual(['C:/live/ask.json {"id":"a"}', 'C:/live/ask.json {"id":""}'])
  await listen($, 'C:/live', 'b') // no window answers
  expect([told.length, now >= 20_000]).toEqual([4, true])
})
