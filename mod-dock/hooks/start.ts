import type { EngineInterface } from 'claude-code'
import { copiesOf, json, normalize } from './mods'

// Some mods tell Claude something as a chat starts, with a command for `SessionStart` in their hooks file. Claude runs it only then,
// so a mod turned on later would look on and do nothing. Here it runs once more, as Claude would, and the text goes to Claude unseen.
type Command = { type: string; command?: string; shell?: string; timeout?: number }
type Hooks = { SessionStart?: { matcher?: string; hooks: Command[] }[] }

const isAtStart = (matcher = '') => {
  if (matcher === '' || matcher === '*') return true
  try {
    return new RegExp(`^(?:${matcher})$`).test('startup')
  } catch {
    return false
  }
}
export async function startOf($: EngineInterface, id: string, root: string) {
  const copies = await copiesOf($, id)
  const one = copies.find(({ projectPath }) => projectPath !== undefined && normalize(projectPath) === normalize(root)) ?? copies.find(({ scope }) => scope === 'user')
  if (!one) return { folder: '', commands: [] as Command[] }
  const folder = one.installPath
  const { hooks: named } = await json<{ hooks?: unknown }>($, `${folder}/.claude-plugin/plugin.json`).catch(() => ({ hooks: undefined }))
  const commands: Command[] = []
  for (const part of new Set(['hooks/hooks.json', named].flat())) {
    const { hooks } = typeof part === 'string' ? await json<{ hooks?: Hooks }>($, `${folder}/${part}`).catch(() => ({ hooks: undefined })) : { hooks: part as Hooks | undefined }
    for (const group of hooks?.SessionStart ?? []) if (isAtStart(group.matcher)) commands.push(...group.hooks.filter(({ type, command }) => type === 'command' && command))
  }
  return { folder, commands }
}

// Claude runs these in Git's bash on Windows, and in PowerShell where there is none.
let bash: string | undefined
async function bashIn($: EngineInterface) {
  if (bash !== undefined) return bash
  const named = await $.env.get('CLAUDE_CODE_GIT_BASH_PATH').catch(() => undefined)
  if (named) return (bash = named)
  const git = (await $.process.run(['where.exe', 'git']).catch(() => undefined))?.stdout.split(/\r?\n/)[0]?.trim() ?? ''
  const parts = git.split('\\')
  for (let up = parts.length - 2; up > 0; up--) {
    const path = [...parts.slice(0, up), 'bin', 'bash.exe'].join('\\')
    if (await $.fs.exists(path)) return (bash = path)
  }
  return (bash = '')
}
async function runStart($: EngineInterface, folder: string, { command = '', shell, timeout = 30 }: Command, root: string) {
  const isWindows = /^[a-z]:/i.test($.plugin.root)
  const line = command.replaceAll('${CLAUDE_PLUGIN_ROOT}', folder)
  const path = !isWindows ? 'sh' : shell === 'powershell' ? '' : await bashIn($)
  const argv = path ? [path, '-c', line] : ['powershell.exe', '-NoProfile', '-EncodedCommand', btoa([...line].map(one => one + '\0').join(''))]
  const stdin = JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', cwd: root })
  const { exitCode, stdout } = await $.process.run(argv, { cwd: root, env: { CLAUDE_PLUGIN_ROOT: folder, CLAUDE_PROJECT_DIR: root }, stdin, timeoutMs: timeout * 1000 })
  if (exitCode !== 0) return ''
  if (!stdout.trim().startsWith('{')) return stdout.trim()
  return String((JSON.parse(stdout) as { hookSpecificOutput?: { additionalContext?: string } }).hookSpecificOutput?.additionalContext ?? '')
}

// What Claude is to know of a mod that was turned on or off after the chat had started. Most have nothing to say.
export async function tellStart($: EngineInterface, id: string, label: string, isOn: boolean, root: string) {
  const { folder, commands } = await startOf($, id, root)
  if (commands.length === 0) return
  const texts = isOn ? await Promise.all(commands.map(one => runStart($, folder, one, root).catch(error => (void $.ui.log(String(error), { to: 'debug' }), '')))) : []
  const said = texts.filter(Boolean).join('\n\n')
  if (isOn && !said) return
  const text = isOn ? `The person turned on ${label} in this chat. What it says at the start of a chat:\n\n${said}` : `The person turned off ${label} in this chat. What it told you at the start or since then no longer counts.`
  await $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } })
}
