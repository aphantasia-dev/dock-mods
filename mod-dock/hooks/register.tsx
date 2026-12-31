import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Mod } from '../types'
import { copiesOf, findMods, forget, idOf, installEverywhere, isMod, isSetOn, normalize, setHere, switchEverywhere, switchMod, uninstall } from './mods'
import type { Found } from './mods'
import { eventOf, inTurn, none, send, tableOf, take } from './overlay'
import type { Look } from './overlay'
import { checkPanel, GEAR, go, look, open, opener, PANEL, SELF, share, startPanel, topRow } from './panel'
import { forgetSettings, parse, readSettings, saveSetting } from './settings'
import type { Field, Settings, Value } from './settings'
import { heldKeys, hearKeys, tellKeys } from './listen'
import { make as keyField } from './keys'
import { make as slider } from './slider'
import { tellStart } from './start'
import { check, hasUpdate, newsOf, updateMod, versionIn } from './updates'
import type { News } from './updates'

const off = atom({ plugin: 'mod-dock', key: 'off' } as const, [] as string[])
// The sizes in the settings: how many pixels wide an icon is then, and how many lines of the panel the row takes with the app's separator, which is 29 pixels with its space. The icons reach into that space, 4 pixels each way.
const lineOf = (pixels: number) => (pixels - 8) / 20
const SEPARATOR = 1.45
const SIZES = [
  { label: 'Small', pixels: 22 },
  { label: 'Medium', pixels: 26 },
  { label: 'Large', pixels: 30 },
].map(one => ({ ...one, height: lineOf(one.pixels) + SEPARATOR }))
const height = atom({ plugin: 'mod-dock', key: 'height' } as const, 0)
const page = atom({ plugin: 'mod-dock', key: 'page' } as const, null as string | null)
const OLD_PANE = 'settings' // of the versions before the shared panel
let opened = 0 // when the settings were opened last
// What a mod may say of itself, in a file dock.json in its folder: the character and the name to show it by, or the mod it
// is a part of, which switches both. `path` is a picture in place of the character: lines on a field of 24 by 24, written as
// the `d` of an SVG path. One that says nothing gets its first letter and its name. No mod is named in here.
// `everywhere` makes its icon one switch for all projects.
// `rests` is for a mod that does nothing while its name is in this mod's `off`. Turned off it stays loaded for
// SLEEP_MS, and is back at once until then: the app loads and unloads mods once a minute at most.
// `sliders` are its settings that are a number with `min` and `max` and are set with a slider.
// `keys` are its settings that are keys to press together, such as Ctrl+Shift+Space.
// `test` says what its test button shows. The mod hears of a press, and of each changed setting, in this mod's `tested`.
// `groups` puts its settings under headings: the heading, and the names of the settings below it.
type Card = { icon?: string; path?: string; label?: string; partOf?: string; everywhere?: boolean; rests?: boolean; sliders?: Record<string, { step?: number; unit?: string }>; keys?: string[]; test?: string; groups?: Record<string, string[]> }
const cards = new Map<string, Card>()
const cardFrom = new Map<string, string>() // the folder it was read in, which is another one after an update
const ownerOf = (name: string) => cards.get(name)?.partOf ?? name
const canRest = (name: string) => cards.get(name)?.rests === true
const isGlobal = (name: string) => cards.get(ownerOf(name))?.everywhere === true
const labelOf = (name: string) => cards.get(name)?.label ?? name.replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase())
const readCards = async ($: EngineInterface) => {
  for (const [name, folder] of folders) {
    if (cardFrom.get(name) === folder) continue
    cardFrom.set(name, folder)
    const text = await $.fs.read(`${folder}/dock.json`).catch(() => '{}')
    try {
      cards.set(name, JSON.parse(String(text)) as Card)
    } catch {
      cards.set(name, {})
    }
  }
}

// The app refuses a row of more than 100000 letters. A mod takes about 1500, and what its picture is longer than that.
const DRAWN_MAX = 90_000
const EACH = 1500
const PATH = /^[MZLHVCSQTA\d\s,.e+-]{1,8000}$/i

const SVG = 'xmlns="http://www.w3.org/2000/svg"'
const LINES = 'fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round'
// An icon, 26 by 26: a tile, on it the mod's picture or letter, and at its top a light, green or gray, but in the settings.
// A picture cannot take the app's colors, so it has its own for dark and light.
const tile = (mod: Mod, hasLight = true) => {
  const [dark, light] = mod.isOn ? ['#f2f2f2', '#1a1a1a'] : ['#a6a6a6', '#6f6f6f']
  // The light blinks while the app still turns the mod on or off.
  const blink = mod.isBusy ? `.busy{fill:#f5a83b;animation:b 1.2s ease-in-out infinite}@keyframes b{50%{opacity:.25}}@media (prefers-reduced-motion:reduce){.busy{animation:none}}` : ''
  return (
    `<svg ${SVG} viewBox="0 0 26 26"><style>path{${LINES};stroke:${dark}}text{fill:${dark};font:600 12px "Segoe UI",system-ui,sans-serif;text-anchor:middle}${blink}` +
    `@media (prefers-color-scheme:light){path{stroke:${light}}text{fill:${light}}.on{fill:#3f9a4b}.busy{fill:#c27400}}</style>` +
    `<rect width="26" height="26" rx="7" fill="#898989" fill-opacity="${mod.isOn ? 0.34 : 0.14}"/>` +
    (mod.path ? `<path transform="translate(5.6 6.4) scale(.617)" d="${mod.path}"/>` : ([...mod.icon].length > 1 ? `<text x="13" y="17.4" style="font-size:9.5px">${letterOf(mod)}</text>` : `<text x="13" y="18.2">${letterOf(mod)}</text>`)) +
    (hasLight ? `<rect x="8" y="2.5" width="10" height="2" rx="1" ${mod.isBusy ? 'class="busy"' : mod.isOn ? 'class="on" fill="#62b56d"' : 'fill="#898989"'}/>` : '') +
    '</svg>'
  )
}
// Other pictures, in the app's gray.
const lines = (path: string, dark = '#a0a0a0', light = '#6f6f6f') =>
  `<svg ${SVG} viewBox="0 0 24 24"><style>path{${LINES};stroke:${dark}}@media (prefers-color-scheme:light){path{stroke:${light}}}</style><path d="${path}"/></svg>`
const PANES = 'M5.5 4.5h13a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2zM13 4.5v15M16 8.5h1.5M16 12h1.5'
const BLUE = '#5b9cf0' // for an update, since green says that a mod is on
const withDot = (picture: string) => picture.replace('</svg>', `<circle cx="21.6" cy="4.6" r="2.9" fill="${BLUE}"/></svg>`)
const NEXT = 'M9.5 6l6 6-6 6'
const BACK = 'M20 12H4.5M11 5.5L4.5 12l6.5 6.5'
const toggle = (isOn: boolean) =>
  `<svg ${SVG} viewBox="0 0 36 20"><style>@media (prefers-color-scheme:light){.on{fill:#3f9a4b}}</style>` +
  `<rect width="36" height="20" rx="10" ${isOn ? 'class="on" fill="#4f9e5a"' : 'fill="#898989" fill-opacity=".55"'}/><circle cx="${isOn ? 26 : 10}" cy="10" r="7.5" fill="#fff"/></svg>`
const wordOf = ({ isOn, isBusy }: { isOn: boolean; isBusy?: boolean }) => (isBusy ? `turning ${isOn ? 'on' : 'off'}` : isOn ? 'on' : 'off')
const letterOf = (mod: Mod) => mod.icon.replace(/[&<>]/g, one => `&#${one.charCodeAt(0)};`)
const CLEAR = 'rgba(0,0,0,0)'
const FILL = 'rgba(137,137,137,0.12)' // of a box, and its outline
const EDGE = 'rgba(137,137,137,0.24)'
// In columns, the narrowest of which is 6.9 pixels wide: between two icons, and the room for the gear and a name.
const COLUMN = 6.9
const GAP = 0.8
const NAME = 26
const LINE = 0.15 // between the mods for all projects and the buttons that open something, and its room at each side
const APART = 0.8
const GUTTER = 1.45 // the 10 pixels the app keeps for a scrollbar at the right of a pane, for its left

// A mod's settings under the headings it gives them, and those without one.
const grouped = (name: string, fields: Settings['fields']) => {
  const groups = Object.entries(cards.get(name)?.groups ?? {}).map(([title, keys]) => ({ title, fields: fields.filter(([key]) => keys.includes(key)) }))
  return { groups, loose: fields.filter(([key]) => !groups.some(group => group.fields.some(one => one[0] === key))) }
}
// The same in a few words: "Icon size, names on hover".
const contents = (name: string, fields: Settings['fields']) => {
  const { groups, loose } = grouped(name, fields)
  const titles = [...loose.map(([key, field]) => field.title ?? key), ...groups.filter(group => group.fields.length > 0).map(group => group.title)]
  return titles.map((title, at) => (at === 0 ? title : title.replace(/^[A-Z](?=[a-z])/, first => first.toLowerCase()))).join(', ')
}

// What the settings panel says below a setting.
let note: { of: string; text: string; isError: boolean } | undefined

// Plugins seen drawing above or beside the message box.
const seen = new Set<string>()
const waiting = atom({ plugin: 'mod-dock', key: 'waiting' } as const, null as string | null)
const kept = atom({ plugin: 'mod-dock', key: 'seen' } as const, [] as string[]) // for when this mod starts anew in between

