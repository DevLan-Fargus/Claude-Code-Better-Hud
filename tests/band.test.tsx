import { expect, mock, test as base } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

// These tests were written when every detail showed: they run with those options unless they
// name their own. They read the band in French; the English tests are at the end. The defaults of today have a test of their own, at the end.
const BEFORE = { showPace: true, showSparkline: true, showSession: true, showDaily: true, showModel: true, showTurn: true, themeColors: false, language: 'fr' }
const test = ((name: string, first: unknown, body?: unknown) =>
  body === undefined
    ? base(name, { options: BEFORE } as never, first as never)
    : base(name, { ...(first as object), options: { ...BEFORE, ...((first as { options?: object }).options ?? {}) } } as never, body as never)) as unknown as typeof base

const NOW = Date.parse('2026-10-05T01:00:00Z')

/** Every notification the band has drawn since, by text, in order: each leaves 20 s after it came. */
function noticeLog($: Parameters<TestBody>[0]) {
  // Each text, as many times as it showed at once: a notification is the line after its icon.
  const seen = new Map<string, number>()
  return async () => {
    const ui = await $.ui.mount({ plugin: 'better-hud', surface: 'terminal', component: 'AbovePrompt', props: { hasSurvey: false, isWorking: true, maxRows: 10 } } as never)
    const texts = (await ui.findAll({ type: 'Text' })).map(found => String((found as { text?: string }).text))
    await ui.unmount()
    const now = new Map<string, number>()
    texts.forEach((text, i) => {
      if (/^[⚠↗✓ℹ]$/.test(text) && texts[i + 1] !== undefined) now.set(texts[i + 1]!, (now.get(texts[i + 1]!) ?? 0) + 1)
    })
    for (const [text, count] of now) seen.set(text, Math.max(count, seen.get(text) ?? 0))
    return [...seen].flatMap(([text, count]) => Array<string>(count).fill(text))
  }
}

test('the band draws Session and Week on terminal and desktop', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('fs.write', () => undefined as never)
  on('session.usage', () => ({ value: {
    startedAt: NOW - 60_000,
    context: { tokens: 78_000, window: 200_000, percent: 39 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 7, resetsAt: '2026-10-05T03:01:00Z' },
      { kind: 'seven_day', percentUsed: 6, resetsAt: '2026-10-11T09:00:00Z' },
    ],
    cost: { usd: 1.234 },
  } }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  await $.session.measure({ context: { tokens: 78_000, window: 200_000, percent: 39 }, rateLimits: [] } as never)
  await clock.advance(1_000)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({
      plugin: 'better-hud',
      surface,
      component: 'AbovePrompt',
      props: { hasSurvey: false, isWorking: false, maxRows: 10 },
    } as never)
    expect((await ui.find({ type: 'Button', key: 'context' }))?.props.label).toBe('S ▸')
    expect(await ui.find({ type: 'Button', key: 'limit-week' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'limit-five-hour' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /\$1\.23/ })).toBeDefined()
    if (surface === 'terminal') expect(await ui.find({ type: 'Text', text: /78k\/200k/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^7%$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^ ?↻ ?2h$/ })).toBeDefined()
    // The pace in whole points: +3.5 shows as +4%.
    expect(await ui.find({ type: 'Text', text: /^ ?\+4%$/ })).toBeDefined()
    await ui.unmount()
  }
})

test('the settings hide chips and the ⚙ row writes the option', { options: { showWeek: false, fiveHourLabel: '5H' } } as never, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const writes: unknown[] = []
  on('fs.write', () => undefined as never)
  on('session.usage', () => ({ value: {
    startedAt: NOW - 60_000,
    context: { tokens: 78_000, window: 200_000, percent: 39 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 7, resetsAt: '2026-10-05T03:01:00Z' },
      { kind: 'seven_day', percentUsed: 6, resetsAt: '2026-10-11T09:00:00Z' },
    ],
    cost: { usd: 1.234 },
  } }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  on('config.list', () => ({ value: [{ key: 'better-hud.showWeek', label: 'Week chip', kind: 'boolean', value: false }] }) as never)
  on('config.set', ($, e) => {
    writes.push(e)
    return { value: (e as { value: unknown }).value } as never
  })
  await $.session.measure({ context: { tokens: 78_000, window: 200_000, percent: 39 }, rateLimits: [] } as never)
  await clock.advance(1_000)

  const ui = await $.ui.mount({
    plugin: 'better-hud',
    surface: 'desktop',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isWorking: false, maxRows: 10 },
  } as never)
  expect((await ui.find({ type: 'Button', key: 'limit-five-hour' }))?.props.label).toMatch(/^5H/)
  expect(await ui.find({ type: 'Button', key: 'limit-week' })).toBeUndefined()
  await ui.press({ key: 'gear' })
  await ui.press({ key: 'toggle-showWeek' })
  expect(writes).toEqual([expect.objectContaining({ key: 'better-hud.showWeek', value: true })])
  await ui.unmount()
})

const USAGE = {
  startedAt: NOW - 60_000,
  context: { tokens: 78_000, window: 200_000, percent: 39 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 7, resetsAt: '2026-10-05T03:01:00Z' },
    { kind: 'seven_day', percentUsed: 6, resetsAt: '2026-10-11T09:00:00Z' },
  ],
  cost: { usd: 1.234 },
}

test('background shells, monitors and workflows count in the background progress', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('fs.write', () => undefined as never)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  on('classic.Stop', () => ({}) as never)
  let next = 0
  on('tool.call', ($, e) => {
    const tool = (e as { tool: string }).tool
    if (tool === 'Bash') return { result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: `b${++next}` }, text: 'ok' } as never
    if (tool === 'Monitor') return { result: { taskId: 'm1', timeoutMs: 60_000 }, text: 'ok' } as never
    return { result: {}, text: 'ok' } as never
  })
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)

  await $.tool.call({ tool: 'Bash', command: 'npm test', description: 'Lancer les tests', run_in_background: true } as never)
  await $.tool.call({ tool: 'Bash', command: 'npm run build', run_in_background: true } as never)
  await $.tool.call({ tool: 'Monitor', description: 'Surveiller le build', command: 'tail -f log' } as never)
  await $.tool.call({ tool: 'TaskStop', task_id: 'b1' } as never)
  // The turn ends: b2 is no longer in flight, a shell started by the person (s9) is.
  await $.classic.Stop({
    stop_hook_active: false,
    background_tasks: [
      { id: 'm1', type: 'monitor', status: 'running', description: 'Surveiller le build' },
      { id: 's9', type: 'shell', status: 'running', description: 'npm run dev' },
    ],
  } as never)
  await clock.advance(1_000)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({
      plugin: 'better-hud',
      surface,
      component: 'AbovePrompt',
      props: { hasSurvey: false, isWorking: false, maxRows: 10 },
    } as never)
    expect(await ui.find({ type: 'Text', text: /^50%$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^ ?2\/4$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /2 en cours/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Surveiller le build/ })).toBeDefined()
    await ui.unmount()
  }
})

test('the bars grow when a chip is hidden and fit the row', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('fs.write', () => undefined as never)
  on('store.get', () => ({ value: undefined }) as never)
  on('store.set', () => ({ value: undefined }) as never)
  on('config.list', () => ({ value: [] }) as never)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)

  const COLUMNS = 120
  const ui = await $.ui.mount({
    plugin: 'better-hud',
    surface: 'terminal',
    component: 'AbovePrompt',
    viewport: { columns: COLUMNS, rows: 40 },
    props: { hasSurvey: false, isWorking: false, maxRows: 10 },
  } as never)
  const barLength = async () => {
    const bars = await ui.findAll({ type: 'Text', text: /^[█░│]*[█░][█░│]* ?$/ })
    return ((bars[0] as { text?: string } | undefined)?.text ?? '').trim().length
  }
  const rowLength = async () => {
    // Each zone: its label (a button) then its words.
    const labels = (await ui.findAll({ type: 'Button' })).filter(found => /^(context|limit-)/.test(String((found as { key?: string }).key)))
    const words = await ui.findAll({ type: 'Text', text: /^ [█░│]/ })
    const length = (found: unknown) => String((found as { text?: string; props?: { label?: string } }).text ?? (found as { props?: { label?: string } }).props?.label ?? '').length
    return [...labels, ...words].reduce((sum, found) => sum + length(found), 0) + labels.length * 3 + 2
  }
  const withThree = await barLength()
  expect(await rowLength()).toBeLessThan(COLUMNS + 1)
  await ui.press({ key: 'gear' })
  await ui.press({ key: 'toggle-showWeek' })
  const withTwo = await barLength()
  expect(withTwo).toBeGreaterThan(withThree)
  expect(await rowLength()).toBeLessThan(COLUMNS + 1)
  await ui.unmount()
})

