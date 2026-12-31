import type { EngineInterface } from 'claude-code'

// What was said in a chat, from the file Claude keeps of it. `$.session.messages` leaves out what Claude writes between its steps and what
// the person sends while Claude works, and after a chat was compacted also all that was said before.
export type Said = { role: 'user' | 'assistant'; text: string; tools: string[] }
type Line = { parent?: string; said?: Said }

const PART = 4 * 1024 * 1024 // the most that one read gives
const KEPT = 4000 // lines

// Thinking is private. The app shows it only where its signature is marked as words for the person: the field right before the kind.
const isForPerson = (signature: unknown) => {
  try {
    return typeof signature === 'string' && atob(signature.slice(0, 120)).includes('B\tnarration')
  } catch {
    return false
  }
}

const saidIn = (line: any): Said | undefined => {
  const added = line.type === 'attachment' && line.attachment?.type === 'queued_command' ? line.attachment : undefined
  const role = added ? 'user' : line.type
  const content = added ? added.prompt : line.message?.content
  if ((role !== 'user' && role !== 'assistant') || line.isMeta || line.isCompactSummary || added?.isMeta) return undefined
  const blocks: any[] = typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : []
  const text = blocks.map(({ type, text, thinking, signature }) => (type === 'text' ? text : type === 'thinking' && isForPerson(signature) ? thinking : '')).filter(Boolean).join('\n')
  const tools = blocks.filter(({ type }) => type === 'tool_use').map(({ name }) => String(name))
  return { role, text: text || (role === 'user' && blocks.some(({ type }) => type === 'image') ? '(Picture)' : ''), tools }
}

export const talkOf = () => {
  let last: string | undefined
  const lines = new Map<string, Line>()

  const add = (text: string) => {
    for (const one of text.split('\n')) {
      let line: any
      try { line = JSON.parse(one) } catch { continue } // cut by where the part begins
      if (typeof line?.uuid !== 'string' || line.isSidechain) continue
      // Where the chat was compacted, the line before it has another name, and that one can be gone.
      const before = line.logicalParentUuid
      lines.set(line.uuid, { parent: line.parentUuid ?? (before && !lines.has(before) ? last : before), said: saidIn(line) })
      last = line.uuid
    }
    for (const uuid of lines.keys()) {
      if (lines.size <= KEPT) break
      lines.delete(uuid)
    }
  }
  // From the newest line back, so that what the person took back stays away.
  const said = (most: number) => {
    const found: Said[] = []
    for (let line = lines.get(last ?? ''), steps = 0; line && found.length < most && steps < KEPT; line = lines.get(line.parent ?? ''), steps++) {
      if (line.said) found.push(line.said)
    }
    return found.reverse()
  }
  const clear = () => {
    last = undefined
    lines.clear()
  }
  return { path: '', end: 0, add, said, clear }
}

export async function readTalk($: EngineInterface, talk: ReturnType<typeof talkOf>, most: number) {
  const { transcriptPath: path } = await $.session.info()
  if (path !== talk.path) {
    talk.clear()
    talk.path = path
    talk.end = 0
  }
  if (path === '') return []
  const { size } = await $.fs.stat(path)
  if (size < talk.end) talk.end = 0
  if (size > talk.end) {
    const offset = Math.max(talk.end, size - PART)
    const text = await $.fs.read(path, { offset, length: size - offset })
    if (text.endsWith('\n')) { // else its last line is still being written
      talk.add(text)
      talk.end = size
    }
  }
  return talk.said(most)
}
