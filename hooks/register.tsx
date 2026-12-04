/**
 * Better HUD: a band above the prompt.
 *
 *   Chargés       for 15 s: a skill, plugin agent or connector just used, or tools just loaded
 *   Tâches        the session's task list, % done and the step under way
 *   Arrière-plan  subagents, background shells, monitors and workflows, % done and what still runs
 *   S · 5h · Week session cost and context, then the 5-hour and weekly limits with pace and reset,
 *                 and ⏱ the running turn's time, or the last turn's time, tokens and cache share
 *
 * A toast warns when a limit passes 80 % and 90 %, and when it resets.
 *
 * @author Fargus
 * @license MIT
 */
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionUsage, Timer, TurnUsage } from 'claude-code'

import type { AgentItem, Leaving, Limit, Overrides, Recent, TaskItem, TurnInfo, Usage } from '../types'

// ── Options ───────────────────────────────────────────────────────────────────────────────────

const PLUGIN = 'better-hud'

type Options = {
  showSession: boolean
  showFiveHour: boolean
  showWeek: boolean
  showBars: boolean
  showPace: boolean
  showReset: boolean
  showProgress: boolean
  fullLabels: boolean
  showLoaded: boolean
  showTurn: boolean
  limitAlerts: boolean
  sessionLabel: string
  fiveHourLabel: string
  weekLabel: string
  refreshSeconds: number
}

const DEFAULTS: Options = {
  showSession: true,
  showFiveHour: true,
  showWeek: true,
  showBars: true,
  showPace: true,
  showReset: true,
  showProgress: true,
  fullLabels: true,
  showLoaded: true,
  showTurn: true,
  limitAlerts: true,
  sessionLabel: 'S',
  fiveHourLabel: '5h',
  weekLabel: 'Week',
  refreshSeconds: 30,
}

/** The buttons of the ⚙ row, in order. Each one flips a boolean option. */
const SWITCHES = [
  ['showSession', 'Session'],
  ['showFiveHour', '5h'],
  ['showWeek', 'Week'],
  ['showBars', 'Barres'],
  ['showPace', 'Pace'],
  ['showReset', 'Reset'],
  ['showProgress', 'Tâches'],
  ['fullLabels', 'Texte entier'],
  ['showLoaded', 'Chargés'],
  ['showTurn', 'Chrono'],
  ['limitAlerts', 'Alertes'],
] as const satisfies ReadonlyArray<readonly [keyof Overrides, string]>

type Switch = (typeof SWITCHES)[number][0]

/** Keeps each option only when it has its default's type; a bad value falls back to the default. */
function readOptions(raw: unknown): Options {
  const given = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const options: Record<string, unknown> = { ...DEFAULTS }
  for (const key of Object.keys(DEFAULTS) as Array<keyof Options>) {
    const value = given[key]
    if (typeof value !== typeof DEFAULTS[key]) continue
    if (typeof value === 'number' && !Number.isFinite(value)) continue
    if (typeof value === 'string' && value.trim() === '') continue
    options[key] = value
  }
  const result = options as Options
  result.refreshSeconds = Math.min(3600, Math.max(5, result.refreshSeconds))
  return result
}

// ── State ─────────────────────────────────────────────────────────────────────────────────────

const usageAtom = atom({ plugin: 'better-hud', key: 'usage' } as const, null)
const settingsOpenAtom = atom({ plugin: 'better-hud', key: 'settingsOpen' } as const, false)
const overridesAtom = atom({ plugin: 'better-hud', key: 'overrides' } as const, {} as Overrides)
const tasksAtom = atom({ plugin: 'better-hud', key: 'tasks' } as const, [] as TaskItem[])
const agentsAtom = atom({ plugin: 'better-hud', key: 'agents' } as const, [] as AgentItem[])
const recentAtom = atom({ plugin: 'better-hud', key: 'recent' } as const, [] as Recent[])
const turnAtom = atom({ plugin: 'better-hud', key: 'turn' } as const, {} as TurnInfo)
const leavingAtom = atom({ plugin: 'better-hud', key: 'leaving' } as const, { tasks: 0, agents: 0 } as Leaving)

const STORE_KEY = 'overrides'

// ── Look ──────────────────────────────────────────────────────────────────────────────────────

const COLOR = {
  ok: '#57ab5a',
  warn: '#d4a72c',
  high: '#ff8700',
  danger: '#e5534b',
  track: '#8b8b8b',
  info: '#539bf5',
  pill: '#3a3f47',
  pillFill: '#2f6fd1',
}

/** Green below half, then yellow, orange, and red from 90 %. */
function usageColor(percent: number) {
  return percent < 50 ? COLOR.ok : percent < 75 ? COLOR.warn : percent < 90 ? COLOR.high : COLOR.danger
}

/** Pace ≥ 0: spending slower than time passes. A small deficit is yellow, a large one red. */
function paceColor(pace: number) {
  return pace >= 0 ? COLOR.ok : pace > -10 ? COLOR.warn : COLOR.danger
}

const progressColor = (percent: number) => (percent >= 100 ? COLOR.ok : COLOR.info)

// ── Fading out ────────────────────────────────────────────────────────────────────────────────

/**
 * A line that leaves fades slowly, in five steps over 3.5 s: its own colors dimmed, then the theme's
 * dim colors (which suit a dark or a light theme alike), each one dimmed again, then it goes.
 * Surfaces draw no opacity for text; the bars of the desktop app lose theirs a little at each step.
 */
const FADE_STEP_MS = 700
const FADE_STEPS = 5
const FADE_TONE = [undefined, 'inactive', 'inactive', 'subtle', 'subtle'] as const
const FADE_DIM = [true, false, true, false, true] as const
const BAR_OPACITY = [1, 0.8, 0.6, 0.42, 0.26, 0.12]

const fadeStep = (fade: number) => Math.min(fade, FADE_STEPS) - 1

/** The color to draw with at a fade level; level 0, and level 1, keep the line's own. */
const tone = (fade: number, color?: string) => (fade > 0 ? (FADE_TONE[fadeStep(fade)] ?? color) : color)

/** Whether a fade level dims the text that is not dim already. */
const faint = (fade: number) => fade > 0 && FADE_DIM[fadeStep(fade)]

// ── Formatting ────────────────────────────────────────────────────────────────────────────────

const SHORT_LABEL = 40

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** The short form of a label: cut with an ellipsis past SHORT_LABEL characters. */
function shorten(text: string) {
  return text.length > SHORT_LABEL ? `${text.slice(0, SHORT_LABEL - 1)}…` : text
}

