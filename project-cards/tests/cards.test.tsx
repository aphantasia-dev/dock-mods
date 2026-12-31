import { expect, mock, test } from 'claude-code/testing'

import { register } from '../hooks/register'

const BAND = {
  plugin: 'project-cards',
  component: 'Pane',
  surface: 'desktop',
  requestId: 'mods',
  props: { title: 'Cards', isFocused: true, bodyColumns: 82.45, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const
const isWindow = (b: any) => b.props.overflow === 'hidden' && /^column/.test(b.props.flexDirection) && b.props.height >= 1
const FIELD_SPACE = 0.8 // over and under the lines of the new card's field
const START = { cwd: 'D:\\Game', surface: 'desktop', isInteractive: true } as const

// The variables of the computer.
let env: Record<string, string> = {}

// Stands for the engine: a store the test can also write to, as another session would.
const world = (on: any, entries: Record<string, unknown> = {}) => {
  const clock = mock.clock(on)
  env = {}
  const state = { reads: 0, root: 'D:\\Game', repo: null as null | string, isBroken: false, box: '', toasts: [] as string[] }
  const store = new Map(Object.entries(entries).map(([k, value]) => [k, { value, version: 1 }]))
  on('store.get', (_: any, e: any) => {
    state.reads += 1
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
  on('store.delete', (_: any, e: any) => {
    store.delete(e.key)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('session.id', () => ({ value: 's1' }))
  on('env.get', (_: any, e: any) => ({ value: env[e.name] }))
  on('session.root', () => ({ value: state.root }))
  on('session.repo', () => ({
    value: state.repo === null ? null : { root: state.repo, remote: null, internal: false, name: null },
  }))
  on('prompt.read', () => ({ value: { text: state.box, cursor: state.box.length } }))
  on('prompt.fill', (_: any, e: any) => {
    state.box = e.mode === 'append' ? state.box + e.text : e.text
    return { isFilled: true, text: state.box, cursor: state.box.length }
  })
  on('ui.toast', (_: any, e: any) => (state.toasts.push(e.text), { value: undefined }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.end', (_: any, e: any) => ({ sessionId: e.sessionId }))
  return { clock, state, store }
}
const field = async (ui: any) => (await ui.find({ type: 'Input' }))!

const CARDS = 'cards:d:/game'
const shownCards = async (ui: any) => (await ui.findAll({ type: 'Button' })).map((b: any) => b.props.key).filter((k: string) => k?.startsWith('delete-'))
// The field for a new card is closed while there are cards.
const write = async (ui: any, text: string, kind = 'change') => {
  if (!(await ui.find({ type: 'Input', key: 'card' }))) await ui.press({ key: 'new' })
  return ui.input({ key: 'card', text, kind })
}
const add = (ui: any, text: string) => write(ui, text, 'submit')
const texts = (store: Map<string, any>) => store.get(CARDS)?.value.map((c: any) => c.text)

test('cards are added on top, blank ones not, and the field empties without losing the next text', async ($, on) => {
  const { store } = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect((await field(ui)).props.value).toBeUndefined()
  await add(ui, 'one')
  expect(await field(ui)).toBeUndefined() // closed again
  await ui.press({ key: 'new' })
  expect((await field(ui)).props).toMatchObject({ value: '', autoFocus: true })
  await ui.input({ key: 'card', text: 't', kind: 'change' })
  expect((await field(ui)).props.value).toBeUndefined() // and leaves what is typed next
  await add(ui, ' two ')
  await add(ui, '   ')
  expect(texts(store)).toEqual(['two', 'one'])
  expect((await shownCards(ui)).length).toBe(2)
  await ui.unmount()
})

const ARCHIVE = `archive:${CARDS}`
const archived = (store: Map<string, any>) => (store.get(ARCHIVE)?.value ?? []).map((c: any) => c.id)
const emptyArchive = async (ui: any) => {
  for (const key of ['archive', 'empty', 'empty-yes', 'archive']) await ui.press({ key })
}

test('Undo goes back one change with each press, without a time limit', async ($, on) => {
  const { clock, store } = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  for (const text of ['c', 'b', 'a']) await add(ui, text)
  expect(await ui.find({ type: 'Button', key: 'undo' })).toBeUndefined() // a new card is no step
  for (const at of [1, 1]) await ui.press({ key: (await shownCards(ui))[at] })
  expect(texts(store)).toEqual(['a'])
  await clock.advance(600_000)
  await add(ui, 'new') // and leaves the ones before it
  await ui.press({ key: 'undo' })
  expect(texts(store)).toEqual(['new', 'c', 'a'])
  await ui.press({ key: 'undo' })
  expect(texts(store)).toEqual(['new', 'b', 'c', 'a'])
  expect(await ui.find({ type: 'Button', key: 'undo' })).toBeUndefined()
  expect(archived(store)).toEqual([]) // both are back
  await ui.unmount()
})

test('cards from another session stay, and a failed save keeps the typed text', async ($, on) => {
  const { clock, state, store } = world(on, { [CARDS]: [{ id: 0, text: 'old' }] })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  store.set(CARDS, { value: [{ id: 1, text: 'theirs' }, { id: 0, text: 'old' }], version: 2 })
  await add(ui, 'mine')
  expect(texts(store)).toEqual(['mine', 'theirs', 'old'])
  store.set(CARDS, { value: [], version: 4 })
  await clock.advance(1000)
  expect(await shownCards(ui)).toEqual([])
  await ui.input({ key: 'card', text: 'l', kind: 'change' })
  state.isBroken = true
  await add(ui, 'lost?')
  expect((await field(ui)).props.value).toBeUndefined()
  await ui.unmount()
})

test('Use puts the card into the message box below what is there, and keeps the card', async ($, on) => {
  const { state, store } = world(on, { [CARDS]: [{ id: 0, text: 'fix the snow' }] })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'use-0' })
  expect(state.box).toBe('fix the snow')
  await ui.press({ key: 'use-0' })
  expect(state.box).toBe('fix the snow\nfix the snow')
  expect(texts(store)).toEqual(['fix the snow'])
  await ui.unmount()
})

const ABC = [{ id: 1, text: 'a' }, { id: 2, text: 'b' }, { id: 3, text: 'c' }]
// One line and the buttons each: a from 0 to 3.4, b from 3.9, c from 7.8.
const at = (type: string, y: number) => ({ type, x: 2, y: Math.floor(y), button: 'left', fine: { x: 2, y }, in: 'list' })

test('a held card moves below or above the others, and the order is kept', async ($, on) => {
  const { store } = world(on, { [CARDS]: ABC })
  await $.session.start(START)
  const ui: any = await $.ui.mount(BAND)
  await ui.resize({ columns: 80, rows: 5, in: 'list' })
  const seen = async () => (await ui.findAll({ type: 'Text', in: 'list' })).map((t: any) => t.text).filter((t: string) => /^[abc]$/.test(t)).join('')
  const keys = async () => (await shownCards(ui)).map((k: string) => k.slice(-1)).join('')
  await ui.pointer(at('down', 0.7))
  await ui.pointer(at('move', 4.6))
  expect(await seen()).toBe('baca') // where it lands, and the held one drawn over the list
  expect(texts(store)).toEqual(['a', 'b', 'c'])
  await ui.pointer(at('up', 4.6))
  expect(texts(store)).toEqual(['b', 'a', 'c'])
  expect(await seen()).toBe('bac')
  expect(await keys()).toBe('213') // the unseen ones over them, which take the clicks
  await ui.pointer(at('down', 8.5)) // c, thrown far above the list
  await ui.pointer(at('move', -30))
  await ui.pointer(at('up', -30))
  expect(texts(store)).toEqual(['c', 'b', 'a'])
  await ui.unmount()
  await $.session.start(START)
  const back = await $.ui.mount(BAND)
  expect(await shownCards(back)).toEqual(['delete-3', 'delete-2', 'delete-1'])
  await back.unmount()
})

test('a click moves nothing, and a move keeps what another session added meanwhile', async ($, on) => {
  const { store } = world(on, { [CARDS]: ABC })
  await $.session.start(START)
  const ui: any = await $.ui.mount(BAND)
  await ui.resize({ columns: 80, rows: 5, in: 'list' })
  await ui.pointer(at('down', 0.7))
  await ui.pointer(at('move', 0.8))
  await ui.pointer(at('up', 0.8))
  expect(store.get(CARDS)?.version).toBe(1)
  await ui.pointer(at('down', 0.7))
  await ui.pointer(at('move', 9))
  store.set(CARDS, { value: [{ id: 4, text: 'theirs' }, ...ABC], version: 2 })
  await ui.pointer(at('up', 9))
  expect(texts(store)).toEqual(['theirs', 'b', 'c', 'a'])
  await ui.unmount()
})

test('without cards the panel still shows, and Use gives the whole of a text too long to be shown', { options: { longCards: 'In full' } }, async ($, on) => {
  const long = 'x'.repeat(150000)
  const { store, state } = world(on, { [CARDS]: [{ id: 0, text: long }, { id: 1, text: 'short' }] })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const drawn = (await ui.findAll({ type: 'Text', in: 'list' })).map((t: any) => t.text)
  expect(drawn).toContain('short')
  expect(drawn.some((t: string) => /^x{10000,}…$/.test(t.replaceAll('\n', '')))).toBe(true)
  await ui.press({ key: 'use-0' })
  expect(state.box).toContain(long)
  await ui.press({ key: 'delete-0' })
  await ui.press({ key: 'delete-1' })
  expect(texts(store)).toEqual([])
  expect(await ui.find({ key: 'list' })).toBeUndefined()
  expect((await field(ui)).key).toBe('card')
  await ui.unmount()
})

const many = (count: number) => Array.from({ length: count }, (_, id) => ({ id, text: `a card with number ${id} and some words so it is long enough` }))
test('many cards are all there, but those far from the pointer drawn by the app', async ($, on) => {
  world(on, { [CARDS]: many(200) })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const listed = async () => (await ui.findAll({ type: 'Text', in: 'list' })).map((t: any) => t.text)
  const byApp = async () => (await ui.findAll({ type: 'Text' })).filter((t: any) => t.text.startsWith('a card') && t.props.color === undefined).length
  const near = async () => (await listed()).filter((t: string) => t.startsWith('a card'))
  const top = await near()
  expect(top.length).toBeGreaterThan(5)
  expect(top[0]).toContain('number 0 ')
  expect((await listed()).filter((t: string) => t === '⠿').length).toBe(200) // each has its handle
  await ui.resize({ columns: 80, rows: 780, in: 'list' })
  await ui.pointer({ type: 'move', x: 2, y: 391, fine: { x: 2, y: 391.7 }, in: 'list' })
  const middle = await near()
  expect(middle.some((t: string) => t.includes('number 100 '))).toBe(true)
  expect(middle.some((t: string) => t.includes('number 0 '))).toBe(false)
  expect(middle.length + (await byApp())).toBeGreaterThanOrEqual(200) // none is missing
  expect((await shownCards(ui)).length).toBe(200)
  await ui.unmount()
})

test('a list that failed is tried again, later each time', async () => {
  // The kit raises no `ui.fault`, and a hook called by hand runs on a copy of the module: this holds the waits alone.
  let heard: any
  register(((event: string, ...rest: any[]) => event === 'ui.fault' && (heard = rest.at(-1))) as any, {} as any)
  const late: { ms: number; run: () => void }[] = []
  let at = 1_000_000
  let redraws = 0
  const engine = { clock: { now: async () => at, after: (ms: number, run: () => void) => late.push({ ms, run }) }, ui: { invalidate: () => (redraws += 1) } }
  const fail = () => heard(engine, {}, async () => ({}))
  for (const wait of [3000, 6000, 12_000, 24_000, 48_000, 60_000, 60_000]) {
    await fail()
    await fail() // the app may tell it twice
    expect(late.map(one => one.ms)).toEqual([wait])
    late.pop()!.run()
  }
  expect(redraws).toBe(14) // away and back, each time
  at += 300_001
  await fail()
  expect(late[0]!.ms).toBe(3000)
})

test('more cards than can be moved still show', async ($, on) => {
  world(on, { [CARDS]: many(1200) })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ key: 'list' })).toBeUndefined()
  const shown = (await shownCards(ui)).length
  expect(shown).toBeGreaterThan(700)
  expect(await ui.find({ type: 'Text', text: `${1200 - shown} more cards, shown once there are fewer` })).toBeTruthy()
  await ui.unmount()
})

test('the new card field grows with the text, shrinks again, and keeps half-typed text over a closing', async ($, on) => {
  const { store } = world(on)
  panes(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND) // 80 columns wide
  const type = (text: string) => ui.input({ key: 'card', text, kind: 'change' })
  const rows = async () => Math.round((await ui.findAll({ type: 'Box' })).find(isWindow).props.height - FIELD_SPACE)
  expect(await rows()).toBe(1)
  await type('short')
  expect(await rows()).toBe(1)
  expect((await field(ui)).props.rows).toBe(4) // three more than the box shows, so what is typed has room while a redraw is late
  await type('a sentence that is a good bit longer than one line of this panel, so it has to need two lines of it')
  expect(await rows()).toBe(2)
  expect((await field(ui)).props.value).toBeUndefined() // so the app keeps the typed text
  await type('x'.repeat(200)) // no spaces to break at
  expect(await rows()).toBe(3)
  await type('b\nc')
  expect(await rows()).toBe(2)
  await type('a\nb\nc\nd\ne\nf\ng')
  expect(await rows()).toBe(7)
  await type('a\n'.repeat(40))
  expect((await field(ui)).props.rows).toBe(19)
  expect(await rows()).toBe(19) // as high as the field: a lower box cuts lines and hides the scrollbar's arrows
  await type('x'.repeat(40))
  for (const args of ['close', 'open']) await $.command.run({ command: 'cards', args } as any)
  expect((await field(ui)).props.value).toBe('x'.repeat(40))
  await ui.press({ key: 'add' })
  expect(texts(store)).toEqual(['x'.repeat(40)])
  await ui.press({ key: 'new' })
  expect(await rows()).toBe(1)
  expect((await field(ui)).props.value).toBe('')
  await ui.unmount()
})

test('the next row of the card field opens near the end of the line, earlier while a key is held, and stays', async ($, on) => {
  world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND) // 80 columns, where 67 times n fits in a line in Segoe UI (measured)
  const clip = async () => (await ui.findAll({ type: 'Box' })).find(isWindow).props
  const rows = async (text: string) => {
    await ui.input({ key: 'card', text, kind: 'change' })
    return Math.round((await clip()).height - FIELD_SPACE)
  }
  const opensAt = async (start: number) => {
    await rows('')
    let count = start
    while ((await rows('n'.repeat(count))) === 1) count++
    return count
  }
  expect(await rows('n')).toBe(1) // not with the first letter
  const paused = await opensAt(50) // the first 50 at once count as pasted, then a few letters
  expect(paused).toBeGreaterThanOrEqual(51)
  expect(paused).toBeLessThanOrEqual(55)
  const held = await opensAt(1) // all letters one by one, as fast as the test runs
  expect(held).toBeLessThan(paused)
  expect(await rows('n'.repeat(held + 1))).toBe(2)
  expect(await rows('n'.repeat(held))).toBe(2) // an older text that came late
  await new Promise(done => setTimeout(done, 450))
  expect(await rows('n'.repeat(held + 2))).toBe(2) // slower now, still open
  expect(await rows('n'.repeat(20))).toBe(1) // deleted
  expect(await rows('n\n')).toBe(2)
  expect((await clip()).overflow).toBe('hidden')
  await ui.unmount()
})

test('deleting never hides the last line, also in the narrower font of Windows', async ($, on) => {
  world(on)
  await $.session.start(START)
  // The panel of the bug report: four lines in Segoe UI, where it is 98 columns wide, less one for the wider buttons.
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 100.45 } })
  const text =
    'Add a Notification mod/feature that you can turn on/off in the vertical window aswell that lets the user know ' +
    'that claude has finished its work in some project. i thought about a little popup in the top right that says ' +
    'Project xxx has finished its work or something like it! This popup should only show up whenever claude isnt in focus'
  for (let more = 8; more >= 0; more--) {
    await ui.input({ key: 'card', text: text + 't'.repeat(more), kind: 'change' })
    expect((await ui.findAll({ type: 'Box' })).find(isWindow)!.props.height).toBe(4.8)
  }
  await ui.unmount()
})

