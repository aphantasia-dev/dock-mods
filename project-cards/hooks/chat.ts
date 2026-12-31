// Which chat something was made in, for a mod whose things go once that chat is deleted. A copy of this file is in each such mod.
//
// Keep `findChat` with each thing you save, and call `watchChats` again and again while the mod is on:
//
//   await watchChats($, async isDeleted => {
//     // delete what was made in a chat for which isDeleted(chat) is true
//   })
//
// Closing or archiving a chat is not deleting it. A chat outside the desktop app has no id here, and its things stay.
import type { EngineInterface } from 'claude-code'

const LOOK_MS = 10_000
let records: string | undefined
let known = ''
let lookAt = 0

// The app's own id for the chat. It stays when the conversation in it is cleared, which the session's does not.
export async function findChat($: EngineInterface) {
  return (await $.env.get('CLAUDE_CODE_HOST_SESSION_ID'))?.replace(/^local_/, '') || undefined
}

// The app keeps a file for each open session, with its name and the id its own links go by.
export async function findSelf($: EngineInterface): Promise<{ name?: string; host?: string }> {
  const config = (await $.env.get('CLAUDE_CONFIG_DIR')) ?? `${(await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))}/.claude`
  const id = await $.session.id()
  for (const { name: file } of await $.fs.list(`${config}/sessions`)) {
    if (!file.endsWith('.json')) continue
    const one = JSON.parse(await $.fs.read(`${config}/sessions/${file}`).catch(() => '{}'))
    if (one.sessionId === id) return { ...(one.name && { name: String(one.name) }), ...(one.hostSessionId && { host: String(one.hostSessionId) }) }
  }
  return {}
}

// Whether only this chat was ever in a folder of the app's own (`home:` is from ./project.ts). One that was started from another
// chat can share its folder, and then nobody knows whose the things there are that name no chat.
export async function isAlone($: EngineInterface, folder: string) {
  const own = [await $.session.id(), ...(((await $.store.get(`chat:${await findChat($)}`)) as string[] | undefined) ?? [])]
  for (const at of await $.store.keys()) if (at.startsWith('home:') && !own.includes(at.slice('home:'.length)) && (await $.store.get(at)) === folder) return false
  return true
}

// The app has a record `local_<id>.json` of each chat, and once it is deleted a file `deleted_<id>` in its place. They count only
// from the folder that has this chat's own record, and if anything there is not as expected, no chat is deleted.
async function findRecords($: EngineInterface, chat: string) {
  const inside = async (folder: string) => (await $.fs.list(folder).catch(() => [])).filter(one => one.kind === 'dir').map(one => `${folder}/${one.name}`)
  const [local, roaming, home] = [await $.env.get('LOCALAPPDATA'), await $.env.get('APPDATA'), await $.env.get('HOME')]
  const apps = [...(local ? await inside(`${local}/Claude-Data`) : []), ...(roaming ? [`${roaming}/Claude`] : []), ...(home ? [`${home}/Library/Application Support/Claude`] : [])]
  for (const app of apps)
    for (const account of await inside(`${app}/claude-code-sessions`))
      for (const folder of await inside(account)) if (await $.fs.exists(`${folder}/local_${chat}.json`)) return folder
  return undefined
}
// What the chat is called in the app now, also when it is closed.
export async function findTitle($: EngineInterface, chat: string): Promise<string | undefined> {
  const own = await findChat($)
  records ??= own && (await findRecords($, own))
  if (records === undefined) return undefined
  const { title } = JSON.parse(await $.fs.read(`${records}/local_${chat}.json`))
  return typeof title === 'string' && title !== '' ? title : undefined
}
async function findDeleted($: EngineInterface, chat: string) {
  records ??= await findRecords($, chat)
  if (records === undefined) return new Set<string>()
  const names = new Set((await $.fs.list(records)).map(one => one.name))
  if (!names.has(`local_${chat}.json`)) return new Set<string>()
  return new Set([...names].filter(name => name.startsWith('deleted_')).map(name => name.slice('deleted_'.length)).filter(id => !names.has(`local_${id}.json`)))
}

// Looks every ten seconds, and answers whether it did now. What the mod keeps under a session's id, as `card:<id>`, goes by itself:
// `chat:<id>` in the store has the sessions a chat had.
export async function watchChats($: EngineInterface, drop: (isDeleted: (chat?: string) => boolean) => Promise<void>) {
  const now = await $.clock.now()
  if (now < lookAt) return false
  lookAt = now + LOOK_MS
  const chat = await findChat($)
  if (chat === undefined) return true
  const sessionsOf = async (at: string) => ((await $.store.get(at)) as string[] | undefined) ?? []
  const session = await $.session.id()
  if (known !== session) {
    const before = await sessionsOf(`chat:${chat}`)
    if (!before.includes(session)) await $.store.set(`chat:${chat}`, [...before, session])
    known = session
  }
  const deleted = await findDeleted($, chat)
  if (deleted.size === 0) return true
  const keys = await $.store.keys()
  for (const at of keys) {
    if (!at.startsWith('chat:') || !deleted.has(at.slice('chat:'.length))) continue
    for (const id of await sessionsOf(at)) for (const own of keys) if (own.endsWith(`:${id}`)) await $.store.delete(own)
    await $.store.delete(at)
  }
  await drop(one => one !== undefined && deleted.has(one))
  return true
}
