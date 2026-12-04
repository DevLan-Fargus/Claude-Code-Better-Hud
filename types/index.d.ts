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
  showLoaded?: boolean
  showTurn?: boolean
  limitAlerts?: boolean
}

/** The main loop's turn: `startedAt` while it runs, then the figures of the last one. */
export type TurnInfo = {
  startedAt?: number
  elapsedMs?: number
  last?: { durationMs: number; input: number; output: number; cache?: number; isAborted: boolean }
}

/**
 * A skill, plugin agent or connector just used, or tools ToolSearch just loaded; shown for 15 s
 * after `at`, the time of its last use.
 */
export type Recent = {
  key: string
  kind: 'skill' | 'agent' | 'connector' | 'tool'
  name: string
  detail?: string
  plugin?: string
  at: number
  /** 0 while fresh; 1, 2 over its last steps as it fades out. */
  fade?: number
}

/** How far each progress row has faded on its way out: 0 shown in full, then 1, 2. */
export type Leaving = { tasks: number; agents: number }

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
      recent: Recent[]
      leaving: Leaving
      turn: TurnInfo
    }
  }
}