// Issue #24: loaded with --plugin-dir, $.config.list() has no better-hud row.
test('the ⚙ toggles work with no /config row, and persist in the store', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const stored: unknown[] = []
  on('store.get', () => ({ value: undefined }) as never)
  on('store.set', ($, e) => {
    stored.push(e)
    return { value: undefined } as never
  })
  on('fs.write', () => undefined as never)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  on('config.list', () => ({ value: [] }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)

  const ui = await $.ui.mount({
    plugin: 'better-hud',
    surface: 'desktop',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isWorking: false, maxRows: 10 },
  } as never)
  expect(await ui.find({ type: 'Button', key: 'limit-week' })).toBeDefined()
  await ui.press({ key: 'gear' })
  await ui.press({ key: 'toggle-showWeek' })
  expect(await ui.find({ type: 'Button', key: 'limit-week' })).toBeUndefined()
  const switches = stored.filter(write => (write as { key: string }).key === 'overrides')
  expect(switches).toEqual([expect.objectContaining({ key: 'overrides', value: { showWeek: false } })])
  await ui.unmount()
})

// Issue #24, Windows: a Git Bash HOME (/c/Users/me) must not become C:\c\Users\me.
test('the limits cache goes under the Windows home', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { HOME: '/c/Users/me', USERPROFILE: 'C:\\Users\\me' })
  const paths: string[] = []
  on('fs.write', ($, e) => {
    paths.push((e as { path: string }).path.replace(/\\/g, '/'))
    return { value: undefined } as never
  })
  on('session.usage', () => ({ value: USAGE }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)
  expect(paths).toContain('C:/Users/me/.claude/scripts/statusline/data/usage-limits-cache.json')
})

test('the progress row follows the task list and the background agents', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('fs.write', () => undefined as never)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  let agents = [
    { id: 'a1', description: 'Explore the repo', type: 'Explore', status: 'running' },
    { id: 'a2', description: 'Run the tests', type: 'general-purpose', status: 'completed' },
  ]
  on('agent.list', () => ({ value: agents }) as never)
  on('tool.call', () => ({ result: {}, text: 'ok' }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)

  await $.tool.call({
    tool: 'mcp__ccd_turn__update_plan',
    items: [
      { content: 'Lire le code', status: 'completed' },
      { content: 'Corriger le bug', status: 'in_progress' },
      { content: 'Tester', status: 'pending' },
      { content: 'Livrer', status: 'pending' },
    ],
  } as never)
  await clock.advance(6_000)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({
      plugin: 'better-hud',
      surface,
      component: 'AbovePrompt',
      props: { hasSurvey: false, isWorking: true, maxRows: 10 },
    } as never)
    expect(await ui.find({ type: 'Text', text: /^25%$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^ ?1\/4$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Corriger le bug/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^50%$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /1 en cours/ })).toBeDefined()
    await ui.unmount()
  }

  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', advance: true } as never)
  agents = []
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(6_000)
  const ui = await $.ui.mount({
    plugin: 'better-hud',
    surface: 'desktop',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isWorking: true, maxRows: 10 },
  } as never)
  expect(await ui.find({ type: 'Text', text: /^50%$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Tester/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^100%$/ })).toBeDefined()
  await ui.unmount()
})

test('the Tâches and Arrière-plan bars start and end at the same place', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('fs.write', () => undefined as never)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  on('agent.list', () => ({ value: [{ id: 'a1', description: 'Explore', type: 'Explore', status: 'running' }] }) as never)
  on('tool.call', () => ({ result: {}, text: 'ok' }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await $.tool.call({
    tool: 'mcp__ccd_turn__update_plan',
    items: [{ content: 'Lire', status: 'completed' }, { content: 'Tester', status: 'in_progress' }],
  } as never)
  await clock.advance(6_000)

  const prop = (node: Record<string, unknown>, name: string) =>
    node[name] ?? (node.props as Record<string, unknown> | undefined)?.[name]
  const desktop = await $.ui.mount({ plugin: 'better-hud', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false, isWorking: true, maxRows: 10 } } as never)
  const svgs = (await desktop.findAll({ type: 'Svg' })) as Array<Record<string, unknown>>
  const meterWidths = svgs.filter(svg => /^(Tâches|Arrière-plan) /.test(String(prop(svg, 'alt')))).map(svg => prop(svg, 'width'))
  expect(meterWidths.length).toBe(2)
  expect(meterWidths[0]).toBe(meterWidths[1])
  // Stacked, each meter on its own row: the bar takes the row its words leave (100 columns here).
  expect(Number(meterWidths[0])).toBeGreaterThan(300)
  expect(Number(meterWidths[0])).toBeLessThan(100 * 7.5)
  const titles = (await desktop.findAll({ type: 'Box', key: 'title' })) as Array<Record<string, unknown>>
  expect(titles.map(box => prop(box, 'width'))).toEqual(['Arrière-plan'.length + 1, 'Arrière-plan'.length + 1])
  await desktop.unmount()

  const terminal = await $.ui.mount({ plugin: 'better-hud', surface: 'terminal', component: 'AbovePrompt', props: { hasSurvey: false, isWorking: true, maxRows: 10 } } as never)
  const bars = (await terminal.findAll({ type: 'Text', text: /^[█░]+ $/ })) as Array<Record<string, unknown>>
  const lengths = bars.map(bar => String(prop(bar, 'text') ?? '').length)
  expect(await terminal.find({ type: 'Text', text: /^Tâches {7}$/ })).toBeDefined()
  expect(new Set(lengths.slice(0, 2)).size).toBe(1)
  await terminal.unmount()
})

const LONG = 'Lire tout le code et noter erreurs et améliorations possibles'

async function planBand(...[$, on]: Parameters<TestBody>) {
  const clock = mock.clock(on, { now: NOW })
  on('store.get', () => ({ value: undefined }) as never)
  on('store.set', () => ({ value: undefined }) as never)
  on('config.list', () => ({ value: [] }) as never)
  on('fs.write', () => undefined as never)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  on('tool.call', () => ({ result: {}, text: 'ok' }) as never)
  on('prompt.submit', ($, e) => ({ text: (e as { text: string }).text }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await $.tool.call({
    tool: 'mcp__ccd_turn__update_plan',
    items: [{ content: LONG, status: 'in_progress' }, { content: 'Tester', status: 'pending' }],
  } as never)
  await clock.advance(1_000)
  return clock
}

test('labels show in full by default, one task per line', async ($, on) => {
  await planBand($, on)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'better-hud', surface, component: 'AbovePrompt', props: { hasSurvey: false, isWorking: true, maxRows: 10 } } as never)
    expect(await ui.find({ type: 'Text', text: new RegExp(`^${LONG}$`) })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Tester$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^▸ $/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^○ $/ })).toBeDefined()
    await ui.unmount()
  }
})

test('a command run in the foreground shows on its own line while it runs, then counts as done', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('fs.write', () => undefined as never)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  let finish = () => {}
  const gate = new Promise<void>(resolve => (finish = resolve))
  on('tool.call', async ($, e) => {
    const input = e as { tool: string; run_in_background?: boolean }
    if (input.tool === 'Bash' && input.run_in_background) {
      return { result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b1' }, text: 'ok' } as never
    }
    if (input.tool === 'Bash') await gate
    return { result: { stdout: '', stderr: '', interrupted: false }, text: 'ok' } as never
  })
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await $.tool.call({ tool: 'Bash', command: 'npm run dev', description: 'Serveur', run_in_background: true } as never)
  const running = $.tool.call({ tool: 'Bash', command: 'node mesure.js', description: 'Mesurer sans sortie' } as never)
  await clock.advance(1_000)

  const look = async (surface: 'terminal' | 'desktop') =>
    $.ui.mount({ plugin: 'better-hud', surface, component: 'AbovePrompt', props: { hasSurvey: false, isWorking: true, maxRows: 10 } } as never)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await look(surface)
    expect(await ui.find({ type: 'Text', text: /2 en cours/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Serveur$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Mesurer sans sortie$/ })).toBeDefined()
    await ui.unmount()
  }

  finish()
  await running
  await clock.advance(1_000)
  const ui = await look('desktop')
  expect(await ui.find({ type: 'Text', text: /1 en cours/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^1\/2$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Mesurer sans sortie$/ })).toBeUndefined()
  await ui.unmount()
})

