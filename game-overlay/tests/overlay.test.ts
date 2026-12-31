import { readTalk, talkOf } from '../hooks/talk'
import { expect, mock, test } from 'claude-code/testing'

const DATA = 'C:/Users/me/.claude/plugins/data/game-overlay-shop/live'
const world = (on: any, { me = 'local_b', entrypoint = 'claude-desktop', open = {} as Record<string, unknown>, messages = [] as any[] } = {}) => {
  const clock = mock.clock(on)
  const disk = new Map<string, { text: string; at: number }>()
  const at = (path: string) => path.replaceAll('\\', '/')
  const put = (path: string, value: unknown) => disk.set(`${DATA}/${path}`, { text: typeof value === 'string' ? value : JSON.stringify(value), at: clock.now() })
  const get = (path: string) => { const one = disk.get(`${DATA}/${path}`); return one && JSON.parse(one.text) }
  const onRead = new Map<string, () => void>() // what happens while a file is read
  const asked: string[] = [], started: any[] = [], sent: any[] = []
  on('env.get', (_: any, e: any) => ({ value: e.name === 'USERPROFILE' ? 'C:\\Users\\me' : undefined }))
  on('session.id', () => ({ value: 'one' }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: 'C:\\Users\\me\\.claude\\plugins\\data\\game-overlay-shop' } }))
  on('fs.list', (_: any, { path }: any) => {
    const folder = `${at(path)}/`
    if (folder.endsWith('/sessions/')) return { value: [{ name: '1.json', kind: 'file', size: 0, mtimeMs: 0, isLink: false }] }
    return { value: [...disk.keys()].filter(one => one.startsWith(folder)).map(one => ({ name: one.slice(folder.length), kind: 'file', size: 0, mtimeMs: disk.get(one)!.at, isLink: false })) }
  })
  on('fs.stat', (_: any, { path }: any) => {
    const one = disk.get(at(path))
    if (!one) throw new Error('ENOENT')
    return { value: { kind: 'file', size: 1, mtimeMs: one.at, isLink: false, version: 1 } }
  })
  on('fs.read', (_: any, { path }: any) => {
    if (at(path).endsWith('/sessions/1.json')) return { value: JSON.stringify({ sessionId: 'one', entrypoint, hostSessionId: me }) }
    if (at(path).endsWith('plugin.json')) return { value: JSON.stringify({ version: '1.2.3', userConfig: { smoothness: { type: 'number', title: 'Smoothness', min: 0, max: 100, default: 30 }, keys: { type: 'string', title: 'Keys', default: 'Ctrl+Shift+Space' } } }) }
    const one = disk.get(at(path))
    if (!one) throw new Error('ENOENT')
    onRead.get(at(path))?.()
    return { value: one.text }
  })
  on('fs.write', (_: any, { path, text }: any) => (disk.set(at(path), { text, at: clock.now() }), { value: { isSet: true, version: 1 } }))
  on('fs.remove', (_: any, { path }: any) => (disk.delete(at(path)), { value: undefined }))
  on('process.run', (_: any, { init }: any) => (started.push(init.env), { value: { exitCode: 0, stdout: '', stderr: '' } }))
  on('process.spawn', async function* () { for (;;) { await clock.sleep?.(1000); yield { stream: 'stdout', text: '.' }; await new Promise(done => setTimeout(done, 1)) } })
  on('command.list', () => ({ value: [{ name: 'superpowers:brainstorming', description: 'Think first', source: 'plugin' }] }))
  on('command.run', (_: any, e: any) => (sent.push(['ran', e.command, e.args]), { text: '' }))
  on('session.messages', () => ({ value: messages }))
  on('prompt.submit', (_: any, e: any) => (sent.push([e.text, e.origin]), { text: e.text }))
  on('mcp.call', (_: any, e: any) => {
    asked.push(e.tool)
    const row = (id: string, more = {}) => ({ sessionId: id, title: `Chat ${id}`, cwd: 'D:\\my-game', lastActivityAt: '2026-12-30T06:00:00Z', ...more })
    const value = e.tool === 'get_session' ? row(me, { lastActivityAt: '2026-12-30T07:00:00Z' }) : [row('local_x', { live: false, state: 'idle' }), row('local_y', { live: true, state: 'needs_input', cwd: 'C:\\a\\scratch-workspaces\\b' }), row('local_z', { sideChat: true })]
    return { value: { isError: false, content: [{ type: 'text', text: JSON.stringify(value) }] } }
  })
  if (Object.keys(open).length) put('open.json', open)
  return { clock, disk, put, get, asked, started, sent, onRead }
}
const start = ($: any) => $.session.start({ cwd: 'D:\\my-game', surface: null, isInteractive: false })

