import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Pad } from '../types'
import { eventOf, inTurn, none, send, tableOf, take } from './overlay'
import type { Look } from './overlay'
import { checkPanel, hidePanel, isAway, isOff, look, PANEL, SELF, share, showPanel, startPanel, topRow } from './panel'
import { findChat, findSelf, isAlone, watchChats } from './chat'
import { findProject, NO_FOLDER, projectName } from './project'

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
// A note as the store has it: with the name of its chat, for the others. What has no chat is a bare text: what a project had
// from before each chat had a note of its own, or of a chat outside the app.
type Held = { text: string; name?: string }
type Note = { at: string; text: string; name?: string }
let name: string | undefined // of this chat
let others: Note[] = []
let opened: string | undefined // the one of them shown in full
const OTHERS_MAX = 50 // shortcut: the newest ones, so that the panel stays below what the app draws. Show more if a project gets there.
const FOLD = { lines: 6, length: 500 }
const noteKey = (project: string, chat?: string) => (chat ? `notes:${project}|${chat}` : `notes:${project}`)
const chatOf = (at: string) => /^notes:.*\|([^|/]+)$/.exec(at)?.[1]
const placeOf = (at: string) => projectName(at.replace(/\|[^|/]+$/, ''))
const heldOf = (value: unknown): Held => (typeof value === 'string' ? { text: value } : ((value as Held | undefined) ?? { text: '' }))
const toHeld = (at: string, text: string) => (chatOf(at) ? { text, ...(name && { name }) } : text)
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

// Below what is there. `before` is what was brought already, to put the new text in its place.
const bringNotes = async ($: EngineInterface, from: string, to: string, before = '') => {
  const brought = heldOf(await $.store.get(from)).text
  if (brought.trim() === '' || from === to) return true
  for (let tries = 0; tries < 3; tries++) {
    const { value, version } = await $.store.get(to, { isVersioned: true })
    const own = heldOf(value).text.trimEnd()
    if (own.includes(brought.trim())) return true // they are there already
    const old = before.trim()
    const both = old !== '' && own.includes(old) ? own.replace(old, () => brought) : own === '' ? brought : `${own}\n\n${brought}`
    if ((await $.store.set(to, toHeld(to, both), { ifVersion: version })).isSet) return true
  }
  return false
}
// The project's notes of no chat, into this chat's.
const takeOlder = async ($: EngineInterface, project: string) => {
  const older = noteKey(project)
  if (key !== older && (await bringNotes($, older, key))) await $.store.delete(older)
}

const load = async ($: EngineInterface) => {
  const chat = await findChat($)
  const project = await findProject($, async (from, to) => (await bringNotes($, noteKey(from, chat), noteKey(to, chat))) && bringNotes($, noteKey(from), noteKey(to, chat)))
  const isNew = key !== noteKey(project, chat)
  key = noteKey(project, chat)
  const last = await read($, pad)
  if (draft !== undefined && last.key !== key && NO_FOLDER.test(last.key)) {
    // Typed just as the chat moved.
    await save($)
    await bringNotes($, last.key, key, last.text)
  }
  if (chat && isNew && NO_FOLDER.test(`${project}/`) && (await isAlone($, project))) await takeOlder($, project)
  await loadOthers($, project)
  const { value, version } = await $.store.get(key, { isVersioned: true })
  const shown = await read($, pad)
  if (draft !== undefined) return
  const { text, name: told } = heldOf(value)
  if (chat && name && text !== '' && told !== name) await $.store.set(key, toHeld(key, text), { ifVersion: version })
  if (shown.key === key && shown.version === version) return
  const isSame = shown.key === key && shown.text === text
  await update($, pad, p => ({ key, text, version, edition: isSame ? p.edition : p.edition + 1 }))
}

