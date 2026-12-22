/**
 * Better HUD: a band above the prompt.
 *
 *   In use       for 15 s: a skill, plugin agent or connector just used, or tools just loaded
 *   Tasks        the session's task list, % done and the step under way
 *   Background  subagents, background shells, monitors and workflows, % done and what still runs
 *   S · 5h · Week session cost (and today's) and context, then the 5-hour and weekly limits with
 *                 pace and reset, a gateway's spend limit, the model and effort, and ⏱ the running
 *                 turn's time, or the last turn's time, tokens and cache share
 *
 * A permission dialog waiting shows on top; a tool that fails shows for 15 s on the In use line.
 * S opens the context window by category. A running background item opens or stops on a press.
 * A notification warns when a limit passes 80 % and 90 %, and when it resets. /hud hides the band or
 * flips an option.
 *
 * @author Fargus
 * @license MIT
 */
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionUsage, Timer, TurnUsage } from 'claude-code'

import type {
  AgentItem,
  ConfigValues,
  ContextDetail,
  Language,
  Leaving,
  Limit,
  Glide,
  ModelInfo,
  Overrides,
  Recent,
  Sample,
  Style,
  TaskItem,
  TurnInfo,
  Usage,
  Waiting,
  Notice,
} from '../types'

// ── Options ───────────────────────────────────────────────────────────────────────────────────

const PLUGIN = 'better-hud'

/** Standard: framed chips; Minimal: text alone, no frames; Neon: vivid colors and colored frames. */
const STYLES = ['standard', 'minimal', 'neon'] as Style[]

/** Auto follows the system's language: French where it is French, English anywhere else. */
const LANGUAGES = ['auto', 'en', 'fr'] as Language[]

let isFrench = false

/** The band speaks the language in force: each text is written here in both. */
const say = (english: string, french: string) => (isFrench ? french : english)

/** Before a value: `5h: 82%` in English, `5h : 82 %` in French. */
const colon = () => say(':', ' :')
const percentText = (percent: number) => `${Math.round(percent)}${say('%', ' %')}`

function speak(language: Language) {
  isFrench = language === 'auto' ? /^fr\b/i.test(Intl.DateTimeFormat().resolvedOptions().locale) : language === 'fr'
}

/** The ⚙ panel's rows, in order; Advanced is left to /config. */
const GROUPS = ['Limits', 'Details', 'Session', 'Activity', 'Appearance', 'Advanced'] as const
const GROUP_FR: Record<Group, string> = {
  Limits: 'Limites',
  Details: 'Détails',
  Session: 'Session',
  Activity: 'Activité',
  Appearance: 'Apparence',
  Advanced: 'Avancé',
}
type Group = (typeof GROUPS)[number]

/**
 * Every option, once: its key in /config, its name in the ⚙ panel and /hud, its group and its
 * default. `needs`: it shows nothing while none of those options is on. `aliases`: older names
 * /hud still knows. The manifest's userConfig lists the same keys, defaults and order.
 */
export const OPTIONS = [
  { key: 'showFiveHour', label: '5h', fr: '5h', group: 'Limits', value: true },
  { key: 'showWeek', label: 'Week', fr: 'Semaine', group: 'Limits', value: true },
  { key: 'showSpend', label: 'Spend cap', fr: 'Plafond', group: 'Limits', value: true },
  { key: 'limitAlerts', label: 'Alerts', fr: 'Alertes', group: 'Limits', value: true },
  { key: 'showBars', label: 'Bars', fr: 'Barres', group: 'Details', value: true, needs: ['showFiveHour', 'showWeek', 'showSpend'] },
  { key: 'showPace', label: 'Pace', fr: 'Rythme', group: 'Details', value: false, needs: ['showFiveHour', 'showWeek'] },
  { key: 'showReset', label: 'Reset', fr: 'Remise à zéro', group: 'Details', value: true, needs: ['showFiveHour', 'showWeek', 'showSpend'] },
  { key: 'showSparkline', label: 'Curve', fr: 'Courbe', group: 'Details', value: false, needs: ['showFiveHour'] },
  { key: 'showForecast', label: 'Forecast', fr: 'Prévision', group: 'Details', value: true, needs: ['showFiveHour', 'showWeek'] },
  { key: 'showSession', label: 'Cost', fr: 'Coût', group: 'Session', value: false, aliases: ['session'] },
  { key: 'showDaily', label: 'Today', fr: 'Jour', group: 'Session', value: false, needs: ['showSession'] },
  { key: 'showModel', label: 'Model', fr: 'Modèle', group: 'Session', value: false },
  { key: 'showTurn', label: 'Timer', fr: 'Chrono', group: 'Session', value: false },
  { key: 'showProgress', label: 'Tasks', fr: 'Tâches', group: 'Activity', value: true },
  { key: 'fullLabels', label: 'Full text', fr: 'Texte entier', group: 'Activity', value: true, needs: ['showProgress'] },
  { key: 'showLoaded', label: 'In use', fr: 'Chargés', group: 'Activity', value: true },
  { key: 'showIssues', label: 'Errors', fr: 'Erreurs', group: 'Activity', value: true },
  { key: 'jobAlerts', label: 'Job done', fr: 'Fin des travaux', group: 'Activity', value: true, needs: ['showProgress'] },
  { key: 'style', label: 'Style', fr: 'Style', group: 'Appearance', value: 'standard' },
  { key: 'themeColors', label: 'Theme colors', fr: 'Couleurs du thème', group: 'Appearance', value: true },
  { key: 'waitSound', label: 'Waiting sound', fr: 'Son d’attente', group: 'Appearance', value: true, aliases: ['son', 'sound'] },
  { key: 'language', label: 'Language', fr: 'Langue', group: 'Appearance', value: 'auto', aliases: ['lang'] },
  { key: 'sessionLabel', label: 'Cost label', fr: 'Libellé du coût', group: 'Advanced', value: 'S' },
  { key: 'fiveHourLabel', label: '5h label', fr: 'Libellé 5h', group: 'Advanced', value: '5h' },
  { key: 'weekLabel', label: 'Week label', fr: 'Libellé semaine', group: 'Advanced', value: '' },
  { key: 'refreshSeconds', label: 'Refresh (seconds)', fr: 'Actualisation (secondes)', group: 'Advanced', value: 30 },
] as const satisfies ReadonlyArray<{
  key: string
  label: string
  fr: string
  group: Group
  value: boolean | string | number
  needs?: readonly string[]
  aliases?: readonly string[]
}>

type Option = (typeof OPTIONS)[number]
type OptionKey = Option['key']
type Widen<T> = T extends boolean ? boolean : T extends number ? number : string

type Options = { [O in Option as O['key']]: O['key'] extends 'style' ? Style : O['key'] extends 'language' ? Language : Widen<O['value']> }

/** The boolean options of the ⚙ panel, which a press or `/hud <option> on|off` flips. */
type SwitchOption = Extract<Option, { value: boolean }>
type Choice = Partial<Record<OptionKey, boolean | string>>

const DEFAULTS = Object.fromEntries(OPTIONS.map(option => [option.key, option.value])) as Options
const PANEL_KEYS = OPTIONS.filter(option => option.group !== 'Advanced').map(option => option.key) as OptionKey[]
const isSwitch = (option: Option): option is SwitchOption => typeof option.value === 'boolean'

const optionName = (option: Option) => say(option.label, option.fr)
const groupName = (group: Group) => say(group, GROUP_FR[group])
const styleName = (style: Style) => ({ standard: 'Standard', minimal: 'Minimal', neon: say('Neon', 'Néon') })[style]
const languageName = (language: Language) => ({ auto: 'Auto', en: 'English', fr: 'Français' })[language]

/** A choice of the panel, not a switch, with its value: `Style: Standard`. */
const choiceText = (option: Option, o: Options) =>
  `${optionName(option)}${colon()} ${option.key === 'language' ? languageName(o.language) : styleName(o.style)}`

/** The weekly limit's name on its chip: the /config one, else the language's own. */
const weekName = (o: Options) => o.weekLabel || say('Week', 'Semaine')

/** An option the band ignores just now: none of the options it needs is on. */
const idle = (option: Option, o: Options) =>
  'needs' in option && !option.needs.some(key => o[key as OptionKey] === true)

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
  if (!STYLES.includes(result.style)) result.style = DEFAULTS.style
  if (!LANGUAGES.includes(result.language)) result.language = DEFAULTS.language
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
const modelAtom = atom({ plugin: 'better-hud', key: 'model' } as const, {} as ModelInfo)
const waitingAtom = atom({ plugin: 'better-hud', key: 'waiting' } as const, null as Waiting | null)
const contextOpenAtom = atom({ plugin: 'better-hud', key: 'contextOpen' } as const, false)
const contextDetailAtom = atom({ plugin: 'better-hud', key: 'contextDetail' } as const, null as ContextDetail | null)
const hiddenAtom = atom({ plugin: 'better-hud', key: 'hidden' } as const, false)
const configAtom = atom({ plugin: 'better-hud', key: 'config' } as const, {} as ConfigValues)
const glideAtom = atom({ plugin: 'better-hud', key: 'glide' } as const, {} as Glide)
const historyAtom = atom({ plugin: 'better-hud', key: 'history' } as const, [] as Sample[])
const tickAtom = atom({ plugin: 'better-hud', key: 'tick' } as const, 0)
const noticesAtom = atom({ plugin: 'better-hud', key: 'notices' } as const, [] as Notice[])
const limitOpenAtom = atom({ plugin: 'better-hud', key: 'limitOpen' } as const, null as string | null)

const STORE_KEY = 'overrides'
const HIDDEN_KEY = 'hidden'
const DAILY_KEY = 'daily'
const HISTORY_KEY = 'history'

// ── Look ──────────────────────────────────────────────────────────────────────────────────────

type Palette = {
  ok: string
  warn: string
  high: string
  danger: string
  track: string
  info: string
  pill: string
  pillFill: string
  agent: string
  connector: string
  marker: string
}

const STANDARD: Palette = {
  ok: '#57ab5a',
  warn: '#d4a72c',
  high: '#ff8700',
  danger: '#e5534b',
  track: '#8b8b8b',
  info: '#539bf5',
  pill: '#3a3f47',
  pillFill: '#2f6fd1',
  agent: '#b083f0',
  connector: '#39c5cf',
  marker: '#e6edf3',
}

const NEON: Palette = {
  ok: '#39ff14',
  warn: '#ffe600',
  high: '#ff9f1c',
  danger: '#ff2b6d',
  track: '#6b6b9a',
  info: '#00e5ff',
  pill: '#1b1b2f',
  pillFill: '#7b2ff7',
  agent: '#ff4fd8',
  connector: '#00ffc8',
  marker: '#ffffff',
}

/** The palette of the style in force; set at the start of each drawing. */
let C: Palette = STANDARD

/** With the theme's colors on, the text takes the theme's own for each role; the bars keep theirs. */
const THEME_ROLE: Partial<Record<keyof Palette, string>> = {
  ok: 'success',
  warn: 'warning',
  high: 'warning',
  danger: 'error',
  info: 'suggestion',
  agent: 'planMode',
  connector: 'ide',
}

let useTheme = false

/** A text color: the palette's, or the theme's for the same role. */
function ink(color: string | undefined) {
  if (!useTheme || color === undefined) return color
  const role = (Object.keys(THEME_ROLE) as Array<keyof Palette>).find(key => C[key] === color)
  return (role && THEME_ROLE[role]) ?? color
}

/** The chip's frame turns orange from 80 %, red from 90 %. */
const alertColor = (percent: number) => (percent >= 90 ? C.danger : percent >= 80 ? C.high : undefined)

/** Green below half, then yellow, orange, and red from 90 %. */
function usageColor(percent: number) {
  return percent < 50 ? C.ok : percent < 75 ? C.warn : percent < 90 ? C.high : C.danger
}

/** Pace ≥ 0: spending slower than time passes. A small deficit is yellow, a large one red. */
function paceColor(pace: number) {
  return pace >= 0 ? C.ok : pace > -10 ? C.warn : C.danger
}

const progressColor = (percent: number) => (percent >= 100 ? C.ok : C.info)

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

/** The pace in whole points: +53%, -4%. */
const signed = (pace: number) => {
  const points = Math.round(pace)
  return `${points < 0 ? '' : '+'}${points}%`
}