// What Claude can turn on and off for real, and the rest: a mod handed to one session as a folder, which only rests.
let found: Found[] = []
let last = '' // what the row was last drawn from
let resting: string[] = []
let asleep = new Map<string, number>() // those that are off here and still loaded, since they can rest, and from when on
const SLEEP_MS = 300_000
const waking = new Set<string>() // picked, and Claude's settings do not say so yet
let ownId = SELF
// Mods from the same place as the dock show all their settings here. One from elsewhere starts off, and has only its version and the way out.
const isOurs = (name: string) => {
  const one = found.find(one => one.name === name)
  return !ownId.includes('@') || !one || one.id.endsWith(ownId.slice(ownId.lastIndexOf('@')))
}
let met: string[] | undefined // the mods this toolbar has come across, by id, in that order
let preloaded: string[] = [] // see `preload`
// One without a picture has its first letter, and one that came later and starts with the same has two.
const spelled = new Map<string, string>()
const spell = () => {
  spelled.clear()
  const taken = new Set<string>()
  const place = (name: string) => (met ?? []).findIndex(id => id.slice(0, id.lastIndexOf('@')) === name) + 1 || Infinity
  const names = [...folders.keys()].filter(name => name !== SELF && ownerOf(name) === name && cards.get(name)?.path === undefined)
  for (const name of names) if (cards.get(name)?.icon) taken.add(cards.get(name)!.icon!)
  for (const name of names.sort((a, b) => place(a) - place(b) || a.localeCompare(b))) {
    if (cards.get(name)?.icon) continue
    const [first = '?', ...rest] = labelOf(name)
    const next = labelOf(name).split(' ').slice(1).map(word => word[0] ?? '')
    const one = [first.toUpperCase(), ...[...next, ...rest, ...'23456789'].filter(letter => letter.trim()).map(letter => first.toUpperCase() + letter.toLowerCase())].find(one => !taken.has(one)) ?? first
    taken.add(one)
    spelled.set(name, one)
  }
}
const folders = new Map<string, string>()
// What was asked for and is not so yet: the app takes some seconds, a minute at most, or until Claude has answered.
const wanted = new Map<string, { isOn: boolean; at: number; isTold?: boolean; isBrought?: boolean; isSeen?: boolean }>() // `isSeen`: not pressed here
const LATE_MS = 90_000
let root = ''
let project = ''
let projectName = ''
// What the person chose in a project. It counts for all folders of a repository, while Claude keeps its own list for each
// folder: `folders` says up to which `version` each has followed. A list changed in another way afterwards is left alone.
type Choice = { mods: Record<string, boolean>; version: number; folders: Record<string, number> }

// A project nobody has chosen for yet: what the panel that asks has picked so far, by name. The app keeps a new folder for each
// session that has none, so each of those is asked for too.
let question: { project: string; picks: Map<string, boolean> } | undefined
let newProjects = 'Ask me'
let isDrawn = false // the desktop app shows this session: no other one is asked or changed
const NO_FOLDER = /\/scratch-workspaces\//
let usual: string[] | undefined

// Mods the person uninstalled, with their parts, to install again. `leaving` is the one a page asks about.
type Removed = { mod: Mod; ids: { id: string; isEverywhere: boolean }[] }
let removed: Removed[] = []
let leaving: { name: string; isAll: boolean; isBusy?: boolean; isGone?: boolean; problem?: string } | undefined

// What is known about newer versions, by id, and which mods are being checked or updated right now.
let news = new Map<string, News>()
const checking = new Set<string>()
const updating = new Set<string>()
const HOUR_MS = 3_600_000
const SOON_MS = 300_000 // GitHub itself gives the same answer that long
const PAUSE_MS = 60_000 // between two checks of one mod by hand
let isCounting = false

let queue: Promise<unknown> = Promise.resolve()
// One after the other, apart from the switching itself, which takes a second and always goes by the last choice.
let writing: Promise<unknown> = Promise.resolve()
const choose = ($: EngineInterface, change: (choice: Choice) => Partial<Choice>) => {
  const key = `mods:${project}`
  return (writing = writing
    .then(async () => {
      const choice = ((await $.store.get(key)) ?? { mods: {}, version: 0, folders: {} }) as Choice
      await $.store.set(key, { ...choice, ...change(choice) })
    })
    .catch(() => undefined))
}
const enqueue = (work: () => Promise<unknown>) => (queue = queue.then(work).catch(() => undefined))

type Row = { name: string; scope: string; state: string }
const rowsOf = async ($: EngineInterface): Promise<Row[]> => ((await $.state.get({ plugin: 'engine', key: 'plugins' })).value ?? []).filter(one => one.scope !== 'builtin')
// Claude's own copy of a mod, unless this session has it from a folder.
const realOf = (rows: Row[], name: string) => (rows.some(row => row.name === name && row.scope === 'session') ? undefined : found.find(one => one.name === name))
const isLoaded = (rows: Row[], name: string) => rows.some(row => row.name === name && row.state !== 'disabled')
const isAwake = (rows: Row[], name: string) => isLoaded(rows, name) && !asleep.has(name)

// Compares what was asked for with what is loaded, and tells the mods which of them are to rest.
let telling: Promise<unknown> = Promise.resolve() // what mods say to Claude at the start of a chat, for those that came or went later
const settle = async ($: EngineInterface) => {
  const rows = await rowsOf($)
  for (const [name, one] of wanted) {
    if (isAwake(rows, name) === one.isOn) {
      wanted.delete(name)
      $.ui.invalidate('ui.render')
      const real = realOf(rows, name)
      if (real && !canRest(name)) telling = telling.then(() => tellStart($, real.id, labelOf(name), one.isOn, root)).catch(error => $.ui.log(String(error), { to: 'debug' }))
    } else if (!one.isTold && (await $.clock.now()) - one.at > LATE_MS) {
      one.isTold = true
      $.ui.toast(`${labelOf(name)} turns ${one.isOn ? 'on' : 'off'} when Claude is done, or when you open this session again.`)
    }
  }
  const next = [...new Set([...resting.filter(name => !realOf(rows, name)), ...[...asleep.keys()].filter(name => !wanted.get(name)?.isOn), ...[...wanted].flatMap(([name, { isOn }]) => (isOn ? [] : [name]))])]
  if (next.join() !== (await read($, off)).join()) await update($, off, () => next)
}

// The ids of a mod and its parts, as far as Claude can update them.
const idsOf = (rows: Row[], name: string) => [...(name === SELF && ownId.includes('@') ? [ownId] : []), ...partsOf(rows, name).map(({ id }) => id)]
const readNews = async ($: EngineInterface) => {
  news = await newsOf($, [...(ownId.includes('@') ? [ownId] : []), ...found.map(({ id }) => id)]).catch(() => news)
}
// Asks GitHub about those whose last answer is older than `age`.
const lookUp = async ($: EngineInterface, ids: string[], age: number) => {
  const now = await $.clock.now()
  const due = ids.filter(id => {
    const one = news.get(id)
    return one && !one.isFolder && !checking.has(id) && Math.abs(now - (one.at ?? -HOUR_MS)) >= age
  })
  if (due.length === 0) return
  for (const id of due) checking.add(id)
  $.ui.invalidate('ui.render')
  await Promise.all(due.map(id => check($, id).catch(() => undefined).then(() => checking.delete(id))))
  await readNews($)
  $.ui.invalidate('ui.render')
}
// One mod with its parts. The others stay as they are, also those from the same place.
const upgrade = async ($: EngineInterface, name: string) => {
  if (updating.has(name)) return
  updating.add(name)
  note = undefined
  $.ui.invalidate('ui.render')
  const ids = idsOf(await rowsOf($), name).filter(id => hasUpdate(news.get(id)))
  await enqueue(async () => {
    try {
      for (const id of ids) await updateMod($, id, root)
    } catch (error) {
      $.ui.log(String(error), { to: 'debug' })
    }
    await load($)
    if (ids.some(id => hasUpdate(news.get(id)))) note = { of: `update-${name}`, text: 'This could not be updated. The version you have stays.', isError: true }
  })
  updating.delete(name)
  $.ui.invalidate('ui.render')
}

const find = async ($: EngineInterface) => {
  const all = await findMods($, SELF, root).catch(() => undefined) // half written while another window changes it
  if (!all) return
  removed = ((await $.store.get('removed')) ?? []) as Removed[]
  // One that was installed again in another way is back.
  const back: Removed[] = []
  for (const one of removed) for (const { id } of one.ids) if (await isSetOn($, id, root)) back.push(one)
  if (back.length > 0) await $.store.set('removed', (removed = removed.filter(one => !back.includes(one))))
  const gone = removed.flatMap(({ ids }) => ids.map(({ id }) => id))
  found = all.filter(({ id }) => !gone.includes(id))
  for (const { name, folder } of found) folders.set(name, folder)
  cardFrom.clear() // a mod read from a folder on this computer is in the same one after an update
  await readCards($)
  spell()
}

