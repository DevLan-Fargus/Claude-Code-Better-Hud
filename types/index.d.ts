export type Limit = { percent: number; pace?: number; resetsInMs?: number }

export type Usage = {
  cost: number
  context?: { percent: number; tokens?: number; window: number }
  session?: Limit
  week?: Limit
  /** A Claude gateway's spend limit, when the account has one. */
  spend?: Limit
  /** What every session has cost today, this one included; absent with no cost ledger. */
  daily?: number
  /** Where auto-compaction runs, in tokens; absent when it is off or unknown. */
  compactAt?: number
}

/** The band's look: framed chips, text alone, or vivid colors. */
export type Style = 'standard' | 'minimal' | 'neon'

/** The share a progress bar shows while it glides to its new value. */
export type Glide = { tasks?: number; agents?: number }

/** One reading of the 5-hour limit, for its curve: when, and how much was used. */
export type Sample = { at: number; p: number }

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
  showModel?: boolean
  showDaily?: boolean
  showSpend?: boolean
  showIssues?: boolean
  showSparkline?: boolean
  themeColors?: boolean
  style?: Style
}

/** The main loop's model and effort, as its last request named them. */
export type ModelInfo = { model?: string; effort?: string }

/** A permission dialog waiting for the person's answer. */
export type Waiting = { tool: string; at: number; fade?: number }

/** The context window by category, as /context breaks it down. */
export type ContextDetail = {
  rows: { name: string; tokens: number; kind: 'used' | 'free' | 'buffer' }[]
  max: number
  compactAt?: number
}

/** The /config values changed during the session, over the ones the session started with. */
export type ConfigValues = Record<string, boolean | string | number>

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
  kind: 'skill' | 'agent' | 'connector' | 'tool' | 'error'
  name: string
  detail?: string
  plugin?: string
  at: number
  /** When it first showed, for its fade-in; a new use leaves it as it was. */
  since?: number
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
 * or `agent`), a background shell, monitor or workflow (`job`), or a command run in the foreground
 * by the main loop or a subagent (`run`); kept once it has ended.
 */
export type AgentItem = {
  id: string
  label: string
  isDone: boolean
  kind?: 'agent' | 'job' | 'run'
  /** The subagent whose call started a job or a run; absent on the main loop. */
  owner?: string
}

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
      model: ModelInfo
      waiting: Waiting | null
      contextOpen: boolean
      contextDetail: ContextDetail | null
      hidden: boolean
      config: ConfigValues
      glide: Glide
      history: Sample[]
    }
  }
}
