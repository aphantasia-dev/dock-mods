import type { EngineInterface, Register } from 'claude-code'

import type { Act, Look, Room } from '../types'
import { listen, parse, readJson } from './listen'
import { filesOf, readSettings, runSettings } from './settings'
import { readTalk, type Said, talkOf } from './talk'

// Every open chat runs this. The window is one program for all of them, and they talk through files in the mod's own data folder:
//   here/<chat>          renewed by each chat, so that the window knows who is there and ends when nobody is
//   window, version      renewed by the window; the version it should have, so that an old one makes room
//   settings.json        what the person set, as soon as it is saved: the mod itself starts anew with that only a while later
//   open.json            by the window: whether it is open, the chat to show, the chat that fetches the list, and the keys that were
//                        wanted and that another program has
//   ask.json, held.json  while the settings ask for keys, by the chat they are open in; what is held then, by the window
//   list.json            by that one chat
//   chats/<chat>.json    by the chat shown
//   chats/<chat>.commands.json  the skills and commands it can run
//   chats/<chat>/*.json  what mods draw for that chat, each its own file: a mod hears of `look` in this one's `$.state` and answers with
//                        `{ mod, drawn: { Pane, AbovePrompt } }`. filled.json is this mod's: what a mod put into the message box
//   inbox/<chat>/*.json  what the person wrote, answered or pressed in the window for that chat
const TICK_MS = 1000
const QUICK_MS = 20 // for the chat shown, so that a press is felt at once
const LAST_MS = 100
const LOOK_MS = 300 // a mod can draw something else without saying so
const FILL_MS = 5000 // a mod that fills the message box so soon after a press in the window means the one there
const HERE_TICKS = 20
const GONE_MS = 45_000 // a chat or a window not renewed for so long is gone
const LATE_MS = 60_000 // a message found later than this is not sent: the person has moved on
const LIST_TICKS = 3
const COMMAND_TICKS = 10
const ASK_CHARS = 20_000 // what is too long to be shown whole is answered in Claude

type Self = { entrypoint?: string; hostSessionId?: string }
type Ask = { id: string; tool: string; input: unknown }
type Wish = { text?: unknown; at?: number; answer?: unknown; allow?: unknown; answers?: unknown; room?: Room; acts?: Act[] }
type Row = { me?: string; claude?: string; steps?: string[] }
type Open = { isOpen?: boolean; opened?: string; chosen?: string; leader?: string; taken?: string }

const isFresh = async ($: EngineInterface, path: string) => {
  const mtimeMs = await $.fs.stat(path).then(stat => stat.mtimeMs, () => -Infinity)
  return (await $.clock.now()) - mtimeMs < GONE_MS
}

const findSelf = async ($: EngineInterface): Promise<Self | undefined> => {
  const config = (await $.env.get('CLAUDE_CONFIG_DIR')) ?? `${await $.env.get('USERPROFILE')}/.claude`
  const id = await $.session.id()
  for (const { name } of await $.fs.list(`${config}/sessions`)) {
    const one = name.endsWith('.json') ? await readJson($, `${config}/sessions/${name}`) : undefined
    if (one?.sessionId === id) return one
  }
  return undefined
}

const KEYS = 'Ctrl+Shift+Space'
// Keys as the window takes them: one, alone or with any of Ctrl, Shift and Alt.
const keysOf = (typed: string) => {
  const parts = typed.toLowerCase().split('+').map(part => part.trim())
  const key = parts.pop()!
  const held = ['ctrl', 'shift', 'alt'].filter(one => parts.includes(one))
  if (held.length !== parts.length || !/^([a-z0-9]|f([1-9]|1[0-2])|space|tab|up|down|left|right|home|end|delete)$/.test(key)) return undefined
  return [...held, key].map(one => one[0]!.toUpperCase() + one.slice(1)).join('+')
}

// What the person typed, without what the app adds for the model.
const ownWords = (text: string) => {
  if (/^(This session is being continued from a previous conversation|Base directory for this skill:)/.test(text)) return ''
  const command = /<command-name>([^<]*)<\/command-name>/.exec(text)
  if (command) return `${command[1]} ${/<command-args>([^<]*)<\/command-args>/.exec(text)?.[1] ?? ''}`.trim()
  return text.replace(/<(system-reminder|local-command-[a-z]+|task-notification)>[\s\S]*?<\/\1>/g, '').replace(/<\/?pasted_content[^>]*>/g, '').trim()
}
const toRows = (messages: readonly Said[]) => {
  const rows: Row[] = []
  for (const { role, text, tools } of messages) {
    const words = role === 'user' ? ownWords(text) : text.trim()
    if (words !== '') rows.push(role === 'user' ? { me: words } : { claude: words })
    if (tools.length === 0) continue
    const last = rows.at(-1)
    if (last?.steps) last.steps.push(...tools)
    else rows.push({ steps: [...tools] })
  }
  return rows
}