test('deleting closes a row once, and typing the letter again does not open it', async ($, on) => {
  world(on)
  await $.session.start(START)
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 100.45 } })
  const rows = async (text: string) => {
    await ui.input({ key: 'card', text, kind: 'change' })
    return Math.round((await ui.findAll({ type: 'Box' })).find(isWindow)!.props.height - FIELD_SPACE)
  }
  // The bug report: without the e the last row closed, without the h it opened again.
  const text =
    'Add a Notification mod/feature that you can turn on/off in the vertical window aswell that lets the user know ' +
    'that claude has finished its work in some project. i thought about a little popup in the top right that says ' +
    'Project xxx has finished its work or something like it! This popup should only show up whe'
  let open = await rows(text + 'never')
  expect(open).toBe(4)
  let end = text.length
  while (open > 3) {
    const now = await rows(text.slice(0, end--))
    expect(now).toBeLessThanOrEqual(open)
    open = now
  }
  await new Promise(done => setTimeout(done, 450)) // not typing fast
  expect(await rows(text.slice(0, end + 2))).toBe(3)
  for (; end > 170; end--) {
    const now = await rows(text.slice(0, end))
    expect(now).toBeLessThanOrEqual(open)
    open = now
  }
  expect(open).toBe(2)
  await ui.unmount()
})

// What the app draws when the cursor is in the panel, and after it left or the session was opened again.
const IN = BAND
const OUT = { ...BAND, props: { ...BAND.props, isFocused: false } }

test('a half-typed card is back in full after another session and after a restart', async ($, on) => {
  const text = 'a sentence that is a good bit longer than one line of this panel, so it has to need two lines of it'
  const { clock, store } = world(on, { 'card:s1': text })
  await $.session.start(START)
  const height = async (ui: any) => Math.round((await ui.findAll({ type: 'Box' })).find(isWindow).props.height - FIELD_SPACE)
  const first = await $.ui.mount(OUT) // the mod just started
  expect((await field(first)).props.value).toBe(text)
  expect(await height(first)).toBe(2)
  await first.unmount()
  const typing = await $.ui.mount(IN)
  await typing.input({ key: 'card', text: `${text} and more`, kind: 'change' })
  expect((await field(typing)).props.value).toBeUndefined() // never replaced while someone types
  await typing.unmount()
  const back = await $.ui.mount(OUT) // right away, nothing stored yet
  expect((await field(back)).props.value).toBe(`${text} and more`)
  expect(await height(back)).toBe(2)
  await clock.advance(2000)
  expect(store.get('card:s1')?.value).toBe(`${text} and more`)
  await back.press({ key: 'add' })
  expect(store.has('card:s1')).toBe(false)
  expect(await field(back)).toBeUndefined()
  await back.unmount()
})

const claude = (on: any) => {
  const asked: { e: any; answer: (text: string | null) => void }[] = []
  on('model.complete', (_: any, e: any) => {
    return new Promise(done =>
      asked.push({
        e,
        answer: text =>
          done({
            value:
              text === null
                ? { isAnswered: false, reason: 'api-error', status: 529, error: 'overloaded', usage: {} }
                : { isAnswered: true, text, usage: { input_tokens: 1, output_tokens: 9 } },
          }),
      }),
    )
  })
  return asked
}
const settle = async (until: () => unknown) => {
  for (let i = 0; i < 200 && !(await until()); i++) await Promise.resolve()
}
const seenText = async (ui: any) => JSON.stringify(await ui.findAll({ type: 'Text' }))

