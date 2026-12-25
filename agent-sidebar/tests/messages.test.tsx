import { expect, mock, test } from 'claude-code/testing'

import type { AgentNode, Message } from '../types'
import { age } from '../hooks/age'
import { addMessage, ageMessages, EXCERPT, excerpt, MAX_ROUTES, recipient } from '../hooks/messages'
import { buildSvg, layoutFor, sizeOf, wrap } from '../hooks/svg'

const main = { model: 'm', effort: null, phase: 'working', ctxPercent: 1, toolCalls: 0, lastTool: null } as const

const node = (id: string, parentId: string | null = null, over: Partial<AgentNode> = {}): AgentNode => ({
  id, parentId, title: id, name: id, detail: `task ${id}`, status: 'running', startTime: 1, endTime: null,
  tokens: 0, toolCalls: 0, lastTool: null, ...over,
})

// Two parents, two children each: the shape of the live demonstration.
const TEAM = [node('p1'), node('p2'), node('a1', 'p1'), node('a2', 'p1'), node('b1', 'p2'), node('b2', 'p2')]
const msg = (from: string, to: string, time = 0, text = `${from} says hi`): Message => ({ from, to, text, time })
const BUSY = [msg('a1', 'a2'), msg('a2', 'a1'), msg('a1', 'b1'), msg('b2', 'a2'), msg('p1', 'p2'), msg('b1', 'main')]

const draw = (messages: Message[], layout: 'fan' | 'list', now = 0, width = 900, team = TEAM) =>
  buildSvg(main, team, null, layout, { messages, now, width })

const viewBox = (svg: string) => svg.match(/viewBox="0 0 (\d+) (\d+)"/)!.slice(1).map(Number) as [number, number]

/** The straight runs of each route's hit path, as segments. */
type Segment = { x1: number; y1: number; x2: number; y2: number }
function routes(svg: string, long = false): { hit: number; segments: Segment[] }[] {
  // Each message has a target along its whole path and a wider one along its long run.
  const paths = [...svg.matchAll(/<path d="([^"]+)" stroke="transparent" stroke-width="([\d.]+)"/g)]
  return paths.filter((_, i) => i % 2 === (long ? 1 : 0)).map(([, d, hit]) => {
    let x = 0
    let y = 0
    const segments: Segment[] = []
    for (const [, c, args] of d!.matchAll(/([MHVq])([^MHVq]*)/g)) {
      const n = args!.trim().split(/[ ,]+/).map(Number)
      const from = { x1: x, y1: y }
      if (c === 'M') [x, y] = [n[0]!, n[1]!]
      if (c === 'H') x = n[0]!
      if (c === 'V') y = n[0]!
      if (c === 'q') [x, y] = [x + n[2]!, y + n[3]!]
      if (c === 'H' || c === 'V') segments.push({ ...from, x2: x, y2: y })
    }
    return { hit: Number(hit), segments }
  })
}

/** Distance between two parallel runs that pass each other, else Infinity. */
function gap(a: Segment, b: Segment): number {
  const flat = (s: Segment) => s.y1 === s.y2
  if (flat(a) !== flat(b)) return Infinity
  const span = (s: Segment) => (flat(s) ? [s.x1, s.x2] : [s.y1, s.y2]).sort((m, n) => m - n) as [number, number]
  const [a1, a2] = span(a)
  const [b1, b2] = span(b)
  if (Math.min(a2, b2) - Math.max(a1, b1) <= 0) return Infinity
  return flat(a) ? Math.abs(a.y1 - b.y1) : Math.abs(a.x1 - b.x1)
}

