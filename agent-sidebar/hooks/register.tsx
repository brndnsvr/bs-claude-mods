// agent-sidebar: a right sidebar for Claude Code.
// Bordered cards (Workspace, Agent, Agents), docked beside
// the transcript in fullscreen; a one-line strip when seated inline. The
// Agents card is a live map of main and its subagents: an animated SVG on the
// desktop, editor and mobile apps, a text tree in the terminal.
import { atom, read, update } from 'claude-code'
import type { AgentInfo, EngineInterface, Register, RenderChildren, SessionContextUsage } from 'claude-code'

import type { AgentNode, AgentState, Message, Palette, Sidebar, Status } from '../types'
import { age, ancestors, isFinished } from './age.js'
import { addMessage, ageMessages, excerpt, labelOf, recipient } from './messages.js'
import { buildSvg, layoutFor, sizeOf, type Traffic } from './svg.js'

const PANE = 'agent-sidebar'
const WIDTH = 34
/** How wide the desktop app draws one column of a pane, measured there; a map too wide for its pane is shrunk to fit. */
const PX = 9

// Theme keys, not hex: each surface paints them from the person's own theme
// (the terminal theme in the CLI; the app's theme, or a theme mod, on desktop).
const C = {
  workspace: 'merged',
  agent: 'suggestion',
  context: 'permission',
  value: 'text',
} as const

const EMPTY: Sidebar = {
  state: 'ready',
  model: '…',
  effort: null,
  repo: '…',
  branch: null,
  dirty: null,
  turns: 0,
  ctxTokens: null,
  ctxWindow: 0,
  ctxPercent: null,
  toolsTotal: 0,
  toolsMcp: 0,
  toolCalls: 0,
  lastTool: null,
}

const panel = atom({ plugin: 'agent-sidebar', key: 'panel' } as const, EMPTY)
const agentsAtom = atom({ plugin: 'agent-sidebar', key: 'agents' } as const, {} as Record<string, AgentNode>, {
  shape: 'agents-1',
})
const paletteAtom = atom({ plugin: 'agent-sidebar', key: 'palette' } as const, { dark: null, light: null } as Palette, {
  shape: 'palette-1',
})
const messagesAtom = atom({ plugin: 'agent-sidebar', key: 'messages' } as const, [] as Message[], {
  shape: 'messages-1',
})
const KEEP = 24

const quiet = <T,>(p: Promise<T>) => p.catch(() => undefined)

const statusOf = (a: AgentInfo): Status => {
  if (a.status === 'failed' || a.status === 'killed') return 'failed'
  if (a.status === 'completed') return 'done'
  if (a.status === 'idle') return 'idle'
  return 'running'
}

const firstLine = (t: string) => t.split('\n').find(l => l.trim())?.trim() ?? ''

/** Fold the engine's agent list into ours; agents it no longer lists stay, as done. */
async function syncAgents($: EngineInterface) {
  let list: AgentInfo[]
  try {
    list = await $.agent.list()
  } catch {
    return
  }
  const now = await $.clock.now()
  await quiet(
    update($, agentsAtom, prev => {
      const next: Record<string, AgentNode> = {}
      const seen = new Set<string>()
      for (const a of list) {
        seen.add(a.id)
        const old = prev[a.id]
        const status = statusOf(a)
        next[a.id] = {
          id: a.id,
          parentId: a.parentId ?? null,
          title: a.name ?? a.type,
          ...(a.name ? { name: a.name } : {}),
          ...(a.teammateId ? { address: a.teammateId } : {}),
          ...(old?.assignment ? { assignment: old.assignment } : {}),
          detail: firstLine(a.description || a.label),
          status,
          startTime: a.startTime,
          // An idle agent that ends has ended now, not when it went idle.
          endTime: status === 'running' ? null : old && (old.status === 'idle') === (status === 'idle') ? (old.endTime ?? now) : now,
          tokens: a.tokenCount,
          toolCalls: old?.toolCalls ?? 0,
          lastTool: old?.lastTool ?? null,
          ...(status !== 'running' && old?.fading ? { fading: true } : {}),
          ...(status !== 'running' && old?.hidden ? { hidden: true } : {}),
        }
      }
      for (const [id, old] of Object.entries(prev)) {
        if (!seen.has(id)) next[id] = old.status === 'running' || old.status === 'idle' ? { ...old, status: 'done', endTime: now } : old
      }
      const newest = Object.values(next)
        .sort((x, y) => y.startTime - x.startTime)
        .slice(0, KEEP)
        .map(a => a.id)
      // An older parent stays while anything under it does.
      const kept = new Set(newest.flatMap(id => [id, ...ancestors(next, id)]))
      // Aged here too, so a child that starts again brings back a parent that had left.
      const out = age(Object.fromEntries([...kept].map(id => [id, next[id]!])), now)
      return JSON.stringify(out) === JSON.stringify(prev) ? prev : out
    }),
  )
}