test('the short version cuts labels', { options: { fullLabels: false } } as never, async ($, on) => {
  await planBand($, on)
  const ui = await $.ui.mount({ plugin: 'better-hud', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false, isWorking: true, maxRows: 10 } } as never)
  expect(await ui.find({ type: 'Text', text: /· Lire tout le code.*…$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: new RegExp(LONG) })).toBeUndefined()
  await ui.unmount()
})

test('the Chargés line names what was used or loaded, then hides after 15 s', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('store.get', () => ({ value: undefined }) as never)
  on('store.set', () => ({ value: undefined }) as never)
  on('config.list', () => ({ value: [] }) as never)
  on('fs.write', () => undefined as never)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  on('tool.call', ($, e) => {
    const tool = (e as { tool: string }).tool
    if (tool === 'ToolSearch') {
      return {
        result: {
          matches: ['WebSearch', 'mcp__computer-use__screenshot', 'mcp__computer-use__left_click', 'mcp__ccd_view__show_pane'],
          query: 'x',
          total_deferred_tools: 9,
        },
        text: 'ok',
      } as never
    }
    return { result: {}, text: 'ok' } as never
  })
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)

  await $.tool.call({ tool: 'Skill', skill: 'ecc:plan' } as never)
  await $.tool.call({ tool: 'mcp__plugin_ecc_chrome-devtools__click', uid: '1' } as never)
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', advance: true } as never)
  await $.tool.call({ tool: 'ToolSearch', query: 'select:WebSearch', max_results: 5 } as never)
  await $.tool.call({ tool: 'Read', file_path: 'C:/x' } as never)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'better-hud', surface, component: 'AbovePrompt', props: { hasSurvey: false, isWorking: true, maxRows: 10 } } as never)
    expect(await ui.find({ type: 'Text', text: /^ ?plan$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /\(plugin ecc\)/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^chrome-devtools$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /· click/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^WebSearch$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^computer-use$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /2 outils/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /ccd_|update_plan|show_pane|^Read$/ })).toBeUndefined()
    await ui.unmount()
  }

  await clock.advance(15_000)
  const ui = await $.ui.mount({ plugin: 'better-hud', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false, isWorking: true, maxRows: 10 } } as never)
  expect(await ui.find({ type: 'Text', text: /chrome-devtools|WebSearch/ })).toBeUndefined()
  await ui.unmount()
})

test('the Chargés switch hides the line', { options: { showLoaded: false } } as never, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('fs.write', () => undefined as never)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  on('tool.call', () => ({ result: {}, text: 'ok' }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await $.tool.call({ tool: 'mcp__beeper__search', query: 'x' } as never)
  await clock.advance(1_000)
  const ui = await $.ui.mount({ plugin: 'better-hud', surface: 'terminal', component: 'AbovePrompt', props: { hasSurvey: false, isWorking: true, maxRows: 10 } } as never)
  expect(await ui.find({ type: 'Text', text: /^beeper$/ })).toBeUndefined()
  await ui.unmount()
})

const propOf = (node: unknown, name: string) => {
  const value = node as Record<string, unknown>
  return value[name] ?? (value.props as Record<string, unknown> | undefined)?.[name]
}
const colorOf = (node: unknown) => propOf(node, 'color')

/** Each fade level: its color, and whether it is dimmed. */
const FADE_LOOK = [
  [undefined, true],
  ['inactive', false],
  ['inactive', true],
  ['subtle', false],
  ['subtle', true],
] as const

const lookOf = (node: unknown) => [colorOf(node), Boolean(propOf(node, 'dimColor'))]

test('the Chargés line fades out over its last steps', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('fs.write', () => undefined as never)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  on('tool.call', () => ({ result: {}, text: 'ok' }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await $.tool.call({ tool: 'mcp__beeper__search', query: 'x' } as never)
  const mount = () => $.ui.mount({ plugin: 'better-hud', surface: 'terminal', component: 'AbovePrompt', props: { hasSurvey: false, isWorking: true, maxRows: 10 } } as never)

  await clock.advance(11_000)
  let ui = await mount()
  expect(lookOf(await ui.find({ type: 'Text', text: /^beeper$/ }))).toEqual([undefined, false])
  await ui.unmount()
  // From 11.5 s, one step every 0.7 s, then gone at 15 s.
  await clock.advance(800)
  for (const look of FADE_LOOK) {
    ui = await mount()
    expect(lookOf(await ui.find({ type: 'Text', text: /^beeper$/ }))).toEqual([...look])
    await ui.unmount()
    await clock.advance(700)
  }
  ui = await mount()
  expect(await ui.find({ type: 'Text', text: /^beeper$/ })).toBeUndefined()
  await ui.unmount()
})

test('a finished task list fades out when a new request comes', async ($, on) => {
  const clock = await planBand($, on)
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'ok' } as never)
  await $.prompt.submit({ text: 'suite' } as never)
  const mount = () => $.ui.mount({ plugin: 'better-hud', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false, isWorking: true, maxRows: 10 } } as never)
  let ui
  for (const look of FADE_LOOK) {
    ui = await mount()
    expect(lookOf(await ui.find({ type: 'Text', text: /^100%$/ }))).toEqual([...look])
    await ui.unmount()
    await clock.advance(700)
  }
  ui = await mount()
  expect(await ui.find({ type: 'Text', text: /^Tâches$/ })).toBeUndefined()
  await ui.unmount()
})

test('a finished task list goes by itself 15 s later, its fade included, with no new request', async ($, on) => {
  const clock = await planBand($, on)
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'ok' } as never)
  const mount = () => $.ui.mount({ plugin: 'better-hud', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false, isWorking: false, maxRows: 10 } } as never)
  await clock.advance(11_000)
  let ui = await mount()
  expect(lookOf(await ui.find({ type: 'Text', text: /^100%$/ }))).toEqual([undefined, false])
  await ui.unmount()
  // From 11.5 s, one step every 0.7 s, then gone at 15 s.
  await clock.advance(800)
  for (const look of FADE_LOOK) {
    ui = await mount()
    expect(lookOf(await ui.find({ type: 'Text', text: /^100%$/ }))).toEqual([...look])
    await ui.unmount()
    await clock.advance(700)
  }
  ui = await mount()
  expect(await ui.find({ type: 'Text', text: /^Tâches$/ })).toBeUndefined()
  await ui.unmount()
})

const mountBand = ($: Parameters<TestBody>[0], surface: 'terminal' | 'desktop' = 'terminal') =>
  $.ui.mount({ plugin: 'better-hud', surface, component: 'AbovePrompt', props: { hasSurvey: false, isWorking: false, maxRows: 10 } } as never)

test('a limit whose window has reset shows 0 % with no pace, and the reset is announced', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const toasts: string[] = []
  const seen = noticeLog($)
  on('ui.toast', ($, e) => {
    toasts.push(String((e as { text?: string }).text ?? JSON.stringify(e)))
    return { value: undefined } as never
  })
  on('fs.write', () => undefined as never)
  // The last API response: 5h at 92 %, its window ending at 01:30.
  on('session.usage', () => ({ value: { ...USAGE, rateLimits: [{ kind: 'five_hour', percentUsed: 92, resetsAt: '2026-10-05T01:30:00Z' }] } }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)
  let ui = await mountBand($)
  expect(await ui.find({ type: 'Text', text: /^92%$/ })).toBeDefined()
  await ui.unmount()

  // An hour later, with no new request: the window is over.
  await clock.advance(60 * 60_000)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)
  ui = await mountBand($)
  expect(await ui.find({ type: 'Text', text: /^0%$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^ ?[+-]\d/ })).toBeUndefined()
  await ui.unmount()
  expect((await seen()).some(text => /5h : limite remise à zéro/.test(text))).toBe(true)
})

