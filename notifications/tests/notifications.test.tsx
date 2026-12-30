import { expect, mock, test } from 'claude-code/testing'

const manifest = {
  userConfig: {
    position: { type: "string", title: "Position", options: ["Top right", "Top left", "Bottom right", "Bottom left"], default: "Top right" },
    duration: { type: "string", title: "Stays for", options: ["5 seconds", "10 seconds", "30 seconds", "5 minutes"], default: "10 seconds" },
    transparency: { type: "number", title: "Transparency", min: 0, max: 50, default: 0 },
    sound: { type: "boolean", title: "Sound", default: true },
    volume: { type: "number", title: "Volume", min: 0, max: 100, default: 70 },
  },
}

const world = (on: any, { root = 'D:\\my-game', entrypoint = 'claude-desktop', off = [] as string[], banner = 'off' as unknown } = {}) => {
  const clock = mock.clock(on)
  const store = new Map<string, unknown>()
  const shown: any[] = []
  const box = { text: '' }
  const app = { banner }
  on('store.get', (_: any, e: any) => ({ value: store.get(e.key) }))
  on('store.set', (_: any, e: any) => (store.set(e.key, e.value), { value: undefined }))
  on('state.get', { plugin: 'mod-dock' }, () => ({ value: { value: off, version: 1 } }))
  on('env.get', (_: any, e: any) => ({ value: e.name === 'USERPROFILE' ? 'C:\\Users\\me' : undefined }))
  on('session.id', () => ({ value: 'one' }))
  on('session.root', () => ({ value: root }))
  on('session.repo', () => ({ value: null }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('fs.list', () => ({ value: ['1.json', '1.key', '2.json', '3.json'].map(name => ({ name, kind: 'file', size: 0, mtimeMs: 0, isLink: false })) }))
  const disk = new Map<string, string>([['C:/Users/me/.claude/plugins/installed_plugins.json', '{"plugins":{"other@shop":[],"notifications@shop":[]}}']])
  const at = (path: string) => path.replaceAll('\\', '/')
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: 'C:\\Users\\me\\.claude\\plugins\\data\\notifications-shop' } }))
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
  on('fs.stat', (_: any, { path }: any) => {
    if (!disk.has(at(path))) throw new Error('ENOENT')
    return { value: { kind: 'file', size: 1, mtimeMs: 0, isLink: false, version: disk.get(at(path))!.length } }
  })
  on('fs.write', (_: any, { path, text }: any) => (disk.set(at(path), text), { value: { isSet: true, version: 1 } }))
  on('fs.read', (_: any, { path }: any, next: any) => at(path).endsWith('plugin.json') ? { value: JSON.stringify(manifest) } : disk.has(at(path)) ? { value: disk.get(at(path)) } : ({ value: path.endsWith('1.json') ? '{"sess' : JSON.stringify(path.endsWith('2.json') ? { sessionId: 'two' } : { sessionId: 'one', name: 'Double jump', entrypoint, hostSessionId: 'local_1' }) }))
  on('process.run', (_: any, { argv, init }: any) => {
    expect(argv[0]).toBe('powershell.exe')
    shown.push(JSON.parse(init.env.NOTICE))
    return { value: { exitCode: 0, stdout: 'gone', stderr: '' } }
  })
  on('mcp.call', (_: any, e: any) => {
    expect([e.server, e.tool]).toEqual(['ccd_settings', 'get_settings'])
    if (app.banner === 'unreadable') throw new Error('no such server')
    return { value: { isError: false, content: [{ type: 'text', text: JSON.stringify({ settings: [{ key: 'task_complete_notifications', value: app.banner }] }) }] } }
  })
  on('prompt.read', () => ({ value: { text: box.text, cursor: 0 } }))
  on('prompt.fill', (_: any, e: any) => ((box.text += e.text), { isFilled: true }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: 'Done.' }))
  return { clock, store, shown, box, app, disk }
}
const start = ($: any) => $.session.start({ cwd: 'D:\\my-game', surface: null, isInteractive: false })
const begin = ($: any, turnId: string, agentId?: string) => $.turn.start({ text: 'Go', turnId, ...(agentId && { agentId }) })
const end = ($: any, turnId: string, reason = 'answer', agentId?: string) => $.turn.complete({ turnId, reason, answer: 'Done.', durationMs: 1, isAnswered: true, ...(agentId && { agentId }) })
const work = async ($: any, clock: any, reason?: string, agentId?: string) => {
  await begin($, 't', agentId)
  await end($, 't', reason, agentId)
  await clock.advance(2000)
}

