import { expect, mock, test } from 'claude-code/testing'
import { register } from '../hooks/register'
import { isNewer } from '../hooks/updates'

const START = { cwd: 'D:\\Game', surface: 'desktop', isInteractive: true } as const
const BAND = {
  plugin: 'mod-dock',
  component: 'AbovePrompt',
  surface: 'desktop',
  requestId: 'above-prompt',
  props: { hasSurvey: false, isWorking: false, maxRows: 12, bodyColumns: 100, scroll: { offset: 0, bodyRows: 12 }, view: {} },
} as const

type Plugin = { name: string; scope: string; state: string }
const mod = (name: string, scope = 'session', state = 'enabled'): Plugin => ({ name, scope, state })

// Stands for the engine. The mods in here are made up: the dock must not know any.
const world = (on: any, plugins: Plugin[], files: Record<string, string> = {}) => {
  const clock = mock.clock(on)
  const state = { root: 'D:\\Game', repo: null as null | string, plugins }
  const store = new Map<string, unknown>([['panel', { name: 'mod-dock', at: 1 }]]) // the settings are open
  on('store.get', (_: any, e: any) => ({ value: store.get(e.key) }))
  on('store.keys', () => ({ value: [...store.keys()] }))
  on('store.set', (_: any, e: any) => (store.set(e.key, e.value), { value: undefined }))
  on('state.get', { plugin: 'engine' }, () => ({ value: { value: state.plugins, version: 1 } }))
  // Whole paths first: the settings, the plugins from marketplaces, and what a mod lets the person set.
  const disk = new Map<string, { text: string; version: number }>()
  const put = (path: string, value: unknown) => disk.set(path, { text: typeof value === 'string' ? value : JSON.stringify(value), version: (disk.get(path)?.version ?? 0) + 1 })
  const at = (path: string) => {
    const whole = path.replaceAll('\\', '/')
    return disk.get(whole) ?? [...disk].find(([name]) => name.startsWith('../') && whole.endsWith(name.slice(2)))?.[1]
  }
  const panes = { isOpen: false, isShown: true, did: [] as string[] }
  on('ui.panes', () => ({ value: panes.isOpen ? [{ id: 'mods', title: 'Settings', isShown: panes.isShown, isFocused: false, isPlaced: true }] : [] }))
  on('ui.open', (_: any, e: any) => (panes.did.push(`open ${e.id}`), (panes.isOpen = panes.isShown = true), { value: { isPlaced: true } }))
  on('ui.close', (_: any, e: any) => (panes.did.push(`close ${e.id}`), (panes.isOpen = false), { value: undefined }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PID: '7', CLAUDE_PLUGIN_DATA: 'C:\\Users\\me\\.claude\\plugins\\data\\mod-dock' } }))
  on('fs.stat', (_: any, e: any) => {
    const file = at(e.path)
    if (!file) throw new Error('ENOENT')
    return { value: { kind: 'file', size: file.text.length, mtimeMs: 0, isLink: false, version: file.version } }
  })
  on('fs.write', (_: any, e: any) => {
    const version = at(e.path)?.version ?? 0
    if (e.ifVersion !== version) return { value: { isSet: false, version } }
    put(e.path.replaceAll('\\', '/'), e.text)
    return { value: { isSet: true, version: version + 1 } }
  })
  on('fs.read', (_: any, e: any) => {
    const whole = at(e.path)
    if (whole) return { value: whole.text }
    const mod = /([^/\\]+)[/\\]hooks[/\\]hooks\.json$/.exec(e.path)?.[1]
    if (mod !== undefined) {
      if (mod.includes('skills')) throw new Error('no such file')
      return { value: '{ "modules": ["./register.tsx"] }' }
    }
    const name = /([^/\\]+)[/\\]dock\.json$/.exec(e.path)?.[1] ?? ''
    if (!(name in files)) throw new Error('no such file')
    return { value: files[name] }
  })
  on('session.root', () => ({ value: state.root }))
  on('session.repo', () => ({ value: state.repo === null ? null : { root: state.repo, remote: null, internal: false, name: null } }))
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  return { clock, state, store, disk, put, panes }
}
// What the row's buttons say, and what is on their pictures: the letter, or `~` for lines of the mod's own.
const buttons = async (ui: any) => (await ui.findAll({ type: 'Button' })).map((one: any) => one.props)
const mods = async (ui: any) => {
  const pictures = (await ui.findAll({ type: 'Svg' })).map((one: any) => one.props.source as string)
  return (await buttons(ui))
    .map(({ label }: any, at: number) => `${/<text[^>]*>(.*?)<\/text>/.exec(pictures[at]!)?.[1] ?? '~'} ${label}`)
    .slice(0, -1)
}
const answer = async ($: any, args = '') => (await $.command.run({ command: 'mods', args })).text as string
const run = async ($: any, args = '') => (await answer($, args)).split('\n\nCommands')[0]

test('shows the mods that are loaded, whatever they are, and no other plugins', async ($, on) => {
  const { state } = world(on, [mod('mod-dock'), mod('big-clock'), mod('skills-only', 'user'), mod('some-skills'), mod('built', 'builtin'), mod('broken', 'session', 'failed'), mod('resting', 'session', 'disabled')])
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect(await mods(ui)).toEqual(['B Big clock: on'])
  await ui.unmount()
  // One made later, one that was removed.
  state.plugins = [mod('mod-dock'), mod('timer')]
  const later = await $.ui.mount(BAND)
  expect(await mods(later)).toEqual(['T Timer: on'])
  await later.unmount()
  state.plugins = [mod('mod-dock')]
  const none = await $.ui.mount(BAND)
  expect(await mods(none)).toEqual([])
  await none.unmount()
})

test('a mod can bring its own icon, and its parts go with it', async ($, on) => {
  world(on, [mod('clock'), mod('clock-face'), mod('torn')], { clock: '{"icon":"◷","label":"My clock"}', 'clock-face': '{"partOf":"clock"}', torn: '{"icon"' })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect(await mods(ui)).toEqual(['◷ My clock: on', 'T Torn: on'])
  await ui.unmount()
})

test('a mod can bring lines of its own, and ones that are not right leave the letter', async ($, on) => {
  const paths = { clock: 'M4 4l16 16', torn: '"/><script>', long: `M${'1 '.repeat(5000)}` }
  world(on, Object.keys(paths).map(name => mod(name)), Object.fromEntries(Object.entries(paths).map(([name, path]) => [name, JSON.stringify({ path })])))
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect(await mods(ui)).toEqual(['~ Clock: on', 'T Torn: on', 'L Long: on'])
  await ui.unmount()
})

test('a letter that means something in a picture is written out', async ($, on) => {
  world(on, [mod('clock')], { clock: '{"icon":"<"}' })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect(await mods(ui)).toEqual(['&#60; Clock: on'])
  await ui.unmount()
})

for (const [count, length] of [[12, 7000], [30, 2000], [60, 100]] as const)
  test(`the row is there with ${count} mods that bring lines of ${length} letters`, async ($, on) => {
    const names = Array.from({ length: count }, (_, at) => `m${at}`)
    world(on, names.map(name => mod(name)), Object.fromEntries(names.map(name => [name, JSON.stringify({ path: 'M1 1'.repeat(length / 4) })])))
    await $.session.start(START)
    const ui = await $.ui.mount(BAND)
    expect((await mods(ui)).length).toBe(count)
    expect((await buttons(ui)).at(-1).key).toBe('settings')
    await ui.unmount()
  })

test('an icon switches its mod, the gear shows the settings and puts them away', async ($, on) => {
  const { panes, store } = world(on, [mod('clock')])
  store.delete('panel')
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'mod-clock' })
  expect(await mods(ui)).toEqual(['C Clock: off'])
  await ui.press({ key: 'mod-clock' })
  await ui.press({ key: 'settings' })
  await ui.press({ key: 'settings' })
  await ui.press({ key: 'settings' })
  panes.isShown = false // behind another one
  await ui.press({ key: 'settings' })
  expect(panes.did).toEqual(['close settings', 'open mods', 'close mods', 'open mods', 'open mods'])
  expect(await mods(ui)).toEqual(['C Clock: on']) // the gear switches no mod
  await ui.unmount()
})

test('the command opens and closes the panel and the settings, and turns a mod on or off by word', async ($, on) => {
  const { panes, store } = world(on, [mod('clock'), mod('timer')])
  store.delete('panel')
  await $.session.start(START)
  expect(await answer($)).toContain('/mods settings clock: opens the settings of this mod')
  expect(await run($, 'Clock off')).toBe('Clock: off\nTimer: on')
  expect(await run($, 'clock  off')).toBe('Clock: off\nTimer: on') // off already
  expect(await run($, 'clock on')).toBe('Clock: on\nTimer: on')
  await run($, 'close')
  expect(panes.isOpen).toBe(false)
  expect(await run($, 'settings clock')).toBe('The settings of Clock are open beside the chat.')
  const ui = await $.ui.mount(PANE)
  expect(await ui.find({ key: 'back' }) ?? (await buttons(ui)).find((one: any) => one.label === 'Back to all settings')).toBeTruthy()
  expect(await run($, 'settings')).toBe('The settings are open beside the chat.')
  expect((await buttons(ui)).some((one: any) => one.label === 'Back to all settings')).toBe(false)
  expect(await run($, 'settings nothing')).toContain('There is no mod "nothing"')
  expect(await run($, 'close')).toContain('/mods open')
  expect(panes.isOpen).toBe(false)
  expect(await run($, 'updates')).toContain('Clock: ')
  expect(await answer($, 'clok')).toContain('There is no mod or command "clok"')
  await ui.unmount()
})

test('the gear is brighter while the settings are open', async ($, on) => {
  const { store } = world(on, [mod('clock')])
  store.delete('panel')
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const seen = async () => [(await buttons(ui)).at(-1).label, ((await ui.findAll({ type: 'Svg' })) as any[]).at(-1).props.source.includes('fill-opacity="0.34"')]
  // Nothing else is in the panel, so whether it is open shows on the gear alone.
  await ui.press({ key: 'settings' })
  const first = await seen()
  await ui.press({ key: 'settings' })
  expect([first, await seen()].sort()).toEqual([['Close settings', true], ['Settings', false]])
  expect(await ui.find({ key: 'panel' })).toBeUndefined()
  await ui.unmount()
})

for (const [iconSize, pixels] of [['Small', 22], ['Medium', 26], ['Large', 30], ['Huge', 26]] as const)
  test(`the icons are ${pixels} pixels with the size ${iconSize}`, { options: { iconSize } }, async ($, on) => {
    world(on, [mod('clock')])
    await $.session.start(START)
    const ui = await $.ui.mount(BAND)
    expect((await ui.findAll({ type: 'Svg' }))[0].props).toMatchObject({ width: pixels, height: pixels })
    expect(await ui.find({ type: 'Text', text: /Clock/ })).toBeTruthy()
    await ui.unmount()
  })

