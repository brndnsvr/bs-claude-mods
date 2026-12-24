import type { AgentNode } from '../types'

// A finished subagent stays dimmed for a while, fades, then leaves the map.
export const FADE_AFTER = 3 * 60_000
export const GONE_AFTER = 4 * 60_000
export const isFinished = (a: AgentNode) => (a.status === 'done' || a.status === 'failed') && a.endTime !== null

/** Ids an agent hangs from, nearest first; safe on a loop. */
export function ancestors(all: Record<string, AgentNode>, id: string): string[] {
  const out: string[] = []
  for (let p = all[id]?.parentId; p && all[p] && p !== id && !out.includes(p); p = all[p]!.parentId) out.push(p)
  return out
}

/**
 * Mark finished agents fading or hidden by age; returns `all` when nothing
 * moved. A finished parent stays, dimmed, while anything under it is on the map.
 */
export function age(all: Record<string, AgentNode>, now: number): Record<string, AgentNode> {
  const since = (a: AgentNode) => (isFinished(a) ? now - (a.endTime as number) : -1)
  const needed = new Set(
    Object.values(all)
      .filter(a => since(a) < GONE_AFTER)
      .flatMap(a => ancestors(all, a.id)),
  )
  let changed = false
  const out: Record<string, AgentNode> = {}
  for (const [id, a] of Object.entries(all)) {
    let next = a
    if (isFinished(a)) {
      const hidden = since(a) >= GONE_AFTER && !needed.has(id)
      const fading = since(a) >= FADE_AFTER && !needed.has(id)
      if (hidden !== !!a.hidden || fading !== !!a.fading) next = { ...a, hidden, fading }
    }
    if (next !== a) changed = true
    out[id] = next
  }
  return changed ? out : all
}