// Switches a mod that rests while it is loaded only in the settings. Else the app has to load it, which it does in all open
// sessions once its list changes; `brought` says when that was.
const isLight = (rows: Row[], name: string, isOn: boolean) => canRest(name) && (!isOn || isLoaded(rows, name))
// One that can rest and was used once is on for all projects from then on, which here means only that each new chat has it at hand
// and at rest: the app would take up to a minute to load it once it is picked. What was chosen says whether it is on, and Claude's own
// lists stay as they are, unless they keep it from being loaded.
const isOnHere = async ($: EngineInterface, { id }: Found, choice: Choice | undefined, isIn: boolean) => {
  if (!preloaded.includes(id)) return isSetOn($, id, root)
  const said = await setHere($, id, root)
  return (isIn || said !== false) && (choice?.mods[id] ?? said ?? false)
}
const preload = async ($: EngineInterface) => {
  if (wanted.size > 0 || question) return
  const rows = await rowsOf($)
  for (const { id, name, isEverywhere } of found) {
    if (!canRest(name) || isGlobal(name) || isEverywhere || preloaded.includes(id) || !realOf(rows, name) || !isAwake(rows, name)) continue
    await $.store.set('preloaded', (preloaded = [...preloaded, id]))
    await installEverywhere($, id, root).catch(async error => {
      $.ui.log(String(error), { to: 'debug' })
      await $.store.set('preloaded', (preloaded = preloaded.filter(one => one !== id)))
    })
  }
}
// A mod from elsewhere that was just installed for all projects is turned off again, so that each project has only what was picked there.
const meet = async ($: EngineInterface) => {
  const known = (await $.store.get('met')) as string[] | undefined
  const fresh = found.filter(({ id }) => !known?.includes(id))
  met = [...(known ?? []), ...fresh.map(({ id }) => id)]
  if (fresh.length === 0) return
  await $.store.set('met', met)
  spell()
  if (!known) return // these were there before the toolbar looked
  for (const { id, name, isOnEverywhere } of fresh) {
    if (isOurs(name) || !isOnEverywhere) continue
    wanted.set(name, { isOn: false, at: await $.clock.now() })
    await settle($)
    $.ui.invalidate('ui.render')
    await switchEverywhere($, id, false, root).then(
      () => $.ui.toast(`${labelOf(name)} is new and starts off. Turn it on with its icon.`),
      error => {
        $.ui.log(String(error), { to: 'debug' })
        wanted.delete(name)
      },
    )
  }
}
const broughtAt = async ($: EngineInterface, id: string) => ((await $.store.get(`brought:${id}`)) as number | undefined) ?? -LATE_MS
const PASSING_MS = 10_000
const turn = async ($: EngineInterface, one: Found, isOn: boolean, isFull = false) => {
  const light = !isFull && isLight(await rowsOf($), one.name, isOn)
  if (canRest(one.name) && !light) await $.store.set(`brought:${one.id}`, await $.clock.now())
  await (isGlobal(one.name) ? switchEverywhere($, one.id, isOn, root, light) : switchMod($, one, isOn, root, light))
}
// One that another session turned on, where it only had to wake up: this session does not have it yet.
const bring = async ($: EngineInterface, one: Found) => {
  const ask = wanted.get(one.name)
  if (!ask?.isOn || ask.isBrought || (await $.clock.now()) - (await broughtAt($, one.id)) < LATE_MS) return
  ask.isBrought = true
  await turn($, one, true).catch(error => $.ui.log(String(error), { to: 'debug' }))
}

// Has the app unload those that have slept long enough, in all open sessions. The first session to get there does it.
const unload = async ($: EngineInterface) => {
  if (question) return
  const now = await $.clock.now()
  for (const one of found) {
    const since = asleep.get(one.name)
    if (since === undefined || preloaded.includes(one.id) || now - since < SLEEP_MS || wanted.has(one.name) || now - (await broughtAt($, one.id)) < LATE_MS) continue
    asleep.set(one.name, now) // the next try, should it fail
    await turn($, one, false, true).catch(error => $.ui.log(String(error), { to: 'debug' }))
  }
}

const load = async ($: EngineInterface) => {
  const earlier = await read($, kept)
  for (const name of earlier) seen.add(name)
  if (seen.size > earlier.length) await update($, kept, () => [...seen])
  root = await $.session.root()
  // The repository's root, so a worktree shares its project's switches.
  const repo = await $.session.repo().catch(() => null)
  project = normalize(repo?.root ?? root)
  projectName = (repo?.root ?? root).split(/[\\/]/).filter(Boolean).at(-1) ?? project
  met = ((await $.store.get('met')) as string[] | undefined) ?? met
  preloaded = ((await $.store.get('preloaded')) ?? []) as string[]
  await find($)
  const rows = await rowsOf($)
  // One that is on here and not loaded, as when the app was still unloading it, is on its way.
  const choice = (await $.store.get(`mods:${project}`)) as Choice | undefined
  const now = await $.clock.now()
  const off = new Map<string, number>()
  for (const one of found) {
    const { id, name } = one
    const isIn = isLoaded(rows, name)
    if (!realOf(rows, name) || !(canRest(name) || (choice?.mods[id] && !isIn))) continue
    const isOn = waking.has(name) || (await isOnHere($, one, choice, isIn))
    if (!isOn && wanted.get(name)?.isSeen) wanted.delete(name) // turned off again where it was turned on
    // Unloading a mod turns it on for a moment, which another session is not to take for the person's word.
    const isPassing = isOn && canRest(name) && !wanted.has(name) && now - (await broughtAt($, id)) < PASSING_MS
    if (isIn && (!isOn || (isPassing && asleep.has(name)))) off.set(name, asleep.get(name) ?? now)
    if (isIn || !isOn || isPassing || !(choice?.mods[id] || isDrawn)) continue
    if (!wanted.has(name)) wanted.set(name, { isOn: true, at: now, isSeen: true })
    if (canRest(name) && isDrawn) await bring($, one)
  }
  asleep = off
  resting = ((await $.store.get(`off:${project}`)) ?? []) as string[]
  usual = (await $.store.get('usual')) as string[] | undefined
  ownId = await idOf($, SELF).catch(() => ownId)
  await readNews($)
  const state = JSON.stringify([found, rows, [...news], [...cards], [...asleep.keys()], [...wanted.keys()], isHeld])
  if (state !== last) $.ui.invalidate('ui.render')
  last = state
  await settle($)
}
// Where a mod's settings are kept, by its name with the place it was installed from, and where it says what they are.
const settingsOf = async ($: EngineInterface, name: string) => {
  const real = realOf(await rowsOf($), name)
  return readSettings($, name === SELF ? ownId : (real?.id ?? name), name === SELF ? $.plugin.root : (folders.get(name) ?? ''))
}

// Brings this folder to what the person chose for the project.
const follow = async ($: EngineInterface, ids: string[]) => {
  await find($)
  for (const one of found.filter(({ id, name }) => ids.includes(id) && !isGlobal(name))) {
    const choice = (await $.store.get(`mods:${project}`)) as Choice
    const isOn = choice.mods[one.id]
    const said = await setHere($, one.id, root)
    const isSet = preloaded.includes(one.id) ? isOn && (isLoaded(await rowsOf($), one.name) ? said !== false : said === true) : await isSetOn($, one.id, root)
    if (isOn === undefined || isSet === isOn) continue
    if (wanted.get(one.name)?.isOn !== isOn) wanted.set(one.name, { isOn, at: await $.clock.now() })
    await settle($)
    $.ui.invalidate('ui.render')
    try {
      await turn($, one, isOn)
    } catch (error) {
      $.ui.log(String(error), { to: 'debug' })
      $.ui.toast(`${labelOf(one.name)} could not be turned ${isOn ? 'on' : 'off'}.`)
      wanted.delete(one.name)
      await choose($, ({ mods: { [one.id]: _, ...mods } }) => ({ mods }))
    }
  }
  isSwitching = false
  waking.clear()
  await load($)
  stir()
}

// A folder of the project that has not followed yet: a new worktree, or one where another window made the choice.
const catchUp = async ($: EngineInterface) => {
  const choice = (await $.store.get(`mods:${project}`)) as Choice | undefined
  const folder = normalize(root)
  if (!choice) return decide($)
  if (question) {
    question = undefined // answered in another window
    isSwitching = choice.folders[folder] !== choice.version
    $.ui.invalidate('ui.render')
  }
  if (choice.folders[folder] === choice.version) return
  await choose($, ({ version, folders }) => ({ folders: { ...folders, [folder]: version } }))
  await follow($, Object.keys(choice.mods))
}

// A new project: asks which mods it is to have, or goes by the settings, where what its own files say counts first.
const decide = async ($: EngineInterface) => {
  if (!isDrawn) return
  const names = await modsOf($)
  const rows = await rowsOf($)
  const picks = new Map<string, boolean>()
  for (const name of names) {
    const real = partsOf(rows, name)
    if (real.length === 0 || isGlobal(name)) continue
    const said = await setHere($, real[0]!.id, root)
    picks.set(name, said ?? (isUsual(name) && (newProjects !== 'Start with none' || NO_FOLDER.test(`${project}/`))))
  }
  if (picks.size === 0 || (await $.store.get(`mods:${project}`))) return
  if (newProjects !== 'Ask me') return follow($, await apply($, picks))
  if (question?.project === project && [...question.picks.keys()].join() === [...picks.keys()].join()) return
  question = { project, picks }
  $.ui.invalidate('ui.render')
}
const answer = async ($: EngineInterface, picks: Map<string, boolean>, isKept: boolean) => {
  const wasHeld = isHeld
  isSwitching = isAnswering = true
  try {
    await accept($, picks, isKept)
    if (wasHeld) await sendAgain($, 'Chose the mods for this project')
  } finally {
    isSwitching = isAnswering = false
  }
}
const accept = async ($: EngineInterface, picks: Map<string, boolean>, isKept: boolean) => {
  // The first answer is what the next project starts with, until the settings say otherwise.
  if (isKept && !usual) await setUsual($, [...picks].flatMap(([name, isOn]) => (isOn ? [name] : [])))
  const ids = await apply($, picks)
  await enqueue(() => follow($, ids))
}

