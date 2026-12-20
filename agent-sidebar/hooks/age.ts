import type { AgentNode } from '../types'

// A finished subagent stays dimmed for a while, fades, then leaves the map.
export const FADE_AFTER = 3 * 60_000
export const GONE_AFTER = 4 * 60_000
export const isFinished = (a: AgentNode) => (a.status === 'done' || a.status === 'failed') && a.endTime !== null

/** Mark finished agents fading or hidden by age; returns prev when nothing moved. */
export function age(all: Record<string, AgentNode>, now: number): Record<string, AgentNode> {
  let changed = false
  const out: Record<string, AgentNode> = {}
  for (const [id, a] of Object.entries(all)) {
    let next = a
    if (isFinished(a)) {
      const since = now - (a.endTime as number)
      if (since >= GONE_AFTER && !a.hidden) next = { ...a, hidden: true, fading: true }
      else if (since >= FADE_AFTER && !a.fading) next = { ...a, fading: true }
    }
    if (next !== a) changed = true
    out[id] = next
  }
  return changed ? out : all
}