for (const layout of ['fan', 'list'] as const) {
  test(`simultaneous messages and replies keep hit areas apart (${layout})`, () => {
    const all = routes(draw(BUSY, layout))
    expect(all.length).toBe(6)
    for (const [i, a] of all.entries())
      for (const b of all.slice(i + 1))
        for (const s of a.segments)
          for (const t of b.segments) expect(gap(s, t) >= (a.hit + b.hit) / 2).toBe(true)
  })

  test(`a crowded card narrows no long run (${layout})`, () => {
    const team = Array.from({ length: 12 }, (_, i) => node(`k${i}`))
    const runs = routes(draw(team.map(a => msg(a.id, 'main')), layout, 0, 900, team), true)
    expect(runs.length).toBe(12)
    expect(runs.every(r => r.hit === 10)).toBe(true)
    for (const [i, a] of runs.entries())
      for (const b of runs.slice(i + 1))
        for (const s of a.segments) for (const t of b.segments) expect(gap(s, t) >= 10).toBe(true)
  })

  test(`every route and preview stays inside the map (${layout})`, () => {
    const long = BUSY.map(m => ({ ...m, text: 'word '.repeat(43).trim() }))
    const team = TEAM.map(a => ({ ...a, assignment: 'task '.repeat(43).trim() }))
    for (const width of [220, 620, 1200]) {
      const svg = draw(long, layout, 0, width, team)
      const [w, h] = viewBox(svg)
      for (const { segments } of routes(svg))
        for (const s of segments) {
          expect(Math.min(s.x1, s.x2, s.y1, s.y2) >= 0).toBe(true)
          expect(Math.max(s.x1, s.x2) <= w && Math.max(s.y1, s.y2) <= h).toBe(true)
        }
      const tips = [...svg.matchAll(/translate\(([\d.-]+) ([\d.-]+)\) scale\(([\d.]+)\)"><rect width="([\d.]+)" height="([\d.]+)"/g)]
      expect(tips.length).toBe(6)
      for (const t of tips) {
        const [x, y, k, tw, th] = t.slice(1).map(Number) as [number, number, number, number, number]
        expect(x >= 0 && y >= 0 && x + tw * k <= w && y + th * k <= h).toBe(true)
      }
    }
  })
}

test('the shortest route runs nearest the cards', () => {
  const svg = draw([msg('p1', 'b2'), msg('a1', 'a2')], 'list')
  const order = [...svg.matchAll(/class="message"[^>]*aria-label="([^:]+):/g)].map(m => m[1])
  expect(order).toEqual(['a1 → a2', 'p1 → b2'])
  const lane = routes(svg).map(r => Math.max(...r.segments.map(s => Math.max(s.x1, s.x2))))
  expect(lane[0]! < lane[1]!).toBe(true)
})

test('messages change neither the hierarchy nor, up to three, the fan layout', () => {
  const cards = (svg: string) => svg.match(/<rect x="[^"]+" y="[^"]+" width="[^"]+" height="46"/g)
  const links = (svg: string) => svg.match(/d="[^"]+" class="link[^"]*"/g)
  expect(cards(draw(BUSY.slice(0, 3), 'fan'))).toEqual(cards(draw([], 'fan')))
  expect(links(draw(BUSY.slice(0, 3), 'fan'))).toEqual(links(draw([], 'fan')))
  expect(links(draw(BUSY, 'list'))).toEqual(links(draw([], 'list')))
  expect(cards(draw(BUSY, 'list'))).toEqual(cards(draw([], 'list')))
})

test('a drawing without messages carries nothing of them', () => {
  expect(draw([], 'fan')).not.toContain('class="message"')
  // An end that has left the map takes its arrow along.
  expect(draw([msg('gone', 'a1'), msg('a1', 'a1')], 'fan')).not.toContain('class="message"')
})

test('an arrow leaves ten seconds after its message, however late it is drawn', () => {
  expect(draw([msg('a1', 'b1', 1000)], 'fan', 1000)).toContain('begin="10s"')
  expect(draw([msg('a1', 'b1', 1000)], 'fan', 5000)).toContain('begin="6s"')
  expect(draw([msg('a1', 'b1', 1000)], 'fan', 99_000)).toContain('begin="0s"')
})

test('previews hold sender, recipient, assignment and message, as text', () => {
  const team = TEAM.map(a => (a.id === 'a1' ? { ...a, assignment: 'Map the <routes>' } : a))
  const svg = draw([msg('a1', 'b1', 0, '<b>"hi" & bye</b>')], 'fan', 0, 900, team)
  expect(svg).toContain('a1 → b1')
  expect(svg).toContain('SENDER’S TASK')
  expect(svg).toContain('Map the &lt;routes&gt;')
  expect(svg).toContain('&lt;b&gt;&quot;hi&quot; &amp; bye&lt;/b&gt;')
  expect(svg).not.toContain('<b>')
  // An agent that started unseen has no assignment to show, and none is made up.
  expect(draw([msg('a1', 'b1')], 'fan')).not.toContain('SENDER’S TASK')
})

test('arrows are focusable, put away by key, and still under reduced motion', () => {
  const svg = draw([msg('a1', 'b1')], 'fan')
  expect(svg).toContain('tabindex="0"')
  expect(svg).toContain('begin="m0.keydown" end="m0.focusin;m0.mouseover"')
  expect(svg).toMatch(/prefers-reduced-motion: reduce\)\{\.flow,\.signal\{animation:none\}/)
})

test('an open preview takes no pointer events, by CSS: the app strips the attribute', () => {
  const svg = draw([msg('a1', 'b1')], 'fan')
  expect(svg).toContain('.message,.tip{pointer-events:none}.hit{pointer-events:visibleStroke}')
  expect(svg).not.toContain('pointer-events="')
})

test('excerpts are one line of at most 220 characters', () => {
  expect(excerpt('  a\n\n b\t c\u0000 ')).toBe('a b c')
  const cut = excerpt('🙂'.repeat(300))
  expect(Array.from(cut).length).toBe(EXCERPT)
  expect(cut.endsWith('🙂…')).toBe(true)
  expect(excerpt('x'.repeat(EXCERPT))).toBe('x'.repeat(EXCERPT))
  expect(excerpt('a\u202eb')).toBe('ab')
})

test('text that may hold a credential is withheld, even past the cut', () => {
  // Built from parts, so this file holds nothing shaped like a credential.
  const secrets = [
    ['pass', 'word: hunter2'],
    ['API_', 'KEY=abc'],
    ['the to', 'ken is abc'],
    ['Authorization', ': x'],
    ['Bear', 'er abcdefgh1234'],
    ['s', 'k-ant-abcdefgh'],
    ['gh', 'p_abcdef'],
    ['gl', 'pat-abcdef'],
    ['AK', 'IAABCDEFGHIJKLMNOP'],
    ['ey', 'JhbGciOiJI.x'],
    ['https://bob', ':pw@example.test'],
    ['$', '9$abcdef'],
    ['-----BEGIN RSA PRI', 'VATE KEY-----'],
    ['"sec', 'ret": "x"'],
    ['SNOW_', 'PASS=abc'],
    ['SECRET_', 'KEY=abc'],
    ['p', 'wd=abc'],
    ['pa', 'ss: abc'],
    ['Account', 'Key=abc'],
    ['**Pass', 'word**: abc'],
    ['pass', 'words: a, b'],
    ['pass', 'word hunter2'],
    ['the pass', 'word for admin is abc'],
    ['run --pass', 'word abc'],
    ['ssh', 'pass -p abc host'],
    ['curl -u ', 'bob:abc https://example.test'],
    ['enable pass', 'word 7 0822455D'],
    ['snmp-server comm', 'unity abc RO'],
    ['tacacs-server ', 'key abc'],
    ['pre-shared', '-key ascii-text abc'],
    ['pass\u200bwo', 'rd: abc'],
  ].map(p => p.join(''))
  for (const s of secrets) {
    expect(excerpt(s)).toBe('Hidden · possible credential')
    expect(excerpt('fine '.repeat(100) + s)).toBe('Hidden · possible credential')
  }
  for (const s of ['Token counts look fine', 'see https://example.test/a:b', 'costs $5 or $6', 'basic checks pass', 'Write a basic implementation of it',
    'the bearer certificate path', 'set npm_config_cache', 'use sk-learn-pipeline', 'drop pk_constraint_name',
    'reset the password page', 'the key difference is speed', 'all 12 tests pass'])
    expect(excerpt(s)).toBe(s)
})

test('a recipient resolves by id, name or address, and never by guess', () => {
  const all = Object.fromEntries(
    [
      node('id1', null, { name: 'scout', address: 'scout@team' }),
      node('id2', null, { name: 'twin', status: 'done' }),
      node('id3', null, { name: 'twin' }),
      node('id4', null, { name: 'pair' }),
      node('id5', null, { name: 'pair' }),
    ].map(a => [a.id, a]),
  )
  expect(recipient('main', all)).toBe('main')
  expect(recipient('id1', all)).toBe('id1')
  expect(recipient('scout', all)).toBe('id1')
  expect(recipient('scout@team', all)).toBe('id1')
  expect(recipient('twin', all)).toBe('id3')
  expect(recipient('pair', all)).toBeNull()
  expect(recipient('another-session', all)).toBeNull()
  expect(recipient('team-lead', all)).toBe('main')
  expect(recipient('team-lead@crew', all)).toBe('main')
  expect(recipient('team-lead', { x: node('x', null, { name: 'team-lead' }) })).toBe('x')
  expect(recipient('constructor', all)).toBeNull()
})

test('one route per direction, the latest message on it; old ones expire, then go', () => {
  let all = addMessage([], msg('a', 'b', 0, 'one'))
  all = addMessage(all, msg('b', 'a', 1, 'reply'))
  all = addMessage(all, msg('a', 'b', 2, 'two'))
  expect(all.map(m => m.text)).toEqual(['reply', 'two'])
  expect(ageMessages(all, 9000)).toBe(all)
  const old = ageMessages(all, 10_002)
  expect(old.every(m => m.expired)).toBe(true)
  expect(ageMessages(old, 12_000)).toBe(old)
  expect(ageMessages(old, 30_002)).toEqual([])
  expect(addMessage(all, msg('c', 'd', 20_000)).length).toBe(1)
  let many: Message[] = []
  for (let i = 0; i < 40; i++) many = addMessage(many, msg(`s${i}`, 'r', i))
  expect(many.length).toBe(MAX_ROUTES)
})

test('a finished parent stays while anything under it is on the map', () => {
  const all: Record<string, AgentNode> = {
    top: node('top', null, { status: 'done', endTime: 0 }),
    mid: node('mid', 'top', { status: 'failed', endTime: 0 }),
    leaf: node('leaf', 'mid'),
  }
  const late = age(all, 60 * 60_000)
  expect(late).toBe(all)
  const ended = { ...late, leaf: { ...late.leaf!, status: 'done' as const, endTime: 60 * 60_000 } }
  expect(age(ended, 61 * 60_000).top?.hidden).toBeFalsy()
  const gone = age(ended, 64 * 60_000)
  expect(Object.values(gone).every(a => a.hidden)).toBe(true)
  // A child that starts again brings its parents back.
  const back = age({ ...gone, leaf: all.leaf! }, 65 * 60_000)
  expect(back.top?.hidden || back.mid?.hidden).toBe(false)
  // Parents that name each other end nothing.
  const loop = { x: node('x', 'y', { status: 'done', endTime: 0 }), y: node('y', 'x', { status: 'done', endTime: 0 }) }
  expect(age(loop, 5 * 60_000).x?.hidden).toBe(true)
})

test('wrapping loses nothing until it runs out of lines', () => {
  const text = `see /a/very/long/${'path/'.repeat(20)}end now`
  expect(wrap(text, 200, 99).join('').replace(/ /g, '')).toBe(text.replace(/ /g, ''))
  expect(wrap(text, 200, 2).length).toBe(2)
  expect(wrap(text, 200, 2)[1]!.endsWith('…')).toBe(true)
})

// ---- the whole mod, on the engine's own events ----

const info = (id: string, parentId?: string, over = {}) => ({
  id, name: id, description: `task ${id}`, type: 'general-purpose', status: 'running', parentId, kind: 'local_agent',
  taskStatus: 'running', label: `task ${id}`, startTime: 1000, cwd: '/', tokenCount: 10, ...over,
})

function engine(on: any) {
  const clock = mock.clock(on, { now: 5000 })
  const world = { clock, delivered: true, agents: [info('p1'), info('a1', 'p1'), info('b1')] as any[] }
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.model', () => ({ value: 'claude' }))
  on('session.turns', () => ({ value: 1 }))
  on('session.cwd', () => ({ value: '/x/project' }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }))
  on('tool.list', () => ({ value: [] }))
  on('session.usage', () => ({ value: { startedAt: 0, rateLimits: [], context: { tokens: 1, window: 100, percent: 1 } } }))
  on('agent.list', () => ({ value: world.agents }))
  on('agent.spawn', () => ({ model: 'm', agentId: 'a1' }))
  on('session.send', () => (world.delivered ? { isDelivered: true } : { isDelivered: false, reason: 'no such agent' }))
  return world
}

const mount = ($: any, surface: string, cols: number) =>
  $.ui.mount({
    plugin: 'agent-sidebar', surface, component: 'Pane', requestId: 'agent-sidebar',
    props: { title: 'Sidebar', isFocused: false, bodyColumns: cols, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  })

async function source($: any, cols = 120): Promise<string> {
  const ui = await mount($, 'desktop', cols)
  const svg = await ui.find({ type: 'Svg' })
  await ui.unmount()
  return String(svg?.props?.source ?? '')
}

const model = { kind: 'model' }

test('the map is told its size, fills the pane, and is drawn at full size', async ($: any, on: any) => {
  // The app shows a framed drawing that names no size at 300 by 150.
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  for (const cols of [34, 84, 160]) {
    const ui = await mount($, 'desktop', cols)
    const { source, width, height } = (await ui.find({ type: 'Svg' })).props
    await ui.unmount()
    const [w, h] = viewBox(source)
    expect(width > (cols - 4) * 7 && width <= (cols - 4) * 7.5).toBe(true)
    expect(w).toBe(width)
    expect(height).toBe(h)
  }
})

test('cards sit side by side only where each has room for its name', () => {
  expect(layoutFor(TEAM, 900)).toBe('fan')
  expect(layoutFor(TEAM, 600)).toBe('list')
  const names = ['north-lead', 'south-lead', 'blue-lead']
  const team = names.map(id => node(id))
  for (const width of [220, 400, 620, 1200]) {
    const layout = layoutFor(team, width)
    const svg = draw([], layout, 0, width, team)
    for (const name of names) expect(svg).toContain(`class="t">${name}<`)
    expect(sizeOf(svg, width).width).toBe(viewBox(svg)[0])
  }
})

test('a delivered message draws an arrow; a refused one, or a plugin’s, does not', async ($: any, on: any) => {
  const world = engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  world.delivered = false
  await $.session.send({ to: 'b1', text: 'lost', origin: model, agentId: 'a1' })
  expect(await source($)).not.toContain('class="message"')
  world.delivered = true
  await $.session.send({ to: 'b1', text: 'from a mod', origin: { kind: 'plugin', name: 'x' } })
  await $.session.send({ to: 'elsewhere', text: 'other session', origin: model, agentId: 'a1' })
  expect(await source($)).not.toContain('class="message"')
  await $.session.send({ to: 'b1', text: 'over to you', origin: model, agentId: 'a1' })
  await $.session.send({ to: 'main', text: 'all done', origin: model, agentId: 'b1' })
  for (const cols of [120, 34]) {
    const svg = await source($, cols)
    expect(svg).toContain('aria-label="a1 → b1: over to you"')
    expect(svg).toContain('aria-label="b1 → main: all done"')
  }
})

test('an unchanged map keeps its source, so nothing restarts', async ($: any, on: any) => {
  const world = engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.session.send({ to: 'b1', text: 'hello', origin: model, agentId: 'a1' })
  const first = await source($)
  await world.clock.advance(4000)
  expect((await source($)) === first).toBe(true)
  // Nor when its time is up: the drawing hides the arrow by itself, so a
  // preview still open is not torn down.
  await world.clock.advance(8000)
  expect((await source($)) === first).toBe(true)
  await $.session.send({ to: 'b1', text: 'hello', origin: model, agentId: 'a1' })
  expect((await source($)) === first).toBe(false)
})

test('the sender’s first assignment is kept, filtered', async ($: any, on: any) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.agent.spawn({ prompt: 'Check the east branch', description: 'x', subagentType: 'general-purpose' })
  await $.session.send({ to: 'b1', text: 'hello', origin: model, agentId: 'a1' })
  expect(await source($)).toContain('Check the east branch')
})

test('a terminal lists the message as text', async ($: any, on: any) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.session.send({ to: 'b1', text: 'hello there', origin: model, agentId: 'a1' })
  const ui = await mount($, 'terminal', 60)
  expect(await ui.find({ type: 'Text', text: /a1 → b1/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /hello there/ })).toBeDefined()
  await ui.unmount()
})

test('messages leave by the timer: from a terminal at ten seconds, from the map at thirty', async ($: any, on: any) => {
  const world = engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.session.send({ to: 'b1', text: 'hello there', origin: model, agentId: 'a1' })
  const listed = async () => {
    const ui = await mount($, 'terminal', 60)
    const row = await ui.find({ type: 'Text', text: /hello there/ })
    await ui.unmount()
    return !!row
  }
  await world.clock.advance(8000)
  expect(await listed()).toBe(true)
  await world.clock.advance(4000)
  expect(await listed()).toBe(false)
  expect(await source($)).toContain('class="message"')
  await world.clock.advance(20_000)
  expect(await source($)).not.toContain('class="message"')
})

const HIDDEN = 'Hidden · possible credential'
const SECRET = ['pass', 'word: hunter2'].join('')

test('neither a message nor an assignment carries a secret to the map', async ($: any, on: any) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.agent.spawn({ prompt: `Log in, ${SECRET}`, description: 'x', subagentType: 'general-purpose' })
  await $.session.send({ to: 'b1', text: `Use ${SECRET}`, origin: model, agentId: 'a1' })
  const svg = await source($)
  expect(svg).not.toContain('hunter2')
  // The arrow's label, its message and its assignment.
  expect(svg.split(HIDDEN).length - 1).toBe(3)
})

test('a resumed agent keeps the task it began with', async ($: any, on: any) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.agent.spawn({ prompt: 'The first task', description: 'x', subagentType: 'general-purpose' })
  await $.agent.spawn({ prompt: 'A later word', description: 'x', subagentType: 'general-purpose', resume: { agentId: 'a1' } })
  await $.session.send({ to: 'b1', text: 'hello', origin: model, agentId: 'a1' })
  const svg = await source($)
  expect(svg).toContain('The first task')
  expect(svg).not.toContain('A later word')
})