// Claude's first answer in a new project waits until its mods are chosen, and says so in the chat. The app loads no mod while Claude is
// at work: where some have to load or go, this round ends without asking Claude, and a message of this mod's starts the next.
const WAITS = '## ⏳ Waiting for your mod selection\n\n**Pick your mods above the message box**, then click **Use these** or **None**. Claude continues right after.'
const SHOWN_MS = 5000 // a chat that nobody looks at, and so shows no question, goes on after this
const CHOOSE_MS = 600_000
const THERE_MS = 30_000
let isFirst = true
let isAsked = false // by the person, and Claude has not begun
let isHeld = false
let isSwitching = false
let isAnswering = false
// A hook may wait only for seconds by itself, but as long as it wants for a program: this one writes a line each second.
const seconds = ($: EngineInterface) => $.process.spawn({ argv: ['ping', /^[a-z]:/i.test($.plugin.root) ? '-n' : '-c', '700', '127.0.0.1'] })
let stirred: (() => void)[] = []
const stir = () => stirred.splice(0).forEach(done => done()) // something was chosen or loaded: whoever waits looks at once
const until = async ($: EngineInterface, signal: AbortSignal, ms: number, isSo: () => boolean) => {
  const start = await $.clock.now()
  const lines = seconds($)[Symbol.asyncIterator]()
  try {
    let line = lines.next()
    while (!isSo()) {
      if (signal.aborted || (await $.clock.now()) - start > ms) return false
      const read = await Promise.race([line, new Promise<undefined>(done => stirred.push(() => done(undefined)))])
      if (read?.done) return isSo()
      if (read) line = lines.next()
    }
    return true
  } finally {
    void lines.return?.()
  }
}
const changes = () => {
  const of = (isOn: boolean) => [...wanted].filter(([, one]) => one.isOn === isOn).map(([name]) => labelOf(name)).join(', ')
  return { added: of(true), gone: of(false) }
}
const sendAgain = async ($: EngineInterface, consent?: string) => {
  const start = await $.clock.now()
  for await (const _ of seconds($)) {
    const late = (await $.clock.now()) - start
    if (wanted.size > 0) await enqueue(() => load($))
    if ((await read($, waiting)) === null ? !isHeld : wanted.size === 0 || late > THERE_MS) break
  }
  const text = await read($, waiting)
  if (text === null) return
  await telling
  await update($, waiting, () => null)
  const sent = await $.prompt.submit({ text, ...(consent && { consent }) }).catch(error => ({ drop: String(error) }))
  if (!sent.drop) return
  $.ui.log(sent.drop, { to: 'debug' })
  const { isFilled } = await $.prompt.fill({ text })
  $.ui.toast(isFilled ? 'Your mods are ready. Press Enter so that Claude goes on.' : 'Your mods are ready. Please send your message again.')
}
// Until the person says which ones: those installed for all projects.
const isUsual = (name: string) => usual?.includes(name) ?? found.some(one => ownerOf(one.name) === name && one.isOnEverywhere && !preloaded.includes(one.id))
const setUsual = async ($: EngineInterface, names: string[]) => {
  usual = names
  await $.store.set('usual', names)
  $.ui.invalidate('ui.render')
}

const tick = async ($: EngineInterface) => {
  await load($)
  if (isDrawn) {
    void lookUp($, [...news.keys()], HOUR_MS)
    await meet($)
    await unload($)
    await preload($)
  }
  await catchUp($)
}

// All mods, in an order that stays when one is switched, with their parts left out.
const modsOf = async ($: EngineInterface): Promise<string[]> => {
  const rows = await rowsOf($)
  const names = found.map(({ name }) => name)
  for (const { name, folder } of found) folders.set(name, folder)
  folders.set(SELF, $.plugin.root)
  const gone = removed.flatMap(({ ids }) => ids.map(({ id }) => id.slice(0, id.lastIndexOf('@'))))
  for (const { name, state, scope } of rows) {
    if (name === SELF || state !== 'enabled' || (scope !== 'session' && gone.includes(name)) || (names.includes(name) && realOf(rows, name))) continue
    folders.set(name, `${$.plugin.root}/../${name}`)
    if (!names.includes(name) && (seen.has(name) || (await isMod($, folders.get(name)!)))) names.push(name)
  }
  await readCards($)
  return [...new Set(names.map(ownerOf))].filter(name => name !== SELF && names.includes(name))
}
const stateOf = (rows: Row[], name: string) => {
  const ask = wanted.get(name)
  const isOn = ask?.isOn ?? (isAwake(rows, name) && !(resting.includes(name) && !realOf(rows, name)))
  return { isOn, isBusy: [...wanted.keys()].some(one => ownerOf(one) === name) }
}

// How the mods are shown, their own pictures as long as there is room for them.
const modsFor = (names: string[], stateIn: (name: string) => { isOn: boolean; isBusy?: boolean }): Mod[] => {
  let left = DRAWN_MAX - EACH * names.length
  return names.map(name => {
    const { path, icon } = cards.get(name) ?? {}
    const isPicture = typeof path === 'string' && PATH.test(path) && (left -= path.length) >= 0
    return { name, label: labelOf(name), icon: icon ?? spelled.get(name) ?? labelOf(name)[0]!, ...(isPicture && { path }), ...stateIn(name) }
  })
}

// A mod with its parts, of those Claude can turn on and off for real.
const partsOf = (rows: Row[], name: string) => found.filter(one => ownerOf(one.name) === name && realOf(rows, one.name))

// Turns mods on and off in this project, all in one go.
const apply = async ($: EngineInterface, picks: Map<string, boolean>, now?: number) => {
  const at = now ?? (await $.clock.now())
  const rows = await rowsOf($)
  const real = [...picks].flatMap(([name, isOn]) => partsOf(rows, name).map(one => ({ ...one, isOn })))
  // Shown at once, and one that goes off rests from now on.
  for (const { name, isOn } of real) wanted.set(name, { isOn, at })
  await choose($, ({ mods, version, folders }) => ({
    mods: { ...mods, ...Object.fromEntries(real.map(({ id, isOn }) => [id, isOn])) },
    version: version + 1,
    folders: { ...folders, [normalize(root)]: version + 1 },
  }))
  question = undefined
  // One that only rests is there at once, before Claude's settings say so.
  for (const { name, isOn } of real) {
    if (isOn && isLight(rows, name, true)) waking.add(name), asleep.delete(name)
    else waking.delete(name)
  }
  await settle($)
  stir()
  $.ui.invalidate('ui.render')
  return real.map(({ id }) => id)
}

const flip = async ($: EngineInterface, name: string) => {
  const now = await $.clock.now()
  const rows = await rowsOf($)
  const isOn = !stateOf(rows, name).isOn
  if (partsOf(rows, name).length === 0) {
    resting = isOn ? resting.filter(one => one !== name) : [...resting, name]
    await $.store.set(`off:${project}`, resting)
    return settle($)
  }
  if (isGlobal(name)) return flipAll($, name, isOn, now)
  const ids = await apply($, new Map([[name, isOn]]), now)
  await enqueue(() => follow($, ids))
}

// One that is switched for all projects. Other open sessions follow as the app loads or unloads it there.
const wishes = new Map<string, boolean>()
const flipAll = async ($: EngineInterface, name: string, isOn: boolean, at: number) => {
  const parts = partsOf(await rowsOf($), name)
  wishes.set(name, isOn)
  for (const one of parts) wanted.set(one.name, { isOn, at })
  await settle($)
  $.ui.invalidate('ui.render')
  await enqueue(async () => {
    if (wishes.get(name) !== isOn) return // pressed again since
    try {
      for (const one of parts) await turn($, one, isOn)
    } catch (error) {
      $.ui.log(String(error), { to: 'debug' })
      $.ui.toast(`${labelOf(name)} could not be turned ${isOn ? 'on' : 'off'}.`)
      for (const one of parts) wanted.delete(one.name)
    }
    await load($)
  })
}

// The gear: shows the settings, or what the panel showed before.
const toggleSettings = async ($: EngineInterface) => {
  await checkPanel($)
  const { now, pick, isShown } = await look($)
  if (now?.name === SELF && isShown) return go($, pick.from ?? null)
  if (now?.name !== SELF) await startSettings($)
  await go($, SELF)
}
// The way back to the panel after its X, to what it showed, and away with it again.
const togglePanel = async ($: EngineInterface) => {
  await checkPanel($)
  const { now, pick, isShown, tabs, settings } = await look($)
  if (now && isShown) return go($, null)
  const last = [...tabs, settings].find(one => one?.name === (now?.name ?? pick.from)) ?? tabs[0]
  if (last && !(await open($, last.name))) $.ui.toast('The panel found no room beside the chat')
}
const startSettings = async ($: EngineInterface) => {
  await update($, page, () => null)
  void lookUp($, [...news.keys()], SOON_MS)
}

