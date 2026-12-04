export type Limit = { percent: number; pace?: number; resetsInMs?: number }

export type Usage = {
  cost: number
  context?: { percent: number; tokens?: number; window: number }
  session?: Limit
  week?: Limit
}

/** The ⚙ switches: they apply at once, and $.store keeps those /config does not hold. */
export type Overrides = {
  showSession?: boolean
  showFiveHour?: boolean
  showWeek?: boolean
  showBars?: boolean
  showPace?: boolean
  showReset?: boolean
  showProgress?: boolean
  fullLabels?: boolean
  transparentBackground?: boolean
}

/** One item of the session's task list: TodoWrite, TaskCreate/TaskUpdate or the desktop app's plan. */
export type TaskItem = {
  source: 'todo' | 'task' | 'plan'
  id: string
  label: string
  status: 'pending' | 'in_progress' | 'completed'
}

/**
 * One piece of background work: a subagent or teammate seen in $.agent.list() (`kind` absent
 * or `agent`), or a background shell, monitor or workflow (`job`); kept once it has ended.
 */
export type AgentItem = { id: string; label: string; isDone: boolean; kind?: 'agent' | 'job' }

declare module 'claude-code' {
  interface PluginState {
    'better-hud': {
      usage: Usage | null
      settingsOpen: boolean
      overrides: Overrides
      tasks: TaskItem[]
      agents: AgentItem[]
    }
  }
}