test('with the switch on Claude rewrites a new card, the tag shows it and gives the own text back', async ($, on) => {
  const { store } = world(on)
  const asked = claude(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.input({ key: 'card', text: 'plain', kind: 'submit' })
  expect(asked.length).toBe(0) // off at first
  await ui.press({ key: 'adjust' })
  expect(store.get('isAdjusting')?.value).toBe(true)

  await ui.press({ key: 'new' })
  const adding = ui.input({ key: 'card', text: 'fix teh login', kind: 'submit' })
  await settle(() => asked.length)
  expect(asked[0]!.e.prompt).toContain('fix teh login')
  const cards = () => store.get('cards:d:/game')?.value as any[]
  expect(cards().map(card => card.text)).toEqual(['fix teh login', 'plain']) // there before the answer
  expect(await seenText(ui)).toContain('Adjusting…')
  asked[0]!.answer('<note>\nFix the login.\n</note>')
  await adding
  expect(cards()[0]).toEqual({ id: cards()[0].id, text: 'Fix the login.', original: 'fix teh login' })
  expect(await seenText(ui)).toContain('Enhanced with AI')
  expect(await seenText(ui)).not.toContain('Adjusting…')

  await ui.press({ key: `original-${cards()[0].id}` })
  expect(cards()[0]).toEqual({ id: cards()[0].id, text: 'fix teh login' })
  expect(await seenText(ui)).not.toContain('Enhanced with AI')
  await ui.press({ key: 'undo' })
  expect(cards().map(card => card.text)).toEqual(['Fix the login.', 'plain'])
  await ui.unmount()
})

test('a card keeps its own text when Claude fails, and stays deleted when it was deleted meanwhile', async ($, on) => {
  const { store } = world(on, { isAdjusting: true })
  const asked = claude(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const cards = () => store.get('cards:d:/game')?.value as any[]
  const failing = ui.input({ key: 'card', text: 'one', kind: 'submit' })
  await settle(() => asked.length)
  asked[0]!.answer(null)
  await failing
  expect(cards()).toEqual([{ id: cards()[0].id, text: 'one' }])
  expect(await seenText(ui)).not.toContain('✦ ')

  await ui.press({ key: 'new' })
  const adding = ui.input({ key: 'card', text: 'two', kind: 'submit' })
  await settle(() => asked.length > 1)
  await ui.press({ key: `delete-${cards()[0].id}` })
  asked[1]!.answer('Two.')
  await adding
  expect(cards().map(card => card.text)).toEqual(['one'])
  await ui.press({ key: 'undo' }) // still there to bring it back
  expect(cards().map(card => card.text)).toEqual(['two', 'one'])
  await ui.unmount()
})

for (const [count, words, original] of [[250, 40, 'x'], [600, 5, 'x'], [250, 40, undefined], [200, 300, undefined], [250, 300, undefined]] as const)
  test(`${count} ${original ? 'rewritten' : 'own'} cards of ${words} words are all drawn`, async ($, on) => {
    const cards = Array.from({ length: count }, (_, at) => ({ id: 140249661546331 + at, text: `card ${at} ${'long '.repeat(words)}`, ...(original && { original }) }))
    world(on, { [CARDS]: cards })
    await $.session.start(START)
    const ui = await $.ui.mount(BAND)
    expect((await shownCards(ui)).length).toBe(count)
    await ui.unmount()
  })

test('a saved card can be adjusted later, and again from the own text', async ($, on) => {
  const { store } = world(on, { [CARDS]: [{ id: 7, text: 'my text' }] })
  const asked = claude(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND) // with the switch off
  const icon = async () => (await ui.findAll({ type: 'Svg', in: 'list' }) as any[])[1]?.props.source // behind the pencil
  const before = await icon()
  expect(before).toContain('<svg')
  for (const [at, answer] of ['First.', 'Second.'].entries()) {
    const adjusting = ui.press({ key: 'adjust-7' })
    await settle(() => asked.length > at)
    await ui.press({ key: 'adjust-7' }) // ignored while Claude is at it
    expect(asked.length).toBe(at + 1)
    expect(asked[at]!.e.prompt).toContain('my text')
    asked[at]!.answer(answer)
    await adjusting
    expect(store.get(CARDS)?.value).toEqual([{ id: 7, text: answer, original: 'my text' }])
  }
  expect(await icon()).not.toBe(before) // now the one for "again"
  await ui.unmount()
})

test('the text of a card can be changed, undone and canceled, and the half-typed new card stays', async ($, on) => {
  const { clock, store } = world(on, { [CARDS]: [{ id: 7, text: 'fix snow' }, { id: 8, text: 'buy milk' }] })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const texts = () => store.get(CARDS)?.value.map((card: any) => card.text)
  await write(ui, 'half')
  await ui.press({ key: 'edit-7' })
  expect((await field(ui)).props).toMatchObject({ key: 'edit-7', value: 'fix snow' })
  await ui.input({ key: 'edit-7', text: 'fix snow and ice', kind: 'change' })
  expect((await field(ui)).props.value).toBeUndefined() // so the app keeps the typed text
  await ui.press({ key: 'cancel' })
  expect((await field(ui)).props).toMatchObject({ key: 'card', value: 'half' })
  expect(texts()).toEqual(['fix snow', 'buy milk'])

  await ui.press({ key: 'edit-7' })
  expect((await field(ui)).props.value).toBe('fix snow')
  await ui.input({ key: 'edit-7', text: '  ', kind: 'submit' }) // a card needs something in it
  expect((await field(ui)).key).toBe('edit-7')
  await ui.input({ key: 'edit-7', text: 'fix ice', kind: 'submit' })
  expect(texts()).toEqual(['fix ice', 'buy milk'])
  expect((await field(ui)).key).toBe('card')
  await ui.press({ key: 'undo' })
  expect(texts()).toEqual(['fix snow', 'buy milk'])

  await ui.press({ key: 'edit-7' })
  await ui.input({ key: 'edit-7', text: 'one', kind: 'change' })
  await ui.press({ key: 'edit-8' }) // saves the first one
  expect(texts()).toEqual(['one', 'buy milk'])
  await ui.input({ key: 'edit-8', text: 'two', kind: 'change' })
  await clock.advance(3000)
  expect(store.get('card-edit:s1')?.value).toMatchObject({ id: 8, text: 'two' })
  await ui.press({ key: 'save' })
  expect(texts()).toEqual(['one', 'two'])
  expect(store.get('card-edit:s1')).toBeUndefined()
  await ui.unmount()
})

test('a half-changed card is back after a restart, and a failed save keeps the text', async ($, on) => {
  const { state, store } = world(on, { [CARDS]: [{ id: 7, text: 'old' }], 'card-edit:s1': { cardsKey: CARDS, id: 7, text: 'new' } })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect((await field(ui)).props).toMatchObject({ key: 'edit-7', value: 'new' })
  state.isBroken = true
  await ui.press({ key: 'save' })
  expect((await field(ui)).key).toBe('edit-7')
  state.isBroken = false
  await ui.press({ key: 'save' })
  expect(store.get(CARDS)?.value).toEqual([{ id: 7, text: 'new' }])
  await ui.unmount()
})

test('a changed text is the own one, also for Claude, and a late answer does not replace it', async ($, on) => {
  const { store } = world(on, { [CARDS]: [{ id: 7, text: 'better', original: 'mine', images: [{ file: 'a.png', preview: 'AAAA' }] }] })
  const asked = claude(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const adjusting = ui.press({ key: 'adjust-7' })
  await settle(() => asked.length > 0)
  await ui.press({ key: 'edit-7' })
  await ui.input({ key: 'edit-7', text: 'better, and more', kind: 'submit' })
  asked[0]!.answer('late')
  await adjusting
  expect(store.get(CARDS)?.value).toEqual([{ id: 7, text: 'better, and more', images: [{ file: 'a.png', preview: 'AAAA' }] }])
  const again = ui.press({ key: 'adjust-7' })
  await settle(() => asked.length > 1)
  expect(asked[1]!.e.prompt).toContain('better, and more')
  asked[1]!.answer(null)
  await again
  await ui.unmount()
})

const LINKS = 'C:/Temp/claude/s/561571426695/scratchpad' // the app's folder for the session s1
// Stands for the disk and for images.ps1, which answers with what is in `next`.
const disk = (on: any, store: Map<string, any>) => {
  const files = new Set<string>()
  const ran: string[][] = []
  const state = { next: [] as string[], answer: undefined as any, hasLinks: true }
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: 'C:\\data' } }))
  on('process.run', (_: any, e: any) => {
    ran.push([...e.argv])
    const folder = e.argv.at(-1)
    if (e.argv[0] === 'powershell.exe') for (const file of state.next) files.add(`${folder}/${file}`)
    const answer = state.answer ?? { images: state.next.map(file => ({ file, preview: 'AAAA' })), skipped: 0 }
    return { value: { exitCode: 0, stdout: JSON.stringify(answer), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const at = (e: any) => e.path.replaceAll('\\', '/')
  env.TEMP = 'C:\\Temp'
  on('fs.copy', (_: any, e: any) => {
    if (!files.has(at({ path: e.from }))) throw new Error('ENOENT')
    files.add(at({ path: e.to }))
    return { value: undefined }
  })
  on('fs.exists', (_: any, e: any) => ({ value: files.has(at(e)) || (state.hasLinks && at(e) === LINKS) }))
  on('fs.remove', (_: any, e: any) => {
    if (!files.delete(at(e))) throw new Error('ENOENT')
    return { value: undefined }
  })
  on('fs.list', (_: any, e: any) => ({
    value: [...files].filter(file => file.startsWith(`${at(e)}/`)).map(file => ({ name: file.slice(at(e).length + 1), kind: 'file', size: 1, mtimeMs: 0, isLink: false })),
  }))
  return { files, ran, state, names: () => [...files].map(file => file.split('/').at(-1)).sort() }
}
const CARD_LIST = 'cards:d:/game'
const press = async (ui: any, key: string) => ui.press({ key: (await ui.find({ type: 'Button', key }))!.key })
const attach = async (ui: any, clock: any, id: number) => {
  await press(ui, `image-${id}`)
  await clock.settle()
}

test('images are added to a card, one can be removed and undone, and Use hands them over', async ($, on) => {
  const { clock, state, store } = world(on, { [CARD_LIST]: [{ id: 7, text: 'look' }, { id: 8, text: 'other' }] })
  const { files, ran, state: next, names } = disk(on, store)
  const read: string[] = []
  on('prompt.submit', (_: any, e: any) => ({ text: e.text, context: e.context }))
  on('prompt.mention', (_: any, e: any) => {
    read.push(e.path)
    return { type: 'file' }
  })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  next.next = ['aaaaaa1.png', 'bbbbbb2.jpg']
  await attach(ui, clock, 7)
  expect(ran).toHaveLength(1) // the file window opens at once
  expect(store.get(CARD_LIST)?.value[0].images.map((image: any) => image.file)).toEqual(['aaaaaa1.png', 'bbbbbb2.jpg'])
  next.next = ['cccccc3.png']
  await attach(ui, clock, 7)
  expect(store.get(CARD_LIST)?.value[0].images).toHaveLength(3)

  await press(ui, 'use-7')
  const folder = `C:/data/${store.get('images')?.value}`
  expect(state.box).toBe('look\n@scratchpad/card-image-1.png @scratchpad/card-image-2.jpg @scratchpad/card-image-3.png')
  const mention = (name: string) => $.prompt.mention({ mention: name, path: `D:/Game/${name}` })
  expect([...files].filter(file => file.startsWith(`${LINKS}/`))).toHaveLength(3) // where the links lead
  await mention('scratchpad/card-image-2.jpg')
  const { context } = (await $.prompt.submit({ text: 'see @scratchpad/card-image-2.jpg and @card-image-9.png', wait: false, origin: { kind: 'composer' } } as any)) as any
  expect(context).toHaveLength(1)
  expect(context[0]).toContain(`@scratchpad/card-image-2.jpg is the image file ${folder}/bbbbbb2.jpg`)
  next.hasLinks = false
  state.box = ''
  await press(ui, 'use-7')
  expect(state.box).toContain(`look\n@"${folder}/aaaaaa1.png" @"`) // a long link opens, too
  await mention('card-image-9.png') // none of the mod's
  await mention('other.png')
  expect(read).toEqual([`${folder}/bbbbbb2.jpg`, 'D:/Game/card-image-9.png', 'D:/Game/other.png'])
  await press(ui, 'open-aaaaaa')
  expect(ran.at(-1)).toEqual(['explorer.exe', `${folder}/aaaaaa1.png`.replaceAll('/', '\\')])

  await press(ui, 'remove-bbbbbb')
  expect(store.get(CARD_LIST)?.value[0].images).toHaveLength(2)
  expect(names()).toHaveLength(6)
  await press(ui, 'undo')
  expect(store.get(CARD_LIST)?.value[0].images.map((image: any) => image.file)).toEqual(['aaaaaa1.png', 'bbbbbb2.jpg', 'cccccc3.png'])
  await clock.advance(20000)
  expect(names()).toHaveLength(6)
  await press(ui, 'remove-bbbbbb')
  await clock.advance(20000)
  expect(names()).toHaveLength(6) // Undo can still need it
  expect(store.get('undo-images:s1')?.value.files).toEqual(['bbbbbb2.jpg'])
  await $.session.end({ sessionId: 's1', reason: 'other' } as any)
  expect(store.has('undo-images:s1')).toBe(false)
  expect(names()).toEqual(['aaaaaa1.png', 'card-image-1.png', 'card-image-3.png', 'cccccc3.png']) // the one for the link too
  await ui.unmount()
})

test('the copies go once neither a card, Undo nor the archive needs them, and no others', async ($, on) => {
  const images = (file: string) => [{ file, preview: 'AAAA' }]
  const { store } = world(on, {
    images: 'images-1',
    [CARD_LIST]: [1, 2, 3, 4].map(id => ({ id, text: `card ${id}`, images: images(`${id}.png`), ...(id === 4 && { original: 'mine' }) })),
    'cards:d:/pay': [{ id: 9, text: 'pay', images: images('9.png') }],
  })
  const { files, names } = disk(on, store)
  for (const id of [1, 2, 3, 4, 9]) files.add(`C:/data/images-1/${id}.png`)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  for (const id of [1, 2, 3]) await press(ui, `delete-${id}`)
  await press(ui, 'original-4') // the own text back keeps the images
  expect(store.get(CARD_LIST)?.value).toEqual([{ id: 4, text: 'mine', images: images('4.png') }])
  expect(names()).toHaveLength(5)

  await press(ui, 'archive')
  await press(ui, 'gone-1')
  expect(names()).toEqual(['2.png', '3.png', '4.png', '9.png'])
  await press(ui, 'restore-2')
  await press(ui, 'archive')
  await press(ui, 'undo') // the text of 4
  await press(ui, 'undo') // 3, since 1 is gone for good and 2 is there already
  expect(await ui.find({ type: 'Button', key: 'undo' })).toBeUndefined()
  expect(store.get(CARD_LIST)?.value.map((card: any) => card.id).sort()).toEqual([2, 3, 4])

  await press(ui, 'delete-3')
  await $.session.end({ sessionId: 's1', reason: 'other' } as any)
  expect(names()).toEqual(['2.png', '3.png', '4.png', '9.png']) // the archive stays
  expect(store.get(ARCHIVE)?.value).toEqual([{ id: 3, text: 'card 3', images: images('3.png') }])
  await ui.unmount()
})

test('the archive is always there, gray while it is empty, and leads back to the cards', async ($, on) => {
  const { store } = world(on, { [CARDS]: [{ id: 1, text: 'Buy milk' }, { id: 2, text: 'Call the shop' }] })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const isGray = async () => (await ui.find({ key: 'archive' }))!.children[0].props.source.includes('opacity:0.5')
  expect(await isGray()).toBe(true)
  expect(await ui.find({ key: 'panel-settings' })).toBeUndefined() // no gear without the mod that has the settings
  await ui.press({ key: 'archive' })
  expect(await ui.find({ type: 'Text', text: /Cards you delete land here/ })).toBeTruthy()
  expect(await ui.find({ type: 'Button', key: 'empty' })).toBeUndefined()
  await ui.press({ key: 'archive' })
  await ui.press({ key: 'delete-1' })
  await ui.press({ key: 'delete-2' })
  expect(await isGray()).toBe(false)
  await ui.press({ key: 'archive' })
  expect((await withKey(ui, 'restore-')).map((one: any) => one.props.key)).toEqual(['restore-2', 'restore-1'])
  await ui.press({ key: 'restore-1' })
  expect([texts(store), archived(store)]).toEqual([['Buy milk'], [2]])
  await ui.press({ key: 'empty' })
  await ui.press({ key: 'empty-no' })
  expect(archived(store)).toEqual([2])
  await ui.press({ key: 'empty' })
  await ui.press({ key: 'empty-yes' })
  expect(archived(store)).toEqual([])
  await ui.press({ key: 'archive' })
  expect(await shownCards(ui)).toEqual(['delete-1'])
  await ui.unmount()
})

test('the archive keeps the last 50 cards, and their images only as long', async ($, on) => {
  const all = Array.from({ length: 60 }, (_, id) => ({ id, text: `card ${id}`, done: true, images: [{ file: `${id}.png`, preview: 'AAAA' }] }))
  const { store } = world(on, { images: 'images-1', [CARDS]: all, [ARCHIVE]: [{ id: 99, text: 'old', images: [{ file: 'old.png', preview: 'AAAA' }] }] })
  const { files, names } = disk(on, store)
  for (const { images } of [...all, { images: [{ file: 'old.png' }] }]) files.add(`C:/data/images-1/${images[0]!.file}`)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'clear' })
  expect(archived(store)).toEqual(all.slice(0, 50).map(card => card.id))
  expect(names()).not.toContain('old.png') // pushed out
  expect(names()).toHaveLength(60) // Undo has all of them
  await ui.press({ key: 'archive' })
  expect(await withKey(ui, 'restore-')).toHaveLength(50)
  await ui.press({ key: 'archive' })
  await ui.press({ key: 'undo' })
  expect(texts(store)).toHaveLength(60)
  expect(archived(store)).toEqual([])
  await ui.unmount()
})

test('the archive keeps fewer cards when they are huge', async ($, on) => {
  const { store } = world(on, { [CARDS]: Array.from({ length: 5 }, (_, id) => ({ id: 200 + id, text: 'x'.repeat(150_000), done: true })) })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'clear' })
  expect(archived(store)).toEqual([200, 201])
  await ui.unmount()
})