test('without names nothing shows up under the pointer', { options: { names: false } }, async ($, on) => {
  world(on, [mod('clock')])
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  expect(await ui.findAll({ type: 'Text' })).toEqual([])
  expect(await mods(ui)).toEqual(['C Clock: on'])
  await ui.unmount()
})

const PANE = { ...BAND, component: 'Pane', requestId: 'mods', props: { title: 'Settings', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } } as const
const SETTINGS = 'C:/Users/me/.claude/settings.json'
const INSTALLED = 'C:/Users/me/.claude/plugins/installed_plugins.json'
const manifest = (name: string, userConfig?: unknown) => ({ name, userConfig })
const FIELDS = {
  face: { type: 'string', title: 'Face', options: ['Round', 'Square'], default: 'Round' },
  ticks: { type: 'boolean', title: 'Ticks', default: false },
  hours: { type: 'number', title: 'Hours', min: 1, max: 24, default: 12 },
  link: { type: 'string', title: 'Link', required: true },
  token: { type: 'string', title: 'Token', sensitive: true },
}
const said = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((one: any) => one.text)
const open = async ($: any, name?: string) => {
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  if (name) await ui.press({ key: `open-${name}` })
  return ui
}

test('the settings list the toolbar and every mod there is, and each has a page of its own', async ($, on) => {
  const { state, put } = world(on, [mod('mod-dock'), mod('clock'), mod('timer')], { clock: JSON.stringify({ groups: { Looks: ['ticks', 'gone'] } }) })
  put('../clock/.claude-plugin/plugin.json', manifest('clock', FIELDS))
  const ui = await open($)
  expect((await buttons(ui)).map((one: any) => one.key)).toEqual(['open-mod-dock', 'open-clock', 'open-timer'])
  expect(await said(ui)).toEqual(expect.arrayContaining(['Face, hours, link, looks', 'No settings', 'Mods']))
  await ui.press({ key: 'open-clock' })
  const words = await said(ui)
  expect(words).toEqual(expect.arrayContaining(['Clock', 'Looks', 'Face', 'Ticks', 'Hours', 'Link', 'Not shown here: Token']))
  expect((await ui.find({ type: 'Select' })).props.value).toBe('Round')
  await ui.press({ key: 'back' })
  await ui.press({ key: 'open-timer' })
  expect(await ui.findAll({ type: 'Select' })).toEqual([])
  state.plugins = [mod('mod-dock'), mod('clock')] // removed while its page is open
  await ui.unmount()
  const later = await $.ui.mount(PANE)
  expect((await buttons(later)).map((one: any) => one.key)).toEqual(['open-mod-dock', 'open-clock'])
  await later.unmount()
})

test('a setting is saved for its mod, and everything else in the file stays', async ($, on) => {
  const { disk, put } = world(on, [mod('mod-dock'), mod('clock')])
  put('../clock/.claude-plugin/plugin.json', manifest('clock', FIELDS))
  put(SETTINGS, { theme: 'dark', pluginConfigs: { other: { options: { a: 1 } }, clock: { mcpServers: { x: {} }, options: { face: 'Square', token: 'kept' } } } })
  const ui = await open($, 'clock')
  const saved = () => JSON.parse(disk.get(SETTINGS)!.text)
  expect((await ui.find({ type: 'Select' })).props.value).toBe('Square')
  await ui.press({ key: 'ticks' })
  await ui.select({ key: 'Face', value: 'Round' })
  await ui.input({ key: 'Hours', text: ' 24 ', kind: 'submit' })
  const all = { theme: 'dark', pluginConfigs: { other: { options: { a: 1 } }, clock: { mcpServers: { x: {} }, options: { face: 'Round', token: 'kept', ticks: true, hours: 24 } } } }
  expect(saved()).toEqual(all)
  for (const [key, text, problem] of [['Hours', '25', /24 at most/], ['Hours', '0', /at least 1/], ['Hours', 'x', /a number/], ['Hours', '', /a number/], ['Link', ' ', /cannot be empty/]] as const) {
    await ui.input({ key, text, kind: 'submit' })
    expect(await ui.find({ type: 'Text', text: problem })).toBeTruthy()
  }
  expect(saved()).toEqual(all)
  await ui.unmount()
})

test('a mod from a marketplace is found by both of its names', async ($, on) => {
  const { disk, put } = world(on, [mod('mod-dock'), mod('far', 'user')])
  put(INSTALLED, { version: 2, plugins: { 'farther@shop': [{ installPath: 'C:\\plugins\\farther' }], 'far@shop': [{ installPath: 'C:\\plugins\\far' }] } })
  put('C:/plugins/far/.claude-plugin/plugin.json', manifest('far', { ticks: FIELDS.ticks }))
  await $.session.start(START)
  const list = await $.ui.mount({ ...BAND, plugin: 'engine', component: 'AbovePromptList', props: { rows: [{ plugin: 'far', id: 'far' }] } } as any)
  await list.unmount()
  const ui = await open($, 'far')
  await ui.press({ key: 'ticks' })
  expect(JSON.parse(disk.get(SETTINGS)!.text)).toEqual({ pluginConfigs: { 'far@shop': { options: { ticks: true } } } })
  await ui.unmount()
})

test('settings that cannot be read are never written over', async ($, on) => {
  const { clock, disk, put } = world(on, [mod('mod-dock'), mod('clock')])
  put('../clock/.claude-plugin/plugin.json', manifest('clock', FIELDS))
  put(SETTINGS, '{ "theme": "dark", ')
  const ui = await open($, 'clock')
  const pressed = ui.press({ key: 'ticks' })
  for (let i = 0; i < 6; i++) await clock.advance(100)
  await pressed
  expect(disk.get(SETTINGS)!.text).toBe('{ "theme": "dark", ')
  expect(await ui.find({ type: 'Text', text: /could not be saved/ })).toBeTruthy()
  await ui.unmount()
})

test('off is kept for each project on its own', async ($, on) => {
  const { clock, state, store } = world(on, [mod('clock'), mod('timer')])
  await $.session.start(START)
  expect(await run($, 'Timer')).toBe('Clock: on\nTimer: off')
  expect(store.get('off:d:/game')).toEqual(['timer'])
  state.root = 'D:\\Pay'
  await clock.advance(2000)
  expect(await run($)).toBe('Clock: on\nTimer: on')
  state.root = 'd:/game/'
  await clock.advance(2000)
  expect(await run($)).toBe('Clock: on\nTimer: off')
  expect(await run($, 'timer')).toBe('Clock: on\nTimer: on')
})

test('more icons than fit scroll sideways, and it rests without mods, in the terminal and while the app asks something', async ($, on) => {
  const { state } = world(on, Array.from({ length: 10 }, (_, at) => mod(`m${at}`)))
  await $.session.start(START)
  const scrolls = async (bodyColumns: number) => {
    const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns } })
    const boxes = (await ui.findAll({ type: 'Box' })).filter((one: any) => one.props.overflowX === 'scroll')
    await ui.unmount()
    return boxes.length
  }
  expect(await scrolls(100)).toBe(0)
  expect(await scrolls(40)).toBe(1)
  const none = async (site: any) => {
    const ui = await $.ui.mount(site)
    expect(await buttons(ui)).toEqual([])
    await ui.unmount()
  }
  await none({ ...BAND, surface: 'terminal' })
  await none({ ...BAND, props: { ...BAND.props, hasSurvey: true } })
  state.plugins = [mod('mod-dock')]
  await none(BAND)
})