/** A span in minutes: 45m, 1h40, then 2j past a day. */
function minutesText(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h${two(minutes % 60)}` : `${Math.floor(hours / 24)}${say('d', 'j')}`
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY_NAMES_FR = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.']

/** A clock time: 18:40 today, mar. 14:00 another day. */
function clockText(at: number, now: number) {
  const date = new Date(at)
  const time = `${two(date.getHours())}:${two(date.getMinutes())}`
  return dayOf(at) === dayOf(now) ? time : `${(isFrench ? DAY_NAMES_FR : DAY_NAMES)[date.getDay()]} ${time}`
}

/** The single largest unit: 45m, 13h, 6j. */
function untilReset(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}${say('d', 'j')}`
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
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m${two(seconds % 60)}s`
  return `${Math.floor(minutes / 60)}h${two(minutes % 60)}`
}

function contextText(context: NonNullable<Usage['context']>) {
  const used = context.tokens ?? Math.round((context.percent * context.window) / 100)
  return `${kilo(used)}/${kilo(context.window)}`
}

const two = (n: number) => String(n).padStart(2, '0')

/** The local calendar day of a moment: 2026-12-04. */
function dayOf(ms: number) {
  const date = new Date(ms)
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

/** `claude-opus-5-5` → Opus 5.5; `claude-sonnet-4-20250514` → Sonnet 4; an alias, capitalized. */
function modelName(id: string) {
  const wide = /\[1m\]/i.test(id) ? ' 1M' : ''
  const match = /(?:claude-)?(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2}))?(?!\d)/i.exec(id)
  const family = (word: string) => word[0]!.toUpperCase() + word.slice(1).toLowerCase()
  if (match) return `${family(match[1]!)} ${match[2]}${match[3] ? `.${match[3]}` : ''}${wide}`
  const bare = id.replace(/\[1m\]/i, '').trim()
  return bare ? `${family(bare)}${wide}` : id
}

// ── Reading usage ─────────────────────────────────────────────────────────────────────────────

const HOUR = 3_600_000
const WINDOWS: Record<string, number> = { five_hour: 5 * HOUR, seven_day: 7 * 24 * HOUR }

/** A limit's reading; a window of no known length (a spend limit) has no pace. */
function readLimit(usage: SessionUsage, kind: string, now: number): Limit | undefined {
  const found = usage.rateLimits.find(limit => limit.kind === kind)
  if (!found) return undefined
  const resetsInMs = found.resetsAt ? Date.parse(found.resetsAt) - now : Number.NaN
  if (Number.isNaN(resetsInMs)) return { percent: found.percentUsed }
  // The reading is the last API response's: once its window has reset, nothing of it is used.
  if (resetsInMs <= 0) return { percent: 0 }
  const window = WINDOWS[kind]
  if (window === undefined) return { percent: found.percentUsed, resetsInMs }
  const elapsed = (100 * (window - resetsInMs)) / window
  return { percent: found.percentUsed, pace: elapsed - found.percentUsed, resetsInMs, resetsAt: now + resetsInMs, ...forecast(found.percentUsed, window - resetsInMs, resetsInMs, window) }
}

const FORECAST_FROM = 0.05 // of the window: too early before, one request would swing it

/**
 * At the pace kept since the window began: the share used when it starts over, and, when it
 * reaches 100 % before then, how long until it does.
 */
function forecast(percent: number, goneMs: number, leftMs: number, window: number): Pick<Limit, 'projected' | 'forecastMs'> {
  if (goneMs < window * FORECAST_FROM || percent <= 0) return {}
  const perMs = percent / goneMs
  const projected = percent + perMs * leftMs
  const toFull = Math.max(0, (100 - percent) / perMs)
  return toFull < leftMs ? { projected, forecastMs: toFull } : { projected }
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
    spend: readLimit(usage, 'spend_limit', now),
  }
}

// ── Today's cost ──────────────────────────────────────────────────────────────────────────────

/** Each session's cost today: what it had cost when the day (or the session) began, and now. */
type Daily = { date: string; sessions: Record<string, { start: number; usd: number }> }

let sessionId: string | undefined

/**
 * Adds this session's cost to today's record in the store, which every session shares, and
 * returns the day's total. A session begun before today counts from its first reading of the day;
 * a /clear, which starts the session's cost over, keeps what was spent before it.
 */
async function dailyCost($: EngineInterface, usage: SessionUsage, now: number): Promise<number | undefined> {
  if (usage.cost === undefined) return undefined
  sessionId ??= await $.session.id().catch(() => undefined)
  if (!sessionId) return undefined
  const today = dayOf(now)
  const stored = (await $.store.get(DAILY_KEY).catch(() => undefined)) as Daily | undefined
  const day: Daily =
    stored && stored.date === today && stored.sessions && typeof stored.sessions === 'object'
      ? stored
      : { date: today, sessions: {} }
  const usd = usage.cost.usd
  const was = day.sessions[sessionId]
  let mine = was ?? { start: dayOf(usage.startedAt) === today ? 0 : usd, usd }
  if (usd < mine.usd) mine = { start: mine.start - mine.usd, usd }
  else mine = { start: mine.start, usd }
  if (!was || was.usd !== mine.usd || was.start !== mine.start || day !== stored) {
    await $.store.set(DAILY_KEY, { date: today, sessions: { ...day.sessions, [sessionId]: mine } }).catch(() => undefined)
  }
  const others = Object.entries(day.sessions).filter(([id]) => id !== sessionId)
  const spent = (entry: { start: number; usd: number }) =>
    typeof entry?.usd === 'number' && typeof entry.start === 'number' ? Math.max(0, entry.usd - entry.start) : 0
  return others.reduce((sum, [, entry]) => sum + spent(entry), spent(mine))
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

/**
 * The options as they stand, the last one winning: defaults, /config as the session began, its
 * changes since, then the ⚙ panel and /hud.
 */
function mergeOptions(config: ConfigValues | undefined, overrides: Overrides | undefined): Options {
  return readOptions({ ...configuredOptions, ...(config ?? {}), ...(overrides ?? {}) })
}

async function currentOptions($: EngineInterface): Promise<Options> {
  const none = { value: undefined }
  const [{ value: config }, { value: overrides }] = await Promise.all([
    $.state.get({ plugin: 'better-hud', key: 'config' } as const).catch(() => none),
    $.state.get({ plugin: 'better-hud', key: 'overrides' } as const).catch(() => none),
  ])
  const o = mergeOptions(config, overrides)
  speak(o.language)
  return o
}

const ALERT_AT = [80, 90]
const FORECAST_ALERT = 25 // %: a forecast below says little yet

const forecastAlert = (label: string, limit: Limit) =>
  `${label}${colon()} ${say('at this pace,', 'au rythme actuel,')} ${percentText(100)} ${say('in', 'dans')} ${minutesText(limit.forecastMs ?? 0)}` +
  (limit.resetsInMs !== undefined ? `${say(', before the reset (in', ', avant la remise à zéro (dans')} ${untilReset(limit.resetsInMs)})` : '')

const usedAlert = (label: string, percent: number, resetsInMs?: number) =>
  `${label}${colon()} ${percentText(percent)} ${say('used', 'utilisé')}` +
  (resetsInMs !== undefined ? `${say(', resets in', ', remise à zéro dans')} ${untilReset(resetsInMs)}` : '')

/** By limit, the reset time of the window whose forecast was announced: once per window. */
const forecastSaid = new Map<string, number>()

function isNewForecast(label: string, limit: Limit) {
  const window = limit.resetsAt ?? 0
  if (Math.abs(window - (forecastSaid.get(label) ?? -HOUR)) < HOUR / 2) return false
  forecastSaid.set(label, window)
  return true
}

/** What changed between two readings that is worth a notification: a threshold passed, a reset, a forecast. */
function limitAlerts(before: Usage | null, after: Usage, o: Options): Pick<Notice, 'text' | 'tone'>[] {
  if (!before) return []
  const alerts: Pick<Notice, 'text' | 'tone'>[] = []
  const check = (label: string, was?: Limit, now?: Limit) => {
    if (!was || !now) return
    const passed = ALERT_AT.filter(at => was.percent < at && now.percent >= at).pop()
    if (passed !== undefined) {
      alerts.push({ text: usedAlert(label, now.percent, now.resetsInMs), tone: 'alert' })
    } else if (was.percent >= 50 && now.percent <= was.percent - 30) {
      alerts.push({ text: `${label}${colon()} ${say('limit reset', 'limite remise à zéro')}`, tone: 'info' })
    } else if (o.showForecast && was.forecastMs === undefined && now.forecastMs !== undefined && now.percent >= FORECAST_ALERT && now.percent < 100 && isNewForecast(label, now)) {
      alerts.push({ text: forecastAlert(label, now), tone: 'forecast' })
    }
  }
  check(o.fiveHourLabel, before.session, after.session)
  check(weekName(o), before.week, after.week)
  check(say('Spend cap', 'Plafond'), before.spend, after.spend)
  return alerts
}

async function alertLimits($: EngineInterface, before: Usage | null, after: Usage) {
  const o = await currentOptions($)
  if (!o.limitAlerts) return
  for (const { text, tone } of limitAlerts(before, after, o)) await notice($, text, tone)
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
        const daily = await dailyCost($, usage, now).catch(() => undefined)
        const threshold = usage.context.window > 0 ? await compactThreshold($, now).catch(() => undefined) : undefined
        const after: Usage = {
          ...snapshot(usage, now),
          ...(daily !== undefined ? { daily } : {}),
          ...(threshold !== undefined ? { compactAt: threshold } : {}),
        }
        let before: Usage | null = null
        // The very same reading again (no reset time running) leaves the band as it is.
        const same = (a: Usage | null) => a !== null && JSON.stringify(a) === JSON.stringify(after)
        await update($, usageAtom, previous => {
          before = previous
          return same(previous) ? previous : after
        })
        await alertLimits($, before, after)
        await noteSample($, after, now).catch(() => undefined)
        await writeLimitsFile($, usage, now)
        await refreshDetail($)
      } catch {
        // The band keeps its last reading.
      }
    } while (readAgain)
  })().finally(() => {
    reading = undefined
  })
  return reading
}

const HISTORY_SPAN = 5 * HOUR
const SAMPLE_MS = 5 * 60_000

/**
 * Keeps a reading of the 5-hour limit every 5 minutes, or sooner when it moved by a point or more,
 * over the last 5 hours. The store shares it across sessions, so a new one starts with its curve.
 */
async function noteSample($: EngineInterface, usage: Usage, now: number) {
  const percent = usage.session?.percent
  if (percent === undefined) return
  let changed = false
  const samples = await update($, historyAtom, samples => {
    const kept = samples.filter(sample => now - sample.at < HISTORY_SPAN)
    const last = kept[kept.length - 1]
    const isDue = !last || now - last.at >= SAMPLE_MS || (Math.abs(percent - last.p) >= 1 && now - last.at >= 60_000)
    if (!isDue && kept.length === samples.length) return samples
    changed = true
    return isDue ? [...kept, { at: now, p: percent }] : kept
  })
  if (changed) await $.store.set(HISTORY_KEY, samples).catch(() => undefined)
}

async function restoreHistory($: EngineInterface) {
  const stored = await $.store.get(HISTORY_KEY).catch(() => undefined)
  if (!Array.isArray(stored)) return
  const samples = stored.filter(
    (sample): sample is Sample => typeof sample?.at === 'number' && typeof sample?.p === 'number',
  )
  await update($, historyAtom, () => samples)
}

// ── Where auto-compaction runs ──

let compactCheckedAt = 0
let compactAt: number | undefined
const COMPACT_CHECK_MS = 5 * 60_000

/** Read from the breakdown, counted locally; again every 5 minutes, or when the model changes. */
async function compactThreshold($: EngineInterface, now: number) {
  if (now - compactCheckedAt < COMPACT_CHECK_MS) return compactAt
  compactCheckedAt = now
  const usage = await $.session.usage({ breakdown: 'summary' }).catch(() => undefined)
  const breakdown = usage?.context.breakdown
  compactAt = breakdown?.isAutoCompactEnabled ? breakdown.autoCompactThreshold : undefined
  return compactAt
}

let soon: Timer | undefined

/**
 * A read shortly after: the end of a turn and the engine's measure come together, and make one
 * read between them rather than two.
 */
function refreshSoon($: EngineInterface) {
  if (soon) return
  soon = $.clock.after(250, () => {
    soon = undefined
    void refreshUsage($)
  })
}

let usageTimer: Timer | undefined

function scheduleUsage($: EngineInterface, seconds: number) {
  usageTimer?.cancel()
  usageTimer = $.clock.every(seconds * 1000, () => refreshUsage($))
}

// ── Context window by category ────────────────────────────────────────────────────────────────

/** Reads the breakdown /context shows, counted locally (`summary`): it sends no request. */
async function loadDetail($: EngineInterface) {
  const usage = await $.session.usage({ breakdown: 'summary' }).catch(() => undefined)
  const breakdown = usage?.context.breakdown
  const detail: ContextDetail | null = breakdown
    ? {
        rows: breakdown.categories
          .filter(row => row.kind !== 'deferred' && row.tokens > 0)
          .map(row => ({ name: row.name, tokens: row.tokens, kind: row.kind as 'used' | 'free' | 'buffer' })),
        max: breakdown.rawMaxTokens,
        compactAt: breakdown.isAutoCompactEnabled ? breakdown.autoCompactThreshold : undefined,
      }
    : null
  await update($, contextDetailAtom, previous =>
    JSON.stringify(previous) === JSON.stringify(detail) ? previous : detail,
  )
}

/** Keeps the breakdown current while it is open. */
async function refreshDetail($: EngineInterface) {
  const { value: isOpen } = await $.state.get({ plugin: 'better-hud', key: 'contextOpen' } as const)
  if (isOpen) await loadDetail($)
}

async function toggleDetail($: EngineInterface) {
  const isOpen = await update($, contextOpenAtom, open => !open)
  if (isOpen) await loadDetail($)
}

/** Messages 45k 22 % · Outils système 12k 6 % · … then the free space and when it compacts. */
function detailParts(detail: ContextDetail) {
  const share = (tokens: number) => (detail.max > 0 ? ` ${Math.round((100 * tokens) / detail.max)}%` : '')
  const used = detail.rows
    .filter(row => row.kind === 'used')
    .sort((a, b) => b.tokens - a.tokens)
    .map(row => `${row.name} ${kilo(row.tokens)}${share(row.tokens)}`)
  const free = detail.rows.find(row => row.kind === 'free')
  const rest = [
    ...(free ? [`${say('free', 'libre')} ${kilo(free.tokens)}`] : []),
    ...(detail.compactAt ? [`${say('compacts at', 'compactage à')} ${kilo(detail.compactAt)}`] : []),
  ]
  return { used, rest }
}

// ── Settings ──────────────────────────────────────────────────────────────────────────────────

/**
 * Sets options from the ⚙ panel or /hud; they apply at once through the session's overrides.
 * An option /config lists (an installed plugin) is written there and left out of the mod's store;
 * a folder loaded with --plugin-dir has no /config row, so the store keeps it across sessions.
 */
async function setOptions($: EngineInterface, changes: Choice) {
  const current = await update($, overridesAtom, overrides => ({ ...overrides, ...changes }) as Overrides)
  const rows = await $.config.list().catch(() => [])
  const kept: Overrides = { ...current }
  let allWritten = true
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) continue
    const row = rows.find(item => isOurs(item.provider?.plugin, item.key) && item.key.endsWith(`.${key}`))
    const written = row ? !(await $.config.set({ key: row.key, value }).catch(() => ({ deny: true }))).deny : false
    if (written) delete kept[key]
    else allWritten = false
  }
  const saved = await $.store.set(STORE_KEY, kept).then(
    () => true,
    () => false,
  )
  if (!saved && !allWritten) await $.ui.toast(say('Better HUD: setting not saved', 'Better HUD : réglage non enregistré'))
}

/** The value after this one, the first after the last. */
const nextOf = <T,>(values: readonly T[], value: T) => values[(values.indexOf(value) + 1) % values.length]!

/** Every option of the ⚙ panel back to its default; Advanced keeps what /config holds. */
const resetOptions = ($: EngineInterface) =>
  setOptions($, Object.fromEntries(PANEL_KEYS.map(key => [key, DEFAULTS[key]])) as Choice)

/** The ⚙ choices the store kept from an earlier session, each checked against its option. */
async function restoreOptions($: EngineInterface) {
  const stored = await $.store.get(STORE_KEY).catch(() => undefined)
  if (!stored || typeof stored !== 'object') return
  const valid = readOptions(stored)
  const restored: Overrides = {}
  for (const key of PANEL_KEYS) {
    if ((stored as Record<string, unknown>)[key] === valid[key]) restored[key] = valid[key] as boolean | string
  }
  await update($, overridesAtom, () => restored)
}

/** A /config row of this mod: owned by it, or keyed `better-hud.<field>` (`better-hud@…` too). */
const isOurs = (plugin: string | undefined, key: string) =>
  plugin === PLUGIN || plugin?.startsWith(`${PLUGIN}@`) === true || /^better-hud[.@]/.test(key)

/**
 * A /config change applies at once: its value joins the session's, and a ⚙ choice of the same
 * option steps aside for it. The refresh interval starts over at its new pace.
 */
async function configChanged($: EngineInterface, key: string, value: unknown) {
  const field = key.slice(key.lastIndexOf('.') + 1)
  if (!(field in DEFAULTS) || typeof value !== typeof DEFAULTS[field as keyof Options]) return
  const config = await update($, configAtom, config => ({ ...config, [field]: value as boolean | string | number }))
  await update($, overridesAtom, overrides => {
    if (!(field in overrides)) return overrides
    const { [field]: _dropped, ...rest } = overrides
    return rest
  })
  const stored = await $.store.get(STORE_KEY).catch(() => undefined)
  if (stored && typeof stored === 'object' && field in stored) {
    const { [field]: _old, ...rest } = stored as Record<string, unknown>
    await $.store.set(STORE_KEY, rest as Overrides).catch(() => undefined)
  }
  if (field === 'refreshSeconds') scheduleUsage($, mergeOptions(config, {}).refreshSeconds)
}

// ── /hud ──────────────────────────────────────────────────────────────────────────────────────

async function setHidden($: EngineInterface, hidden: boolean) {
  await update($, hiddenAtom, () => hidden)
  await $.store.set(HIDDEN_KEY, hidden).catch(() => undefined)
}

async function restoreHidden($: EngineInterface) {
  if ((await $.store.get(HIDDEN_KEY).catch(() => undefined)) === true) await update($, hiddenAtom, () => true)
}

/**
 * The time left before a limit starts over, marked so it does not read as time gone. The terminal
 * draws it tight (↻1h), its cells going to the bars.
 */
const resetText = (ms: number, tight = false) => `↻${tight ? '' : ' '}${untilReset(ms)}`

/** Accents and case aside: `modele` finds Modèle. */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

const hudHelp = () =>
  (isFrench
    ? [
        '/hud            affiche ou masque le bandeau',
        '/hud on | off   l’affiche ou le masque',
        '/hud <option> on | off   par exemple /hud chrono off',
        '/hud style [standard|minimal|neon]   change de style',
        '/hud langue [auto|en|fr]   change de langue',
        '/hud list       l’état de chaque option, par groupe',
        '/hud défaut     remet chaque option à sa valeur par défaut',
      ]
    : [
        '/hud            shows or hides the band',
        '/hud on | off   shows it or hides it',
        '/hud <option> on | off   for example /hud timer off',
        '/hud style [standard|minimal|neon]   changes the style',
        '/hud language [auto|en|fr]   changes the language',
        '/hud list       the state of each option, by group',
        '/hud default    puts each option back to its default',
      ]
  ).join('\n')

/** The ⚙ panel as text: one line per group, an option with no effect just now marked so. */
function describeOptions(o: Options): string {
  return GROUPS.filter(group => group !== 'Advanced')
    .map(group => {
      const items = OPTIONS.filter(option => option.group === group).map(option =>
        isSwitch(option)
          ? `${o[option.key] ? '✓' : '·'} ${optionName(option)}${idle(option, o) ? say(' (no effect)', ' (sans effet)') : ''}`
          : choiceText(option, o),
      )
      return `${groupName(group)}${colon()} ${items.join(' · ')}`
    })
    .join('\n')
}

/** A switch by its name in either language, its key or an alias: `week`, `semaine`, `showWeek`. */
function findSwitch(name: string) {
  return OPTIONS.filter(isSwitch).find(
    option =>
      plain(option.label) === name ||
      plain(option.fr) === name ||
      plain(option.key) === name ||
      ('aliases' in option && (option.aliases as readonly string[]).includes(name)),
  )
}

/** `/hud`, `/hud on|off`, `/hud <option> on|off`, `/hud style`, `/hud list`, `/hud défaut`. */
async function runHud($: EngineInterface, args: string): Promise<string> {
  const words = args.trim().split(/\s+/).filter(Boolean)
  const o = await currentOptions($)
  const state = (word: string | undefined) =>
    word && /^(on|oui|1|true)$/i.test(word) ? true : word && /^(off|non|0|false)$/i.test(word) ? false : undefined
  if (words.length === 0) {
    const { value: was = false } = await $.state.get({ plugin: 'better-hud', key: 'hidden' } as const)
    const hidden = !was
    await setHidden($, hidden)
    return hidden ? say('Better HUD hidden. /hud shows it again.', 'Better HUD masqué. /hud pour le réafficher.') : say('Better HUD shown.', 'Better HUD affiché.')
  }
  if (words.length === 1 && state(words[0]) !== undefined) {
    const shown = state(words[0])!
    await setHidden($, !shown)
    return shown ? say('Better HUD shown.', 'Better HUD affiché.') : say('Better HUD hidden. /hud on shows it again.', 'Better HUD masqué. /hud on pour le réafficher.')
  }
  if (words.length === 1 && /^(list|liste|status|etat)$/.test(plain(words[0]!))) {
    return describeOptions(o)
  }
  if (words.length === 1 && /^(defaut|defauts|default|defaults)$/.test(plain(words[0]!))) {
    await resetOptions($)
    const now = await currentOptions($)
    return `${say('Options back to their defaults.', 'Options remises par défaut.')}\n${describeOptions(now)}`
  }
  if (/^(language|langue|lang)$/.test(plain(words[0]!))) {
    const wanted = words[1] ? LANGUAGES.find(language => plain(languageName(language)) === plain(words[1]!) || language === plain(words[1]!)) : nextOf(LANGUAGES, o.language)
    if (!wanted) return `${say('Unknown language:', 'Langue inconnue :')} ${words[1]}. auto, en, fr`
    await setOptions($, { language: wanted })
    speak(wanted)
    return `${say('Language:', 'Langue :')} ${languageName(wanted)}`
  }
  if (plain(words[0]!) === 'style') {
    const wanted = words[1] ? STYLES.find(style => plain(styleName(style)) === plain(words[1]!) || style === plain(words[1]!)) : nextOf(STYLES, o.style)
    if (!wanted) return `${say('Unknown style:', 'Style inconnu :')} ${words[1]}. ${STYLES.map(styleName).join(', ')}`
    await setOptions($, { style: wanted })
    return `Style${colon()} ${styleName(wanted)}`
  }
  const value = state(words[words.length - 1])
  const name = plain(words.slice(0, value === undefined ? undefined : -1).join(' '))
  const found = findSwitch(name)
  if (!found) return `${say('Unknown option:', 'Option inconnue :')} ${name || args.trim()}\n${hudHelp()}`
  const next = value ?? !o[found.key]
  await setOptions($, { [found.key]: next })
  return `${optionName(found)}${colon()} ${next ? say('shown', 'affiché') : say('hidden', 'masqué')}`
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

const isAgent = (item: AgentItem) => item.kind === 'agent'

const sameItems = (a: AgentItem[], b: AgentItem[]) =>
  a.length === b.length &&
  a.every((item, i) => item.id === b[i]!.id && item.isDone === b[i]!.isDone && item.label === b[i]!.label)

/** Subagents come from $.agent.list(); one that has left the list has ended. */
async function pollAgents($: EngineInterface) {
  const listed = await $.agent.list().catch(() => undefined)
  if (!listed) return
  const now = await $.clock.now()
  await update($, agentsAtom, items => {
    const byId = new Map(items.map(item => [item.id, item]))
    const present = new Set(listed.map(agent => agent.id))
    for (const agent of listed) {
      const label = oneLine(agent.description || agent.name || agent.type)
      const was = byId.get(agent.id)
      const isDone = ENDED.has(agent.status)
      // Resumed after it had ended: its time, and the notice of its end, start over.
      const isResumed = was?.isDone === true && !isDone
      if (isResumed) seenDone.delete(agent.id)
      byId.set(agent.id, { id: agent.id, label, isDone, kind: 'agent', since: isResumed ? now : (was?.since ?? now) })
    }
    for (const [id, item] of byId) {
      if (isAgent(item) && !item.isDone && !present.has(id)) byId.set(id, { ...item, isDone: true })
    }
    const next = [...byId.values()]
    return sameItems(next, items) ? items : next
  })
  await syncGlide($).catch(() => undefined)
}

const AGENT_IDLE_MS = 30_000
let lastPoll = 0

/**
 * The 5 s poll asks $.agent.list() only while a subagent is known to run; otherwise every 30 s,
 * in case one started unseen. A new one is seen at once from its Agent call or its first turn.
 */
async function pollIfNeeded($: EngineInterface) {
  const [{ value: items = [] }, now] = await Promise.all([
    $.state.get({ plugin: 'better-hud', key: 'agents' } as const),
    $.clock.now(),
  ])
  const isRunning = items.some(item => isAgent(item) && !item.isDone)
  if (!isRunning && now - lastPoll < AGENT_IDLE_MS) return
  lastPoll = now
  await pollAgents($)
}

/** A press on a running item: a subagent's transcript comes into view. */
async function openItem($: EngineInterface, item: AgentItem) {
  const { deny } = await $.ui.view({ agentId: item.id }).catch(() => ({ deny: say('unavailable', 'indisponible') }))
  if (deny) $.ui.toast(`Better HUD · ${say(`cannot open “${shorten(item.label)}”:`, `impossible d’ouvrir « ${shorten(item.label)} » :`)} ${deny}`, { timeoutMs: 6000 })
}

/** A press on ■: the item is stopped as TaskStop stops it, its permission asked as usual. */
async function stopItem($: EngineInterface, item: AgentItem) {
  const result = await $.tool
    .call({ tool: 'TaskStop', task_id: item.id } as never)
    .catch((error: unknown) => ({ deny: String(error) }))
  const refused = (result as { deny?: string }).deny ?? ((result as { isError?: boolean }).isError ? say('refused', 'refusé') : undefined)
  if (refused) {
    $.ui.toast(`Better HUD · ${say(`“${shorten(item.label)}” could not be stopped:`, `« ${shorten(item.label)} » n’a pas pu être arrêté :`)} ${refused}`, { timeoutMs: 6000 })
    return
  }
  await jobsEnded($, [item.id])
}

async function jobStarted($: EngineInterface, id: string, label: string, owner?: string) {
  const since = await $.clock.now()
  const item: AgentItem = { id, label: oneLine(label), isDone: false, kind: 'job', since, ...(owner ? { owner } : {}) }
  await update($, agentsAtom, items => [...items.filter(other => other.id !== id), item])
}

let runCount = 0

/** The label a shell call shows: its description, else its command. */
const shellLabel = (tool: string, input: Fields) =>
  (typeof input.description === 'string' && input.description) ||
  (typeof input.command === 'string' && input.command) ||
  tool

/**
 * A command run in the foreground (by the main loop or a subagent, a workflow's included) shows
 * while it runs, as the background panel of the desktop app lists it. Returns its id.
 */
async function runStarted($: EngineInterface, tool: string, input: Fields, owner?: string) {
  const since = await $.clock.now()
  const id = `run-${++runCount}-${since}`
  const item: AgentItem = { id, label: oneLine(shellLabel(tool, input)), isDone: false, kind: 'run', since, ...(owner ? { owner } : {}) }
  await update($, agentsAtom, items => [...items, item])
  await syncGlide($).catch(() => undefined)
  return id
}

/** The run ended: done, or, moved to the background, it goes on as that job; refused, it goes. */
async function runEnded($: EngineInterface, id: string, outcome: 'done' | 'refused' | { jobId: string }) {
  await update($, agentsAtom, items => {
    if (outcome === 'refused') return items.filter(item => item.id !== id)
    if (outcome === 'done') return items.map(item => (item.id === id ? { ...item, isDone: true } : item))
    return items.map(item => (item.id === id ? { ...item, id: outcome.jobId, kind: 'job' as const } : item))
  })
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

/** Persistent monitors run for the whole session: they are no work that ends, and never show. */
const persistent = new Set<string>()

async function followJobTool($: EngineInterface, tool: string, input: Fields, output: Fields, owner?: string) {
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  if (tool === 'Bash' || tool === 'PowerShell') {
    const id = text(output.backgroundTaskId)
    if (id) await jobStarted($, id, shellLabel(tool, input), owner)
  } else if (tool === 'Monitor') {
    const id = text(output.taskId)
    if (id && output.persistent === true) persistent.add(id)
    else if (id) await jobStarted($, id, text(input.description) || say('Monitor', 'Moniteur'), owner)
  } else if (tool === 'Workflow') {
    const id = text(output.taskId)
    if (id) await jobStarted($, id, text(output.workflowName) || 'Workflow', owner)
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

/**
 * At a turn's end the Stop hook lists what still runs: every other job has ended. A subagent's
 * SubagentStop (`owner`) settles the jobs that subagent started, and adds none: a workflow's
 * agents end one after another, while the main loop may wait idle for the whole workflow.
 */
async function settleJobs($: EngineInterface, inFlight: readonly InFlight[], owner?: string) {
  const jobs = owner === undefined ? inFlight.filter(task => task.type !== 'subagent') : []
  const live = new Set(inFlight.map(task => task.id))
  const now = await $.clock.now()
  await update($, agentsAtom, items => {
    const known = new Set(items.map(item => item.id))
    let changed = false
    const settled = items.map(item => {
      if (item.kind !== 'job' || item.isDone || live.has(item.id)) return item
      if (owner !== undefined && item.owner !== owner) return item
      changed = true
      return { ...item, isDone: true }
    })
    const added = jobs
      .filter(task => !known.has(task.id) && !persistent.has(task.id))
      .map(
        (task): AgentItem => ({
          id: task.id,
          label: oneLine(task.description || task.name || task.command || task.type),
          isDone: false,
          kind: 'job',
          since: now,
        }),
      )
    return changed || added.length > 0 ? [...settled, ...added] : items
  })
}

// ── Times and the end of long work ──

const LONG_WORK_MS = 60_000
const TICK_MS = 1_000
const seenDone = new Set<string>()
let primed = false

const jobAlert = (label: string, ms: number) => `${say('Done:', 'Terminé :')} ${shorten(label)} (${minutesText(ms)})`

/** Each second, only while some item runs: the second the band shows running times at. */
async function tickWork($: EngineInterface, given?: readonly AgentItem[], at?: number) {
  const items = given ?? (await $.state.get({ plugin: 'better-hud', key: 'agents' } as const)).value ?? []
  if (!items.some(item => !item.isDone)) return
  const now = at ?? (await $.clock.now())
  const step = Math.floor(now / TICK_MS) * TICK_MS
  await update($, tickAtom, tick => (tick === step ? tick : step))
}

/**
 * Every 5 s: a notification for background work of a minute or more that has just ended. The
 * first round only notes what had ended already, so a reload raises none for it.
 */
async function watchWork($: EngineInterface) {
  const [{ value: items = [] }, now] = await Promise.all([
    $.state.get({ plugin: 'better-hud', key: 'agents' } as const),
    $.clock.now(),
  ])
  await tickWork($, items, now)
  const ended = items.filter(item => item.isDone && !seenDone.has(item.id))
  for (const item of ended) seenDone.add(item.id)
  if (!primed) {
    primed = true
    return
  }
  const long = ended.filter(item => item.kind !== 'run' && item.since !== undefined && now - item.since >= LONG_WORK_MS)
  if (long.length === 0) return
  const o = await currentOptions($)
  if (!o.jobAlerts || !o.showProgress) return
  for (const item of long) await notice($, jobAlert(item.label, now - item.since!), 'done')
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
      .then(() => syncGlide($))
      .catch(() => undefined)
  })
}

const fading: Partial<Record<keyof Leaving, boolean>> = {}

/** A row whose work is all done fades out, once; work that comes back in the meantime keeps it. */
function leave($: EngineInterface, key: 'tasks' | 'agents') {
  if (fading[key]) return
  fading[key] = true
  lingerTimer[key]?.cancel()
  lingerTimer[key] = undefined
  const clear =
    key === 'tasks'
      ? () => update($, tasksAtom, now => (tasksDone(now) ? [] : now))
      : () => update($, agentsAtom, now => (agentsDone(now) ? [] : now))
  fadeOut($, key, () => clear().finally(() => (fading[key] = false)))
}

/** A new request starts a clean count, but only for a list whose work is all done: it fades out. */
async function clearFinished($: EngineInterface) {
  const [{ value: tasks = [] }, { value: agents = [] }] = await Promise.all([
    $.state.get({ plugin: 'better-hud', key: 'tasks' } as const),
    $.state.get({ plugin: 'better-hud', key: 'agents' } as const),
  ])
  if (tasksDone(tasks)) leave($, 'tasks')
  if (agentsDone(agents)) leave($, 'agents')
}

/** A row whose work is all done is gone 15 s later, its fade included, as the In use line. */
const DONE_LINGER_MS = 15_000 - FADE_STEPS * FADE_STEP_MS
const lingerTimer: Partial<Record<'tasks' | 'agents', Timer>> = {}

/**
 * Once all its work is done, a row goes by itself after a moment, with no new request needed;
 * work that starts again before then keeps it.
 */
function lingerIfDone($: EngineInterface, key: 'tasks' | 'agents', isDone: boolean) {
  if (!isDone) {
    lingerTimer[key]?.cancel()
    lingerTimer[key] = undefined
    return
  }
  if (lingerTimer[key] || fading[key]) return
  lingerTimer[key] = $.clock.after(DONE_LINGER_MS, () => {
    lingerTimer[key] = undefined
    void clearFinished($).catch(() => undefined)
  })
}

// ── Skills, plugins, connectors and tools in use ──────────────────────────────────────────────

const RECENT_MS = 15_000

const kindName = (kind: Recent['kind']) =>
  ({
    skill: 'Skill',
    agent: 'Agent',
    connector: say('Connector', 'Connecteur'),
    tool: say('Tool loaded', 'Outil chargé'),
    error: say('✖ Error', '✖ Erreur'),
  })[kind]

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
    const server = mcp ? (mcp.server ?? say('connector', 'connecteur')) : undefined
    if (names.length === 1) return { key: `tool:${key}`, kind: 'tool', name: names[0]!, detail: server, plugin: mcp?.plugin }
    return { key: `tool:${key}`, kind: 'tool', name: server ?? key, detail: `${names.length} ${say('tools', 'outils')}`, plugin: mcp?.plugin }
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

/**
 * Shows each item for RECENT_MS after its last use; a new use starts its time again. A new item
 * comes in as it goes out, in steps, from faint to full.
 */
async function noteUsed($: EngineInterface, found: readonly Found[]) {
  if (found.length === 0) return
  const now = await $.clock.now()
  const keys = new Set(found.map(item => item.key))
  const items = await update($, recentAtom, items => {
    const shown = new Map(items.filter(item => now - item.at < RECENT_MS).map(item => [item.key, item]))
    return [
      ...[...shown.values()].filter(item => !keys.has(item.key)),
      ...found.map(item => {
        const since = shown.get(item.key)?.since ?? now
        return { ...item, at: now, since, fade: recentFade(0, now - since) }
      }),
    ]
  })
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
    for (let step = 1; step <= APPEAR_STEPS; step++) {
      const at = (item.since ?? item.at) + step * APPEAR_STEP_MS
      if (at > now && at < next) next = at
    }
  }
  if (next !== Infinity) recentTimer = $.clock.after(next - now, () => void pruneRecent($))
}

/** Its first APPEAR_STEPS steps, an item comes in: from faint (3) to full (0). */
const APPEAR_STEPS = 3
const APPEAR_STEP_MS = 150

const appearFade = (shownFor: number) =>
  shownFor < APPEAR_STEPS * APPEAR_STEP_MS ? APPEAR_STEPS - Math.floor(shownFor / APPEAR_STEP_MS) : 0

/** 0 while an item is fresh, then 1, 2… over its last FADE_STEPS steps; faint as it comes in. */
function recentFade(age: number, shownFor = age) {
  const left = RECENT_MS - age
  const out = left > FADE_STEPS * FADE_STEP_MS ? 0 : FADE_STEPS - Math.floor((left - 1) / FADE_STEP_MS)
  return Math.max(out, appearFade(shownFor))
}

async function pruneRecent($: EngineInterface) {
  const now = await $.clock.now().catch(() => undefined)
  if (now === undefined) return
  const kept = await update($, recentAtom, items => {
    const kept = items
      .filter(item => now - item.at < RECENT_MS)
      .map(item => {
        const fade = recentFade(now - item.at, now - (item.since ?? item.at))
        return (item.fade ?? 0) === fade ? item : { ...item, fade }
      })
    return kept.length === items.length && kept.every((item, i) => item === items[i]) ? items : kept
  })
  scheduleRecent($, kept, now)
}

// ── Errors, permissions and the model ─────────────────────────────────────────────────────────

/** Bash; a connector's tool as `beeper · search`. */
function toolLabel(tool: string) {
  const mcp = mcpName(tool)
  if (mcp) return `${mcp.server ?? say('connector', 'connecteur')} · ${mcp.tool}`
  return tool.startsWith('mcp__') ? tool.replace(/^mcp__[^_]+__/, '') : tool
}

/** A tool that answered with an error: shown for 15 s, as the In use line's items are. */
function errorFound(tool: string, text: string | undefined): Found {
  const message = text ? shorten(oneLine(text.replace(/<\/?[a-z_]+>/gi, ' '))) : undefined
  return { key: `error:${tool}`, kind: 'error', name: toolLabel(tool), detail: message || undefined }
}

async function permissionAsked($: EngineInterface, tool: string, owner?: string) {
  const at = await $.clock.now()
  await update($, waitingAtom, () => ({ tool: toolLabel(tool), at, fade: APPEAR_STEPS, ...(owner ? { owner } : {}) }))
  for (let step = 1; step <= APPEAR_STEPS; step++) {
    $.clock.after(step * APPEAR_STEP_MS, () =>
      void update($, waitingAtom, waiting =>
        waiting && waiting.at === at ? { ...waiting, fade: APPEAR_STEPS - step } : waiting,
      ),
    )
  }
}

/** Silences the sonar of the permission asked last, when its answer comes before the ping. */
let hushPermission: (() => void) | undefined

/**
 * The dialog is over: with a tool named, only when it was that tool's, in that loop. No event says
 * a person pressed Allow, so an allowed call clears the line once it has run.
 */
async function permissionDone($: EngineInterface, tool?: string, owner?: string) {
  const label = tool === undefined ? undefined : toolLabel(tool)
  await update($, waitingAtom, waiting => {
    if (waiting === null || (label !== undefined && (waiting.tool !== label || waiting.owner !== owner))) return waiting
    hushPermission?.()
    return null
  })
}

let lastModel: ModelInfo = {}

/** The main loop's model and effort, from each request; written only when one changes. */
async function noteModel($: EngineInterface, model: string | undefined, effort: unknown) {
  const level = typeof effort === 'string' ? effort : typeof effort === 'number' ? `${effort}` : undefined
  const next: ModelInfo = { model: model || lastModel.model, effort: level }
  if (next.model === lastModel.model && next.effort === lastModel.effort) return
  if (next.model !== lastModel.model) compactCheckedAt = 0
  lastModel = next
  await update($, modelAtom, () => next)
}

function modelText(info: ModelInfo) {
  if (!info.model) return undefined
  return `${modelName(info.model)}${info.effort ? ` · ${info.effort}` : ''}`
}

// ── Bars that glide ──────────────────────────────────────────────────────────────────────────

const GLIDE_MS = 120
const GLIDE_STEPS = 3
const glideTarget: Glide = {}
const glideTimer: Partial<Record<keyof Glide, Timer>> = {}

/**
 * A progress bar moves to its new share in GLIDE_STEPS steps rather than in one jump. The first
 * time a row shows, its bar takes its share at once.
 */
function glide($: EngineInterface, key: keyof Glide, target: number, shown: number | undefined) {
  glideTarget[key] = target
  if (shown === undefined) {
    void update($, glideAtom, glide => (glide[key] === target ? glide : { ...glide, [key]: target }))
    return
  }
  if (shown === target || glideTimer[key]) return
  const step = Math.max(1, Math.ceil(Math.abs(target - shown) / GLIDE_STEPS))
  const stop = () => {
    glideTimer[key]?.cancel()
    glideTimer[key] = undefined
  }
  glideTimer[key] = $.clock.every(GLIDE_MS, () => {
    void update($, glideAtom, glide => {
      const now = glide[key]
      const goal = glideTarget[key]
      if (now === undefined || goal === undefined || now === goal) {
        stop()
        return glide
      }
      const value = now < goal ? Math.min(goal, now + step) : Math.max(goal, now - step)
      if (value === goal) stop()
      return { ...glide, [key]: value }
    })
  })
}

/**
 * After a change to the task list or the background work: each bar sets off toward its new share.
 * Drawing is pure, so this runs from the events that change them, never from the drawing.
 */
async function syncGlide($: EngineInterface) {
  const [{ value: tasks = [] }, { value: agents = [] }, { value: shown = {} }] = await Promise.all([
    $.state.get({ plugin: 'better-hud', key: 'tasks' } as const),
    $.state.get({ plugin: 'better-hud', key: 'agents' } as const),
    $.state.get({ plugin: 'better-hud', key: 'glide' } as const),
  ])
  for (const key of ['tasks', 'agents'] as const) {
    const meter = meters(tasks, agents, false).find(row => row.key === key)
    if (meter) glide($, key, meter.percent, shown[key])
    else if (shown[key] !== undefined) forget($, key)
  }
  lingerIfDone($, 'tasks', tasksDone(tasks))
  lingerIfDone($, 'agents', agentsDone(agents))
}

/** A row gone: its next showing starts from its own share. */
function forget($: EngineInterface, key: keyof Glide) {
  glideTimer[key]?.cancel()
  glideTimer[key] = undefined
  delete glideTarget[key]
  void update($, glideAtom, glide => {
    if (glide[key] === undefined) return glide
    const { [key]: _gone, ...rest } = glide
    return rest
  })
}

// ── Turn timer ────────────────────────────────────────────────────────────────────────────────

let ticker: Timer | undefined

function stopTicker() {
  ticker?.cancel()
  ticker = undefined
}

async function turnStarted($: EngineInterface) {
  const now = await $.clock.now()
  await update($, turnAtom, () => ({ startedAt: now, elapsedMs: 0 }))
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
    ...(last.isAborted ? [say('interrupted', 'interrompu')] : []),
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
    update($, waitingAtom, () => null),
    update($, contextDetailAtom, () => null),
    update($, contextOpenAtom, () => false),
    update($, glideAtom, () => ({})),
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
const STACKED_MAX = 400 // cells: a stacked meter's bar is held by its row alone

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

type BarLook = { fade?: number; gradient?: boolean; marker?: number }

/**
 * A bar: its track, then its fill, in a gradient from green to its color when asked; `marker` is
 * a share (0 to 100) drawn as a thin upright line: the time gone in a limit's window.
 */
function barImage(percent: number, color: string, width: number, look: BarLook = {}) {
  const fill = clampFill(percent, width)
  const r = BAR_HEIGHT / 2
  const opacity = BAR_OPACITY[Math.min(look.fade ?? 0, FADE_STEPS)]
  const id = `hud-bar-${color.slice(1)}-${width}-${fill}`
  const isGradient = look.gradient === true && color !== C.ok
  const paint = isGradient ? `url(#${id})` : color
  const defs = isGradient
    ? `<defs><linearGradient id="${id}" x1="0" x2="${width}" y1="0" y2="0" gradientUnits="userSpaceOnUse">` +
      `<stop offset="0" stop-color="${C.ok}"/><stop offset="1" stop-color="${color}"/></linearGradient></defs>`
    : ''
  const marker =
    look.marker !== undefined && look.marker > 0 && look.marker < 100
      ? `<rect x="${Math.min(width - 2, Math.max(0, (look.marker * width) / 100 - 1))}" width="2" height="${BAR_HEIGHT}" fill="${C.marker}" fill-opacity="0.9"/>`
      : ''
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${BAR_HEIGHT}" viewBox="0 0 ${width} ${BAR_HEIGHT}" opacity="${opacity}">` +
    defs +
    `<rect width="${width}" height="${BAR_HEIGHT}" rx="${r}" fill="${C.track}" fill-opacity="0.25"/>` +
    `<rect width="${fill}" height="${BAR_HEIGHT}" rx="${r}" fill="${paint}"/>${marker}</svg>`
  )
}