test('any row of changes is taken back step by step, at most ten', async ($, on) => {
  const { store } = world(on, { [CARDS]: [1, 2, 3, 4, 5, 6].map(id => ({ id, text: `card ${id}`, ...(id === 2 && { original: 'own' }) })) })
  await $.session.start(START)
  const ui: any = await $.ui.mount(BAND)
  await ui.resize({ columns: 80, rows: 40, in: 'list' })
  const now = () => structuredClone(store.get(CARDS)?.value)
  const press = async (...keys: string[]) => {
    for (const key of keys) await ui.press({ key })
  }
  const change = async (id: number, text: string) => {
    await press(`edit-${id}`)
    await ui.input({ key: `edit-${id}`, text, kind: 'submit' })
  }
  const move = async (from: number, to: number) => {
    await ui.pointer(at('down', from))
    await ui.pointer(at('move', to))
    await ui.pointer(at('up', to))
  }
  const changes = [
    () => press('delete-3'),
    () => change(4, 'first'),
    () => move(0.7, 99),
    () => change(4, 'second'),
    () => press('original-2'),
    () => press('delete-1'),
    () => move(4.6, -30),
    () => press('delete-4'),
    () => change(5, 'third'),
    () => press('delete-2'),
    () => press('delete-5'),
  ]
  const states: unknown[] = []
  for (const one of changes) {
    states.push(now())
    await one()
    expect(now()).not.toEqual(states.at(-1))
  }
  for (const state of states.slice(1).reverse()) {
    await press('undo')
    expect(now()).toEqual(state)
  }
  expect(await ui.find({ type: 'Button', key: 'undo' })).toBeUndefined()
  expect(archived(store)).toEqual([3]) // too long ago for Undo
  await ui.unmount()
})

test('Undo keeps an image that was added to a card since', async ($, on) => {
  const { clock, store } = world(on, { [CARD_LIST]: [{ id: 1, text: 'one' }, { id: 2, text: 'two' }] })
  const { state, names } = disk(on, store)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await press(ui, 'edit-1')
  await ui.input({ key: 'edit-1', text: 'other', kind: 'submit' })
  state.next = ['aaaaaa1.png']
  await attach(ui, clock, 1)
  await press(ui, 'undo')
  expect(store.get(CARD_LIST)?.value[0]).toEqual({ id: 1, text: 'one', images: [{ file: 'aaaaaa1.png', preview: 'AAAA' }] })

  await press(ui, 'combine')
  for (const id of [1, 2]) await press(ui, `pick-${id}`)
  await press(ui, 'join')
  const [{ id }] = store.get(CARD_LIST)?.value
  state.next = ['bbbbbb2.png']
  await press(ui, `image-${id.toString(36)}`)
  await clock.settle()
  await press(ui, 'undo')
  expect(store.get(CARD_LIST)?.value.map((card: any) => [card.id, card.images?.map((image: any) => image.file)])).toEqual([[1, ['aaaaaa1.png', 'bbbbbb2.png']], [2, undefined]])
  expect(names()).toEqual(['aaaaaa1.png', 'bbbbbb2.png'])
  await ui.unmount()
})

test('an archive full of long cards with images is drawn in full', async ($, on) => {
  const images = (id: number) => [1, 2, 3, 4].map(at => ({ file: `${id}-${at}.png`, preview: 'A'.repeat(3000) }))
  const { store } = world(on, { [ARCHIVE]: Array.from({ length: 50 }, (_, id) => ({ id, text: '"ä\\n"'.repeat(1000), images: images(id) })) })
  await $.session.start(START)
  const ui: any = await $.ui.mount(BAND)
  await ui.press({ key: 'archive' })
  expect(await withKey(ui, 'restore-')).toHaveLength(50)
  expect(JSON.stringify(await ui.drawn()).length).toBeLessThan(100_000)
  expect(archived(store)).toHaveLength(50)
  await ui.unmount()
})

test('a deleted card that cannot be archived stays', async ($, on) => {
  const { state, store } = world(on, { [CARDS]: [{ id: 1, text: 'one' }] })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  state.isBroken = true
  await ui.press({ key: 'delete-1' })
  expect(texts(store)).toEqual(['one'])
  expect(state.toasts[0]).toContain('The cards were not changed')
  await ui.unmount()
})

test('what the archive or the Undo of another session needs is not cleared at the start', async ($, on) => {
  const used = (file: string) => [{ file, preview: 'AAAA' }]
  const { clock, store } = world(on, {
    images: 'images-1',
    [`archive:${CARD_LIST}`]: [{ id: 1, text: 'a', images: used('1.png') }],
    'undo-images:s2': { files: ['2.png'], at: 0 },
    'undo-images:s3': { files: ['3.png'], at: -8 * 24 * 3600_000 }, // ended long ago without a word
  })
  const { files, names } = disk(on, store)
  for (const id of [1, 2, 3, 4]) files.add(`C:/data/images-1/${id}.png`)
  await $.session.start(START)
  await clock.advance(61_000)
  expect(names()).toEqual(['1.png', '2.png'])
  expect(store.has('undo-images:s3')).toBe(false)
})

test('copies without a card are cleared a minute after the start, unless a card has them by then', async ($, on) => {
  const { clock, store } = world(on, { images: 'images-1', [CARD_LIST]: [{ id: 1, text: 'one', images: [{ file: '1.png', preview: 'AAAA' }] }] })
  const { files, names } = disk(on, store)
  for (const name of ['1', 'left', 'coming']) files.add(`C:/data/images-1/${name}.png`)
  files.add('C:/data/images-2/theirs.png')
  await $.session.start(START)
  await clock.advance(30000)
  expect(names()).toHaveLength(4)
  store.set('cards:d:/pay', { value: [{ id: 5, text: 'x', images: [{ file: 'coming.png', preview: '' }] }], version: 1 })
  await clock.advance(40000)
  expect(names()).toEqual(['1.png', 'coming.png', 'theirs.png'])
})

test('an image that cannot be kept leaves no copy, and no image or a canceled choice changes nothing', async ($, on) => {
  const { clock, state, store } = world(on, { [CARD_LIST]: [{ id: 7, text: 'look' }] })
  const { state: next, names } = disk(on, store)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  for (const answer of [{ isCanceled: true }, { images: [], skipped: 2 }]) {
    next.answer = answer
    await attach(ui, clock, 7)
  }
  next.answer = undefined
  next.next = ['aaaaaa1.png']
  state.isBroken = true
  await attach(ui, clock, 7)
  state.isBroken = false
  expect(names()).toEqual([])
  expect(store.get(CARD_LIST)?.value).toEqual([{ id: 7, text: 'look' }])
  await ui.unmount()
})

test('images picked for a new card wait for it, also over a restart, and go with it', async ($, on) => {
  const { clock, state, store } = world(on, { images: 'images-1' })
  const { files, state: next, names } = disk(on, store)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  next.next = ['aaaaaa1.png', 'bbbbbb2.png']
  await press(ui, 'image')
  await clock.settle()
  expect(store.get('card-images:s1')?.value).toHaveLength(2)
  expect(store.get(CARD_LIST)).toBeUndefined()
  await press(ui, 'remove-aaaaaa')
  expect(names()).toEqual(['bbbbbb2.png'])

  files.add('C:/data/images-1/left.png')
  await $.session.start(START) // the copies nobody needs go, not these
  await clock.advance(70000)
  expect(names()).toEqual(['bbbbbb2.png'])

  const saved = [{ file: 'bbbbbb2.png', preview: 'AAAA' }]
  state.isBroken = true
  await ui.input({ key: 'card', text: 'look', kind: 'submit' })
  expect(await ui.find({ type: 'Button', key: 'open-bbbbbb' })).toBeDefined() // still there
  state.isBroken = false
  await ui.input({ key: 'card', text: 'look', kind: 'submit' })
  expect(store.get(CARD_LIST)?.value).toMatchObject([{ text: 'look', images: saved }])
  expect(store.get('card-images:s1')).toBeUndefined()
  await add(ui, 'next')
  expect(store.get(CARD_LIST)?.value[0].images).toBeUndefined()
  await clock.advance(20000)
  expect(names()).toEqual(['bbbbbb2.png'])
  await ui.unmount()
})

test('a card can be only an image, and goes with it', async ($, on) => {
  const { clock, state, store } = world(on, { isAdjusting: true, images: 'images-1', 'card-images:s1': [{ file: 'aaaaaa1.png', preview: 'AAAA' }] })
  const { files, names } = disk(on, store)
  const asked = claude(on)
  files.add('C:/data/images-1/aaaaaa1.png')
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await press(ui, 'add')
  const [card] = store.get(CARD_LIST)?.value
  expect(card).toMatchObject({ text: '', images: [{ file: 'aaaaaa1.png' }] })
  const id = card.id.toString(36)
  await press(ui, `adjust-${id}`)
  expect(asked).toHaveLength(0) // nothing to rewrite
  await press(ui, `use-${id}`)
  expect(state.box).toBe('@scratchpad/card-image-1.png')
  await press(ui, 'remove-aaaaaa')
  expect(store.get(CARD_LIST)?.value).toEqual([])
  await press(ui, 'undo')
  expect(store.get(CARD_LIST)?.value).toEqual([card])
  await press(ui, 'remove-aaaaaa')
  expect(names()).toContain('aaaaaa1.png')
  await emptyArchive(ui)
  expect(names()).toEqual([])
  await ui.unmount()
})

test('the list draws the images itself, as many as the app takes, and leaves the rest to it', async ($, on) => {
  const preview = 'A'.repeat(5400)
  const cards = Array.from({ length: 10 }, (_, id) => ({ id, text: `card ${id}`, images: [{ file: `${id}aaaaaa.png`, preview }, { file: `${id}bbbbbb.png`, preview }] }))
  world(on, { images: 'images-1', [CARD_LIST]: cards })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const drawn = async () => (await ui.findAll({ type: 'Svg' })).filter((one: any) => one.props.source.includes('data:image/jpeg')).length
  const inList = async () => (await ui.findAll({ type: 'Svg', in: 'list' })).filter((one: any) => one.props.source.includes('data:image/jpeg')).length
  expect(await inList()).toBeGreaterThan(4)
  expect((await drawn()) + (await inList())).toBe(20)
  await ui.unmount()
})

test('cards are combined in the order they were picked, stay visible as parts, and split again', async ($, on) => {
  const { store } = world(on, {
    [CARDS]: [{ id: 1, text: 'one', images: [{ file: 'aaaaaa1.png', preview: 'AAAA' }] }, { id: 2, text: 'two' }, { id: 3, text: 'three' }, { id: 4, text: 'four' }],
  })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const before = store.get(CARDS)?.value
  await ui.press({ key: 'combine' })
  expect((await ui.findAll({ type: 'Input' })).length).toBe(0)
  await ui.press({ key: 'pick-3' })
  await ui.press({ key: 'join' }) // one card is not enough
  expect(texts(store)).toEqual(['one', 'two', 'three', 'four'])
  await ui.press({ key: 'pick-2' })
  await ui.press({ key: 'pick-1' })
  await ui.press({ key: 'pick-2' }) // and out again
  await ui.press({ key: 'join' })
  expect(texts(store)).toEqual(['three\n---\none', 'two', 'four'])
  const [made] = store.get(CARDS)?.value
  expect(made.images).toEqual([{ file: 'aaaaaa1.png', preview: 'AAAA', part: 1 }])
  expect(await seenText(ui)).toContain('2 cards combined')

  await ui.press({ key: 'undo' })
  expect(store.get(CARDS)?.value).toEqual(before)

  await ui.press({ key: 'combine' })
  await ui.press({ key: 'pick-3' })
  await ui.press({ key: 'pick-1' })
  await ui.press({ key: 'join' })
  const id = store.get(CARDS)?.value[0].id
  await ui.press({ key: `edit-${id}` })
  await ui.input({ key: `edit-${id}`, text: 'three!\n---\none', kind: 'submit' }) // a change stays with its part
  await ui.press({ key: `split-${id}` })
  expect(texts(store)).toEqual(['three!', 'one', 'two', 'four'])
  expect(store.get(CARDS)?.value[1]).toEqual(before[0])
  await ui.press({ key: 'undo' })
  expect(texts(store)).toEqual(['three!\n---\none', 'two', 'four'])

  // A combined card brings its parts.
  await ui.press({ key: 'combine' })
  await ui.press({ key: `pick-${id}` })
  await ui.press({ key: 'pick-4' })
  await ui.press({ key: 'join' })
  expect(texts(store)).toEqual(['three!\n---\none\n---\nfour', 'two'])
  expect(await seenText(ui)).toContain('3 cards combined')
  await ui.unmount()
})