test('a chat does nothing for a closed window but say that it is there', async ($: any, on: any) => {
  const { clock, disk, asked, started } = world(on)
  await start($)
  await clock.advance(5000)
  expect([...disk.keys()].filter(one => one.startsWith(DATA)).sort()).toEqual([`${DATA}/here/local_b`, `${DATA}/settings.json`, `${DATA}/version`])
  expect(asked).toEqual([])
  expect(started).toEqual([{ OVERLAY_DATA: DATA, OVERLAY_VERSION: '1.2.3' }])
})

test('only the first of the chats that are there starts the window', async ($: any, on: any) => {
  const { clock, put, started } = world(on)
  await start($)
  put('here/local_a', '')
  await clock.advance(5000)
  expect(started).toEqual([])
})

test('the chat shown passes on what was said, without what the app adds', async ($: any, on: any) => {
  const use = (tool: string) => ({ tool })
  const { clock, get } = world(on, { open: { isOpen: true, chosen: 'local_b', leader: 'local_a', opened: '1' }, messages: [
    { role: 'user', text: '<system-reminder>secret\nlines</system-reminder>Make it <b>', toolUses: [] },
    { role: 'assistant', text: '', toolUses: [use('Read')] },
    { role: 'user', text: '', toolUses: [], toolResults: [] },
    { role: 'assistant', text: '', toolUses: [use('Edit')] },
    { role: 'assistant', text: 'Done.', toolUses: [] },
    { role: 'user', text: '<command-name>/notes</command-name><command-args>open</command-args>', toolUses: [] },
  ] })
  await start($)
  await clock.advance(3000)
  expect(get('chats/local_b.json')).toEqual({ id: 'local_b', isWorking: false, problem: '', asks: [], rows: [{ me: 'Make it <b>' }, { steps: ['Read', 'Edit'] }, { claude: 'Done.' }, { me: '/notes open' }] })
  expect(get('list.json')).toBe(undefined)
})

test('a chat that is not shown passes on nothing', async ($: any, on: any) => {
  const { clock, get } = world(on, { open: { isOpen: true, chosen: 'local_a', leader: 'local_a', opened: '1' } })
  await start($)
  await clock.advance(3000)
  expect(get('chats/local_b.json')).toBe(undefined)
})

test('a message written in the window is sent once, and an old one never', async ($: any, on: any) => {
  const { clock, put, disk, sent } = world(on, { open: { isOpen: true, chosen: 'local_b', leader: 'local_a', opened: '1' } })
  await start($)
  const now = clock.now()
  put('inbox/local_b/1.json', { text: 'Make the coins glow', at: now })
  put('inbox/local_b/2.json', { text: 'From long ago', at: now - 120_000 })
  put('inbox/local_a/3.json', { text: 'For another chat', at: now })
  await clock.advance(4000)
  expect(sent.map(([text]) => text)).toEqual(['Make the coins glow'])
  expect(sent[0][1]).toMatchObject({ kind: 'plugin', asUser: true })
  expect([...disk.keys()].filter(one => one.includes('/inbox/'))).toEqual([`${DATA}/inbox/local_a/3.json`])
})

test('one chat fetches the list, its own row included and side chats left out', async ($: any, on: any) => {
  const { clock, get } = world(on, { open: { isOpen: true, chosen: 'local_a', leader: 'local_b', opened: '1' } })
  await start($)
  await clock.advance(3000)
  expect(get('list.json').map((one: any) => [one.id, one.project, one.state, one.isLive])).toEqual([['local_b', 'my-game', undefined, true], ['local_x', 'my-game', 'idle', false], ['local_y', '', 'needs_input', true]])
})

