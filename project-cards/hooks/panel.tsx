// The panel beside the chat that these mods share, with a tab for each. This file is the same in all of them but for the
// two lines under the imports, and none needs another: each says in its own `$.state`, under `tab`, whether it has a tab
// and which one was opened last, as far as it knows, and hears the others say it. The newest of these counts. One mod
// holds the pane, and whichever tab is open, that one's mod draws it.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Tab } from '../types'
import { isInOverlay, tableOf } from './overlay'

export const SELF = 'project-cards'
const OWN = { label: 'Cards', path: 'M5 4h14a1.5 1.5 0 0 1 1.5 1.5v3A1.5 1.5 0 0 1 19 10H5a1.5 1.5 0 0 1-1.5-1.5v-3A1.5 1.5 0 0 1 5 4zM5 14h14a1.5 1.5 0 0 1 1.5 1.5v3A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5v-3A1.5 1.5 0 0 1 5 14z', place: 2 }
const tab = atom({ plugin: 'project-cards', key: 'tab' } as const, { ...OWN, isOn: true, pick: { name: '', at: 0 }, holds: false } as Tab)

export const PANEL = 'mods'
export const TOP_ROW = 1.4 // lines
const TITLE = 6.4 // columns
const TAB = 1.5 // with an outline of its own that is not seen
const TICK_MS = 1000
const CLEAR = '#00000000'
export const GEAR = 'M10.1 5.2L10.4 2.5L13.6 2.5L13.9 5.2L15.5 5.8L17.5 4.2L19.8 6.5L18.2 8.5L18.8 10.1L21.5 10.4L21.5 13.6L18.8 13.9L18.2 15.5L19.8 17.5L17.5 19.8L15.5 18.2L13.9 18.8L13.6 21.5L10.4 21.5L10.1 18.8L8.5 18.2L6.5 19.8L4.2 17.5L5.8 15.5L5.2 13.9L2.5 13.6L2.5 10.4L5.2 10.1L5.8 8.5L4.2 6.5L6.5 4.2L8.5 5.8zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z'
// A button that opens something: an icon on a tile, both brighter while that is open. Without a path the icon is a letter.
// One that is `cut` has its tile on all of a larger field, 44 wide, and the box around it cuts that to 28. With `at` the tile fades
// from what it was. It makes each a new picture, or the app would show the last one where it ended.
export const opener = (path: string | undefined, isOpen: boolean, cut?: { at?: number; letter?: string }) => {
  const [dark, light] = isOpen ? ['#f2f2f2', '#1a1a1a'] : ['#a6a6a6', '#6f6f6f']
  const [now, was] = isOpen ? [0.34, 0.14] : [0.14, 0.34]
  const fade = cut?.at === undefined ? '' : `rect{animation:f${cut.at} .2s ease-out}@keyframes f${cut.at}{from{fill-opacity:${was}}}@media (prefers-reduced-motion:reduce){rect{animation:none}}`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${cut ? '-7.4 -7.4 40.8 40.8' : '0 0 26 26'}"><style>path{fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;stroke:${dark}}text{fill:${dark};font:600 12px "Segoe UI",system-ui,sans-serif;text-anchor:middle}@media (prefers-color-scheme:light){path{stroke:${light}}text{fill:${light}}}${fade}</style>` +
    `<rect ${cut ? 'x="-8" y="-8" width="42" height="42"' : 'width="26" height="26" rx="7"'} fill="#898989" fill-opacity="${now}"/>` +
    (path ? `<path transform="translate(5.6 5.6) scale(.617)" d="${path}"/>` : `<text x="13" y="17.3">${cut?.letter}</text>`) +
    '</svg>'
  )
}

type Named = Tab & { name: string }
// `now` is the mod to draw, none while the panel is closed. `settings` is the one without a tab, which the gear opens.
export type View = { tabs: Named[]; settings?: Named; canOpen: boolean; now?: Named; pick: Tab['pick']; holder?: string; isPlaced: boolean; isShown: boolean }

const isTab = (value: unknown): value is Tab => typeof value === 'object' && value !== null && 'isOn' in value && 'pick' in value
let stored = 0 // when the tab in the store was opened
let raised: number | undefined // the last one the pane was brought up for

// What the other mods said last. Gone when this mod starts anew: then it asks, and they say it again.
const heard = new Map<string, Tab>()

// Whether the mod that switches mods off in a project has this one off here.
export async function isOff($: EngineInterface) {
  const { value } = await $.state.get({ plugin: 'mod-dock', key: 'off' } as never).catch(() => ({ value: undefined as unknown }))
  return Array.isArray(value) && value.includes(SELF)
}