test('a combined card Claude made one text of still splits into the own cards', async ($, on) => {
  const { store } = world(on, { [CARDS]: [{ id: 1, text: 'one' }, { id: 2, text: 'two\n---\nlines' }] })
  const asked = claude(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'combine' })
  await ui.press({ key: 'pick-1' })
  await ui.press({ key: 'pick-2' })
  await ui.press({ key: 'join' })
  const id = store.get(CARDS)?.value[0].id
  expect(texts(store)).toEqual(['one\n---\ntwo\n----\nlines']) // a line of its own does not become a part
  void ui.press({ key: `adjust-${id}` })
  await settle(() => asked.length === 1)
  expect(asked[0]!.e.system).toContain('combined from several notes')
  asked[0]!.answer('one and two')
  await settle(() => texts(store)[0] === 'one and two')
  expect(await seenText(ui)).toContain('2 cards combined')
  await ui.press({ key: `split-${id}` })
  expect(texts(store)).toEqual(['one', 'two\n----\nlines'])
  await ui.unmount()
})

test('+ opens and closes the new card field, and what was typed waits in it', async ($, on) => {
  world(on, { [CARDS]: ABC })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect(await field(ui)).toBeUndefined()
  await write(ui, 'half')
  await ui.press({ key: 'new-close' })
  expect(await field(ui)).toBeUndefined()
  await ui.press({ key: 'edit-2' })
  await ui.input({ key: 'edit-2', text: 'bb', kind: 'change' })
  await ui.press({ key: 'new' }) // saves the change first
  expect((await field(ui)).props).toMatchObject({ key: 'card', value: 'half' })
  expect(await seenText(ui)).toContain('bb')
  await ui.press({ key: 'combine' })
  expect(await field(ui)).toBeUndefined()
  await ui.press({ key: 'new' })
  expect((await field(ui)).props.value).toBe('half')
  await ui.unmount()
})

test('a used card has a light from when Claude gets to it until the reply ends', async ($, on) => {
  const { clock, state, store } = world(on, {
    images: 'images-1',
    [CARDS]: [{ id: 1, text: 'Make the save button bigger' }, { id: 2, text: 'Buy milk' }, { id: 3, text: 'Call the shop', images: [{ file: 'cccccc3.png', preview: 'AAAA' }] }],
  })
  const { files, names } = disk(on, store)
  files.add('C:/data/images-1/cccccc3.png')
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_: any, e: any) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const lights = async () => (await ui.findAll({ type: 'Svg', in: 'list' })).filter((one: any) => one.props.alt === 'Running').length
  const typed = (text: string, turnId?: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' }, ...(turnId && { turnId }) } as any)
  const start = (turnId: string, text: string) => $.turn.start({ turnId, text })
  const step = async (turnId: string, index: number, agentId?: string) => {
    for await (const _ of $.turn.step({ turnId, index, model: 'm', messageCount: 1, ...(agentId && { agentId }) } as any)) void _
  }
  const end = (turnId: string, agentId?: string) =>
    $.turn.complete({ turnId, answer: '', durationMs: 1, isAborted: false, reason: 'answer', ...(agentId && { agentId }) } as any)

  await ui.press({ key: 'use-1' })
  expect(await lights()).toBe(0) // only in the box so far
  await typed('something else')
  await start('t0', 'something else')
  expect(await lights()).toBe(0)
  await end('t0')
  await $.prompt.submit({ text: state.box, wait: false, origin: { kind: 'plugin', name: 'other' } } as any)
  await start('t0b', state.box)
  expect(await lights()).toBe(0) // written by a mod
  await end('t0b')
  await $.prompt.submit({ text: `${state.box}, please, and also blue`, wait: false, origin: { kind: 'plugin', name: 'overlay', asUser: true } } as any)
  await start('t1', state.box)
  expect(await lights()).toBe(1)
  await end('sub', 'agent') // a subagent's reply is not Claude's own
  expect(await lights()).toBe(1)

  // Sent during a reply, the other one waits for its next step.
  state.box = ''
  await ui.press({ key: 'use-2' })
  await typed(state.box, 't1')
  expect(await lights()).toBe(1)
  await step('t1', 1)
  expect(await lights()).toBe(2)
  await end('t1')
  expect(await lights()).toBe(0)

  // Or for the next reply, when this one ends first.
  state.box = ''
  await ui.press({ key: 'use-2' })
  await typed(state.box, 't2')
  await end('t2')
  await start('t3', 'an answer to something')
  await step('t3', 1)
  expect(await lights()).toBe(0)
  await end('t3')
  await start('t4', 'Buy milk')
  expect(await lights()).toBe(1)
  await end('t4')
  expect(await lights()).toBe(0)

  // Both are done then. Not one that was stopped, and the person can say otherwise, change it or delete them all at once.
  const doneOnes = () => (store.get(CARDS)?.value as any[]).map(card => !!card.done)
  expect(doneOnes()).toEqual([true, true, false])
  state.box = ''
  await ui.press({ key: 'use-3' })
  await typed(state.box)
  await start('t5', state.box)
  await $.turn.complete({ turnId: 't5', answer: '', durationMs: 1, isAborted: true, reason: 'aborted' } as any)
  expect(await lights()).toBe(0)
  expect(doneOnes()).toEqual([true, true, false])
  await ui.press({ key: 'done-1' })
  expect(doneOnes()).toEqual([false, true, false])
  state.box = ''
  await ui.press({ key: 'use-3' })
  await typed(state.box)
  await start('t6', state.box)
  await end('t6')
  expect(doneOnes()).toEqual([false, true, true])
  const before = store.get(CARDS)?.value
  await ui.press({ key: 'clear' })
  expect(texts(store)).toEqual(['Make the save button bigger'])
  expect(await ui.find({ type: 'Button', key: 'clear' })).toBeUndefined()
  expect(names()).toEqual(['card-image-1.png', 'cccccc3.png']) // Undo can still need it
  await ui.press({ key: 'undo' })
  expect(store.get(CARDS)?.value).toEqual(before)
  await ui.press({ key: 'edit-2' })
  await ui.input({ key: 'edit-2', text: 'Buy milk and bread', kind: 'submit' })
  expect(doneOnes()).toEqual([false, false, true])
  await ui.press({ key: 'clear' })
  await emptyArchive(ui)
  expect(names()).toEqual([])
  await ui.unmount()
})

const withKey = async (ui: any, start: string) => (await ui.findAll({ type: 'Button' })).filter((b: any) => String(b.props.key).startsWith(start))

test('a view with more text than the app draws says how many cards are missing', async ($, on) => {
  world(on, { [CARDS]: Array.from({ length: 260 }, (_, id) => ({ id: id + 1, text: 'x'.repeat(1000) })) })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: /more cards?, shown once/ })).toBeTruthy()
  await ui.unmount()
})

const ROW = {
  plugin: 'project-cards',
  component: 'AbovePrompt',
  surface: 'desktop',
  requestId: 'band',
  props: { hasSurvey: false, isWorking: false, maxRows: 20, bodyColumns: 80, scroll: { offset: 0, bodyRows: 19 }, view: {} },
} as const
// Stands for the app's panes, and for the mod that switches mods off.
const panes = (on: any, has: { off?: string[]; isPlaced?: boolean } = {}) => {
  const did: string[] = []
  const seat = { isOpen: false, isPlaced: has.isPlaced ?? true, off: has.off ?? [] }
  on('ui.panes', () => ({ value: seat.isOpen ? [{ id: 'mods', title: 'Cards', isShown: true, isFocused: false, isPlaced: seat.isPlaced }] : [] }))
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
  const { clock, store } = world(on, { isOpen: false, [CARDS]: ABC })
  const { did, seat } = panes(on)
  await $.session.start(START)
  await clock.advance(3000)
  expect(did).toEqual(['close project-cards'])
  const row = await $.ui.mount(ROW)
  await row.press({ key: 'open' })
  expect(did).toEqual(['close project-cards', 'open mods'])
  expect(store.get('isOpen')?.value).toBe(true)
  await clock.advance(1000)
  expect((await withKey(row, 'open')).length).toBe(0)
  seat.isOpen = false // as after a restart
  await clock.advance(2000)
  expect(did).toEqual(['close project-cards', 'open mods', 'open mods'])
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
  expect(state.toasts).toEqual(['The cards found no room beside the chat'])
  expect((await withKey(row, 'open')).length).toBe(1)
  await row.unmount()
})

test('switched off the pane closes, and is back once the mod is on again', async ($, on) => {
  const { clock, store } = world(on, { isOpen: true })
  const { did, seat } = panes(on)
  await $.session.start(START)
  await clock.advance(1000)
  const ui = await $.ui.mount(BAND)
  await ui.input({ key: (await field(ui)).key, text: 'half a card', kind: 'change' })
  seat.off = ['project-cards']
  await clock.advance(1000)
  await clock.advance(3000)
  expect(did).toEqual(['close project-cards', 'open mods', 'close mods'])
  expect(store.get('card:s1')?.value).toBe('half a card')
  seat.off = []
  await (await $.ui.mount(ROW)).unmount() // drawn again
  await clock.advance(1000)
  expect(did).toEqual(['close project-cards', 'open mods', 'close mods', 'close project-cards', 'open mods'])
  await ui.unmount()
})

test('no card moves while one is edited, which keeps its place in the list', async ($, on) => {
  const { store } = world(on, { [CARDS]: ABC })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const list = async () => (await ui.find({ type: 'Client', key: 'list' }))!.props.props as any
  expect((await list()).isStill).toBe(false)
  await ui.press({ key: 'edit-2' })
  expect((await list()).isStill).toBe(true)
  expect((await list()).cards.map((card: any) => [card.id, card.parts === null])).toEqual([[1, false], [2, true], [3, false]])
  expect(texts(store)).toEqual(['a', 'b', 'c'])
  await ui.unmount()
})

test('a font the list finds is asked for once, kept, and changes where the lines break', async ($, on) => {
  const text = (id: number) => 'it will still fill this little list until all lines will fit in '.repeat(12 + id)
  const { store } = world(on, { [CARDS]: Array.from({ length: 6 }, (_, id) => ({ id, text: text(id) })) })
  await $.session.start(START)
  const ui: any = await $.ui.mount(BAND)
  const list = async () => (await ui.find({ type: 'Client', key: 'list' }))!.props.props as any
  const height = (props: any, font: number) => props.cards.reduce((sum: number, card: any) => sum + card.lines[font] + 1.2, 0) - 0.5
  const first = await list()
  expect(first.font).toBe(0)
  expect(height(first, 3)).toBeGreaterThan(height(first, 0) + 2)
  await ui.resize({ columns: 80, rows: Math.floor(height(first, 0)), in: 'list' })
  await ui.advance(1500)
  expect((await list()).font).toBe(0)
  await ui.resize({ columns: 80, rows: Math.floor(height(first, 3)), in: 'list' })
  await ui.advance(1500)
  expect((await list()).font).toBe(3)
  expect(store.get('font')?.value).toBe(3)
  await ui.unmount()
})

test('new cards go to the bottom with that setting', { options: { newCards: 'At the bottom' } }, async ($, on) => {
  const { store } = world(on, { [CARDS]: ABC })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await add(ui, 'last')
  expect(texts(store)).toEqual([...ABC.map(card => card.text), 'last'])
  await ui.unmount()
})

for (const [model, asks] of [['Haiku', 'haiku'], ['Opus', 'opus'], [undefined, 'sonnet']] as const)
  test(`cards are adjusted by ${asks}`, { options: model ? { model } : {} }, async ($, on) => {
    world(on, { [CARDS]: [{ id: 1, text: 'plain' }] })
    const asked = claude(on)
    await $.session.start(START)
    const ui = await $.ui.mount(BAND)
    const done = ui.press({ key: 'adjust-1' })
    await settle(() => asked.length)
    expect(asked[0]!.e.model).toBe(asks)
    asked[0]!.answer('better')
    await done
    await ui.unmount()
  })