const loadOthers = async ($: EngineInterface, project: string) => {
  const older = noteKey(project)
  const found: Note[] = []
  for (const at of await $.store.keys()) {
    if (at === key || (at !== older && !(at.startsWith(`${older}|`) && chatOf(at)))) continue
    const held = heldOf(await $.store.get(at))
    if (held.text.trim() !== '') found.push({ at, text: held.text.trim(), ...(held.name && { name: held.name }) })
  }
  if (JSON.stringify(found) === JSON.stringify(others)) return
  others = found
  $.ui.invalidate('ui.render')
}

// The notes that were made in a chat that is deleted by now, in every project.
const dropDeleted = async ($: EngineInterface, isDeleted: (chat?: string) => boolean) => {
  for (const at of await $.store.keys()) if (isDeleted(chatOf(at))) await $.store.delete(at)
}

const save = async ($: EngineInterface, isSubmit = false) => {
  const text = draft
  const base = await read($, pad)
  if (text === undefined || base.key === '') return
  const last = backup ?? base
  let result = await $.store.set(base.key, toHeld(base.key, text), { ifVersion: last.version })
  let theirs = ''
  if (!result.isSet) {
    // Another session wrote these notes meanwhile: keep both texts.
    const held = await $.store.get(base.key, { isVersioned: true })
    const now = heldOf(held.value).text
    if (now !== last.text && now !== text) theirs = now
    const both = theirs === '' ? text : `${theirs}\n\n${text}`
    result = await $.store.set(base.key, toHeld(base.key, both), { ifVersion: held.version })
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
  const result = await $.store.set(base.key, toHeld(base.key, text), { ifVersion: (backup ?? base).version })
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
  if (await watchChats($, isDeleted => dropDeleted($, isDeleted)).catch(() => true)) name = (await findSelf($).catch(() => undefined))?.name ?? name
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
  if ((await isOff($)) === isUp) $.clock.after(0, () => void turnTo($)) // should it not have heard of it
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
      <Text dimColor>· {placeOf(shownKey)}</Text>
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
  // As high as the pane, less what is over it. The notes of other chats get the room they need below, up to half of it.
  const height = Math.floor(e.props.scroll.bodyRows) - (view.tabs.length > 1 ? 7 : 5)
  const below = others.slice(-OTHERS_MAX)
  const rows = Math.max(5, below.length === 0 ? height : Math.max(Math.floor(height / 2), height - roomOf(below, e.props.bodyColumns)))
  if (e.props.isFocused === false || noted.edition !== edition) noted = { edition, value: draft ?? text }
  return (
    <Box flexDirection="column" gap={1} paddingTop={0.8} paddingLeft={GUTTER}>
      {topRow(
        $,
        e,
        view,
        e.props.bodyColumns - GUTTER,
        {
          project: placeOf(shownKey),
          right: draft === undefined ? <Text dimColor>Saved</Text> : hasFailed ? <Text color="error">Not saved</Text> : <Text dimColor>Saving…</Text>,
        },
      )}
      <Box flexDirection="column" overflow="hidden" borderStyle="single" borderColor="promptBorder" padding={0} backgroundColor="userMessageBackground">
        {/* On the color the strips below are made for. */}
        <Box flexDirection="column" paddingY={FIELD_PAD} backgroundColor="rgba(137,137,137,0.106)">
          <Input
            key={`text-${edition}`}
            rows={rows}
            value={noted.value.slice(0, FIELD_MAX)}
            placeholder={chatOf(shownKey) ? 'Notes in this chat' : 'Notes for this project'}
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
      {below.length > 0 && drawOthers($, e, below)}
    </Box>
  )
}

// What the project's other chats have, to read. Those of no chat can be taken over, and so be changed or deleted.
const folded = (text: string) => {
  const first = text.split('\n').slice(0, FOLD.lines).join('\n').slice(0, FOLD.length).trimEnd()
  return first.length < text.length ? `${first}…` : text
}
const roomOf = (notes: Note[], columns: number) =>
  3 + notes.reduce((sum, { text }) => sum + 4 + folded(text).split('\n').reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / (columns * 0.9))), 0) + (folded(text) === text ? 0 : 1.5), 0)