test('a finished reply is told with the project, the session and its link', async ($, on) => {
  const { clock, shown } = world(on)
  await start($)
  await work($, clock)
  expect(shown).toEqual([{ title: 'Project my-game has finished its work', text: 'Double jump', link: 'claude://claude.ai/epitaxy/local_1', chat: 'local_1', position: 'Top right', seconds: 10, transparency: 0, volume: 70 }])
})

test('one that failed says so, one the person stopped and a helper say nothing', async ($, on) => {
  const { clock, shown } = world(on)
  await work($, clock, 'aborted')
  await work($, clock, 'answer', 'helper')
  expect(shown).toEqual([])
  await work($, clock, 'error')
  expect(shown).toMatchObject([{ title: 'Project my-game stopped with a problem', isError: true }])
})

test('a reply that is followed by the next one at once is not the end', async ($, on) => {
  const { clock, shown } = world(on)
  await begin($, 'a')
  await end($, 'a')
  await begin($, 'b')
  await clock.advance(5000)
  expect(shown).toEqual([])
  await end($, 'b')
  await clock.advance(2000)
  expect(shown.length).toBe(1)
})

test('what Claude waits for is told too, unless it is over at once', async ($, on) => {
  const { clock, shown } = world(on)
  let decision: unknown
  on('classic.PermissionRequest', () => (decision ? { decision } : {}) as any)
  on('classic.Elicitation', () => ({}))
  let answer = (_: unknown) => {}
  on('tool.call', { tool: 'AskUserQuestion' }, () => new Promise(resolve => { answer = resolve }) as any)
  const ask = async (tool_name: string) => {
    await $.classic.PermissionRequest({ tool_name, tool_input: {} } as any)
    await clock.advance(2000)
  }
  await ask('Bash')
  await ask('ExitPlanMode')
  await ask('AskUserQuestion') // comes as a call as well
  await $.classic.Elicitation({ mcp_server_name: 'mail', message: 'Sign in' } as any)
  await clock.advance(2000)
  const call = $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
  await clock.advance(2000)
  answer({ result: {} })
  await call
  const all = ['needs your permission', 'has a plan ready for you', 'needs your input', 'has a question for you']
  expect(shown.map(one => one.title)).toEqual(all.map(says => `Project my-game ${says}`))
  expect(shown.every(one => one.isWaiting === true && one.chat === 'local_1' && one.text === 'Double jump')).toBe(true)
  decision = { behavior: 'allow' }
  await ask('Bash')
  const quick = $.tool.call({ tool: 'AskUserQuestion', questions: [] } as any)
  await clock.advance(100)
  answer({ result: {} })
  await quick
  await clock.advance(2000)
  expect(shown.length).toBe(all.length)
})

test('a session without a folder goes by its name alone', async ($, on) => {
  const { clock, shown } = world(on, { root: 'C:\\x\\scratch-workspaces\\1\\scratch-2026' })
  await work($, clock)
  expect(shown[0].title).toBe('Claude has finished its work')
})

test('nothing shows outside the desktop app', async ($, on) => {
  const { clock, shown } = world(on, { entrypoint: 'cli' })
  await work($, clock)
  expect(shown).toEqual([])
})

test('nothing shows once the toolbar has turned it off', async ($, on) => {
  const { clock, shown } = world(on, { off: ['notifications'] })
  await work($, clock)
  expect(shown).toEqual([])
})

test('the settings count, and no sound is no volume', { options: { position: 'Bottom left', duration: '5 seconds', transparency: 15, sound: false, volume: 40 } }, async ($, on) => {
  const { clock, shown } = world(on)
  await work($, clock)
  expect(shown).toMatchObject([{ position: 'Bottom left', seconds: 5, transparency: 15, volume: 0 }])
})

