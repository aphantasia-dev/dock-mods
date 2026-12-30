import type { ClientSurface } from 'claude-code'

// Keys that open something from anywhere, such as Ctrl+Shift+Space: held after a click, and taken once all are let go. Claude tells of no
// key that is let go, so the mod they are for says what is `held`, see listen.ts. Until it does, that is null, and the keys
// are complete with the one that is not Ctrl, Shift or Alt.
type Props = { value: string; turn: string; held: string | null; isShort: boolean }
type State = { turn?: string; typed?: string; isWrong?: boolean } // it listens for as long as `turn` stays the same
// All of it in one function, whose text the game overlay runs: see overlay.ts.
export const make = () => {
  const NAMES: Record<string, string> = { space: 'Space', up: 'Up', down: 'Down', left: 'Left', right: 'Right', home: 'Home', end: 'End', delete: 'Delete' }

  return function Keys({ value, turn, held, isShort }: Props, surface: ClientSurface<State>) {
    const { Box, Text } = surface.elements
    const { state } = surface
    const isHeard = state?.turn === turn
    const listen = (isOn: boolean) => {
      surface.setState(isOn ? { turn } : {})
      surface.post(isOn ? 'listen' : 'stop')
    }
    surface.onPointer(e => {
      if (e.type === 'down' && e.button === 'left') listen(!isHeard)
    })
    surface.onKey(({ key, ctrl, shift, meta }) => {
      if (!isHeard) {
        if (key === 'return' || key === 'space') listen(true)
        return
      }
      if (held !== null) return
      const name = NAMES[key] ?? (/^([a-z0-9]|f([1-9]|1[0-2]))$/i.test(key) ? key.toUpperCase() : undefined)
      if (!name) return surface.setState({ turn, isWrong: true })
      const typed = [ctrl && 'Ctrl', shift && 'Shift', meta && 'Alt', name].filter(Boolean).join('+')
      surface.setState({ turn, typed })
      surface.post(typed)
    })
    const shown = isHeard ? (held ?? state.typed) : value
    // The space at the end is for the last border: Claude cuts off what touches the edge.
    return (
      <Box flexDirection="row" alignItems="center" justifyContent="flex-end" width="100%" height={1.5} columnGap={0.5} paddingRight={0.2}>
        {shown ? (
          shown.split('+').map(one => (
            <Box key={one} flexShrink={0} borderStyle="round" borderColor={isHeard ? 'rgba(98,181,109,1)' : 'rgba(137,137,137,0.5)'} backgroundColor="rgba(137,137,137,0.15)" paddingX={0.8} paddingY={0.1}>
              <Text>{one}</Text>
            </Box>
          ))
        ) : (
          <Text color="rgba(98,181,109,1)">{isShort ? 'Add one more key' : state?.isWrong && held === null ? 'Not this, try another' : 'Hold your keys'}</Text>
        )}
      </Box>
    )
  }
}
export default make()