// Claude with a list of mods on this computer: what is installed where, and its `plugin` command. `reload` is the app
// loading what is on in the project's folder, which it does some seconds after a change.
const HOME = 'C:/Users/me/.claude'
const shop = (on: any, installed: Record<string, { scope: string; projectPath?: string; version?: string }[]>, source = 'directory') => {
  const all = world(on, [mod('mod-dock', 'user')])
  const { put, disk, state } = all
  const ran: string[] = []
  const touched: string[] = []
  const flags = { isBroken: false, gone: '' }
  const list: Record<string, any[]> = {}
  const online: Record<string, string> = {} // the versions on GitHub
  for (const [id, copies] of Object.entries({ 'mod-dock@shop': [{ scope: 'user' }], ...installed })) list[id] = copies.map(one => ({ ...one, installPath: `C:/copies/${id}` }))
  const save = () => put(INSTALLED, { version: 2, plugins: list })
  const read = (path: string) => JSON.parse(disk.get(path)?.text ?? '{}')
  put(`${HOME}/plugins/known_marketplaces.json`, { shop: { source: { source }, installLocation: 'C:/shop' } })
  put('C:/shop/.claude-plugin/marketplace.json', { plugins: [{ name: 'mod-dock', source: './mod-dock' }, { name: 'clock', source: './clock' }, { name: 'some-skills', source: './some-skills' }, { name: 'timer', source: './timer' }, { name: 'elsewhere', source: { source: 'github', repo: 'a/b' } }] })
  put(SETTINGS, { enabledPlugins: Object.fromEntries(Object.entries(list).filter(([, copies]) => copies.some(one => one.scope === 'user')).map(([id]) => [id, true])) })
  save()
  const local = () => `${state.root.replaceAll('\\', '/')}/.claude/settings.local.json`
  const reload = () => {
    const isOn = (id: string) => read(local()).enabledPlugins?.[id] ?? read(SETTINGS).enabledPlugins?.[id] ?? false
    state.plugins = Object.keys(list).map(id => mod(id.split('@')[0]!, 'user', isOn(id) ? 'enabled' : 'disabled'))
  }
  reload()
  on('process.run', (_: any, { argv, init }: any) => {
    if (argv[0] === 'where.exe') return { value: { exitCode: 1, stdout: '', stderr: '' } } // no Git, so PowerShell
    if (argv.includes('-EncodedCommand')) return { value: { exitCode: 0, stdout: `ran ${atob(argv.at(-1)).replaceAll('\0', '')} in ${init.env.CLAUDE_PLUGIN_ROOT}`, stderr: '' } }
    if (argv.includes('-NoProfile') || argv[0] === 'sh') return { value: { exitCode: 0, stdout: 'C:\\app\\claude.exe\r\n', stderr: '' } }
    expect(argv[0]).toBe('C:\\app\\claude.exe')
    const [, , verb, id] = argv
    ran.push(argv.slice(2).join(' '))
    const cwd = init?.cwd ?? ''
    if (flags.isBroken) return { value: { exitCode: 1, stdout: '', stderr: 'no' } }
    if (verb === 'marketplace') return { value: { exitCode: 0, stdout: '', stderr: '' } }
    if (verb === 'update') {
      const copy = list[id].find(one => one.scope === argv[5] && (one.projectPath === undefined || one.projectPath === cwd))
      copy.version = online[id.split('@')[0]!]
      save()
      return { value: { exitCode: 0, stdout: '', stderr: '' } }
    }
    const settingsAt = `${cwd.replaceAll('\\', '/')}/.claude/settings.local.json`
    const settings = read(settingsAt)
    const kept = settings.enabledPlugins ?? {}
    const scope = argv[argv.indexOf('--scope') + 1]
    // As Claude does: what is so already is refused.
    if ((verb === 'enable' || verb === 'disable') && ((scope === 'user' ? undefined : kept[id]) ?? read(SETTINGS).enabledPlugins?.[id] ?? false) === (verb === 'enable')) return { value: { exitCode: 1, stdout: '', stderr: 'already so' } }
    if (scope === 'user') {
      if (verb === 'disable' || verb === 'enable') {
        const all = read(SETTINGS)
        all.enabledPlugins[id] = verb === 'enable'
        put(SETTINGS, all)
        return { value: { exitCode: 0, stdout: '', stderr: '' } }
      }
      const others = (list[id] ?? []).filter(one => one.scope !== 'user')
      const all = read(SETTINGS)
      if (verb === 'install') (list[id] = [...others, { scope, installPath: `C:/copies/${id}` }]), (all.enabledPlugins[id] = true)
      else (others.length ? (list[id] = others) : delete list[id]), delete all.enabledPlugins[id]
      if (!list[id]) delete all.pluginConfigs?.[id]
      put(SETTINGS, all)
      save()
      return { value: { exitCode: 0, stdout: '', stderr: '' } }
    }
    expect(cwd).not.toBe(flags.gone)
    const rest = (list[id] ?? []).filter(one => !(one.scope === 'local' && one.projectPath === cwd))
    if (verb === 'install') (list[id] = [...rest, { scope: 'local', projectPath: cwd, installPath: `C:/copies/${id}` }]), (kept[id] = true)
    if (verb === 'uninstall') (rest.length ? (list[id] = rest) : delete list[id]), delete kept[id]
    if (verb === 'disable' || verb === 'enable') kept[id] = verb === 'enable'
    put(settingsAt, { ...settings, enabledPlugins: kept })
    const all = read(SETTINGS)
    if (!list[id] && all.pluginConfigs?.[id]) delete all.pluginConfigs[id], put(SETTINGS, all)
    save()
    return { value: { exitCode: 0, stdout: '', stderr: '' } }
  })
  const under = (path: string) => [...disk.keys()].filter(one => one.startsWith(`${path.replaceAll('\\', '/')}/`))
  on('fs.exists', (_: any, { path }: any) => ({ value: /^[A-Z]:[\\/][^\\/]+$/.test(path) ? path !== flags.gone : disk.has(path.replaceAll('\\', '/')) || under(path).length > 0 }))
  on('fs.list', (_: any, { path }: any) => {
    const rest = under(path).map(one => one.slice(path.length + 1).split('/'))
    return { value: [...new Map(rest.map(([name, ...deeper]) => [name, { name, kind: deeper.length > 0 ? 'dir' : 'file', size: 0, mtimeMs: 0, isLink: false }])).values()] }
  })
  on('fs.remove', (_: any, e: any) => {
    const path = e.path.replaceAll('\\', '/')
    expect(under(path)).toEqual([])
    if (disk.delete(path)) touched.push(path)
    return { value: undefined }
  })
  for (const event of ['fs.rename', 'fs.copy']) on(event, (_: any, e: any) => (touched.push(`${event} ${JSON.stringify(e)}`), { value: undefined }))
  const toasts: string[] = []
  on('ui.toast', (_: any, e: any) => (toasts.push(e.text), { value: undefined }))
  // The mods that are to rest, as the dock tells them.
  let resting: string[] = []
  on('state.set', { plugin: 'mod-dock', key: 'off' }, (_: any, e: any, next: any) => ((resting = e.value), next(e)))
  const rests = () => resting
  const add = (...ids: string[]) => {
    for (const id of ids) list[id] = [{ scope: 'user', installPath: `C:/copies/${id}` }]
    const all = read(SETTINGS)
    put(SETTINGS, { ...all, enabledPlugins: { ...all.enabledPlugins, ...Object.fromEntries(ids.map(id => [id, true])) } })
    save()
    reload()
  }
  return { ...all, rests, ran, reload, touched, flags, toasts, local, online, add }
}

for (const source of ['directory', 'github'])
  test(`an icon installs its mod for this project only and takes it off again, from a ${source}`, async ($, on) => {
    const { clock, ran, reload, disk, touched, rests, store } = shop(on, {}, source)
    store.set('mods:d:/game', { mods: {}, version: 1, folders: { 'd:/game': 1 } }) // no new project
    const files = [...disk.keys()].filter(path => path.startsWith('C:/shop'))
    await $.session.start(START)
    expect(await run($)).toBe('Clock: off\nTimer: off') // no pack of skills, and not what lies elsewhere
    const ui = await $.ui.mount(BAND)
    await ui.press({ key: 'mod-timer' })
    expect(ran).toEqual(['install timer@shop --scope local'])
    expect(await mods(ui)).toEqual(['C Clock: off', 'T Timer: turning on'])
    expect((await ui.findAll({ type: 'Svg' }))[1].props.source).toContain('#f5a83b')
    reload()
    await clock.advance(2000)
    expect(await mods(ui)).toEqual(['C Clock: off', 'T Timer: on'])
    await ui.press({ key: 'mod-timer' })
    expect(ran.slice(1)).toEqual(['uninstall timer@shop --scope local --keep-data'])
    expect(await mods(ui)).toEqual(['C Clock: off', 'T Timer: turning off'])
    expect((await ui.findAll({ type: 'Svg' }))[1].props.source).toContain('#f5a83b')
    expect(rests()).toEqual(['timer']) // at once, though it is loaded for some seconds more
    reload()
    await clock.advance(2000)
    expect(rests()).toEqual([])
    expect(await mods(ui)).toEqual(['C Clock: off', 'T Timer: off'])
    expect((await ui.findAll({ type: 'Svg' }))[1].props.source).not.toContain('#f5a83b')
    expect(touched).toEqual([])
    expect([...disk.keys()].filter(path => path.startsWith('C:/shop'))).toEqual(files)
    await ui.unmount()
  })

test('a mod that can rest stays loaded and is back at once, also when it is there for all projects', async ($, on) => {
  const { clock, ran, rests, put, state, reload, store } = shop(on, { 'timer@shop': [{ scope: 'local', projectPath: 'D:\\Game' }], 'clock@shop': [{ scope: 'user' }] })
  store.set('mods:d:/game', { mods: {}, version: 1, folders: { 'd:/game': 1 } }) // no new project
  put('C:/shop/timer/dock.json', { rests: true })
  put('C:/shop/clock/dock.json', { rests: true, everywhere: true })
  put('D:/Game/.claude/settings.local.json', { enabledPlugins: { 'timer@shop': true } })
  reload()
  await $.session.start(START)
  const loaded = state.plugins
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'mod-timer' })
  await ui.press({ key: 'mod-clock' })
  await clock.advance(2000)
  expect(await mods(ui)).toEqual(['T Timer: off', 'C Clock: off, in all projects'])
  expect([...rests()].sort()).toEqual(['clock', 'timer'])
  await clock.advance(120_000)
  expect(state.plugins).toBe(loaded) // the app had nothing to do
  await ui.press({ key: 'mod-timer' })
  await ui.press({ key: 'mod-clock' })
  expect(rests()).toEqual([])
  await clock.advance(2000)
  expect(await mods(ui)).toEqual(['T Timer: on', 'C Clock: on, in all projects'])
  expect(ran).toEqual(['install timer@shop --scope user', 'disable clock@shop --scope user', 'enable clock@shop --scope user'])

  await ui.press({ key: 'mod-timer' })
  put('D:/Game/.claude/settings.local.json', { enabledPlugins: { 'timer@shop': false } })
  reload() // not loaded here, as where an earlier toolbar turned it off
  await clock.advance(2000)
  expect(rests()).toEqual([])
  expect((await mods(ui))[0]).toBe('T Timer: off')
  ran.length = 0
  await ui.press({ key: 'mod-timer' })
  await clock.advance(10_000)
  expect((await mods(ui))[0]).toBe('T Timer: turning on')
  expect(ran).toEqual(['uninstall timer@shop --scope local --keep-data', 'install timer@shop --scope local'])
  reload()
  await clock.advance(2000)
  expect((await mods(ui))[0]).toBe('T Timer: on')
  await ui.unmount()
})

const sleepers = (on: any) => {
  const all = shop(on, { 'timer@shop': [{ scope: 'local', projectPath: 'D:\\Game' }], 'clock@shop': [{ scope: 'user' }], 'lazy@market': [{ scope: 'user' }] })
  all.store.set('mods:d:/game', { mods: {}, version: 1, folders: { 'd:/game': 1 } }) // no new project
  all.put('C:/shop/timer/dock.json', { rests: true })
  all.put('C:/shop/clock/dock.json', { rests: true, everywhere: true })
  all.put('C:/copies/lazy@market/dock.json', { rests: true })
  all.put('D:/Game/.claude/settings.local.json', { enabledPlugins: { 'timer@shop': true } })
  all.put(SETTINGS, { ...JSON.parse(all.disk.get(SETTINGS)!.text), pluginConfigs: OPTIONS })
  all.reload()
  return all
}
const OPTIONS = { 'timer@shop': { options: { size: 3 } }, 'clock@shop': { options: { volume: 70 } } }
const optionsIn = (disk: Map<string, { text: string }>) => JSON.parse(disk.get(SETTINGS)!.text).pluginConfigs

test('a mod that has slept for five minutes is unloaded, and it counts from the last time it was turned off', async ($, on) => {
  const { clock, ran, rests, reload, disk } = sleepers(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'mod-lazy' })
  await clock.advance(100_000)
  await ui.press({ key: 'mod-lazy' })
  await clock.advance(2000)
  await ui.press({ key: 'mod-lazy' })
  await clock.advance(290_000)
  expect(ran).toEqual(['install timer@shop --scope user', 'disable lazy@market --scope local', 'enable lazy@market --scope local', 'disable lazy@market --scope local'])
  await clock.advance(14_000)
  expect(ran.slice(4)).toEqual(['install lazy@market --scope local', 'disable lazy@market --scope local'])
  expect(optionsIn(disk)).toEqual(OPTIONS) // Claude deletes them with the mod
  expect(rests()).toEqual(['lazy']) // until the app has done it
  reload()
  await clock.advance(4000)
  expect(ran.length).toBe(6)
  expect(rests()).toEqual([])
  expect((await mods(ui))[1]).toBe('L Lazy: off')
  await ui.unmount()
})