const replies = (on: any) => {
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
}
test('a finished card is deleted with that setting, with Undo and its images, a stopped one not', { options: { finishedCards: 'Delete' } }, async ($, on) => {
  const images = [{ file: 'cccccc3.png', preview: 'AAAA' }]
  const { clock, state, store } = world(on, { images: 'images-1', [CARDS]: [{ id: 1, text: 'Buy milk' }, { id: 2, text: 'Call the shop', images }] })
  const { files, names } = disk(on, store)
  files.add('C:/data/images-1/cccccc3.png')
  replies(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const work = async (turnId: string, reason: string) => {
    state.box = ''
    await ui.press({ key: 'use-2' })
    await $.prompt.submit({ text: state.box, wait: false, origin: { kind: 'composer' } } as any)
    await $.turn.start({ turnId, text: state.box })
    await $.turn.complete({ turnId, answer: '', durationMs: 1, isAborted: false, reason } as any)
  }
  await work('t1', 'aborted')
  expect(texts(store)).toEqual(['Buy milk', 'Call the shop'])
  await work('t2', 'answer')
  expect(texts(store)).toEqual(['Buy milk'])
  await ui.press({ key: 'undo' })
  expect(store.get(CARDS)?.value).toEqual([{ id: 1, text: 'Buy milk' }, { id: 2, text: 'Call the shop', images }])
  await work('t3', 'answer')
  expect(names()).toContain('cccccc3.png')
  await emptyArchive(ui)
  expect(names()).toEqual([])
  await ui.unmount()
})

const LONG = `${'a long card with many words '.repeat(20)}THE END`
const inFull = async (ui: any) => (await ui.findAll({ type: 'Text' })).some((one: any) => one.text.includes('THE END'))
test('long cards show two lines until they are opened, and are used and changed in full', { options: { longCards: 'Two lines' } }, async ($, on) => {
  const images = [{ file: 'cccccc3.png', preview: 'AAAA' }]
  const { state, store } = world(on, { images: 'images-1', [CARDS]: [{ id: 1, text: LONG }, { id: 2, text: 'short' }, { id: 3, text: 'a picture', images }] })
  disk(on, store)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const folds = async () => (await withKey(ui, 'fold-')).map((b: any) => b.props.label)
  const heights = async () => (await ui.find({ type: 'Client', key: 'list' })).props.props.cards.map((card: any) => card.lines[0])
  expect(await folds()).toEqual(['Show all', 'Show all'])
  expect(await inFull(ui)).toBe(false)
  expect(await seenText(ui)).toContain('more lines')
  expect(await seenText(ui)).toContain('▾ 1 image')
  expect(await withKey(ui, 'open-cccccc')).toEqual([])
  const [long, short, picture] = await heights()
  expect([long - short, picture - short]).toEqual([1, 0])
  await ui.press({ key: 'fold-1' })
  await ui.press({ key: 'fold-3' })
  expect(await folds()).toEqual(['Show less', 'Show less'])
  expect(await inFull(ui)).toBe(true)
  expect((await withKey(ui, 'open-cccccc')).length).toBe(1)
  await ui.press({ key: 'fold-1' })
  expect(await inFull(ui)).toBe(false)
  await ui.press({ key: 'use-1' })
  expect(state.box).toBe(LONG)
  await ui.press({ key: 'edit-1' })
  expect((await ui.find({ type: 'Input', key: 'edit-1' })).props.value).toBe(LONG)
  expect(await folds()).toEqual(['Show less'])
  await ui.unmount()
})

test('the text of a card ends before the place of the light', async ($, on) => {
  world(on, { [CARDS]: [{ id: 1, text: LONG }] })
  await $.session.start(START)
  const ui: any = await $.ui.mount(BAND)
  const { side } = (await ui.find({ type: 'Client', key: 'list' })).props.props
  // In the list, and in the app's own card over it, or a press and a selection would be beside the words.
  const ends = async (where: object) => (await ui.findAll({ type: 'Box', ...where })).filter((b: any) => b.props.paddingRight === side).length
  expect(side).toBeGreaterThan(0)
  expect([await ends({ in: 'list' }), await ends({})]).toEqual([1, 1])
  await ui.unmount()
})

test('cards are shown in full with that setting', { options: { longCards: 'In full' } }, async ($, on) => {
  world(on, { [CARDS]: [{ id: 1, text: LONG }] })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect(await inFull(ui)).toBe(true)
  expect(await withKey(ui, 'fold-')).toEqual([])
  await ui.unmount()
})

test('a card Claude works on keeps its light when the mod starts anew, and is done after the reply', async ($, on) => {
  const { store } = world(on, { [CARDS]: [{ id: 1, text: 'Buy milk' }] })
  on('state.get', { plugin: 'project-cards', key: 'flow' }, () => ({ value: { value: { used: [], sent: [], running: [1] }, version: 1 } }))
  replies(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const lights = async () => (await ui.findAll({ type: 'Svg', in: 'list' })).filter((one: any) => one.props.alt === 'Running').length
  expect(await lights()).toBe(1)
  await $.turn.complete({ turnId: 't1', answer: '', durationMs: 1, isAborted: false, reason: 'answer' } as any)
  expect(await lights()).toBe(0)
  expect(store.get(CARDS)?.value[0].done).toBe(true)
  await ui.unmount()
})

test('the running card is on top and the done ones at the bottom, whatever is moved, and the others keep their order', async ($, on) => {
  const { store } = world(on, { [CARDS]: [{ id: 1, text: 'a' }, { id: 2, text: 'b', done: true }, { id: 3, text: 'c' }, { id: 4, text: 'd' }] })
  on('state.get', { plugin: 'project-cards', key: 'flow' }, () => ({ value: { value: { used: [], sent: [], running: [4] }, version: 1 } }))
  replies(on)
  await $.session.start(START)
  const ui: any = await $.ui.mount(BAND)
  await ui.resize({ columns: 80, rows: 20, in: 'list' })
  const keys = async () => (await shownCards(ui)).map((k: string) => k.slice(-1)).join('')
  const heads = async () => (await ui.findAll({ type: 'Text', in: 'list' })).map((t: any) => t.text).filter((t: string) => /^(Running|To do|Done)$/.test(t))
  expect(await keys()).toBe('4132')
  expect(await heads()).toEqual(['Running', 'To do', 'Done'])
  // Below its heading d is from 1.7 to 5.1, a from 7.3 and c from 11.2.
  await ui.pointer(at('down', 11.9))
  await ui.pointer(at('move', -30))
  await ui.pointer(at('up', -30))
  expect(await keys()).toBe('4312')
  await ui.pointer(at('down', 8))
  await ui.pointer(at('move', 90))
  await ui.pointer(at('up', 90))
  expect(await keys()).toBe('4132')
  expect(texts(store)).toEqual(['a', 'b', 'd', 'c'])
  await $.turn.complete({ turnId: 't1', answer: '', durationMs: 1, isAborted: false, reason: 'answer' } as any)
  expect(await keys()).toBe('1324')
  expect(await heads()).toEqual(['Done'])
  await ui.unmount()
})

test('a card another session works on is on top with its name, a press goes there, and it is out of date after a while', async ($, on) => {
  const run = { cardsKey: CARDS, ids: [2], name: 'Fix the snow', host: 'local_1a-2b', at: 0 }
  const { clock, state, store } = world(on, { [CARDS]: [{ id: 1, text: 'a' }, { id: 2, text: 'b' }], 'run:s2': run })
  const ran: string[][] = []
  on('process.run', (_: any, e: any) => (ran.push([...e.argv]), { value: { exitCode: 1, stdout: '', stderr: '' } }))
  await $.session.start(START)
  await clock.advance(1000)
  const ui: any = await $.ui.mount(BAND)
  const keys = async () => (await shownCards(ui)).map((k: string) => k.slice(-1)).join('')
  expect(await keys()).toBe('21')
  const tags = async () => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).filter((t: string) => t.startsWith('↗'))
  expect(await tags()).toEqual(['↗ Fix the snow'])
  await ui.press({ key: 'session-2' })
  expect(ran).toEqual([['explorer.exe', 'claude://claude.ai/epitaxy/local_1a-2b']])
  await ui.press({ key: 'use-2' })
  expect(state.toasts).toEqual(['Already running in Fix the snow'])
  expect(state.box).toBe('b')
  await clock.advance(31_000)
  expect(await keys()).toBe('12')
  expect(await tags()).toEqual([])
  expect(store.has('run:s2')).toBe(false)
  await ui.unmount()
})

test('a session tells the others which cards run in it, under its name, until the reply ends', async ($, on) => {
  const { clock, store } = world(on, { [CARDS]: [{ id: 1, text: 'Buy milk' }] })
  on('state.get', { plugin: 'project-cards', key: 'flow' }, () => ({ value: { value: { used: [], sent: [], running: [1] }, version: 1 } }))
  env.USERPROFILE = 'C:/me'
  on('fs.list', () => ({ value: ['1.key', '1.json', '2.json'].map(name => ({ name, kind: 'file', size: 1, mtimeMs: 0, isLink: false })) }))
  on('fs.read', (_: any, e: any) => ({ value: e.path.endsWith('2.json') ? '{"sessionId":"s1","name":"Snow","hostSessionId":"local_9"}' : '{"sessionId":"x"}' }))
  replies(on)
  await $.session.start(START)
  await clock.advance(11_000)
  const told = store.get('run:s1')?.value
  expect({ ...told, at: 0 }).toEqual({ cardsKey: CARDS, ids: [1], name: 'Snow', host: 'local_9', at: 0 })
  await clock.advance(11_000)
  expect(store.get('run:s1')?.value.at > told.at).toBe(true)
  await $.turn.complete({ turnId: 't1', answer: '', durationMs: 1, isAborted: false, reason: 'answer' } as any)
  await clock.advance(1000)
  expect(store.has('run:s1')).toBe(false)
})

test('the command changes a setting, also one whose name has several words', async ($, on) => {
  world(on)
  const disk = new Map([['settings.json', '{"theme":"dark"}'], ['installed_plugins.json', '{"plugins":{"project-cards@shop":[]}}'], ['plugin.json', JSON.stringify({ userConfig: { longCards: { type: 'string', title: 'Long cards', options: ['In full', 'Two lines'], default: 'In full' } } })]])
  const at = (path: string) => path.split(/[\\/]/).at(-1)!
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: 'C:\\Users\\me\\.claude\\plugins\\data\\x' } }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false, version: 1 } }))
  on('fs.read', (_: any, { path }: any) => ({ value: disk.get(at(path)) }))
  on('fs.write', (_: any, { path, text }: any) => (disk.set(at(path), text), { value: { isSet: true, version: 2 } }))
  await $.session.start(START)
  const run = async (args: string) => (await $.command.run({ command: 'cards', args } as any)).text
  expect(await run('long cards')).toBe('Long cards: In full\n\nTo change it, type one of these:\n/cards long cards in full\n/cards long cards two lines')
  expect(await run('long cards two')).toBe('Long cards: Two lines')
  expect(JSON.parse(disk.get('settings.json')!)).toEqual({ theme: 'dark', pluginConfigs: { 'project-cards@shop': { options: { longCards: 'Two lines' } } } })
})

test('the command opens and closes the pane, and it stays that way', async ($, on) => {
  const { clock, store } = world(on, { isOpen: false, [CARDS]: ABC })
  const { did, seat } = panes(on)
  await $.session.start(START)
  await clock.advance(1000)
  const run = async (args: string) => (await $.command.run({ command: 'cards', args } as any)).text
  expect(await run('open')).toContain('The panel is open beside the chat.\n\nCommands\n')
  expect([seat.isOpen, store.get('isOpen')?.value]).toEqual([true, true])
  const row = await $.ui.mount(ROW)
  expect((await withKey(row, 'open')).length).toBe(0)
  expect(await run(' Close ')).toContain('type:\n/cards')
  await clock.advance(5000)
  expect([seat.isOpen, store.get('isOpen')?.value]).toEqual([false, false])
  expect((await withKey(row, 'open')).length).toBe(1)
  expect(did).toEqual(['close project-cards', 'open mods', 'close mods'])
  seat.isPlaced = false
  expect(await run('open')).toContain('no room')
  await row.unmount()
})