const SPARK_WIDTH = 44
const SPARK_HEIGHT = 14
const SPARK_CELLS = 8
const SPARK_CHARS = '▁▂▃▄▅▆▇█'

/**
 * The last 5 hours of the 5-hour limit, as a line from 0 to 100 %. Its color goes from green at
 * the bottom to the bar's at the top, as the bar's goes from green to its own along its length.
 */
function sparkImage(samples: readonly Sample[], color: string, now: number, width = SPARK_WIDTH, height = SPARK_HEIGHT) {
  const x = (at: number) => (width * (1 - (now - at) / HISTORY_SPAN)).toFixed(1)
  const y = (p: number) => (height - 1.5 - ((height - 3) * Math.min(100, Math.max(0, p))) / 100).toFixed(1)
  const points = samples.map(sample => `${x(sample.at)},${y(sample.p)}`).join(' ')
  const id = `hud-spark-${color.slice(1)}-${width}`
  const isGradient = color !== C.ok
  const defs = isGradient
    ? `<defs><linearGradient id="${id}" x1="0" x2="0" y1="${height}" y2="0" gradientUnits="userSpaceOnUse">` +
      `<stop offset="0" stop-color="${C.ok}"/><stop offset="1" stop-color="${color}"/></linearGradient></defs>`
    : ''
  const stroke = height > SPARK_HEIGHT ? 2.5 : 2
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    defs +
    `<line x1="0" y1="${height - 0.5}" x2="${width}" y2="${height - 0.5}" stroke="${C.track}" stroke-opacity="0.4"/>` +
    `<polyline points="${points}" fill="none" stroke="${isGradient ? `url(#${id})` : color}" stroke-width="${stroke}" stroke-linejoin="round" stroke-linecap="round"/></svg>`
  )
}

