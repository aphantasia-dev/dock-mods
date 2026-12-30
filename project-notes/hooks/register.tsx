import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Pad } from '../types'
import { eventOf, inTurn, none, send, tableOf, take } from './overlay'
import type { Look } from './overlay'
import { hidePanel, isAway, isOff, look, PANEL, SELF, share, showPanel, startPanel, topRow } from './panel'
import { findProject, NO_FOLDER } from './project'

const EMPTY: Pad = { key: '', text: '', version: 0, edition: 0 }
const pad = atom({ plugin: 'project-notes', key: 'pad' } as const, EMPTY, { shape: 'pad-1' })
const TICK_MS = 1000
const BACKUP_TICKS = 5
// The desktop app cuts a field's text at 16384 characters.
const FIELD_MAX = 16384
// The desktop app leaves 8px over and below a field's text and 12px at its sides. So the field sits 4px inside an outlined
// box, and strips in the field's color cover the outline the app draws close around it.
// Clipping the field instead cuts its scrollbar, and typing scrolls the clipped edge into view.
const FIELD_PAD = 0.4 // half lines: those 4px
// Sizes in lines and characters. The corners go in steps along the outline's curve, clear of the scrollbar's arrows.
const EDGE = { height: 0.25, width: 0.2 } // no higher, or they cut the last line and the scrollbar's arrows in a field that scrolls
const CORNER = [
  { width: 1, height: 0.3 },
  { width: 0.78, height: 0.5 },
  { width: 0.54, height: 0.555 },
  { width: 0.36, height: 0.65 },
]
const COVERS = [
  { top: 0, left: 0, right: 0, height: EDGE.height },
  { bottom: 0, left: 0, right: 0, height: EDGE.height },
  { left: 0, top: 0, bottom: 0, width: EDGE.width },
  { right: 0, top: 0, bottom: 0, width: EDGE.width },
  ...CORNER.flatMap(size => [
    { top: 0, left: 0, ...size },
    { top: 0, right: 0, ...size },
    { bottom: 0, left: 0, ...size },
    { bottom: 0, right: 0, ...size },
  ]),
]

// Typed but not saved yet.
let draft: string | undefined
let lastSeen: string | undefined
// Ticks in a row that found new typing.
let typingTicks = 0
// What the store got while typing went on. Not in `pad`, so a reload of this mod sees the store is newer and loads it.
let backup: { text: string; version: number } | undefined
let hasFailed = false
// The app keeps what is typed in a field over a redraw, unless another value is drawn: that replaces it, with the letters
// typed meanwhile. A panel opened again, as after a look at another session, shows only what is drawn. So the text is
// drawn whenever the cursor is not in the panel, and while it is there the drawn value stays as it was.
let noted = { edition: -1, value: '' }
const OLD_PANES = ['cards', 'project-notes'] // of the versions before the shared panel
const GUTTER = 1.45 // columns: the 10 pixels the app keeps for a scrollbar at the right, for the left
const CLEAR = '#00000000'
const OPEN_PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-9 -9 42 42"><style>*{fill:none;stroke:#fff;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;opacity:.93}@media(prefers-color-scheme:light){*{stroke:#000}}</style><path d="M5.5 4.5h13a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2zM13 4.5v15M16 8.5h1.5M16 12h1.5"/></svg>'
let key = ''
let timers: Timer[] = []
let queue: Promise<void> = Promise.resolve()

// One at a time, so a save never races a load.
const enqueue = (work: () => Promise<void>) => {
  queue = queue.then(work, work)
  return queue
}

// Opened again, the panel shows all that was typed.
const leavePane = async ($: EngineInterface) => {
  await enqueue(() => save($))
  noted.edition = -1
}

// By the person's word: the row's button and the command.
const showNotes = async ($: EngineInterface) => {
  await leavePane($)
  return showPanel($)
}