test('a skill typed in the window is run as one, and an unknown name is told', async ($: any, on: any) => {
  const { clock, put, get, sent } = world(on, { open: { isOpen: true, chosen: 'local_b', leader: 'local_a', opened: '1' } })
  await start($)
  put('inbox/local_b/1.json', { text: '/superpowers:brainstorming a snow level', at: clock.now() })
  put('inbox/local_b/2.json', { text: '/home is a folder', at: clock.now() })
  await clock.advance(4000)
  expect(get('chats/local_b.commands.json')).toEqual([{ name: 'superpowers:brainstorming', about: 'Think first' }])
  expect(sent).toEqual([['ran', 'superpowers:brainstorming', 'a snow level']])
  expect(get('chats/local_b.json').problem).toBe('There is no skill or command named /home.')
})

for (const allow of [true, false]) test(`a permission question is shown and answered with ${allow ? 'yes' : 'no'}`, async ($: any, on: any) => {
  const { clock, put, get, sent } = world(on, { open: { isOpen: true, chosen: 'local_b', leader: 'local_a', opened: '1' } })
  on('tool.check', () => ({ decision: 'ask' }))
  on('tool.run', (_: any, e: any) => (sent.push(['tool', e.command]), { result: { stdout: 'hi', stderr: '', interrupted: false } }))
  await start($)
  await clock.advance(2000)
  const call = $.tool.call({ tool: 'Bash', command: 'echo hi' })
  for (let i = 0; i < 20 && !get('chats/local_b.json')?.asks.length; i++) await clock.advance(1000)
  const [ask] = get('chats/local_b.json').asks
  expect([ask.tool, ask.input.command]).toEqual(['Bash', 'echo hi'])
  put('inbox/local_b/1.json', { answer: 'another', allow: true, at: clock.now() })
  await clock.advance(2000)
  expect(sent).toEqual([])
  put('inbox/local_b/2.json', { answer: ask.id, allow, at: clock.now() })
  await clock.advance(3000)
  const { isError } = await call
  expect([sent, isError !== true]).toEqual(allow ? [[['tool', 'echo hi']], true] : [[], false])
  await clock.advance(2000)
  expect(get('chats/local_b.json').asks).toEqual([])
})

test("Claude's own question is answered with what was picked", async ($: any, on: any) => {
  const { clock, put, get } = world(on, { open: { isOpen: true, chosen: 'local_b', leader: 'local_a', opened: '1' } })
  on('tool.run', () => new Promise(() => {})) // the dialog in Claude, not answered
  await start($)
  await clock.advance(2000)
  const questions = [{ question: 'Which level?', header: 'Level', multiSelect: false, options: [{ label: 'Snow', description: '' }, { label: 'Lava', description: '' }] }]
  const call = $.tool.call({ tool: 'AskUserQuestion', questions })
  await clock.advance(2000)
  const [ask] = get('chats/local_b.json').asks
  expect(ask.input.questions[0].question).toBe('Which level?')
  put('inbox/local_b/1.json', { answer: ask.id, answers: { 'Which level?': 'Snow', extra: 'no' }, at: clock.now() })
  await clock.advance(2000)
  expect((await call).result.answers).toEqual({ 'Which level?': 'Snow' })
})

test('it stays out of a terminal', async ($: any, on: any) => {
  const { clock, disk, started } = world(on, { entrypoint: 'cli' })
  await start($)
  await clock.advance(15_000)
  expect([disk.size, started.length]).toEqual([0, 0])
})

