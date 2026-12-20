// The agent map as one SVG document: pure, so a test can read it.
// Colors come from the theme a mod set (per mode), else from a neutral
// palette that follows the app's light or dark mode.
import type { AgentNode, MainAgent, Palette } from '../types'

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

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, Math.max(1, n - 1))}\u2026` : s)

type Placed = { node: AgentNode | null; x: number; y: number; w: number; depth: number; parent: Placed | null }

const NODE_H = 46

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

function placeFan(agents: AgentNode[]): { placed: Placed[]; w: number; h: number } {
  const kids = childrenOf(agents)
  const SLOT = 196
  const GAP_Y = 104
  const leaves = (id: string | null): number => {
    const k = kids.get(id) ?? []
    return k.length === 0 ? 1 : k.reduce((n, c) => n + leaves(c.id), 0)
  }
  const total = leaves(null)
  const w = Math.max(total * SLOT, 380)
  const offset = (w - total * SLOT) / 2
  const placed: Placed[] = []
  let maxDepth = 0
  const walk = (node: AgentNode | null, depth: number, from: number, parent: Placed | null) => {
    const span = leaves(node?.id ?? null)
    const isMain = node === null
    const nw = isMain ? 220 : 176
    const p: Placed = {
      node,
      x: offset + (from + span / 2) * SLOT - nw / 2,
      y: 14 + depth * GAP_Y,
      w: nw,
      depth,
      parent,
    }
    placed.push(p)
    maxDepth = Math.max(maxDepth, depth)
    let at = from
    for (const c of kids.get(node?.id ?? null) ?? []) {
      walk(c, depth + 1, at, p)
      at += leaves(c.id)
    }
  }
  walk(null, 0, 0, null)
  return { placed, w, h: 14 + maxDepth * GAP_Y + NODE_H + 16 }
}

function placeList(agents: AgentNode[]): { placed: Placed[]; w: number; h: number } {
  const kids = childrenOf(agents)
  const W = 360
  const ROW = 58
  const INDENT = 24
  const placed: Placed[] = []
  let row = 0
  const walk = (node: AgentNode | null, depth: number, parent: Placed | null) => {
    const x = 8 + depth * INDENT
    const p: Placed = { node, x, y: 8 + row * ROW, w: W - x - 8, depth, parent }
    placed.push(p)
    row += 1
    for (const c of kids.get(node?.id ?? null) ?? []) walk(c, depth + 1, p)
  }
  walk(null, 0, null)
  return { placed, w: W, h: 8 + row * ROW + 4 }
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

/** The whole drawing. Same inputs, same string, so a redraw that changes nothing restarts no animation. */
export function buildSvg(main: MainAgent, agents: AgentNode[], palette: Palette | null, layout: Layout): string {
  const { placed, w, h } = layout === 'fan' ? placeFan(agents) : placeList(agents)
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
    const chars = Math.floor((p.w - 34) / 6.6)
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
        `<text x="${p.x + 30}" y="${p.y + 19}" class="t">${esc(clip(title, chars))}</text>` +
        `<text x="${p.x + 30}" y="${p.y + 35}" class="s">${esc(clip(sub, chars + 4))}</text>` +
        `</g>`,
    )
  }

  const css =
    paletteCss(palette) +
    `text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}` +
    `.t{font-size:12.5px;font-weight:600;fill:var(--text)}` +
    `.s{font-size:11px;fill:var(--muted)}` +
    `.card{fill:var(--card);stroke:var(--line);stroke-width:1}` +
    `.node.on .card{fill:var(--card-on);stroke:var(--accent);stroke-width:1.4;filter:url(#glow)}` +
    `.node.main .card{stroke-width:1.4}` +
    `.node.rest{opacity:.42}` +
    `.node.fade{opacity:.16}` +
    `.ring{fill:none;stroke:var(--accent);stroke-width:1.5}` +
    `.link{fill:none;stroke:var(--line);stroke-width:1.4}` +
    `.link.on{stroke:var(--accent);stroke-opacity:.35;stroke-width:2}` +
    `.flow{fill:none;stroke:var(--accent);stroke-width:2;stroke-dasharray:3 9;stroke-linecap:round;animation:flow 0.9s linear infinite}` +
    `.pk.down{fill:var(--accent);filter:url(#glow)}` +
    `.pk.up{fill:var(--ok);filter:url(#glow)}` +
    `@keyframes flow{to{stroke-dashoffset:-12}}` +
    `@media (prefers-reduced-motion: reduce){.flow{animation:none}}`

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.ceil(w)} ${Math.ceil(h)}" width="${Math.ceil(w)}" height="${Math.ceil(h)}" preserveAspectRatio="xMidYMin meet">` +
    `<defs><filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>` +
    `<style>${css}</style>` +
    parts.join('') +
    `</svg>`
  )
}