const drawOthers = ($: EngineInterface, e: any, notes: Note[]) => {
  const { Box, Button, Text } = tableOf(e) ?? $.ui.resolve(e)
  return (
    <Box flexDirection="column" gap={0.7}>
      <Text dimColor>From other chats in this project</Text>
      {notes.map(({ at, text, name: from }) => {
        const isOpen = opened === at
        return (
          <Box key={`other-${at}`} flexDirection="column" gap={0.4} borderStyle="round" borderColor="promptBorder" paddingX={1.2} paddingY={0.6}>
            <Box flexDirection="row" alignItems="center" gap={1}>
              <Text bold wrap="truncate">{chatOf(at) ? (from ?? 'Another chat') : 'Older notes'}</Text>
              <Box flexGrow={1} />
              {!chatOf(at) && (
                <Button
                  key={`take-${at}`}
                  plain
                  label="Move to this chat"
                  onPress={() =>
                    enqueue(async () => {
                      await save($)
                      await takeOlder($, at.slice('notes:'.length))
                      await load($)
                      noted.edition = -1
                    }).catch(error => $.ui.toast(`The notes were not moved: ${error}`))
                  }
                >
                  Move to this chat
                </Button>
              )}
            </Box>
            <Text>{isOpen ? text.slice(0, FIELD_MAX) : folded(text)}</Text>
            {folded(text) !== text && (
              <Box flexDirection="row" marginLeft={-0.8} /* so its text is in line */>
                <Button
                  key={`fold-${at}`}
                  plain
                  label={isOpen ? 'Show less' : 'Show all'}
                  onPress={() => {
                    opened = isOpen ? undefined : at
                    $.ui.invalidate('ui.render')
                  }}
                >
                  {isOpen ? 'Show less' : 'Show all'}
                </Button>
              </Box>
            )}
          </Box>
        )
      })}
    </Box>
  )
}

// Once more for the game overlay: see overlay.ts.
const drawOver = async ($: EngineInterface, look: Look) => {
  take($, look)
  if (look.isOpen) await send($, look, { Pane: await drawPane($, eventOf('Pane', look), none), AbovePrompt: await drawRow($, eventOf('AbovePrompt', look), none) })
}

// The mod does nothing until it is on: its start-up begins when the toolbar turns it on, and off it all ends again, once what was
// typed is saved. It goes by the toolbar's list each time, whichever change it heard of.
let isUp = false
let turning: Promise<unknown> = Promise.resolve()
let atHand: { dispose: () => Promise<void> }[] = [] // its command
const turnTo = ($: EngineInterface, isStart = false) =>
  (turning = turning
    .then(async () => {
      const isOn = !(await isOff($))
      if (isOn === isUp) return
      isUp = isOn
      if (!isOn) return shutDown($)
      await startUp($)
      if (!isStart) await checkPanel($) // at a session's start the app has no place for a pane yet
    })
    .catch(error => $.ui.log(String(error), { to: 'debug' })))
const startUp = async ($: EngineInterface) => {
  const command = await $.command.register({ name: 'notes', description: 'Open the notes beside the chat, or add to them', argumentHint: '[add text | close]', immediate: true }).catch(() => undefined) // another mod can have the name
  atHand = command ? [command] : []
  for (const id of OLD_PANES) await $.ui.close({ id }).catch(() => undefined)
  await enqueue(() => tick($))
  for (const timer of timers) timer.cancel()
  const timer = $.clock.every(TICK_MS, () =>
    void enqueue(async () => {
      await tick($)
      if (isUp) void turnTo($)
      else if (draft === undefined) timer.cancel()
    }),
  )
  timers = [timer, await startPanel($)]
}
const shutDown = async ($: EngineInterface) => {
  for (const one of atHand.splice(0)) await one.dispose().catch(() => undefined)
  await enqueue(() => save($).catch(() => undefined))
  await checkPanel($)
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
  on('state.set', { plugin: 'mod-dock', key: 'off' } as never, async ($: EngineInterface, e: any, next: any) => {
    const set = await next(e)
    $.clock.after(0, () => void turnTo($))
    return set
  })
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    isUp = false
    await turnTo($, true)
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
