import type { EngineInterface } from 'claude-code'
import { keepSettings } from './settings'

// Which mods there are, and turning one on or off in one project or taking it out of all, the way Claude itself does it.
// Nothing in here deletes, moves or changes a mod's own files: they are only taken off Claude's lists. What a mod saved goes
// in `forget` alone, which runs when the person ticked that. No mod is named in here.
export type Found = { id: string; name: string; folder: string; isEverywhere: boolean; isOnEverywhere: boolean; isHere: boolean }
export type Copy = { scope: string; projectPath?: string; installPath: string; version?: string }
export type Source = { source: string; repo?: string; url?: string; ref?: string; sha?: string; path?: string }
type Market = { source: Source; installLocation: string }

// `owner/name` on GitHub.
export const repoOf = ({ repo, url = '' }: Source) => [repo ?? /^(?:https:\/\/|ssh:\/\/git@|git@)github\.com[/:](.+?)(?:\.git)?\/?$/.exec(url)?.[1]].find(one => /^[\w.-]+\/[\w.-]+$/.test(one ?? ''))
// Where a mod lies in the folder its list is in: by its path, or named as a part of the very repository the list is in.
const pathIn = (home: Market, source: unknown) => {
  if (typeof source === 'string') return source.startsWith('./') ? source.slice(2) : undefined
  const { path, ...from } = source as Source
  return from.source === 'git-subdir' && repoOf(from) !== undefined && repoOf(from) === repoOf(home.source) ? path : undefined
}

// Git and the session spell one Windows folder differently (slashes, case).
export const normalize = (path: string) => {
  const slashed = path.replace(/\\/g, '/').replace(/\/+$/, '')
  return /^[a-z]:/i.test(slashed) ? slashed.toLowerCase() : slashed
}

// All functions, since the app follows `$` into another file only through these.
export async function configFolder($: EngineInterface) {
  return (await $.process.hookEnv()).CLAUDE_PLUGIN_DATA!.replace(/\\/g, '/').replace(/\/plugins\/data\/[^/]*\/?$/, '')
}
export async function json<T>($: EngineInterface, path: string) {
  return JSON.parse(String(await $.fs.read(path))) as T
}

// A mod has code of its own, named under "modules" in one of its hooks files. A pack of skills has none.
const known = new Set<string>()
export async function isMod($: EngineInterface, folder: string) {
  if (known.has(folder)) return true
  const manifest = await json<{ hooks?: unknown }>($, `${folder}/.claude-plugin/plugin.json`).catch(() => ({ hooks: undefined }))
  let has = false
  for (const file of ['hooks/hooks.json', manifest.hooks].flat())
    if (typeof file === 'string') has ||= String(await $.fs.read(`${folder}/${file}`).catch(() => '')).includes('"modules"')
  if (has) known.add(folder)
  return has
}

// The name a plugin's settings go by: with the place it was installed from, unless this session has it from a folder.
export async function idOf($: EngineInterface, name: string) {
  const { value } = await $.state.get({ plugin: 'engine', key: 'plugins' })
  if ((value ?? []).some(one => one.name === name && one.scope === 'session')) return name
  const { plugins } = await json<{ plugins: Record<string, unknown> }>($, `${await configFolder($)}/plugins/installed_plugins.json`)
  return Object.keys(plugins).find(id => id.startsWith(`${name}@`)) ?? name
}

// The mods that come from the same place as the dock, `self`, installed or not, and all others that are installed somewhere.
export async function findMods($: EngineInterface, self: string, root: string): Promise<Found[]> {
  const folder = `${await configFolder($)}/plugins`
  const { plugins } = await json<{ plugins: Record<string, Copy[]> }>($, `${folder}/installed_plugins.json`)
  const markets = await json<Record<string, Market>>($, `${folder}/known_marketplaces.json`).catch(() => ({}) as Record<string, Market>)
  const own = Object.keys(plugins).find(id => id.startsWith(`${self}@`))?.slice(self.length + 1) ?? ''
  const home = markets[own]
  // shortcut: a mod that lies in another repository than its list is there only once it is installed; read its card from there when one does.
  const list = home ? await json<{ plugins?: { name: string; source: unknown }[] }>($, `${home.installLocation}/.claude-plugin/marketplace.json`).catch(() => ({ plugins: [] })) : {}
  const offered = new Map<string, string>((list.plugins ?? []).flatMap(({ name, source }) => {
    const path = pathIn(home!, source)
    return path === undefined ? [] : [[`${name}@${own}`, `${home!.installLocation}/${path}`] as const]
  }))
  const { enabledPlugins = {} } = await json<{ enabledPlugins?: Record<string, unknown> }>($, `${folder.slice(0, -'/plugins'.length)}/settings.json`).catch(() => ({ enabledPlugins: {} }))
  const found: Found[] = []
  for (const id of new Set([...offered.keys(), ...Object.keys(plugins).sort()])) {
    const name = id.slice(0, id.lastIndexOf('@'))
    const copies = plugins[id] ?? []
    const isIn = (copy: Copy) => copy.projectPath !== undefined && normalize(copy.projectPath) === normalize(root)
    const here = copies.find(copy => copy.scope === 'local' && isIn(copy))
    // Claude reads a mod from its own folder where the list is a folder on this computer, and from a copy otherwise.
    const copied = home?.source.source === 'directory' && offered.has(id) ? undefined : (here ?? copies[0])?.installPath
    const at = copied ?? offered.get(id) ?? copies[0]?.installPath
    if (name === self || at === undefined || !(await isMod($, at))) continue
    const isEverywhere = copies.some(copy => copy.scope !== 'local' && (copy.projectPath === undefined || isIn(copy)))
    found.push({ id, name, folder: at, isEverywhere, isOnEverywhere: isEverywhere && enabledPlugins[id] !== false, isHere: here !== undefined })
  }
  return found
}

