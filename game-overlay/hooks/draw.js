// Draws what the mods send: trees of { type, props, children }, with the same measures and colors as in Claude. A line is 20 pixels high (lh), a
// character as wide as the font's 0 (ch), and space over and under things counts in half lines, or in
// whole ones within a Client. Everything in a tree is a mod's word: names go in
// as text, pictures only as images, and of colors only what looks like one.
// `patch(parent, trees, act)` draws, and `act(key, act, value)` hears what the person does.
const patch = (() => {
const THEME = { text: '#ffffffed', inverseText: '#191919', inactive: '#ffffff91', subtle: '#ffffff91', background: '#257de01f', promptBorder: '#ffffff33', promptBorderShimmer: '#ffffff0a', error: '#f49090', success: '#53c556', warning: '#e49c06', claude: '#ba5b3c', permission: '#6aabf1', suggestion: '#6aabf1', remember: '#6aabf1', userMessageBackground: '#191919', userMessageBackgroundHover: '#1f1f1f' }
const SIZES = { caption: '12px/17px', footnote: '13px/17px', body: '14px/20px', heading: '15px/20px', title: '20px/28px' }, WEIGHTS = { regular: 400, medium: 500, semibold: 580, bold: 600 }
const SPACES = { xs: 0.8, sm: 1.2, md: 1.6, lg: 2.8, xl: 4 }
const number = value => typeof value === 'number' && Number.isFinite(value) ? value : undefined
const colorOf = value => value === undefined ? undefined : THEME[value] ?? (/^#[0-9a-f]{3,8}$|^(rgb|hsl)a?\([\d\s.,%/]+\)$/i.test(value) ? value : undefined)
const sized = (value, unit) => typeof value === 'number' ? `${value}${unit}` : /^\d+(\.\d+)?%$/.test(value) ? value : undefined
const down = value => value === undefined ? undefined : `calc(${SPACES[value] ?? number(value) ?? 0} * var(--row, .5lh))`, across = value => value === undefined ? undefined : `${SPACES[value] ?? number(value) ?? 0}ch`

function boxStyle(p, kids) {
  const style = {
    display: p.display === 'none' ? 'none' : 'flex', flexDirection: p.flexDirection ?? 'row', flexWrap: p.flexWrap, flexGrow: p.flexGrow, flexShrink: p.flexShrink, alignItems: p.alignItems, alignSelf: p.alignSelf, justifyContent: p.justifyContent,
    columnGap: across(p.columnGap ?? p.gap), rowGap: down(p.rowGap ?? p.gap), width: sized(p.width, 'ch'), height: sized(p.height, 'lh'), minWidth: sized(p.minWidth, 'ch'), minHeight: sized(p.minHeight, 'lh'),
    backgroundColor: colorOf(p.backgroundColor), overflow: p.overflow, position: p.position === 'absolute' ? 'absolute' : kids.some(one => one?.props?.position === 'absolute') ? 'relative' : undefined,
  }
  if (p.position === 'absolute') Object.assign(style, p.display === 'none' && { width: style.width ?? 'max-content' }, { // a name shown on hover is as long as it is
    top: sized(p.top, 'lh'), bottom: sized(p.bottom, 'lh'), left: sized(p.left, 'ch'), right: sized(p.right, 'ch') })
  if (p.overflowX === 'scroll') Object.assign(style, { overflowX: 'auto', overflowY: 'hidden', maxWidth: '100%' })
  if (p.borderStyle) Object.assign(style, { border: `${p.borderStyle === 'bold' ? 2 : 1}px ${p.borderStyle === 'double' ? 'double' : 'solid'} ${colorOf(p.borderColor) ?? THEME.promptBorderShimmer}`, borderRadius: p.borderStyle === 'round' ? '12px' : '8px', padding: '10px 14px' })
  for (const kind of ['padding', 'margin']) for (const [side, all, way] of [['Top', 'Y', down], ['Bottom', 'Y', down], ['Left', 'X', across], ['Right', 'X', across]]) {
    const value = p[kind + side] ?? p[kind + all] ?? p[kind]
    if (value !== undefined) style[kind + side] = way(value)
  }
  return style
}
// Words of a usual length stay whole, however narrow it gets.
function textStyle(p, kids) {
  const words = kids.filter(one => typeof one === 'string').join('').trim(), isWord = !/\s/.test(words) && words.length <= 24 && words !== '' && kids.every(one => typeof one === 'string')
  const color = colorOf(p.color), style = { color: p.dimColor ? color ? `color-mix(in srgb, ${color} 60%, transparent)` : THEME.subtle : color, backgroundColor: colorOf(p.backgroundColor), fontWeight: WEIGHTS[p.weight ?? (p.bold ? 'semibold' : '')], fontStyle: p.italic && 'italic', textDecoration: [p.underline && 'underline', p.strikethrough && 'line-through'].filter(Boolean).join(' ') || undefined }
  if (SIZES[p.size]) [style.fontSize, style.lineHeight] = SIZES[p.size].split('/')
  if (p.mono) style.fontFamily = 'Consolas, monospace'
  if (p.wrap === undefined || p.wrap === 'wrap') Object.assign(style, { whiteSpace: isWord && !p.maxLines ? 'pre' : 'pre-wrap', overflowWrap: !p.maxLines && words.split(/[\s-]+/).every(one => one.length <= 24) ? 'break-word' : 'anywhere' }, p.maxLines && { display: '-webkit-box', webkitBoxOrient: 'vertical', webkitLineClamp: p.maxLines, overflow: 'hidden' })
  else Object.assign(style, { display: 'inline-block', maxWidth: '100%', minWidth: 0, whiteSpace: 'pre', overflow: 'hidden', textOverflow: 'ellipsis' })
  return style
}
// Only what changed is written, so that nothing starts anew.
function setStyle(node, style) {
  const was = node.styled ?? {}
  for (const name of new Set([...Object.keys(was), ...Object.keys(style)])) if (was[name] !== style[name]) node.style[name] = style[name] || style[name] === 0 ? style[name] : ''
  node.styled = style
}
const listOf = kids => [kids].flat(Infinity).filter(one => one !== null && one !== undefined && typeof one !== 'boolean' && one !== '')

const KINDS = {
  Box: { tag: 'div', draw(node, p, kids, act) { node.plain = boxStyle(p, kids); node.hover = p.hover; restyle(node); patch(node, kids, act, roomsOf(p, kids)) } },
  Text: { tag: 'span', draw(node, p, kids, act) { setStyle(node, textStyle(p, kids)); patch(node, kids, act) } },
  Button: {
    tag: 'button', make(node) { node.type = 'button'; node.append(node.held = document.createElement('span')); node.onclick = () => { document.querySelectorAll('.drawn :is(input, textarea)').forEach(field => field.tell()); node.act(node.key, 'onPress') } },
    draw(node, p, kids, act) {
      Object.assign(node, { act, key: p.key, disabled: p.disabled === true, className: `${p.plain ? 'plain' : 'solid'}${p.variant === 'primary' ? ' primary' : ''}${p.dimColor ? ' dim' : ''}${kids.some(one => typeof one !== 'string' && one.type !== 'Text') ? ' whole' : ''}` })
      node.setAttribute('aria-label', p.label ?? ''); patch(node.held, kids.length ? kids : [p.label ?? ''], act)
    },
  },
  Svg: { tag: 'img', make(node) { node.draggable = false }, draw(node, p) {
    if (node.source !== p.source) node.src = `data:image/svg+xml,${encodeURIComponent(node.source = p.source)}`
    node.alt = p.alt ?? ''; setStyle(node, { width: sized(p.width, 'px'), height: sized(p.height, 'px') })
  } },
  Input: { tag: p => p.rows > 1 ? 'textarea' : 'input', make(node, p) {
    node.sent = new Set(); node.spellcheck = false; node.autocomplete = 'off'; node.maxLength = 16384; if (p.secret) node.type = 'password'
    let timer
    const tell = () => { if (timer === undefined) return; clearTimeout(timer); timer = undefined; node.sent.add(node.value); node.act(node.key, 'onInput', node.value) }
    node.oninput = e => { if (!e.isComposing) timer ??= setTimeout(tell, 80) }
    node.addEventListener('compositionend', () => { timer ??= setTimeout(tell, 80) })
    node.tell = tell; node.onblur = tell
    node.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); tell(); node.sent.add(node.value); node.act(node.key, 'onSubmit', node.value) } }
    if (p.autoFocus) setTimeout(() => node.focus())
  }, draw(node, p, kids, act) {
    Object.assign(node, { act, key: p.key, placeholder: p.placeholder ?? '' }); if (p.rows > 1) node.rows = p.rows
    node.setAttribute('aria-label', p.label ?? p.placeholder ?? p.key)
    // What is typed here is ahead of the mod: what it draws counts only where it is neither what it drew before nor what came from here.
    if (p.value !== undefined && p.value !== node.drawn && !node.sent.has(p.value)) node.value = p.value
    if (p.value !== undefined) node.drawn = p.value
  } },
  Select: { tag: 'select', make(node) { node.onchange = () => node.act(node.key, 'onSelect', node.value) }, draw(node, p, kids, act) {
    Object.assign(node, { act, key: p.key }); const all = JSON.stringify(p.options)
    if (node.all !== all) node.replaceChildren(...p.options.map(({ value, label }) => new Option(label ?? value, value))); node.all = all
    node.setAttribute('aria-label', p.label ?? p.key); if (node.drawn !== p.value) node.value = node.drawn = p.value
  } },
  Client: { tag: 'div', make: startClient, draw(node, p, kids, act) {
    setStyle(node, { display: 'flex', flexDirection: 'column', flexShrink: 0, overflow: 'hidden', maxWidth: '100%', minHeight: 0, position: 'relative', width: sized(p.width, 'ch'), height: sized(p.height, 'lh'), flexGrow: p.flexGrow, ...(/%$/.test(p.height) && { flex: '1 1 0' }) })
    node.say = value => act(p.key, 'post', value); node.start(p)
  } },
}
// A box without a gap of its own leaves some room around fields and buttons, unless what follows has a margin.
const isControl = one => one.type === 'Input' || one.type === 'Select' || one.type === 'Button' && !one.props.plain, isSeen = one => typeof one !== 'object' || one.props?.display !== 'none' && one.props?.position !== 'absolute'
const holdsControl = one => isControl(one) || one.type === 'Box' && listOf(one.children).some(kid => holdsControl(kid) && isSeen(kid))
function roomsOf(p, kids) {
  const isColumn = p.flexDirection === 'column', needs = isColumn ? holdsControl : isControl, seen = kids.filter(isSeen), rooms = new Map()
  if (((isColumn ? p.rowGap : p.columnGap) ?? p.gap) === undefined) seen.forEach((one, at) => {
    const next = seen[at + 1], margin = next && ((isColumn ? next.props?.marginTop ?? next.props?.marginY : next.props?.marginLeft ?? next.props?.marginX) ?? next.props?.margin)
    if (next && !margin && (needs(one) || needs(next))) rooms.set(one, isColumn ? 'down' : 'across')
  })
  return rooms
}
function patch(parent, kids, act, rooms) {
  let at = parent.firstChild
  for (const kid of listOf(kids)) {
    const isText = typeof kid !== 'object', p = kid.props ?? {}, kind = isText ? undefined : KINDS[kid.type]
    if (!isText && !kind) continue
    const tag = isText ? '' : typeof kind.tag === 'function' ? kind.tag(p) : kind.tag, name = isText ? '#' : `${kid.type} ${tag} ${p.key ?? ''}`
    let node = at
    while (node && node.name_ !== name) node = p.key === undefined ? null : node.nextSibling
    if (node && node === at) at = at.nextSibling
    else {
      if (!node) { node = isText ? document.createTextNode('') : document.createElement(tag); node.name_ = name; if (!isText) kind.make?.(node, p) }
      parent.insertBefore(node, at)
    }
    if (!isText) { node.dataset.room = rooms?.get(kid) ?? ''; kind.draw(node, p, listOf(kid.children), act) }
    else if (node.data !== String(kid)) node.data = String(kid)
  }
  while (at) { const next = at.nextSibling; at.remove(); at = next }
}