test('an old parent is kept past the newest twenty-four', async ($: any, on: any) => {
  const world = engine(on)
  world.agents = [
    info('elder', undefined, { startTime: 1, status: 'completed' }),
    ...Array.from({ length: 30 }, (_, i) => info(`kid${i}`, 'elder', { startTime: 100 + i })),
  ]
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const svg = await source($, 34)
  expect(svg).toContain('>elder<')
  expect(svg).toContain('>kid29<')
  expect(svg).not.toContain('>kid0<')
})

test('an arrow past its time does not come back when the pane changes size', async ($: any, on: any) => {
  const world = engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.session.send({ to: 'b1', text: 'hello', origin: model, agentId: 'a1' })
  expect(await source($, 120)).toContain('begin="10s"')
  await world.clock.advance(15_000)
  await source($, 34)
  const again = await source($, 120)
  expect(again).toContain('begin="0s" fill="freeze"')
  expect(again).not.toContain('begin="10s"')
})

test('an agent that idled, then ended, still dims before it leaves', async ($: any, on: any) => {
  const world = engine(on)
  world.agents = [info('p1'), info('a1', undefined, { status: 'idle' })]
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await world.clock.advance(6 * 60_000)
  world.agents = [info('p1'), info('a1', undefined, { status: 'completed' })]
  await world.clock.advance(3000)
  expect(await source($)).toContain('>a1<')
  await world.clock.advance(5 * 60_000)
  expect(await source($)).not.toContain('>a1<')
})

test('the editor lists messages beside its still map', async ($: any, on: any) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await $.session.send({ to: 'b1', text: 'hello there', origin: model, agentId: 'a1' })
  const ui = await mount($, 'vscode', 60)
  expect(await ui.find({ type: 'Text', text: /hello there/ })).toBeDefined()
  await ui.unmount()
})