test('one that is there for all projects is unloaded too, stays installed, and can be woken until the app has done it', async ($, on) => {
  const { clock, ran, reload, disk, touched } = sleepers(on)
  await $.session.start(START)
  const files = () => [...disk.keys()].filter(path => path.startsWith('C:/shop') || path.startsWith('C:/copies'))
  const before = files()
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'mod-clock' })
  await ui.press({ key: 'mod-lazy' })
  await clock.advance(304_000)
  expect(ran.slice(0, 3)).toEqual(['install timer@shop --scope user', 'disable clock@shop --scope user', 'disable lazy@market --scope local'])
  expect(ran.slice(3)).toEqual(['uninstall clock@shop --scope user --keep-data', 'install clock@shop --scope user', 'disable clock@shop --scope user', 'install lazy@market --scope local', 'disable lazy@market --scope local'])
  await ui.press({ key: 'mod-clock' })
  await clock.advance(2000)
  expect(ran.at(-1)).toBe('enable clock@shop --scope user')
  reload()
  await clock.advance(2000)
  expect(await mods(ui)).toEqual(['T Timer: on', 'L Lazy: off', 'C Clock: on, in all projects'])
  expect(touched).toEqual([])
  expect(files()).toEqual(before)
  expect(optionsIn(disk)).toEqual(OPTIONS)
  await ui.unmount()
})

for (const isIn of [true, false])
  test(`another session that unloads a mod does not show it as on here, where it is ${isIn ? 'asleep' : 'not loaded'}`, async ($, on) => {
    const { clock, ran, rests, put, reload, store } = shop(on, { 'clock@shop': [{ scope: 'user' }] })
    store.set('mods:d:/game', { mods: {}, version: 1, folders: { 'd:/game': 1 } }) // no new project
    put('C:/shop/clock/dock.json', { rests: true, everywhere: true })
    const say = (isOn: boolean) => put(SETTINGS, { enabledPlugins: { 'mod-dock@shop': true, 'clock@shop': isOn } })
    if (isIn) reload()
    say(false)
    if (!isIn) reload()
    await $.session.start(START)
    const ui = await $.ui.mount(BAND)
    await clock.advance(20_000)
    store.set('brought:clock@shop', 20_000)
    say(true) // between its install and its disable
    await clock.advance(2000)
    expect((await mods(ui)).at(-1)).toBe('C Clock: off, in all projects')
    expect(rests()).toEqual(isIn ? ['clock'] : [])
    say(false)
    await clock.advance(20_000)
    expect((await mods(ui)).at(-1)).toBe('C Clock: off, in all projects')
    say(true) // now for real, and off again before the app has loaded it
    await clock.advance(2000)
    expect((await mods(ui)).at(-1)).toBe(`C Clock: ${isIn ? 'on' : 'turning on'}, in all projects`)
    say(false)
    await clock.advance(2000)
    expect((await mods(ui)).at(-1)).toBe('C Clock: off, in all projects')
    expect(ran).toEqual([])
    await ui.unmount()
  })

test('a session that does not have a mod yet gets it when another one wakes it up, and asks for it once', async ($, on) => {
  const { clock, ran, put, reload, store } = shop(on, { 'clock@shop': [{ scope: 'user' }] })
  store.set('mods:d:/game', { mods: {}, version: 1, folders: { 'd:/game': 1 } }) // no new project
  put('C:/shop/clock/dock.json', { rests: true, everywhere: true })
  put(SETTINGS, { enabledPlugins: { 'mod-dock@shop': true, 'clock@shop': false } })
  reload()
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await clock.advance(4000)
  expect(ran).toEqual([])
  store.set('brought:clock@shop', 0) // by another session just now, so it is on its way
  put(SETTINGS, { enabledPlugins: { 'mod-dock@shop': true, 'clock@shop': true } })
  await clock.advance(20_000)
  expect((await mods(ui)).at(-1)).toBe('C Clock: turning on, in all projects')
  expect(ran).toEqual([])
  await clock.advance(400_000)
  expect(ran).toEqual(['uninstall clock@shop --scope user --keep-data', 'install clock@shop --scope user'])
  reload()
  await clock.advance(2000)
  expect((await mods(ui)).at(-1)).toBe('C Clock: on, in all projects')
  await ui.unmount()
})

test('a mod that is installed for all projects goes off in this one only', async ($, on) => {
  const { clock, state, ran, reload, disk } = shop(on, { 'lazy@market': [{ scope: 'user' }], 'pack-skills@market': [{ scope: 'user' }] })
  const before = disk.get(SETTINGS)!.text
  await $.session.start(START)
  expect(await run($)).toBe('Clock: off\nTimer: off\nLazy: on')
  expect(await run($, 'lazy')).toBe('Clock: off\nTimer: off\nLazy: turning off')
  expect(ran).toEqual(['install lazy@market --scope local', 'disable lazy@market --scope local'])
  reload()
  await clock.advance(2000)
  expect(await run($)).toBe('Clock: off\nTimer: off\nLazy: off')
  expect(await run($, 'lazy')).toBe('Clock: off\nTimer: off\nLazy: turning on')
  expect(ran.slice(2)).toEqual(['uninstall lazy@market --scope local --keep-data', 'install lazy@market --scope local'])
  await run($, 'lazy')
  expect(disk.get(SETTINGS)!.text).toBe(before)
  state.root = 'D:\\Pay'
  reload()
  await clock.advance(2000)
  expect(await run($)).toBe('Clock: off\nTimer: off\nLazy: on')
})

test('quick presses all count, and the last one stays', async ($, on) => {
  const { clock, reload, ran } = shop(on, { 'timer@shop': [{ scope: 'local', projectPath: 'D:\\Game' }] })
  await $.session.start(START)
  await run($, 'timer')
  reload()
  await clock.advance(2000)
  await Promise.all([run($, 'timer'), run($, 'clock'), run($, 'timer'), run($, 'timer')])
  reload()
  await clock.advance(2000)
  expect(await run($)).toBe('Clock: on\nTimer: off')
  expect(ran.filter(one => one.includes('timer')).at(-1)).toMatch(/^uninstall/)
})

test('a new worktree follows its project once, and what is changed by hand later stays', async ($, on) => {
  const { clock, state, ran, reload, put, local } = shop(on, {})
  state.repo = 'D:/Game'
  await $.session.start(START)
  await run($, 'timer')
  state.root = 'D:\\trees\\x'
  reload()
  await clock.advance(2000)
  expect(ran).toEqual(['install timer@shop --scope local', 'install timer@shop --scope local'])
  reload()
  await clock.advance(2000)
  expect(await run($)).toBe('Clock: off\nTimer: on')
  put(local(), { enabledPlugins: { 'timer@shop': false } })
  reload()
  await clock.advance(6000)
  expect(ran.length).toBe(2)
  expect(await run($)).toBe('Clock: off\nTimer: off')
  await run($, 'clock') // another switch does not touch it either
  expect(ran.slice(2)).toEqual(['install clock@shop --scope local'])
})

test('one that cannot be switched says so and is shown as it is, one that takes long says when', async ($, on) => {
  const { clock, ran, flags, toasts } = shop(on, {})
  flags.isBroken = true
  await $.session.start(START)
  expect(await run($, 'timer')).toBe('Clock: off\nTimer: off')
  expect(toasts).toEqual(['Timer could not be turned on.'])
  await clock.advance(10_000)
  expect(ran.length).toBe(1) // not again by itself
  flags.isBroken = false
  expect(await run($, 'timer')).toBe('Clock: off\nTimer: turning on')
  await clock.advance(120_000)
  expect(toasts.slice(1)).toEqual(['Timer turns on when Claude is done, or when you open this session again.'])
})

test('settings of an installed mod are kept under its whole name', async ($, on) => {
  const { disk, put } = shop(on, { 'clock@shop': [{ scope: 'local', projectPath: 'D:\\Game' }] })
  put('C:/shop/clock/.claude-plugin/plugin.json', manifest('clock', { ticks: FIELDS.ticks }))
  const ui = await open($, 'clock')
  await ui.press({ key: 'ticks' })
  expect(JSON.parse(disk.get(SETTINGS)!.text).pluginConfigs).toEqual({ 'clock@shop': { options: { ticks: true } } })
  await ui.unmount()
})

const picks = async (ui: any) => (await buttons(ui)).map((one: any) => one.label).filter((one: string) => !/settings$/i.test(one))
const enter = async (all: any, root: string) => {
  all.state.root = root
  all.reload()
  await all.clock.advance(2000)
}

test('a new project is asked once which mods it is to have, and the first answer is where the next one starts', async ($, on) => {
  const all = shop(on, { 'lazy@market': [{ scope: 'user' }] })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await all.clock.advance(0)
  expect(await ui.find({ type: 'Text', text: /New project: Game/ })).toBeTruthy()
  expect(await picks(ui)).toEqual(['Clock: off', 'Timer: off', 'Lazy: on', 'None', 'Use these'])
  await ui.press({ key: 'pick-timer' })
  await ui.press({ key: 'pick-lazy' })
  await all.clock.advance(4000) // it does not forget what is picked
  expect(await picks(ui)).toEqual(['Clock: off', 'Timer: on', 'Lazy: off', 'None', 'Use these'])
  expect(all.ran).toEqual([])
  await ui.press({ key: 'use' })
  expect(all.ran).toEqual(['install timer@shop --scope local', 'install lazy@market --scope local', 'disable lazy@market --scope local'])
  all.reload()
  await all.clock.advance(2000)
  expect(await mods(ui)).toEqual(['C Clock: off', 'T Timer: on', 'L Lazy: off'])
  await enter(all, 'D:\\Pay')
  expect(await ui.find({ type: 'Text', text: /New project: Pay/ })).toBeTruthy()
  expect(await picks(ui)).toEqual(['Clock: off', 'Timer: on', 'Lazy: off', 'None', 'Use these'])
  await ui.press({ key: 'none' })
  expect(all.ran.slice(3)).toEqual(['install lazy@market --scope local', 'disable lazy@market --scope local'])
  await enter(all, 'D:\\Game')
  expect(await mods(ui)).toEqual(['C Clock: off', 'T Timer: on', 'L Lazy: off'])
  await enter(all, 'D:\\Third') // none was no change of what is usual
  expect(await picks(ui)).toEqual(['Clock: off', 'Timer: on', 'Lazy: off', 'None', 'Use these'])
  all.store.set('mods:d:/third', { mods: {}, version: 1, folders: {} }) // answered in another window
  await all.clock.advance(2000)
  expect((await picks(ui)).includes('Use these')).toBe(false)
  await ui.unmount()
})