test('the mods hear what the window shows and what is pressed there, also right before it closes', async ($: any, on: any) => {
  const { clock, put, get, disk, onRead } = world(on, { open: { isOpen: true, chosen: 'local_b', leader: 'local_a', opened: '1' } })
  const heard: any[] = [], app: string[] = []
  on('state.set', { plugin: 'game-overlay', key: 'look' }, (_: any, e: any, next: any) => (heard.push(e.value), next(e)))
  on('prompt.fill', (_: any, e: any) => (app.push(e.text), { isFilled: true, text: e.text, cursor: 0 }))
  const room = { columns: 47, rows: 36, barColumns: 58, isFocused: false }
  const press = (key: string, name: string) => put(`inbox/local_b/${name}.json`, { room, at: clock.now(), acts: [{ mod: 'some-mod', place: 'Pane', key, act: 'onPress' }] })
  const pressed = () => heard.flatMap(one => one.acts.map((act: any) => act.key))
  await start($)
  await clock.advance(2000)
  expect(heard).toEqual([]) // the window has not said how much room there is
  await $.prompt.fill({ text: 'for the app', mode: 'append' })
  press('b', '2')
  press('a', '1')
  await clock.advance(200)
  expect(pressed()).toEqual(['a', 'b'])
  expect(heard[0]).toEqual({ isOpen: true, folder: `${DATA}/chats/local_b`, opened: '1', ...room, acts: heard[0].acts })

  await $.prompt.fill({ text: 'a card', mode: 'append' })
  await clock.advance(200)
  expect(get('chats/local_b/filled.json').filled.text).toBe('a card')
  await clock.advance(6000)
  await $.prompt.fill({ text: 'for the app too', mode: 'append' })
  expect(app).toEqual(['for the app', 'for the app too'])

  put('open.json', { isOpen: false, chosen: 'local_b', leader: '', opened: '1' })
  onRead.set(`${DATA}/open.json`, () => { onRead.clear(); press('typed last', '3') })
  await clock.advance(2500)
  expect(pressed().at(-1)).toBe('typed last')
  expect(heard.at(-1).isOpen).toBe(false)
  const told = heard.length
  await clock.advance(5000)
  expect(heard).toHaveLength(told) // and quiet from then on
  expect([...disk.keys()].filter(one => one.includes('/inbox/'))).toEqual([])
})

const SETTINGS = 'C:/Users/me/.claude/settings.json'
const saved = (options: object) => JSON.stringify({ pluginConfigs: { 'game-overlay': { options } } })

test('the window gets the settings at the start and as soon as they are saved, and never keys that are none', async ($: any, on: any) => {
  const { clock, disk, get } = world(on)
  await start($)
  await clock.advance(1500)
  expect(get('settings.json')).toEqual({ smoothness: 30, keys: 'Ctrl+Shift+Space' })
  const put = async (options: object) => { disk.set(SETTINGS, { text: saved(options), at: clock.now() }); await clock.advance(1500); return get('settings.json') }
  expect(await put({ smoothness: 0, keys: 'alt + ctrl + o' })).toEqual({ smoothness: 0, keys: 'Ctrl+Alt+O' })
  expect(await put({ smoothness: 100, keys: 'Ctrl+Shift' })).toEqual({ smoothness: 100, keys: 'Ctrl+Shift+Space' })
})

test('/overlay shows and changes the settings, and says why keys cannot be taken', async ($: any, on: any) => {
  const { clock, disk } = world(on)
  await start($)
  await clock.advance(100)
  const run = async (args: string) => (await $.command.run({ command: 'overlay', args })).text as string
  const options = () => JSON.parse(disk.get(SETTINGS)!.text).pluginConfigs['game-overlay'].options
  expect(await run('')).toContain('Smoothness: 30\nKeys: Ctrl+Shift+Space')
  expect(await run('keys ctrl+alt+f9')).toBe('Keys: Ctrl+Alt+F9')
  expect(await run('smoothness 0')).toBe('Smoothness: 0')
  expect(options()).toEqual({ keys: 'Ctrl+Alt+F9', smoothness: 0 })
  for (const right of ['C', 'Shift+C', 'Ctrl+C', 'F9', 'Shift+Tab', 'Alt+1']) expect(await run(`keys ${right}`)).toBe(`Keys: ${right}`)
  for (const wrong of ['ctrl', 'ctrl+shift', 'ctrl+ctrl+c', 'ctrl+shift+enter', 'hello']) expect(await run(`keys ${wrong}`)).toContain(`Keys cannot be "${wrong}"`)
  expect(options().keys).toBe('Alt+1')
})