test('a toast warns when a limit passes 80 %, once', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const toasts: string[] = []
  const seen = noticeLog($)
  on('ui.toast', ($, e) => {
    toasts.push(String((e as { text?: string }).text ?? JSON.stringify(e)))
    return { value: undefined } as never
  })
  on('fs.write', () => undefined as never)
  let percent = 70
  on('session.usage', () => ({ value: { ...USAGE, rateLimits: [{ kind: 'seven_day', percentUsed: percent, resetsAt: '2026-10-11T09:00:00Z' }] } }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  const measure = async () => {
    await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
    await clock.advance(1_000)
  }
  await measure()
  percent = 83
  await measure()
  await measure()
  expect((await seen()).filter(text => /Semaine : 83 % utilisé, remise à zéro dans 6j/.test(text)).length).toBe(1)
})

test('the ⏱ chip counts the running turn, then shows the last one', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('fs.write', () => undefined as never)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  on('turn.start', ($, e) => ({ turnId: (e as { turnId: string }).turnId }) as never)
  on('turn.complete', () => ({ text: '' }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await $.turn.start({ text: 'go', turnId: 't1' } as never)
  await clock.advance(72_000)
  let ui = await mountBand($)
  expect(await ui.find({ type: 'Text', text: /^1m12s$/ })).toBeDefined()
  await ui.unmount()

  await $.turn.complete({
    turnId: 't1',
    reason: 'end_turn',
    answer: '',
    durationMs: 38_000,
    isAborted: false,
    usage: { model: 'm', input_tokens: 1_000, output_tokens: 3_000, cache_read_input_tokens: 37_000, cache_creation_input_tokens: 2_000 },
  } as never)
  await clock.advance(1_000)
  for (const surface of ['terminal', 'desktop'] as const) {
    ui = await mountBand($, surface)
    expect(await ui.find({ type: 'Text', text: /^38s$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /40k→3k · cache 93%/ })).toBeDefined()
    await ui.unmount()
  }
})

test('/clear empties the band; a refused TaskUpdate and an idle teammate change nothing', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('fs.write', () => undefined as never)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  on('session.end', ($, e) => ({ sessionId: (e as { sessionId: string }).sessionId }) as never)
  on('agent.list', () => ({ value: [{ id: 'mate', description: 'Relire', type: 'teammate', status: 'idle' }] }) as never)
  on('tool.call', ($, e) => {
    const tool = (e as { tool: string }).tool
    if (tool === 'TaskCreate') return { result: { task: { id: '1', subject: 'Écrire' } }, text: 'ok' } as never
    if (tool === 'TaskUpdate') return { result: { success: false, taskId: '1', updatedFields: [], error: 'blocked' }, text: 'no' } as never
    return { result: {}, text: 'ok' } as never
  })
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await $.tool.call({ tool: 'TaskCreate', subject: 'Écrire', description: '' } as never)
  await $.tool.call({ tool: 'TaskUpdate', taskId: '1', status: 'completed' } as never)
  await clock.advance(6_000)
  let ui = await mountBand($)
  // The task stays at 0 %; the idle teammate is not counted as done.
  expect(await ui.findAll({ type: 'Text', text: /^0%$/ })).toHaveLength(2)
  expect(await ui.find({ type: 'Text', text: /1 en cours/ })).toBeDefined()
  await ui.unmount()

  await $.session.end({ reason: 'clear', sessionId: 's1' } as never)
  ui = await mountBand($)
  expect(await ui.find({ type: 'Text', text: /Écrire/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^Tâches/ })).toBeUndefined()
  await ui.unmount()
})

test('short labels keep both meters within the terminal row', { options: { fullLabels: false } } as never, async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('fs.write', () => undefined as never)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  on('agent.list', () => ({ value: [{ id: 'a1', description: 'Explorer le dépôt', type: 'Explore', status: 'running' }] }) as never)
  on('tool.call', () => ({ result: {}, text: 'ok' }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await $.tool.call({ tool: 'mcp__ccd_turn__update_plan', items: [{ content: 'Lire le code', status: 'in_progress' }] } as never)
  await clock.advance(6_000)
  const COLUMNS = 100
  const ui = await $.ui.mount({ plugin: 'better-hud', surface: 'terminal', component: 'AbovePrompt', viewport: { columns: 140, rows: 40 }, props: { hasSurvey: false, isWorking: true, maxRows: 10, bodyColumns: COLUMNS } } as never)
  const meters = (await ui.findAll({ type: 'Text', text: /^(Tâches|Arrière-plan) .*%/ })) as Array<{ text?: string }>
  const width = meters.reduce((sum, meter) => sum + (meter.text ?? '').length, 0) + 3 * (meters.length - 1)
  expect(meters.length).toBe(2)
  expect(width).toBeLessThan(COLUMNS + 1)
  await ui.unmount()
})

// ── 1.4.0 ─────────────────────────────────────────────────────────────────────────────────────

const mountOn = ($: Parameters<TestBody>[0], surface: 'terminal' | 'desktop') =>
  $.ui.mount({ plugin: 'better-hud', surface, component: 'AbovePrompt', props: { hasSurvey: false, isWorking: true, maxRows: 10 } } as never)

async function quietBand($: Parameters<TestBody>[0], on: Parameters<TestBody>[1], agents: unknown[] = []) {
  const clock = mock.clock(on, { now: NOW })
  on('store.get', () => ({ value: undefined }) as never)
  on('store.set', () => ({ value: undefined }) as never)
  on('config.list', () => ({ value: [] }) as never)
  on('fs.write', () => undefined as never)
  on('session.measure', () => ({ changed: [] }) as never)
  on('agent.list', () => ({ value: agents }) as never)
  return clock
}

test('a gateway spend limit shows as Plafond, with no pace', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: { ...USAGE, rateLimits: [...USAGE.rateLimits, { kind: 'spend_limit', percentUsed: 42, resetsAt: '2026-10-20T00:00:00Z' }] } }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await mountOn($, surface)
    expect(await ui.find({ type: 'Button', key: 'limit-spend' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^42%$/ })).toBeDefined()
    await ui.unmount()
  }
})

test("today's cost adds the other sessions of the day", async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  const date = new Date(NOW)
  const two = (n: number) => String(n).padStart(2, '0')
  const today = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
  let daily: unknown = { date: today, sessions: { other: { start: 0, usd: 2 } } }
  on('store.get', ($, e) => ({ value: (e as { key: string }).key === 'daily' ? daily : undefined }) as never)
  on('store.set', ($, e) => {
    if ((e as { key: string }).key === 'daily') daily = (e as { value: unknown }).value
    return { value: undefined } as never
  })
  on('session.id', () => ({ value: 'me' }) as never)
  on('config.list', () => ({ value: [] }) as never)
  on('fs.write', () => undefined as never)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)
  const ui = await mountOn($, 'desktop')
  expect(await ui.find({ type: 'Text', text: /jour \$3\.23/ })).toBeDefined()
  await ui.unmount()
  expect(daily).toEqual({ date: today, sessions: { other: { start: 0, usd: 2 }, me: { start: 0, usd: 1.234 } } })
})

test('the model and effort of the main loop show in a chip', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('turn.step', async function* () {
    return { turnId: 't1', index: 0, text: '', answer: '', toolUses: [] } as never
  } as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  for await (const _ of $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', effort: 'high', messageCount: 1 } as never)) void _
  await clock.advance(1_000)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await mountOn($, surface)
    expect(await ui.find({ type: 'Text', text: /^Opus 5\.5 · high$/ })).toBeDefined()
    await ui.unmount()
  }
})

test('a failed tool shows on the line, and a permission dialog until it is answered', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('classic.PermissionRequest', () => ({}) as never)
  on('tool.call', ($, e) =>
    (e as { tool: string }).tool === 'Bash'
      ? ({ result: { stdout: '', stderr: 'boom' }, isError: true, text: 'Exit code 1: boom' } as never)
      : ({ result: {}, text: 'ok' } as never),
  )
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: { command: 'rm x' } } as never)
  await clock.advance(1_000)
  let ui = await mountOn($, 'terminal')
  expect(await ui.find({ type: 'Text', text: /Permission demandée/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Bash$/ })).toBeDefined()
  await ui.unmount()

  await $.tool.call({ tool: 'Bash', command: 'rm x' } as never)
  await clock.advance(1_000)
  ui = await mountOn($, 'terminal')
  expect(await ui.find({ type: 'Text', text: /Permission demandée/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /✖ Erreur/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Exit code 1: boom/ })).toBeDefined()
  await ui.unmount()

  await clock.advance(16_000)
  ui = await mountOn($, 'terminal')
  expect(await ui.find({ type: 'Text', text: /✖ Erreur/ })).toBeUndefined()
  await ui.unmount()
})

