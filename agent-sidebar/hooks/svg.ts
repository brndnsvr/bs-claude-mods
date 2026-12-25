// The agent map as one SVG document: pure, so a test can read it.
// Colors come from the theme a mod set (per mode), else from a neutral
// palette that follows the app's light or dark mode.
import type { AgentNode, MainAgent, Message, Palette } from '../types'
import { SHOW_FOR, labelOf } from './messages.js'

export type Layout = 'fan' | 'list'

type Tokens = {
  card: string
  cardActive: string
  line: string
  text: string
  muted: string
  accent: string
  success: string
  warning: string
  danger: string
  pro: string
}

const FALLBACK: { dark: Tokens; light: Tokens } = {
  dark: {
    card: '#2b2b29',
    cardActive: '#32312e',
    line: '#4a4945',
    text: '#ecebe6',
    muted: '#9b9a94',
    accent: '#d97757',
    success: '#7fb77e',
    warning: '#e0b252',
    danger: '#e06c66',
    pro: '#a993e0',
  },
  light: {
    card: '#ffffff',
    cardActive: '#faf8f3',
    line: '#d6d4cc',
    text: '#1f1e1b',
    muted: '#6f6d66',
    accent: '#c6613f',
    success: '#3f8f4f',
    warning: '#a87a12',
    danger: '#c2453f',
    pro: '#7356c4',
  },
}