// Below what the project has. `before` is what was brought already, to put the new text in its place.
const bringNotes = async ($: EngineInterface, from: string, to: string, before = '') => {
  const brought = await $.store.get(`notes:${from}`)
  if (typeof brought !== 'string' || brought.trim() === '') return true
  for (let tries = 0; tries < 3; tries++) {
    const { value, version } = await $.store.get(`notes:${to}`, { isVersioned: true })
    const own = typeof value === 'string' ? value.trimEnd() : ''
    if (own.includes(brought.trim())) return true // another chat of that folder brought them
    const old = before.trim()
    const both = old !== '' && own.includes(old) ? own.replace(old, () => brought) : own === '' ? brought : `${own}\n\n${brought}`
    if ((await $.store.set(`notes:${to}`, both, { ifVersion: version })).isSet) return true
  }
  return false
}

const load = async ($: EngineInterface) => {
  key = `notes:${await findProject($, (from, to) => bringNotes($, from, to))}`
  const last = await read($, pad)
  if (draft !== undefined && last.key !== key && NO_FOLDER.test(last.key)) {
    // Typed just as the chat moved.
    await save($)
    await bringNotes($, last.key.slice('notes:'.length), key.slice('notes:'.length), last.text)
  }
  const { value, version } = await $.store.get(key, { isVersioned: true })
  const shown = await read($, pad)
  if (draft !== undefined || (shown.key === key && shown.version === version)) return
  const text = typeof value === 'string' ? value : ''
  const isSame = shown.key === key && shown.text === text
  await update($, pad, p => ({ key, text, version, edition: isSame ? p.edition : p.edition + 1 }))
}

const save = async ($: EngineInterface, isSubmit = false) => {
  const text = draft
  const base = await read($, pad)
  if (text === undefined || base.key === '') return
  const last = backup ?? base
  let result = await $.store.set(base.key, text, { ifVersion: last.version })
  let theirs = ''
  if (!result.isSet) {
    // Another session wrote these notes meanwhile: keep both texts.
    const held = await $.store.get(base.key, { isVersioned: true })
    if (typeof held.value === 'string' && held.value !== last.text && held.value !== text) theirs = held.value
    const both = theirs === '' ? text : `${theirs}\n\n${text}`
    result = await $.store.set(base.key, both, { ifVersion: held.version })
    if (!result.isSet) return // The draft stays, so the next tick tries again.
  }
  backup = undefined
  const add = (mine: string) => (theirs === '' ? mine : `${theirs}\n\n${mine}`)
  draft = draft === text || draft === undefined ? undefined : add(draft)
  await update($, pad, p => ({
    key: base.key,
    text: draft ?? add(text),
    version: result.version,
    edition: isSubmit || theirs !== '' ? p.edition + 1 : p.edition,
  }))
  if (theirs !== '') $.ui.toast('Notes also changed in another session: kept both')
}

// Draws nothing, so nonstop typing is not disturbed. A clash is left for `save`, which keeps both texts.
const saveBackup = async ($: EngineInterface) => {
  const text = draft
  const base = await read($, pad)
  if (text === undefined || base.key === '') return
  const result = await $.store.set(base.key, text, { ifVersion: (backup ?? base).version })
  if (result.isSet) backup = { text, version: result.version }
}

const setFailed = ($: EngineInterface, failed: boolean) => {
  if (failed === hasFailed) return
  hasFailed = failed
  $.ui.invalidate('ui.render')
}

// Saves once typing pauses, so a redraw never lands between two keystrokes, and a backup every few seconds until then.
// With nothing to save, picks up other sessions' edits.
const tick = async ($: EngineInterface) => {
  const isTyping = draft !== undefined && draft !== lastSeen
  lastSeen = draft
  typingTicks = isTyping ? typingTicks + 1 : 0
  if (isTyping && typingTicks % BACKUP_TICKS !== 0) return
  try {
    await (draft === undefined ? load($) : isTyping ? saveBackup($) : save($))
    setFailed($, false)
  } catch (error) {
    // The draft stays, so a later tick tries again.
    if (!hasFailed) $.ui.toast(`Notes are not saved yet: ${error}`)
    setFailed($, true)
  }
}