const ratio = (done: number, total: number) => (total > 0 ? Math.round((done * 100) / total) : 0)

const money = (usd: number) => `$${usd.toFixed(usd < 10 ? 2 : 1)}`

const signed = (pace: number) => `${pace < 0 ? '' : '+'}${pace.toFixed(1)}%`

/** The single largest unit: 45m, 13h, 6j. */
function untilReset(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}j`
}

function kilo(n: number) {
  if (n < 1000) return `${n}`
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`
  const millions = n / 1_000_000
  return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M`
}

/** 38s, 1m05s, 1h02. */
function duration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const two = (n: number) => String(n).padStart(2, '0')
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m${two(seconds % 60)}s`
  return `${Math.floor(minutes / 60)}h${two(minutes % 60)}`
}

function contextText(context: NonNullable<Usage['context']>) {
  const used = context.tokens ?? Math.round((context.percent * context.window) / 100)
  return `${kilo(used)}/${kilo(context.window)}`
}

// ── Reading usage ─────────────────────────────────────────────────────────────────────────────

const HOUR = 3_600_000
const WINDOWS = { five_hour: 5 * HOUR, seven_day: 7 * 24 * HOUR } as const

function readLimit(usage: SessionUsage, kind: keyof typeof WINDOWS, now: number): Limit | undefined {
  const found = usage.rateLimits.find(limit => limit.kind === kind)
  if (!found) return undefined
  const resetsInMs = found.resetsAt ? Date.parse(found.resetsAt) - now : Number.NaN
  if (Number.isNaN(resetsInMs)) return { percent: found.percentUsed }
  // The reading is the last API response's: once its window has reset, nothing of it is used.
  if (resetsInMs <= 0) return { percent: 0 }
  const elapsed = (100 * (WINDOWS[kind] - resetsInMs)) / WINDOWS[kind]
  return { percent: found.percentUsed, pace: elapsed - found.percentUsed, resetsInMs }
}

function readContext(usage: SessionUsage): Usage['context'] {
  const { tokens, window, percent } = usage.context
  if (percent !== undefined) return { percent, tokens, window }
  if (tokens !== undefined && window > 0) return { percent: (100 * tokens) / window, tokens, window }
  return undefined
}

function snapshot(usage: SessionUsage, now: number): Usage {
  return {
    cost: usage.cost?.usd ?? 0,
    context: readContext(usage),
    session: readLimit(usage, 'five_hour', now),
    week: readLimit(usage, 'seven_day', now),
  }
}

/** `/c/Users/me` (Git Bash) → `C:/Users/me`; backslashes become slashes. */
function windowsHome(home: string) {
  const drive = /^\/([a-z])(\/.*)?$/i.exec(home)
  if (drive) return `${drive[1]!.toUpperCase()}:${drive[2] ?? '/'}`
  return home.replace(/\\/g, '/')
}

let cachePath: Promise<string | undefined> | undefined

/** Where a status line script reads the limits: <home>/.claude/scripts/statusline/data. */
function limitsFile($: EngineInterface) {
  cachePath ??= (async () => {
    const home =
      (await $.env.get('HOME').catch(() => undefined)) || (await $.env.get('USERPROFILE').catch(() => undefined))
    const trimmed = home?.trim()
    if (!trimmed) return undefined
    return `${windowsHome(trimmed).replace(/\/+$/, '')}/.claude/scripts/statusline/data/usage-limits-cache.json`
  })().catch(() => undefined)
  return cachePath
}

/** Shares the engine's own readings with the status line script, so it needs no API call. */
async function writeLimitsFile($: EngineInterface, usage: SessionUsage, now: number) {
  const entry = (kind: string) => {
    const found = usage.rateLimits.find(limit => limit.kind === kind)
    return found ? { utilization: found.percentUsed, resets_at: found.resetsAt ?? null } : null
  }
  const week = entry('seven_day')
  const path = week && (await limitsFile($))
  if (!path) return
  const body = { data: { five_hour: entry('five_hour'), seven_day: week }, timestamp: now }
  await $.fs.write(path, JSON.stringify(body, null, 2)).catch(() => undefined)
}

/** Set by register: the options /config gave; the ⚙ overrides come on top, from the state. */
let configuredOptions: Options = DEFAULTS

async function currentOptions($: EngineInterface): Promise<Options> {
  const { value } = await $.state.get({ plugin: 'better-hud', key: 'overrides' } as const).catch(() => ({ value: undefined }))
  return { ...configuredOptions, ...(value ?? {}) }
}

const ALERT_AT = [80, 90]

/** What changed between two readings that is worth a toast: a threshold passed, or a reset. */
function limitAlerts(before: Usage | null, after: Usage, o: Options): string[] {
  if (!before) return []
  const alerts: string[] = []
  const check = (label: string, was?: Limit, now?: Limit) => {
    if (!was || !now) return
    const passed = ALERT_AT.filter(at => was.percent < at && now.percent >= at).pop()
    if (passed !== undefined) {
      const reset = now.resetsInMs !== undefined ? `, remise à zéro dans ${untilReset(now.resetsInMs)}` : ''
      alerts.push(`${label} : ${Math.round(now.percent)} % utilisé${reset}`)
    } else if (was.percent >= 50 && now.percent <= was.percent - 30) {
      alerts.push(`${label} : limite remise à zéro`)
    }
  }
  check(o.fiveHourLabel, before.session, after.session)
  check(o.weekLabel, before.week, after.week)
  return alerts
}

async function alertLimits($: EngineInterface, before: Usage | null, after: Usage) {
  const o = await currentOptions($)
  if (!o.limitAlerts) return
  for (const text of limitAlerts(before, after, o)) $.ui.toast(`Better HUD · ${text}`, { timeoutMs: 8000 })
}

let reading: Promise<void> | undefined
let readAgain = false

/** One read at a time; a call during a read asks for exactly one more afterwards. */
function refreshUsage($: EngineInterface): Promise<void> {
  if (reading) {
    readAgain = true
    return reading
  }
  reading = (async () => {
    do {
      readAgain = false
      try {
        const [usage, now] = await Promise.all([$.session.usage(), $.clock.now()])
        const after = snapshot(usage, now)
        let before: Usage | null = null
        await update($, usageAtom, previous => {
          before = previous
          return after
        })
        await alertLimits($, before, after)
        await writeLimitsFile($, usage, now)
      } catch {
        // The band keeps its last reading.
      }
    } while (readAgain)
  })().finally(() => {
    reading = undefined
  })
  return reading
}

// ── Settings ──────────────────────────────────────────────────────────────────────────────────