type Listed = { sessionId: string; title?: string; cwd?: string; state?: string; live?: boolean; lastActivityAt?: string; isArchived?: boolean; sideChat?: unknown }
const toEntry = (one: Listed) => {
  const folder = (one.cwd ?? '').replaceAll('\\', '/')
  // The app keeps a new folder for each chat without a project, whose name says nothing.
  const project = folder.includes('/scratch-workspaces/') ? '' : (folder.split('/').filter(Boolean).at(-1) ?? '')
  return { id: one.sessionId, title: one.title ?? '', project, state: one.state, isLive: one.live !== false, at: Date.parse(one.lastActivityAt ?? '') || 0 }
}
const fetchList = async ($: EngineInterface) => {
  const ask = async (tool: string, args: Record<string, unknown>) => {
    const { content, isError } = await $.mcp.call('ccd_session_mgmt', tool, args)
    return isError ? undefined : parse(content.map(block => (block.type === 'text' ? String(block.text) : '')).join(''))
  }
  const [others, self] = [await ask('list_sessions', { limit: 60 }), await ask('get_session', { session_id: 'self' })]
  if (!Array.isArray(others)) return undefined
  const all = [...(self?.sessionId ? [{ ...self, live: true }] : []), ...others] as Listed[]
  return all.filter(one => !one.isArchived && !one.sideChat).map(toEntry).sort((a, b) => b.at - a.at)
}

let folder: string | undefined
let isWorking = false
let problem = ''
let isShared = false // the window can show this chat
let isShown = false // and does
let pressed = -Infinity // when the person last did something in what the mods draw
let isNew = false // a mod has something else to draw
let filled: { at: number; text: string } | undefined
const asks = new Map<string, Ask & { answer: (wish: Wish) => void }>()

// Shows a question of Claude's in the window too. Claude's own dialog is open meanwhile, and the first answer counts.
const show = (tool: string, input: unknown) => {
  const id = crypto.randomUUID()
  let given: Wish | undefined
  let tell = (_: Wish) => {}
  const answered = new Promise<Wish>(resolve => { tell = resolve })
  asks.set(id, { id, tool, input, answer: wish => { given = wish; asks.delete(id); tell(wish) } })
  return { answered, given: () => given, isOpen: () => asks.has(id), end: () => asks.delete(id) }
}