test('S opens the context window by category', async ($, on) => {
  const clock = await quietBand($, on)
  const breakdown = {
    categories: [
      { name: 'System prompt', tokens: 12_000, color: 'inactive', isDeferred: false, kind: 'used' },
      { name: 'Messages', tokens: 45_000, color: 'permission', isDeferred: false, kind: 'used' },
      { name: 'MCP tools', tokens: 30_000, color: 'inactive', isDeferred: true, kind: 'deferred' },
      { name: 'Free space', tokens: 110_000, color: 'inactive', isDeferred: false, kind: 'free' },
    ],
    totalTokens: 57_000,
    maxTokens: 200_000,
    rawMaxTokens: 200_000,
    isAutoCompactEnabled: true,
    autoCompactThreshold: 167_000,
  }
  on('session.usage', ($, e) =>
    ({ value: (e as { breakdown?: string }).breakdown ? { ...USAGE, context: { ...USAGE.context, breakdown } } : USAGE }) as never,
  )
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await mountOn($, surface)
    expect(await ui.find({ type: 'Text', text: /Messages/ })).toBeUndefined()
    await ui.press({ key: 'context' })
    await clock.advance(100)
    await ui.unmount()
    const open = await mountOn($, surface)
    expect(await open.find({ type: 'Text', text: /^ Messages 45k 23%$/ })).toBeDefined()
    expect(await open.find({ type: 'Text', text: /^ · System prompt 12k 6%$/ })).toBeDefined()
    expect(await open.find({ type: 'Text', text: /MCP tools/ })).toBeUndefined()
    expect(await open.find({ type: 'Text', text: /libre 110k/ })).toBeDefined()
    expect(await open.find({ type: 'Text', text: /compactage à 167k/ })).toBeDefined()
    await open.press({ key: 'context' })
    await open.unmount()
  }
})

test('/hud hides the band, shows it again, and flips an option', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: USAGE }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)
  const { text: off } = await $.command.run({ command: 'hud', args: 'off' } as never)
  expect(off).toMatch(/masqué/)
  let ui = await mountOn($, 'terminal')
  expect(await ui.find({ type: 'Button', key: 'limit-week' })).toBeUndefined()
  await ui.unmount()

  await $.command.run({ command: 'hud', args: '' } as never)
  const { text: week } = await $.command.run({ command: 'hud', args: 'week off' } as never)
  expect(week).toBe('Semaine : masqué')
  ui = await mountOn($, 'terminal')
  expect(await ui.find({ type: 'Text', text: /\$1\.23/ })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'limit-week' })).toBeUndefined()
  await ui.unmount()
  const { text: list } = await $.command.run({ command: 'hud', args: 'list' } as never)
  expect(list).toMatch(/· Semaine/)
  expect(list).toMatch(/✓ Modèle/)
})

test('the ⚙ panel groups its options; one with no effect shows ◌', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: USAGE }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await mountOn($, surface)
    // The panel's state is the session's: open once, it stays open on the other surface.
    if (surface === 'terminal') await ui.press({ key: 'gear' })
    for (const group of ['Limites', 'Session', 'Activité', 'Apparence']) {
      expect(await ui.find({ type: 'Text', text: new RegExp(`^${group}$`) })).toBeDefined()
    }
    expect(await ui.find({ type: 'Text', text: /^Avancé/ })).toBeUndefined()
    // The desktop's Buttons stand taller than a line: its rows keep a gap so they do not overlap.
    expect((await ui.find({ type: 'Box', key: 'settings' }))?.props.rowGap).toBe(surface === 'desktop' ? 1 : 0)
    expect((await ui.find({ type: 'Button', key: 'toggle-showBars' }))?.props.label).toBe(surface === 'terminal' ? '✓ Barres' : 'Barres')
    await ui.unmount()
  }
  await $.command.run({ command: 'hud', args: '5h off' } as never)
  await $.command.run({ command: 'hud', args: 'semaine off' } as never)
  await $.command.run({ command: 'hud', args: 'plafond off' } as never)
  const ui = await mountOn($, 'desktop')
  const bars = await ui.find({ type: 'Button', key: 'toggle-showBars' })
  expect(bars?.props.label).toBe('◌ Barres')
  expect(bars?.props.dimColor).toBe(true)
  // On the desktop an option on is a filled button, one off or with no effect a plain one.
  expect((await ui.find({ type: 'Button', key: 'toggle-limitAlerts' }))?.props.variant).toBe('primary')
  expect((await ui.find({ type: 'Button', key: 'toggle-showFiveHour' }))?.props.variant).toBeUndefined()
  expect(bars?.props.variant).toBeUndefined()
  await ui.unmount()
  expect((await $.command.run({ command: 'hud', args: 'list' } as never)).text).toMatch(/^Limites : · 5h · · Semaine · · Plafond · ✓ Alertes\nDétails : ✓ Barres \(sans effet\)/)
})

test('/hud knows the older names, and /hud défaut puts every option back', async ($, on) => {
  await quietBand($, on)
  expect((await $.command.run({ command: 'hud', args: 'pace off' } as never)).text).toBe('Rythme : masqué')
  expect((await $.command.run({ command: 'hud', args: 'session off' } as never)).text).toBe('Coût : masqué')
  await $.command.run({ command: 'hud', args: 'style neon' } as never)
  let list = (await $.command.run({ command: 'hud', args: 'list' } as never)).text
  expect(list).toMatch(/· Rythme/)
  expect(list).toMatch(/Style : Néon/)
  list = (await $.command.run({ command: 'hud', args: 'défaut' } as never)).text
  expect(list).toMatch(/^Options remises par défaut/)
  expect(list).toMatch(/· Rythme ·/)
  expect(list).toMatch(/· Coût/)
  expect(list).toMatch(/Style : Standard/)
  expect(list).toMatch(/✓ Couleurs du thème/)
})

test('a /config change applies at once, over a ⚙ switch', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('config.set', ($, e) => ({ value: (e as { value: unknown }).value }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)
  await $.config.set({ key: 'better-hud.weekLabel', value: 'Sem.' } as never)
  await $.config.set({ key: 'better-hud.showFiveHour', value: false } as never)
  const ui = await mountOn($, 'desktop')
  expect((await ui.find({ type: 'Button', key: 'limit-week' }))?.props.label).toBe('Sem. ▸')
  expect(await ui.find({ type: 'Button', key: 'limit-five-hour' })).toBeUndefined()
  await ui.unmount()
})

test('a running subagent opens on a press, and ■ stops it', async ($, on) => {
  const clock = await quietBand($, on, [{ id: 'a1', description: 'Explorer le code', type: 'Explore', status: 'running' }])
  on('session.usage', () => ({ value: USAGE }) as never)
  const views: unknown[] = []
  const stops: unknown[] = []
  on('ui.view', ($, e) => {
    views.push(e)
    return { value: {} } as never
  })
  on('tool.call', ($, e) => {
    if ((e as { tool: string }).tool === 'TaskStop') stops.push(e)
    return { result: {}, text: 'ok' } as never
  })
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)
  const ui = await mountOn($, 'desktop')
  expect(await ui.find({ type: 'Button', key: 'open-a1' })).toBeDefined()
  await ui.press({ key: 'open-a1' })
  await ui.press({ key: 'stop-a1' })
  expect(views).toEqual([expect.objectContaining({ agentId: 'a1' })])
  expect(stops).toEqual([expect.objectContaining({ task_id: 'a1' })])
  await ui.unmount()
})

// ── 1.4.0, design ─────────────────────────────────────────────────────────────────────────────

const HIGH_USAGE = {
  ...USAGE,
  rateLimits: [
    { kind: 'five_hour', percentUsed: 85, resetsAt: '2026-10-05T03:00:00Z' },
    { kind: 'seven_day', percentUsed: 6, resetsAt: '2026-10-11T09:00:00Z' },
  ],
}

test('a limit bar marks the time gone; past 80 % its frame turns orange; zones are apart', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: HIGH_USAGE }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)

  const desktop = await mountOn($, 'desktop')
  const five = (await desktop.find({ type: 'Box', key: 'five-hour' })) as { props: Record<string, unknown> }
  expect(five.props.borderColor).toBe('#ff8700')
  const svgs = (await desktop.findAll({ type: 'Svg' })) as Array<{ props: Record<string, unknown> }>
  const bar = String(svgs.find(svg => String(svg.props.alt).startsWith('5h '))?.props.source)
  // 3 h of 5 h left: 40 % of the window gone; a gradient from green to the bar's red.
  expect(bar).toContain('linearGradient')
  expect(bar).toMatch(/<rect x="[\d.]+" width="2"/)
  expect((await desktop.find({ type: 'Box', key: 'week' }) as { props: Record<string, unknown> }).props.borderColor).toBeUndefined()
  await desktop.unmount()

  // 120 columns: at 100, Semaine and the reset leave each bar 3 cells, too few for a marker.
  const terminal = await $.ui.mount({
    plugin: 'better-hud',
    surface: 'terminal',
    component: 'AbovePrompt',
    viewport: { columns: 120, rows: 40 },
    props: { hasSurvey: false, isWorking: true, maxRows: 10 },
  } as never)
  const bars = (await terminal.findAll({ type: 'Text', text: /^[█░│]*[█░][█░│]* $/ })) as Array<{ text: string }>
  expect(bars.some(found => found.text.includes('│'))).toBe(true)
  expect((await terminal.findAll({ type: 'Text', text: /^│$/ })).length).toBe(1)
  await terminal.unmount()
})

