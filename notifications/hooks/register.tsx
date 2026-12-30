import type { EngineInterface, Register } from 'claude-code'

import { runSettings } from './settings'

// `chat` is the id the overlay knows it by, if there is one, and `isWaiting` says that Claude goes on only with an answer.
type Notice = { title: string; text: string; link?: string; chat?: string; isError?: boolean; isWaiting?: boolean; isPreview?: boolean }
const LOOK_MS = 10_000 // how soon the question goes when it was answered in another session
const PAUSE_MS = 1000 // a message sent during a reply starts the next one at once
const SECONDS: Record<string, number> = { '5 seconds': 5, '30 seconds': 30, '5 minutes': 300 }

// The app keeps a file for each open session, with its name and the id its own links go by.
const findSelf = async ($: EngineInterface): Promise<{ name?: string; entrypoint?: string; hostSessionId?: string } | undefined> => {
  const config = (await $.env.get('CLAUDE_CONFIG_DIR')) ?? `${await $.env.get('USERPROFILE')}/.claude`
  const id = await $.session.id()
  for (const { name: file } of await $.fs.list(`${config}/sessions`)) {
    if (!file.endsWith('.json')) continue
    try {
      const one = JSON.parse(String(await $.fs.read(`${config}/sessions/${file}`)))
      if (one.sessionId === id) return one
    } catch {} // half written, or gone since
  }
  return undefined
}
// The app keeps a new folder for each session that has none, whose name says nothing.
const projectOf = async ($: EngineInterface) => {
  const repo = await $.session.repo().catch(() => null)
  const folder = (repo?.root ?? (await $.session.root())).replaceAll('\\', '/')
  return folder.includes('/scratch-workspaces/') ? undefined : folder.split('/').filter(Boolean).at(-1)
}
// The toolbar tells the mods that are turned off and still loaded.
const isResting = async ($: EngineInterface) => {
  const { value } = await $.state.get({ plugin: 'mod-dock', key: 'off' } as never).catch(() => ({ value: [] }))
  return ((value ?? []) as readonly unknown[]).includes('notifications')
}

// Whether to ask about the notice of its own that Claude shows by default. The app lets a mod read that setting, not change it.
const shouldAsk = async ($: EngineInterface) => {
  if (!/^[a-z]:/i.test($.plugin.root) || (await $.store.get('answered')) === true) return false
  if ((await findSelf($))?.entrypoint !== 'claude-desktop') return false
  try {
    const { content } = await $.mcp.call('ccd_settings', 'get_settings')
    const text = content.map(block => (block.type === 'text' ? String(block.text) : '')).join('')
    const one = (JSON.parse(text).settings as { key: string; value: unknown }[]).find(({ key }) => key === 'task_complete_notifications')
    return one?.value !== 'off'
  } catch {
    return true // it can't be read here, and it is on unless someone turned it off
  }
}

type Options = Readonly<Record<string, unknown>>
const show = async ($: EngineInterface, notice: Notice, options: Options) => {
  if (!/^[a-z]:/i.test($.plugin.root)) return // shortcut: Windows only, add another popup when someone has a Mac to try it on.
  const seconds = SECONDS[String(options.duration)] ?? 10
  const { exitCode, stderr } = await $.process.run(['powershell.exe', '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', `${$.plugin.root}/hooks/popup.ps1`], {
    env: { NOTICE: JSON.stringify({ ...notice, position: options.position ?? 'Top right', seconds, transparency: Number(options.transparency ?? 0), volume: options.sound === false ? 0 : Number(options.volume ?? 70) }) },
    timeoutMs: 600_000,
  })
  if (exitCode !== 0) $.ui.log(stderr, { to: 'debug' })
}

// Not when it is over within a moment, such as a permission another mod gives.
const tell = async ($: EngineInterface, options: Options, says: string, kind: Pick<Notice, 'isError' | 'isWaiting'>, isOver: () => boolean) => {
  await $.clock.sleep(PAUSE_MS)
  if (isOver() || (await isResting($))) return
  const self = await findSelf($)
  if (self?.entrypoint !== 'claude-desktop') return
  const project = await projectOf($)
  const chat = self.hostSessionId
  await show($, { title: `${project === undefined ? 'Claude' : `Project ${project}`} ${says}`, text: self.name ?? '', ...(chat && { link: `claude://claude.ai/epitaxy/${chat}`, chat }), ...kind }, options)
}

const PREVIEW: Notice = { title: 'Project my-project has finished its work', text: 'This is how it looks', isPreview: true }