const touchAgent = ($: EngineInterface, id: string, fn: (a: AgentNode) => AgentNode) =>
  quiet(update($, agentsAtom, all => (all[id] ? { ...all, [id]: fn(all[id]) } : all)))

// The drawing each surface shows, by what it shows. A frame that gets the same
// source keeps its animations and an open preview; a new source starts over.
// One per surface: an older one drawn again would replay its arrows.
const drawn = new Map<string, { key: string; source: string }>()

function drawMap(slot: string, traffic: Traffic, draw: (t: Traffic) => string): string {
  const key = draw({ ...traffic, now: 0 })
  const last = drawn.get(slot)
  if (last?.key === key) return last.source
  const source = draw(traffic)
  drawn.set(slot, { key, source })
  return source
}

const ago = (ms: number) => {
  const t = Math.max(0, Math.round(ms / 1000))
  return t < 60 ? `${t}s` : t < 3600 ? `${Math.floor(t / 60)}m ${t % 60}s` : `${Math.floor(t / 3600)}h ${Math.floor((t % 3600) / 60)}m`
}

const glyph: Record<Status, string> = { running: '◉', idle: '○', done: '●', failed: '✕' }
const keyColor: Record<Status, string> = { running: 'claude', idle: 'inactive', done: 'success', failed: 'error' }

/** Depth-first with the branch marks a text tree needs. */
function ordered(agents: AgentNode[]): { a: AgentNode; last: boolean[] }[] {
  const ids = new Set(agents.map(a => a.id))
  const kids = new Map<string | null, AgentNode[]>()
  for (const a of [...agents].sort((x, y) => x.startTime - y.startTime)) {
    const key = a.parentId && ids.has(a.parentId) ? a.parentId : null
    kids.set(key, [...(kids.get(key) ?? []), a])
  }
  const out: { a: AgentNode; last: boolean[] }[] = []
  const walk = (id: string | null, trail: boolean[]) => {
    const k = kids.get(id) ?? []
    k.forEach((a, i) => {
      const last = [...trail, i === k.length - 1]
      out.push({ a, last })
      walk(a.id, last)
    })
  }
  walk(null, [])
  return out
}

// Display-only state: a failed write must never get in the way of a turn.
const patch = ($: EngineInterface, part: Partial<Sidebar>) =>
  update($, panel, s => ({ ...s, ...part })).catch(() => undefined)

const setState = ($: EngineInterface, state: AgentState) => patch($, { state })

const fmtK = (n: number | null) =>
  n === null ? '—' : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n)

/**
 * Fill measured against the window the session actually compacts at, which
 * /context and the app's context meter use: a set auto-compact window (say
 * 400k on a 1M model) when there is one, else the model's own window.
 */
function contextFigures(c: SessionContextUsage): Pick<Sidebar, 'ctxTokens' | 'ctxWindow' | 'ctxPercent'> {
  const raw = c.breakdown?.rawMaxTokens
  const window = raw && raw > 0 && raw < c.window ? raw : c.window
  const tokens = c.tokens ?? null
  const percent = tokens === null ? (c.percent ?? null) : Math.round((tokens / window) * 100)
  return { ctxTokens: tokens, ctxWindow: window, ctxPercent: percent }
}