const COMMANDS = `Commands
/notes add Buy milk: adds this text at the end
/notes close: closes the notes
/notes: opens them`
// On a line of its own, below what is there and what is being typed. Says whether it is saved.
const addNote = async ($: EngineInterface, text: string) => {
  await enqueue(() => tick($)) // the notes that are stored now, also right after a start
  await enqueue(async () => {
    const before = draft ?? (await read($, pad)).text
    draft = before.trim() === '' ? text : `${before.replace(/\n+$/, '')}\n${text}`
    await save($, true)
  }).catch(() => undefined)
  noted.edition = -1
  $.ui.invalidate('ui.render')
  return draft === undefined
}

const drawRow = async ($: EngineInterface, e: any, next: any) => {
  const { key: shownKey } = await read($, pad)
  if (e.props.hasSurvey || shownKey === '' || !(await isAway($, e.surface))) return next(e)
  const table = tableOf(e) ?? $.ui.resolve(e)
  const { Box, Button, Text } = table
  const Svg = 'Svg' in table ? table.Svg : undefined
  const button = (
    <Button
      key="open"
      plain
      label="Open"
      onPress={async () => {
        if (!(await showNotes($))) $.ui.toast('The notes found no room beside the chat')
      }}
    >
      {Svg ? <Svg source={OPEN_PICTURE} alt="" width={28} height={28} /> : 'Open'}
    </Button>
  )
  return (
    <Box flexDirection="row" alignItems="center" gap={1}>
      <Text bold>Notes</Text>
      <Text dimColor>· {shownKey.split('/').pop()}</Text>
      <Box flexGrow={1} />
      {Svg ? (
        <Box key="name-open" marginY={-0.4} hover={{ backgroundColor: CLEAR, scope: 'open' } /* a group needs a style to light */}>
          {/* The app's light under the pointer is wider than a button that holds a picture, so this cuts it to the button. */}
          <Box flexShrink={0} overflow="hidden" padding={0} borderStyle="single" borderColor={CLEAR}>
            {button}
          </Box>
          {/* Its name, in a box that looks like the app's own, which would stay open when what is drawn changes under it. */}
          <Box position="absolute" top={-1} bottom={-1} right={4.8} alignItems="center" display="none" hover={{ display: 'flex', scope: 'open' }}>
            {/* Two dark edges for a shadow. */}
            <Box flexShrink={0} padding={0.1} borderStyle="round" borderColor="rgba(0,0,0,0.08)" backgroundColor="rgba(0,0,0,0.12)">
              <Box borderStyle="round" borderColor="promptBorder" backgroundColor="userMessageBackgroundHover" paddingX={1.2} paddingY={0.7}>
                <Text>Open</Text>
              </Box>
            </Box>
          </Box>
        </Box>
      ) : (
        button
      )}
    </Box>
  )
}