export async function look($: EngineInterface): Promise<View> {
  const { value: plugins } = await $.state.get({ plugin: 'engine', key: 'plugins' }).catch(() => ({ value: undefined }))
  // The mod that switches mods off in a project, if there is one, says which are to rest.
  const { value: off } = await $.state.get({ plugin: 'mod-dock', key: 'off' } as never).catch(() => ({ value: undefined as unknown }))
  const isLoaded = (name: string) => !plugins || plugins.some(one => one.name === name && one.state !== 'disabled')
  const own = await read($, tab)
  const all: Named[] = [{ ...own, name: SELF }, ...[...heard].filter(([name]) => isLoaded(name)).map(([name, one]) => ({ ...one, name }))]
  const usable = all.filter(one => one.isOn && !(Array.isArray(off) && off.includes(one.name)))
  const tabs = usable.filter(one => one.label !== undefined).sort((a, b) => a.place - b.place || a.name.localeCompare(b.name))
  const { pick } = all.reduce((newest, one) => (one.pick.at > newest.pick.at ? one : newest))
  const holder = all.find(one => one.holds)
  return { tabs, settings: usable.find(one => one.label === undefined), canOpen: usable.some(one => one.opens), now: pick.name === null ? undefined : (usable.find(one => one.name === pick.name) ?? tabs[0]), pick, holder: holder?.name, isPlaced: holder?.isPlaced === true, isShown: holder?.isShown === true || isInOverlay() }
}

// Whether the mod's own way in is to show: a button elsewhere, unless another mod has one for the whole panel. Not before it is
// known whether the panel is there.
export async function isAway($: EngineInterface, surface: string) {
  const { isOn, isPlaced } = await read($, tab)
  const view = await look($)
  return isPlaced !== undefined && (!isOn || (!(view.canOpen && surface === 'desktop') && (!view.now || (view.holder !== undefined && !view.isPlaced))))
}

async function answer($: EngineInterface, isAsking: boolean) {
  $.ui.invalidate('ui.render')
  if (isAsking) await update($, tab, tab => ({ ...tab }))
  await checkPanel($)
}

export async function checkPanel($: EngineInterface, isAsked = false) {
  const { now, pick, tabs, holder } = await look($)
  const mine = (await $.ui.panes()).find(one => one.id === PANEL)
  let holds = mine !== undefined
  let isPlaced = mine?.isPlaced === true
  let isShown = isPlaced && mine?.isShown === true
  if (!now) {
    if (mine) await $.ui.close({ id: PANEL })
    holds = isPlaced = isShown = false
  } else if (mine ? isAsked || (!isShown && raised !== undefined && pick.at > raised) : (holder === undefined || holder === SELF) && !(await isOff($))) {
    // Refused where another one was quicker.
    const opened = await $.ui.open({ id: PANEL, title: 'Mods', columns: 64 }).catch(() => undefined)
    holds = opened !== undefined
    isPlaced = isShown = opened?.isPlaced === true
  }
  raised = pick.at
  const was = await read($, tab)
  if (was.holds !== holds || was.isPlaced !== isPlaced || was.isShown !== isShown) await update($, tab, tab => ({ ...tab, holds, isPlaced, isShown }))
  // Kept by each mod, so a restart finds the newest whichever are left. A page without a tab does not come back.
  if (pick.at > stored && (pick.name === null || tabs.some(one => one.name === pick.name))) {
    stored = pick.at
    await $.store.set('panel', pick)
  }
}

// To a mod's tab, or with null away with the whole panel.
export async function go($: EngineInterface, name: string | null) {
  const { pick, now } = await look($)
  const at = Math.max(await $.clock.now(), pick.at + 1)
  // Each mod hears of the X and says so, the later ones when it is closed already.
  const from = now?.name ?? (name === null ? pick.from : undefined)
  await update($, tab, tab => ({ ...tab, pick: { name, at, from } }))
  await checkPanel($, name === SELF)
}

async function setOn($: EngineInterface, isOn: boolean) {
  await update($, tab, now => ({ ...now, isOn }))
  await $.store.set('isOpen', isOn)
}

// By the person's word: a button and a command. Says whether there is room for the panel.
export async function showPanel($: EngineInterface) {
  await setOn($, true)
  return open($, SELF)
}
export async function open($: EngineInterface, name: string) {
  await go($, name)
  let view = await look($)
  // The mod that holds the pane brings it up.
  for (let tries = 0; tries < 8 && !view.isPlaced && view.holder !== SELF; tries += 1) {
    await $.clock.sleep(250)
    view = await look($)
  }
  return view.isPlaced
}
export async function hidePanel($: EngineInterface) {
  await setOn($, false)
  await checkPanel($)
}

export async function startPanel($: EngineInterface) {
  // After a reload of the mod its state is still there, and newer than the store, which other sessions write too.
  if ((await read($, tab)).isPlaced === undefined) {
    const isOn = await $.store.get('isOpen').catch(() => undefined)
    const pick = (await $.store.get('panel').catch(() => undefined)) as Tab['pick'] | undefined
    stored = pick?.at ?? 0
    await update($, tab, tab => ({ ...tab, ...(typeof isOn === 'boolean' && { isOn }), ...(pick && { pick }) }))
  }
  const asked = await $.clock.now()
  // What the mod says of itself is new after an update too, while the state is still that of the version before.
  await update($, tab, tab => ({ ...tab, ...OWN, asked }))
  // Not looked at yet: right after a start no pane has a place, and the way in elsewhere would flash up.
  const timer = $.clock.every(TICK_MS, () =>
    void checkPanel($)
      .then(async () => {
        // Turned off, and no other mod uses the pane this one holds.
        if ((await isOff($)) && !(await read($, tab)).holds) timer.cancel()
      })
      .catch(() => undefined),
  )
  return timer
}