async function refresh($: EngineInterface) {
  const [model, turns, usage, cwd] = await Promise.all([
    $.session.model(),
    $.session.turns(),
    // A local estimate (no API calls) that also says which window the session
    // compacts at: a set auto-compact window is smaller than the model's own.
    $.session.usage({ breakdown: 'summary' }).catch(() => $.session.usage()),
    $.session.cwd(),
  ])

  let branch: string | null = null
  let dirty: number | null = null
  try {
    const b = await $.process.run(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], { timeoutMs: 3000 })
    if (b.exitCode === 0) {
      branch = b.stdout.trim()
      const s = await $.process.run(['git', 'status', '--porcelain'], { timeoutMs: 5000 })
      if (s.exitCode === 0) dirty = s.stdout.split('\n').filter(Boolean).length
    }
  } catch {
    // not a repo, or git unavailable: leave the git rows blank
  }

  await patch($, {
    model,
    turns,
    repo: cwd.split('/').filter(Boolean).pop() ?? cwd,
    branch,
    dirty,
    ...contextFigures(usage.context),
  })
}

export const register: Register = on => {
  // Keep whatever palette a theme mod sets, so the agent map wears it too.
  on('theme.set', async ($, e, next) => {
    const inputs = (e as { colors?: { inputs?: { dark?: Record<string, string>; light?: Record<string, string> } } })
      .colors?.inputs
    await quiet(update($, paletteAtom, () => ({ dark: inputs?.dark ?? null, light: inputs?.light ?? null })))
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    const started = await next(e)
    await syncAgents($)
    // A resumed agent keeps the task it began with.
    if (started.agentId && !e.resume) {
      const assignment = excerpt(e.prompt)
      if (assignment) await touchAgent($, started.agentId, a => ({ ...a, assignment }))
    }

    return started
  })

  // Every direct message passes here on its way out; only one that arrived draws an arrow.
  on('session.send', async ($, e, next) => {
    const sent = await next(e)
    // A plugin's own message has no agent behind it.
    if (!sent.isDelivered || (!e.agentId && e.origin.kind !== 'model')) return sent
    await quiet(
      (async () => {
        await syncAgents($)
        const agents = await read($, agentsAtom)
        const from = e.agentId ?? 'main'
        const to = recipient(e.to, agents)
        if (!to || from === to || (from !== 'main' && !agents[from])) return
        const m: Message = { from, to, text: excerpt(e.text), time: await $.clock.now() }
        await update($, messagesAtom, all => addMessage(all, m))
      })(),
    )

    return sent
  })

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'sidebar',
      description: 'Open the sidebar',
    })
    const tools = await $.tool.list()
    await patch($, {
      toolsTotal: tools.length,
      toolsMcp: tools.filter(t => t.mcp).length,
    })
    void refresh($)
    await syncAgents($)
    // The agent list has no event for every change (a background agent's
    // progress), so look again while anything runs; no change writes nothing.
    try {
      $.clock.every(1500, () => {
        void (async () => {
          const all = await read($, agentsAtom)
          if (Object.values(all).some(a => a.status === 'running')) await syncAgents($)
          const messages = await read($, messagesAtom)
          const finished = Object.values(all).some(isFinished)
          if (!finished && !messages.length) return
          const now = await $.clock.now()
          if (finished && age(all, now) !== all) await quiet(update($, agentsAtom, prev => age(prev, now)))
          if (ageMessages(messages, now) !== messages) await quiet(update($, messagesAtom, prev => ageMessages(prev, now)))
        })().catch(() => undefined)
      })
    } catch {
      // no timer here: the map still moves on every event
    }
    void $.ui.open({ id: PANE, title: 'Sidebar', columns: WIDTH })

    return next(e)
  })

  on('command.run', { command: 'sidebar' }, async $ => {
    drawn.clear()
    await refresh($)
    await $.ui.open({ id: PANE, title: 'Sidebar', columns: WIDTH })

    return { text: 'Sidebar opened.' }
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId) await touchAgent($, e.agentId, a => ({ ...a, status: 'running', endTime: null, fading: false, hidden: false }))
    else await setState($, 'thinking')

    return next(e)
  })

  // Effort can change mid-session; each main-agent step reports it.
  on('turn.step', async function* ($, e, next) {
    if (!e.agentId && e.effort !== undefined) await patch($, { effort: String(e.effort) })
    const stream = next(e)
    for await (const chunk of stream) yield chunk

    return await stream.result
  })

  on('tool.call', async ($, e, next) => {
    if (e.agentId) {
      const id = e.agentId
      await touchAgent($, id, a => ({ ...a, toolCalls: a.toolCalls + 1, lastTool: e.tool }))
      return next(e)
    }
    await update($, panel, s => ({
      ...s,
      state: 'working' as const,
      toolCalls: s.toolCalls + 1,
      lastTool: e.tool,
    })).catch(() => undefined)
    const ran = await next(e)
    await setState($, 'thinking')

    return ran
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId) await syncAgents($)
    else {
      await setState($, 'ready')
      await refresh($)
    }

    return done
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const table = $.ui.resolve(e)
    const { Box, Text } = table
    const s = await read($, panel)
    const agents = Object.values(await read($, agentsAtom)).filter(a => !a.hidden)
    const messages = await read($, messagesAtom)
    const now = await $.clock.now().catch(() => Date.now())
    const running = agents.filter(a => a.status === 'running').length

    const stateLabel = { ready: 'Ready', thinking: 'Thinking', working: 'Working' }[s.state]
    const stateColor = s.state === 'ready' ? 'success' : s.state === 'working' ? 'warning' : 'claude'
    const pct = s.ctxPercent ?? 0
    const ctxColor = pct >= 85 ? 'error' : pct >= 60 ? 'warning' : C.context

    // Inline (non-fullscreen): one compact strip instead of five tall cards.
    if (e.props.placement === 'inline') {
      return (
        <Box gap={1}>
          <Text color={stateColor}>● {stateLabel}</Text>
          <Text color={C.workspace}>{s.model}</Text>
          {s.effort && <Text dimColor>{s.effort}</Text>}
          <Text dimColor>·</Text>
          <Text color={C.agent}>{s.repo}</Text>
          {s.branch && <Text color={C.workspace}>⎇ {s.branch}</Text>}
          <Text dimColor>·</Text>
          <Text color={ctxColor}>{pct}%</Text>
          <Text dimColor>/ {fmtK(s.ctxWindow)}</Text>
        </Box>
      )
    }

    const inner = Math.max(10, e.props.bodyColumns - 4)

    const row = (k: string, v: string, color?: string) => (
      <Box justifyContent="space-between">
        <Text dimColor>{k}</Text>
        <Text color={color ?? C.value}>{v}</Text>
      </Box>
    )

    const card = (title: string, color: string, ...children: RenderChildren[]) => (
      <Box flexDirection="column" borderStyle="round" borderColor={color} paddingX={1}>
        <Text color={color} bold>
          ✦ {title}
        </Text>
        {children}
      </Box>
    )

    const gitText = s.dirty === null ? '—' : s.dirty === 0 ? 'Clean' : `${s.dirty} changed`
    const toolsText = `${s.toolCalls} calls · ${s.toolsTotal} available`
    const ctxText =
      s.ctxPercent === null ? '—' : `${pct}% · ${fmtK(s.ctxTokens)} / ${fmtK(s.ctxWindow)}`

    const summary =
      agents.length === 0 ? 'No subagents yet' : `${agents.length} subagent${agents.length === 1 ? '' : 's'} · ${running} running`
    const narrow = e.props.bodyColumns < 70
    const meta = (a: AgentNode) =>
      [a.lastTool, `${a.toolCalls} calls`, ago((a.endTime ?? now) - a.startTime)].filter(Boolean).join(' · ')

    // Where no pointer reaches the map (a terminal, the editor's still image),
    // the messages are listed instead.
    const byId = new Map(agents.map(a => [a.id, a]))
    const nameOf = (id: string) => (id === 'main' ? 'main' : byId.has(id) ? labelOf(byId.get(id)!) : null)
    const said = messages
      .filter(m => !m.expired && nameOf(m.from) && nameOf(m.to))
      .map(m => (
        <Box flexDirection="column">
          <Text color="warning">{`${nameOf(m.from)} → ${nameOf(m.to)}`}</Text>
          <Text dimColor>{m.text}</Text>
        </Box>
      ))

    let agentsBody: RenderChildren[]
    // By surface: the terminal's table names Svg too, though it draws none.
    if (e.surface !== 'terminal' && agents.length > 0) {
      const { Svg } = $.ui.resolve(e)
      const palette = await read($, paletteAtom)
      const phase = s.state
      // What the card leaves the map, in steps so a small resize redraws nothing.
      const width = Math.max(220, Math.floor((inner * PX) / 20) * 20)
      const layout = layoutFor(agents, width)
      const main = { model: s.model, effort: s.effort, phase, ctxPercent: s.ctxPercent, toolCalls: s.toolCalls, lastTool: s.lastTool }
      const source = drawMap(e.surface, { messages, now, width }, t => buildSvg(main, agents, palette, layout, t))
      const rows = [...agents]
        .sort((x, y) => (x.status === 'running' ? 0 : 1) - (y.status === 'running' ? 0 : 1) || y.startTime - x.startTime)
        .map(a => (
          <Box justifyContent="space-between">
            <Text dimColor={a.status !== 'running'}>
              <Text color={keyColor[a.status]}>{glyph[a.status]} </Text>
              <Text bold>{a.title}</Text>
              {!narrow && a.detail ? <Text dimColor> {a.detail}</Text> : null}
            </Text>
            <Text dimColor>{meta(a)}</Text>
          </Box>
        ))
      agentsBody = [
        <Text dimColor>{summary}</Text>,
        <Svg source={source} {...sizeOf(source, width)} alt={`Agent map: main agent (${s.state}), ${summary}.`} isInteractive />,
        ...(e.surface === 'vscode' ? said : []),
        <Box flexDirection="column">{rows}</Box>,
      ]
    } else {
      // Terminal (or nothing to map yet): the tree as text in the theme's colors.
      agentsBody = [
        <Text dimColor>{summary}</Text>,
        ...ordered(agents).map(({ a, last }) => (
          <Box justifyContent="space-between">
            <Text dimColor={a.status !== 'running'}>
              <Text dimColor>
                {last
                  .slice(0, -1)
                  .map(l => (l ? '   ' : '│  '))
                  .join('') + (last[last.length - 1] ? '└─ ' : '├─ ')}
              </Text>
              <Text color={keyColor[a.status]}>{glyph[a.status]} </Text>
              <Text bold>{a.title}</Text>
            </Text>
            <Text dimColor>{meta(a)}</Text>
          </Box>
        )),
        ...said,
      ]
    }

    return (
      <Box flexDirection="column" gap={1}>
        {card(
          'WORKSPACE',
          C.workspace,
          <Text bold color={C.value}>{s.repo}</Text>,
          s.branch && <Text color={C.workspace}>⎇ {s.branch}</Text>,
          row('Git', gitText, s.dirty ? 'warning' : undefined),
          row('Turns', String(s.turns)),
        )}
        {card(
          'AGENT',
          C.agent,
          <Text bold color={stateColor}>● {stateLabel}</Text>,
          <Text bold color={C.value}>{s.model}</Text>,
          row('Effort', s.effort ?? '—'),
          row('Context', ctxText, ctxColor),
          row('Tools', toolsText),
          row('Last tool', (s.lastTool ?? '—').slice(0, Math.max(6, inner - 12))),
        )}
        {card('AGENTS', 'claude', ...agentsBody)}
      </Box>
    )
  })
}