for (const [newProjects, root, own, ran] of [
  ['Use my usual mods', 'D:\\Game', {}, ['install timer@shop']],
  ['Start with none', 'D:\\Game', {}, ['install lazy@market', 'disable lazy@market']],
  ['Start with none', 'D:\\Game', { 'lazy@market': true }, []], // what the project says itself counts
  ['Use my usual mods', 'C:\\App\\scratch-workspaces\\a\\one', {}, ['install timer@shop']],
  ['Start with none', 'C:\\App\\scratch-workspaces\\a\\one', {}, ['install timer@shop']],
] as const)
  test(`"${newProjects}" in ${root}${Object.keys(own)} asks nothing`, { options: { newProjects } }, async ($, on) => {
    const all = shop(on, { 'lazy@market': [{ scope: 'user' }] })
    all.store.set('usual', ['timer', 'lazy'])
    all.state.root = root
    all.put(all.local(), { enabledPlugins: own })
    await $.session.start(START)
    await all.clock.advance(4000)
    expect(all.ran).toEqual([]) // no window shows it: a script, or the terminal
    const ui = await $.ui.mount(BAND)
    await all.clock.advance(4000)
    expect(all.ran.map(one => one.replace(' --scope local', ''))).toEqual([...ran])
    expect((await picks(ui)).length).toBe(3)
    await ui.unmount()
  })

test('a new chat without a folder is asked too, with the usual mods picked', async ($, on) => {
  const all = shop(on, { 'lazy@market': [{ scope: 'user' }] })
  all.store.set('usual', ['timer'])
  all.state.root = 'C:\\App\\scratch-workspaces\\a\\one'
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await all.clock.advance(4000)
  expect(all.ran).toEqual([])
  expect(await ui.find({ type: 'Text', text: 'New chat without a folder' })).toBeTruthy()
  expect(await picks(ui)).toEqual(['Clock: off', 'Timer: on', 'Lazy: off', 'None', 'Use these'])
  await ui.unmount()
})

test('what a mod tells Claude at the start of a chat still reaches it when the mod comes later, and is taken back when it goes', async ($, on) => {
  const all = shop(on, { 'timer@shop': [{ scope: 'user' }], 'clock@shop': [{ scope: 'user' }] })
  all.store.set('mods:d:/game', { mods: { 'timer@shop': true, 'clock@shop': true }, version: 1, folders: { 'd:/game': 1 } })
  const command = (matcher: string, command: string) => ({ matcher, hooks: [{ type: 'command', command }] })
  all.put('C:/copies/timer@shop/.claude-plugin/plugin.json', { hooks: ['./hooks/own.json'] })
  all.put('C:/copies/timer@shop/hooks/own.json', { hooks: { SessionStart: [command('startup|resume', 'say ${CLAUDE_PLUGIN_ROOT}/a'), command('compact', 'never')] } })
  const told: string[] = []
  on('session.append', (_: any, e: any, next: any) => (told.push(e.message.content[0].text), next(e)))
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const flip = async (name: string) => {
    await ui.press({ key: `mod-${name}` })
    all.reload()
    await all.clock.advance(4000)
  }
  await flip('clock') // has nothing to say
  await flip('timer')
  await flip('timer')
  expect(told).toEqual([
    'The person turned off Timer in this chat. What it told you at the start or since then no longer counts.',
    'The person turned on Timer in this chat. What it says at the start of a chat:\n\nran say C:/copies/timer@shop/a in C:/copies/timer@shop',
  ])
  await ui.unmount()
})