const DETAIL_SPARK_WIDTH = 240
const DETAIL_SPARK_HEIGHT = 40

/** The same curve in the terminal: one block per 37 minutes or so, its height the highest reading. */
function sparkCells(samples: readonly Sample[], now: number) {
  const cells: Array<number | undefined> = Array.from({ length: SPARK_CELLS }, () => undefined)
  for (const sample of samples) {
    const index = Math.min(SPARK_CELLS - 1, Math.floor((SPARK_CELLS * (HISTORY_SPAN - (now - sample.at))) / HISTORY_SPAN))
    if (index < 0) continue
    cells[index] = Math.max(cells[index] ?? 0, sample.p)
  }
  let last: number | undefined
  return cells
    .map(value => {
      last = value ?? last
      if (last === undefined) return ' '
      return SPARK_CHARS[Math.min(SPARK_CHARS.length - 1, Math.floor((last / 100) * SPARK_CHARS.length))]
    })
    .join('')
}

/** The context window: a pill with the token count inside. */
function pillImage(context: NonNullable<Usage['context']>, width: number, compactAt?: number) {
  const fill = clampFill(context.percent, width)
  const at = compactAt && context.window > 0 ? Math.round((compactAt * width) / context.window) : undefined
  const threshold =
    at !== undefined && at > 2 && at < width - 2
      ? `<rect x="${at - 1}" width="2" height="${PILL_HEIGHT}" fill="${C.warn}" fill-opacity="0.9"/>`
      : ''
  const r = PILL_HEIGHT / 2
  const clip = `hud-pill-${width}-${fill}`
  const back = `<rect width="${width}" height="${PILL_HEIGHT}" fill="${C.pill}"/>`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${PILL_HEIGHT}" viewBox="0 0 ${width} ${PILL_HEIGHT}">` +
    `<defs><clipPath id="${clip}"><rect width="${width}" height="${PILL_HEIGHT}" rx="${r}"/></clipPath></defs>` +
    `<g clip-path="url(#${clip})">${back}<rect width="${fill}" height="${PILL_HEIGHT}" fill="${C.pillFill}"/>${threshold}</g>` +
    `<text x="${width / 2}" y="11.5" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, system-ui, sans-serif" ` +
    `font-size="10.5" font-weight="700" fill="#ffffff" stroke="#000000" stroke-opacity="0.35" stroke-width="2" paint-order="stroke">` +
    `${contextText(context)}</text></svg>`
  )
}