test('the command does what the buttons above the cards do', async ($, on) => {
  const { store } = world(on, { [CARDS]: [{ id: 1, text: 'one' }, { id: 2, text: 'two', done: true }, { id: 3, text: 'three', done: true }] })
  panes(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const run = async (args: string) => (await $.command.run({ command: 'cards', args } as any)).text
  await ui.press({ key: 'new' })
  await ui.input({ key: (await field(ui)).key, text: 'half typed', kind: 'change' })
  expect(await run('undo')).toContain('There is nothing to undo.')
  expect(await run('add')).toContain('/cards add Fix the snow')
  expect(await run('ADD  Fix the Snow\nand the ice ')).toBe('The card is added.')
  expect(texts(store)).toEqual(['Fix the Snow\nand the ice', 'one', 'two', 'three'])
  expect((await ui.find({ key: 'card' }))!.props.value ?? 'half typed').toBe('half typed') // what waits in the field stays
  expect(await run('delete done')).toContain('2 cards moved to the archive')
  expect(texts(store)).toEqual(['Fix the Snow\nand the ice', 'one'])
  expect(await run('delete done')).toBe('There are no finished cards.')
  expect(await run('archive')).toContain('The archive is open')
  expect((await ui.findAll({ type: 'Text' })).map((one: any) => one.text)).toContain('Archive')
  expect(await run('undo')).toBe('Your last change is undone.')
  expect(texts(store)).toEqual(['Fix the Snow\nand the ice', 'one', 'two', 'three'])
  expect(await run('')).toContain('/cards archive')
  expect((await ui.findAll({ type: 'Text' })).map((one: any) => one.text)).toContain('Cards') // and back to them
  expect(await run('adjust on')).toContain('Adjust with AI: on')
  expect(store.get('isAdjusting')?.value).toBe(true)
  expect(await run('adjust off')).toContain('Adjust with AI: off')
  await ui.unmount()
})

test('the field for editing grows with the text too', async ($, on) => {
  world(on, { [CARDS]: [{ id: 7, text: 'fix snow' }] })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'edit-7' })
  const rows = async () => (await field(ui)).props.rows
  expect(await rows()).toBe(4)
  await ui.input({ key: 'edit-7', text: 'a\nb\nc\nd\ne\nf\ng', kind: 'change' })
  expect(await rows()).toBe(10)
  expect((await field(ui)).props.value).toBeUndefined() // so the app keeps the typed text
  await ui.input({ key: 'edit-7', text: 'a\n'.repeat(40), kind: 'change' })
  expect(await rows()).toBe(19)
  await ui.unmount()
})

test('closing with the command keeps what was just typed', async ($, on) => {
  const { clock, store } = world(on)
  panes(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.input({ key: (await field(ui)).key, text: 'not lost', kind: 'change' })
  await $.command.run({ command: 'cards', args: 'close' } as any)
  await clock.advance(2000)
  expect(store.get('card:s1')?.value).toBe('not lost')
  await ui.unmount()
})

test('turned off in the toolbar and still loaded, its command does nothing and says so', async ($, on) => {
  on('state.get', { plugin: 'mod-dock', key: 'off' } as any, () => ({ value: { value: ['project-cards'], version: 1 } }))
  const answer = await $.command.run({ command: 'cards', args: 'open' } as any)
  expect(answer.text).toContain('/mods cards')
})

test('updated in an open session, its tab gets what the version before did not have', async ($, on) => {
  world(on)
  panes(on)
  const said: any[] = []
  on('state.get', { plugin: 'project-cards', key: 'tab' } as any, async (_: any, e: any, next: any) => {
    const held = await next(e)
    return held.value.value === undefined ? { value: { ...held.value, value: { label: 'Cards', place: 1, isOn: true, pick: { name: 'project-cards', at: 1 }, holds: false, isPlaced: true } } } : held
  })
  on('state.set', { plugin: 'project-cards', key: 'tab' } as any, (_: any, e: any, next: any) => (said.push(e.value), next(e)))
  await $.session.start(START)
  expect(said.at(-1)?.path).toMatch(/^M/)
})

test('Start sends a card at once, and asks first while a task runs', async ($, on) => {
  const { state } = world(on, { [CARDS]: [{ id: 1, text: 'Fix the jump' }, { id: 2, text: 'Build the snow level', images: [{ file: 'aaaaaa1.png', preview: 'AAAA' }] }] })
  let status = 'idle'
  let drop: string | undefined
  const sent: any[] = []
  on('session.info', () => ({ value: { state: { status } } }))
  on('prompt.submit', (_: any, e: any) => (sent.push({ text: e.text, wait: e.wait, origin: e.origin }), drop ? { drop } : { text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_: any, e: any) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: 'C:\\data' } }))
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const lights = async () => (await ui.findAll({ type: 'Svg', in: 'list' })).filter((one: any) => one.props.alt === 'Running').length
  const asks = async () => !!(await ui.find({ type: 'Button', key: 'start-yes' }))

  state.box = 'half a message' // stays as it is
  await ui.press({ key: 'start-1' })
  expect(sent).toMatchObject([{ text: 'Fix the jump', origin: { kind: 'plugin', name: 'project-cards', asUser: true } }])
  expect(await asks()).toBe(false)
  await $.turn.start({ turnId: 't1', text: 'Fix the jump' })
  expect(await lights()).toBe(1)

  status = 'busy'
  await ui.press({ key: 'start-2' })
  expect(sent).toHaveLength(1)
  expect(await seenText(ui)).toContain('A task is already running.')
  await ui.press({ key: 'start-no' })
  expect(await asks()).toBe(false)
  expect(sent).toHaveLength(1)
  await ui.press({ key: 'start-2' })
  await ui.press({ key: 'start-yes' })
  expect(sent[1]).toMatchObject({ text: expect.stringMatching(/^Build the snow level\nImage: .+\/aaaaaa1\.png$/), wait: false })
  expect(await asks()).toBe(false)
  expect(state.box).toBe('half a message')
  expect(await lights()).toBe(1) // Claude gets it at the next step of its reply
  for await (const _ of $.turn.step({ turnId: 't1', index: 1, model: 'm', messageCount: 1 } as any)) void _
  expect(await lights()).toBe(2)
  await $.turn.complete({ turnId: 't1', answer: '', durationMs: 1, isAborted: false, reason: 'answer' } as any)
  expect(await lights()).toBe(0)

  status = 'idle'
  drop = 'not now'
  await ui.press({ key: 'start-2' })
  expect(state.toasts.at(-1)).toBe('Not started: not now')
  await $.turn.start({ turnId: 't2', text: 'something else' })
  expect(await lights()).toBe(0)
  await ui.unmount()
})

test('Claude offers a card for work that has to wait, and only a yes saves it', async ($, on) => {
  const { store } = world(on, { [CARDS]: [{ id: 90, text: 'Fix the jump' }] })
  const tools: any[] = []
  const asked: any[] = []
  let answer: string | undefined = 'Not now'
  on('tool.register', (_: any, e: any) => (tools.push(e), { value: { tool: `mcp__project-cards__${e.name}` } }))
  on('tool.call', { tool: 'AskUserQuestion' }, (_: any, { questions }: any) => {
    asked.push(questions[0])
    return answer === undefined ? { deny: 'dismissed' } : { result: { questions, answers: { [questions[0].question]: answer } } }
  })
  on('session.info', () => ({ value: { state: { status: 'idle' } } }))
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const tags = async () => JSON.stringify((await ui.findAll({ type: 'Client' })).flatMap((list: any) => list.props.props.cards.flatMap((card: any) => card.tags)))
  expect(tools).toMatchObject([{ name: 'save_for_later', isDeferred: false }])
  const offer = async (reason?: string) => String((await $.tool.call({ tool: 'mcp__project-cards__save_for_later', title: 'Slider link', waiting_for: 'GitHub', ...(reason !== undefined && { reason }), task: 'Add the slider link' } as any) as any).result)

  expect(await offer()).toContain('does not want')
  expect(asked[0].question).toBe('"Slider link" has to wait for GitHub. Save it as a card?')
  await offer(' The page is not\nonline yet')
  expect(asked[1].question).toBe('"Slider link" has to wait for GitHub. The page is not online yet. Save it as a card?')
  await offer('It is down. '.repeat(20))
  expect(asked[2].question.length).toBeLessThan(180)
  answer = undefined
  expect(await offer()).toContain('did not answer')
  answer = 'Add it to the README too'
  expect(await offer()).toContain('Add it to the README too')
  expect(texts(store)).toEqual(['Fix the jump'])

  answer = 'Save as card'
  expect(await offer()).toContain('Saved')
  expect(store.get(CARDS)!.value[0]).toMatchObject({ text: 'Add the slider link', waits: 'GitHub' })
  expect(await tags()).toContain('Waiting for GitHub')

  // Started and still held up, it stays without a question, and it is done once it works.
  const { id } = store.get(CARDS)!.value[0]
  const reply = async (turnId: string, during = async () => {}) => {
    await ui.press({ key: `start-${id}` })
    await $.turn.start({ turnId, text: 'Add the slider link' })
    await during()
    await $.turn.complete({ turnId, answer: '', durationMs: 1, isAborted: false, reason: 'answer' } as any)
  }
  const count = asked.length
  await reply('t1', async () => expect(await offer()).toContain('stays'))
  expect(asked).toHaveLength(count)
  expect(store.get(CARDS)!.value[0].done).toBeUndefined()
  expect(await tags()).toContain('Waiting for GitHub')
  await reply('t2')
  expect(store.get(CARDS)!.value[0].done).toBe(true)
  expect(await tags()).not.toContain('Waiting for GitHub')
  await ui.unmount()
})

test('with waiting cards off, Claude has no such tool', { options: { waitingCards: 'Off' } }, async ($, on) => {
  const tools: any[] = []
  world(on)
  on('tool.register', (_: any, e: any) => (tools.push(e), { value: { tool: e.name } }))
  await $.session.start(START)
  expect(tools).toEqual([])
})

const SCRATCH = 'C:\\Data\\scratch-workspaces\\a\\scratch-1'
const OLD_CARDS = 'cards:c:/data/scratch-workspaces/a/scratch-1'
test('the cards of a chat without a folder come along when it moves to a project', async ($, on) => {
  const old = [
    { id: 3, text: 'Add the slider link', waits: 'GitHub' },
    { id: 2, text: 'one\n---\ntwo', parts: [{ id: 0, text: 'one' }, { id: 1, text: 'two' }] },
  ]
  const { state, store, clock } = world(on, { [OLD_CARDS]: old, [CARDS]: [{ id: 3, text: 'Fix the jump' }] })
  state.root = SCRATCH
  on('session.info', () => ({ value: { state: { status: 'idle' } } }))
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: /Only in this chat/ })).toBeDefined()
  await ui.press({ key: 'start-3' })
  await $.turn.start({ turnId: 't1', text: 'Add the slider link' })

  state.root = 'D:\\Game'
  await clock.advance(1000)
  expect(await ui.find({ type: 'Text', text: /Only in this chat/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /· game/ })).toBeDefined()
  expect(texts(store)).toEqual(['Add the slider link', 'one\n---\ntwo', 'Fix the jump'])
  const now = store.get(CARDS)!.value
  expect(new Set(now.flatMap((card: any) => [card.id, ...(card.parts ?? []).map((part: any) => part.id)])).size).toBe(5)
  expect(store.get(OLD_CARDS)!.value).toEqual(old) // for another chat there

  // The one Claude worked on meanwhile is done, and not the one that has its old number here.
  await $.turn.complete({ turnId: 't1', answer: '', durationMs: 1, isAborted: false, reason: 'answer' } as any)
  expect(store.get(CARDS)!.value.map((card: any) => card.done)).toEqual([true, undefined, undefined])
  await clock.advance(3000)
  expect(texts(store)).toHaveLength(3) // once

  // From one project to another they stay.
  state.root = 'D:\\Other'
  await clock.advance(1000)
  expect(store.get('cards:d:/other')).toBeUndefined()
  await ui.unmount()
})

test('they also come along when the mod was unloaded while the chat moved', async ($, on) => {
  const { store } = world(on, { [OLD_CARDS]: [{ id: 0, text: 'Add the slider link', waits: 'GitHub' }], [`archive:${OLD_CARDS}`]: [{ id: 0, text: 'Archived' }], 'home:s1': OLD_CARDS.slice(6), 'home:s2': 'c:/data/scratch-workspaces/b' })
  await $.session.start(START)
  expect(store.get(CARDS)!.value).toMatchObject([{ text: 'Add the slider link', waits: 'GitHub' }])
  expect(store.get(`archive:${CARDS}`)!.value).toMatchObject([{ text: 'Archived' }])
  expect(store.has('home:s1')).toBe(false)
  expect(store.has('home:s2')).toBe(true)
})