export const register: Register = (on, options) => {
  let turn = 0 // counts the replies that began
  let isAsking = false

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: 'notifications', description: 'Show or change how the popup looks and sounds', argumentHint: '[setting value | test]', immediate: true }).catch(() => undefined) // another mod can have the name
    const ask = async () => {
      do {
        await $.clock.sleep(isAsking ? LOOK_MS : PAUSE_MS)
        const before = isAsking
        isAsking = await shouldAsk($)
        if (isAsking !== before) $.ui.invalidate('ui.render')
      } while (isAsking)
    }
    void ask().catch(() => undefined)
    return started
  })

  // The same without the toolbar.
  on('command.run', { command: 'notifications' }, async ($, e) => {
    if (await isResting($)) return { text: 'Notifications is turned off. To turn it on, click its icon in the toolbar or type:\n/mods notifications' }
    const wish = e.args.trim().toLowerCase()
    const isTest = wish === 'test'
    const isAll = wish === '' || wish === 'settings'
    const { text, values } = await runSettings($, 'notifications', isTest || isAll ? '' : e.args)
    if (isTest || values) void show($, PREVIEW, values ?? options).catch(() => undefined)
    if (isTest) return { text: 'Here is a popup with your settings.' }
    return { text: isAll ? `${text}\n\nTo see a popup with these settings:\n/notifications test` : text }
  })

  // The toolbar's test button, and each setting changed there: with the values it has, while Claude is in front too.
  on('state.set', { plugin: 'mod-dock', key: 'tested' } as never, async ($, e, next) => {
    const done = await next(e)
    const { name, values } = (e as { value?: { name?: string; values?: Options } }).value ?? {}
    if (name === 'notifications') void show($, PREVIEW, values ?? options).catch(() => undefined)
    return done
  })

  on('ui.render', { component: 'AbovePrompt', plugin: 'notifications' }, ($, e, next) => {
    if (!isAsking || e.surface !== 'desktop' || e.props.hasSurvey) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const answer = async (isOff: boolean) => {
      if (isOff) {
        // Sent by the person, since the app changes its settings only at their word.
        const { text } = await $.prompt.read()
        const { isFilled } = await $.prompt.fill({ text: `${text === '' ? '' : '\n'}Turn off "Task complete notifications" in the settings of the Claude app.`, mode: 'append' })
        $.ui.toast(isFilled ? 'Send the message, and Claude turns it off.' : 'You can turn it off in the settings of Claude, under Notifications.')
      }
      isAsking = false
      $.ui.invalidate('ui.render')
      await $.store.set('answered', true)
    }
    return (
      <Box flexDirection="row" flexWrap="wrap" alignItems="center" columnGap={1.6} rowGap={0.7} paddingBottom={0.3}>
        <Box flexDirection="column" flexGrow={1} flexShrink={1} gap={0}>
          <Text weight="medium">Turn off Claude's own notification? (recommended)</Text>
          <Text dimColor size="footnote">Claude has a banner of its own for finished tasks. With it on, you are told twice.</Text>
        </Box>
        <Box flexDirection="row" flexShrink={0} columnGap={1}>
          <Button key="keep" label="Keep both" onPress={() => answer(false)} />
          <Button key="off" variant="primary" label="Turn it off" onPress={() => answer(true)} />
        </Box>
      </Box>
    )
  })

  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined) turn++
    return next(e)
  })
  // Not when the person stopped it, or for one of Claude's helpers.
  on('turn.complete', async ($, e, next) => {
    const ended = await next(e)
    if (e.agentId !== undefined || e.reason === 'aborted') return ended
    const own = turn
    const isError = e.reason !== 'answer'
    void tell($, options, isError ? 'stopped with a problem' : 'has finished its work', isError ? { isError } : {}, () => turn !== own).catch(() => undefined)
    return ended
  })

  // What Claude waits for. A helper of Claude's waits just the same.
  on('classic.PermissionRequest', async ($, e, next) => {
    if (e.tool_name === 'AskUserQuestion') return next(e) // told of below
    let isOver = false
    void tell($, options, e.tool_name === 'ExitPlanMode' ? 'has a plan ready for you' : 'needs your permission', { isWaiting: true }, () => isOver || next.signal.aborted).catch(() => undefined)
    const answer = await next(e)
    isOver = answer.decision !== undefined
    return answer
  })
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    let isOver = false
    void tell($, options, 'has a question for you', { isWaiting: true }, () => isOver).catch(() => undefined)
    try {
      return await next(e)
    } finally {
      isOver = true
    }
  })
  // A connector that asks for something, such as a sign-in.
  on('classic.Elicitation', async ($, e, next) => {
    void tell($, options, 'needs your input', { isWaiting: true }, () => next.signal.aborted).catch(() => undefined)
    return next(e)
  })
}