const FILE = 'C:/Users/me/.claude/settings.json'
test('the command shows and changes the settings, and leaves the rest of the file alone', async ($, on) => {
  const { clock, shown, disk } = world(on)
  await start($)
  disk.set(FILE, JSON.stringify({ theme: 'dark', pluginConfigs: { 'notifications@shop': { options: { volume: 40 } }, other: { options: { a: 1 } } } }))
  const run = async (args: string) => (await $.command.run({ command: 'notifications', args } as any)).text!
  const options = () => JSON.parse(disk.get(FILE)!).pluginConfigs['notifications@shop'].options
  expect(await run('')).toBe('Settings\nPosition: Top right\nStays for: 10 seconds\nTransparency: 0\nSound: on\nVolume: 40\n\nTo change one, type its name, such as:\n/notifications position\n\nTo see a popup with these settings:\n/notifications test')
  expect(await run('Settings')).toBe(await run(''))
  expect(await run('volume')).toBe('Volume: 40\n\nTo change it, type a number from 0 to 100, such as:\n/notifications volume 50')
  expect(await run('sound')).toBe('Sound: on\n\nTo change it, type one of these:\n/notifications sound on\n/notifications sound off')
  expect(await run('Stays for 5 minutes')).toBe('Stays for: 5 minutes')
  expect(await run('  POSITION  top  left ')).toBe('Position: Top left')
  expect(await run('volume 55%')).toBe('Volume: 55')
  expect(await run('sound off')).toBe('Sound: off')
  expect(options()).toEqual({ volume: 55, duration: '5 minutes', position: 'Top left', sound: false })
  await clock.advance(100)
  expect(shown.at(-1)).toMatchObject({ isPreview: true, position: 'Top left', seconds: 300, volume: 0 })
  const before = disk.get(FILE)
  for (const [args, answer] of [['volume 101', '0 to 100'], ['volume loud', '0 to 100'], ['stays for 5', '/notifications stays for 5 minutes'], ['sound maybe', 'sound off'], ['colour red', 'no setting "colour red"']])
    expect(await run(args!)).toContain(answer!)
  expect(disk.get(FILE)).toBe(before)
  expect(JSON.parse(before!)).toMatchObject({ theme: 'dark', pluginConfigs: { other: { options: { a: 1 } } } })
  const count = shown.length
  expect(await run(' Test ')).toBe('Here is a popup with your settings.')
  await clock.advance(100)
  expect(shown.length).toBe(count + 1)
  disk.set(FILE, '{ "half')
  const late = run('volume 10')
  await clock.advance(1000)
  expect(await late).toContain('could not be saved')
  expect(disk.get(FILE)).toBe('{ "half')
})

const BAND = { component: 'AbovePrompt', plugin: 'notifications', surface: 'desktop', props: { hasSurvey: false } }
const labels = async (ui: any) => (await ui.findAll({ type: 'Button' })).map((one: any) => one.label ?? one.props?.label)

test("the first time, it asks to turn off Claude's own notification and writes the request, once", async ($, on) => {
  const { clock, store, box } = world(on, { banner: null })
  box.text = 'My draft'
  await start($)
  await clock.advance(2000)
  const ui = await $.ui.mount(BAND as any)
  expect(await labels(ui)).toEqual(['Keep both', 'Turn it off'])
  await ui.press({ key: 'off' })
  expect(box.text).toBe('My draft\nTurn off "Task complete notifications" in the settings of the Claude app.')
  expect(store.get('answered')).toBe(true)
  expect(await labels(ui)).toEqual([])
  await start($)
  await clock.advance(2000)
  expect(await labels(ui)).toEqual([])
  await ui.unmount()
})

test('keeping both changes nothing, and the question goes in the other sessions too', async ($, on) => {
  const { clock, store, box } = world(on, { banner: 'unreadable' })
  await start($)
  await clock.advance(2000)
  const ui = await $.ui.mount(BAND as any)
  expect((await labels(ui)).length).toBe(2)
  store.set('answered', true) // answered elsewhere
  await clock.advance(11_000)
  expect(await labels(ui)).toEqual([])
  store.clear()
  await start($)
  await clock.advance(2000)
  await ui.press({ key: 'keep' })
  expect([box.text, store.get('answered')]).toEqual(['', true])
  await ui.unmount()
})

test('nobody is asked who has turned it off already, and the question goes once they do', async ($, on) => {
  const { clock, app } = world(on)
  await start($)
  await clock.advance(2000)
  const ui = await $.ui.mount(BAND as any)
  expect(await labels(ui)).toEqual([])
  app.banner = 'banner'
  await start($)
  await clock.advance(2000)
  expect((await labels(ui)).length).toBe(2)
  app.banner = 'off'
  await clock.advance(11_000)
  expect(await labels(ui)).toEqual([])
  await ui.unmount()
})

test('turned off in the toolbar and still loaded, its command does nothing and says so', async ($, on) => {
  on('state.get', { plugin: 'mod-dock', key: 'off' } as any, () => ({ value: { value: ['notifications'], version: 1 } }))
  const answer = await $.command.run({ command: 'notifications', args: 'open' } as any)
  expect(answer.text).toContain('/mods notifications')
})
