import { expect, test } from 'claude-code/testing'

import { age } from '../hooks/age'
import { buildSvg } from '../hooks/svg'

const SURFACES = ['terminal', 'desktop'] as const

const pane = (placement: 'dock' | 'inline', bodyColumns = 34) => ({
  title: 'Sidebar',
  isFocused: false,
  bodyColumns,
  placement,
  scroll: { offset: 0, bodyRows: 40 },
  view: {},
})

const mount = ($: any, surface: string, placement: 'dock' | 'inline', cols = 34) =>
  $.ui.mount({ plugin: 'agent-sidebar', surface, component: 'Pane', requestId: 'agent-sidebar', props: pane(placement, cols) })

const agent = (id: string, status: string, parentId?: string) => ({
  id,
  description: `task ${id}`,
  type: 'Explore',
  status,
  parentId,
  kind: 'local_agent',
  taskStatus: status === 'running' ? 'running' : 'completed',
  label: `task ${id}`,
  startTime: id === 'a' ? 1000 : 2000,
  cwd: '/',
  tokenCount: 10,
})

// A 1M model with a 400k auto-compact window, 364.8k in use.
function engine(on: any) {
  on('command.register', () => ({ value: { command: 'sidebar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.turns', () => ({ value: 3 }))
  on('session.cwd', () => ({ value: '/x/project' }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }))
  on('tool.list', () => ({ value: [] }))
  on('clock.now', () => ({ value: 5000 }))
  on('clock.every', () => ({ value: null }))
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      rateLimits: [],
      context: { tokens: 364800, window: 1000000, percent: 36, breakdown: { rawMaxTokens: 400000 } },
    },
  }))
  on('agent.list', () => ({ value: [agent('a', 'running'), agent('b', 'completed'), agent('c', 'running', 'a')] }))
}

for (const surface of SURFACES) {
  test(`docked sidebar draws its cards on ${surface}`, async $ => {
    const ui = await mount($, surface, 'dock')
    for (const title of ['WORKSPACE', 'AGENT', 'AGENTS']) {
      expect(await ui.find({ text: new RegExp(title) })).toBeDefined()
    }
    for (const gone of ['CONTEXT', 'TOOLS', 'ACTIVITY']) {
      expect(await ui.find({ text: new RegExp(gone) })).toBeUndefined()
    }
    for (const line of ['Context', 'Tools', 'Last tool']) {
      expect(await ui.find({ text: new RegExp(line) })).toBeDefined()
    }
    expect(await ui.find({ text: /Ready/ })).toBeDefined()
    await ui.unmount()
  })

  test(`inline sidebar collapses to one strip on ${surface}`, async $ => {
    const ui = await mount($, surface, 'inline')
    expect(await ui.find({ text: /WORKSPACE/ })).toBeUndefined()
    expect(await ui.find({ text: /Ready/ })).toBeDefined()
    await ui.unmount()
  })
}

test('context is measured against the auto-compact window, not the model window', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await mount($, 'desktop', 'dock')
  const row = await ui.find({ type: 'Text', text: /91% · 365k \/ 400k/ })
  expect(row).toBeDefined()
  await ui.unmount()
})

test('desktop maps the agents with pulses on working links only', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  for (const cols of [120, 34]) {
    const ui = await mount($, 'desktop', 'dock', cols)
    const svg = await ui.find({ type: 'Svg' })
    const source = String((svg?.props as { source?: string } | undefined)?.source ?? '')
    expect(source.startsWith('<svg')).toBe(true)
    expect(source.split('<animateMotion').length - 1).toBe(8)
    expect(source).toContain('class="node rest"')
    await ui.unmount()
  }
})

test('terminal draws the agent tree as text', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const ui = await mount($, 'terminal', 'dock', 60)
  expect(await ui.find({ type: 'Svg' })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /├─ ◉ Explore/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /│ {2}└─ ◉ Explore/ })).toBeDefined()
  await ui.unmount()
})

test('finished agents dim, fade after 3 minutes, and leave the map after 4', () => {
  const node = (id: string, status: 'running' | 'done', endTime: number | null) => ({
    id, parentId: null, title: id, detail: '', status, startTime: 0, endTime, tokens: 0, toolCalls: 0, lastTool: null,
  })
  const all = { run: node('run', 'running', null), done: node('done', 'done', 0) }

  expect(age(all, 60_000)).toBe(all)
  const at3 = age(all, 3 * 60_000)
  expect(at3.done?.fading).toBe(true)
  expect(at3.done?.hidden).toBeFalsy()
  expect(at3.run).toEqual(all.run)
  expect(age(at3, 3.5 * 60_000)).toBe(at3)
  expect(age(at3, 4 * 60_000).done?.hidden).toBe(true)

  const main = { model: 'm', effort: null, phase: 'ready', ctxPercent: 1, toolCalls: 0, lastTool: null } as const
  expect(buildSvg(main, Object.values(at3), null, 'list')).toContain('node rest fade')
})
