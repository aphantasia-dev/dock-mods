import type { EngineInterface } from 'claude-code'

// The settings of this mod as a command, for when there is no toolbar to change them with. The mod says what they are in
// `userConfig` of its plugin.json, the values are in `pluginConfigs` of the person's settings.json, and the app starts the mod
// anew with them. It names no setting, and the other mods here have their own copy, so that each works alone.
type Value = string | number | boolean
type Field = { type: string; title: string; options?: string[]; default: Value; min?: number; max?: number }
type File = { pluginConfigs?: Record<string, { options?: Record<string, Value> }> }

async function json<T>($: EngineInterface, path: string) {
  return JSON.parse(String(await $.fs.read(path))) as T
}
const wordOf = (value: Value) => (typeof value === 'boolean' ? (value ? 'on' : 'off') : String(value))

const parse = (field: Field, typed: string): Value | undefined => {
  const text = typed.toLowerCase()
  if (field.type === 'boolean') return { on: true, off: false }[text]
  if (field.type === 'number') {
    const value = /^\d+(\.\d+)?\s*%?$/.test(text) ? parseFloat(text) : NaN
    return value >= field.min! && value <= field.max! ? value : undefined
  }
  if (!field.options) return typed
  const fits = field.options.filter(option => option.toLowerCase().startsWith(text))
  return field.options.find(option => option.toLowerCase() === text) ?? (fits.length === 1 ? fits[0] : undefined)
}

// Only onto what was read: other windows and the app write this file too.
async function save($: EngineInterface, path: string, id: string, key: string, value: Value) {
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt > 0) await $.clock.sleep(100)
    const found = await $.fs.stat(path).catch(() => undefined)
    const file = found ? await json<File>($, path).catch(() => undefined) : {}
    if (!file || typeof file !== 'object') continue
    const config = ((file.pluginConfigs ??= {})[id] ??= {})
    config.options = { ...config.options, [key]: value }
    const { isSet } = await $.fs.write(path, `${JSON.stringify(file, null, 2)}\n`, { ifVersion: found?.version ?? 0 })
    if (isSet) return
  }
  throw new Error('settings.json could not be read')
}

export async function filesOf($: EngineInterface) {
  const folder = (await $.process.hookEnv()).CLAUDE_PLUGIN_DATA!.replace(/\\/g, '/').replace(/\/plugins\/data\/[^/]*\/?$/, '')
  return { folder, path: `${folder}/settings.json` }
}
export async function readSettings($: EngineInterface) {
  const { folder, path } = await filesOf($)
  const { userConfig } = await json<{ userConfig: Record<string, Field> }>($, `${$.plugin.root}/.claude-plugin/plugin.json`)
  const installed = await json<{ plugins: Record<string, unknown> }>($, `${folder}/plugins/installed_plugins.json`).catch(() => ({ plugins: {} }))
  const id = Object.keys(installed.plugins).find(one => one.startsWith(`${$.plugin.name}@`)) ?? $.plugin.name
  const stored = (await json<File>($, path).catch((): File => ({}))).pluginConfigs?.[id]?.options ?? {}
  return { path, id, userConfig, values: Object.fromEntries(Object.entries(userConfig).map(([key, field]) => [key, stored[key] ?? field.default])) }
}

// Answers `/<command>` with all settings, `/<command> <setting>` with the choices for one, and `/<command> <setting> <value>` by changing it.
// `values` is there once one was changed.
export async function runSettings($: EngineInterface, command: string, args: string): Promise<{ text: string; values?: Record<string, Value>; isUnknown?: boolean }> {
  const { path, id, userConfig, values } = await readSettings($)
  const line = (key: string) => `${userConfig[key]!.title}: ${wordOf(values[key]!)}`
  const choices = ({ type, title, options, min, max, default: usual }: Field) => {
    const start = `/${command} ${title.toLowerCase()}`
    if (type === 'number') return `To change it, type a number from ${min} to ${max}, such as:\n${start} ${Math.round((min! + max!) / 2)}`
    if (type === 'string' && !options) return `To change it, type it, such as:\n${start} ${usual}`
    return `To change it, type one of these:\n${(options ?? ['on', 'off']).map(option => `${start} ${option.toLowerCase()}`).join('\n')}`
  }

  const typed = args.trim().replace(/\s+/g, ' ')
  const all = `${Object.keys(userConfig).map(line).join('\n')}\n\nTo change one, type its name, such as:\n/${command} ${Object.values(userConfig)[0]!.title.toLowerCase()}`
  if (typed === '') return { text: `Settings\n${all}` }
  const key = Object.keys(userConfig).find(one => [one, userConfig[one]!.title].some(name => `${typed} `.toLowerCase().startsWith(`${name.toLowerCase()} `)))
  if (!key) return { text: `There is no setting "${typed}".\n\n${all}`, isUnknown: true }
  const field = userConfig[key]!
  const name = [key, field.title].find(one => `${typed} `.toLowerCase().startsWith(`${one.toLowerCase()} `))!
  const wish = typed.slice(name.length).trim()
  if (wish === '') return { text: `${line(key)}\n\n${choices(field)}` }
  const value = parse(field, wish)
  if (value === undefined) return { text: `${field.title} cannot be "${wish}".\n\n${choices(field)}` }
  const isSaved = await save($, path, id, key, value).then(() => true, () => false)
  if (!isSaved) return { text: 'This could not be saved. Try again in a moment.' }
  return { text: `${field.title}: ${wordOf(value)}`, values: { ...values, [key]: value } }
}
