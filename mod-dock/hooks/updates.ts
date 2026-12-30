import type { EngineInterface } from 'claude-code'

import { configFolder, json, repoOf, runClaude } from './mods'
import type { Copy, Source } from './mods'

// Whether there is a newer version of a mod, each on its own. The check only reads two small files from GitHub: the list the
// mod was installed from, and the mod's plugin.json. Updating is left to Claude itself. No mod is named in here.
type Market = { source: Source; installLocation: string }
type Entry = { name: string; source: string | Source; version?: string }
// `version` is the oldest one installed in any project. What the last check found is in the store, for all windows.
type Checked = { newest?: string; at?: number; problem?: string }
export type News = Checked & { version?: string; isFolder: boolean }

const LIST = '.claude-plugin/marketplace.json'
const VERSION = /^[\w.+-]{1,40}$/
const nameOf = (id: string) => id.slice(0, id.lastIndexOf('@'))
const marketOf = (id: string) => id.slice(id.lastIndexOf('@') + 1)
const isLocal = (market: Market) => market.source.source === 'directory' || market.source.source === 'file'

// 1.10.0 is newer than 1.9.0, and 2.0.0 newer than 2.0.0-beta.
export const isNewer = (one: string, other: string) => {
  const [a, b] = [one, other].map(version => {
    const [, core, beta] = /^v?([^-+]*)(?:-([^+]*))?/.exec(version)!
    return { core: core!.split('.').map(Number), beta }
  }) as [{ core: number[]; beta?: string }, { core: number[]; beta?: string }]
  for (let at = 0; at < Math.max(a.core.length, b.core.length); at++) {
    const difference = (a.core[at] ?? 0) - (b.core[at] ?? 0)
    if (difference !== 0) return difference > 0
  }
  if (a.beta === undefined || b.beta === undefined) return a.beta === undefined && b.beta !== undefined
  return a.beta.localeCompare(b.beta, 'en', { numeric: true }) > 0
}
export const hasUpdate = (one: News | undefined) => !!one && !one.isFolder && !!one.newest && !!one.version && isNewer(one.newest, one.version)

// Where Claude can update it: not where an organization set it up, and not in a project whose folder is gone.
async function copiesIn($: EngineInterface, copies: Copy[]) {
  const kept: Copy[] = []
  for (const copy of copies) if (copy.scope !== 'managed' && (copy.projectPath === undefined || (await $.fs.exists(copy.projectPath)))) kept.push(copy)
  return kept
}
async function listsOf($: EngineInterface) {
  const folder = `${await configFolder($)}/plugins`
  const { plugins } = await json<{ plugins: Record<string, Copy[]> }>($, `${folder}/installed_plugins.json`)
  return { plugins, markets: await json<Record<string, Market>>($, `${folder}/known_marketplaces.json`) }
}
async function entryIn($: EngineInterface, market: Market, id: string) {
  const { plugins } = await json<{ plugins: Entry[] }>($, `${market.installLocation}/${LIST}`)
  return plugins.find(({ name }) => name === nameOf(id))
}

export async function newsOf($: EngineInterface, ids: string[]) {
  const { plugins, markets } = await listsOf($)
  const news = new Map<string, News>()
  for (const id of ids) {
    const copies = await copiesIn($, plugins[id] ?? [])
    if (copies.length === 0) continue
    const market = markets[marketOf(id)]
    const entry = market && isLocal(market) ? await entryIn($, market, id).catch(() => undefined) : undefined
    if (typeof entry?.source === 'string') news.set(id, { isFolder: true, version: await versionIn($, `${market!.installLocation}/${entry.source}`) })
    else news.set(id, { ...(((await $.store.get(`update:${id}`)) ?? {}) as Checked), isFolder: false, version: copies.map(({ version }) => version).reduce((a, b) => (a && b && isNewer(a, b) ? b : a)) })
  }
  return news
}
export async function versionIn($: EngineInterface, folder: string) {
  return (await json<{ version?: string }>($, `${folder}/.claude-plugin/plugin.json`).catch(() => undefined))?.version
}

// Asks GitHub, and keeps the answer. `at` is written first, so another window does not ask too.
export async function check($: EngineInterface, id: string) {
  const key = `update:${id}`
  const { newest } = ((await $.store.get(key)) ?? {}) as Checked
  const at = await $.clock.now()
  await $.store.set(key, { newest, at } satisfies Checked)
  const said = await newestOf($, id).then(
    (newest): Checked => ({ newest }),
    (error): Checked => ({ newest, problem: error instanceof Error ? error.message : String(error) }),
  )
  await $.store.set(key, { ...said, at } satisfies Checked)
}
async function newestOf($: EngineInterface, id: string) {
  const { markets } = await listsOf($)
  const market = markets[marketOf(id)]
  if (!market) throw new Error('The place it was installed from is not on Claude\u2019s list any more.')
  const { ref = 'HEAD', path = LIST } = market.source
  const entry = isLocal(market) ? await entryIn($, market, id) : (await online<{ plugins?: Entry[] }>($, repoOf(market.source), ref, path))?.plugins?.find(({ name }) => name === nameOf(id))
  if (!entry) throw new Error('GitHub does not show it. It may be private or gone.')
  const [repo, at, folder] = typeof entry.source === 'string' ? [repoOf(market.source), ref, entry.source] : [repoOf(entry.source), entry.source.sha ?? entry.source.ref ?? 'HEAD', entry.source.path ?? '']
  const steps = folder.split('/').filter(step => step !== '' && step !== '.')
  const version = (await online<{ version?: unknown }>($, repo, at, [...steps, '.claude-plugin/plugin.json'].join('/')))?.version ?? entry.version
  // shortcut: a mod without version numbers cannot be checked, compare its commits when one comes up.
  if (typeof version !== 'string' || !VERSION.test(version)) throw new Error('This mod has no version number.')
  return version
}
// A file of a public repository, or nothing where there is none.
async function online<T>($: EngineInterface, repo: string | undefined, ref: string, path: string) {
  if (!repo || path.split('/').includes('..')) throw new Error('Only mods on GitHub can be checked.')
  const answer = await $.http.fetch(encodeURI(`https://raw.githubusercontent.com/${repo}/${ref}/${path}`), { timeoutMs: 10_000 }).catch(() => {
    throw new Error('No connection to GitHub.')
  })
  if (answer.status === 404) return undefined
  if (answer.status === 429 || answer.status === 403) throw new Error('GitHub is busy. Try again later.')
  try {
    if (answer.ok) return JSON.parse(answer.text) as T
  } catch {}
  throw new Error('GitHub gave no proper answer.')
}

// Brings one mod to the newest version in all projects that have it, and no other mod. What it saved stays.
export async function updateMod($: EngineInterface, id: string, root: string) {
  await runClaude($, ['marketplace', 'update', marketOf(id)], root)
  const { plugins } = await listsOf($)
  for (const { scope, projectPath } of await copiesIn($, plugins[id] ?? [])) await runClaude($, ['update', id, '--scope', scope], projectPath ?? root)
}