// Takes a mod out of all projects, with its parts. What it saved stays unless `leaving.isAll`; its own files always stay.
const leave = async ($: EngineInterface, mod: Mod) => {
  const one = leaving!
  if (one.isBusy) return
  one.isBusy = true
  $.ui.invalidate('ui.render')
  const isSelf = mod.name === SELF
  const parts = isSelf ? [{ id: ownId, name: SELF, isEverywhere: true }, ...found.filter(({ name }) => ownerOf(name) === SELF)] : partsOf(await rowsOf($), mod.name)
  await enqueue(async () => {
    try {
      for (const { id } of parts) await uninstall($, id, root)
      // No project keeps it on its list, so none brings it back by itself.
      for (const key of await $.store.keys()) {
        const choice = key.startsWith('mods:') && ((await $.store.get(key)) as Choice)
        if (choice && parts.some(({ id }) => id in choice.mods)) await $.store.set(key, { ...choice, mods: Object.fromEntries(Object.entries(choice.mods).filter(([id]) => !parts.some(part => part.id === id))) })
      }
      if (!isSelf) {
        const now = await $.clock.now()
        for (const { name } of parts) wanted.set(name, { isOn: false, at: now }) // so it rests until the app has unloaded it
        await $.store.set('removed', [...removed, { mod, ids: parts.map(({ id, isEverywhere }) => ({ id, isEverywhere: isEverywhere && !preloaded.includes(id) })) }])
        await $.store.set('preloaded', (preloaded = preloaded.filter(one => !parts.some(({ id }) => id === one))))
      }
    } catch (error) {
      $.ui.log(String(error), { to: 'debug' })
      one.problem = `${mod.label} could not be uninstalled.`
    }
    if (one.isAll && !one.problem) {
      try {
        for (const { id } of parts) {
          await forget($, id)
          await forgetSettings($, id)
        }
      } catch (error) {
        $.ui.log(String(error), { to: 'debug' })
        $.ui.toast(`${mod.label} is uninstalled, but not everything it saved could be deleted.`)
      }
    }
    one.isBusy = false
    if (!one.problem && isSelf) one.isGone = true
    else await load($)
  })
  if (!one.problem && !isSelf && leaving === one) await goTo($, null)
  $.ui.invalidate('ui.render')
}
const bringBack = async ($: EngineInterface, { mod, ids }: Removed) => {
  note = undefined
  await enqueue(async () => {
    try {
      for (const { id, isEverywhere } of ids) if (isEverywhere) await installEverywhere($, id, root)
      const now = await $.clock.now()
      for (const { id, isEverywhere } of ids) {
        if (!isEverywhere) continue
        wanted.set(id.slice(0, id.lastIndexOf('@')), { isOn: true, at: now })
        await $.store.set(`brought:${id}`, now)
      }
      await $.store.set('removed', removed.filter(one => one.mod.name !== mod.name))
    } catch (error) {
      $.ui.log(String(error), { to: 'debug' })
      note = { of: `back-${mod.name}`, text: 'This could not be installed.', isError: true }
    }
    await load($)
  })
  $.ui.invalidate('ui.render')
}

const goTo = async ($: EngineInterface, name: string | null) => {
  note = undefined
  leaving = undefined
  await update($, page, () => name)
}

// Lets a mod show what its settings look like, with the ones on the page: it starts anew with them only a while later.
const tryOut = ($: EngineInterface, { id, values }: Settings) => {
  const name = id.split('@')[0]!
  if (cards.get(name)?.test) return $.state.set({ plugin: 'mod-dock', key: 'tested' }, { name, values })
}
const moved = new Map<string, (value: Value) => unknown>() // what a slider or a field for keys does, by its key

const set = async ($: EngineInterface, settings: Settings, key: string, value: Value) => {
  const { id, values } = settings
  note = undefined
  if (values[key] !== value) {
    const problem = await saveSetting($, id, key, value).then(() => undefined, () => 'This could not be saved.')
    if (problem) note = { of: key, text: problem, isError: true }
    else await tryOut($, { ...settings, values: { ...values, [key]: value } })
  }
  $.ui.invalidate('ui.render')
}

// A key one types with is the person's to choose, but it is good to know what it means.
const setKeys = async ($: EngineInterface, settings: Settings, key: string, value: Value) => {
  await set($, settings, key, value)
  if (note || !/^(Shift\+)?([A-Z0-9]|Space|Up|Down|Left|Right|Home|End|Delete)$/.test(String(value))) return
  note = { of: key, text: `${String(value).replace('+', ' + ')} now works only for this, so you cannot type with it anywhere.`, isError: false }
  $.ui.invalidate('ui.render')
}

const setTyped = async ($: EngineInterface, settings: Settings, key: string, field: Field, typed: string) => {
  const parsed = parse(field, typed)
  if ('problem' in parsed) {
    note = { of: key, text: parsed.problem, isError: true }
    return $.ui.invalidate('ui.render')
  }
  await set($, settings, key, parsed.value)
  if (note) return
  note = { of: key, text: 'Saved', isError: false }
  $.ui.invalidate('ui.render')
}

// The same as with the buttons, but for uninstalling, which asks first.
const runMods = async ($: EngineInterface, typed: string): Promise<string> => {
  const names = await modsOf($)
  const find = (asked: string, all = names) => all.find(one => one === asked || labelOf(one).toLowerCase() === asked)
  const example = labelOf(names[0] ?? SELF).toLowerCase()
  const help = `Commands
/mods ${example}: turns this mod on or off
/mods open: opens the panel beside the chat (or close)
/mods settings: opens all settings
/mods settings ${example}: opens the settings of this mod
/mods updates: looks for updates`
  const list = async () => {
    const rows = await rowsOf($)
    return names.map(one => `${labelOf(one)}: ${wordOf(stateOf(rows, one))}`).join('\n') || 'There are no mods yet.'
  }
  if (typed === '') return `${await list()}\n\n${help}`
  const [, asked, wish] = /^(.*?)(?: (on|off))?$/.exec(typed)!
  const name = find(typed) ?? find(asked!)
  if (name) {
    const isWished = find(typed) || !wish || stateOf(await rowsOf($), name).isOn !== (wish === 'on')
    if (isWished) await flip($, name)
    return list()
  }
  const NO_ROOM = 'There is no room beside the chat. Make the window wider and try again.'
  if (typed === 'open' || typed === 'close') {
    await checkPanel($)
    const { now, isShown } = await look($)
    const isOpen = now !== undefined && isShown
    if (isOpen !== (typed === 'open')) await togglePanel($)
    if (typed === 'close') return 'The panel is closed. To open it again, type:\n/mods open'
    const after = await look($)
    return after.now && after.isPlaced ? 'The panel is open beside the chat.' : after.now ? NO_ROOM : 'No mod has a tab in the panel right now.'
  }
  const [first, ...rest] = typed.split(' ')
  if (first === 'settings') {
    const one = rest.length > 0 ? find(rest.join(' '), [SELF, ...names]) : undefined
    if (rest.length > 0 && !one) return `There is no mod "${rest.join(' ')}".\n\n${await list()}`
    await checkPanel($)
    const { now, isShown } = await look($)
    await startSettings($)
    if (one) await update($, page, () => one)
    const isOpen = (now?.name === SELF && isShown) || (await open($, SELF))
    return isOpen ? `The settings${one ? ` of ${labelOf(one)}` : ''} are open beside the chat.` : NO_ROOM
  }
  if (typed === 'updates' || typed === 'update') {
    await readNews($)
    await lookUp($, [...news.keys()], PAUSE_MS)
    const rows = await rowsOf($)
    return [SELF, ...names]
      .map(one => {
        const all = idsOf(rows, one).map(id => news.get(id))
        const known = all.find(hasUpdate) ?? all.find(Boolean)
        const word = !known || known.isFolder ? 'your own version, not looked up' : hasUpdate(known) ? `version ${known.newest} is available, you have ${known.version}. To get it, type /mods settings ${labelOf(one).toLowerCase()}` : known.newest ? 'up to date' : 'could not be checked'
        return `${labelOf(one)}: ${word}`
      })
      .join('\n')
  }
  return `There is no mod or command "${typed}".\n\n${await list()}\n\n${help}`
}

// From the mod's settings, once it starts.
let size = SIZES[1]!
let hasNames = true

const hear = async ($: EngineInterface, e: any, next: any) => {
  const move = moved.get(e.element)
  if (!move || (typeof e.data !== 'number' && typeof e.data !== 'string')) return next(e)
  await move(e.data)
  return {}
}

