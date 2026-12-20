export type AgentState = 'ready' | 'thinking' | 'working'

export type Sidebar = {
  state: AgentState
  model: string
  effort: string | null
  repo: string
  branch: string | null
  dirty: number | null
  turns: number
  ctxTokens: number | null
  ctxWindow: number
  ctxPercent: number | null
  toolsTotal: number
  toolsMcp: number
  toolCalls: number
  lastTool: string | null
}

export type Status = 'running' | 'idle' | 'done' | 'failed'

/** One subagent on the map. */
export type AgentNode = {
  id: string
  parentId: string | null
  title: string
  detail: string
  status: Status
  startTime: number
  endTime: number | null
  tokens: number
  toolCalls: number
  lastTool: string | null
  /** Finished a while ago: drawn fainter, on its way off the map. */
  fading?: boolean
  /** Finished long enough ago to leave the map; kept so a later sync doesn't bring it back. */
  hidden?: boolean
}

export type Phase = AgentState

export type MainAgent = {
  model: string
  effort: string | null
  phase: Phase
  ctxPercent: number | null
  toolCalls: number
  lastTool: string | null
}

/** Raw design-system tokens a theme mod set, per mode; null until one does. */
export type Palette = {
  dark: Record<string, string> | null
  light: Record<string, string> | null
}

declare module 'claude-code' {
  interface PluginState {
    'agent-sidebar': {
      panel: Sidebar
      agents: Shaped<Record<string, AgentNode>>
      palette: Shaped<Palette>
    }
  }
}
