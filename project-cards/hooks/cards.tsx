import type { ClientModule } from 'claude-code'

// The list of cards as it is seen, drawn in the app's own window so that a held card follows the pointer at once.
// `lines` is how many lines all in a card takes in each of the fonts the app offers, and `font` the one it seems to have.
// A card without its parts here is drawn by the app, but for its outline and handle. Only a combined one has several.
// `isSteady` is a running card's light where another session works on it.
// `pick` is there while cards are selected to be combined: the place among them, or 0.
// `isTagged` puts the tags on a line of their own. The buttons are below the text.
// `icon` is its place in `pictures`: as it is, rewritten, and the two again but dim. Behind those are the one for adding
// images, dim, and the ones for editing, Delete, Use and Start. `thumbs` are a part's images in rows, null where there is no room for one: the app draws it then.
type Item = {
  id: number
  tags: { text: string; color: string; fill: string }[]
  section: number
  isDone?: true
  isSteady?: true
  isTagged: boolean
  parts: { text: string; thumbs: (string | null)[][] }[] | null
  icon: number
  isAdding: boolean
  isLit: boolean
  pick?: number
  isFolded?: boolean // only where a press shows all of the text, or its first lines again
  lines: number[]
}
// The app's own cards lie over the list, unseen, to be pressed and selected. They leave only the handles free,
// so the pointer comes here from those alone. `isStill` while a card is edited or some are selected: then none moves.
// `heads` tells which sections, the running cards, those to do, the done ones and those of other chats, have a heading, `head`
// lines high.
// `room` is how many lines the app keeps free below while a card folds, so that the last ones are not cut.
type Props = { cards: Item[]; font: number; edits: number; isStill: boolean; pictures: string[]; thumb: { width: number; height: number }; fill: string; edge: string; run: { fill: string; edge: string }; others: { text: string; fill: string; edge: string }; heads: string[]; head: number; room: number; text: number; side: number; light: { source: string; steady: string; width: number; height: number; right: number; top: number } }
type Held = { id: number; from: number; y: number; grab: number; isMoving: boolean }
// The order while a card is held, and after that until the mod has stored it.
type Live = { order: number[]; edits: number; held: Held | null; lit?: number; asked: number[]; check?: () => void; wish?: string; seen: Item[]; moves: Map<number, Move>; at: number; stop?: () => void }
// A card on its way to another height: how many lines it still has to go at the start, how much of that is done, and what it
// showed before.
type Move = { by: number; done: number; before: Item }