/**
 * Flips one option. It applies at once through the session's overrides. When /config lists the
 * option (an installed plugin), it is written there and left out of the mod's store; a folder
 * loaded with --plugin-dir has no /config row, so the store keeps it across sessions.
 */
async function setSwitch($: EngineInterface, field: Switch, value: boolean) {
  const current = await update($, overridesAtom, overrides => ({ ...overrides, [field]: value }))
  const rows = await $.config.list().catch(() => [])
  const row = rows.find(item => item.key.startsWith(PLUGIN) && item.key.endsWith(`.${field}`))
  const written = row ? !(await $.config.set({ key: row.key, value }).catch(() => ({ deny: true }))).deny : false
  const kept: Overrides = { ...current }
  if (written) delete kept[field]
  const saved = await $.store.set(STORE_KEY, kept).then(
    () => true,
    () => false,
  )
  if (!saved && !written) await $.ui.toast('Better HUD : réglage non enregistré')
}

async function restoreSwitches($: EngineInterface) {
  const stored = await $.store.get(STORE_KEY).catch(() => undefined)
  if (!stored || typeof stored !== 'object') return
  const restored: Overrides = {}
  for (const [field] of SWITCHES) {
    const value = (stored as Record<string, unknown>)[field]
    if (typeof value === 'boolean') restored[field] = value
  }
  await update($, overridesAtom, () => restored)
}

// ── Task list ─────────────────────────────────────────────────────────────────────────────────

type Status = TaskItem['status']
type Source = TaskItem['source']
type Fields = Record<string, unknown>

const toStatus = (value: unknown): Status => (value === 'in_progress' || value === 'completed' ? value : 'pending')

const withSource = (tasks: TaskItem[], source: Source, items: TaskItem[]) => [
  ...tasks.filter(task => task.source !== source),
  ...items,
]

/** The desktop app's plan: a whole list, or `advance`, `done: [n]` and `start: n` (1-based). */
function followPlan(tasks: TaskItem[], input: Fields): TaskItem[] {
  if (Array.isArray(input.items)) {
    const items = (input.items as Fields[]).map(
      (item, index): TaskItem => ({
        source: 'plan',
        id: `plan-${index + 1}`,
        label: oneLine(String(item.content ?? '')),
        status: toStatus(item.status),
      }),
    )
    return withSource(tasks, 'plan', items)
  }
  const plan = tasks.filter(task => task.source === 'plan').map(task => ({ ...task }))
  const mark = (position: unknown, status: Status) => {
    const step = plan[Number(position) - 1]
    if (step) step.status = status
  }
  if (input.advance === true) {
    const active = plan.findIndex(step => step.status === 'in_progress')
    if (active >= 0) plan[active]!.status = 'completed'
    const upcoming = plan.find((step, index) => index > active && step.status === 'pending')
    if (upcoming) upcoming.status = 'in_progress'
  }
  if (Array.isArray(input.done)) input.done.forEach(position => mark(position, 'completed'))
  if (input.start !== undefined) mark(input.start, 'in_progress')
  return withSource(tasks, 'plan', plan)
}

function succeeded(result: unknown): result is { result?: Fields } {
  const value = result as { deny?: unknown; isError?: unknown } | undefined
  return value !== undefined && value !== null && !value.deny && value.isError !== true
}

async function followTaskTool($: EngineInterface, tool: string, input: Fields, output: Fields, isMain: boolean) {
  if (tool === 'TodoWrite') {
    if (!isMain || !Array.isArray(input.todos)) return
    const items = (input.todos as Fields[]).map((todo, index): TaskItem => {
      const status = toStatus(todo.status)
      const text = status === 'in_progress' && todo.activeForm ? todo.activeForm : todo.content
      return { source: 'todo', id: `todo-${index + 1}`, label: oneLine(String(text ?? '')), status }
    })
    await update($, tasksAtom, tasks => withSource(tasks, 'todo', items))
    return
  }
  if (tool === 'TaskCreate') {
    const created = output.task as { id?: unknown; subject?: unknown } | undefined
    if (typeof created?.id !== 'string') return
    const item: TaskItem = {
      source: 'task',
      id: created.id,
      label: oneLine(String(created.subject ?? input.subject ?? '')),
      status: 'pending',
    }
    await update($, tasksAtom, tasks => [...tasks.filter(t => t.source !== 'task' || t.id !== item.id), item])
    return
  }
  if (tool === 'TaskUpdate') {
    if (output.success === false) return
    const id = input.taskId
    if (typeof id !== 'string') return
    const isOurs = (task: TaskItem) => task.source === 'task' && task.id === id
    await update($, tasksAtom, tasks => {
      if (input.status === 'deleted') return tasks.filter(task => !isOurs(task))
      return tasks.map(task =>
        isOurs(task)
          ? {
              ...task,
              status: input.status === undefined ? task.status : toStatus(input.status),
              label: typeof input.subject === 'string' ? oneLine(input.subject) : task.label,
            }
          : task,
      )
    })
    return
  }
  if (tool === 'TaskList') {
    if (!Array.isArray(output.tasks)) return
    const items = (output.tasks as Fields[]).map(
      (task): TaskItem => ({
        source: 'task',
        id: String(task.id),
        label: oneLine(String(task.subject ?? '')),
        status: toStatus(task.status),
      }),
    )
    await update($, tasksAtom, tasks => withSource(tasks, 'task', items))
    return
  }
  if (!isMain) return
  if (tool.endsWith('ccd_turn__update_plan')) await update($, tasksAtom, tasks => followPlan(tasks, input))
  // wrap_up closes the turn and checks off the app's list.
  if (tool.endsWith('ccd_turn__wrap_up')) {
    await update($, tasksAtom, tasks =>
      tasks.map(task => (task.source === 'plan' ? { ...task, status: 'completed' as const } : task)),
    )
  }
}

// ── Background work ───────────────────────────────────────────────────────────────────────────

// `idle` is a teammate between turns, waiting for a message: still there, not done.
const ENDED = new Set(['completed', 'failed', 'killed'])
const AGENT_POLL_MS = 5_000

const sameItems = (a: AgentItem[], b: AgentItem[]) =>
  a.length === b.length &&
  a.every((item, i) => item.id === b[i]!.id && item.isDone === b[i]!.isDone && item.label === b[i]!.label)