const drawRow = async ($: EngineInterface, e: any, next: any) => {
  const names = await modsOf($)
  if (e.surface !== 'desktop' || e.props.hasSurvey || names.length === 0) return next(e)
  if (!isDrawn) {
    isDrawn = true
    void enqueue(() => tick($))
  }
  const { pixels } = size
  await read($, off) // so a switch redraws the row
  const rows = await rowsOf($)
  const mods = modsFor(names, name => stateOf(rows, name))
  const { Box, Button, Svg, Text } = tableOf(e) ?? $.ui.resolve(e)
  const buttonOf = (mod: Mod) => ({
    key: `mod-${mod.name}`,
    name: `${mod.label}: ${wordOf(mod)}${isGlobal(mod.name) ? ', in all projects' : ''}`,
    picture: tile(mod),
    width: pixels,
    press: () => void flip($, mod.name), // the app takes no other press of it until this is through
  })
  const own = mods.filter(mod => !isGlobal(mod.name)).map(buttonOf)
  const globals = mods.filter(mod => isGlobal(mod.name)).map(buttonOf)
  const isNew = [SELF, ...names].some(name => idsOf(rows, name).some(id => hasUpdate(news.get(id))))
  const view = await look($)
  const isOpen = view.now?.name === SELF && view.isShown
  const wheel = opener(GEAR, isOpen)
  const settings = {
    key: 'settings',
    name: isNew ? 'Settings: update available' : isOpen ? 'Close settings' : 'Settings',
    picture: isNew ? withDot(wheel) : wheel,
    width: pixels,
    press: (): unknown => toggleSettings($),
  }
  const hasPanel = view.now !== undefined && view.isShown
  const panel = view.tabs.length > 0 && { key: 'panel', name: hasPanel ? 'Close panel' : 'Open panel', picture: opener(PANES, hasPanel), width: pixels, press: (): unknown => togglePanel($) }
  const drawn = ({ key, name, picture, width, press }: typeof settings) => (
    // The app's light under the pointer is wider than a button that holds a picture, so this cuts it to the button.
    <Box key={key} flexShrink={0} overflow="hidden" padding={0} borderStyle="single" borderColor={CLEAR} hover={{ backgroundColor: CLEAR, scope: key }}>
      <Button key={key} plain label={name} onPress={press}>
        <Svg source={picture} alt="" width={width} height={pixels} />
      </Button>
    </Box>
  )
  // In the narrowest column an app's font has. More icons than fit scroll sideways, all in one row, and then the names lie over their end.
  const icons = (mods.length * (pixels + 2 + GAP * COLUMN)) / COLUMN
  const beside = panel ? (pixels + 2 + GAP * COLUMN) / COLUMN : 0
  const room = e.props.bodyColumns - NAME - beside - (globals.length > 0 ? LINE + GAP + 2 * APART : 0)
  const isFull = icons > room
  const left = isFull ? [...own, ...globals] : own
  const right = isFull ? [] : globals
  // Its name, shown while the pointer is on it.
  const named = ({ key, name }: typeof settings, place: { left: number } | { right: number }) => (
    <Box key={`name-${key}`} position="absolute" top={-1} bottom={-1} {...place} alignItems="center" display="none" hover={{ display: 'flex', scope: key }}>
      {/* Two dark edges for a shadow. */}
      <Box flexShrink={0} padding={0.1} borderStyle="round" borderColor="rgba(0,0,0,0.08)" backgroundColor="rgba(0,0,0,0.12)">
        <Box borderStyle="round" borderColor="promptBorder" backgroundColor="userMessageBackgroundHover" paddingX={1.2} paddingY={0.7}>
          <Text>{name.replaceAll(' ', '\u00a0') /* so it stays on one line */}</Text>
        </Box>
      </Box>
    </Box>
  )
  const asked = question?.project === project ? question.picks : undefined
  if (asked) {
    const flipped = (name: string) => {
      asked.set(name, !asked.get(name))
      $.ui.invalidate('ui.render')
    }
    const everywhere = mods.filter(mod => isGlobal(mod.name) && mod.isOn).map(({ label }) => label)
    const picks = modsFor([...asked.keys()].filter(name => names.includes(name)), name => ({ isOn: asked.get(name) === true }))
    return (
      <Box flexDirection="column" rowGap={0.9} paddingBottom={0.3}>
        <Box flexDirection="row" alignItems="center" columnGap={GAP}>
          <Box flexDirection="column" flexGrow={1} flexShrink={1} gap={0}>
            <Text weight="medium" wrap="truncate-end">{NO_FOLDER.test(`${project}/`) ? 'New chat without a folder' : `New project: ${projectName}`}</Text>
            <Text dimColor size="footnote">{isHeld ? 'Which mods do you want here? Claude starts once you have chosen.' : 'Which mods do you want here? You can change it later with their icons.'}</Text>
          </Box>
          <Box width={0} height={1}>
            {hasNames && named(settings, { right: 0 })}
          </Box>
          {drawn(settings)}
        </Box>
        <Box flexDirection="row" flexWrap="wrap" alignItems="center" gap={0.7}>
          {picks.map(mod => (
            <Box key={`pick-box-${mod.name}`} flexShrink={0} overflow="hidden" padding={0} borderStyle="round" borderColor={EDGE} backgroundColor={FILL}>
              <Button key={`pick-${mod.name}`} plain label={`${mod.label}: ${wordOf(mod)}`} onPress={() => flipped(mod.name)}>
                <Box flexDirection="row" alignItems="center" columnGap={1.1} paddingX={0.6} paddingY={0.25}>
                  <Svg source={tile(mod, false)} alt="" width={22} height={22} />
                  <Text>{mod.label}</Text>
                  <Svg source={toggle(mod.isOn)} alt="" width={29} height={16} />
                </Box>
              </Button>
            </Box>
          ))}
          {/* At the end of the last line, or on one of their own. */}
          <Box flexDirection="row" flexGrow={1} flexShrink={0} justifyContent="flex-end" columnGap={1}>
            <Button key="none" label="None" onPress={() => answer($, new Map([...asked.keys()].map(name => [name, false])), false)} />
            <Button key="use" variant="primary" label="Use these" onPress={() => answer($, new Map(asked), true)} />
          </Box>
        </Box>
        {everywhere.length > 0 && (
          <Text dimColor size="footnote">{`Already on in all projects: ${everywhere.join(', ')}. To turn one off everywhere, click its icon in the toolbar later.`}</Text>
        )}
      </Box>
    )
  }
  return (
    <Box flexDirection="row" alignItems="center" columnGap={GAP} height={lineOf(pixels)}>
      <Box flexDirection="row" alignItems="center" columnGap={GAP} {...(isFull && { overflowX: 'scroll', width: Math.max(8, e.props.bodyColumns - 8 - beside) })}>
        {left.map(drawn)}
      </Box>
      <Box width={0} height={1}>
        {hasNames && left.map(one => named(one, isFull ? { right: 1 } : { left: 0 }))}
      </Box>
      <Box flexGrow={1} />
      <Box width={0} height={1}>
        {hasNames && [...right, panel, settings].map(one => one && named(one, { right: 0 }))}
      </Box>
      {right.map(drawn)}
      {right.length > 0 && <Box flexShrink={0} width={LINE} height={0.9} marginX={APART} backgroundColor={EDGE} />}
      {panel && drawn(panel)}
      {drawn(settings)}
    </Box>
  )
}

