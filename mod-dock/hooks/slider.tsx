import type { ClientSurface } from 'claude-code'

// A slider for a number: dragged, pressed or moved with the arrow keys. It tells the value once the pointer lets go, since a
// mod starts anew with each value that is saved.
type Props = { value: number; min: number; max: number; step: number; unit: string }
type State = { value: number; from: number; isHeld: boolean } // `from` is the saved value it was moved from
// All of it in one function, whose text the game overlay runs: see overlay.ts.
export const make = () => {
  const THUMB = 2.1
  const ROOM = 5 // for the number at its end

  return function Slider({ value: saved, min, max, step, unit }: Props, surface: ClientSurface<State>) {
    const { Box, Text } = surface.elements
    const { state } = surface
    const value = state && (state.isHeld || state.from === saved) ? state.value : saved
    const track = Math.max(THUMB * 2, surface.columns - ROOM)
    const round = (to: number) => Math.min(max, Math.max(min, min + Math.round((to - min) / step) * step))
    surface.onPointer(e => {
      if (e.button !== 'left') return
      const to = e.type === 'up' ? value : round(min + (((e.fine?.x ?? e.x + 0.5) - THUMB / 2) / (track - THUMB)) * (max - min))
      if (e.type === 'move' && (!state?.isHeld || to === value)) return
      surface.setState({ value: to, from: saved, isHeld: e.type !== 'up' })
      if (e.type === 'up' && to !== saved) surface.post(to)
    })
    surface.onKey(({ key }) => {
      const by = { left: -step, down: -step, right: step, up: step, home: min - max, end: max - min }[key]
      const to = by === undefined ? value : round(value + by)
      if (to === value) return
      surface.setState({ value: to, from: saved, isHeld: false })
      surface.post(to)
    })
    const left = ((value - min) / (max - min)) * (track - THUMB)
    return (
      <Box flexDirection="row" alignItems="center" width="100%" height={1.2}>
        <Box flexDirection="row" alignItems="center" flexShrink={0} width={track} height={1.2}>
          <Box flexShrink={0} width={left} height={0.25} backgroundColor="rgba(98,181,109,1)" />
          <Box flexShrink={0} width={THUMB} height={0.8} padding={0} overflow="hidden" borderStyle="round" borderColor="rgba(0,0,0,0.25)" backgroundColor="#f2f2f2" />
          <Box flexGrow={1} height={0.25} backgroundColor="rgba(137,137,137,0.4)" />
        </Box>
        <Box flexGrow={1} justifyContent="flex-end">
          <Text>{`${value}${unit}`}</Text>
        </Box>
      </Box>
    )
  }
}
export default make()
