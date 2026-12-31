// Which project a chat belongs to, for a mod that keeps something for each project. A copy of this file is in each such mod.
//
// A chat without a folder has one of the app's own, and moves to a real one once Claude knows where the work is. What a mod
// kept under the old folder is then out of sight for good. So such a mod never asks `$.session.root()` itself, but calls
// `findProject` before it reads or writes, and says there how its things come along:
//
//   const project = await findProject($, async (from, to) => {
//     const kept = await $.store.get(`things:${from}`)
//     if (kept !== undefined) await $.store.set(`things:${to}`, together(await $.store.get(`things:${to}`), kept))
//     return true
//   })
//   await $.store.get(`things:${project}`)
//
// Copy, and leave the old ones: another chat can still be in that folder. The project can have things of its own: keep both.
import type { EngineInterface } from 'claude-code'

export const NO_FOLDER = /\/scratch-workspaces\//

// Git and the session spell one Windows folder differently (slashes, case).
export const normalize = (path: string) => {
  const slashed = path.replace(/\\/g, '/').replace(/\/+$/, '')
  return /^[a-z]:/i.test(slashed) ? slashed.toLowerCase() : slashed
}

// What the person sees. The app's own folder has a technical name, and only its chat uses it.
export const projectName = (path: string) => (NO_FOLDER.test(path) ? 'Only in this chat' : path.split('/').pop()!)

let root = ''
let project = ''

// `bring` answers whether it worked. If not, or when it throws, it is asked again the next time the mod starts in this chat.
export async function findProject($: EngineInterface, bring: (from: string, to: string) => Promise<boolean>) {
  const now = await $.session.root()
  if (now === root) return project
  // The repository's root, so a worktree shares what its project has.
  const repo = await $.session.repo().catch(() => null)
  project = normalize(repo?.root ?? now)
  root = now
  // In the store, since the app can unload a mod for a moment while the chat moves.
  // shortcut: a chat that never moves leaves this short entry behind, clear them if that ever adds up.
  const at = `home:${await $.session.id()}`
  if (NO_FOLDER.test(`${project}/`)) await $.store.set(at, project).catch(() => undefined)
  else {
    const home = await $.store.get(at).catch(() => undefined)
    if (typeof home === 'string' && (await bring(home, project).catch(() => false))) await $.store.delete(at).catch(() => undefined)
  }
  return project
}
