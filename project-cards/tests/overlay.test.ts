import { expect, test } from 'claude-code/testing'

import { eventOf, inTurn, none, send, tableOf, take } from '../hooks/overlay'
import { SELF } from '../hooks/panel'

const LOOK = { isOpen: true, folder: 'C:/over', opened: '1', columns: 48, rows: 36, barColumns: 60, isFocused: false, acts: [] as any[] }

// The test kit cannot speak as another mod, so this stands for what comes from the overlay.
test('the game overlay gets a drawing without what its buttons do, and that is done here', async () => {
  const files: [string, any][] = [], did: unknown[] = []
  const $ = { ui: { invalidate: () => did.push('drawn again') }, fs: { write: async (path: string, text: string) => void files.push([path, JSON.parse(text)]) } } as any
  let label = 'One'
  const look = async (more: Record<string, unknown> = {}, isLate = false) => {
    const now = { ...LOOK, ...more } as any
    inTurn(now, async () => {
      did.push(...take($, now))
      const e = eventOf('Pane', now, { 'list.tsx': () => 'the list' }) as any
      const { Box, Button, Input, Client } = tableOf(e) as any
      const tree = Box({ children: [
        Button({ key: 'a', label, onPress: () => did.push('pressed'), children: ['A'] }),
        Input({ key: 'b', value: 'typed', onInput: (value: string) => did.push(value) }),
        Input({ key: 'c', secret: true, value: 'hidden' }),
        Client({ key: 'd', module: './list.tsx', props: { cards: [1] } }),
      ] })
      if (now.isOpen) await send($, now, { Pane: tree, AbovePrompt: null })
    })
    if (!isLate) for (let i = 0; i < 20; i++) await none()
  }
  await look()
  const [path, { mod, drawn }] = files[0]!
  expect([path, mod]).toEqual([`C:/over/${SELF}.json`, SELF])
  expect(drawn.Pane.children.map((one: any) => one.props)).toEqual([
    { key: 'a', label: 'One' },
    { key: 'b', value: 'typed' },
    { key: 'c', secret: true }, // a password stays out of the file
    { key: 'd', module: expect.stringContaining('list.tsx'), props: { cards: [1] }, source: "() => 'the list'" },
  ].map(one => ('source' in one ? { ...one, source: expect.stringContaining('the list') } : one)))
  expect(did).toEqual(['drawn again'])

  did.length = 0
  await look()
  expect(files).toHaveLength(1) // nothing new
  label = 'Two'
  const act = { mod: SELF, place: 'Pane' }
  await look({ acts: [{ ...act, key: 'a', act: 'onPress' }, { ...act, key: 'b', act: 'onInput', value: 'x' }, { ...act, key: 'd', act: 'post', value: 3 }, { ...act, key: 'gone', act: 'onPress' }, { ...act, mod: 'another', key: 'a', act: 'onPress' }] })
  expect(did).toEqual(['pressed', 'x', { plugin: SELF, component: 'Pane', element: 'd', data: 3 }])
  expect(files).toHaveLength(2)
  await look({ opened: '2' }) // its folder is emptied when it closes
  expect(files).toHaveLength(3)

  label = 'Three'
  void look({}, true) // another one comes before this one's turn: only the last is written
  await look({ opened: '2' })
  expect(files).toHaveLength(4)
  await look({ isOpen: false })
  expect(files).toHaveLength(4)
})