// As Claude keeps a chat: one line each, with the line before it.
const stamp = (kind: string) => btoa(`\b\x04\x12\x10\n\x0eB${String.fromCharCode(kind.length)}${kind}${'\0'.repeat(80)}`)
const line = (uuid: string, parentUuid: string | null, type: string, content: unknown, more = {}) => `${JSON.stringify({ uuid, parentUuid, type, message: { content }, ...more })}\n`
const thinks = (kind: string, thinking: string) => [{ type: 'thinking', thinking, signature: stamp(kind) }]

test('the file of a chat gives every word, what is sent while Claude works too, and never the thinking', () => {
  const talk = talkOf()
  talk.add('cut in half"}\n' + line('a', null, 'user', 'Build it'))
  talk.add(line('b', 'a', 'assistant', thinks('thinking', 'PRIVATE')) + line('c', 'b', 'assistant', thinks('narration', 'I start with the wall.')) + line('c2', 'c', 'assistant', [{ type: 'thinking', thinking: 'PRIVATE', signature: 'no stamp' }]))
  talk.add(line('d', 'c2', 'assistant', [{ type: 'tool_use', name: 'Bash' }]) + line('e', 'd', 'user', [{ type: 'tool_result', content: 'ok' }]))
  talk.add(line('f', 'e', 'attachment', undefined, { attachment: { type: 'queued_command', prompt: 'And paint it red' } }) + line('g', 'f', 'attachment', undefined, { attachment: { type: 'date' } }))
  talk.add(line('h', null, 'user', 'This session is being continued', { logicalParentUuid: 'g', isCompactSummary: true }) + line('i', 'h', 'user', 'For Claude only', { isMeta: true }))
  talk.add(line('x', 'i', 'user', 'Taken back') + line('s', 'x', 'assistant', 'From a helper', { isSidechain: true }) + line('j', 'i', 'assistant', [{ type: 'text', text: 'Done.' }]) + line('k', 'j', 'user', [{ type: 'image' }]))
  expect(talk.said(99).filter(({ text, tools }) => text || tools.length)).toEqual([
    { role: 'user', text: 'Build it', tools: [] },
    { role: 'assistant', text: 'I start with the wall.', tools: [] },
    { role: 'assistant', text: '', tools: ['Bash'] },
    { role: 'user', text: 'And paint it red', tools: [] },
    { role: 'assistant', text: 'Done.', tools: [] },
    { role: 'user', text: '(Picture)', tools: [] },
  ])
})

test('a chat that was compacted keeps what was said before, even where the line before it is gone', () => {
  const talk = talkOf()
  talk.add(line('a', null, 'user', 'One') + line('b', null, 'system', undefined, { logicalParentUuid: 'gone' }) + line('c', 'b', 'user', 'Two'))
  expect(talk.said(9).map(({ text }) => text)).toEqual(['One', 'Two'])
  talk.add(line('d', null, 'user', 'Begun anew'))
  expect(talk.said(9).map(({ text }) => text)).toEqual(['Begun anew'])
})

test('the file is read on from where it was, and not while a line is being written', async () => {
  let file = line('a', null, 'user', 'One')
  const reads: number[] = []
  const $: any = { session: { info: async () => ({ transcriptPath: 'chat.jsonl' }) }, fs: { stat: async () => ({ size: file.length }), read: async (_: string, { offset, length }: any) => (reads.push(offset), file.slice(offset, offset + length)) } }
  const talk = talkOf()
  const texts = async () => (await readTalk($, talk, 99)).map(({ text }) => text)
  expect(await texts()).toEqual(['One'])
  const first = file.length
  const next = line('b', 'a', 'user', 'Two')
  file += next.slice(0, 9)
  expect(await texts()).toEqual(['One'])
  file += next.slice(9)
  expect(await texts()).toEqual(['One', 'Two'])
  await texts()
  expect(reads).toEqual([0, first, first])
})