// The first message in a new project: `said` is what stands in the chat, `asked` how often Claude was, `more` what the mod sent then.
const held = (on: any) => {
  const all = shop(on, { 'lazy@market': [{ scope: 'user' }] })
  const now = { said: '', asked: 0, more: [] as string[], box: [] as string[], isRefused: false }
  on('process.spawn', async function* () {
    for (;;) {
      await all.clock.sleep(1000)
      yield { stream: 'stdout', text: '.' }
    }
  })
  on('prompt.fill', (_: any, e: any) => (now.box.push(e.text), { isFilled: true }))
  on('prompt.submit', (_: any, e: any) => {
    if (e.origin.kind !== 'plugin') return { text: e.text }
    if (now.isRefused) return { drop: 'no' }
    now.more.push(e.text)
    return { text: e.text }
  })
  on('turn.step', async function* (_: any, e: any) {
    now.asked++
    yield { kind: 'text', index: 0, text: 'Hello' }
    return { turnId: e.turnId, index: e.index, answer: 'Hello', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  const ask = async ($: any, more = {}) => {
    await $.prompt.submit({ text: 'Hi', wait: false, origin: { kind: 'composer' }, ...more })
    for await (const piece of $.turn.step({ turnId: 't', index: 0, model: 'm', messageCount: 1 })) if (piece.kind === 'text') now.said += `[${piece.index}]${piece.text}`
  }
  return { ...all, now, ask }
}

test('Claude waits for the choice in a new project and says so in the chat, and goes on at once when no mod has to load', async ($, on) => {
  const all = held(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  const sent = all.ask($)
  await all.clock.advance(60_000)
  expect(all.now.said).toContain('Waiting for your mod selection')
  expect(all.now.asked).toBe(0)
  expect(await ui.find({ type: 'Text', text: /Claude starts once you have chosen/ })).toBeTruthy()
  all.store.set('mods:d:/game', { mods: {}, version: 1, folders: { 'd:/game': 1 } }) // answered in another window
  await all.clock.advance(5000)
  await sent
  expect(all.now.said).toContain('[1]Hello')
  expect(all.now.more).toEqual([])
  await all.ask($)
  expect(all.now.asked).toBe(2)
  await ui.unmount()
})

for (const isRefused of [false, true])
  test(`mods that have to load do so before Claude is asked, and ${isRefused ? 'the message box has the words, should they not go out' : 'then it goes on'}`, async ($, on) => {
    const all = held(on)
    all.now.isRefused = isRefused
    await $.session.start(START)
    const ui = await $.ui.mount(BAND)
    const sent = all.ask($)
    await all.clock.advance(3000)
    await ui.press({ key: 'pick-timer' })
    const pressed = ui.press({ key: 'use' })
    await all.clock.advance(5000)
    await sent
    expect(all.now.said).toContain('Turning on: **Timer')
    expect(all.now.asked).toBe(0)
    expect(all.now.more).toEqual([])
    all.reload()
    await all.clock.advance(5000)
    await pressed
    const [words] = isRefused ? all.now.box : all.now.more
    expect(words).toContain('Turned on: Timer')
    expect(words).toContain('Please answer my message above.')
    await ui.unmount()
  })

test('Claude does not wait for a message of another chat', async ($, on) => {
  const all = held(on)
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await all.clock.advance(0)
  await all.ask($, { origin: { kind: 'peer' } })
  expect(all.now.said).toBe('[0]Hello')
  await ui.unmount()
})

test('a chat that shows no question goes on after some seconds', async ($, on) => {
  const all = held(on)
  await $.session.start(START)
  const sent = all.ask($)
  await all.clock.advance(7000)
  await sent
  expect(all.now.said).toBe('[0]Hello')
})

test('the settings say which mods are the usual ones', async ($, on) => {
  const { store } = shop(on, { 'lazy@market': [{ scope: 'user' }] })
  const ui = await open($, 'mod-dock')
  expect((await buttons(ui)).filter((one: any) => /^usual/.test(one.key)).map((one: any) => one.label)).toEqual(['Clock: off', 'Timer: off', 'Lazy: on'])
  await ui.press({ key: 'usual-clock' })
  expect(store.get('usual')).toEqual(['clock', 'lazy'])
  await ui.press({ key: 'usual-lazy' })
  expect(store.get('usual')).toEqual(['clock'])
  await ui.unmount()
})

const DATA = `${HOME}/plugins/data/timer-shop`
const VALUES = `${HOME}/plugins/store/timer_shop-71ddeba9c228.json`
const full = (on: any) => {
  const all = shop(on, { 'timer@shop': [{ scope: 'user' }, { scope: 'local', projectPath: 'D:\\Game' }, { scope: 'local', projectPath: 'D:\\Gone' }, { scope: 'local', projectPath: 'D:\\Pay' }], 'timer2@shop': [{ scope: 'user' }] })
  for (const path of [`${DATA}/a.png`, `${DATA}/deep/b.png`, VALUES, `${HOME}/plugins/data/timer-shop2/c.png`, `${HOME}/plugins/store/timer_shop2-0123456789ab.json`, 'C:/shop/timer/hooks/register.tsx']) all.put(path, 'x')
  all.put(SETTINGS, { ...JSON.parse(all.disk.get(SETTINGS)!.text), pluginConfigs: { 'timer@shop': { options: { a: 1 } }, 'clock@shop': { options: { a: 1 } } } })
  all.store.set('mods:d:/game', { mods: { 'timer@shop': true, 'clock@shop': false }, version: 1, folders: { 'd:/game': 1 } })
  all.store.set('mods:d:/pay', { mods: { 'timer@shop': true }, version: 1, folders: {} })
  all.flags.gone = 'D:\\Gone'
  return all
}

for (const isAll of [false, true])
  test(`uninstalling takes a mod out of all projects and ${isAll ? 'deletes what it saved' : 'keeps what it saved'}, and it can come back`, async ($, on) => {
    const all = full(on)
    const mine = [...all.disk].filter(([path]) => path.startsWith('C:/shop'))
    const ui = await open($, 'timer')
    await ui.press({ key: 'uninstall' })
    expect(await ui.find({ type: 'Text', text: /Uninstall Timer\?/ })).toBeTruthy()
    await ui.press({ key: 'all' })
    await ui.press({ key: 'cancel' })
    await ui.press({ key: 'uninstall' }) // the tick is gone after a cancel
    if (isAll) await ui.press({ key: 'all' })
    expect(all.ran).toEqual([])
    await ui.press({ key: 'leave' })
    expect(all.ran).toEqual(['uninstall timer@shop --scope user --keep-data', 'uninstall timer@shop --scope local --keep-data', 'uninstall timer@shop --scope local --keep-data'])
    expect(all.touched.sort()).toEqual(isAll ? [`${DATA}/a.png`, `${DATA}/deep/b.png`, VALUES] : [])
    expect(JSON.parse(all.disk.get(SETTINGS)!.text).pluginConfigs).toEqual({ ...(!isAll && { 'timer@shop': { options: { a: 1 } } }), 'clock@shop': { options: { a: 1 } } })
    expect([...all.disk].filter(([path]) => path.startsWith('C:/shop'))).toEqual(mine)
    expect(all.store.get('mods:d:/game')).toMatchObject({ mods: { 'clock@shop': false } })
    expect((all.store.get('mods:d:/pay') as any).mods).toEqual({})
    // It rests until the app has unloaded it, and its icon is gone at once.
    expect(all.rests()).toEqual(['timer'])
    expect(await run($)).toBe('Clock: off\nTimer2: on')
    all.reload()
    await all.clock.advance(4000)
    expect(await run($)).toBe('Clock: off\nTimer2: on')
    expect((await buttons(ui)).map((one: any) => one.key)).toEqual(['open-mod-dock', 'open-clock', 'open-timer2', 'back-timer'])
    await ui.press({ key: 'back-timer' })
    expect(all.ran.at(-1)).toBe('install timer@shop --scope user')
    all.reload()
    await all.clock.advance(2000)
    expect(await run($)).toBe('Clock: off\nTimer: on\nTimer2: on')
    expect((await buttons(ui)).map((one: any) => one.key)).toEqual(['open-mod-dock', 'open-clock', 'open-timer', 'open-timer2'])
    await ui.unmount()
  })

test('a mod that was never installed can go too, and one installed by hand is back by itself', async ($, on) => {
  const all = shop(on, {})
  all.store.set('mods:d:/game', { mods: {}, version: 1, folders: { 'd:/game': 1 } })
  const ui = await open($, 'timer')
  await ui.press({ key: 'uninstall' })
  await ui.press({ key: 'leave' })
  expect(all.ran).toEqual([])
  expect(await run($)).toBe('Clock: off')
  all.put(all.local(), { enabledPlugins: { 'timer@shop': true } })
  await all.clock.advance(2000)
  expect(await run($)).toBe('Clock: off\nTimer: off') // on once the app has loaded it
  expect(all.store.get('removed')).toEqual([])
  await ui.unmount()
})

test('an uninstall that fails says so, deletes nothing and leaves the mod', async ($, on) => {
  const all = full(on)
  all.flags.isBroken = true
  const ui = await open($, 'timer')
  await ui.press({ key: 'uninstall' })
  await ui.press({ key: 'all' })
  await ui.press({ key: 'leave' })
  expect(await ui.find({ type: 'Text', text: /could not be uninstalled/ })).toBeTruthy()
  expect(all.touched).toEqual([])
  expect(await run($)).toBe('Clock: off\nTimer: on\nTimer2: on')
  await ui.unmount()
})

test('the toolbar can be uninstalled too, and the other mods stay', async ($, on) => {
  const all = full(on)
  const ui = await open($, 'mod-dock')
  await ui.press({ key: 'uninstall' })
  expect(await ui.find({ type: 'Text', text: /icons and this settings window go away.*ask Claude to install mod-dock@shop/ })).toBeTruthy()
  await ui.press({ key: 'leave' })
  expect(all.ran).toEqual(['uninstall mod-dock@shop --scope user --keep-data'])
  expect(all.touched).toEqual([])
  expect(await ui.find({ type: 'Text', text: /goes away in a few seconds/ })).toBeTruthy()
  await ui.unmount()
})

test('there is no such button for a mod from a folder, or one a project or an organization set up', async ($, on) => {
  const all = shop(on, { 'lazy@market': [{ scope: 'project', projectPath: 'D:\\Game' }] })
  all.state.plugins.push(mod('loose'))
  const ui = await open($, 'lazy')
  expect(await ui.find({ type: 'Text', text: /cannot be uninstalled here/ })).toBeTruthy()
  await ui.press({ key: 'back' })
  await ui.press({ key: 'open-loose' })
  expect((await buttons(ui)).map((one: any) => one.key)).toEqual(['back'])
  await ui.unmount()
})

test('one turned on while the app still unloads it is shown on its way until it is back', async ($, on) => {
  const all = full(on)
  const ui = await open($, 'timer')
  await ui.press({ key: 'uninstall' })
  await ui.press({ key: 'leave' })
  const unloaded = all.state.plugins.filter(one => one.name !== 'timer')
  await ui.press({ key: 'back-timer' })
  await run($, 'timer') // off here, and on again, all before the app has done anything
  await run($, 'timer')
  all.state.plugins = unloaded
  await all.clock.advance(2000)
  expect(await run($)).toBe('Clock: off\nTimer: turning on\nTimer2: on')
  all.reload()
  await all.clock.advance(2000)
  expect(await run($)).toBe('Clock: off\nTimer: on\nTimer2: on')
  await ui.unmount()
})

// The toolbar, a clock and a timer from one repository on GitHub, the timer in two projects and one whose folder is gone.
const github = (on: any, online: Record<string, string>) => {
  const all = shop(on, {
    'mod-dock@shop': [{ scope: 'user', version: '1.0.0' }],
    'clock@shop': [{ scope: 'user', version: '1.0.0' }],
    'timer@shop': [{ scope: 'local', projectPath: 'D:\\Game', version: '1.9.0' }, { scope: 'local', projectPath: 'D:\\Pay', version: '1.8.0' }, { scope: 'local', projectPath: 'D:\\Gone', version: '1.0.0' }],
  })
  all.flags.gone = 'D:\\Gone'
  all.store.set('mods:d:/game', { mods: {}, version: 1, folders: { 'd:/game': 1 } })
  all.put(`${HOME}/plugins/known_marketplaces.json`, { shop: { source: { source: 'github', repo: 'me/mods' }, installLocation: 'C:/shop' } })
  Object.assign(all.online, online)
  all.put('../mod-dock/dock.json', { label: 'Toolbar' })
  const web = { asked: [] as string[], isOffline: false, status: 200 }
  on('http.fetch', (_: any, { url }: any) => {
    web.asked.push(url)
    if (web.isOffline) throw new Error('offline')
    const path = url.replace('https://raw.githubusercontent.com/me/mods/HEAD/', '')
    const name = path.split('/')[0]!
    const text = path === '.claude-plugin/marketplace.json' ? all.disk.get('C:/shop/.claude-plugin/marketplace.json')!.text : JSON.stringify({ version: all.online[name] })
    return { value: { status: web.status, ok: web.status === 200, headers: {}, text } }
  })
  return { ...all, web, versions: (id: string) => JSON.parse(all.disk.get(INSTALLED)!.text).plugins[id].map((one: any) => one.version) }
}
const shows = (ui: any, text: string | RegExp) => ui.find({ type: 'Text', text })
const gearOf = async (ui: any) => (await buttons(ui)).at(-1).label

test('an update of one mod leaves the others as they are, and reaches all projects that have it', async ($, on) => {
  const { ran, clock, store, web, versions } = github(on, { 'mod-dock': '1.1.0', clock: '1.0.0', timer: '1.10.0' })
  await $.session.start(START)
  const band = await $.ui.mount(BAND)
  await clock.advance(2000)
  expect(await gearOf(band)).toBe('Settings: update available')
  expect((await band.findAll({ type: 'Svg' })).at(-1).props.source).toContain('<circle')
  expect(ran).toEqual([]) // looking changes nothing
  const count = web.asked.length
  const age = async (ms: number) => {
    for (const [key, one] of [...store] as [string, any][]) if (key.startsWith('update:')) store.set(key, { ...one, at: one.at - ms })
    await clock.advance(4000)
  }
  await age(3_600_000)
  expect(web.asked.length).toBe(count * 2) // once an hour
  await age(3_500_000)
  expect(web.asked.length).toBe(count * 2)
  const ui = await $.ui.mount(PANE)
  expect((await said(ui)).filter((text: string) => text === 'Update').length).toBe(2)
  await ui.press({ key: 'open-clock' })
  expect(await shows(ui, 'Up to date')).toBeTruthy()
  expect(await shows(ui, 'Version 1.0.0, checked just now')).toBeTruthy()
  await ui.press({ key: 'back' })
  await ui.press({ key: 'open-timer' })
  expect(await shows(ui, 'Version 1.10.0, you have 1.8.0')).toBeTruthy()
  await ui.press({ key: 'update' })
  expect(ran).toEqual(['marketplace update shop', 'update timer@shop --scope local', 'update timer@shop --scope local'])
  expect(versions('timer@shop')).toEqual(['1.10.0', '1.10.0', '1.0.0'])
  expect(versions('mod-dock@shop')).toEqual(['1.0.0'])
  expect(await shows(ui, 'Up to date')).toBeTruthy()
  await ui.press({ key: 'back' })
  expect((await said(ui)).filter((text: string) => text === 'Update').length).toBe(1)
  expect(await gearOf(band)).toBe('Settings: update available')
  await ui.press({ key: 'open-mod-dock' }) // the toolbar itself goes the same way
  await ui.press({ key: 'update' })
  expect(versions('mod-dock@shop')).toEqual(['1.1.0'])
  expect(await gearOf(band)).toBe('Close settings') // they are open
  await ui.unmount()
  await band.unmount()
})

test('an update that fails says so and leaves the version, and can be tried again', async ($, on) => {
  const { flags, versions } = github(on, { 'mod-dock': '1.0.0', clock: '2.0.0', timer: '1.9.0' })
  const ui = await open($, 'clock')
  await ui.press({ key: 'check' })
  flags.isBroken = true
  await ui.press({ key: 'update' })
  expect(await shows(ui, /could not be updated/)).toBeTruthy()
  expect(versions('clock@shop')).toEqual(['1.0.0'])
  flags.isBroken = false
  await ui.press({ key: 'update' })
  expect(await shows(ui, /could not be updated/)).toBeFalsy()
  expect(await shows(ui, 'Version 2.0.0, checked just now')).toBeTruthy()
  await ui.unmount()
})

test('a check that finds nothing says why, and a later one goes on', async ($, on) => {
  const { web, online, ran, clock } = github(on, { 'mod-dock': '1.0.0', clock: '1.0.0', timer: '1.9.0' })
  const ui = await open($, 'clock')
  expect(await shows(ui, 'Not checked for updates yet')).toBeTruthy()
  web.isOffline = true
  await ui.press({ key: 'check' })
  expect(await shows(ui, 'Could not check for updates')).toBeTruthy()
  expect(await shows(ui, 'No connection to GitHub.')).toBeTruthy()
  web.isOffline = false
  for (const [status, version, problem] of [[429, '1.0.0', /GitHub is busy/], [404, '1.0.0', /may be private or gone/], [500, '1.0.0', /no proper answer/], [200, '<b>9</b>', /no version number/]] as const) {
    web.status = status
    online.clock = version
    await clock.advance(60_000)
    await ui.press({ key: 'check' })
    expect(await shows(ui, problem)).toBeTruthy()
  }
  online.clock = '1.0.0'
  await clock.advance(60_000)
  await ui.press({ key: 'check' })
  expect(await shows(ui, 'Up to date')).toBeTruthy()
  expect(ran).toEqual([])
  await ui.unmount()
})

test('a mod read from a folder on this computer is never looked up', async ($, on) => {
  const { put, clock } = shop(on, { 'clock@shop': [{ scope: 'user', version: '0.1.0' }] })
  const asked: string[] = []
  on('http.fetch', (_: any, { url }: any) => (asked.push(url), { value: { status: 404, ok: false, headers: {}, text: '' } }))
  put('C:/shop/clock/.claude-plugin/plugin.json', { version: '0.3.0' })
  await $.session.start(START)
  const band = await $.ui.mount(BAND)
  await clock.advance(2000)
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'open-clock' })
  expect(await said(ui)).toContain('Your own version')
  expect(await shows(ui, /^Version 0\.3\.0, read from a folder/)).toBeTruthy()
  expect((await buttons(ui)).some((one: any) => one.key === 'check' || one.key === 'update')).toBe(false)
  expect(asked).toEqual([])
  await ui.unmount()
  await band.unmount()
})

test('versions are compared by their numbers', async () => {
  for (const [one, other] of [['1.10.0', '1.9.0'], ['2.0.0', '2.0.0-beta.2'], ['1.0.0-beta.10', '1.0.0-beta.9'], ['v1.1', '1.0.9']] as const) {
    expect(isNewer(one, other)).toBe(true)
    expect(isNewer(other, one)).toBe(false)
  }
  expect(isNewer('1.0', '1.0.0')).toBe(false)
})

test('a mod listed as a part of the same repository is offered, one of another repository is not', async ($, on) => {
  const { put, ran } = github(on, {})
  const part = (name: string, repo: string) => ({ name, source: { source: 'git-subdir', url: `https://github.com/${repo}.git`, path: name } })
  put('C:/shop/.claude-plugin/marketplace.json', { plugins: [part('mod-dock', 'me/mods'), part('watch', 'me/mods'), part('stranger', 'you/mods')] })
  await $.session.start(START)
  expect(await run($)).toBe('Watch: off\nClock: on\nTimer: off')
  await run($, 'watch')
  expect(ran).toEqual(['install watch@shop --scope local'])
})

test('after a check the button waits a minute and counts down, for that mod alone', async ($, on) => {
  const { web, clock } = github(on, { 'mod-dock': '1.0.0', clock: '1.0.0', timer: '2.0.0' })
  const ui = await open($, 'clock')
  const keys = async () => (await buttons(ui)).map((one: any) => one.key)
  await ui.press({ key: 'check' })
  const count = web.asked.length
  expect(await shows(ui, 'Again in 60 s')).toBeTruthy()
  expect(await keys()).not.toContain('check')
  await clock.advance(15_000)
  expect(await shows(ui, 'Again in 45 s')).toBeTruthy()
  await ui.press({ key: 'back' })
  await ui.press({ key: 'open-timer' })
  await ui.press({ key: 'check' })
  expect(await keys()).toContain('update') // which never waits
  await ui.press({ key: 'back' })
  await ui.press({ key: 'open-clock' })
  await clock.advance(44_000)
  expect(await shows(ui, 'Again in 1 s')).toBeTruthy()
  await clock.advance(1000)
  expect(await keys()).toContain('check')
  expect(web.asked.filter(url => url.includes('/clock/')).length).toBe(1)
  await ui.press({ key: 'check' })
  expect(web.asked.filter(url => url.includes('/clock/')).length).toBe(2)
  expect(web.asked.length).toBe(count * 3)
  await ui.unmount()
})

test('mods for all projects are at the right, a line after them, and in a narrow window all are in one row that scrolls', async ($, on) => {
  const own = Array.from({ length: 5 }, (_, at) => mod(`m${at}`))
  const { state } = world(on, [mod('bell'), ...own], { bell: '{ "everywhere": true }' })
  await $.session.start(START)
  const row = async (bodyColumns: number) => {
    const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns } })
    const boxes = (await ui.findAll({ type: 'Box' })).map((one: any) => one.props)
    const seen = { labels: (await buttons(ui)).map((one: any) => one.label), hasLine: boxes.some((one: any) => one.width === 0.15), scrolls: boxes.some((one: any) => one.overflowX === 'scroll') }
    await ui.unmount()
    return seen
  }
  const labels = [...own.map(({ name }) => `${name[0]!.toUpperCase()}${name.slice(1)}: on`), 'Bell: on, in all projects', 'Settings']
  const wide = await row(100)
  expect({ ...wide, labels: wide.labels.map((one: string) => one.replace('Close settings', 'Settings')) }).toEqual({ labels, hasLine: true, scrolls: false })
  const narrow = await row(40)
  expect(narrow.labels.slice(0, -1)).toEqual(labels.slice(0, -1))
  expect([narrow.hasLine, narrow.scrolls]).toEqual([false, true])
  state.plugins = own
  expect((await row(100)).hasLine).toBe(false)
})