/** Subagents come from $.agent.list(); one that has left the list has ended. */
async function pollAgents($: EngineInterface) {
  const listed = await $.agent.list().catch(() => undefined)
  if (!listed) return
  await update($, agentsAtom, items => {
    const byId = new Map(items.map(item => [item.id, item]))
    const present = new Set(listed.map(agent => agent.id))
    for (const agent of listed) {
      const label = oneLine(agent.description || agent.name || agent.type)
      byId.set(agent.id, { id: agent.id, label, isDone: ENDED.has(agent.status), kind: 'agent' })
    }
    for (const [id, item] of byId) {
      if (item.kind !== 'job' && !item.isDone && !present.has(id)) byId.set(id, { ...item, isDone: true })
    }
    const next = [...byId.values()]
    return sameItems(next, items) ? items : next
  })
}

async function jobStarted($: EngineInterface, id: string, label: string) {
  const item: AgentItem = { id, label: oneLine(label), isDone: false, kind: 'job' }
  await update($, agentsAtom, items => [...items.filter(other => other.id !== id), item])
}

async function jobsEnded($: EngineInterface, ids: Iterable<string>) {
  const ended = new Set(ids)
  if (ended.size === 0) return
  await update($, agentsAtom, items =>
    items.some(item => ended.has(item.id) && !item.isDone)
      ? items.map(item => (ended.has(item.id) ? { ...item, isDone: true } : item))
      : items,
  )
}

async function followJobTool($: EngineInterface, tool: string, input: Fields, output: Fields) {
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  if (tool === 'Bash' || tool === 'PowerShell') {
    const id = text(output.backgroundTaskId)
    if (id) await jobStarted($, id, text(input.description) || text(input.command) || tool)
  } else if (tool === 'Monitor') {
    const id = text(output.taskId)
    // A persistent monitor runs for the whole session: it is no work that ends.
    if (id && output.persistent !== true) await jobStarted($, id, text(input.description) || 'Moniteur')
  } else if (tool === 'Workflow') {
    const id = text(output.taskId)
    if (id) await jobStarted($, id, text(output.workflowName) || 'Workflow')
  } else if (tool === 'TaskStop') {
    const id = text(input.task_id) || text(input.shell_id) || text(output.task_id)
    if (id) await jobsEnded($, [id])
  }
}

/** The ids a <task-notification> reports as no longer running. */
function endedIds(text: string) {
  const ids: string[] = []
  for (const block of text.split('<task-notification>').slice(1)) {
    const id = /<task-id>\s*([^<]+?)\s*<\/task-id>/.exec(block)?.[1]
    const status = /<status>\s*([^<]+?)\s*<\/status>/.exec(block)?.[1]
    if (id && status !== 'running') ids.push(id)
  }
  return ids
}

type InFlight = { id: string; type: string; description: string; command?: string; name?: string }

/** At a turn's end the Stop hook lists what still runs: every other job has ended. */
async function settleJobs($: EngineInterface, inFlight: readonly InFlight[]) {
  const jobs = inFlight.filter(task => task.type !== 'subagent')
  const live = new Set(jobs.map(task => task.id))
  await update($, agentsAtom, items => {
    const known = new Set(items.map(item => item.id))
    let changed = false
    const settled = items.map(item => {
      if (item.kind !== 'job' || item.isDone || live.has(item.id)) return item
      changed = true
      return { ...item, isDone: true }
    })
    const added = jobs
      .filter(task => !known.has(task.id))
      .map(
        (task): AgentItem => ({
          id: task.id,
          label: oneLine(task.description || task.name || task.command || task.type),
          isDone: false,
          kind: 'job',
        }),
      )
    return changed || added.length > 0 ? [...settled, ...added] : items
  })
}

const tasksDone = (tasks: TaskItem[]) => tasks.length > 0 && tasks.every(task => task.status === 'completed')
const agentsDone = (items: AgentItem[]) => items.length > 0 && items.every(item => item.isDone)

async function setLeaving($: EngineInterface, key: keyof Leaving, level: number) {
  await update($, leavingAtom, leaving => (leaving[key] === level ? leaving : { ...leaving, [key]: level }))
}

/** Fades a row out step by step, then clears it; `clear` keeps a row that came back to work. */
function fadeOut($: EngineInterface, key: keyof Leaving, clear: () => Promise<unknown>) {
  void setLeaving($, key, 1)
  for (let level = 2; level <= FADE_STEPS; level++) {
    $.clock.after((level - 1) * FADE_STEP_MS, () => void setLeaving($, key, level))
  }
  $.clock.after(FADE_STEPS * FADE_STEP_MS, () => {
    void clear()
      .catch(() => undefined)
      .then(() => setLeaving($, key, 0))
  })
}

/** A new request starts a clean count, but only for a list whose work is all done: it fades out. */
async function clearFinished($: EngineInterface) {
  const [{ value: tasks = [] }, { value: agents = [] }] = await Promise.all([
    $.state.get({ plugin: 'better-hud', key: 'tasks' } as const),
    $.state.get({ plugin: 'better-hud', key: 'agents' } as const),
  ])
  if (tasksDone(tasks)) fadeOut($, 'tasks', () => update($, tasksAtom, now => (tasksDone(now) ? [] : now)))
  if (agentsDone(agents)) fadeOut($, 'agents', () => update($, agentsAtom, now => (agentsDone(now) ? [] : now)))
}

// ── Skills, plugins, connectors and tools in use ──────────────────────────────────────────────

const RECENT_MS = 15_000

const KIND_LABEL: Record<Recent['kind'], string> = {
  skill: 'Skill',
  agent: 'Agent',
  connector: 'Connecteur',
  tool: 'Outil chargé',
}

type Found = Omit<Recent, 'at'>

/** Claude.ai connectors go by an id, not a name: the tool's own name says more. */
const ANONYMOUS = /^[0-9a-f]{8}-[0-9a-f]{4}-/i

/** `mcp__<server>__<tool>`; a plugin's server is `plugin_<plugin>_<server>`. The app's own are left out. */
function mcpName(tool: string) {
  const match = /^mcp__(.+?)__(.+)$/.exec(tool)
  if (!match || match[1]!.startsWith('ccd_')) return undefined
  const owned = /^plugin_([^_]+)_(.+)$/.exec(match[1]!)
  const server = owned ? owned[2]! : match[1]!
  return {
    id: match[1]!,
    server: ANONYMOUS.test(server) ? undefined : server,
    plugin: owned?.[1],
    tool: match[2]!,
  }
}

/** `ecc:plan` → the skill `plan` of the plugin `ecc`. */
function skillFound(name: string, plugin?: string): Found {
  const colon = name.indexOf(':')
  const owner = plugin || (colon > 0 ? name.slice(0, colon) : undefined)
  const bare = owner && name.startsWith(`${owner}:`) ? name.slice(owner.length + 1) : name
  return { key: `skill:${owner ?? ''}:${bare}`, kind: 'skill', name: bare, plugin: owner }
}

