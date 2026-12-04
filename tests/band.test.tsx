import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

const NOW = Date.parse('2026-10-05T01:00:00Z')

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
    expect(await ui.find({ type: 'Text', text: /^S ?$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Week/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^5h/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /\$1\.23/ })).toBeDefined()
    if (surface === 'terminal') expect(await ui.find({ type: 'Text', text: /78k\/200k/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^7%$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^ ?2h$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /\+3\.\d%/ })).toBeDefined()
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
  expect(await ui.find({ type: 'Text', text: /^5H$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^Week$/ })).toBeUndefined()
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
    const bars = await ui.findAll({ type: 'Text', text: /^[█░]+ ?$/ })
    return ((bars[0] as { text?: string } | undefined)?.text ?? '').trim().length
  }
  const rowLength = async () => {
    const chips = await ui.findAll({ type: 'Text', text: /^(S|5h|Week) / })
    return chips.reduce((sum, chip) => sum + ((chip as { text?: string }).text ?? '').length, 0) + chips.length * 3 + 2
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
  expect(await ui.find({ type: 'Text', text: /^Week$/ })).toBeDefined()
  await ui.press({ key: 'gear' })
  await ui.press({ key: 'toggle-showWeek' })
  expect(await ui.find({ type: 'Text', text: /^Week$/ })).toBeUndefined()
  expect(stored).toEqual([expect.objectContaining({ key: 'overrides', value: { showWeek: false } })])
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

test('labels show in full by default', async ($, on) => {
  await planBand($, on)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'better-hud', surface, component: 'AbovePrompt', props: { hasSurvey: false, isWorking: true, maxRows: 10 } } as never)
    expect(await ui.find({ type: 'Text', text: new RegExp(`· ${LONG}$`) })).toBeDefined()
    await ui.unmount()
  }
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

const colorOf = (node: unknown) => {
  const value = node as Record<string, unknown>
  return value.color ?? (value.props as Record<string, unknown> | undefined)?.color
}

test('the Chargés line fades out over its last steps', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  on('fs.write', () => undefined as never)
  on('session.usage', () => ({ value: USAGE }) as never)
  on('session.measure', () => ({ changed: [] }) as never)
  on('tool.call', () => ({ result: {}, text: 'ok' }) as never)
  await $.session.measure({ context: USAGE.context, rateLimits: [] } as never)
  await $.tool.call({ tool: 'mcp__beeper__search', query: 'x' } as never)
  const mount = () => $.ui.mount({ plugin: 'better-hud', surface: 'terminal', component: 'AbovePrompt', props: { hasSurvey: false, isWorking: true, maxRows: 10 } } as never)

  await clock.advance(14_300)
  let ui = await mount()
  expect(colorOf(await ui.find({ type: 'Text', text: /^beeper$/ }))).toBe('inactive')
  await ui.unmount()
  await clock.advance(400)
  ui = await mount()
  expect(colorOf(await ui.find({ type: 'Text', text: /^beeper$/ }))).toBe('subtle')
  await ui.unmount()
  await clock.advance(400)
  ui = await mount()
  expect(await ui.find({ type: 'Text', text: /^beeper$/ })).toBeUndefined()
  await ui.unmount()
})

test('a finished task list fades out when a new request comes', async ($, on) => {
  const clock = await planBand($, on)
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'ok' } as never)
  await $.prompt.submit({ text: 'suite' } as never)
  const mount = () => $.ui.mount({ plugin: 'better-hud', surface: 'desktop', component: 'AbovePrompt', props: { hasSurvey: false, isWorking: true, maxRows: 10 } } as never)
  let ui = await mount()
  expect(colorOf(await ui.find({ type: 'Text', text: /^100%$/ }))).toBe('inactive')
  await ui.unmount()
  await clock.advance(400)
  ui = await mount()
  expect(colorOf(await ui.find({ type: 'Text', text: /^100%$/ }))).toBe('subtle')
  await ui.unmount()
  await clock.advance(400)
  ui = await mount()
  expect(await ui.find({ type: 'Text', text: /^Tâches$/ })).toBeUndefined()
  await ui.unmount()
})