const run = async ($: EngineInterface) => {
  if (!/^[a-z]:/i.test($.plugin.root)) return // shortcut: Windows only, the window is a Windows program.
  let self: Self | undefined
  for (let tries = 0; tries < 10 && !self?.hostSessionId; tries++) {
    self = await findSelf($).catch(() => undefined)
    if (!self?.hostSessionId) await $.clock.sleep(TICK_MS)
  }
  const me = self?.hostSessionId
  if (me === undefined || self?.entrypoint !== 'claude-desktop') return
  const data = `${(await $.process.hookEnv()).CLAUDE_PLUGIN_DATA!.replaceAll('\\', '/')}/live`
  const version = String((await readJson($, `${$.plugin.root}/.claude-plugin/plugin.json`))?.version)
  isShared = true
  folder = data
  const written = new Map<string, string>()
  let opened: string | undefined
  const write = async (path: string, value: unknown) => {
    const text = JSON.stringify(value)
    if (written.get(path) === text) return
    await $.fs.write(`${data}/${path}`, text)
    written.set(path, text)
  }

  let savedAt: number | undefined | null = null
  const passSettings = async () => {
    const at = await $.fs.stat((await filesOf($)).path).then(stat => stat.mtimeMs, () => undefined)
    if (at === savedAt) return
    const { values } = await readSettings($)
    await write('settings.json', { smoothness: Number(values.smoothness), keys: keysOf(String(values.keys)) ?? KEYS })
    savedAt = at
  }
  let taken: string | undefined

  // One chat starts the window for all, the first by name of those that are there.
  const startWindow = async () => {
    const names = (await $.fs.list(`${data}/here`)).map(file => file.name).sort()
    for (const name of names) {
      if (name === me) break
      if (await isFresh($, `${data}/here/${name}`)) return
    }
    if ((await $.fs.read(`${data}/version`).then(String, () => '')) !== version) await $.fs.write(`${data}/version`, version)
    if (await isFresh($, `${data}/window`)) return
    const { exitCode, stderr } = await $.process.run(['powershell.exe', '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', `${$.plugin.root}/hooks/overlay.ps1`], { env: { OVERLAY_DATA: data, OVERLAY_VERSION: version } })
    if (exitCode !== 0) $.ui.log(stderr, { to: 'debug' })
  }
  const talk = talkOf()
  const readSaid = async (): Promise<readonly Said[]> => {
    const said = await readTalk($, talk, 200).catch((): Said[] => [])
    if (said.length > 0) return said
    const messages = await $.session.messages({ last: 200 }) // no file, or one written in another way
    return 'deny' in messages ? [] : messages.map(({ role, text, toolUses }) => ({ role, text, tools: toolUses.map(use => use.tool) }))
  }
  let room: Room | undefined
  let acts: Act[] = []
  const sendWritten = async () => {
    const files = await $.fs.list(`${data}/inbox/${me}`).catch(() => [])
    for (const name of files.map(file => file.name).filter(name => name.endsWith('.json')).sort()) {
      const path = `${data}/inbox/${me}/${name}`
      const wish: Wish | undefined = await readJson($, path)
      await $.fs.remove(path) // before it is sent, so that it is never sent twice
      if (wish === undefined || !((await $.clock.now()) - (wish.at ?? 0) < LATE_MS)) continue
      if (typeof wish.answer === 'string') {
        asks.get(wish.answer)?.answer(wish)
        continue
      }
      if (wish.room) {
        room = wish.room
        acts.push(...(wish.acts ?? []))
        continue
      }
      if (typeof wish.text !== 'string' || wish.text.trim() === '') continue
      problem = ''
      const [, command, args] = /^\/(\S+)\s*([\s\S]*)$/.exec(wish.text) ?? []
      if (command !== undefined) {
        if (!(await $.command.list()).some(one => one.name === command)) problem = `There is no skill or command named /${command}.`
        else void $.command.run({ command, args }).then(
          ({ text }) => { problem = (text ?? '').trim().slice(0, 2000) },
          error => { problem = `Not run: ${error instanceof Error ? error.message : error}` },
        )
        continue
      }
      // Not waited for: while Claude works, it stands in line.
      void $.prompt.submit({ text: wish.text, asUser: true }).then(
        result => { if (result.drop !== undefined) problem = `Not sent: ${result.drop}` },
        error => { problem = `Not sent: ${error instanceof Error ? error.message : error}` },
      )
    }
  }

  // Tells the mods what to draw for, and what the person did there.
  const look = (isOpen: boolean) => {
    const value: Look = { isOpen, folder: `${data}/chats/${me}`, opened: opened ?? '', columns: 0, rows: 0, barColumns: 0, isFocused: false, ...room, acts }
    acts = []
    return $.state.set({ plugin: 'game-overlay', key: 'look' }, value)
  }
  const follow = async () => {
    let told = false
    let looked = -Infinity
    let last: typeof filled
    for (;;) {
      try {
        if (isShown) await sendWritten()
        const now = await $.clock.now()
        if (isShown && room && (acts.length > 0 || isNew || now - looked >= LOOK_MS)) {
          if (acts.length > 0) pressed = now
          looked = now
          isNew = false
          await look((told = true))
        } else if (!isShown && told) {
          await $.clock.sleep(LAST_MS) // what was typed last is still on its way
          await sendWritten()
          await look((told = false))
        }
        if (filled !== last) await write(`chats/${me}/filled.json`, { filled: (last = filled) })
      } catch (error) {
        $.ui.log(String(error), { to: 'debug' })
      }
      await $.clock.sleep(isShown ? QUICK_MS : TICK_MS)
    }
  }
  void follow().catch(() => undefined)

  for (let tick = 0; ; tick++) {
    await passSettings().catch(error => $.ui.log(String(error), { to: 'debug' }))
    try {
      if (tick % HERE_TICKS === 0) await $.fs.write(`${data}/here/${me}`, '')
      if (tick % HERE_TICKS === 2) await startWindow() // after the others had time to say that they are there
      const open: Open | undefined = await readJson($, `${data}/open.json`)
      if (open?.opened !== opened) written.clear() // the window forgets a chat when it closes
      opened = open?.opened
      if (open?.taken && taken !== undefined && open.taken !== taken) $.ui.toast(`${open.taken} is taken by another program. The overlay keeps its keys.`)
      taken = open?.taken ?? ''
      isShown = open?.isOpen === true && open.chosen === me
      if (open?.isOpen) {
        if (open.leader === me && tick % LIST_TICKS === 0) {
          const list = await fetchList($)
          if (list) await write('list.json', list)
        }
        if (open.chosen === me) {
          await write(`chats/${me}.json`, { id: me, isWorking, problem, asks: [...asks.values()].map(({ id, tool, input }) => ({ id, tool, input })), rows: toRows(await readSaid()).slice(-80) })
          if (tick % COMMAND_TICKS === 0 || !written.has(`chats/${me}.commands.json`)) await write(`chats/${me}.commands.json`, (await $.command.list()).map(({ name, description }) => ({ name, about: description.slice(0, 160) })))
        }
      }
    } catch (error) {
      $.ui.log(String(error), { to: 'debug' })
    }
    await $.clock.sleep(TICK_MS)
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: 'overlay', description: 'Show or change how the overlay opens and its keys', argumentHint: '[setting value]', immediate: true }).catch(() => undefined) // another mod can have the name
    void run($).catch(() => undefined)
    return started
  })
  // The settings without the toolbar.
  on('command.run', { command: 'overlay' }, async ($, e) => {
    const typed = /^\s*keys\s+(\S.*)$/i.exec(e.args)?.[1]
    const keys = typed === undefined ? undefined : keysOf(typed)
    if (typed !== undefined && !keys) return { text: `Keys cannot be "${typed.trim()}". Take one key, alone or with any of Ctrl, Shift and Alt: a letter, a number, F1 to F12, Space, Tab, an arrow key, Home, End or Delete. Such as:\n/overlay keys ${KEYS}` }
    return { text: (await runSettings($, 'overlay', keys ? `keys ${keys}` : e.args.trim().toLowerCase() === 'settings' ? '' : e.args)).text }
  })
  on('classic.PermissionRequest', async ($, e, next) => {
    // A plan and a call while planning need Claude's own dialog, and a question to the person has its own way below.
    const isTheirs = e.tool_name === 'ExitPlanMode' || e.tool_name === 'AskUserQuestion' || e.permission_mode === 'plan'
    if (!isShared || isTheirs || JSON.stringify(e.tool_input ?? '').length > ASK_CHARS) return next(e)
    const beneath = await next(e)
    if (beneath.decision !== undefined) return beneath
    const ask = show(e.tool_name, e.tool_input)
    try {
      // A hook may wait only seconds of its own, but as long as it wants for a program: ping writes a line each second.
      for await (const _ of $.process.spawn({ argv: ['ping', '-n', '3600', '127.0.0.1'] })) {
        const allow = ask.given()?.allow
        if (allow === true) return { ...beneath, decision: { behavior: 'allow' } }
        if (allow === false) return { ...beneath, decision: { behavior: 'deny', message: 'The person said no to this in the overlay.' } }
        if (next.signal.aborted || !ask.isOpen()) break
      }
      return beneath
    } finally {
      ask.end()
    }
  })
  // Answered in Claude's own dialog, nobody tells the hook above: its question is over once the call is.
  on('tool.call', async ($, e, next) => {
    try {
      return await next(e)
    } finally {
      const call = e as Record<string, unknown>
      for (const { id, tool, input } of asks.values()) {
        if (tool === e.tool && Object.entries(input ?? {}).every(([name, value]) => !(name in call) || JSON.stringify(call[name]) === JSON.stringify(value))) asks.delete(id)
      }
    }
  })
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    if (!isShared || !Array.isArray(e.questions)) return next(e)
    const { questions } = e
    const ask = show('AskUserQuestion', { questions })
    try {
      return await Promise.race([
        next(e),
        ask.answered.then(({ answers }) => ({ result: { questions, answers: Object.fromEntries(questions.map(({ question }) => [question, String((answers as Record<string, unknown> | undefined)?.[question] ?? '')])) } })),
      ])
    } finally {
      ask.end()
    }
  })
  // One mod's press can change what another draws, such as a tab: each says so, or writes into its state.
  on('ui.invalidate', { event: 'ui.render' }, ($, e, next) => {
    isNew = true
    return next(e)
  })
  on('state.set', async ($, e, next) => {
    const set = await next(e)
    isNew = true
    return set
  })
  on('state.set', { key: 'wantsKeys' } as never, async ($: EngineInterface, e: any, next: any) => {
    const set = await next(e)
    if (folder) void listen($, folder, e.value?.name === $.plugin.name ? String(e.value.id) : '').catch(error => $.ui.log(String(error), { to: 'debug' }))
    return set
  })
  // A card used in the window goes into the message box there.
  on('prompt.fill', async ($, e, next) => {
    const now = await $.clock.now()
    if (!isShown || now - pressed > FILL_MS) return next(e)
    filled = { at: now, text: e.text }
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined) isWorking = true
    return next(e)
  })
  on('turn.complete', async ($, e, next) => {
    const ended = await next(e)
    if (e.agentId === undefined) isWorking = false
    return ended
  })
}