/** Tools ToolSearch loaded: one entry per connector when it loaded several of one. */
function loadedFound(matches: readonly string[]): Found[] {
  const groups = new Map<string, { names: string[]; mcp: ReturnType<typeof mcpName> }>()
  for (const name of matches) {
    const mcp = mcpName(name)
    if (name.startsWith('mcp__') && !mcp) continue
    const key = mcp ? `mcp:${mcp.id}` : name
    const group = groups.get(key) ?? { names: [], mcp }
    group.names.push(mcp ? mcp.tool : name)
    groups.set(key, group)
  }
  return [...groups].map(([key, { names, mcp }]): Found => {
    const server = mcp ? (mcp.server ?? 'connecteur') : undefined
    if (names.length === 1) return { key: `tool:${key}`, kind: 'tool', name: names[0]!, detail: server, plugin: mcp?.plugin }
    return { key: `tool:${key}`, kind: 'tool', name: server ?? key, detail: `${names.length} outils`, plugin: mcp?.plugin }
  })
}

/** What a finished tool call says was used or loaded. */
function usedBy(tool: string, input: Fields, output: Fields): Found[] {
  if (tool === 'Skill' && typeof input.skill === 'string') return [skillFound(input.skill)]
  if (tool === 'Agent' && typeof input.subagent_type === 'string' && input.subagent_type.includes(':')) {
    const [plugin, ...rest] = input.subagent_type.split(':')
    return [{ key: `agent:${input.subagent_type}`, kind: 'agent', name: rest.join(':'), plugin }]
  }
  if (tool === 'ToolSearch' && Array.isArray(output.matches)) {
    return loadedFound(output.matches.filter((name): name is string => typeof name === 'string'))
  }
  const mcp = mcpName(tool)
  if (!mcp) return []
  return [
    {
      key: `connector:${mcp.id}`,
      kind: 'connector',
      name: mcp.server ?? mcp.tool,
      detail: mcp.server ? mcp.tool : undefined,
      plugin: mcp.plugin,
    },
  ]
}

/** Shows each item for RECENT_MS after its last use; a new use starts its time again. */
async function noteUsed($: EngineInterface, found: readonly Found[]) {
  if (found.length === 0) return
  const now = await $.clock.now()
  const keys = new Set(found.map(item => item.key))
  const items = await update($, recentAtom, items => [
    ...items.filter(item => !keys.has(item.key) && now - item.at < RECENT_MS),
    ...found.map(item => ({ ...item, at: now, fade: 0 })),
  ])
  scheduleRecent($, items, now)
}

let recentTimer: Timer | undefined

/** One timer, set for the next moment an item fades a step or leaves. */
function scheduleRecent($: EngineInterface, items: readonly Recent[], now: number) {
  recentTimer?.cancel()
  recentTimer = undefined
  let next = Infinity
  for (const item of items) {
    for (let step = FADE_STEPS; step >= 0; step--) {
      const at = item.at + RECENT_MS - step * FADE_STEP_MS
      if (at > now && at < next) next = at
    }
  }
  if (next !== Infinity) recentTimer = $.clock.after(next - now, () => void pruneRecent($))
}

/** 0 while an item is fresh, then 1, 2… over its last FADE_STEPS steps. */
function recentFade(age: number) {
  const left = RECENT_MS - age
  return left > FADE_STEPS * FADE_STEP_MS ? 0 : FADE_STEPS - Math.floor((left - 1) / FADE_STEP_MS)
}

async function pruneRecent($: EngineInterface) {
  const now = await $.clock.now().catch(() => undefined)
  if (now === undefined) return
  const kept = await update($, recentAtom, items => {
    const kept = items
      .filter(item => now - item.at < RECENT_MS)
      .map(item => {
        const fade = recentFade(now - item.at)
        return (item.fade ?? 0) === fade ? item : { ...item, fade }
      })
    return kept.length === items.length && kept.every((item, i) => item === items[i]) ? items : kept
  })
  scheduleRecent($, kept, now)
}

// ── Turn timer ────────────────────────────────────────────────────────────────────────────────

let ticker: Timer | undefined

function stopTicker() {
  ticker?.cancel()
  ticker = undefined
}

async function turnStarted($: EngineInterface) {
  const now = await $.clock.now()
  await update($, turnAtom, turn => ({ last: turn.last, startedAt: now, elapsedMs: 0 }))
  stopTicker()
  // Once a second, and only while the turn runs.
  ticker = $.clock.every(1000, () => {
    void $.clock.now().then(at =>
      update($, turnAtom, turn => (turn.startedAt === undefined ? turn : { ...turn, elapsedMs: at - turn.startedAt })),
    )
  })
}

async function turnEnded($: EngineInterface, durationMs: number, usage: TurnUsage | undefined, isAborted: boolean) {
  stopTicker()
  const input = usage ? usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens : 0
  await update($, turnAtom, () => ({
    last: {
      durationMs,
      input,
      output: usage?.output_tokens ?? 0,
      cache: usage && input > 0 ? Math.round((100 * usage.cache_read_input_tokens) / input) : undefined,
      isAborted,
    },
  }))
}

/** What the ⏱ chip says: the running turn's time, or the last turn's figures. */
function turnText(turn: TurnInfo): { time: string; rest: string; isRunning: boolean } | undefined {
  if (turn.startedAt !== undefined) return { time: duration(turn.elapsedMs ?? 0), rest: '', isRunning: true }
  const last = turn.last
  if (!last) return undefined
  const parts = [
    ...(last.input > 0 || last.output > 0 ? [`${kilo(last.input)}→${kilo(last.output)}`] : []),
    ...(last.cache !== undefined ? [`cache ${last.cache}%`] : []),
    ...(last.isAborted ? ['interrompu'] : []),
  ]
  return { time: duration(last.durationMs), rest: parts.map(part => ` · ${part}`).join(''), isRunning: false }
}

/** After a /clear: a new conversation starts with an empty band. */
async function resetBand($: EngineInterface) {
  stopTicker()
  recentTimer?.cancel()
  recentTimer = undefined
  await Promise.all([
    update($, tasksAtom, () => []),
    update($, agentsAtom, () => []),
    update($, recentAtom, () => []),
    update($, leavingAtom, () => ({ tasks: 0, agents: 0 })),
    update($, turnAtom, () => ({})),
  ])
}

// ── Layout ────────────────────────────────────────────────────────────────────────────────────

/** A chip's fixed text and how many bars it holds; the bars share the rest of the row. */
type Piece = { text: string; parts: number; bars: number }