test('the styles: Néon colors the frames, Minimal draws none; the theme colors replace the palette', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: USAGE }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)
  const frameOf = async (key: string) => {
    const ui = await mountOn($, 'desktop')
    const box = (await ui.find({ type: 'Box', key })) as { props: Record<string, unknown> }
    await ui.unmount()
    return box.props
  }
  expect((await frameOf('week')).borderDimColor).toBe(true)
  expect((await $.command.run({ command: 'hud', args: 'style neon' } as never)).text).toBe('Style : Néon')
  expect((await frameOf('week')).borderColor).toBe('#00e5ff')
  await $.command.run({ command: 'hud', args: 'style minimal' } as never)
  expect((await frameOf('week')).borderStyle).toBeUndefined()

  await $.command.run({ command: 'hud', args: 'style standard' } as never)
  await $.command.run({ command: 'hud', args: 'couleurs du thème on' } as never)
  const ui = await mountOn($, 'terminal')
  expect(colorOf(await ui.find({ type: 'Text', text: /^ \+\d/ }))).toBe('success')
  await ui.unmount()
})

test('a new Chargés item comes in from faint, in pills on the desktop', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('tool.call', () => ({ result: {}, text: 'ok' }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)
  await $.tool.call({ tool: 'mcp__beeper__search', query: 'x' } as never)
  let ui = await mountOn($, 'terminal')
  expect(lookOf(await ui.find({ type: 'Text', text: /^beeper$/ }))).toEqual(['inactive', true])
  await ui.unmount()
  await clock.advance(500)
  ui = await mountOn($, 'desktop')
  expect(lookOf(await ui.find({ type: 'Text', text: /^beeper$/ }))).toEqual([undefined, false])
  const pill = (await ui.find({ type: 'Box', key: 'connector:beeper' })) as { props: Record<string, unknown> }
  expect(pill.props.borderColor).toBe('#39c5cf')
  await ui.unmount()
})

test('a progress bar glides to its new share in steps', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('tool.call', () => ({ result: {}, text: 'ok' }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await $.tool.call({
    tool: 'mcp__ccd_turn__update_plan',
    items: [{ content: 'Lire', status: 'in_progress' }, { content: 'Écrire', status: 'pending' }],
  } as never)
  await clock.advance(1_000)
  const filled = async () => {
    const ui = await mountOn($, 'terminal')
    const bar = (await ui.find({ type: 'Text', text: /^[█░]+ $/ })) as { text: string }
    await ui.unmount()
    return [...bar.text].filter(cell => cell === '█').length
  }
  expect(await filled()).toBe(0)
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'ok' } as never)
  await clock.advance(130)
  const midway = await filled()
  await clock.advance(1_000)
  const full = await filled()
  expect(midway).toBeGreaterThan(0)
  expect(midway).toBeLessThan(full)
})

test('the 5-hour curve draws its readings, and its switch takes it away', async ($, on) => {
  const clock = await quietBand($, on)
  let percent = 10
  on('session.usage', () => ({ value: { ...USAGE, rateLimits: [{ kind: 'five_hour', percentUsed: percent, resetsAt: '2026-10-05T03:00:00Z' }] } }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)
  percent = 60
  await clock.advance(6 * 60_000)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)
  let ui = await mountOn($, 'terminal')
  expect(await ui.find({ type: 'Text', text: /^ [ ▁▂▃▄▅▆▇█]{8}$/ })).toBeDefined()
  await ui.unmount()
  ui = await mountOn($, 'desktop')
  const svgs = (await ui.findAll({ type: 'Svg' })) as Array<{ props: Record<string, unknown> }>
  expect(svgs.some(svg => svg.props.alt === '5h sur 5 heures')).toBe(true)
  await ui.unmount()
  await $.command.run({ command: 'hud', args: 'courbe off' } as never)
  ui = await mountOn($, 'terminal')
  expect(await ui.find({ type: 'Text', text: /^ [ ▁▂▃▄▅▆▇█]{8}$/ })).toBeUndefined()
  await ui.unmount()
})

test('the context pill marks where it compacts', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', ($, e) =>
    ({
      value: (e as { breakdown?: string }).breakdown
        ? { ...USAGE, context: { ...USAGE.context, breakdown: { categories: [], rawMaxTokens: 200_000, isAutoCompactEnabled: true, autoCompactThreshold: 160_000 } } }
        : USAGE,
    }) as never,
  )
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)
  const ui = await mountOn($, 'desktop')
  const svgs = (await ui.findAll({ type: 'Svg' })) as Array<{ props: Record<string, unknown> }>
  const pill = svgs.find(svg => String(svg.props.alt).startsWith('Contexte'))!
  expect(String(pill.props.source)).toContain('fill="#d4a72c"')
  await ui.unmount()
})

const inHours = (hours: number) => new Date(NOW + hours * 3_600_000).toISOString()

test('the forecast: ⚠ when a limit will reach 100 % before it starts over, one toast, and the detail', async ($, on) => {
  const clock = await quietBand($, on)
  const toasts: string[] = []
  const seen = noticeLog($)
  on('ui.toast', ($, e) => {
    toasts.push(String((e as { text?: string }).text ?? ''))
    return { value: undefined } as never
  })
  let five = 20
  on('session.usage', () => ({
    value: {
      ...USAGE,
      rateLimits: [
        { kind: 'five_hour', percentUsed: five, resetsAt: inHours(3) },
        { kind: 'seven_day', percentUsed: 6, resetsAt: inHours(150) },
      ],
    },
  }) as never)
  const measure = async (ms = 1_000) => {
    await clock.advance(ms)
    await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
    await clock.advance(1_000)
  }
  await measure()

  // 20 % in the 2 h gone: 50 % at the reset, it holds. The label opens the detail.
  let ui = await mountOn($, 'desktop')
  expect(await ui.find({ type: 'Text', text: /⚠/ })).toBeUndefined()
  await ui.press({ key: 'limit-five-hour' })
  expect((await ui.find({ type: 'Button', key: 'limit-five-hour' }))?.props.label).toBe('5h ▾')
  expect(await ui.find({ type: 'Text', text: /50 % à la remise à zéro : ça tient/ })).toBeDefined()
  await ui.unmount()

  // 60 % in 2 h: 100 % in 1h20, before the reset in 3 h.
  five = 60
  await measure()
  expect((await seen()).filter(text => /5h : au rythme actuel, 100 % dans 1h(19|20), avant la remise à zéro/.test(text)).length).toBe(1)
  for (const surface of ['terminal', 'desktop'] as const) {
    ui = await mountOn($, surface)
    expect(await ui.find({ type: 'Text', text: /^ ?⚠ 1h(19|20)$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /au rythme actuel, 100 % dans 1h(19|20), avant la remise à zéro/ })).toBeDefined()
    await ui.unmount()
  }
  await measure()
  expect((await seen()).filter(text => /100 % dans/.test(text)).length).toBe(1)

  // From 80 % the share itself turns orange, as the frame does.
  five = 85
  await measure()
  ui = await mountOn($, 'desktop')
  expect((await ui.find({ type: 'Text', text: /^85%$/ }))?.props.color).toBe('#ff8700')
  await ui.unmount()
  await $.command.run({ command: 'hud', args: 'prévision off' } as never)
  ui = await mountOn($, 'desktop')
  expect(await ui.find({ type: 'Text', text: /^⚠/ })).toBeUndefined()
  await ui.unmount()
})

test('a running item shows its time; long work that ends raises a toast', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: USAGE }) as never)
  const toasts: string[] = []
  const seen = noticeLog($)
  on('ui.toast', ($, e) => {
    toasts.push(String((e as { text?: string }).text ?? ''))
    return { value: undefined } as never
  })
  on('tool.call', async ($, e) => {
    const input = e as { tool: string; run_in_background?: boolean }
    if (input.tool === 'Bash' && input.run_in_background) {
      return { result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b1' }, text: 'ok' } as never
    }
    return { result: {}, text: 'ok' } as never
  })
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(5_000)
  await $.tool.call({ tool: 'Bash', command: 'npm test', description: 'Lancer les tests', run_in_background: true } as never)
  const measure = async (ms: number) => {
    await clock.advance(ms)
    await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
    await clock.advance(1)
  }
  await measure(5 * 60_000)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await mountOn($, surface)
    // Right of its ■, each second.
    expect(await ui.find({ type: 'Text', text: /^ [45]m$/ })).toBeDefined()
    await ui.unmount()
  }
  expect((await seen()).some(text => /Terminé/.test(text))).toBe(false)
  await $.tool.call({ tool: 'TaskStop', task_id: 'b1' } as never)
  await measure(5_000)
  expect((await seen()).filter(text => /^Terminé : Lancer les tests \(5m\)$/.test(text)).length).toBe(1)
  await measure(10_000)
  expect((await seen()).filter(text => /Terminé/.test(text)).length).toBe(1)
})