/** A terminal bar; `marker`, a share drawn as │ in its cell (the time gone, or where it compacts). */
function cells(percent: number, count: number, marker?: number) {
  const fill = clampFill(percent, count)
  const bar = [...('█'.repeat(fill) + '░'.repeat(count - fill))]
  if (marker !== undefined && marker > 0 && marker < 100 && count >= 4) {
    bar[Math.min(count - 1, Math.floor((marker * count) / 100))] = '│'
  }
  return bar.join('')
}

type Meter = {
  key: 'tasks' | 'agents'
  title: string
  done: number
  total: number
  percent: number
  running: number
  detail?: string
  /** The running items a press opens or stops, in place of `detail`'s text. */
  items?: AgentItem[]
  /** Full labels: one line per task, or per running item, stacked under the meter. */
  lines?: MeterLine[]
  fade?: number
}

type MeterLine = { key: string; mark: string; label: string; state: 'done' | 'active' | 'pending'; item?: AgentItem }

const STEP_MARK = { completed: '✓', in_progress: '▸', pending: '○' } as const
const STEP_STATE = { completed: 'done', in_progress: 'active', pending: 'pending' } as const

/** Tasks and Background. Full labels list every running job; short ones name the first, cut. */
function meters(tasks: TaskItem[], agents: AgentItem[], fullLabels: boolean): Meter[] {
  const list: Meter[] = []
  if (tasks.length > 0) {
    const done = tasks.filter(task => task.status === 'completed').length
    const active = tasks.find(task => task.status === 'in_progress')
    list.push({
      key: 'tasks',
      title: say('Tasks', 'Tâches'),
      done,
      total: tasks.length,
      percent: ratio(done, tasks.length),
      running: 0,
      detail: fullLabels || !active ? undefined : shorten(active.label),
      lines: fullLabels
        ? tasks.map(task => ({ key: task.id, mark: STEP_MARK[task.status], label: task.label, state: STEP_STATE[task.status] }))
        : undefined,
    })
  }
  if (agents.length > 0) {
    const live = agents.filter(item => !item.isDone)
    const done = agents.length - live.length
    list.push({
      key: 'agents',
      title: say('Background', 'Arrière-plan'),
      done,
      total: agents.length,
      percent: ratio(done, agents.length),
      running: live.length,
      detail: fullLabels || !live[0] ? undefined : shorten(live[0].label),
      items: fullLabels ? undefined : live.slice(0, 1).map(item => ({ ...item, label: shorten(item.label) })),
      lines: fullLabels
        ? live.map(item => ({ key: item.id, mark: '⟳', label: item.label, state: 'active' as const, item }))
        : undefined,
    })
  }
  return list
}

type Chip = { key: string; label: string; color: string } & Limit

/**
 * A limit's detail, under the band while its label is pressed: what is used, the time gone, when
 * it starts over, and where the pace kept since the window began leads.
 */
function limitDetail(chip: Chip): { text: string; warn?: boolean }[] {
  const parts: { text: string; warn?: boolean }[] = [{ text: `${percentText(chip.percent)} ${say('used', 'utilisé')}` }]
  if (chip.pace !== undefined) parts.push({ text: `${say('time elapsed', 'temps écoulé')} ${percentText(chip.percent + chip.pace)}` })
  if (chip.resetsAt !== undefined && chip.resetsInMs !== undefined) {
    parts.push({ text: `${say('resets', 'remise à zéro')} ${clockText(chip.resetsAt, chip.resetsAt - chip.resetsInMs)}, ${say('in', 'dans')} ${minutesText(chip.resetsInMs)}` })
  }
  if (chip.percent >= 100) return parts
  if (chip.forecastMs !== undefined) {
    parts.push({ text: `${say('at this pace,', 'au rythme actuel,')} ${percentText(100)} ${say('in', 'dans')} ${minutesText(chip.forecastMs)}${say(', before the reset', ', avant la remise à zéro')}`, warn: true })
  } else if (chip.projected !== undefined) {
    parts.push({ text: `${say('at this pace,', 'au rythme actuel,')} ${percentText(chip.projected)} ${say('at the reset: on track', 'à la remise à zéro : ça tient')}` })
  }
  return parts
}

async function toggleLimit($: EngineInterface, key: string) {
  await update($, limitOpenAtom, open => (open === key ? null : key))
}

// ── Notifications of the band's own ──
// The app's toasts carry the mod's name and no motion: the band draws its own, above its rows,
// stacked oldest first. Each slides in, stays 20 s, then fades out.

const NOTICE_MS = 20_000
const NOTICE_FADE_MS = 600
const NOTICE_MAX = 4
let noticeCount = 0

async function notice($: EngineInterface, text: string, tone: Notice['tone']) {
  const id = `notice-${++noticeCount}-${await $.clock.now()}`
  await update($, noticesAtom, list => [...list, { id, text, tone }].slice(-NOTICE_MAX))
  $.clock.after(NOTICE_MS, () => void dismissNotice($, id))
}

const dismissNotice = ($: EngineInterface, id: string) =>
  update($, noticesAtom, list => (list.some(item => item.id === id) ? list.filter(item => item.id !== id) : list))

const NOTICE_ICON: Record<Notice['tone'], string> = { alert: '⚠', forecast: '↗', done: '✓', info: 'ℹ' }
const noticeColor = (tone: Notice['tone']) =>
  tone === 'alert' ? C.high : tone === 'forecast' ? C.warn : tone === 'done' ? C.ok : C.info

/** Words cut into lines of at most `max` characters. */
function wrapWords(text: string, max: number) {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > max) {
      lines.push(line)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  if (line) lines.push(line)
  return lines
}

const xml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const NOTICE_WIDTH = 600
const NOTICE_CHARS = 84 // letters on a line at 13 px in 600 px, the icon's room taken off
const NOTICE_LINE = 18
const NOTICE_SLIDE = 6 // px the card rises by as it comes

const noticeHeight = (item: Notice) => 22 + wrapWords(item.text, NOTICE_CHARS).length * NOTICE_LINE

/**
 * A notification card: a dark rounded box, a bar and icon of its tone, its text on as many lines
 * as it needs. Its CSS slides it up and in, then fades it out as its 20 s end.
 */
function noticeImage(item: Notice) {
  const lines = wrapWords(item.text, NOTICE_CHARS)
  const height = noticeHeight(item)
  const color = noticeColor(item.tone)
  const fadeAt = (NOTICE_MS - NOTICE_FADE_MS) / 1000
  const text = lines
    .map((line, i) => `<text x="40" y="${27 + i * NOTICE_LINE}">${xml(line)}</text>`)
    .join('')
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${NOTICE_WIDTH}" height="${height + NOTICE_SLIDE}" viewBox="0 0 ${NOTICE_WIDTH} ${height + NOTICE_SLIDE}">` +
    `<style>` +
    `.card{transform-box:fill-box;animation:hud-in .45s cubic-bezier(.2,.8,.2,1) both,hud-out ${NOTICE_FADE_MS / 1000}s ease-in ${fadeAt}s forwards}` +
    `@keyframes hud-in{from{opacity:0;transform:translateY(${NOTICE_SLIDE}px) scale(.97)}to{opacity:1;transform:none}}` +
    `@keyframes hud-out{from{opacity:1}to{opacity:0;transform:translateY(-4px)}}` +
    `text{font:13px system-ui,-apple-system,'Segoe UI',sans-serif;fill:#ececec}` +
    `.icon{font-size:14px;font-weight:600;fill:${color}}` +
    `</style>` +
    `<g class="card">` +
    `<rect x="0.5" y="0.5" width="${NOTICE_WIDTH - 1}" height="${height - 1}" rx="10" fill="#262626" fill-opacity="0.97" stroke="#ffffff" stroke-opacity="0.12"/>` +
    `<rect x="0.5" y="10" width="3" height="${height - 20}" rx="1.5" fill="${color}"/>` +
    `<text class="icon" x="16" y="27">${NOTICE_ICON[item.tone]}</text>` +
    text +
    `</g></svg>`
  )
}