type Metrics = {
  unit: number // what one character cell measures in the bar's unit
  chipGap: number
  partGap: number
  frame: number
  tail: number // room kept at the row's end (the ⚙ button)
  min: number
  max: number
}

const FALLBACK_COLUMNS = 100
const USABLE = 0.9 // of the row; the rest keeps it from wrapping on a rounding error
const DESKTOP_CELL = 7.5 // CSS px per character cell, about

function barLength(columns: number, pieces: readonly Piece[], m: Metrics) {
  const bars = pieces.reduce((sum, piece) => sum + piece.bars, 0)
  if (bars === 0) return Math.round(m.min * m.unit)
  const taken = pieces.reduce((sum, p) => sum + p.text.length + (p.parts - 1) * m.partGap + m.frame + m.chipGap, 0)
  const free = Math.floor(columns * USABLE) - taken - m.tail
  return Math.round(Math.max(m.min, Math.min(m.max, Math.floor(free / bars))) * m.unit)
}

// ── Drawing ───────────────────────────────────────────────────────────────────────────────────

const BAR_HEIGHT = 4
const PILL_HEIGHT = 16
const PILL_MIN = 84

function clampFill(percent: number, width: number) {
  return Math.max(0, Math.min(width, Math.round((percent * width) / 100)))
}

function barImage(percent: number, color: string, width: number, fade = 0) {
  const fill = clampFill(percent, width)
  const r = BAR_HEIGHT / 2
  const opacity = BAR_OPACITY[Math.min(fade, FADE_STEPS)]
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${BAR_HEIGHT}" viewBox="0 0 ${width} ${BAR_HEIGHT}" opacity="${opacity}">` +
    `<rect width="${width}" height="${BAR_HEIGHT}" rx="${r}" fill="${COLOR.track}" fill-opacity="0.25"/>` +
    `<rect width="${fill}" height="${BAR_HEIGHT}" rx="${r}" fill="${color}"/></svg>`
  )
}

/** The context window: a pill with the token count inside. */
function pillImage(context: NonNullable<Usage['context']>, width: number) {
  const fill = clampFill(context.percent, width)
  const r = PILL_HEIGHT / 2
  const clip = `hud-pill-${width}-${fill}`
  const back = `<rect width="${width}" height="${PILL_HEIGHT}" fill="${COLOR.pill}"/>`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${PILL_HEIGHT}" viewBox="0 0 ${width} ${PILL_HEIGHT}">` +
    `<defs><clipPath id="${clip}"><rect width="${width}" height="${PILL_HEIGHT}" rx="${r}"/></clipPath></defs>` +
    `<g clip-path="url(#${clip})">${back}<rect width="${fill}" height="${PILL_HEIGHT}" fill="${COLOR.pillFill}"/></g>` +
    `<text x="${width / 2}" y="11.5" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, system-ui, sans-serif" ` +
    `font-size="10.5" font-weight="700" fill="#ffffff" stroke="#000000" stroke-opacity="0.35" stroke-width="2" paint-order="stroke">` +
    `${contextText(context)}</text></svg>`
  )
}

function cells(percent: number, count: number) {
  const fill = clampFill(percent, count)
  return '█'.repeat(fill) + '░'.repeat(count - fill)
}

type Meter = {
  key: 'tasks' | 'agents'
  title: string
  done: number
  total: number
  percent: number
  running: number
  detail?: string
  fade?: number
}

/** Tâches and Arrière-plan. Full labels list every running job; short ones name the first, cut. */
function meters(tasks: TaskItem[], agents: AgentItem[], fullLabels: boolean): Meter[] {
  const label = (text: string | undefined) => (text ? (fullLabels ? text : shorten(text)) : undefined)
  const list: Meter[] = []
  if (tasks.length > 0) {
    const done = tasks.filter(task => task.status === 'completed').length
    const active = tasks.find(task => task.status === 'in_progress')
    list.push({
      key: 'tasks',
      title: 'Tâches',
      done,
      total: tasks.length,
      percent: ratio(done, tasks.length),
      running: 0,
      detail: label(active?.label),
    })
  }
  if (agents.length > 0) {
    const live = agents.filter(item => !item.isDone)
    const done = agents.length - live.length
    const detail = fullLabels ? live.map(item => item.label).join(' · ') : live[0]?.label
    list.push({
      key: 'agents',
      title: 'Arrière-plan',
      done,
      total: agents.length,
      percent: ratio(done, agents.length),
      running: live.length,
      detail: label(detail),
    })
  }
  return list
}

type Chip = { key: string; label: string; color: string } & Limit

// ── Register ──────────────────────────────────────────────────────────────────────────────────