// The pointer on one box lights all with the same scope.
let lit = new Set(), under = []
function restyle(node) {
  const { hover, plain } = node, isOn = hover && (hover.scope === undefined ? under.includes(node) : lit.has(hover.scope))
  setStyle(node, !isOn ? plain : { ...plain, ...(hover.display && { display: hover.display }), ...(hover.backgroundColor && { backgroundColor: colorOf(hover.backgroundColor) }), ...(hover.borderColor && plain.border && { border: plain.border.replace(/(#|rgb|hsl).*/, colorOf(hover.borderColor)) }) })
}
document.addEventListener('pointerover', e => {
  under = e.composedPath(); const now = new Set(under.map(node => node.hover?.scope).filter(Boolean))
  lit = now; document.querySelectorAll('.drawn div').forEach(node => { if (node.hover) restyle(node) })
})

// A part that draws by itself, such as a list to drag in: its text makes a function (props, surface) => tree, as in Claude.
function startClient(node) {
  let draw, source, props, state, on = {}, timers = [], waits = false
  const h = (type, given, ...kids) => typeof type === 'function' ? type({ ...given, children: kids }) : { type, props: given ?? {}, children: kids }
  const char = Object.assign(document.createElement('i'), { style: 'position:absolute;visibility:hidden;width:10ch;height:1lh' }), body = Object.assign(document.createElement('div'), { style: 'display:flex;flex-direction:column;flex:1 1 0;min-height:1lh;--row:1lh' })
  node.append(char, body)
  const units = () => { const { width, height } = char.getBoundingClientRect(); return { x: width / 10 || 7.5, y: height || 20 } }
  const surface = {
    elements: Object.fromEntries(['Box', 'Text', 'Svg', 'Button', 'Input', 'Select'].map(one => [one, one])),
    get state() { return state }, setState(next) { state = next; soon() },
    get columns() { return node.clientWidth / units().x }, get rows() { return node.clientHeight / units().y },
    beneath: [], get isWindowFocused() { return document.hasFocus() }, isMotionReduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    every(ms, work) { const one = setInterval(() => node.isConnected ? work() : timers.forEach(clearInterval), ms); timers.push(one); return () => clearInterval(one) },
    onPointer(hear) { on.pointer = hear }, onKey(hear) { on.key = hear; node.tabIndex = 0 }, post(value) { node.say(value) },
  }
  const now = () => { waits = false; if (draw) patch(body, [draw(props, surface)], () => undefined) }
  const soon = () => { if (!waits) { waits = true; requestAnimationFrame(now) } }
  const point = type => e => {
    if (!on.pointer) return
    const box = node.getBoundingClientRect(), { x, y } = units(), fine = { x: (e.clientX - box.left) / x, y: (e.clientY - box.top) / y }
    if (type === 'down') { e.preventDefault(); node.setPointerCapture(e.pointerId); if (on.key) node.focus({ preventScroll: true }) } // the click gives no focus by itself then
    const button = type === 'move' ? e.buttons & 1 ? 'left' : undefined : ['left', 'middle', 'right'][e.button]
    on.pointer({ type, x: Math.floor(fine.x), y: Math.floor(fine.y), fine, ...(button && type !== 'enter' && type !== 'leave' && { button }) })
  }
  for (const type of ['down', 'move', 'up', 'enter', 'leave']) node.addEventListener(`pointer${type}`, point(type))
  // As Claude hands them on, and F1 to F12 as well.
  const NAMES = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown', Enter: 'return', Backspace: 'backspace', Delete: 'delete', ' ': 'space' }
  node.addEventListener('keydown', e => {
    const key = NAMES[e.key] ?? (/^F\d+$/.test(e.key) ? e.key.toLowerCase() : [...e.key].length === 1 ? e.key : undefined)
    if (e.target !== node || !key || !on.key) return
    e.preventDefault(); on.key({ key, ...(e.ctrlKey && { ctrl: true }), ...(e.shiftKey && { shift: true }), ...((e.metaKey || e.altKey) && { meta: true }) })
  })
  new ResizeObserver(soon).observe(node)
  node.start = p => {
    if (p.source !== source) { timers.forEach(clearInterval); timers = []; on = {}; draw = new Function('h', `return (${source = p.source})()`)(h) }
    props = p.props; now()
  }
}
return patch
})()