test('a card with more than six lines shows four, and a click on its text opens and folds it', async ($, on) => {
  const lines = (count: number) => Array.from({ length: count }, (_, at) => `line ${at + 1}`).join('\n')
  const images = [{ file: 'cccccc3.png', preview: 'AAAA' }]
  const { clock, state } = world(on, { [CARDS]: [{ id: 1, text: lines(10) }, { id: 2, text: lines(6) }, { id: 3, text: 'a picture', images }] })
  await $.session.start(START)
  const ui: any = await $.ui.mount(BAND)
  const list = async () => (await ui.find({ type: 'Client', key: 'list' })).props.props
  const shown = async () => (await list()).cards.map((card: any) => [card.parts[0].text.split('\n').length, card.isFolded])
  const bodies = async () => (await ui.findAll({ type: 'Box', in: 'list' })).filter((box: any) => box.props.overflow === 'hidden').map((box: any) => box.props.height)
  expect(await shown()).toEqual([[4, true], [6, undefined], [1, undefined]])
  expect(await seenText(ui)).toContain('▾ 6 more lines')
  expect((await withKey(ui, 'text0-')).map((one: any) => one.key)).toEqual(['text0-1'])

  await ui.press({ key: 'text0-1' })
  expect((await shown())[0]).toEqual([10, false])
  expect((await list()).cards.map((card: any) => card.isLit)).toEqual([true, false, false])
  expect((await list()).room).toBe(0)
  await ui.press({ key: 'use-1' })
  expect(state.box).toBe(lines(10))

  // While it folds, the list keeps its height for the cards below, which are still on their way.
  await ui.press({ key: 'text0-1' })
  expect((await shown())[0]).toEqual([4, true])
  expect((await list()).room).toBe(4)
  const [height] = await bodies() // only the last four lines glide, from eight to four
  expect(height).toBeGreaterThan(4)
  expect(height).toBeLessThanOrEqual(8)
  await clock.advance(300)
  expect((await list()).room).toBe(0)
  for (let picture = 0; picture < 9; picture++) {
    await new Promise(done => setTimeout(done, 40)) // the glide goes by the real clock
    await ui.pointer(at(picture % 2 ? 'up' : 'down', 1)) // draws it once more
  }
  expect(await bodies()).toEqual([])
  await ui.unmount()
})

test('hundreds of long cards can still be folded and moved', async ($, on) => {
  world(on, { [CARDS]: Array.from({ length: 80 }, (_, id) => ({ id, text: `${LONG}\n${LONG}\n${LONG}` })) })
  await $.session.start(START)
  const ui: any = await $.ui.mount(BAND)
  expect((await withKey(ui, 'fold-')).length).toBe(80)
  expect((await ui.find({ type: 'Client', key: 'list' })).props.props.cards.length).toBe(80)
  await ui.unmount()
})

test('off from the start it does nothing at all, and its start-up begins when it is turned on', async ($, on) => {
  const { clock, store, state } = world(on, { isOpen: true })
  const { did, seat } = panes(on, { off: ['project-cards'] })
  const held = new Set<string>()
  for (const kind of ['command', 'tool'])
    on(`${kind}.register` as any, (_: any, e: any) => (held.add(e.name), { value: { [kind]: e.name } }))
  const say = async (off: string[]) => {
    seat.off = off
    await (await $.ui.mount(ROW)).unmount() // the kit cannot speak as the toolbar, but the row is drawn again
    await clock.advance(0)
  }
  await $.session.start(START)
  await clock.advance(10_000)
  expect([did, [...held], state.reads]).toEqual([[], [], 0])
  await say([])
  expect(did.at(-1)).toBe('open mods') // at once, not a second later
  expect(held.size > 0).toBe(true)
  await say(['project-cards'])
  expect(did.at(-1)).toBe('close mods')
  await clock.advance(2000)
  state.reads = 0
  await clock.advance(10_000)
  expect(state.reads).toBe(0)
  await say([])
  expect(did.at(-1)).toBe('open mods')
  const ui = await $.ui.mount(BAND)
  await ui.input({ key: (await field(ui)).key, text: 'half a card', kind: 'change' })
  await say(['project-cards'])
  expect(store.get('card:s1')?.value).toBe('half a card')
  await ui.unmount()
})

// Stands for the desktop app: this chat is c1, of the others some are deleted. `marks` is what its folder of records has.
const inApp = (on: any, marks: string[]) => {
  const at = 'C:/L/Claude-Data/claude_x/claude-code-sessions/account/org'
  env = { CLAUDE_CODE_HOST_SESSION_ID: 'local_c1', LOCALAPPDATA: 'C:/L', USERPROFILE: 'C:/U' }
  const files: Record<string, string> = { 'C:/U/.claude/sessions/1.json': JSON.stringify({ sessionId: 's1', name: 'Castle' }) }
  on('fs.list', (_: any, e: any) => {
    const path = String(e.path).replace(/\\/g, '/')
    const all = [...marks.map(name => `${at}/${name}`), ...Object.keys(files)].filter(file => file.startsWith(`${path}/`)).map(file => file.slice(path.length + 1))
    if (all.length === 0) throw new Error('ENOENT')
    return { value: [...new Set(all.map(file => file.split('/')[0]!))].map(name => ({ name, kind: all.includes(name) ? 'file' : 'dir', size: 0, mtimeMs: 0 })) }
  })
  on('fs.exists', (_: any, e: any) => ({ value: marks.includes(String(e.path).replace(/\\/g, '/').slice(at.length + 1)) }))
  on('fs.read', (_: any, e: any) => ({ value: /[\\/]local_c[23]\.json$/.test(e.path) ? JSON.stringify({ title: e.path.endsWith('c2.json') ? 'Snow' : 'A name as long as chats have them' }) : files[String(e.path).replace(/\\/g, '/')] ?? '{}' }))
}

test('a card remembers its chat and goes when that is deleted, in every list, and no other card does', async ($, on) => {
  const marks = ['local_c1.json', 'local_c2.json', 'local_c5.json', 'deleted_c5']
  const both = { id: 5, text: 'a\n---\nb', parts: [{ id: 3, text: 'a', chat: 'c2' }, { id: 4, text: 'b', chat: 'c1' }] }
  const twice = { id: 8, text: 'c\n---\nd', parts: [{ id: 6, text: 'c', chat: 'c2' }, { id: 7, text: 'd', chat: 'c2' }] }
  const { clock, store, state } = world(on, {
    [CARDS]: [{ id: 20, text: 'theirs', chat: 'c2' }, { id: 2, text: 'from before' }, both, twice, { id: 9, text: 'it is back', chat: 'c5' }],
    [`archive:${CARDS}`]: [{ id: 10, text: 'archived', chat: 'c2' }, { id: 11, text: 'mine, archived', chat: 'c1' }],
    'cards:d:/pay': [{ id: 1, text: 'pay', chat: 'c2' }],
    'chat:c2': ['s7'], 'card:s7': 'half-typed', 'card:s8': 'of another chat',
  })
  inApp(on, marks)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await add(ui, 'mine')
  expect(store.get(CARDS)!.value[0]).toMatchObject({ text: 'mine', chat: 'c1' })
  await ui.press({ key: 'delete-k' }) // card 20, so Undo has it, and the archive
  await clock.advance(11_000)
  expect(store.get(`archive:${CARDS}`)!.value).toHaveLength(3)

  marks.splice(1, 1, 'deleted_c2')
  await clock.advance(11_000)
  expect(texts(store)).toEqual(['mine', 'from before', both.text, 'it is back'])
  expect(store.get(`archive:${CARDS}`)!.value.map((card: any) => card.id)).toEqual([11])
  expect(store.get('cards:d:/pay')!.value).toEqual([])
  expect([store.has('card:s7'), store.has('chat:c2'), store.has('card:s8')]).toEqual([false, false, true])
  expect((await ui.find({ key: 'undo' }))?.props.onPress).toBeUndefined()
  await ui.unmount()
})

test('without a folder the cards from before are the chat\'s own', async ($, on) => {
  const { state, store } = world(on, { [OLD_CARDS]: [{ id: 1, text: 'a' }, { id: 4, text: 'b', parts: [{ id: 2, text: 'b' }] }], [CARDS]: [{ id: 1, text: 'game' }] })
  state.root = SCRATCH
  inApp(on, ['local_c1.json'])
  await $.session.start(START)
  expect(store.get(OLD_CARDS)!.value).toEqual([{ id: 1, text: 'a', chat: 'c1' }, { id: 4, text: 'b', parts: [{ id: 2, text: 'b', chat: 'c1' }] }])
  expect(store.get(CARDS)!.value).toEqual([{ id: 1, text: 'game' }])
})

test('but not where another chat is in the same folder', async ($, on) => {
  const old = [{ id: 1, text: 'a' }]
  const { state, store } = world(on, { [OLD_CARDS]: old, 'home:s2': OLD_CARDS.slice('cards:'.length) })
  state.root = SCRATCH
  inApp(on, ['local_c1.json', 'local_c2.json'])
  await $.session.start(START)
  expect(store.get(OLD_CARDS)!.value).toEqual(old)
})

test('the cards of other chats are below the own ones, with the name of their chat, and a press goes there', async ($, on) => {
  const parts = (chats: string[]) => chats.map((chat, at) => ({ id: 20 + at, text: 'p', chat }))
  const { clock, store } = world(on, {
    [CARDS]: [
      { id: 1, text: 'theirs', chat: 'c2' }, { id: 2, text: 'from before' }, { id: 3, text: 'theirs, done', chat: 'c2', done: true }, { id: 4, text: 'mine, done', chat: 'c1', done: true },
      { id: 5, text: 'mine', chat: 'c1' }, { id: 6, text: 'p\n---\np', parts: parts(['c2', 'c1']) }, { id: 7, text: 'p\n---\np', parts: parts(['c4', 'c4']) },
    ],
  })
  inApp(on, ['local_c1.json', 'local_c2.json', 'local_c4.json'])
  const ran: string[][] = []
  on('process.run', (_: any, e: any) => (ran.push([...e.argv]), { value: { exitCode: 1, stdout: '', stderr: '' } }))
  await $.session.start(START)
  await clock.advance(1000)
  const ui: any = await $.ui.mount(BAND)
  await ui.resize({ columns: 80, rows: 40, in: 'list' })
  expect((await shownCards(ui)).map((k: string) => k.slice(-1)).join('')).toBe('2564137')
  const inList = (await ui.findAll({ type: 'Text', in: 'list' })).map((t: any) => t.text)
  expect(inList.filter((t: string) => /^(Running|To do|Done|From other chats|↗.*)$/.test(t))).toEqual(['Done', 'From other chats', '↗ Snow', '↗ Snow', '↗ Another chat'])
  await ui.press({ key: 'session-1' })
  expect(ran).toEqual([['explorer.exe', 'claude://claude.ai/epitaxy/local_c2']])
  expect(store.get(CARDS)!.version).toBe(1) // only shown that way
  await ui.unmount()
})

test('outside the app no card is from another chat', async ($, on) => {
  world(on, { [CARDS]: [{ id: 1, text: 'a', chat: 'c2' }, { id: 2, text: 'b' }] })
  await $.session.start(START)
  const ui: any = await $.ui.mount(BAND)
  expect((await shownCards(ui)).map((k: string) => k.slice(-1)).join('')).toBe('12')
  expect(await ui.find({ type: 'Text', text: /↗|other chats/ })).toBeUndefined()
  await ui.unmount()
})

for (const [count, words, original] of [[59, 600, 'x'], [99, 200, 'x'], [240, 40, 'x'], [600, 5, 'x'], [250, 300, undefined]] as const)
  test(`${count} ${original ? 'rewritten' : 'plain'} cards of another chat of ${words} words are all drawn`, async ($, on) => {
    const cards = Array.from({ length: count }, (_, at) => ({ id: 140249661546331 + at, text: `card ${at} ${'long '.repeat(words)}`, chat: 'c3', ...(original && { original }) }))
    const { clock } = world(on, { [CARDS]: cards })
    inApp(on, ['local_c1.json', 'local_c3.json'])
    await $.session.start(START)
    await clock.advance(1000)
    const ui = await $.ui.mount(BAND)
    expect((await shownCards(ui)).length).toBe(count)
    expect((await ui.find({ type: 'Text', text: /↗ A name/ })) !== undefined).toBe(count < 60)
    await ui.unmount()
  })