export const share = (on: Parameters<Register>[0]) => {
  on('state.set', { key: 'tab' } as never, async ($: EngineInterface, e: any, next: any) => {
    if (e.plugin === SELF || !isTab(e.value)) return next(e)
    const isAsking = heard.get(e.plugin)?.asked !== e.value.asked
    heard.set(e.plugin, e.value) // before the panel is drawn again, which the write below brings about
    // Once this hook is through: what a mod says meanwhile would not reach the others.
    $.clock.after(0, () => void answer($, isAsking).catch(() => undefined))
    return next(e)
  })
  // The app's X closes the panel, not a tab.
  on('ui.close', { id: PANEL }, async ($, e, next) => {
    const closed = await next(e)
    if (e.origin.kind === 'person') await go($, null)
    return closed
  })
}

// The top of the panel: the tabs, and below them the open one's name, its project and what it has at the right. A single tab is
// only the row with its name.
export function topRow($: EngineInterface, e: never, { tabs, settings, now, pick }: View, width: number, own?: { title?: string; project: string; right: unknown }) {
  const { Box, Button, Svg, Text } = (tableOf(e) ?? $.ui.resolve(e)) as any
  const isAlone = tabs.length === 1 && tabs[0] === now
  const isOpen = settings !== undefined && now === settings
  // A tab, or the gear: its picture, which fades when it has just been opened or left.
  const button = (one: Named, key: string, name: string, path: string | undefined, onPress: () => unknown) => (
    // The button is larger than the box, which cuts it: the tile and the app's light under the pointer get the same corners.
    <Box key={key} flexShrink={0} height={TAB} alignItems="center" overflow="hidden" padding={0} borderStyle="single" borderColor={CLEAR} hover={{ backgroundColor: CLEAR, scope: key }}>
      <Box flexShrink={0} marginX={Svg ? -1.07 : 0}>
        <Button key={key} plain label={name} onPress={onPress}>
          {Svg ? <Svg source={opener(path, one === now, { at: one === now || one.name === pick.from ? pick.at : undefined, letter: name[0] })} alt="" width={44} height={44} /> : name}
        </Button>
      </Box>
    </Box>
  )
  // Its name, shown while the pointer is on it, beside all of them so it covers none.
  const named = (key: string, name: string, place: { left: number } | { right: number }) => (
    <Box key={`name-${key}`} position="absolute" top={-1} bottom={-1} {...place} alignItems="center" display="none" hover={{ display: 'flex', scope: key }}>
      <Box flexShrink={0} padding={0.1} borderStyle="round" borderColor="rgba(0,0,0,0.08)" backgroundColor="rgba(0,0,0,0.12)">
        <Box borderStyle="round" borderColor="promptBorder" backgroundColor="userMessageBackgroundHover" paddingX={1.2} paddingY={0.7}>
          <Text>{name.replaceAll(' ', '\u00a0') /* so it stays on one line */}</Text>
        </Box>
      </Box>
    </Box>
  )
  const wheelName = isOpen ? 'Close settings' : 'Settings'
  const wheel = settings && Svg && (
    <Box flexShrink={0}>
      {button(settings, 'panel-settings', wheelName, GEAR, () => go($, isOpen ? (tabs.find(one => one.name === pick.from) ?? tabs[0])!.name : settings.name))}
      {named('panel-settings', wheelName, { right: 4.8 })}
    </Box>
  )
  // The width keeps the project's name in one place when someone switches tabs.
  const title = own && (
    <Box flexDirection="row" flexGrow={1} alignItems="center" gap={1}>
      <Box flexShrink={0} minWidth={TITLE}>
        <Text size="heading" weight="medium">{own.title ?? now?.label}</Text>
      </Box>
      <Text dimColor wrap="truncate-end">· {own.project}</Text>
      <Box flexGrow={1} />
      <Box flexDirection="row" flexShrink={0} alignItems="center" gap={1}>
        {own.right}
        {isAlone && wheel}
      </Box>
    </Box>
  )
  const row = (
    <Box flexDirection="row" alignItems="center" gap={1} height={TOP_ROW} width={width} marginBottom={1}>
      {isAlone ? (
        title
      ) : (
        <Box flexDirection="row" flexShrink={0} alignItems="center" gap={1}>
          {tabs.map(one => button(one, `tab-${one.name}`, one.label!, one.path, () => go($, one.name)))}
          <Box width={0} height={1}>{Svg && tabs.map(one => named(`tab-${one.name}`, one.label!, { left: 0 }))}</Box>
        </Box>
      )}
      {!isAlone && <Box flexGrow={1} />}
      {!isAlone && wheel}
    </Box>
  )
  if (isAlone || !title) return row
  return (
    <Box flexDirection="column" gap={1}>
      {row}
      <Box flexDirection="row" alignItems="center" height={TAB} width={width}>
        {title}
      </Box>
    </Box>
  )
}