const drawPane = async ($: EngineInterface, e: any, next: any) => {
  const view = await look($)
  if (e.surface !== 'desktop' || view.now?.name !== SELF) return next(e)
  const { Box, Button, Client, Input, Select, Svg, Text } = tableOf(e) ?? $.ui.resolve(e)
  const names = [SELF, ...(await modsOf($))]
  const width = e.props.bodyColumns - GUTTER
  const at = await read($, page)
  // The app's light under the pointer is wider than the button, so this cuts it.
  const cut = (button: any, extra = {}) => (
    <Box flexShrink={0} overflow="hidden" padding={0} borderStyle="single" borderColor={CLEAR} {...extra}>
      {button}
    </Box>
  )

  // Rows in one box, with a line between them, and what they are above it.
  const boxed = (title: string | undefined, rows: any[]) =>
    rows.length > 0 && (
      <Box key={`group-${title}`} flexDirection="column" rowGap={0.8}>
        {title && <Text dimColor size="footnote">{title}</Text>}
        {/* The app puts its own space around a Select where there is no gap at all. */}
        <Box flexDirection="column" gap={0.01} padding={0} overflow="hidden" borderStyle="round" borderColor={EDGE} backgroundColor={FILL}>
          {rows.flatMap((row, index) => [index > 0 && <Box key={`line-${index}`} height={0.05} backgroundColor={EDGE} />, row])}
        </Box>
      </Box>
    )
  const paged = (head: any, content: any) => (
    <Box flexDirection="column" rowGap={1} paddingTop={view.tabs.length > 0 ? 0.8 : 0 /* the tabs stay where they are in the other mods */} paddingLeft={GUTTER}>
      {view.tabs.length > 0 && topRow($, e, view, width)}
      <Box flexDirection="column" rowGap={2}>
        {head}
        {content}
      </Box>
    </Box>
  )

  if (at === null || !names.includes(at)) {
    const loaded = await rowsOf($)
    const rows = await Promise.all(
      modsFor(names, () => ({ isOn: true })).map(async mod => {
        const { fields } = await settingsOf($, mod.name)
        return cut(
          <Button key={`open-${mod.name}`} plain label={`${mod.label} settings`} onPress={() => goTo($, mod.name)}>
            {/* Wider than there is room, and cut, so the light under the pointer reaches the edge. */}
            <Box flexDirection="row" alignItems="center" columnGap={1.6} width={width + 3} paddingX={1.4} paddingY={0.8}>
              <Svg source={tile(mod, false)} alt="" width={26} height={26} />
              <Box flexDirection="column" flexGrow={1} flexShrink={1} gap={0}>
                <Text>{mod.label}</Text>
                <Text dimColor size="footnote" wrap="truncate-end">
                  {isOurs(mod.name) ? contents(mod.name, fields) || 'No settings' : 'Made by someone else'}
                </Text>
              </Box>
              {idsOf(loaded, mod.name).some(id => hasUpdate(news.get(id))) && (
                <Box flexShrink={0} height={1} paddingX={1} paddingY={0} alignItems="center" borderStyle="round" borderColor={CLEAR} backgroundColor="rgba(91,156,240,0.18)">
                  <Text size="footnote" color={BLUE}>Update</Text>
                </Box>
              )}
              <Svg source={lines(NEXT)} alt="" width={16} height={16} />
            </Box>
          </Button>,
        )
      }),
    )
    return paged(
      <Text size="heading" weight="medium">Settings</Text>,
      [
        boxed(undefined, rows.slice(0, 1)),
        boxed('Mods', rows.slice(1)),
        boxed(
          'Uninstalled',
          removed.map(one => (
            <Box key={`gone-${one.mod.name}`} flexDirection="column" rowGap={0.6} paddingX={1.4} paddingY={0.8}>
              <Box flexDirection="row" alignItems="center" columnGap={1.6}>
                <Svg source={tile({ ...one.mod, isOn: false }, false)} alt="" width={26} height={26} />
                <Box flexGrow={1} flexShrink={1}>
                  <Text>{one.mod.label}</Text>
                </Box>
                <Button key={`back-${one.mod.name}`} label="Install again" onPress={() => bringBack($, one)} />
              </Box>
              {note?.of === `back-${one.mod.name}` && <Text size="footnote" color="error">{note.text}</Text>}
            </Box>
          )),
        ),
      ],
    )
  }

  const settings = await settingsOf($, at)
  const all = await rowsOf($)
  const { fields, hidden, values } = isOurs(at) ? settings : { ...settings, fields: [], hidden: [] }
  const { groups, loose } = grouped(at, fields)
  const isSlider = (key: string, { type, min, max }: Field) => type === 'number' && min !== undefined && max !== undefined && cards.get(at)?.sliders?.[key] !== undefined
  const keys = cards.get(at)?.keys
  const isKeys = (key: string, { type, options }: Field) => type === 'string' && !options?.length && Array.isArray(keys) && keys.includes(key)
  const control = (key: string, field: Field) => {
    const title = field.title ?? key
    const value = values[key]
    if (field.type === 'boolean') {
      return cut(
        <Button key={key} plain label={`${title}: ${value === true ? 'on' : 'off'}`} onPress={() => set($, settings, key, value !== true)}>
          <Svg source={toggle(value === true)} alt="" width={36} height={20} />
        </Button>,
      )
    }
    if (isSlider(key, field)) {
      const { min, max } = field as { min: number; max: number }
      const { step = 1, unit = '' } = cards.get(at)!.sliders![key]!
      moved.set(`slider-${key}`, to => set($, settings, key, to))
      return (
        <Box flexShrink={0}>
          <Client key={`slider-${key}`} module="./slider.tsx" width={24} height={1.2} props={{ value: Number(value ?? min), min, max, step, unit }} />
        </Box>
      )
    }
    if (isKeys(key, field)) {
      moved.set(`keys-${key}`, said => hearKeys($, at, String(said), keys => setKeys($, settings, key, keys)))
      return (
        <Box flexShrink={0}>
          <Client key={`keys-${key}`} module="./keys.tsx" width={20} height={1.5} props={{ value: String(value ?? ''), ...heldKeys() }} />
        </Box>
      )
    }
    return (
      <Box flexShrink={0}>
        <Select key={title} options={field.options!.map(value => ({ value }))} value={String(value)} onSelect={picked => set($, settings, key, picked)} />
      </Box>
    )
  }
  const row = ([key, field]: [string, Field]) => {
    const title = field.title ?? key
    const isTyped = field.type !== 'boolean' && !field.options?.length && !isSlider(key, field) && !isKeys(key, field)
    const said = note?.of === key && note
    return (
      <Box key={`row-${key}`} flexDirection="column" rowGap={0.6} paddingX={1.4} paddingY={1}>
        <Box flexDirection="row" alignItems="center" columnGap={1.6}>
          <Box flexDirection="column" flexGrow={1} flexShrink={1} gap={0}>
            <Text>{title}</Text>
            {field.description && (
              <Text dimColor size="footnote">
                {field.description}
              </Text>
            )}
          </Box>
          {!isTyped && control(key, field)}
        </Box>
        {isTyped && (
          <Input
            key={title}
            value={String(values[key] ?? '')}
            placeholder="Empty"
            submitLabel="Save"
            onInput={() => {
              if (note?.of !== key) return
              note = undefined
              $.ui.invalidate('ui.render')
            }}
            onSubmit={typed => setTyped($, settings, key, field, typed)}
          />
        )}
        {said && (
          <Text size="footnote" {...(said.isError ? { color: 'error' as const } : { dimColor: true })}>
            {said.text}
          </Text>
        )}
      </Box>
    )
  }
  // The mods a new project starts with.
  const starts = modsFor(names.slice(1).filter(name => partsOf(all, name).length > 0 && !isGlobal(name)), name => ({ isOn: isUsual(name) }))
  const usualRows = starts.map(mod => (
    <Box key={`usual-row-${mod.name}`} flexDirection="row" alignItems="center" columnGap={1.6} paddingX={1.4} paddingY={0.8}>
      <Svg source={tile(mod, false)} alt="" width={26} height={26} />
      <Box flexGrow={1} flexShrink={1}>
        <Text>{mod.label}</Text>
      </Box>
      {cut(
        <Button key={`usual-${mod.name}`} plain label={`${mod.label}: ${wordOf(mod)}`} onPress={() => setUsual($, starts.filter(one => (one.name === mod.name ? !one.isOn : one.isOn)).map(one => one.name))}>
          <Svg source={toggle(mod.isOn)} alt="" width={36} height={20} />
        </Button>,
      )}
    </Box>
  ))

  // Its version, and whether there is a newer one.
  const ids = idsOf(all, at)
  const newer = ids.find(id => hasUpdate(news.get(id)))
  const known = news.get(newer ?? ids.find(id => news.get(id)?.problem) ?? ids[0] ?? '')
  const version = known ? known.version : ids.length === 0 && all.some(one => one.name === at) ? await versionIn($, folders.get(at) ?? '') : undefined
  const now = await $.clock.now()
  const versionRow = () => {
    const isChecking = ids.some(id => checking.has(id))
    const said = note?.of === `update-${at}` && note
    const since = now - Math.max(...ids.map(id => news.get(id)?.at ?? -PAUSE_MS))
    const left = since >= 0 && since < PAUSE_MS ? Math.ceil((PAUSE_MS - since) / 1000) : 0
    const again = (label: string) => {
      if (!isChecking && left === 0) return <Button key="check" label={label} onPress={() => lookUp($, ids, PAUSE_MS)} />
      if (left > 0 && !isCounting) {
        isCounting = true
        void $.clock.sleep(1000).then(() => {
          isCounting = false
          $.ui.invalidate('ui.render')
        }, () => undefined) // the mod is being unloaded
      }
      // A button cannot be switched off, so this looks like one.
      return (
        <Box key="waits" borderStyle="single" borderColor={CLEAR} backgroundColor={FILL} paddingX={1.4} paddingY={0.275}>
          <Text dimColor>{isChecking ? 'Checking\u2026' : `Again in ${left} s`}</Text>
        </Box>
      )
    }
    const hours = Math.floor((now - (known?.at ?? now)) / 3_600_000)
    const when = hours < 1 ? 'just now' : hours === 1 ? '1 hour ago' : hours < 24 ? `${hours} hours ago` : 'more than a day ago'
    const [title, text, button] = !known || known.isFolder
      ? ['Your own version', `Version ${version ?? 'unknown'}, read from a folder on this computer`, undefined]
      : updating.has(at)
        ? ['Updating\u2026', 'In all your projects', undefined]
        : newer
          ? ['Update available', `Version ${known.newest}, you have ${version}`, <Button key="update" variant="primary" label="Update" onPress={() => upgrade($, at)} />]
          : known.problem
            ? ['Could not check for updates', known.problem, again('Try again')]
            : known.newest
              ? ['Up to date', `Version ${version}, checked ${when}`, again('Check again')]
              : [`Version ${version}`, 'Not checked for updates yet', again('Check now')]
    return (
      <Box key="version" flexDirection="column" rowGap={0.6} paddingX={1.4} paddingY={1}>
        <Box flexDirection="row" alignItems="center" columnGap={1.6}>
          <Box flexDirection="column" flexGrow={1} flexShrink={1} gap={0}>
            <Text>{title}</Text>
            <Text dimColor size="footnote">{text}</Text>
          </Box>
          {button && <Box flexShrink={0}>{button}</Box>}
        </Box>
        {said && <Text size="footnote" color="error">{said.text}</Text>}
      </Box>
    )
  }

  const { test } = cards.get(at) ?? {}
  const isRunning = stateOf(all, at).isOn && !stateOf(all, at).isBusy
  const testRow = (text: string) => (
    <Box key="test-row" flexDirection="row" alignItems="center" columnGap={1.6} paddingX={1.4} paddingY={1}>
      <Box flexDirection="column" flexGrow={1} flexShrink={1} gap={0}>
        <Text>Try it out</Text>
        <Text dimColor size="footnote">{isRunning ? text : 'Turn it on with its icon first.'}</Text>
      </Box>
      {isRunning && (
        <Box flexShrink={0}>
          <Button key="test" label="Test" onPress={() => tryOut($, settings)} />
        </Box>
      )}
    </Box>
  )

  // Taking it out of all projects, at the end of its page. One this session has from a folder is not Claude's to take out.
  const [self] = modsFor([at], () => ({ isOn: true }))
  const isReal = at === SELF ? ownId.includes('@') : partsOf(all, at).length > 0
  const asks = leaving?.name === at ? leaving : undefined
  const leaves = async () => {
    if (!isReal) return false
    const copies = await copiesOf($, settings.id).catch(() => [])
    if (copies.some(({ scope }) => scope !== 'user' && scope !== 'local'))
      return (
        <Text dimColor size="footnote">
          This mod was set up by a project or your organization, so it cannot be uninstalled here.
        </Text>
      )
    if (!asks)
      return (
        <Box flexDirection="row">
          <Button
            key="uninstall"
            label="Uninstall"
            onPress={() => {
              leaving = { name: at, isAll: false }
              $.ui.invalidate('ui.render')
            }}
          />
        </Box>
      )
    if (asks.isGone) return <Text dimColor>The toolbar is uninstalled and goes away in a few seconds.</Text>
    return boxed(undefined, [
      <Box key="leave" flexDirection="column" rowGap={0.6} paddingX={1.4} paddingY={1}>
        <Text weight="medium">Uninstall {self!.label}?</Text>
        <Text dimColor size="footnote">
          {at === SELF
            ? `The icons and this settings window go away in all your projects. Your other mods stay as they are. To get it back, ask Claude to install ${ownId}.`
            : `It is removed from all your projects${asks.isAll ? '' : ', and what it saved stays'}. You can install it again from the settings.`}
        </Text>
      </Box>,
      <Box key="leave-all" flexDirection="row" alignItems="center" columnGap={1.6} paddingX={1.4} paddingY={1}>
        <Box flexDirection="column" flexGrow={1} flexShrink={1} gap={0}>
          <Text>Also delete everything it saved</Text>
          <Text dimColor size="footnote">
            In all your projects, with its settings. This can't be undone.
          </Text>
        </Box>
        {cut(
          <Button
            key="all"
            plain
            label={`Also delete everything it saved: ${asks.isAll ? 'on' : 'off'}`}
            onPress={() => {
              if (asks.isBusy) return
              asks.isAll = !asks.isAll
              $.ui.invalidate('ui.render')
            }}
          >
            <Svg source={toggle(asks.isAll)} alt="" width={36} height={20} />
          </Button>,
        )}
      </Box>,
      <Box key="leave-now" flexDirection="column" rowGap={0.6} paddingX={1.4} paddingY={1}>
        <Box flexDirection="row" justifyContent="flex-end" columnGap={1}>
          {!asks.isBusy && <Button key="cancel" label="Cancel" onPress={() => goTo($, at)} />}
          <Button key="leave" variant="primary" label={asks.isBusy ? 'Uninstalling\u2026' : asks.isAll ? 'Uninstall and delete' : 'Uninstall'} onPress={() => leave($, self!)} />
        </Box>
        {asks.problem && <Text size="footnote" color="error">{asks.problem}</Text>}
      </Box>,
    ])
  }
  return paged(
    <Box flexDirection="row" alignItems="center" columnGap={0.8} marginLeft={-0.6}>
      {cut(
        <Button key="back" plain label="Back to all settings" onPress={() => goTo($, null)}>
          <Svg source={lines(BACK)} alt="" width={20} height={20} />
        </Button>,
      )}
      <Text size="heading" weight="medium">{labelOf(at)}</Text>
    </Box>,
    [
      (known || version) && boxed(undefined, [versionRow()]),
      test && isOurs(at) && boxed(undefined, [testRow(test)]),
      fields.length + hidden.length === 0 && <Text dimColor>{isOurs(at) ? 'This mod has no settings.' : 'This mod was made by someone else, so its own settings are not shown here.'}</Text>,
      boxed(undefined, loose.map(row)),
      ...groups.map(group => boxed(group.title, group.fields.map(row))),
      hidden.length > 0 && (
        <Text dimColor size="footnote">
          Not shown here: {hidden.join(', ')}
        </Text>
      ),
      at === SELF && boxed('Your usual mods in a new project', usualRows),
      await leaves(),
    ],
  )
}