/** The band's notifications: cards on the desktop, one line each on the terminal. */
function noticeTree(ui: ReturnType<EngineInterface['ui']['resolve']>, notices: readonly Notice[], isTerminal: boolean) {
  const { Box, Text } = ui
  const Svg = 'Svg' in ui ? ui.Svg : undefined
  if (notices.length === 0) return undefined
  if (isTerminal || !Svg) {
    return (
      <Box key="notices" flexDirection="column">
        {notices.map(item => (
          <Box key={item.id} flexDirection="row" gap={1}>
            <Text color={ink(noticeColor(item.tone))} bold>
              {NOTICE_ICON[item.tone]}
            </Text>
            <Text key={`text-${item.id}`} wrap="wrap">
              {item.text}
            </Text>
          </Box>
        ))}
      </Box>
    )
  }
  return (
    <Box key="notices" flexDirection="column" alignItems="flex-start">
      {notices.map(item => (
        <Svg
          key={item.id}
          source={noticeImage(item)}
          alt={item.text}
          width={NOTICE_WIDTH}
          height={noticeHeight(item) + NOTICE_SLIDE}
          isInteractive
        />
      ))}
    </Box>
  )
}

// ── The waiting sound ──
// A sonar ping when Claude stops for you: a permission to give, a question to answer, a plan to
// approve, a connector asking for details. Not at the end of each reply. Two asks a moment apart
// (a plan's approval is also a permission) ring once.

const WAIT_SOUND = 'sounds/attente.wav'
const WAIT_SOUND_GAP_MS = 2_000
/** Waits this long first, so the sonar follows the app's own Windows banner sound instead of covering it. */
const WAIT_SOUND_DELAY_MS = 3_000
let lastWaitSound = -Infinity

/** Rings for one ask, unless the function it returns is called first: you have answered. */
function ring($: EngineInterface): () => void {
  let isAnswered = false
  void (async () => {
    if (!(await currentOptions($)).waitSound) return
    const now = await $.clock.now()
    if (now - lastWaitSound < WAIT_SOUND_GAP_MS) return
    lastWaitSound = now
    await $.clock.sleep(WAIT_SOUND_DELAY_MS)
    if (!isAnswered) await playWaitSound($)
  })().catch(() => undefined)
  return () => {
    isAnswered = true
  }
}

/**
 * The engine has no audio player on Windows (`$.audio.play` resolves there
 * without a sound), so on Windows the WAV goes to Windows' own player.
 */