// Where a mod is installed, as Claude has it.
export async function copiesOf($: EngineInterface, id: string) {
  const { plugins } = await json<{ plugins: Record<string, Copy[]> }>($, `${await configFolder($)}/plugins/installed_plugins.json`)
  return plugins[id] ?? []
}

// What the project's own settings files say of it, if anything; the nearest one counts.
export function setHere($: EngineInterface, id: string, root: string) {
  return setIn($, id, [`${root}/.claude/settings.local.json`, `${root}/.claude/settings.json`])
}
export async function isSetOn($: EngineInterface, id: string, root: string) {
  return (await setHere($, id, root)) ?? (await setIn($, id, [`${await configFolder($)}/settings.json`])) ?? false
}
async function setIn($: EngineInterface, id: string, files: string[]) {
  for (const file of files) {
    const value = (await json<{ enabledPlugins?: Record<string, unknown> }>($, file).catch(() => undefined))?.enabledPlugins?.[id]
    if (typeof value === 'boolean') return value
  }
  return undefined
}

// The program this session runs in, by its process: the desktop app brings its own, which no `PATH` names.
let program = ''
async function claudeIn($: EngineInterface) {
  if (program) return program
  const pid = String(Number((await $.process.hookEnv()).CLAUDE_PID))
  const isWindows = /^[a-z]:/i.test($.plugin.root)
  const ask = isWindows ? ['powershell.exe', '-NoProfile', '-Command', `(Get-Process -Id ${pid}).Path`] : ['sh', '-c', 'readlink /proc/$1/exe || ps -o comm= -p $1', 'sh', pid]
  const path = (await $.process.run(ask).catch(() => undefined))?.stdout.trim() ?? ''
  return (program = /claude[^/\\]*$/i.test(path) ? path : 'claude')
}

// The app loads or unloads a mod in open sessions once the list of what is installed changes, which `disable` alone does not
// do. `--keep-data` is what keeps the mod's saved files. `isLight` leaves the list alone: a loaded mod stays loaded and rests.
export async function switchMod($: EngineInterface, { id, isEverywhere, isHere }: Found, isOn: boolean, root: string, isLight = false) {
  if (isLight) return claude($, isOn ? 'enable' : 'disable', id, 'local', root)
  const anew = isHere ? ['uninstall', 'install'] : ['install']
  const steps = isOn ? anew : isEverywhere ? [...anew, 'disable'] : [isHere ? 'uninstall' : 'disable']
  for (const step of steps) await claude($, step, id, 'local', root)
}
function claude($: EngineInterface, step: string, id: string, scope: string, cwd: string) {
  if (step !== 'uninstall') return runClaude($, [step, id, '--scope', scope], cwd)
  return keepSettings($, id, () => runClaude($, [step, id, '--scope', scope, '--keep-data'], cwd))
}
export async function runClaude($: EngineInterface, args: string[], cwd: string) {
  const { exitCode, stdout, stderr } = await $.process.run([await claudeIn($), 'plugin', ...args], { cwd, timeoutMs: 120_000 })
  if (exitCode !== 0) throw new Error(`${args[0]}: ${stdout}${stderr}`)
}

// Out of every project. One whose folder is gone stays on Claude's list, where it does nothing.
export async function uninstall($: EngineInterface, id: string, root: string) {
  for (const { scope, projectPath } of await copiesOf($, id))
    if (projectPath === undefined || (await $.fs.exists(projectPath))) await claude($, 'uninstall', id, scope, projectPath ?? root)
}
export function installEverywhere($: EngineInterface, id: string, root: string) {
  return claude($, 'install', id, 'user', root)
}

// The same switch for all projects. What single projects say of it goes first, since that would count more.
export async function switchEverywhere($: EngineInterface, id: string, isOn: boolean, root: string, isLight = false) {
  const copies = await copiesOf($, id)
  if (isLight && copies.length > 0 && copies.every(({ scope }) => scope === 'user')) return claude($, isOn ? 'enable' : 'disable', id, 'user', root)
  for (const { scope, projectPath } of copies)
    if (scope === 'user' || (scope === 'local' && projectPath !== undefined && (await $.fs.exists(projectPath)))) await claude($, 'uninstall', id, scope, projectPath ?? root)
  await installEverywhere($, id, root)
  if (!isOn) await claude($, 'disable', id, 'user', root)
}

// Deletes what a mod saved: its files and its values. Claude itself leaves the values, and the files too as long as a project
// whose folder is gone is on its list. A mod's own folder is never one of these.
export async function forget($: EngineInterface, id: string) {
  const folder = `${await configFolder($)}/plugins`
  await removeAll($, `${folder}/data/${id.replace(/[^\w-]/g, '-')}`)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id)))
  const hash = Array.from(digest.slice(0, 6), byte => byte.toString(16).padStart(2, '0')).join('')
  for (const { name } of await $.fs.list(`${folder}/store`).catch(() => [])) if (name.endsWith(`-${hash}.json`)) await $.fs.remove(`${folder}/store/${name}`)
}
async function removeAll($: EngineInterface, folder: string) {
  if (!(await $.fs.exists(folder))) return
  // A link is removed itself, never what it leads to.
  for (const { name, kind } of await $.fs.list(folder)) await (kind === 'dir' ? removeAll($, `${folder}/${name}`) : $.fs.remove(`${folder}/${name}`))
  await $.fs.remove(folder)
}