test('the ⚙ panel ends with Par défaut and a test of the notifications', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: USAGE }) as never)
  const toasts: string[] = []
  const seen = noticeLog($)
  on('ui.toast', ($, e) => {
    toasts.push(String((e as { text?: string }).text ?? ''))
    return { value: undefined } as never
  })
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)
  await $.command.run({ command: 'hud', args: 'rythme off' } as never)
  const ui = await mountOn($, 'desktop')
  await ui.press({ key: 'gear' })
  await ui.press({ key: 'test-notifications' })
  await clock.advance(6_000)
  const tests = (await seen()).filter(text => /\(test\)/.test(text))
  expect(tests.length).toBe(3)
  expect(tests[1]).toMatch(/au rythme actuel, 100 % dans/)
  expect(tests[2]).toMatch(/Terminé/)
  // The band draws them itself, with no name before them: a card each.
  expect(toasts.length).toBe(0)
  const cards = async () =>
    (await ui.findAll({ type: 'Svg' })).filter(found => /^\(test\)/.test(String((found as { props: { alt?: string } }).props.alt)))
  expect((await cards()).length).toBe(3)
  const terminal = await mountOn($, 'terminal')
  expect(await terminal.find({ type: 'Text', text: /^\(test\) Terminé : Lancer les tests \(12m\)$/ })).toBeDefined()
  await terminal.unmount()
  // 20 s after it came, a notification is gone.
  await clock.advance(20_000)
  expect((await cards()).length).toBe(0)
  await ui.press({ key: 'reset-options' })
  await ui.unmount()
  expect((await $.command.run({ command: 'hud', args: 'list' } as never)).text).toMatch(/· Rythme ·/)
})

base('by default: Rythme, Courbe and the Session row are off, the theme colors on', { options: { language: 'fr' } } as never, async ($, on) => {
  await quietBand($, on)
  const list = (await $.command.run({ command: 'hud', args: 'list' } as never)).text
  expect(list).toMatch(/· Rythme/)
  expect(list).toMatch(/· Courbe/)
  expect(list).toMatch(/Session : · Coût · · Jour \(sans effet\) · · Modèle · · Chrono/)
  expect(list).toMatch(/✓ Couleurs du thème/)
  expect(list).toMatch(/✓ Prévision/)
  expect(list).toMatch(/✓ Fin des travaux/)
  expect(list).toMatch(/✓ Son d’attente/)
})

test('a sonar rings when Claude waits for you, once for two asks together, never for a plain call', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: USAGE }) as never)
  const played: string[] = []
  on('audio.play', ($, e) => {
    played.push(String((e as { clip: { asset?: string } }).clip.asset))
    return { value: undefined } as never
  })
  // On Windows the sonar goes to Windows' own player instead.
  on('process.run', ($, e) => {
    const argv = (e as { argv: readonly string[] }).argv
    if (argv.some(arg => arg.includes('attente.wav'))) played.push('sounds/attente.wav')
    return { value: { exitCode: 0, stdout: '', stderr: '' } } as never
  })
  on('classic.PermissionRequest', () => ({}) as never)
  // A question waits until it is answered; any other call returns at once.
  let answer = () => {}
  const waiting = () => new Promise<void>(resolve => (answer = resolve))
  on('classic.Elicitation', async () => (await waiting(), {}) as never)
  on('tool.call', async ($, e) => {
    if (/^(AskUserQuestion|ExitPlanMode)$/.test(e.tool as string)) await waiting()
    return { result: {}, text: 'ok' } as never
  })
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await clock.advance(1_000)

  await $.tool.call({ tool: 'Bash', command: 'ls', description: 'Lister' } as never)
  await clock.advance(5_000)
  expect(played.length).toBe(0)

  // A plan to approve is also a permission: one ring for both.
  const plan = $.tool.call({ tool: 'ExitPlanMode', plan: 'Plan' } as never)
  await clock.advance(10)
  await $.classic.PermissionRequest({ tool_name: 'ExitPlanMode', tool_input: {} } as never)
  await clock.advance(5_000)
  expect(played).toEqual(['sounds/attente.wav'])
  answer()
  await plan

  const question = $.tool.call({ tool: 'AskUserQuestion', questions: [] } as never)
  await clock.advance(5_000)
  answer()
  await question
  const details = $.classic.Elicitation({ mcp_server_name: 'x', message: 'Clé ?' } as never)
  await clock.advance(5_000)
  answer()
  await details
  expect(played.length).toBe(3)

  // Answered before the ping: no sound.
  const quick = $.tool.call({ tool: 'AskUserQuestion', questions: [] } as never)
  await clock.advance(1_000)
  answer()
  await quick
  await clock.advance(5_000)
  expect(played.length).toBe(3)

  await $.command.run({ command: 'hud', args: 'son off' } as never)
  await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: { command: 'rm x' } } as never)
  await clock.advance(5_000)
  expect(played.length).toBe(3)
})

const limitsAt = (five: number) => ({ ...USAGE, rateLimits: [{ kind: 'five_hour', percentUsed: five, resetsAt: new Date(NOW + 3 * 3_600_000).toISOString() }] })
const measure = ($: Parameters<TestBody>[0]) => $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
const bandTexts = async ($: Parameters<TestBody>[0]) => {
  const ui = await mountOn($, 'terminal')
  const texts = (await ui.findAll({ type: 'Text' })).map(found => String((found as { text?: string }).text))
  await ui.unmount()
  return texts
}

test('a permission a hook answers leaves no line and no sonar; another loop’s call leaves the line', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: USAGE }) as never)
  let played = 0
  on('audio.play', () => (played++, { value: undefined }) as never)
  on('process.run', () => (played++, { value: { exitCode: 0, stdout: '', stderr: '' } }) as never)
  let decided = true
  on('classic.PermissionRequest', () => (decided ? { decision: { behavior: 'allow' } } : {}) as never)
  on('tool.call', () => ({ result: {}, text: 'ok' }) as never)
  await measure($)
  await clock.advance(1_000)
  const line = async () => (await bandTexts($)).some(text => /Permission demandée/.test(text))

  await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: {} } as never)
  expect(await line()).toBe(false)
  await clock.advance(5_000)
  expect(played).toBe(0)

  decided = false
  await $.classic.PermissionRequest({ tool_name: 'Bash', tool_input: {} } as never)
  await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'a9' } as never)
  await clock.advance(100)
  expect(await line()).toBe(true)
  await $.tool.call({ tool: 'Bash', command: 'ls' } as never)
  await clock.advance(100)
  expect(await line()).toBe(false)
})

test('a long foreground command raises no end notice', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: USAGE }) as never)
  let finish = () => {}
  on('tool.call', async () => {
    await new Promise<void>(resolve => (finish = resolve))
    return { result: {}, text: 'ok' } as never
  })
  await measure($)
  await clock.advance(5_000)
  const call = $.tool.call({ tool: 'Bash', command: 'ls', description: 'Lister' } as never)
  await clock.advance(120_000)
  finish()
  await call
  await measure($)
  await clock.advance(1_000)
  expect((await bandTexts($)).filter(text => /^Terminé/.test(text))).toEqual([])
})

test('the forecast is announced once per window; at 100 % nothing is forecast', async ($, on) => {
  const clock = await quietBand($, on)
  let five = 38
  on('session.usage', () => ({ value: limitsAt(five) }) as never)
  await measure($)
  await clock.advance(1_000)
  let said = 0
  for (five of [41, 41, 45, 45, 49]) {
    await measure($)
    await clock.advance(1_000)
    said += (await bandTexts($)).filter(text => /au rythme actuel/.test(text)).length
    await clock.advance(5 * 60_000)
  }
  expect(said).toBe(1)
  five = 100
  await measure($)
  await clock.advance(1_000)
  const ui = await mountOn($, 'terminal')
  await ui.press({ key: 'limit-five-hour' })
  await ui.unmount()
  expect((await bandTexts($)).filter(text => /au rythme actuel/.test(text))).toEqual([])
})