// All of it in one function, whose text the game overlay runs: see overlay.ts.
export const make = () => {
  // In lines: a card's outline and padding together, and the space to the next card.
  const FRAME = 0.7
  const GAP = 0.5
  const INNER = 0.3 // between the tags, the text and the buttons
  const ROW = 1.4 // the one with the buttons
  const CLEAR = '#00000000'
  const RUNNING = 0
  const OTHERS = 3
  const MOVE_MS = 180
  // The app shows some 30 pictures a second, so only the last lines glide: more would come in leaps.
  const GLIDE = 4
  const PIXEL = 1 / 20 // on parts of one, letters wobble in their cards
  const SEEN = 50 // lines, about what a panel shows
  const START = 0.25 // a pointer that moves less than this is a click

  // Kept beside the instance's state, which is a frame behind: a quick press comes up before it is drawn.
  const lives = new WeakMap<object, Live>()

  const Cards: ClientModule<Props, object> = ({ cards, font, edits, isStill, pictures, thumb, fill, edge, run, others, heads, head, room, text, side, light }, surface) => {
    const { Box, Text } = surface.elements
    const live = lives.get(surface) ?? { order: [], edits, held: null, asked: [], seen: [], moves: new Map(), at: 0 }
    lives.set(surface, live)
    if (!live.held && live.edits !== edits) live.order = []
    const arrange = () => [
      ...cards.filter(card => !live.order.includes(card.id)),
      ...live.order.flatMap(id => cards.find(card => card.id === id) ?? []),
    ].sort((a, b) => a.section - b.section)

    // Folding and unfolding glides. The app's own cards have their new height at once.
    const now = Date.now()
    const bodyOf = (card: Item) => card.lines[font]! - ROW - INNER - (card.isTagged ? 1 + INNER : 0)
    const stillFor = (card: Item) => {
      const move = live.moves.get(card.id)
      return move ? move.by * (1 - move.done) ** 2 : 0
    }
    const heightAt = (card: Item) => Math.round((bodyOf(card) + stillFor(card)) / PIXEL) * PIXEL
    for (const card of cards) {
      const before = live.seen.find(one => one.id === card.id)
      if (surface.isMotionReduced || !before?.parts || !card.parts || before.isFolded === undefined || card.isFolded === undefined || before.isFolded === card.isFolded) continue
      // What the app draws itself is at its new place at once, so near such a card nothing glides.
      const order = arrange()
      const at = order.indexOf(card)
      let below = -Math.max(bodyOf(card) - bodyOf(before), 0)
      const isApart = order.slice(at).some(one => (below += one.lines[font]! + FRAME + GAP) - one.lines[font]! < SEEN && (one.parts?.some(part => part.thumbs.flat().includes(null)) ?? true))
      if (isApart) live.moves.delete(card.id)
      else live.moves.set(card.id, { by: Math.max(-GLIDE, Math.min(GLIDE, bodyOf(before) + stillFor(before) - bodyOf(card))), done: -1, before })
    }
    live.seen = cards
    // A picture that took the app longer does not make the next step larger.
    for (const [id, move] of live.moves) {
      move.done = move.done < 0 ? 0 : move.done + Math.min(now - live.at, 34) / MOVE_MS
      if (move.done >= 1) live.moves.delete(id)
    }
    live.at = now
    if (live.moves.size > 0)
      live.stop ??= surface.every(16, () => {
        if (live.moves.size > 0) return surface.setState({})
        live.stop?.()
        live.stop = undefined
      })

    const hasHead = (items: Item[], at: number) => heads[items[at]!.section] !== '' && items[at]!.section !== items[at - 1]?.section
    const heightOf = (items: Item[], font: number) =>
      items.reduce((sum, card, at) => sum + (hasHead(items, at) ? head + GAP : 0) + card.lines[font]! + FRAME + GAP, 0)
    // The lines in the right font add up to the height the app's own cards have. Each other font is tried once, so an unknown one
    // does not keep the list changing.
    if (!live.check) surface.every(1000, () => live.check!())
    live.check = () => {
      const off = (font: number) => Math.abs(heightOf(cards, font) - 1 + room - surface.rows)
      const best = (cards[0]?.lines ?? []).reduce((best, _, next) => (off(next) < off(best) ? next : best), font)
      if (off(font) < 1) live.asked = []
      if (surface.rows < 1 || live.held || off(font) < 1 || off(best) > off(font) / 2 || live.asked.includes(best)) return
      // Twice the same: a card that was just opened is higher here a moment before it is in the app.
      const wish = [best, heightOf(cards, font), surface.rows].join()
      if (live.wish !== wish) return void (live.wish = wish)
      live.asked.push(best)
      surface.post({ font: best })
    }
    const height = (card: Item) => card.lines[font]! + FRAME
    const topOf = (items: Item[], at: number) => heightOf(items.slice(0, at), font) + (hasHead(items, at) ? head + GAP : 0)
    // The first and the last place in a section.
    const endsOf = (items: Item[], { section }: Item) => [items.findIndex(card => card.section === section), items.findLastIndex(card => card.section === section)] as const

    // The held card changes places with a neighbour of its section once its edge has passed that one's middle.
    const moveTo = (held: Held, y: number) => {
      held.y = y
      const list = arrange()
      const at = list.findIndex(card => card.id === held.id)
      if (at < 0) return
      const mine = list[at]!
      const others = list.toSpliced(at, 1)
      const [first, last] = endsOf(list, mine)
      const top = y - held.grab
      let next = at
      while (next > first && top < topOf(others, next - 1) + height(others[next - 1]!) / 2) next--
      while (next < last && top > topOf(others, next) + GAP + height(others[next]!) / 2) next++
      live.order = others.toSpliced(next, 0, mine).map(card => card.id)
    }

    surface.onPointer(e => {
      const y = e.fine?.y ?? e.y + 0.5
      const { held } = live
      const list = arrange()
      const at = list.findIndex((card, i) => y >= topOf(list, i) && y < topOf(list, i) + height(card))
      if (e.type === 'down' && e.button === 'left') {
        if (isStill || at < 0 || list[at]!.parts === null) return
        live.held = { id: list[at]!.id, from: y, y, grab: y - topOf(list, at), isMoving: false }
      } else if (held && e.type === 'move' && e.button === 'left') {
        held.isMoving ||= Math.abs(y - held.from) > START
        if (!held.isMoving) return
        moveTo(held, y)
      } else if (held && (e.type === 'up' || e.type === 'move')) {
        live.held = null
        live.edits = edits
        const after = list[list.findIndex(card => card.id === held.id) + 1]
        // At the end of its section it goes behind all cards: before the next one it could end up elsewhere, since the
        // sections are only shown that way.
        if (held.isMoving) surface.post({ move: held.id, before: after && after.section === cards.find(card => card.id === held.id)?.section ? after.id : null })
      } else {
        const lit = e.type === 'leave' ? undefined : list[at]?.id
        if (lit === live.lit) return
        live.lit = lit
        // One of the cards drawn by the app, or an image of it is: the mod hands over the ones around it.
        if (lit !== undefined && (list[at]!.parts?.some(part => part.thumbs.flat().includes(null)) ?? true)) surface.post({ near: lit })
      }
      surface.setState({})
    })

    const { held } = live
    const list = arrange()
    const moving = held?.isMoving ? list.find(card => card.id === held.id) : undefined
    // By name, since the app draws pictures here but does not list them among a client's elements.
    const drawing = (at: number) => h('Svg', { source: pictures[at]!, alt: '', width: 16, height: 16 })
    const edgeOf = (card: Item) => (card.isLit ? 'claude' : card.section === RUNNING ? run.edge : card.section === OTHERS ? others.edge : edge)
    const fillOf = (card: Item) => (card.isDone ? CLEAR : card.section === RUNNING ? run.fill : card.section === OTHERS ? others.fill : fill)
    const draw = (card: Item, isHeld: boolean, isGhost = false) => {
      const tags = card.tags.length > 0 && (
        <Box flexDirection="row" height={1} gap={0.7}>
          {card.tags.map(tag => (
            <Box height={1} paddingX={1} paddingTop={0} paddingBottom={0.1} alignItems="center" borderStyle="round" borderColor={CLEAR} backgroundColor={tag.fill}>
              <Text size="footnote" color={tag.color || undefined} dimColor={isGhost || !tag.color}>{tag.text}</Text>
            </Box>
          ))}
        </Box>
      )
      return (
        <Box flexShrink={0} flexDirection="row" alignItems="flex-start" gap={1} borderStyle="single" borderColor={isHeld ? 'claude' : edgeOf(card)} backgroundColor={fillOf(card)} paddingX={0.8} paddingTop={0.4} paddingBottom={0.2}>
          <Box flexShrink={0} width={2.2} justifyContent="center">
            <Text color={isHeld ? 'claude' : undefined} dimColor={!isHeld && (isStill || live.lit !== card.id)}>⠿</Text>
            {/* Over the sign, since the pointer turns into a writing mark on any text. */}
            <Box position="absolute" left={0} right={0} top={0} bottom={0} />
          </Box>
          <Box flexShrink={0} width={text} flexDirection="column" gap={INNER}>
            {card.isTagged && tags}
            <Box flexDirection="column" gap={0} paddingRight={side} {...(live.moves.has(card.id) && { height: heightAt(card), overflow: 'hidden' as const })}>
              <Box flexDirection="column" flexShrink={0} gap={0}>
              {((card.isFolded && live.moves.get(card.id)?.before.parts) || card.parts!).flatMap((part, at) => [
                at > 0 && (
                  <Box flexDirection="row" height={1} alignItems="center">
                    <Box flexGrow={1} height={0.05} backgroundColor={edge} />
                  </Box>
                ),
                part.text !== '' && <Text dimColor={isGhost || card.isDone}>{part.text}</Text>,
                part.thumbs.map(row => (
                  <Box flexDirection="row" height={thumb.height} alignItems="flex-end" gap={0}>
                    {row.map(source => (
                      <Box flexShrink={0} width={thumb.width}>
                        {isGhost || (!source && moving) ? (
                          <Box width={thumb.width - 1.2} height={thumb.height - 0.4} backgroundColor="promptBorderShimmer" />
                        ) : (
                          source && h('Svg', { source, alt: '', width: 72, height: 48 })
                        )}
                      </Box>
                    ))}
                  </Box>
                )),
              ])}
              </Box>
            </Box>
            <Box flexDirection="row" height={ROW} alignItems="center" gap={0}>
              {!card.isTagged && tags}
              <Box flexGrow={1} />
              {card.pick !== undefined ? (
                <Box flexShrink={0} width={4.3} justifyContent="center">
                  <Box width={3} height={1.2} padding={0} alignItems="center" justifyContent="center" borderStyle="round" borderColor={card.pick ? 'claude' : 'promptBorder'}>
                    <Text color="claude">{card.pick || ' '}</Text>
                  </Box>
                </Box>
              ) : (
                <Box flexDirection="row" flexShrink={0} alignItems="center" gap={1}>
                  {[6, isGhost ? (card.icon % 2) + 2 : card.icon, isGhost || card.isAdding ? 5 : 4, 7, 8, 9].map(at => (
                    <Box width={4.3} justifyContent="center">{drawing(at)}</Box>
                  ))}
                </Box>
              )}
            </Box>
          </Box>
        {card.section === RUNNING && (
          <Box position="absolute" right={light.right} top={light.top}>
            {h('Svg', { source: card.isSteady ? light.steady : light.source, alt: 'Running', width: light.width, height: light.height })}
          </Box>
        )}
      </Box>
      )
    }
    const [first, last] = moving ? endsOf(list, moving) : [0, 0]
    // Higher than the app's own cards in any font, and cut off where those end: so `surface.rows` is their height, whatever is
    // drawn here. The app stops a list whose size follows its own.
    const most = Math.max(...(cards[0]?.lines ?? [0]).map((_, one) => heightOf(cards, one))) * 1.2 + 5
    return (
      <Box flexDirection="column" gap={GAP} height={most}>
        {list.flatMap((card, at) => [
          hasHead(list, at) && (
            <Box flexDirection="row" flexShrink={0} height={head} alignItems="center" gap={1}>
              <Text size="footnote" color={card.section === RUNNING ? 'success' : card.section === OTHERS ? others.text : undefined} dimColor={card.section !== RUNNING && card.section !== OTHERS}>{heads[card.section]}</Text>
              <Box flexGrow={1} height={0.05} backgroundColor={card.section === RUNNING ? run.edge : card.section === OTHERS ? others.edge : edge} />
            </Box>
          ),
          card.parts === null ? (
            // In few words, since there can be hundreds.
            <Box flexShrink={0} height={height(card)} alignItems="flex-start" borderStyle="single" borderColor={edgeOf(card)} backgroundColor={fillOf(card)} paddingX={1.3} paddingTop={0.4}>
              <Text dimColor>⠿</Text>
            </Box>
          ) : (
            draw(card, !moving && card.id === held?.id, card === moving)
          ),
        ])}
        {moving && (
          <Box
            position="absolute"
            left={0}
            right={0}
            top={Math.max(topOf(list, first), Math.min(topOf(list, last) + height(list[last]!) - height(moving), held!.y - held!.grab))}
            flexDirection="column"
            backgroundColor="userMessageBackground"
          >
            <Box flexDirection="column" backgroundColor="promptBorderShimmer">
              {draw(moving, true)}
            </Box>
          </Box>
        )}
      </Box>
    )
  }
  return Cards
}
export default make()