const drawPane = async ($: EngineInterface, e: any, next: any) => {
  const view = await look($)
  if (view.now?.name !== SELF) {
    noted.edition = -1 // opened again, it shows all that was typed
    return next(e)
  }
  const { key: shownKey, text, edition } = await read($, pad)
  if (shownKey === '') return next(e)
  const { Box, Input, Text } = tableOf(e) ?? $.ui.resolve(e)
  // shortcut: what the field cannot show is kept but not editable, split it over several fields if notes get that long.
  const hidden = text.slice(FIELD_MAX)
  if (e.props.isFocused === false || noted.edition !== edition) noted = { edition, value: draft ?? text }
  return (
    <Box flexDirection="column" gap={1} paddingTop={0.8} paddingLeft={GUTTER}>
      {topRow(
        $,
        e,
        view,
        e.props.bodyColumns - GUTTER,
        {
          project: shownKey.split('/').pop()!,
          right: draft === undefined ? <Text dimColor>Saved</Text> : hasFailed ? <Text color="error">Not saved</Text> : <Text dimColor>Saving…</Text>,
        },
      )}
      <Box flexDirection="column" overflow="hidden" borderStyle="single" borderColor="promptBorder" padding={0} backgroundColor="userMessageBackground">
        {/* On the color the strips below are made for. */}
        <Box flexDirection="column" paddingY={FIELD_PAD} backgroundColor="rgba(137,137,137,0.106)">
          <Input
            key={`text-${edition}`}
            // As high as the pane, less what is over it.
            rows={Math.max(5, Math.floor(e.props.scroll.bodyRows) - (view.tabs.length > 1 ? 7 : 5))}
            value={noted.value.slice(0, FIELD_MAX)}
            placeholder="Notes for this project"
            onInput={value => {
              const wasSaved = draft === undefined
              draft = value + hidden
              if (wasSaved) $.ui.invalidate('ui.render')
            }}
            onSubmit={async value => {
              draft = value + hidden
              await enqueue(() => save($, true))
            }}
          />
        </Box>
        {/* The page's color under two films: together the field's color, exact in dark mode, a shade off in light. */}
        {COVERS.map(place => (
          <Box position="absolute" backgroundColor="userMessageBackground" {...place}>
            <Box flexGrow={1} backgroundColor="promptBorderShimmer">
              <Box flexGrow={1} backgroundColor="rgba(255,255,255,0.0625)" />
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  )
}

// Once more for the game overlay: see overlay.ts.
const drawOver = async ($: EngineInterface, look: Look) => {
  take($, look)
  if (look.isOpen) await send($, look, { Pane: await drawPane($, eventOf('Pane', look), none), AbovePrompt: await drawRow($, eventOf('AbovePrompt', look), none) })
}

export const register: Register = on => {
  on('command.run', { command: 'notes' }, async ($, e) => {
    if (await isOff($)) return { text: 'Notes is turned off here. To turn it on, click its icon in the toolbar or type:\n/mods notes' }
    const wish = e.args.trim().toLowerCase()
    if (wish === 'close') {
      await leavePane($)
      await hidePanel($)
      return { text: 'Notes is closed. To open it again, type:\n/notes' }
    }
    if (/^add(\s|$)/.test(wish)) {
      const text = e.args.trim().slice(3).trim()
      if (text === '') return { text: 'Type the text after it, such as:\n/notes add Buy milk' }
      return { text: (await addNote($, text)) ? 'It is added at the end of your notes.' : 'It is in your notes, but not saved yet. Notes tries again by itself.' }
    }
    if (wish !== '' && wish !== 'open') return { text: `Notes does not know "${wish}".\n\n${COMMANDS}` }
    return { text: `${(await showNotes($)) ? 'The panel is open beside the chat.' : 'There is no room beside the chat. Make the window wider and try again.'}\n\n${COMMANDS}` }
  })
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: 'notes', description: 'Open the notes beside the chat, or add to them', argumentHint: '[add text | close]', immediate: true }).catch(() => undefined) // another mod can have the name
    for (const id of OLD_PANES) await $.ui.close({ id }).catch(() => undefined)
    await enqueue(() => tick($))
    for (const timer of timers) timer.cancel()
    timers = [$.clock.every(TICK_MS, () => void enqueue(() => tick($))), await startPanel($)]
    return started
  })
  on('session.end', async ($, e, next) => {
    await enqueue(() => save($))
    return next(e)
  })
  share(on)
  on('state.set', { plugin: 'game-overlay', key: 'look' } as never, async ($: EngineInterface, e: any, next: any) => {
    const set = await next(e)
    $.clock.after(0, () => inTurn(e.value, () => drawOver($, e.value)))
    return set
  })

  on('ui.render', { component: 'AbovePrompt' }, drawRow)

  on('ui.render', { component: 'Pane', requestId: PANEL, plugin: '*' } as { component: 'Pane' }, drawPane)
}