// Once more for the game overlay: see overlay.ts.
const drawOver = async ($: EngineInterface, look: Look) => {
  for (const said of take($, look)) void hear($, said, none).catch(() => undefined)
  if (look.isOpen) await send($, look, { Pane: await drawPane($, eventOf('Pane', look, { 'slider.tsx': slider, 'keys.tsx': keyField }), none), AbovePrompt: await drawRow($, eventOf('AbovePrompt', look), none) })
}

export const register: Register = (on, options) => {
  size = SIZES.find(one => one.label === options.iconSize) ?? SIZES[1]!
  hasNames = options.names !== false
  newProjects = String(options.newProjects ?? 'Ask me')

  on('session.start', async ($, e, next) => {
    await load($).catch(() => undefined) // before the others start: one that is to rest shows nothing meanwhile
    const started = await next(e)
    await $.command.register({ name: 'mods', description: 'Turn a mod on or off, or open the panel and the settings', argumentHint: '[mod | open | close | settings | updates]', immediate: true })
    await update($, height, () => size.height)
    await load($).catch(() => undefined)
    await $.ui.close({ id: OLD_PANE }).catch(() => undefined)
    await startPanel($)
    void enqueue(() => catchUp($))
    if ((await read($, waiting)) !== null) $.clock.after(0, () => void sendAgain($).catch(() => undefined)) // this mod started anew in between
    // The project can change, and another window can have it open too.
    $.clock.every(2000, () => void enqueue(() => tick($)))
    return started
  })

  // Opened with the panel's gear, which another mod drew.
  on('state.set', { key: 'tab' } as never, async ($: EngineInterface, e: any, next: any) => {
    const pick = e.value?.pick
    if (e.plugin !== SELF && pick?.name === SELF && pick.at > opened) {
      opened = pick.at
      // Not when this mod started anew and only hears it again.
      if ((await $.clock.now()) - opened < 1000) $.clock.after(0, () => void startSettings($).catch(() => undefined))
    }
    return next(e)
  })

  on('prompt.submit', ($, e, next) => {
    if (isFirst && !e.turnId && ['composer', 'sdk', 'unclassified'].includes(e.origin.kind)) {
      isFirst = false
      isAsked = true
    }
    return next(e)
  })
  on('turn.step', async function* ($, e, next) {
    const isNew = isAsked && !e.agentId && newProjects === 'Ask me' && project !== '' && !(await $.store.get(`mods:${project}`))
    if (!e.agentId) isAsked = false
    if (!isNew || !(await until($, next.signal, SHOWN_MS, () => question !== undefined))) return yield* next(e)
    isHeld = true
    $.ui.invalidate('ui.render')
    let isAgain = false
    let added = ''
    let gone = ''
    try {
      yield { kind: 'text', index: 0, text: WAITS }
      const isChosen = await until($, next.signal, CHOOSE_MS, () => !question && (!isSwitching || wanted.size === 0))
      ;({ added, gone } = changes())
      isAgain = isChosen && !next.signal.aborted && added + gone !== ''
      if (isAgain) await update($, waiting, () => `${added && `Turned on: ${added}. `}${gone && `Turned off: ${gone}. `}Please answer my message above.`)
    } finally {
      isHeld = false // also after a Stop
    }
    $.ui.invalidate('ui.render')
    if (isAgain) {
      const text = `\n\n${[added && `Turning on: **${added}**`, gone && `Turning off: **${gone}**`].filter(Boolean).join('  \n')}`
      yield { kind: 'text', index: 0, text }
      yield { kind: 'stop', stopReason: 'end_turn', usage: null }
      if (!isAnswering) $.clock.after(0, () => void sendAgain($).catch(() => undefined)) // chosen in another window
      return { turnId: e.turnId, index: e.index, answer: WAITS + text, toolUses: [], stopReason: 'end_turn', usage: null }
    }
    // Claude's own answer comes as the next blocks of the same one.
    const answered = next(e)
    for (;;) {
      const { value, done } = await answered.next()
      if (done) return value
      yield 'index' in value ? { ...value, index: value.index + 1 } : value
    }
  })

  on('ui.message', hear)
  on('state.set', { key: 'heldKeys' } as never, async ($: EngineInterface, e: any, next: any) => {
    const set = await next(e)
    $.clock.after(0, () => void tellKeys($, e.plugin, e.value).catch(() => undefined))
    return set
  })

  // The same without the row, which the app hides while it asks something.
  on('command.run', { command: 'mods' }, async ($, e) => {
    return { text: await runMods($, e.args.trim().toLowerCase().replace(/\s+/g, ' ')) }
  })

  on('ui.render', { component: 'AbovePromptList' }, async ($, e, next) => {
    const count = seen.size
    for (const row of e.props.rows) seen.add(row.plugin)
    if (seen.size > count) $.ui.invalidate('ui.render')
    const hidden = await read($, off)
    const rows = e.props.rows.filter(row => !hidden.includes(ownerOf(row.plugin)))
    const isOwn = (row: { plugin: string }) => row.plugin === SELF
    return next({ ...e, props: { ...e.props, rows: [...rows.filter(isOwn), ...rows.filter(row => !isOwn(row))] } })
  })
  on('ui.render', { component: 'BesidePromptList' }, async ($, e, next) => {
    for (const name of e.props.plugins) seen.add(name)
    const hidden = await read($, off)
    return next({ ...e, props: { ...e.props, plugins: e.props.plugins.filter(name => !hidden.includes(ownerOf(name))) } })
  })

  on('ui.render', { component: 'AbovePrompt', plugin: SELF }, drawRow)

  share(on)
  on('state.set', { plugin: 'game-overlay', key: 'look' } as never, async ($: EngineInterface, e: any, next: any) => {
    const set = await next(e)
    $.clock.after(0, () => inTurn(e.value, () => drawOver($, e.value)))
    return set
  })

  // The settings: a list of the mods, and one page for each.
  on('ui.render', { component: 'Pane', requestId: PANEL, plugin: '*' } as { component: 'Pane' }, drawPane)
}