export const register: Register = (on, rawOptions) => {
  const configured = readOptions(rawOptions)
  configuredOptions = configured

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await restoreSwitches($)
    void refreshUsage($)
    void pollAgents($)
    $.clock.every(configured.refreshSeconds * 1000, () => refreshUsage($))
    $.clock.every(AGENT_POLL_MS, () => {
      void pollAgents($)
      void pruneRecent($)
    })
    void pruneRecent($)
    return result
  })

  // The observers below never stand in the way: on any failure the event goes on untouched.
  on('prompt.submit', async ($, e, next) => {
    const kind = e.origin?.kind
    if (kind === 'task-notification') await jobsEnded($, endedIds(e.text))
    else if (kind === undefined || kind === 'composer' || kind === 'bridge' || kind === 'sdk') await clearFinished($)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    if (!succeeded(result)) return result
    const tool = e.tool as string
    const input = e as unknown as Fields
    const output = (result.result ?? {}) as Fields
    try {
      if (/^(TodoWrite|TaskCreate|TaskUpdate|TaskList)$|ccd_turn__(update_plan|wrap_up)$/.test(tool)) {
        await followTaskTool($, tool, input, output, e.agentId === undefined)
      } else if (/^(Bash|PowerShell|Monitor|Workflow|TaskStop)$/.test(tool)) {
        await followJobTool($, tool, input, output)
      } else if (tool === 'Agent') {
        void pollAgents($)
      }
      await noteUsed($, usedBy(tool, input, output))
    } catch {
      // Tracking is best effort.
    }
    return result
  }).catch(($, e, next) => next(e))

  // A skill also runs from the prompt (/name), with no Skill tool call.
  on('skill.prompt', async ($, e, next) => {
    const result = await next(e)
    await noteUsed($, [skillFound(e.skill, e.pluginName)]).catch(() => undefined)
    return result
  }).catch(($, e, next) => next(e))

  on('classic.Stop', async ($, e, next) => {
    const result = await next(e)
    if (e.background_tasks) await settleJobs($, e.background_tasks).catch(() => undefined)
    return result
  }).catch(($, e, next) => next(e))

  on('turn.start', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined) void pollAgents($)
    else await turnStarted($).catch(() => undefined)
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    void refreshUsage($)
    if (e.agentId !== undefined) void pollAgents($)
    else await turnEnded($, e.durationMs, e.usage, e.isAborted).catch(() => undefined)
    return result
  })

  // A /clear raises no session.start: the band empties here.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') await resetBand($).catch(() => undefined)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.measure', async ($, e, next) => {
    const result = await next(e)
    void refreshUsage($)
    void pollAgents($)
    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const [usage, isOpen, overrides, tasks, agents, used, leaving, turn] = await Promise.all([
      read($, usageAtom),
      read($, settingsOpenAtom),
      read($, overridesAtom),
      read($, tasksAtom),
      read($, agentsAtom),
      read($, recentAtom),
      read($, leavingAtom),
      read($, turnAtom),
    ])
    const o: Options = { ...configured, ...overrides }
    // A row fades only while all its work is done: one that took new work shows in full.
    const progress = (o.showProgress ? meters(tasks, agents, o.fullLabels) : []).map(meter => ({
      ...meter,
      fade: meter.percent >= 100 && meter.running === 0 ? leaving[meter.key] : 0,
    }))
    const recent = o.showLoaded ? used : []
    const timer = o.showTurn ? turnText(turn) : undefined
    if (usage === null && progress.length === 0 && recent.length === 0 && !timer) return next(e)

    const isTerminal = e.surface === 'terminal'
    // The band's own column: less than the terminal beside a docked pane.
    const columns = e.props.bodyColumns || e.viewport?.columns || FALLBACK_COLUMNS
    const chips: Chip[] = []
    if (usage && o.showFiveHour && usage.session) {
      chips.push({ key: 'five-hour', label: o.fiveHourLabel, color: usageColor(usage.session.percent), ...usage.session })
    }
    if (usage && o.showWeek && usage.week) {
      chips.push({ key: 'week', label: o.weekLabel, color: usageColor(usage.week.percent), ...usage.week })
    }
    const session = usage && o.showSession ? usage : undefined
    const context = session?.context

    // Each chip's words besides its bar, so the bars share what is left of the row.
    const words = (chip: Chip) => [
      chip.label,
      `${Math.round(chip.percent)}%`,
      ...(o.showPace && chip.pace !== undefined ? [signed(chip.pace)] : []),
      ...(o.showReset && chip.resetsInMs !== undefined ? [untilReset(chip.resetsInMs)] : []),
    ]
    const pieces: Piece[] = chips.map(chip => ({
      text: words(chip).join(' '),
      parts: words(chip).length + (o.showBars ? 1 : 0),
      bars: o.showBars ? 1 : 0,
    }))
    if (session) {
      pieces.unshift({
        text: [o.sessionLabel, money(session.cost), isTerminal && context ? contextText(context) : ''].filter(Boolean).join(' '),
        parts: context ? 3 : 2,
        bars: context && (o.showBars || !isTerminal) ? 1 : 0,
      })
    }
    if (timer) pieces.push({ text: `⏱ ${timer.time}${timer.rest}`, parts: 1, bars: 0 })
    // Tâches and Arrière-plan share one label width and one bar length, so their bars start and
    // end at the same place. Sized for the widest of the meters shown.
    const titleWidth = Math.max(0, ...progress.map(meter => meter.title.length))
    const meterPiece = (meter: Meter, withDetail = false): Piece[] => {
      const tail = withDetail
        ? `${meter.running > 0 ? ` ⟳ ${meter.running} en cours` : ''}${meter.detail ? ` · ${meter.detail}` : ''}`
        : ''
      const text = `${meter.title.padEnd(titleWidth)} ${meter.percent}% ${meter.done}/${meter.total}${tail}`
      return [{ text, parts: 4, bars: 1 }]
    }
    // Short labels on the terminal put the meters on one row: they share it, words included.
    const sharedBar = (metrics: Metrics) =>
      isTerminal && !o.fullLabels
        ? barLength(columns, progress.flatMap(meter => meterPiece(meter, true)), metrics)
        : Math.min(...progress.map(meter => barLength(columns, meterPiece(meter), metrics)))

    const { Box, Text, Button } = $.ui.resolve(e)
    const gear = (
      <Button key="gear" label="⚙" plain dimColor={!isOpen} onPress={() => update($, settingsOpenAtom, open => !open)} />
    )
    const settings = isOpen && (
      <Box key="settings" flexDirection="row" gap={1} flexWrap="wrap">
        {SWITCHES.map(([field, label]) => (
          <Button
            key={`toggle-${field}`}
            label={`${o[field] ? '✓' : '·'} ${label}`}
            dimColor={!o[field]}
            onPress={() => setSwitch($, field, !o[field])}
          />
        ))}
      </Box>
    )
    const hasUsageRow = session !== undefined || chips.length > 0
    // One line on top, words that wrap: the kind, the name, then the detail and the plugin.
    // Each item fades on its own; the ⚡ goes with the last one.
    const lastFade = Math.min(...recent.map(item => item.fade ?? 0))
    const loaded = recent.length > 0 && (
      <Text key="recent" wrap="wrap">
        <Text color={tone(lastFade, COLOR.info)} dimColor={faint(lastFade)}>
          ⚡
        </Text>
        {recent.map(item => {
          const fade = item.fade ?? 0
          return (
            <Text key={item.key}>
              <Text dimColor color={tone(fade)}>
                {'  '}
                {KIND_LABEL[item.kind]}{' '}
              </Text>
              <Text bold={fade === 0} color={tone(fade)} dimColor={faint(fade)}>
                {item.name}
              </Text>
              {item.detail && (
                <Text dimColor color={tone(fade)}>
                  {' '}
                  · {item.detail}
                </Text>
              )}
              {item.plugin && (
                <Text dimColor color={tone(fade)}>
                  {' '}
                  (plugin {item.plugin})
                </Text>
              )}
            </Text>
          )
        })}
      </Text>
    )

    if (isTerminal) {
      const term: Metrics = { unit: 1, chipGap: 3, partGap: 1, frame: 0, tail: 2, min: 3, max: 40 }
      const size = barLength(columns, pieces, term)
      const meterBar = sharedBar({ ...term, max: 30 })
      return (
        <Box flexDirection="column">
          {loaded}
          {progress.length > 0 && (
            <Box key="progress" flexDirection={o.fullLabels ? 'column' : 'row'} columnGap={3}>
              {progress.map(meter => (
                <Text key={meter.key} wrap="wrap">
                  <Text dimColor color={tone(meter.fade)}>
                    {meter.title.padEnd(titleWidth)}{' '}
                  </Text>
                  <Text color={tone(meter.fade, progressColor(meter.percent))} dimColor={faint(meter.fade)}>
                    {cells(meter.percent, meterBar)}{' '}
                  </Text>
                  <Text bold={meter.fade === 0} color={tone(meter.fade)} dimColor={faint(meter.fade)}>
                    {meter.percent}%
                  </Text>
                  <Text dimColor color={tone(meter.fade)}>
                    {' '}
                    {meter.done}/{meter.total}
                  </Text>
                  {meter.running > 0 && <Text color={COLOR.warn}> ⟳ {meter.running} en cours</Text>}
                  {meter.detail && (
                    <Text dimColor color={tone(meter.fade)}>
                      {' '}
                      · {meter.detail}
                    </Text>
                  )}
                </Text>
              ))}
            </Box>
          )}
          <Box key="usage" flexDirection="row" gap={3}>
            {session && (
              <Text key="session">
                <Text dimColor>{o.sessionLabel} </Text>
                {context && (
                  <Text color={COLOR.info}>
                    {o.showBars ? `${cells(context.percent, size)} ` : ''}
                    {contextText(context)}{' '}
                  </Text>
                )}
                <Text bold>{money(session.cost)}</Text>
              </Text>
            )}
            {chips.map(chip => (
              <Text key={chip.key}>
                <Text dimColor>{chip.label} </Text>
                {o.showBars && <Text color={chip.color}>{cells(chip.percent, size)} </Text>}
                <Text bold>{Math.round(chip.percent)}%</Text>
                {o.showPace && chip.pace !== undefined && <Text color={paceColor(chip.pace)}> {signed(chip.pace)}</Text>}
                {o.showReset && chip.resetsInMs !== undefined && <Text dimColor> {untilReset(chip.resetsInMs)}</Text>}
              </Text>
            ))}
            {timer && (
              <Text key="turn">
                <Text color={timer.isRunning ? COLOR.info : undefined} dimColor={!timer.isRunning}>
                  ⏱{' '}
                </Text>
                <Text bold={timer.isRunning}>{timer.time}</Text>
                {timer.rest && <Text dimColor>{timer.rest}</Text>}
              </Text>
            )}
            {gear}
          </Box>
          {settings}
        </Box>
      )
    }

    const { Svg } = $.ui.resolve(e)
    const frame = { borderStyle: 'round', borderDimColor: true, paddingX: 1 }
    const desk: Metrics = { unit: DESKTOP_CELL, chipGap: 1, partGap: 1, frame: 4, tail: 4, min: 3, max: 34 }
    const size = barLength(columns, pieces, desk)
    const chipBar = Math.max(24, size)
    const pill = Math.max(PILL_MIN, size)
    const meterBar = Math.max(48, sharedBar({ ...desk, max: 24 }))
    const rowGap = 1

    return (
      <Box flexDirection="column" gap={1}>
        {loaded && (
          <Box key="recent" flexDirection="row" flexWrap="wrap" {...frame}>
            {loaded}
          </Box>
        )}
        {progress.length > 0 && (
          <Box key="progress" flexDirection="row" gap={rowGap} flexWrap="wrap" alignItems="center">
            {progress.map(meter => (
              <Box
                key={meter.key}
                flexDirection="row"
                flexWrap="wrap"
                flexShrink={1}
                alignItems="center"
                columnGap={1}
                {...frame}
              >
                <Box key="title" width={titleWidth + 1} flexShrink={0}>
                  <Text dimColor color={tone(meter.fade)}>
                    {meter.title}
                  </Text>
                </Box>
                <Svg
                  source={barImage(meter.percent, progressColor(meter.percent), meterBar, meter.fade)}
                  alt={`${meter.title} ${meter.percent}%`}
                  width={meterBar}
                  height={BAR_HEIGHT}
                />
                <Text bold={meter.fade === 0} color={tone(meter.fade)} dimColor={faint(meter.fade)}>
                  {meter.percent}%
                </Text>
                <Text dimColor color={tone(meter.fade)}>
                  {meter.done}/{meter.total}
                </Text>
                {meter.running > 0 && <Text color={COLOR.warn}>⟳ {meter.running} en cours</Text>}
                {meter.detail && (
                  <Text dimColor color={tone(meter.fade)} wrap="wrap">
                    · {meter.detail}
                  </Text>
                )}
              </Box>
            ))}
          </Box>
        )}
        <Box key="usage" flexDirection="row" gap={rowGap} flexWrap="wrap" alignItems="center">
          {session && (
            <Box key="session" flexDirection="row" alignItems="center" gap={1} {...frame}>
              <Text dimColor>{o.sessionLabel}</Text>
              {context && (
                <Svg
                  source={pillImage(context, pill)}
                  alt={`Contexte ${contextText(context)}`}
                  width={pill}
                  height={PILL_HEIGHT}
                />
              )}
              <Text bold>{money(session.cost)}</Text>
            </Box>
          )}
          {hasUsageRow &&
            chips.map(chip => (
              <Box key={chip.key} flexDirection="row" alignItems="center" gap={1} {...frame}>
                <Text dimColor>{chip.label}</Text>
                {o.showBars && (
                  <Svg
                    source={barImage(chip.percent, chip.color, chipBar)}
                    alt={`${chip.label} ${Math.round(chip.percent)}%`}
                    width={chipBar}
                    height={BAR_HEIGHT}
                  />
                )}
                <Text bold>{Math.round(chip.percent)}%</Text>
                {o.showPace && chip.pace !== undefined && (
                  <Text bold color={paceColor(chip.pace)}>
                    {signed(chip.pace)}
                  </Text>
                )}
                {o.showReset && chip.resetsInMs !== undefined && <Text dimColor>{untilReset(chip.resetsInMs)}</Text>}
              </Box>
            ))}
          {timer && (
            <Box key="turn" flexDirection="row" alignItems="center" gap={1} {...frame}>
              <Text color={timer.isRunning ? COLOR.info : undefined} dimColor={!timer.isRunning}>
                ⏱
              </Text>
              <Text bold={timer.isRunning}>{timer.time}</Text>
              {timer.rest && <Text dimColor>{timer.rest.replace(/^ · /, '')}</Text>}
            </Box>
          )}
          {gear}
        </Box>
        {settings}
      </Box>
    )
  })
}