async function playWaitSound($: EngineInterface) {
  const root = $.plugin.root
  if (!/^[A-Za-z]:[\\/]/.test(root)) return $.audio.play({ asset: WAIT_SOUND }, { gain: 0.8 })
  const file = (root.replace(/[\\/]+$/, '') + '\\' + WAIT_SOUND.replace(/\//g, '\\')).replace(/'/g, "''")
  await $.process.run(
    ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', `(New-Object Media.SoundPlayer '${file}').PlaySync()`],
    { timeoutMs: 10_000 },
  )
}

/** The ⚙ panel's last button: one notification of each kind, a few seconds apart. */
function testNotifications($: EngineInterface, o: Options) {
  const samples: [string, Notice['tone']][] = [
    [usedAlert(o.fiveHourLabel, 82, HOUR), 'alert'],
    [forecastAlert(weekName(o), { percent: 48, forecastMs: 2 * 24 * HOUR, resetsInMs: 3 * 24 * HOUR }), 'forecast'],
    [jobAlert(say('Run the tests', 'Lancer les tests'), 12 * 60_000), 'done'],
  ]
  void playWaitSound($).catch(() => undefined)
  samples.forEach(([text, tone], i) => {
    const show = () => void notice($, `(test) ${text}`, tone)
    if (i === 0) show()
    else $.clock.after(i * 2500, show)
  })
}

// ── Register ──────────────────────────────────────────────────────────────────────────────────

export const register: Register = (on, rawOptions) => {
  const configured = readOptions(rawOptions)
  configuredOptions = configured
  speak(configured.language)

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await update($, noticesAtom, list => (list.length === 0 ? list : []))
    // A foreground run begun before a reload has nobody left to end it.
    await update($, agentsAtom, items => (items.some(item => item.kind === 'run') ? items.filter(item => item.kind !== 'run') : items))
    await restoreHidden($)
    await restoreOptions($)
    await restoreHistory($)
    void refreshUsage($)
    void pollAgents($)
    void $.session
      .model()
      .then(model => noteModel($, model, lastModel.effort))
      .catch(() => undefined)
    scheduleUsage($, configured.refreshSeconds)
    $.clock.every(AGENT_POLL_MS, async () => {
      await pollIfNeeded($)
      await watchWork($).catch(() => undefined)
    })
    $.clock.every(TICK_MS, () => void tickWork($).catch(() => undefined))
    void watchWork($).catch(() => undefined)
    void pruneRecent($)
    await $.command
      .register({ name: 'hud', description: say('Better HUD: hide or show the band, or one of its options', 'Better HUD : masque ou affiche le bandeau, ou une de ses options'), argumentHint: '[on|off|list|<option> on|off]', immediate: true })
      .catch(() => undefined)
    return result
  })

  on('command.run', { command: 'hud' }, async ($, e) => ({ text: await runHud($, e.args) }))

  // The observers below never stand in the way: on any failure the event goes on untouched.
  on('prompt.submit', async ($, e, next) => {
    const kind = e.origin?.kind
    if (kind === 'task-notification') {
      await jobsEnded($, endedIds(e.text))
      await syncGlide($).catch(() => undefined)
    }
    else if (kind === undefined || kind === 'composer' || kind === 'bridge' || kind === 'sdk') {
      await clearFinished($)
      await permissionDone($)
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // A dialog about to ask: the band says so until the call goes on or is refused.
  on('classic.PermissionRequest', async ($, e, next) => {
    await permissionAsked($, e.tool_name, e.agent_id).catch(() => undefined)
    hushPermission = ring($)
    const result = await next(e)
    // A hook answered in your place: nothing waits for you.
    if (result.decision) await permissionDone($, e.tool_name, e.agent_id).catch(() => undefined)
    return result
  }).catch(($, e, next) => next(e))

  // A question to answer or a plan to approve: Claude goes on only once you have.
  on('tool.call', { tool: 'AskUserQuestion' }, ($, e, next) => next(e).finally(ring($))).catch(($, e, next) => next(e))
  on('tool.call', { tool: 'ExitPlanMode' }, ($, e, next) => next(e).finally(ring($))).catch(($, e, next) => next(e))

  // A connector asking you for details.
  on('classic.Elicitation', ($, e, next) => next(e).finally(ring($))).catch(($, e, next) => next(e))

  on('classic.PermissionDenied', async ($, e, next) => {
    await permissionDone($, e.tool_name, e.agent_id).catch(() => undefined)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('config.set', async ($, e, next) => {
    const result = await next(e)
    if (!result.deny && isOurs(e.provider?.plugin, e.key)) await configChanged($, e.key, result.value).catch(() => undefined)
    return result
  }).catch(($, e, next) => next(e))

  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) void noteModel($, e.model, e.effort).catch(() => undefined)
    return yield* next(e)
  })

  on('tool.call', async ($, e, next) => {
    const shell = (e.tool as string) === 'Bash' || (e.tool as string) === 'PowerShell'
    const fields = e as unknown as Fields
    const runId =
      shell && fields.run_in_background !== true
        ? await runStarted($, e.tool as string, fields, e.agentId).catch(() => undefined)
        : undefined
    let result: Awaited<ReturnType<typeof next>>
    try {
      result = await next(e)
    } catch (error) {
      if (runId) await runEnded($, runId, 'done').catch(() => undefined)
      throw error
    }
    if (runId) {
      const output = (succeeded(result) ? (result.result ?? {}) : {}) as Fields
      const jobId = typeof output.backgroundTaskId === 'string' ? output.backgroundTaskId : ''
      const refused = (result as { deny?: string }).deny !== undefined
      await runEnded($, runId, refused ? 'refused' : jobId ? { jobId } : 'done').catch(() => undefined)
    }
    void permissionDone($, e.tool as string, e.agentId).catch(() => undefined)
    const failure = result as { isError?: boolean; text?: string } | undefined
    if (failure?.isError === true && e.agentId === undefined) {
      await noteUsed($, [errorFound(e.tool as string, failure.text)]).catch(() => undefined)
    }
    if (!succeeded(result)) return result
    const tool = e.tool as string
    const input = e as unknown as Fields
    const output = (result.result ?? {}) as Fields
    try {
      if (/^(TodoWrite|TaskCreate|TaskUpdate|TaskList)$|ccd_turn__(update_plan|wrap_up)$/.test(tool)) {
        await followTaskTool($, tool, input, output, e.agentId === undefined)
      } else if (/^(Bash|PowerShell|Monitor|Workflow|TaskStop)$/.test(tool)) {
        if (!runId) await followJobTool($, tool, input, output, e.agentId)
      } else if (tool === 'Agent') {
        void pollAgents($)
      }
      await noteUsed($, usedBy(tool, input, output))
    } catch {
      // Tracking is best effort.
    }
    void syncGlide($).catch(() => undefined)
    return result
  }).catch(($, e, next) => next(e))

  // A skill also runs from the prompt (/name), with no Skill tool call.
  on('skill.prompt', async ($, e, next) => {
    const result = await next(e)
    await noteUsed($, [skillFound(e.skill, e.pluginName)]).catch(() => undefined)
    return result
  }).catch(($, e, next) => next(e))

  on('classic.SubagentStop', async ($, e, next) => {
    const result = await next(e)
    if (e.background_tasks) await settleJobs($, e.background_tasks, e.agent_id).catch(() => undefined)
    await syncGlide($).catch(() => undefined)
    return result
  }).catch(($, e, next) => next(e))

  on('classic.Stop', async ($, e, next) => {
    const result = await next(e)
    if (e.background_tasks) await settleJobs($, e.background_tasks).catch(() => undefined)
    await syncGlide($).catch(() => undefined)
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
    refreshSoon($)
    if (e.agentId !== undefined) void pollAgents($)
    else {
      await turnEnded($, e.durationMs, e.usage, e.isAborted).catch(() => undefined)
      await permissionDone($).catch(() => undefined)
    }
    return result
  })

  // A /clear raises no session.start: the band empties here.
  on('session.end', async ($, e, next) => {
    sessionId = undefined
    if (e.reason === 'clear') await resetBand($).catch(() => undefined)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.measure', async ($, e, next) => {
    const result = await next(e)
    refreshSoon($)
    void pollIfNeeded($)
    void watchWork($).catch(() => undefined)
    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const [hidden, config, overrides] = await Promise.all([read($, hiddenAtom), read($, configAtom), read($, overridesAtom)])
    const o = mergeOptions(config, overrides)
    speak(o.language)
    C = o.style === 'neon' ? NEON : STANDARD
    useTheme = o.themeColors
    // A read redraws the band at each change: the two values that change every second are read
    // only while they show.
    const [usage, isOpen, tasks, agents, used, leaving, turn, model, waiting, contextOpen, detail, glideState, history, tick, limitOpen] =
      await Promise.all([
        read($, usageAtom),
        read($, settingsOpenAtom),
        read($, tasksAtom),
        read($, agentsAtom),
        read($, recentAtom),
        read($, leavingAtom),
        !hidden && o.showTurn ? read($, turnAtom) : ({} as TurnInfo),
        read($, modelAtom),
        read($, waitingAtom),
        read($, contextOpenAtom),
        read($, contextDetailAtom),
        read($, glideAtom),
        read($, historyAtom),
        !hidden && o.showProgress ? read($, tickAtom) : 0,
        read($, limitOpenAtom),
      ])
    const isTerminal = e.surface === 'terminal'
    const notices = await read($, noticesAtom)
    const noticeBox = noticeTree($.ui.resolve(e), notices, isTerminal)
    // With the band off or empty, its notifications still show, alone.
    const alone = () => noticeBox ?? next(e)
    if (hidden) return alone()
    const isMinimal = o.style === 'minimal'
    // A row fades only while all its work is done: one that took new work shows in full.
    const progress = (o.showProgress ? meters(tasks, agents, o.fullLabels) : []).map(meter => ({
      ...meter,
      fade: meter.percent >= 100 && meter.running === 0 ? leaving[meter.key] : 0,
    }))
    // Each bar glides to its share (syncGlide); the text says the share at once.
    const barShare = (meter: Meter) => glideState[meter.key] ?? meter.percent
    const recent = used.filter(item => (item.kind === 'error' ? o.showIssues : o.showLoaded))
    const timer = o.showTurn ? turnText(turn) : undefined
    const modelLine = o.showModel ? modelText(model) : undefined
    const ask = o.showIssues ? waiting : null
    if (usage === null && progress.length === 0 && recent.length === 0 && !timer && !modelLine && !ask) return alone()

    // The band's own column: less than the terminal beside a docked pane.
    const columns = e.props.bodyColumns || e.viewport?.columns || FALLBACK_COLUMNS
    const chips: Chip[] = []
    if (usage && o.showFiveHour && usage.session) {
      chips.push({ key: 'five-hour', label: o.fiveHourLabel, color: usageColor(usage.session.percent), ...usage.session })
    }
    if (usage && o.showWeek && usage.week) {
      chips.push({ key: 'week', label: weekName(o), color: usageColor(usage.week.percent), ...usage.week })
    }
    if (usage && o.showSpend && usage.spend) {
      chips.push({ key: 'spend', label: say('Spend cap', 'Plafond'), color: usageColor(usage.spend.percent), ...usage.spend })
    }
    const session = usage && o.showSession ? usage : undefined
    const context = session?.context
    // Today's total, when it differs: other sessions add to it, or this one began before today.
    const daily =
      session && o.showDaily && session.daily !== undefined && Math.abs(session.daily - session.cost) >= 0.01 ? session.daily : undefined
    const sessionTitle = context ? `${o.sessionLabel} ${contextOpen ? '▾' : '▸'}` : o.sessionLabel
    // Where it compacts, as a share of the window: a mark on the context bar.
    const compactShare =
      context && session?.compactAt && context.window > 0 ? (100 * session.compactAt) / context.window : undefined
    // The time gone in a limit's window, as a share: a mark on its bar.
    const elapsed = (chip: Chip) => (chip.pace !== undefined ? chip.percent + chip.pace : undefined)
    const curve = o.showSparkline && history.length >= 2 ? history : undefined
    // The curve ends at its last reading, on the right.
    const now = curve ? Math.max(...curve.map(sample => sample.at)) : 0

    // At the pace kept so far, a limit that reaches 100 % before it starts over: ⚠ and the time left.
    const forecastShown = (chip: Chip) => o.showForecast && chip.forecastMs !== undefined && chip.percent < 100
    const forecastText = (chip: Chip) => `⚠ ${minutesText(chip.forecastMs ?? 0)}`
    // A limit's label opens its detail: ▸ closed, ▾ open (on the desktop; the terminal keeps it short).
    const chipTitle = (chip: Chip) => (isTerminal ? chip.label : `${chip.label} ${limitOpen === chip.key ? '▾' : '▸'}`)
    const chipLabel = (chip: Chip, dim: boolean) => (
      <Button key={`limit-${chip.key}`} label={chipTitle(chip)} plain dimColor={dim} onPress={() => toggleLimit($, chip.key)} />
    )
    // Each chip's words besides its bar, so the bars share what is left of the row.
    const words = (chip: Chip) => [
      chipTitle(chip),
      `${Math.round(chip.percent)}%`,
      ...(o.showPace && chip.pace !== undefined ? [signed(chip.pace)] : []),
      ...(o.showReset && chip.resetsInMs !== undefined ? [resetText(chip.resetsInMs, isTerminal)] : []),
      ...(forecastShown(chip) ? [forecastText(chip)] : []),
      ...(curve && chip.key === 'five-hour' ? [' '.repeat(isTerminal ? SPARK_CELLS : Math.ceil(SPARK_WIDTH / DESKTOP_CELL))] : []),
    ]
    const pieces: Piece[] = chips.map(chip => ({
      text: words(chip).join(' '),
      parts: words(chip).length + (o.showBars ? 1 : 0),
      bars: o.showBars ? 1 : 0,
    }))
    if (session) {
      pieces.unshift({
        text: [
          sessionTitle,
          money(session.cost),
          daily !== undefined ? `${say('today', 'jour')} ${money(daily)}` : '',
          isTerminal && context ? contextText(context) : '',
        ]
          .filter(Boolean)
          .join(' '),
        parts: (context ? 3 : 2) + (daily !== undefined ? 1 : 0),
        bars: context && (o.showBars || !isTerminal) ? 1 : 0,
      })
    }
    if (modelLine) pieces.push({ text: `◆ ${modelLine}`, parts: 1, bars: 0 })
    if (timer) pieces.push({ text: `⏱ ${timer.time}${timer.rest}`, parts: 1, bars: 0 })
    // Three zones, a thin line between them: money and context, the limits, the turn.
    const zoneCount = [session !== undefined, chips.length > 0, modelLine !== undefined || timer !== undefined].filter(Boolean).length
    for (let i = 1; i < zoneCount; i++) pieces.push({ text: '│', parts: 1, bars: 0 })
    // Tasks and Background share one label width and one bar length, so their bars start and
    // end at the same place. Sized for the widest of the meters shown.
    const titleWidth = Math.max(0, ...progress.map(meter => meter.title.length))
    const meterPiece = (meter: Meter, withDetail = false): Piece[] => {
      const stops = (meter.items?.length ?? 0) * 2
      const tail = withDetail
        ? `${meter.running > 0 ? ` ⟳ ${meter.running} ${say('running', 'en cours')}` : ''}${meter.detail ? ` · ${meter.detail}` : ''}${' '.repeat(stops)}`
        : ''
      const text = `${meter.title.padEnd(titleWidth)} ${meter.percent}% ${meter.done}/${meter.total}${tail}`
      return [{ text, parts: 4, bars: 1 }]
    }
    // Short labels on the terminal put the meters on one row: they share it, words included.
    // Full labels stack the meters, each on a row of its own: its bar takes all the row its words
    // leave, the same length for both so they end together.
    const stacked = o.fullLabels
    const sharedBar = (metrics: Metrics) =>
      stacked
        ? Math.min(...progress.map(meter => barLength(columns, meterPiece(meter, true), { ...metrics, max: STACKED_MAX })))
        : isTerminal
          ? barLength(columns, progress.flatMap(meter => meterPiece(meter, true)), metrics)
          : Math.min(...progress.map(meter => barLength(columns, meterPiece(meter), metrics)))

    const { Box, Text, Button } = $.ui.resolve(e)
    const gear = (
      <Button key="gear" label="⚙" plain dimColor={!isOpen} onPress={() => update($, settingsOpenAtom, open => !open)} />
    )
    // The ⚙ panel: a grid, one row per group of at most five options, its title in a column of
    // its own and each option in a column as wide as that column's longest, so the rows line up.
    // A desktop column unit is wider than a letter, and a button pads its label: a column there is
    // 0.82 unit per letter and 2.5 for the padding, so five columns fit a common window. The last
    // row, General, holds the panel's actions: Defaults and Test notifications.
    // The Style button, a choice and not a switch, ends in ▾. On the terminal ✓ and · mark on and off; on the desktop an option on is a filled button,
    // one off a dim one. An option with no effect just now (5h and Week both hidden, for
    // Bars) shows dim with a ◌, and stays pressable. The desktop's Buttons stand taller than a
    // line: its rows keep a gap so they do not overlap.
    const panelGroups = GROUPS.filter(group => group !== 'Advanced').map(group => ({
      group,
      options: OPTIONS.filter(option => option.group === group),
    }))
    const optionText = (option: Option) =>
      isSwitch(option) ? optionName(option) : `${choiceText(option, o)} ▾`
    const optionLabel = (option: Option) => {
      const text = optionText(option)
      if (!isSwitch(option)) return text
      if (idle(option, o)) return `◌ ${text}`
      return isTerminal ? `${o[option.key] ? '✓' : '·'} ${text}` : text
    }
    const longest = (column: number) =>
      Math.max(...panelGroups.map(({ options }) => (options[column] ? optionText(options[column]!).length : 0)))
    const cellWidth = (column: number) => (isTerminal ? longest(column) + 6 : Math.ceil(longest(column) * 0.82 + 2.5))
    const groupTitle = (title: string) => (
      <Box key="title" minWidth={10} flexShrink={0}>
        <Text bold>{title}</Text>
      </Box>
    )
    const settings = isOpen && (
      <Box key="settings" flexDirection="column" rowGap={isTerminal ? 0 : 1}>
        {panelGroups.map(({ group, options }) => (
          <Box key={`group-${group}`} flexDirection="row" columnGap={1} alignItems="center">
            {groupTitle(groupName(group))}
            <Box key="options" flexDirection="row" gap={1} flexWrap="wrap" flexShrink={1}>
              {options.map((option, column) => (
                <Box key={`cell-${option.key}`} minWidth={cellWidth(column)} flexDirection="column" alignItems="stretch">
                  {isSwitch(option) ? (
                    <Button
                      key={`toggle-${option.key}`}
                      label={optionLabel(option)}
                      variant={!isTerminal && o[option.key] && !idle(option, o) ? 'primary' : undefined}
                      dimColor={!o[option.key] || idle(option, o)}
                      onPress={() => setOptions($, { [option.key]: !o[option.key] })}
                    />
                  ) : (
                    <Button
                      key={option.key}
                      label={optionLabel(option)}
                      onPress={() => setOptions($, option.key === 'language' ? { language: nextOf(LANGUAGES, o.language) } : { style: nextOf(STYLES, o.style) })}
                    />
                  )}
                </Box>
              ))}
            </Box>
          </Box>
        ))}
        <Box key="group-General" flexDirection="row" columnGap={1} alignItems="center">
          {groupTitle(say('General', 'Général'))}
          <Box key="options" flexDirection="row" gap={1} flexWrap="wrap" flexShrink={1}>
            <Box key="cell-reset" minWidth={cellWidth(0)} flexDirection="column" alignItems="stretch">
              <Button key="reset-options" label={say('Defaults', 'Par défaut')} onPress={() => resetOptions($)} />
            </Box>
            <Box key="cell-test" flexDirection="column" alignItems="stretch">
              <Button key="test-notifications" label={say('Test notifications', 'Tester les notifications')} onPress={() => testNotifications($, o)} />
            </Box>
          </Box>
        </Box>
      </Box>
    )
    // S opens the context window by category; with no context reading, it is a plain label.
    const sessionButton = context ? (
      <Button key="context" label={sessionTitle} plain dimColor onPress={() => toggleDetail($)} />
    ) : (
      <Text key="context" dimColor>
        {sessionTitle}
      </Text>
    )
    const separator = (i: number) => (
      <Text key={`zone-${i}`} dimColor>
        │
      </Text>
    )
    function joinZones<T>(zones: T[][]): T[] {
      return zones.filter(zone => zone.length > 0).flatMap((zone, i) => (i === 0 ? zone : [separator(i) as T, ...zone]))
    }

    // A dialog waiting for an answer: on top, until it is answered. It comes in as the others go.
    const askFade = ask?.fade ?? 0
    const askLine = ask && (
      <Text key="waiting" wrap="wrap">
        <Text bold={askFade === 0} color={tone(askFade, ink(C.warn))} dimColor={faint(askFade)}>
          ⚠ {say('Permission requested', 'Permission demandée')}
        </Text>
        <Text dimColor> · </Text>
        <Text bold={askFade === 0} color={tone(askFade)} dimColor={faint(askFade)}>
          {ask.tool}
        </Text>
        <Text dimColor> · {say('answer if its dialog is still open', 'réponds si la fenêtre est encore ouverte')}</Text>
      </Text>
    )

    // The In use line: one pill per item, its color by kind (skill, agent, connector, tool,
    // error). Each fades in and out on its own; the ⚡ goes with the last one, and shows only
    // beside what was loaded.
    const lastFade = Math.min(...recent.map(item => item.fade ?? 0))
    const hasLoaded = recent.some(item => item.kind !== 'error')
    const kindColor = (kind: Recent['kind']) =>
      ({ skill: C.info, agent: C.agent, connector: C.connector, tool: C.track, error: C.danger })[kind]
    const bolt = hasLoaded && (
      <Text key="bolt" color={tone(lastFade, ink(C.info))} dimColor={faint(lastFade)}>
        ⚡
      </Text>
    )
    const itemWords = (item: Recent, lead: string) => {
      const fade = item.fade ?? 0
      return [
        <Text key="kind" color={tone(fade, ink(kindColor(item.kind)))} dimColor={faint(fade)}>
          {lead}
          {kindName(item.kind)}{' '}
        </Text>,
        <Text key="name" bold={fade === 0} color={tone(fade)} dimColor={faint(fade)}>
          {item.name}
        </Text>,
        item.detail && (
          <Text key="detail" dimColor color={tone(fade)}>
            {' '}
            · {item.detail}
          </Text>
        ),
        item.plugin && (
          <Text key="plugin" dimColor color={tone(fade)}>
            {' '}
            (plugin {item.plugin})
          </Text>
        ),
      ]
    }
    const loadedLine = recent.length > 0 && (
      <Text key="recent" wrap="wrap">
        {bolt}
        {recent.map((item, index) => (
          <Text key={item.key}>{itemWords(item, hasLoaded || index > 0 ? '  ' : '')}</Text>
        ))}
      </Text>
    )

    // The context window by category, under the band's row while S is open.
    const detailRows = detail ? detailParts(detail) : undefined
    const detailLine =
      contextOpen && context ? (
        <Text key="detail" wrap="wrap">
          <Text dimColor>{say('Context', 'Contexte')}</Text>
          {detailRows ? (
            detailRows.used.map((row, i) => (
              <Text key={`row-${i}`}>
                {i > 0 ? ' · ' : ' '}
                {row}
              </Text>
            ))
          ) : (
            <Text dimColor> {say('reading…', 'en cours de lecture…')}</Text>
          )}
          {detailRows?.rest.map((row, i) => (
            <Text key={`rest-${i}`} dimColor>
              {' · '}
              {row}
            </Text>
          ))}
          {context.percent >= 70 && <Text color={ink(C.warn)}> · {say('consider /compact', '/compact conseillé')}</Text>}
        </Text>
      ) : undefined

    // A limit's detail, under the band while its label is pressed: the figures, then where the
    // pace leads; for the 5-hour limit, its curve drawn large on the desktop.
    const openChip = chips.find(chip => chip.key === limitOpen)
    const fullCurve = history.length >= 2 ? history : undefined
    const curveEnd = fullCurve ? Math.max(...fullCurve.map(sample => sample.at)) : 0
    const limitParts = openChip
      ? limitDetail(openChip).map((part, i) => (
          <Text key={`part-${i}`} bold={part.warn} color={part.warn ? ink(C.high) : undefined} dimColor={!part.warn && i > 0}>
            {i > 0 ? ' · ' : ' '}
            {part.text}
          </Text>
        ))
      : undefined
    const limitLine = openChip && (
      <Text key="limit-detail" wrap="wrap">
        <Text dimColor>{openChip.label}</Text>
        {limitParts}
      </Text>
    )

    /** The running items of Background: a press on a subagent opens it, ■ stops any of them. */
    const itemControls = (meter: Meter) =>
      (meter.items ?? []).flatMap(item => [
        <Text key={`sep-${item.id}`} dimColor>
          {' · '}
        </Text>,
        ...itemParts(item),
      ])

    /** How long a running item has run, once a second has gone. */
    const ranFor = (item: AgentItem) => {
      if (item.since === undefined || tick - item.since < TICK_MS) return undefined
      const ms = tick - item.since
      return ms < 60_000 ? `${Math.floor(ms / 1000)}s` : minutesText(ms)
    }
    /** An item's name, a press opening a subagent, its time, then its ■; a foreground run has no ■. */
    function itemParts(item: AgentItem) {
      const time = ranFor(item)
      return [
        isAgent(item) ? (
          <Button key={`open-${item.id}`} label={item.label} plain dimColor onPress={() => openItem($, item)} />
        ) : (
          <Text key={`open-${item.id}`} dimColor wrap="wrap">
            {item.label}
          </Text>
        ),
        ...(item.kind === 'run'
          ? []
          : [
              <Text key={`gap-${item.id}`}> </Text>,
              <Button key={`stop-${item.id}`} label="■" plain dimColor onPress={() => stopItem($, item)} />,
            ]),
        // How long it has run, right of its ■.
        ...(time
          ? [
              <Text key={`time-${item.id}`} dimColor color="subtle">
                {' '}
                {time}
              </Text>,
            ]
          : []),
      ]
    }

    /** The stacked lines under a meter: ✓ done, ▸ under way, ○ to come, ⟳ running. */
    const stackLines = (meter: Meter & { fade: number }) =>
      (meter.lines ?? []).map(line => (
        <Box key={`line-${line.key}`} flexDirection="row" paddingLeft={2}>
          <Box flexShrink={0}>
            <Text color={line.state === 'active' ? ink(meter.key === 'agents' ? C.warn : C.info) : tone(meter.fade)} dimColor={line.state !== 'active'}>
              {line.mark}{' '}
            </Text>
          </Box>
          {line.item ? (
            <Box flexDirection="row" flexShrink={1} flexWrap="wrap">
              {itemParts(line.item)}
            </Box>
          ) : (
            <Box flexShrink={1}>
              <Text
                bold={line.state === 'active' && meter.fade === 0}
                dimColor={line.state !== 'active' || faint(meter.fade)}
                color={tone(meter.fade)}
                strikethrough={line.state === 'done'}
                wrap="wrap"
              >
                {line.label}
              </Text>
            </Box>
          )}
        </Box>
      ))

    // ⏱ breathes while the turn runs: full and dim by turns, each second.
    const breathe = timer?.isRunning === true && Math.floor((turn.elapsedMs ?? 0) / 1000) % 2 === 1

    if (isTerminal) {
      const term: Metrics = { unit: 1, chipGap: 3, partGap: 1, frame: 0, tail: 2, min: 3, max: 40 }
      const size = barLength(columns, pieces, term)
      const meterBar = sharedBar({ ...term, max: 30 })
      const sessionZone = session
        ? [
            <Box key="session" flexDirection="row">
              {sessionButton}
              <Text>
                {' '}
                {context && (
                  <Text color={ink(C.info)}>
                    {o.showBars ? `${cells(context.percent, size, compactShare)} ` : ''}
                    {contextText(context)}{' '}
                  </Text>
                )}
                <Text bold>{money(session.cost)}</Text>
                {daily !== undefined && <Text dimColor> · {say('today', 'jour')} {money(daily)}</Text>}
              </Text>
            </Box>,
          ]
        : []
      const limitZone = chips.map(chip => {
        const alert = alertColor(chip.percent)
        return (
          <Box key={chip.key} flexDirection="row">
            {chipLabel(chip, !alert)}
            <Text>
            {' '}
            {o.showBars && <Text color={ink(chip.color)}>{cells(chip.percent, size, elapsed(chip))} </Text>}
            <Text bold color={ink(alert)}>{Math.round(chip.percent)}%</Text>
            {o.showPace && chip.pace !== undefined && <Text color={ink(paceColor(chip.pace))}> {signed(chip.pace)}</Text>}
            {o.showReset && chip.resetsInMs !== undefined && <Text dimColor> {resetText(chip.resetsInMs, true)}</Text>}
            {curve && chip.key === 'five-hour' && <Text color={ink(chip.color)}> {sparkCells(curve, now)}</Text>}
            {forecastShown(chip) && <Text bold color={ink(C.high)}> {forecastText(chip)}</Text>}
            </Text>
          </Box>
        )
      })
      const turnZone = [
        ...(modelLine
          ? [
              <Text key="model">
                <Text color={ink(C.info)}>◆ </Text>
                <Text>{modelLine}</Text>
              </Text>,
            ]
          : []),
        ...(timer
          ? [
              <Text key="turn">
                <Text color={timer.isRunning ? ink(C.info) : undefined} dimColor={!timer.isRunning || breathe}>
                  ⏱{' '}
                </Text>
                <Text bold={timer.isRunning}>{timer.time}</Text>
                {timer.rest && <Text dimColor>{timer.rest}</Text>}
              </Text>,
            ]
          : []),
      ]
      return (
        <Box flexDirection="column">
          {noticeBox}
          {askLine}
          {loadedLine}
          {progress.length > 0 && (
            <Box key="progress" flexDirection={o.fullLabels ? 'column' : 'row'} columnGap={3}>
              {progress.map(meter => (
                <Box key={meter.key} flexDirection="column">
                <Box key="head" flexDirection="row" flexWrap="wrap">
                  <Text key="meter">
                    <Text dimColor color={tone(meter.fade)}>
                      {meter.title.padEnd(titleWidth)}{' '}
                    </Text>
                    <Text color={tone(meter.fade, ink(progressColor(meter.percent)))} dimColor={faint(meter.fade)}>
                      {cells(barShare(meter), meterBar)}{' '}
                    </Text>
                    <Text bold={meter.fade === 0} color={tone(meter.fade)} dimColor={faint(meter.fade)}>
                      {meter.percent}%
                    </Text>
                    <Text dimColor color={tone(meter.fade)}>
                      {' '}
                      {meter.done}/{meter.total}
                    </Text>
                    {meter.running > 0 && <Text color={ink(C.warn)}> ⟳ {meter.running} {say('running', 'en cours')}</Text>}
                    {meter.detail && !meter.items?.length && (
                      <Text dimColor color={tone(meter.fade)}>
                        {' '}
                        · {meter.detail}
                      </Text>
                    )}
                  </Text>
                  {itemControls(meter)}
                </Box>
                {stackLines(meter)}
                </Box>
              ))}
            </Box>
          )}
          <Box key="usage" flexDirection="row" gap={2} flexWrap="wrap">
            {joinZones<unknown>([sessionZone, limitZone, turnZone]) as never}
            {gear}
          </Box>
          {detailLine}
          {limitLine}
          {openChip?.key === 'five-hour' && fullCurve && (
            <Text key="limit-curve" color={ink(openChip.color)}>
              {'   '}
              {sparkCells(fullCurve, curveEnd)}
              <Text dimColor> {say('the last 5 hours', 'les 5 dernières heures')}</Text>
            </Text>
          )}
          {settings}
        </Box>
      )
    }

    const { Svg } = $.ui.resolve(e)
    // The style's frame: dim (Standard), none (Minimal), or in the palette's accent (Neon).
    const frame = isMinimal
      ? { paddingX: 1 }
      : o.style === 'neon'
        ? { borderStyle: 'round', borderColor: ink(C.info), paddingX: 1 }
        : { borderStyle: 'round', borderDimColor: true, paddingX: 1 }
    const framed = (color: string | undefined) =>
      color && !isMinimal ? { ...frame, borderColor: ink(color), borderDimColor: false } : frame
    const desk: Metrics = { unit: DESKTOP_CELL, chipGap: 1, partGap: 1, frame: 4, tail: 4, min: 3, max: 34 }
    const size = barLength(columns, pieces, desk)
    const chipBar = Math.max(24, size)
    const pill = Math.max(PILL_MIN, size)
    const meterBar = Math.max(48, sharedBar({ ...desk, max: 24 }))
    const rowGap = 1
    const gradient = !isMinimal

    const sessionZone = session
      ? [
          <Box key="session" flexDirection="row" alignItems="center" gap={1} {...frame}>
            {sessionButton}
            {context && (
              <Svg
                source={pillImage(context, pill, session.compactAt)}
                alt={`${say('Context', 'Contexte')} ${contextText(context)}`}
                width={pill}
                height={PILL_HEIGHT}
              />
            )}
            <Text bold>{money(session.cost)}</Text>
            {daily !== undefined && <Text dimColor>{say('today', 'jour')} {money(daily)}</Text>}
          </Box>,
        ]
      : []
    const limitZone = chips.map(chip => {
      const alert = alertColor(chip.percent)
      return (
        <Box key={chip.key} flexDirection="row" alignItems="center" gap={1} {...framed(alert)}>
          {chipLabel(chip, !(isMinimal && alert))}
          {o.showBars && (
            <Svg
              source={barImage(chip.percent, chip.color, chipBar, { gradient, marker: elapsed(chip) })}
              alt={`${chip.label} ${Math.round(chip.percent)}%`}
              width={chipBar}
              height={BAR_HEIGHT}
            />
          )}
          <Text bold color={ink(alert)}>{Math.round(chip.percent)}%</Text>
          {o.showPace && chip.pace !== undefined && (
            <Text bold color={ink(paceColor(chip.pace))}>
              {signed(chip.pace)}
            </Text>
          )}
          {o.showReset && chip.resetsInMs !== undefined && <Text dimColor>{resetText(chip.resetsInMs)}</Text>}
          {curve && chip.key === 'five-hour' && (
            <Svg
              source={sparkImage(curve, chip.color, now)}
              alt={`${chip.label} ${say('over 5 hours', 'sur 5 heures')}`}
              width={SPARK_WIDTH}
              height={SPARK_HEIGHT}
            />
          )}
          {forecastShown(chip) && (
            <Text bold color={ink(C.high)}>
              {forecastText(chip)}
            </Text>
          )}
        </Box>
      )
    })
    const turnZone = [
      ...(modelLine
        ? [
            <Box key="model" flexDirection="row" alignItems="center" gap={1} {...frame}>
              <Text color={ink(C.info)}>◆</Text>
              <Text>{modelLine}</Text>
            </Box>,
          ]
        : []),
      ...(timer
        ? [
            <Box key="turn" flexDirection="row" alignItems="center" gap={1} {...frame}>
              <Text color={timer.isRunning ? ink(C.info) : undefined} dimColor={!timer.isRunning || breathe}>
                ⏱
              </Text>
              <Text bold={timer.isRunning}>{timer.time}</Text>
              {timer.rest && <Text dimColor>{timer.rest.replace(/^ · /, '')}</Text>}
            </Box>,
          ]
        : []),
    ]

    return (
      <Box flexDirection="column" gap={1}>
        {noticeBox}
        {askLine && (
          <Box key="waiting" flexDirection="row" flexWrap="wrap" {...framed(askFade === 0 ? C.warn : undefined)}>
            {askLine}
          </Box>
        )}
        {recent.length > 0 && (
          <Box key="recent" flexDirection="row" flexWrap="wrap" alignItems="center" gap={1}>
            {bolt}
            {recent.map(item => {
              const fade = item.fade ?? 0
              const border = isMinimal
                ? {}
                : fade > 0
                  ? { borderStyle: 'round', borderDimColor: true }
                  : { borderStyle: 'round', borderColor: ink(kindColor(item.kind)) }
              return (
                <Box key={item.key} flexDirection="row" flexWrap="wrap" paddingX={1} {...border}>
                  <Text wrap="wrap">{itemWords(item, '')}</Text>
                </Box>
              )
            })}
          </Box>
        )}
        {progress.length > 0 && (
          <Box
            key="progress"
            flexDirection={stacked ? 'column' : 'row'}
            gap={rowGap}
            flexWrap="wrap"
            alignItems={stacked ? 'stretch' : 'center'}
          >
            {progress.map(meter => (
              <Box key={meter.key} flexDirection="column" flexShrink={1} {...frame}>
              <Box key="head" flexDirection="row" flexWrap="wrap" alignItems="center" columnGap={1}>
                <Box key="title" width={titleWidth + 1} flexShrink={0}>
                  <Text dimColor color={tone(meter.fade)}>
                    {meter.title}
                  </Text>
                </Box>
                <Svg
                  source={barImage(barShare(meter), progressColor(meter.percent), meterBar, { fade: meter.fade })}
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
                {meter.running > 0 && <Text color={ink(C.warn)}>⟳ {meter.running} {say('running', 'en cours')}</Text>}
                {meter.detail && !meter.items?.length && (
                  <Text dimColor color={tone(meter.fade)} wrap="wrap">
                    · {meter.detail}
                  </Text>
                )}
                {itemControls(meter)}
              </Box>
              {stackLines(meter)}
              </Box>
            ))}
          </Box>
        )}
        <Box key="usage" flexDirection="row" gap={rowGap} flexWrap="wrap" alignItems="center">
          {joinZones<unknown>([sessionZone, limitZone, turnZone]) as never}
          {gear}
        </Box>
        {detailLine && (
          <Box key="detail" flexDirection="row" flexWrap="wrap" {...frame}>
            {detailLine}
          </Box>
        )}
        {limitLine && (
          <Box key="limit-detail" flexDirection="column" gap={1} {...framed(openChip.forecastMs !== undefined ? C.high : undefined)}>
            {limitLine}
            {openChip.key === 'five-hour' && fullCurve && (
              <Box key="limit-curve" flexDirection="row" alignItems="flex-end" gap={1}>
                <Svg
                  source={sparkImage(fullCurve, openChip.color, curveEnd, DETAIL_SPARK_WIDTH, DETAIL_SPARK_HEIGHT)}
                  alt={`${openChip.label} ${say('over the last 5 hours', 'sur les 5 dernières heures')}`}
                  width={DETAIL_SPARK_WIDTH}
                  height={DETAIL_SPARK_HEIGHT}
                />
                <Text dimColor>{say('the last 5 hours', 'les 5 dernières heures')}</Text>
              </Box>
            )}
          </Box>
        )}
        {settings}
      </Box>
    )
  })
}
