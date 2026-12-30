import { expect, mock, test } from 'claude-code/testing'

import { register } from '../hooks/register'

const BAND = {
  plugin: 'project-notes',
  component: 'Pane',
  surface: 'desktop',
  requestId: 'mods',
  props: { title: 'Notes', isFocused: true, bodyColumns: 82.45, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const
const START = { cwd: 'D:\\Game', surface: 'desktop', isInteractive: true } as const
const GAME = 'notes:d:/game'

// Stands for the engine: a store the test can also write to, as another session would.
const world = (on: any, entries: Record<string, unknown> = {}) => {
  const clock = mock.clock(on)
  const state = { root: 'D:\\Game', repo: null as null | string, isBroken: false, toasts: [] as string[], onDelete: async () => {} }
  const store = new Map(Object.entries(entries).map(([k, value]) => [k, { value, version: 1 }]))
  on('store.get', (_: any, e: any) => {
    const held = store.get(e.key) ?? { value: undefined, version: 0 }
    return e.isVersioned ? { ...held } : { value: held.value }
  })
  on('store.set', (_: any, e: any) => {
    if (state.isBroken) throw new Error('disk full')
    const version = store.get(e.key)?.version ?? 0
    const want = e.ifVersion
    if (want !== undefined && want !== version) return { value: { isSet: false, version } }
    store.set(e.key, { value: e.value, version: version + 1 })
    return { value: want === undefined ? undefined : { isSet: true, version: version + 1 } }
  })
  on('store.delete', async (_: any, e: any) => {
    await state.onDelete()
    store.delete(e.key)
    return { value: undefined }
  })
  on('session.id', () => ({ value: 's1' }))
  on('session.root', () => ({ value: state.root }))
  on('session.repo', () => ({
    value: state.repo === null ? null : { root: state.repo, remote: null, internal: false, name: null },
  }))
  on('ui.toast', (_: any, e: any) => (state.toasts.push(e.text), { value: undefined }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.end', (_: any, e: any) => ({ sessionId: e.sessionId }))
  return { clock, state, store }
}
const field = async (ui: any) => (await ui.find({ type: 'Input' }))!

test('typing is saved after a pause, under the project', async ($, on) => {
  const { clock, store } = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(OUT)
  await ui.input({ key: (await field(ui)).key, text: 'buy milk\nfix snow', kind: 'change' })
  expect(store.get(GAME)).toBeUndefined()
  await clock.advance(2000)
  expect(store.get(GAME)?.value).toBe('buy milk\nfix snow')
  expect((await field(ui)).props.value).toBe('buy milk\nfix snow')
  await ui.unmount()
})

test('each project shows its own notes, a worktree its project\'s', async ($, on) => {
  const { clock, state } = world(on, { [GAME]: 'game', 'notes:d:/pay': 'pay' })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect((await field(ui)).props.value).toBe('game')
  state.root = 'D:\\Pay'
  await clock.advance(1000)
  expect((await field(ui)).props.value).toBe('pay')
  state.root = 'D:\\worktrees\\x'
  state.repo = 'D:/Game'
  await clock.advance(1000)
  expect((await field(ui)).props.value).toBe('game')
  await ui.unmount()
})

test('Enter saves at once and draws a fresh field holding the text', async ($, on) => {
  const { store } = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const before = await field(ui)
  await ui.input({ key: before.key, text: 'keep me', kind: 'submit' })
  const after = await field(ui)
  expect(store.get(GAME)?.value).toBe('keep me')
  expect(after.props.value).toBe('keep me')
  expect(after.key === before.key).toBe(false)
  await ui.unmount()
})

test('another session\'s edit shows up, and a clash keeps both texts', async ($, on) => {
  const { clock, store } = world(on, { [GAME]: 'one' })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  store.set(GAME, { value: 'two', version: 5 })
  await clock.advance(1000)
  expect((await field(ui)).props.value).toBe('two')

  await ui.input({ key: (await field(ui)).key, text: 'mine', kind: 'change' })
  store.set(GAME, { value: 'theirs', version: 9 })
  await clock.advance(2000)
  expect(store.get(GAME)?.value).toBe('theirs\n\nmine')
  expect((await field(ui)).props.value).toBe('theirs\n\nmine')
  await ui.unmount()
})

test('a survey keeps the band', async ($, on) => {
  world(on)
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...ROW, props: { ...ROW.props, hasSurvey: true } })
  expect((await ui.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
  await ui.unmount()
})

test('closing the session saves what was just typed', async ($, on) => {
  const { store } = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.input({ key: (await field(ui)).key, text: 'last words', kind: 'change' })
  await $.session.end({ reason: 'other', sessionId: 's', resume: { id: 's' } })
  expect(store.get(GAME)?.value).toBe('last words')
  await ui.unmount()
})

test('editing a note longer than the field keeps its end', async ($, on) => {
  const { store } = world(on, { [GAME]: 'a'.repeat(16384) + 'THE END' })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const shown = await field(ui)
  expect((shown.props.value as string).length).toBe(16384) // the field's limit
  await ui.input({ key: shown.key, text: 'short', kind: 'submit' })
  expect(store.get(GAME)?.value).toBe('shortTHE END')
  await ui.unmount()
})

test('deleting everything is saved, and the field stays the same one', async ($, on) => {
  const { clock, store } = world(on, { [GAME]: 'old' })
  await $.session.start(START)
  const ui = await $.ui.mount(OUT)
  const before = await field(ui)
  await ui.input({ key: before.key, text: '', kind: 'change' })
  await clock.advance(2000)
  expect(store.get(GAME)?.value).toBe('')
  expect((await field(ui)).props.value).toBe('')
  expect((await field(ui)).key).toBe(before.key) // the same field, so the cursor stays
  await ui.unmount()
})

const status = async (ui: any) => (await ui.find({ type: 'Text', text: /^(Saved|Saving…|Not saved)$/ }))?.text

test('the status follows typing, saving and a failed save', async ($, on) => {
  const { clock, state, store } = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const { key } = await field(ui)
  expect(await status(ui)).toBe('Saved')
  await ui.input({ key, text: 'milk', kind: 'change' })
  expect(await status(ui)).toBe('Saving…')
  expect((await field(ui)).props.value).toBe('') // drawn as before, so the app keeps the typed text
  await clock.advance(2000)
  expect(await status(ui)).toBe('Saved')

  state.isBroken = true
  await ui.input({ key, text: 'milk, eggs', kind: 'change' })
  await clock.advance(2000)
  expect(await status(ui)).toBe('Not saved')
  state.isBroken = false
  await clock.advance(1000)
  expect(await status(ui)).toBe('Saved')
  expect(store.get(GAME)?.value).toBe('milk, eggs')
  await ui.unmount()
})

test('nonstop typing is backed up without a redraw, then saved without a false clash', async ($, on) => {
  const { clock, store } = world(on, { [GAME]: 'old' })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const { key } = await field(ui)
  for (let i = 1; i <= 7; i++) {
    await ui.input({ key, text: 'x'.repeat(i), kind: 'change' })
    await clock.advance(1000)
    expect(store.get(GAME)?.value).toBe(i < 5 ? 'old' : 'xxxxx')
  }
  expect((await field(ui)).props.value).toBe('old')
  expect(await status(ui)).toBe('Saving…')
  await clock.advance(1000)
  expect(store.get(GAME)?.value).toBe('xxxxxxx')
  expect(await status(ui)).toBe('Saved')
  expect((await field(ui)).key).toBe(key)
  await ui.unmount()
})

test('another session\'s edit after a backup is kept too', async ($, on) => {
  const { clock, store } = world(on, { [GAME]: 'old' })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const { key } = await field(ui)
  for (let i = 1; i <= 5; i++) {
    await ui.input({ key, text: 'x'.repeat(i), kind: 'change' })
    await clock.advance(1000)
  }
  store.set(GAME, { value: 'theirs', version: 9 })
  await ui.input({ key, text: 'mine', kind: 'change' })
  await clock.advance(2000)
  expect(store.get(GAME)?.value).toBe('theirs\n\nmine')
  await ui.unmount()
})

const IN = BAND
const OUT = { ...BAND, props: { ...BAND.props, isFocused: false } }

test('a save leaves the notes field alone while the cursor is in it', async ($, on) => {
  const { clock, store } = world(on, { [GAME]: 'old' })
  await $.session.start(START)
  const ui = await $.ui.mount(IN)
  const key = (await field(ui)).key
  await ui.input({ key, text: 'old and new', kind: 'change' })
  await clock.advance(2000)
  expect(store.get(GAME)?.value).toBe('old and new')
  expect((await field(ui)).key).toBe(key)
  expect((await field(ui)).props.value).toBe('old') // as drawn before, so the app keeps what was typed
  await ui.input({ key, text: 'old and newer', kind: 'change' })
  await ui.unmount()
  const back = await $.ui.mount(OUT) // not saved yet
  expect((await field(back)).props.value).toBe('old and newer')
  await back.unmount()
})

const withKey = async (ui: any, start: string) => (await ui.findAll({ type: 'Button' })).filter((b: any) => String(b.props.key).startsWith(start))

const ROW = {
  plugin: 'project-notes',
  component: 'AbovePrompt',
  surface: 'desktop',
  requestId: 'band',
  props: { hasSurvey: false, isWorking: false, maxRows: 20, bodyColumns: 80, scroll: { offset: 0, bodyRows: 19 }, view: {} },
} as const
// Stands for the app's panes, and for the mod that switches mods off.
const panes = (on: any, has: { off?: string[]; isPlaced?: boolean } = {}) => {
  const did: string[] = []
  const seat = { isOpen: false, isPlaced: has.isPlaced ?? true, off: has.off ?? [] }
  on('ui.panes', () => ({ value: seat.isOpen ? [{ id: 'mods', title: 'Notes', isShown: true, isFocused: false, isPlaced: seat.isPlaced }] : [] }))
  on('ui.open', (_: any, e: any) => {
    did.push(`open ${e.id}`)
    seat.isOpen = true
    return { value: seat.isPlaced ? { isPlaced: true } : { isPlaced: false, reason: 'narrow' } }
  })
  on('ui.close', (_: any, e: any) => {
    did.push(`close ${e.id}`)
    seat.isOpen = false
    return { value: undefined }
  })
  on('state.get', { plugin: 'mod-dock' }, () => ({ value: { value: seat.off, version: 1 } }))
  return { did, seat }
}

test('the pane is there if it was left open, and the row with its button only while it is not', async ($, on) => {
  const { clock, store } = world(on, { isOpen: false })
  const { did, seat } = panes(on)
  await $.session.start(START)
  await clock.advance(3000)
  expect(did).toEqual(['close cards', 'close project-notes'])
  const row = await $.ui.mount(ROW)
  await row.press({ key: 'open' })
  expect(did).toEqual(['close cards', 'close project-notes', 'open mods'])
  expect(store.get('isOpen')?.value).toBe(true)
  await clock.advance(1000)
  expect((await withKey(row, 'open')).length).toBe(0)
  seat.isOpen = false // as after a restart
  await clock.advance(2000)
  expect(did).toEqual(['close cards', 'close project-notes', 'open mods', 'open mods'])
  await row.unmount()
})

test('where there is no room the row stays, and it says so', async ($, on) => {
  const { clock, state } = world(on, { isOpen: false })
  panes(on, { isPlaced: false })
  await $.session.start(START)
  const row = await $.ui.mount(ROW)
  expect((await withKey(row, 'open')).length).toBe(0) // not before it looked, or the row would flash up after every restart
  await clock.advance(1000)
  await row.press({ key: 'open' })
  await clock.advance(1000)
  expect(state.toasts).toEqual(['The notes found no room beside the chat'])
  expect((await withKey(row, 'open')).length).toBe(1)
  await row.unmount()
})

test('switched off the pane closes, and is back once the mod is on again', async ($, on) => {
  const { clock, store } = world(on, { isOpen: true })
  const { did, seat } = panes(on)
  await $.session.start(START)
  await clock.advance(1000)
  const ui = await $.ui.mount(BAND)
  await ui.input({ key: (await field(ui)).key, text: 'half a note', kind: 'change' })
  seat.off = ['project-notes']
  await clock.advance(1000)
  await clock.advance(3000)
  expect(did).toEqual(['close cards', 'close project-notes', 'open mods', 'close mods'])
  expect((store.get(GAME)?.value as string)).toBe('half a note')
  seat.off = []
  await clock.advance(1000)
  expect(did).toEqual(['close cards', 'close project-notes', 'open mods', 'close mods', 'open mods'])
  await ui.unmount()
})

test('the command opens and closes the pane, and it stays that way', async ($, on) => {
  const { clock, store } = world(on, { isOpen: false })
  const { did, seat } = panes(on)
  await $.session.start(START)
  await clock.advance(1000)
  const run = async (args: string) => (await $.command.run({ command: 'notes', args } as any)).text
  expect(await run('open')).toContain('open beside the chat')
  expect([seat.isOpen, store.get('isOpen')?.value]).toEqual([true, true])
  const row = await $.ui.mount(ROW)
  expect((await withKey(row, 'open')).length).toBe(0)
  expect(await run(' Close ')).toContain('closed')
  await clock.advance(5000)
  expect([seat.isOpen, store.get('isOpen')?.value]).toEqual([false, false])
  expect((await withKey(row, 'open')).length).toBe(1)
  expect(did).toEqual(['close cards', 'close project-notes', 'open mods', 'close mods'])
  expect(await run('cards')).toContain('does not know "cards"')
  expect(await run('')).toContain('open beside the chat')
  seat.isPlaced = false
  expect(await run('open')).toContain('no room')
  await row.unmount()
})

test('the command adds to the notes, also to what is just being typed', async ($, on) => {
  const { store } = world(on)
  panes(on)
  await $.session.start(START)
  const run = async (args: string) => (await $.command.run({ command: 'notes', args } as any)).text
  expect(await run('add')).toContain('/notes add Buy milk')
  const start = store.get(GAME)?.value ?? ''
  const with_ = (text: string) => (start === '' ? text : `${start}\n${text}`)
  expect(await run('Add Buy  Milk')).toBe('It is added at the end of your notes.')
  expect(store.get(GAME)?.value).toBe(with_('Buy  Milk'))
  const ui = await $.ui.mount(BAND)
  await ui.input({ key: (await field(ui)).key, text: 'typed', kind: 'change' })
  await run('add eggs')
  expect(store.get(GAME)?.value).toBe('typed\neggs')
  expect((await field(ui)).props.value).toBe('typed\neggs')
  await ui.unmount()
})

test('closing with the command keeps what was just typed', async ($, on) => {
  const { store } = world(on)
  panes(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.input({ key: (await field(ui)).key, text: 'not lost', kind: 'change' })
  await $.command.run({ command: 'notes', args: 'close' } as any)
  expect(store.get(GAME)?.value).toBe('not lost')
  await ui.unmount()
})

test('the panel of the version with cards goes away', async ($, on) => {
  world(on)
  const { did } = panes(on)
  await $.session.start(START)
  expect(did).toEqual(['close cards', 'close project-notes'])
})

test('turned off in the toolbar and still loaded, its command does nothing and says so', async ($, on) => {
  on('state.get', { plugin: 'mod-dock', key: 'off' } as any, () => ({ value: { value: ['project-notes'], version: 1 } }))
  const answer = await $.command.run({ command: 'notes', args: 'open' } as any)
  expect(answer.text).toContain('/mods notes')
})

test('updated in an open session, its tab gets what the version before did not have', async ($, on) => {
  world(on)
  panes(on)
  const said: any[] = []
  on('state.get', { plugin: 'project-notes', key: 'tab' } as any, async (_: any, e: any, next: any) => {
    const held = await next(e)
    return held.value.value === undefined ? { value: { ...held.value, value: { label: 'Notes', place: 1, isOn: true, pick: { name: 'project-notes', at: 1 }, holds: false, isPlaced: true } } } : held
  })
  on('state.set', { plugin: 'project-notes', key: 'tab' } as any, (_: any, e: any, next: any) => (said.push(e.value), next(e)))
  await $.session.start(START)
  expect(said.at(-1)?.path).toMatch(/^M/)
})

const SCRATCH = 'C:\\Data\\scratch-workspaces\\a\\scratch-1'
const OLD = 'notes:c:/data/scratch-workspaces/a/scratch-1'
test('the notes of a chat without a folder come along when it moves to a project', async ($, on) => {
  const { clock, state, store } = world(on, { [OLD]: 'buy milk', [GAME]: 'fix snow' })
  state.root = SCRATCH
  await $.session.start(START)
  const ui = await $.ui.mount(OUT)
  expect((await field(ui)).props.value).toBe('buy milk')
  await ui.input({ key: (await field(ui)).key, text: 'buy milk\nand bread', kind: 'change' })
  state.root = 'D:\\Game'
  await clock.advance(4000)
  expect(store.get(GAME)?.value).toBe('fix snow\n\nbuy milk\nand bread')
  expect((await field(ui)).props.value).toBe('fix snow\n\nbuy milk\nand bread')
  expect(store.get(OLD)?.value).toBe('buy milk\nand bread') // for another chat there

  // From one project to another they stay.
  state.root = 'D:\\Other'
  await clock.advance(2000)
  expect(store.get('notes:d:/other')).toBeUndefined()
  await ui.unmount()
})

test('what is typed at the very moment of the move comes along too, once', async ($, on) => {
  const { clock, state, store } = world(on, { [OLD]: 'buy milk' })
  state.root = SCRATCH
  await $.session.start(START)
  const ui = await $.ui.mount(OUT)
  const { key } = await field(ui)
  let typed = 0
  state.onDelete = async () => {
    typed += 1
    await ui.input({ key, text: 'buy milk\nand bread', kind: 'change' })
  }
  state.root = 'D:\\Game'
  await clock.advance(4000)
  expect(typed).toBe(1)
  expect(store.get(GAME)?.value).toBe('buy milk\nand bread')
  expect((await field(ui)).props.value).toBe('buy milk\nand bread')
  await ui.unmount()
})

test('they also come along when the mod was unloaded while the chat moved', async ($, on) => {
  const { store } = world(on, { [OLD]: 'buy milk', 'home:s1': OLD.slice(6) })
  await $.session.start(START)
  expect(store.get(GAME)?.value).toBe('buy milk')
  expect(store.has('home:s1')).toBe(false)
})
