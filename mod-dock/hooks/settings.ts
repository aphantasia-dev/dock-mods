import type { EngineInterface } from 'claude-code'

import { configFolder, json } from './mods'

// What a mod lets the person set, as the app has it: the mod says it in `userConfig` of its plugin.json, the values are in
// `pluginConfigs` of the person's settings.json, and a mod starts anew with them when they change. The app's own list of
// settings (`$.config`) leaves mods out in the desktop app, so both files are read here. No mod is named in here.
export type Value = string | number | boolean
export type Field = {
  type: string
  title?: string
  description?: string
  options?: string[]
  default?: Value
  min?: number
  max?: number
  required?: boolean
  sensitive?: boolean
  multiple?: boolean
}
export type Settings = { id: string; fields: [key: string, field: Field][]; hidden: string[]; values: Record<string, Value> }
type File = { pluginConfigs?: Record<string, { options?: Record<string, Value> }> }

let last: File = {}
// `id` is the name its values go by, `folder` where the mod is.
export async function readSettings($: EngineInterface, id: string, folder: string): Promise<Settings> {
  const manifest = await json<{ userConfig?: Record<string, Field> }>($, `${folder}/.claude-plugin/plugin.json`).catch(() => undefined)
  const fields = Object.entries(manifest?.userConfig ?? {})
  // While another window writes the file it can be read half written.
  last = await json<File>($, `${await configFolder($)}/settings.json`).catch(() => last)
  const stored = last.pluginConfigs?.[id]?.options ?? {}
  const isShown = ([, field]: [string, Field]) => !field.sensitive && !field.multiple
  const shown = fields.filter(isShown)
  return {
    id,
    fields: shown,
    hidden: fields.filter(one => !isShown(one)).map(([key, field]) => field.title ?? key),
    values: Object.fromEntries(
      shown.flatMap(([key, field]) => {
        const kept = stored[key]
        const value = kept === undefined || (field.options && !field.options.includes(String(kept))) ? field.default : kept
        return value === undefined ? [] : [[key, value]]
      }),
    ),
  }
}

// One after the other, and only onto what was read: other windows and the app write this file too.
let queue: Promise<unknown> = Promise.resolve()
export function saveSetting($: EngineInterface, id: string, key: string, value: Value) {
  return change($, file => {
    const config = ((file.pluginConfigs ??= {})[id] ??= {})
    config.options = { ...config.options, [key]: value }
  })
}
export function forgetSettings($: EngineInterface, id: string) {
  return change($, file => void delete file.pluginConfigs?.[id])
}
// Claude deletes a mod's settings with its last installation, also with `--keep-data`. Here they outlast `work`.
export async function keepSettings($: EngineInterface, id: string, work: () => Promise<unknown>) {
  const path = `${await configFolder($)}/settings.json`
  const kept = (await $.fs.exists(path)) ? (await json<File>($, path)).pluginConfigs?.[id] : undefined
  try {
    await work()
  } finally {
    if (kept) await change($, file => void ((file.pluginConfigs ??= {})[id] ??= kept))
  }
}
function change($: EngineInterface, edit: (file: File) => void) {
  const done = queue.then(() => write($, edit))
  queue = done.catch(() => undefined)
  return done
}
async function write($: EngineInterface, edit: (file: File) => void) {
  const path = `${await configFolder($)}/settings.json`
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt > 0) await $.clock.sleep(100)
    const found = await $.fs.stat(path).catch(() => undefined)
    const file = found ? await json<File>($, path).catch(() => undefined) : {}
    if (!file || typeof file !== 'object') continue
    edit(file)
    const { isSet } = await $.fs.write(path, `${JSON.stringify(file, null, 2)}\n`, { ifVersion: found?.version ?? 0 })
    if (isSet) return
  }
  throw new Error('settings.json could not be read')
}

// What was typed as the value it stands for, or why it cannot be one.
export const parse = (field: Field, typed: string): { value: Value } | { problem: string } => {
  const text = typed.trim()
  if (text === '' && field.required) return { problem: 'This cannot be empty.' }
  if (field.type !== 'number') return { value: text }
  const value = Number(text)
  if (text === '' || !Number.isFinite(value)) return { problem: 'This has to be a number.' }
  if (value < (field.min ?? -Infinity)) return { problem: `This has to be at least ${field.min}.` }
  if (value > (field.max ?? Infinity)) return { problem: `This can be ${field.max} at most.` }
  return { value }
}