const pick = (t: Record<string, string>, keys: string[], fallback: string) => {
  for (const k of keys) if (typeof t[k] === 'string' && /^#[0-9a-fA-F]{6}$/.test(t[k])) return t[k]
  return fallback
}

/** Read a theme mod's tokens for one mode; the gray scale runs light (0) to dark (900). */
export function tokensFrom(t: Record<string, string> | null, mode: 'dark' | 'light'): Tokens {
  const f = FALLBACK[mode]
  if (!t) return f
  const dark = mode === 'dark'
  return {
    card: pick(t, dark ? ['gray-850', 'gray-860'] : ['gray-0', 'gray-10'], f.card),
    cardActive: pick(t, dark ? ['gray-800', 'gray-810'] : ['gray-20', 'gray-30'], f.cardActive),
    line: pick(t, dark ? ['gray-700', 'gray-750'] : ['gray-200', 'gray-250'], f.line),
    text: pick(t, dark ? ['gray-50', 'gray-0'] : ['gray-900', 'gray-850'], f.text),
    muted: pick(t, dark ? ['gray-450', 'gray-400'] : ['gray-550', 'gray-600'], f.muted),
    accent: pick(t, ['role-accent-450', 'role-accent-fill'], f.accent),
    success: pick(t, ['role-success-450', 'role-success-fill'], f.success),
    warning: pick(t, ['role-warning-450', 'role-warning-fill'], f.warning),
    danger: pick(t, ['role-danger-450', 'role-danger-fill'], f.danger),
    pro: pick(t, ['role-pro-450', 'role-pro-fill'], f.pro),
  }
}

const vars = (k: Tokens) =>
  `--card:${k.card};--card-on:${k.cardActive};--line:${k.line};--text:${k.text};--muted:${k.muted};` +
  `--accent:${k.accent};--ok:${k.success};--warn:${k.warning};--bad:${k.danger};--pro:${k.pro};`

/** CSS custom properties for whichever modes the palette covers. */
export function paletteCss(p: Palette | null): string {
  const dark = p?.dark ?? null
  const light = p?.light ?? null
  // A theme made for one mode draws in that mode whatever the app shows.
  if (dark && !light) return `svg{${vars(tokensFrom(dark, 'dark'))}}`
  if (light && !dark) return `svg{${vars(tokensFrom(light, 'light'))}}`
  return (
    `svg{${vars(tokensFrom(light, 'light'))}}` +
    `@media (prefers-color-scheme: dark){svg{${vars(tokensFrom(dark, 'dark'))}}}`
  )
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const clip = (s: string, n: number) => {
  const chars = Array.from(s)
  return chars.length > n ? `${chars.slice(0, Math.max(1, n - 1)).join('')}\u2026` : s
}

type Placed = { node: AgentNode | null; x: number; y: number; w: number; depth: number; parent: Placed | null }

const NODE_H = 46
/** Between one message lane and the next. */
const LANE = 12
/** How wide a lane's hover target is; under LANE, so neighbours never overlap. */
const HIT = 10

/** Children by parent, oldest first; an orphan hangs off main. */
function childrenOf(agents: AgentNode[]) {
  const ids = new Set(agents.map(a => a.id))
  const kids = new Map<string | null, AgentNode[]>()
  for (const a of [...agents].sort((x, y) => x.startTime - y.startTime)) {
    const key = a.parentId && ids.has(a.parentId) ? a.parentId : null
    kids.set(key, [...(kids.get(key) ?? []), a])
  }
  return kids
}

/** The least room a card gets in a row, so its name reads at full size. */
const SLOT_MIN = 160
/** Beside a fan's cards, before any arrow needs more. */
const SIDE = 3 * LANE

type Placement = {
  placed: Placed[]
  w: number
  h: number
  /** Where the cards end; a list's lanes run right of it. */
  rail: number
}

const leafCount = (kids: Map<string | null, AgentNode[]>, id: string | null): number =>
  (kids.get(id) ?? []).reduce((n, c) => n + leafCount(kids, c.id), 0) || 1

/** Side by side while every card has room for its name at this width, else one under another. */
export const layoutFor = (agents: AgentNode[], width: number): Layout =>
  leafCount(childrenOf(agents), null) * SLOT_MIN + 2 * SIDE <= width ? 'fan' : 'list'

function placeFan(agents: AgentNode[], lanes: number, width: number): Placement {
  const kids = childrenOf(agents)
  const total = leafCount(kids, null)
  const slot = Math.max(SLOT_MIN, Math.min(240, Math.floor((width - 2 * SIDE) / total)))
  // Lanes run above each row of cards; there is always room for three, so the
  // first messages move nothing.
  const top = Math.max(3, lanes) * LANE + 4
  const GAP_Y = Math.max(104, NODE_H + top + 10)
  const w = Math.max(width, total * slot + 2 * Math.max(SIDE, (lanes - 1) * LANE))
  const offset = (w - total * slot) / 2
  const placed: Placed[] = []
  let maxDepth = 0
  const walk = (node: AgentNode | null, depth: number, from: number, parent: Placed | null) => {
    const span = leafCount(kids, node?.id ?? null)
    const nw = node === null ? 220 : slot - 14
    const p: Placed = {
      node,
      x: offset + (from + span / 2) * slot - nw / 2,
      y: top + depth * GAP_Y,
      w: nw,
      depth,
      parent,
    }
    placed.push(p)
    maxDepth = Math.max(maxDepth, depth)
    let at = from
    for (const c of kids.get(node?.id ?? null) ?? []) {
      walk(c, depth + 1, at, p)
      at += leafCount(kids, c.id)
    }
  }
  walk(null, 0, 0, null)
  return { placed, w, h: top + maxDepth * GAP_Y + NODE_H + 16, rail: w }
}

function placeList(agents: AgentNode[], lanes: number, width: number): Placement {
  const kids = childrenOf(agents)
  const ROW = 58
  const indent = width < 360 ? 16 : 28
  const placed: Placed[] = []
  const walk = (node: AgentNode | null, depth: number, parent: Placed | null) => {
    const p: Placed = { node, x: 8 + Math.min(depth, 6) * indent, y: 8 + placed.length * ROW, w: 0, depth, parent }
    placed.push(p)
    for (const c of kids.get(node?.id ?? null) ?? []) walk(c, depth + 1, p)
  }
  walk(null, 0, null)
  // Room for the first arrows is always there, so they move nothing; a busier
  // map takes it from the cards, down to a width that still holds a name.
  const lanesW = Math.max(width < 480 ? 38 : 86, lanes * LANE + 14)
  const rail = Math.max(width - lanesW, Math.max(...placed.map(p => p.x)) + 128)
  for (const p of placed) p.w = rail - 8 - p.x
  return { placed, w: rail + lanesW, h: 8 + placed.length * ROW + 4, rail }
}

function edgePath(p: Placed, layout: Layout): string {
  const par = p.parent!
  if (layout === 'fan') {
    const x1 = par.x + par.w / 2
    const y1 = par.y + NODE_H
    const x2 = p.x + p.w / 2
    const y2 = p.y
    const my = (y1 + y2) / 2
    return `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2}`
  }
  const x1 = par.x + 14
  const y1 = par.y + NODE_H
  const x2 = p.x
  const y2 = p.y + NODE_H / 2
  return `M${x1},${y1} L${x1},${y2 - 8} Q${x1},${y2} ${x1 + 8},${y2} L${x2},${y2}`
}

const statusColor = (s: AgentNode['status']) =>
  s === 'running' ? 'var(--accent)' : s === 'failed' ? 'var(--bad)' : s === 'done' ? 'var(--ok)' : 'var(--muted)'

/**
 * One preview at a time, by CSS alone: the arrow under the pointer, else the
 * one with the focus. A hovered or focused arrow outstays its ten seconds.
 */
const messageCss = (count: number) =>
  `.message{fill:none;stroke:var(--warn);stroke-width:2;stroke-linejoin:round;cursor:help;outline:none}` +
  `.tipward{fill:var(--warn);stroke:none}` +
  `.signal{stroke-dasharray:4 8;stroke-linecap:round;animation:signal .28s linear infinite}` +
  `@keyframes signal{to{stroke-dashoffset:-12}}` +
  `.message:hover,.message:focus-visible{visibility:visible!important}` +
  `.message:hover .signal,.message:focus-visible .signal{stroke-width:3.4}` +
  // Said in CSS, as the desktop app drops the attribute. A preview that took
  // the pointer would take it off its own arrow, and close.
  `.message,.tip{pointer-events:none}.hit{pointer-events:visibleStroke}` +
  `.tip{visibility:hidden}` +
  Array.from({ length: count }, (_, i) => `:where(#m${i}:focus-visible)~.tip:where(#t${i})`).join() +
  `{visibility:visible}` +
  `.message:hover~.tip{visibility:hidden}` +
  Array.from({ length: count }, (_, i) => `#m${i}:hover~#t${i}`).join() +
  `{visibility:visible}` +
  `.tc{fill:var(--card-on);stroke:var(--warn);stroke-width:1}` +
  `.to{font-size:13px;font-weight:600;fill:var(--warn)}` +
  `.lb{font-size:9.5px;font-weight:600;letter-spacing:.8px;fill:var(--muted)}` +
  `.bd{font-size:12px;fill:var(--text)}`

type Route = { from: Placed; to: Placed; message: Message; path: string; hit: number; run: string; tipAt: { x: number; y: number } }

/** Unnamed agents share a type (`Explore`), so their task tells them apart. */
const nameOf = (p: Placed) => (p.node ? clip(labelOf(p.node), 40) : 'main')

/**
 * One lane per message, outside the cards: the shortest run nearest them, a
 * reply on a lane of its own. Lanes and hit widths are in drawing units, so
 * the hover targets stay apart at any size.
 */
function routesOf(placed: Placed[], messages: Message[], layout: Layout, w: number, rail: number): Route[] {
  const byId = new Map(placed.map(p => [p.node?.id ?? 'main', p]))
  const axis = (p: Placed) => (layout === 'list' ? p.y : p.x + p.w / 2)
  const runs = messages
    .flatMap(message => {
      const from = byId.get(message.from)
      const to = byId.get(message.to)
      return from && to && from !== to ? [{ from, to, message }] : []
    })
    .sort((a, b) => Math.abs(axis(a.from) - axis(a.to)) - Math.abs(axis(b.from) - axis(b.to)))

  // On each card the innermost lane leaves nearest its peer, so lanes nest
  // instead of crossing.
  const portsOf = (card: Placed) => {
    const before: number[] = []
    const after: number[] = []
    runs.forEach(({ from, to }, lane) => {
      if (card === from) (axis(to) < axis(card) ? before : after).push(lane)
      else if (card === to) (axis(from) < axis(card) ? before : after).push(lane)
    })
    return [...before, ...after.reverse()]
  }
  const port = (card: Placed, lane: number) => {
    const lanes = portsOf(card)
    const spacing = Math.min(LANE, (layout === 'fan' ? card.w - 32 : 34) / Math.max(1, lanes.length - 1))
    return { offset: (lanes.indexOf(lane) - (lanes.length - 1) / 2) * spacing, spacing }
  }

  return runs.map(({ from: a, to: b, message }, lane) => {
    const start = port(a, lane)
    const end = port(b, lane)
    // Stubs at a crowded card share its edge; the long run has a lane to itself.
    const hit = Math.min(HIT, start.spacing * 0.85, end.spacing * 0.85)
    if (layout === 'list') {
      const x = rail + 7 + lane * LANE
      const y1 = a.y + NODE_H / 2 + start.offset
      const y2 = b.y + NODE_H / 2 + end.offset
      const dir = Math.sign(y2 - y1)
      const path =
        `M${a.x + a.w},${y1} H${x - 6} q6,0 6,${6 * dir} V${y2 - 6 * dir} ` +
        `q0,${6 * dir} -6,${6 * dir} H${b.x + b.w + 1}`
      const run = `M${x},${y1 + 6 * dir} V${y2 - 6 * dir}`
      return { from: a, to: b, message, path, hit, run, tipAt: { x: rail - 8, y: (y1 + y2) / 2 } }
    }
    const x1 = a.x + a.w / 2 + start.offset
    const x2 = b.x + b.w / 2 + end.offset
    const y1 = a.y - 10 - lane * LANE
    const y2 = b.y - 10 - lane * LANE
    // A run between rows goes round by the empty side margin.
    const inset = 5 + (runs.length - 1 - lane) * LANE
    const side = x1 + x2 < w ? inset : w - inset
    const across = y1 === y2 ? '' : ` H${side} V${y2}`
    const path = `M${x1},${a.y} V${y1}${across} H${x2} V${b.y - 1}`
    const run = `M${x1},${y1}${across} H${x2}`
    return { from: a, to: b, message, path, hit, run, tipAt: { x: (x1 + x2) / 2, y: Math.max(y1, y2) } }
  })
}

/** Width of a line of the preview's 12px text, near enough to wrap by. */
const measure = (s: string): number =>
  Array.from(s).reduce((n, c) => {
    const code = c.codePointAt(0)!
    // Arrows, symbols and emoji are drawn wide; CJK a little less.
    if (code >= 0x1f000 || (code >= 0x2190 && code < 0x2e80)) return n + 16
    if (code >= 0x2e80) return n + 12.5
    if (/[A-Z@%&MWmw]/.test(c)) return n + 9
    return n + (/[iljtfrI.,:;'|!()[\] ]/.test(c) ? 4 : 7)
  }, 0)

/** Wrap to at most `max` lines, the last one marked where text was left out. */
export function wrap(text: string, width: number, max: number): string[] {
  const lines: string[] = []
  let line = ''
  const words = text.split(' ').flatMap(word => {
    // A word wider than the card (a path, a URL) breaks where it must.
    const parts: string[] = []
    let part = ''
    for (const c of Array.from(word)) {
      if (part && measure(part + c) > width) {
        parts.push(part)
        part = ''
      }
      part += c
    }
    return [...parts, part]
  })
  for (const word of words) {
    const joined = line ? `${line} ${word}` : word
    if (line && measure(joined) > width) {
      lines.push(line)
      line = word
    } else line = joined
  }
  if (line) lines.push(line)
  if (lines.length <= max) return lines
  let last = Array.from(lines[max - 1]!)
  while (last.length > 1 && measure(`${last.join('')}\u2026`) > width) last = last.slice(0, -1)
  return [...lines.slice(0, max - 1), `${last.join('').trimEnd()}\u2026`]
}

const TIP_LINE = 16
const TIP_PAD = 12
/** Everything in a preview but its body lines: padding, route, two labels. */
const TIP_FRAME = 2 * TIP_PAD + 2 * TIP_LINE + 2 * 22
/** Height a map with messages has at least, so even a small one shows most of an excerpt. */
const TIP_MIN = TIP_FRAME + 8 * TIP_LINE + 16

/**
 * A route's preview, drawn inside the map and kept within it. `zoom` undoes
 * the shrinking of a wide map, so the text reads at its own size.
 */
function previewOf(r: Route, i: number, layout: Layout, w: number, h: number, zoom: number): string {
  const tw = Math.min(330, (w - 16) / zoom)
  const inner = tw - 2 * TIP_PAD
  const room = Math.max(4, Math.floor((h / zoom - 16 - TIP_FRAME) / TIP_LINE))
  const task = r.from.node?.assignment
  const wanted = wrap(r.message.text, inner, room - (task ? 2 : 0))
  const taskLines = task ? wrap(task, inner, room - wanted.length) : []

  let y = TIP_PAD - 5
  const out: string[] = []
  // Both ends stay readable: a pair too long for one line takes two.
  const pair = [nameOf(r.from), `\u2192 ${nameOf(r.to)}`]
  const oneLine = measure(pair.join(' ')) * 1.12 <= inner
  for (const line of oneLine ? [pair.join(' ')] : pair) {
    y += TIP_LINE
    out.push(`<text x="${TIP_PAD}" y="${y}" class="to">${esc(wrap(line, inner / 1.12, 1)[0] ?? '')}</text>`)
  }
  const block = (label: string, lines: string[]) => {
    y += 22
    out.push(`<text x="${TIP_PAD}" y="${y}" class="lb">${label}</text>`)
    for (const line of lines) {
      y += TIP_LINE
      out.push(`<text x="${TIP_PAD}" y="${y}" class="bd">${esc(line)}</text>`)
    }
  }
  if (taskLines.length) block('SENDER\u2019S TASK', taskLines)
  block('LATEST MESSAGE', wanted)
  const th = y + TIP_PAD

  const within = (at: number, size: number, room: number) => Math.max(8, Math.min(at, room - size - 8))
  const list = layout === 'list'
  const x = within(list ? r.tipAt.x - tw * zoom : r.tipAt.x - (tw * zoom) / 2, tw * zoom, w)
  const top = within(list ? r.tipAt.y - (th * zoom) / 2 : r.tipAt.y + 10, th * zoom, h)
  return (
    `<g id="t${i}" class="tip">` +
    // Any key, Escape included, puts away a preview opened by focus (a drawing
    // cannot tell one key from another), until the arrow is reached again.
    `<set attributeName="display" to="none" begin="m${i}.keydown" end="m${i}.focusin;m${i}.mouseover"/>` +
    `<g transform="translate(${round(x)} ${round(top)}) scale(${zoom})">` +
    `<rect width="${round(tw)}" height="${th}" rx="10" class="tc"/>${out.join('')}</g></g>`
  )
}

const round = (n: number) => Math.round(n * 100) / 100

export type Traffic = {
  messages: Message[]
  /** When this drawing is made: an arrow drawn late leaves on time all the same. */
  now: number
  /** The room the map is shown in, in pixels: it is drawn to fill this at full size. */
  width: number
}

/**
 * The size to show a drawing at. The app must be told: it gives a drawing in a
 * frame that names no size 300 by 150, however large the pane.
 */
export function sizeOf(source: string, width: number): { width: number; height: number } {
  const [, w, h] = source.match(/viewBox="0 0 (\d+) (\d+)"/) ?? []
  const shown = Math.min(width, Number(w))
  return { width: shown, height: Math.ceil((shown * Number(h)) / Number(w)) }
}

/** The whole drawing. Same inputs, same string, so a redraw that changes nothing restarts no animation. */
export function buildSvg(
  main: MainAgent,
  agents: AgentNode[],
  palette: Palette | null,
  layout: Layout,
  { messages, now, width }: Traffic = { messages: [], now: 0, width: 600 },
): string {
  const ids = new Set(['main', ...agents.map(a => a.id)])
  const shown = messages.filter(m => m.from !== m.to && ids.has(m.from) && ids.has(m.to))
  const { placed, w, h: mapH, rail } = (layout === 'fan' ? placeFan : placeList)(agents, shown.length, width)
  const routes = routesOf(placed, shown, layout, w, rail)
  // Only a crowded map in a small pane is shown smaller than it is drawn.
  const zoom = Math.max(1, w / width)
  const h = routes.length ? Math.max(mapH, TIP_MIN * zoom) : mapH
  const mainActive = main.phase !== 'ready' || agents.some(a => a.status === 'running')
  const parts: string[] = []

  // Links first, under the cards.
  placed.forEach((p, i) => {
    if (!p.parent || !p.node) return
    const id = `${layout}-e${i}`
    const on = p.node.status === 'running'
    parts.push(`<path id="${id}" d="${edgePath(p, layout)}" class="link${on ? ' on' : ''}"/>`)
    if (on) {
      parts.push(`<path d="${edgePath(p, layout)}" class="flow"/>`)
      for (const [begin, dur] of [['0s', '1.6s'], ['0.55s', '1.6s'], ['1.1s', '1.6s']] as const) {
        parts.push(
          `<circle r="3.2" opacity="0" class="pk down"><animateMotion dur="${dur}" begin="${begin}" repeatCount="indefinite" calcMode="spline" keyPoints="0;1" keyTimes="0;1" keySplines="0.4 0 0.6 1"><mpath href="#${id}"/></animateMotion>` +
            `<animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.15;0.8;1" dur="${dur}" begin="${begin}" repeatCount="indefinite"/></circle>`,
        )
      }
      parts.push(
        `<circle r="2.6" opacity="0" class="pk up"><animateMotion dur="2.3s" begin="0.8s" repeatCount="indefinite" calcMode="spline" keyPoints="1;0" keyTimes="0;1" keySplines="0.4 0 0.6 1"><mpath href="#${id}"/></animateMotion>` +
          `<animate attributeName="opacity" values="0;0.9;0.9;0" keyTimes="0;0.15;0.8;1" dur="2.3s" begin="0.8s" repeatCount="indefinite"/></circle>`,
      )
    }
  })

  for (const p of placed) {
    const isMain = p.node === null
    const status = isMain ? (mainActive ? 'running' : 'idle') : p.node!.status
    const active = status === 'running'
    const title = isMain ? 'main' : p.node!.title
    const sub = isMain ? main.model : p.node!.detail
    const room = p.w - 40
    const fading = !isMain && !active && p.node!.fading === true
    const cls = `node${active ? ' on' : ''}${!isMain && !active ? ' rest' : ''}${fading ? ' fade' : ''}${isMain ? ' main' : ''}`
    const cx = p.x + 16
    const cy = p.y + NODE_H / 2
    parts.push(
      `<g class="${cls}">` +
        `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${NODE_H}" rx="12" class="card"/>` +
        (active
          ? `<circle cx="${cx}" cy="${cy}" r="5" class="ring"><animate attributeName="r" values="5;12" dur="1.6s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.7;0" dur="1.6s" repeatCount="indefinite"/></circle>`
          : '') +
        `<circle cx="${cx}" cy="${cy}" r="4.5" fill="${statusColor(status)}"/>` +
        `<text x="${p.x + 30}" y="${p.y + 19}" class="t">${esc(clip(title, Math.floor(room / 7.4)))}</text>` +
        `<text x="${p.x + 30}" y="${p.y + 35}" class="s">${esc(clip(sub, Math.floor(room / 6.5)))}</text>` +
        `</g>`,
    )
  }

  if (routes.length) {
    parts.push(
      `<defs><marker id="arrow" viewBox="0 0 8 8" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8" refX="8" refY="4" orient="auto"><path class="tipward" d="M0,0 L8,4 L0,8 Z"/></marker></defs>`,
    )
    routes.forEach((r, i) => {
      const left = Math.max(0, r.message.time + SHOW_FOR - now) / 1000
      parts.push(
        `<g id="m${i}" class="message" tabindex="0" aria-label="${esc(`${nameOf(r.from)} \u2192 ${nameOf(r.to)}: ${r.message.text}`)}">` +
          // Named by its message: the same words sent again are a new arrow, with ten seconds of its own.
          `<set id="s${i}-${r.message.time}" attributeName="visibility" to="hidden" begin="${left}s" fill="freeze"/>` +
          `<path d="${r.path}" stroke="transparent" stroke-width="${round(r.hit)}" class="hit"/>` +
          `<path d="${r.run}" stroke="transparent" stroke-width="${HIT}" class="hit"/>` +
          `<path d="${r.path}" opacity=".35"/>` +
          `<path class="signal" d="${r.path}" marker-end="url(#arrow)"/></g>`,
      )
    })
    // Previews last, over every arrow.
    routes.forEach((r, i) => parts.push(previewOf(r, i, layout, w, h, zoom)))
  }

  const css =
    paletteCss(palette) +
    `text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}` +
    `.t{font-size:13.5px;font-weight:600;fill:var(--text)}` +
    `.s{font-size:12px;fill:var(--muted)}` +
    `.card{fill:var(--card);stroke:var(--line);stroke-width:1}` +
    `.node.on .card{fill:var(--card-on);stroke:var(--accent);stroke-width:1.4;filter:url(#glow)}` +
    `.node.main .card{stroke-width:1.4}` +
    `.node.rest{opacity:.6}` +
    `.node.fade{opacity:.32}` +
    `.ring{fill:none;stroke:var(--accent);stroke-width:1.5}` +
    `.link{fill:none;stroke:var(--line);stroke-width:1.4}` +
    `.link.on{stroke:var(--accent);stroke-opacity:.35;stroke-width:2}` +
    `.flow{fill:none;stroke:var(--accent);stroke-width:2;stroke-dasharray:3 9;stroke-linecap:round;animation:flow 0.9s linear infinite}` +
    `.pk.down{fill:var(--accent);filter:url(#glow)}` +
    `.pk.up{fill:var(--ok);filter:url(#glow)}` +
    `@keyframes flow{to{stroke-dashoffset:-12}}` +
    (routes.length ? messageCss(routes.length) : '') +
    `@media (prefers-reduced-motion: reduce){.flow,.signal{animation:none}.pk,.ring{display:none}}`

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.ceil(w)} ${Math.ceil(h)}" width="${Math.ceil(w)}" height="${Math.ceil(h)}" preserveAspectRatio="xMidYMin meet">` +
    `<defs><filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>` +
    `<style>${css}</style>` +
    parts.join('') +
    `</svg>`
  )
}