test('the question in a new project names the mods that are on in all projects, and how to turn them off', async ($, on) => {
  const all = shop(on, { 'clock@shop': [{ scope: 'user' }] })
  all.put('C:/shop/clock/dock.json', { everywhere: true })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await all.clock.advance(0)
  expect(await picks(ui)).toEqual(['Timer: off', 'None', 'Use these'])
  expect(await ui.find({ type: 'Text', text: /^Already on in all projects: Clock\. To turn one off everywhere, click its icon/ })).toBeTruthy()
  await ui.press({ key: 'none' })
  await ui.press({ key: 'mod-clock' })
  await enter(all, 'D:\\Pay') // off now, so not named
  expect(await picks(ui)).toEqual(['Timer: off', 'None', 'Use these'])
  expect(await ui.find({ type: 'Text', text: /in all projects/ })).toBeUndefined()
  await ui.unmount()
})

test('a mod can be switched for all projects at once, and what single projects said of it goes', async ($, on) => {
  const { ran, reload, clock, put, disk, store, state, flags, rests } = shop(on, { 'clock@shop': [{ scope: 'local', projectPath: 'D:\\Pay' }, { scope: 'local', projectPath: 'D:\\Gone' }] })
  flags.gone = 'D:\\Gone'
  put('C:/shop/clock/dock.json', { everywhere: true })
  put('D:/Pay/.claude/settings.local.json', { enabledPlugins: { 'clock@shop': true } })
  store.set('mods:d:/game', { mods: { 'clock@shop': false }, version: 1, folders: {} }) // from before it was one for all
  store.set('mods:d:/pay', { mods: { 'clock@shop': false }, version: 3, folders: {} })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await clock.advance(2000)
  expect(ran).toEqual([])
  expect(await mods(ui)).toEqual(['T Timer: off', 'C Clock: off, in all projects'])
  const isOnFor = () => JSON.parse(disk.get(SETTINGS)!.text).enabledPlugins['clock@shop']
  await ui.press({ key: 'mod-clock' })
  expect(ran).toEqual(['uninstall clock@shop --scope local --keep-data', 'install clock@shop --scope user'])
  expect(isOnFor()).toBe(true)
  expect(JSON.parse(disk.get('D:/Pay/.claude/settings.local.json')!.text).enabledPlugins).toEqual({})
  reload()
  await clock.advance(2000)
  expect((await mods(ui)).at(-1)).toBe('C Clock: on, in all projects')
  state.root = 'D:\\Pay'
  await clock.advance(2000)
  expect((await mods(ui)).at(-1)).toBe('C Clock: on, in all projects')
  expect(ran.length).toBe(2)
  ran.length = 0
  await ui.press({ key: 'mod-clock' })
  expect(ran).toEqual(['uninstall clock@shop --scope user --keep-data', 'install clock@shop --scope user', 'disable clock@shop --scope user'])
  expect(isOnFor()).toBe(false)
  expect(rests()).toEqual(['clock'])
  reload()
  await clock.advance(2000)
  expect((await mods(ui)).at(-1)).toBe('C Clock: off, in all projects')
  await ui.unmount()
})

test('a new project is not asked about a mod that is for all projects', async ($, on) => {
  const { put } = shop(on, {})
  put('C:/shop/clock/dock.json', { everywhere: true })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.unmount()
  const asked = await $.ui.mount(BAND)
  expect((await buttons(asked)).map((one: any) => one.key)).toEqual(['settings', 'pick-timer', 'none', 'use'])
  await asked.unmount()
})

const SLIDER = { sliders: { hours: { step: 2, unit: ' h' }, face: {} }, test: 'Rings once.' }
const FROM0 = { ...FIELDS, hours: { ...FIELDS.hours, min: 0 } }

test('a number with a slider is dragged, and saved once when the pointer lets go', async ($, on) => {
  const { disk, put } = world(on, [mod('mod-dock'), mod('clock')], { clock: JSON.stringify(SLIDER) })
  put('../clock/.claude-plugin/plugin.json', manifest('clock', FROM0))
  const ui = await open($, 'clock')
  const saved = () => (disk.has(SETTINGS) ? JSON.parse(disk.get(SETTINGS)!.text).pluginConfigs.clock.options.hours : undefined)
  const shown = async () => (await ui.find({ type: 'Text', in: 'slider-hours' }))!.text
  const at = (type: 'down' | 'move' | 'up', x: number) => ui.pointer({ type, x, y: 0, button: 'left', in: 'slider-hours' })
  expect((await ui.findAll({ type: 'Client' })).length).toBe(1) // the face has options, so it keeps its list
  await at('move', 0) // held elsewhere
  await at('down', 2)
  await at('move', 500)
  expect(await shown()).toBe('24 h')
  expect(saved()).toBe(undefined)
  await at('move', -500)
  expect(await shown()).toBe('0 h')
  await at('up', -500)
  expect(saved()).toBe(0)
  await ui.key({ key: 'right', in: 'slider-hours' })
  expect(saved()).toBe(2)
  await ui.key({ key: 'end', in: 'slider-hours' })
  expect(saved()).toBe(24)
  await ui.unmount()
})

const keysField = async ($: any, on: any) => {
  const heard = world(on, [mod('mod-dock'), mod('clock')], { clock: JSON.stringify({ keys: ['open'] }) })
  heard.put('../clock/.claude-plugin/plugin.json', manifest('clock', { open: { type: 'string', title: 'Keys', default: 'Ctrl+Shift+Space' } }))
  const ui = await open($, 'clock')
  return {
    ...heard,
    ui,
    saved: () => (heard.disk.has(SETTINGS) ? JSON.parse(heard.disk.get(SETTINGS)!.text).pluginConfigs.clock.options.open : undefined),
    shown: async () => (await ui.findAll({ type: 'Text', in: 'keys-open' })).map((one: any) => one.text).join('+'),
    press: (key: string, held = {}) => ui.key({ key, ...held, in: 'keys-open' }),
    click: () => ui.pointer({ type: 'down', x: 2, y: 0, button: 'left', in: 'keys-open' }),
  }
}