test('a persistent monitor never shows as work under way, even once a turn ends', async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('tool.call', () => ({ result: { taskId: 'm1', persistent: true }, text: 'ok' }) as never)
  on('classic.Stop', () => ({}) as never)
  await measure($)
  await clock.advance(1_000)
  await $.tool.call({ tool: 'Monitor', description: 'Journaux', command: 'tail', persistent: true } as never)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [{ id: 'm1', type: 'monitor', status: 'running', description: 'Journaux' }] } as never)
  expect((await bandTexts($)).filter(text => /Journaux|en cours/.test(text))).toEqual([])
})

test('a subagent resumed after its end starts its time over, and its second end is announced', async ($, on) => {
  const agent = { id: 'a1', description: 'Explorer', type: 'x', status: 'running' }
  const clock = await quietBand($, on, [agent, { id: 'a2', description: 'Autre', type: 'x', status: 'running' }])
  on('session.usage', () => ({ value: USAGE }) as never)
  const pass = async (ms: number) => {
    await clock.advance(ms)
    await measure($)
    await clock.advance(1_000)
  }
  const ends = async () => (await bandTexts($)).filter(text => /^Terminé : Explorer/.test(text))
  await pass(0)
  await pass(120_000)
  agent.status = 'completed'
  await pass(35_000)
  await pass(1_000)
  expect((await ends()).length).toBe(1)
  await pass(20 * 60_000)
  agent.status = 'running'
  await pass(35_000)
  await pass(90_000)
  agent.status = 'completed'
  await pass(5_000)
  await pass(1_000)
  expect(await ends()).toEqual(['Terminé : Explorer (1m)'])
})

test('with Chrono and Tâches off, a running turn or job does not redraw the band each second', { options: { showTurn: false, showProgress: false } } as never, async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('turn.start', () => ({ turnId: 't' }) as never)
  on('session.start', ($, e) => ({ cwd: (e as { cwd: string }).cwd }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('session.model', () => ({ value: 'claude-opus-5-5' }) as never)
  on('tool.call', () => ({ result: { backgroundTaskId: 'b1' }, text: 'ok' }) as never)
  let renders = 0
  on('ui.render', ($, e, next) => {
    renders++
    return next(e)
  })
  await $.session.start({ cwd: '/x' } as never)
  await clock.advance(1_000)
  const ui = await mountOn($, 'desktop')
  await $.turn.start({ turnId: 't', prompt: '' } as never)
  await $.tool.call({ tool: 'Bash', command: 'x', run_in_background: true } as never)
  await clock.advance(1_000)
  renders = 0
  await clock.advance(60_000)
  expect(renders).toBeLessThan(10)
  await ui.unmount()
})

test('a session begun yesterday shows what it cost today', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  let usd = 10
  let daily: unknown
  on('store.get', ($, e) => ({ value: (e as { key: string }).key === 'daily' ? daily : undefined }) as never)
  on('store.set', ($, e) => {
    const { key, value } = e as unknown as { key: string; value: unknown }
    if (key === 'daily') daily = value
    return { value: undefined } as never
  })
  on('config.list', () => ({ value: [] }) as never)
  on('fs.write', () => undefined as never)
  on('session.measure', () => ({ changed: [] }) as never)
  on('agent.list', () => ({ value: [] }) as never)
  on('session.id', () => ({ value: 'A' }) as never)
  on('session.usage', () => ({ value: { ...USAGE, startedAt: NOW - 40 * 3_600_000, cost: { usd } } }) as never)
  await measure($)
  await clock.advance(1_000)
  usd = 11
  await measure($)
  await clock.advance(1_000)
  expect((await bandTexts($)).join('|')).toMatch(/jour \$1\.00/)
})

test('a /config change also drops the ⚙ choice kept in the store', async ($, on) => {
  mock.clock(on, { now: NOW })
  const store: Record<string, unknown> = { overrides: { showBars: false, showWeek: false } }
  on('store.get', ($, e) => ({ value: store[(e as { key: string }).key] }) as never)
  on('store.set', ($, e) => {
    const { key, value } = e as unknown as { key: string; value: unknown }
    store[key] = value
    return { value: undefined } as never
  })
  on('config.set', ($, e) => ({ value: (e as { value: unknown }).value }) as never)
  await $.config.set({ key: 'better-hud.showBars', value: true, provider: { plugin: 'better-hud', tier: 'user' } } as never)
  expect(store.overrides).toEqual({ showWeek: false })
})

// ── In English ──

const ENGLISH = { options: { language: 'en', showSession: true } } as never
const hud = async ($: Parameters<TestBody>[0], args: string) =>
  String((await $.command.run({ command: 'hud', args } as never)).text)

/** Words only the French band says. */
const FRENCH = /[àâçéèêëîïôùû]|\b(Semaine|Limites|Barres|Plafond|dans|jour|libre|masqué|affiché|réglage)\b/i

base('in English, the band, its panel and /hud hold no French', ENGLISH, async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: { ...USAGE, rateLimits: [
    { kind: 'five_hour', percentUsed: 40, resetsAt: new Date(NOW + 3 * 3_600_000).toISOString() },
    { kind: 'seven_day', percentUsed: 6, resetsAt: new Date(NOW + 5 * 24 * 3_600_000).toISOString() },
  ] } }) as never)
  await measure($)
  await clock.advance(1_000)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await mountOn($, surface)
    await ui.press({ key: 'gear' })
    const labels = (await ui.findAll({ type: 'Button' })).map(found => String(found.props.label))
    const texts = (await ui.findAll({ type: 'Text' })).map(found => String((found as { text?: string }).text))
    expect([...labels, ...texts].filter(text => FRENCH.test(text))).toEqual([])
    expect(labels.some(label => /Week/.test(label))).toBe(true)
    expect(labels).toContain('Test notifications')
    expect(texts).toContain('General')
    expect(texts.some(text => /4d/.test(text))).toBe(true)
    await ui.press({ key: 'gear' })
    await ui.unmount()
  }
  expect(await hud($, 'list')).toMatch(/^Limits: ✓ 5h · ✓ Week · ✓ Spend cap · ✓ Alerts\nDetails: /)
  for (const args of ['list', 'nothing', 'timer off', 'off', 'on', 'style neon']) {
    expect(FRENCH.test(await hud($, args))).toBe(false)
  }
})

base('in English, a limit past 80% and the test notifications read in English', ENGLISH, async ($, on) => {
  const clock = await quietBand($, on)
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '' } }) as never)
  on('audio.play', () => ({ value: undefined }) as never)
  const log = noticeLog($)
  let five = 70
  on('session.usage', () => ({ value: limitsAt(five) }) as never)
  await measure($)
  await clock.advance(1_000)
  await log()
  five = 85
  await measure($)
  await clock.advance(1_000)
  const texts = await log()
  expect(texts.some(text => /^5h: 85% used, resets in \dh$/.test(text))).toBe(true)

  const ui = await mountOn($, 'terminal')
  await ui.press({ key: 'gear' })
  await ui.press({ key: 'test-notifications' })
  await ui.unmount()
  await clock.advance(6_000)
  const all = await log()
  expect(all).toContain('(test) Week: at this pace, 100% in 2d, before the reset (in 3d)')
  expect(all).toContain('(test) Done: Run the tests (12m)')
  expect(all.filter(text => FRENCH.test(text))).toEqual([])
})

base('the language changes at once, by /hud or the panel, and names in both languages still work', ENGLISH, async ($, on) => {
  const clock = await quietBand($, on)
  on('session.usage', () => ({ value: USAGE }) as never)
  await measure($)
  await clock.advance(1_000)
  expect(await hud($, 'semaine off')).toBe('Week: hidden')
  expect(await hud($, 'language fr')).toBe('Langue : Français')
  expect(await hud($, 'week on')).toBe('Semaine : affiché')
  expect(await hud($, 'langue xx')).toMatch(/^Langue inconnue/)
  expect(await hud($, 'langue en')).toBe('Language: English')
  const ui = await mountOn($, 'desktop')
  await ui.press({ key: 'gear' })
  expect((await ui.find({ type: 'Button', key: 'language' }))?.props.label).toBe('Language: English ▾')
  await ui.press({ key: 'language' })
  expect((await ui.find({ type: 'Button', key: 'language' }))?.props.label).toBe('Langue : Français ▾')
  await ui.press({ key: 'gear' })
  await ui.unmount()
})