test('any key or keys are pressed after a click and saved, and it is said when one cannot type with them any more', async ($, on) => {
  const { ui, clock, saved, shown, press, click } = await keysField($, on)
  expect(await shown()).toBe('Ctrl+Shift+Space')
  await press('o', { ctrl: true, shift: true }) // not clicked yet
  expect(saved()).toBe(undefined)
  await click()
  expect(await shown()).toBe('Hold your keys')
  await press('@', { ctrl: true, meta: true })
  expect(await shown()).toBe('Not this, try another')
  await press('O', { ctrl: true, meta: true })
  expect(await shown()).toBe('Ctrl+Alt+O')
  expect(saved()).toBe(undefined) // the mod can still say that it hears more
  await clock.advance(400)
  expect(saved()).toBe('Ctrl+Alt+O')
  expect(await shown()).toBe('Ctrl+Alt+O')
  await click()
  await click()
  expect(await shown()).toBe('Ctrl+Alt+O') // a second click gives up
  for (const [key, held, is, isTold] of [['1', { ctrl: true }, 'Ctrl+1', false], ['o', {}, 'O', true], ['f9', {}, 'F9', false], ['C', { shift: true }, 'Shift+C', true]] as const) {
    await click()
    await press(key, held)
    await clock.advance(400)
    expect(saved()).toBe(is)
    expect((await ui.findAll({ type: 'Text' })).some((one: any) => one.text.includes('cannot type with it'))).toBe(isTold)
  }
  await ui.unmount()
})

test('a mod is told to show its settings by the test button and by each change, but only while it is on', async ($, on) => {
  const told: unknown[] = []
  on('state.set', { plugin: 'mod-dock', key: 'tested' } as any, (_: any, e: any, next: any) => (told.push(e.value), next(e)))
  const { put } = world(on, [mod('mod-dock'), mod('clock'), mod('timer')], { clock: JSON.stringify(SLIDER) })
  put('../clock/.claude-plugin/plugin.json', manifest('clock', FROM0))
  put('../timer/.claude-plugin/plugin.json', manifest('timer', FROM0))
  const ui = await open($, 'clock')
  await ui.press({ key: 'test' })
  await ui.press({ key: 'ticks' })
  const values = { face: 'Round', ticks: false, hours: 12 }
  expect(told).toEqual([{ name: 'clock', values }, { name: 'clock', values: { ...values, ticks: true } }])
  await ui.press({ key: 'back' })
  await ui.press({ key: 'open-timer' })
  await ui.press({ key: 'ticks' })
  expect(told.length).toBe(2)
  expect((await buttons(ui)).some((one: any) => one.key === 'test')).toBe(false)
  await ui.unmount()
})

test('a new name or picture shows up although the mod stays in the same folder', async ($, on) => {
  const { clock, put } = shop(on)
  put('C:/shop/clock/dock.json', { label: 'Old' })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await clock.advance(2000)
  expect((await mods(ui)).some((one: string) => one.includes('Old'))).toBe(true)
  put('C:/shop/clock/dock.json', { label: 'New' })
  await clock.advance(2000)
  const names = await mods(ui)
  expect(names.some((one: string) => one.includes('New'))).toBe(true)
  expect(names.some((one: string) => one.includes('Old'))).toBe(false)
  await ui.unmount()
})

// A mod that rests and was used in one project, and a new one after it.
const used = async ($: any, on: any) => {
  const all = shop(on, { 'timer@shop': [{ scope: 'local', projectPath: 'D:\\Game' }] })
  all.store.set('mods:d:/game', { mods: { 'timer@shop': true }, version: 1, folders: { 'd:/game': 1 } })
  all.put('C:/shop/timer/dock.json', { rests: true })
  all.put('D:/Game/.claude/settings.local.json', { enabledPlugins: { 'timer@shop': true } })
  all.reload()
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await all.clock.advance(4000)
  expect(all.ran).toEqual(['install timer@shop --scope user']) // once
  await enter(all, 'D:\\Pay')
  all.ran.length = 0
  return { ...all, ui }
}
test('a mod that can rest and was used once is asleep in a new project, and there at once when it is picked', async ($, on) => {
  const { clock, ui, ran, rests, state } = await used($, on)
  expect(rests()).toEqual(['timer'])
  expect(await picks(ui)).toEqual(['Clock: off', 'Timer: off', 'None', 'Use these'])
  await clock.advance(400_000)
  expect(ran).toEqual([]) // it is not unloaded while the question is there
  const loaded = state.plugins
  await ui.press({ key: 'pick-timer' })
  await ui.press({ key: 'use' })
  expect(rests()).toEqual([])
  expect(await mods(ui)).toEqual(['C Clock: off', 'T Timer: on'])
  await clock.advance(20_000)
  expect(state.plugins).toBe(loaded) // the app had nothing to do
  expect(ran).toEqual([]) // nor had Claude: what was chosen says it
  expect(await mods(ui)).toEqual(['C Clock: off', 'T Timer: on'])
  await ui.press({ key: 'mod-timer' })
  await ui.press({ key: 'mod-timer' })
  await ui.press({ key: 'mod-timer' })
  await clock.advance(4000)
  expect(rests()).toEqual(['timer'])
  expect((await mods(ui))[1]).toBe('T Timer: off')
  await ui.press({ key: 'mod-timer' })
  await clock.advance(4000)
  expect((await mods(ui))[1]).toBe('T Timer: on')
  expect(ran).toEqual([])
  await ui.unmount()
})
test('with none picked it stays at rest, and is there at once whenever it is turned on', async ($, on) => {
  const { clock, ui, ran, rests } = await used($, on)
  await ui.press({ key: 'none' })
  await clock.advance(20_000)
  expect(rests()).toEqual(['timer'])
  expect(await mods(ui)).toEqual(['C Clock: off', 'T Timer: off'])
  await clock.advance(900_000)
  expect(ran).toEqual([])
  await ui.press({ key: 'mod-timer' })
  expect(rests()).toEqual([])
  expect(await mods(ui)).toEqual(['C Clock: off', 'T Timer: on'])
  await ui.unmount()
})
test('uninstalled and installed again, it is not on in all projects', async ($, on) => {
  const { clock, ui, ran, store } = await used($, on)
  await ui.press({ key: 'none' })
  await run($, 'settings')
  const page = await $.ui.mount({ ...BAND, component: 'Pane', requestId: 'mods', props: { title: 'Settings', isFocused: false, bodyColumns: 64, scroll: { offset: 0, bodyRows: 60 }, view: {} } } as any)
  await page.press({ key: 'open-timer' })
  await page.press({ key: 'uninstall' })
  await page.press({ key: 'leave' })
  expect(store.get('preloaded')).toEqual([])
  ran.length = 0
  await page.press({ key: 'back-timer' })
  await clock.advance(4000)
  expect(ran.filter(one => one.includes('--scope user'))).toEqual([])
  await page.unmount()
  await ui.unmount()
})

test('a mod from elsewhere that is new starts off in all projects, those from before and from the same place as the dock stay', async ($, on) => {
  const all = shop(on, { 'pony@market': [{ scope: 'user' }] })
  all.store.set('mods:d:/game', { mods: {}, version: 1, folders: { 'd:/game': 1 } }) // no new project
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await all.clock.advance(4000)
  expect(await mods(ui)).toEqual(['C Clock: off', 'T Timer: off', 'P Pony: on'])
  all.add('planner@market', 'power-tools@other', 'some-skills@market', 'timer@shop')
  await all.clock.advance(4000)
  all.reload()
  await all.clock.advance(2000)
  expect(await mods(ui)).toEqual(['C Clock: off', 'T Timer: on', 'Pl Planner: off', 'P Pony: on', 'Pt Power tools: off'])
  expect(all.ran.filter(one => one.startsWith('disable'))).toEqual(['disable planner@market --scope user', 'disable power-tools@other --scope user'])
  expect(all.toasts).toEqual(['Planner is new and starts off. Turn it on with its icon.', 'Power tools is new and starts off. Turn it on with its icon.'])
  await ui.press({ key: 'mod-planner' }) // the person's word counts from then on
  await all.clock.advance(2000)
  all.reload()
  await all.clock.advance(4000)
  expect((await mods(ui))[2]).toBe('Pl Planner: on')
  await enter(all, 'D:\\Pay') // where it is not picked either
  expect(await picks(ui)).toEqual(['Clock: off', 'Timer: on', 'Planner: off', 'Pony: on', 'Power tools: off', 'None', 'Use these'])
  await ui.unmount()
})
test('two letters are smaller, and still differ when they clash too', async ($, on) => {
  const all = shop(on, Object.fromEntries(['pan', 'pal', 'pa', 'pp'].map(name => [`${name}@market`, [{ scope: 'user' }]])))
  all.store.set('mods:d:/game', { mods: {}, version: 1, folders: { 'd:/game': 1 } })
  all.store.set('met', ['pp@market', 'pan@market', 'pal@market', 'pa@market'])
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await all.clock.advance(2000)
  expect((await mods(ui)).slice(2)).toEqual(['P2 Pa: on', 'Pl Pal: on', 'Pa Pan: on', 'P Pp: on'])
  const pictures = (await ui.findAll({ type: 'Svg' })).map((one: any) => one.props.source as string)
  expect(pictures.filter(one => one.includes('font-size:9.5px')).length).toBe(3)
  await ui.unmount()
})
test('a mod from elsewhere has only its version and the way out in the settings', async ($, on) => {
  const all = shop(on, { 'pony@market': [{ scope: 'user' }], 'timer@shop': [{ scope: 'user' }] })
  for (const folder of ['C:/copies/pony@market', 'C:/shop/timer']) {
    all.put(`${folder}/.claude-plugin/plugin.json`, { name: 'x', userConfig: { level: { type: 'string', title: 'Level', options: ['low', 'high'] } } })
    all.put(`${folder}/dock.json`, { test: 'Shows something.' })
  }
  const list = await open($, 'timer')
  expect(await list.find({ type: 'Text', text: /^Level$/ })).toBeTruthy()
  await list.press({ key: 'back' })
  expect(await list.find({ type: 'Text', text: /^Made by someone else$/ })).toBeTruthy()
  await list.press({ key: 'open-pony' })
  expect(await list.find({ type: 'Text', text: /^Level$/ })).toBeFalsy()
  expect(await list.find({ type: 'Text', text: /made by someone else/ })).toBeTruthy()
  expect((await buttons(list)).map((one: any) => one.key)).toEqual(['back', 'check', 'uninstall'])
  await list.unmount()
})
