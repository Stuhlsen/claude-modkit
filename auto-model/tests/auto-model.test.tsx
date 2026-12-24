import { expect, mock, test } from 'claude-code/testing'

import { finding, report, takenBack } from '../hooks/report'
import { masked, type Entry } from '../hooks/log'
import { effortFrom, ownWords, canSwitchEffort, parse, listPrice, modelFrom, nextModel, type Verdict } from '../hooks/logic'
import { chatsOf, fromEntries, pickFor } from '../hooks/view'
import { textsFor } from '../hooks/texts'

const verdict = (x: Partial<Verdict> = {}): Verdict => ({ model: 'sonnet', effort: 'medium', isClear: true, isRedo: false, sure: 0.9, reason: 'x', ...x })
const answer = (model: string, effort: string, rest: object = {}) => JSON.stringify({ model, effort, clear: true, redo: false, sure: 0.9, reason: 'test reason', ...rest })
const USAGE = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

/** The engine beneath the mod: what the judge answers, what the app is set to, what each request went out as. */
function world(on: any, start: { answer?: string | null; model?: string; history?: any[]; store?: Record<string, unknown> } = {}) {
  const w = { answer: start.answer === undefined ? answer('sonnet', 'low') : start.answer, model: start.model ?? 'claude-opus-5-6', history: start.history ?? [], agents: [] as any[], questions: [] as any[], steps: [] as any[], spawns: [] as any[], toasts: [] as string[], hasIds: false, reply: '', skipsCompaction: false, usage: null as any }
  const clock = mock.clock(on, { now: 1000 })
  mock.store(on, start.store ?? {})
  on('command.register', () => ({ value: { command: 'auto-model' } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.model', () => ({ value: w.model }))
  on('session.id', () => ({ value: 's1' }))
  on('session.messages', (_: any, e: any) => { w.hasIds ||= e?.last !== undefined; return { value: w.history } })
  on('agent.list', () => ({ value: w.agents }))
  on('ui.toast', (_: any, e: any) => { w.toasts.push(e.text ?? String(e)); return { value: undefined } })
  on('model.complete', (_: any, e: any) => {
    w.questions.push(e)
    return { value: w.answer === null ? { isAnswered: false, reason: 'aborted', usage: USAGE } : { isAnswered: true, text: w.answer, usage: USAGE } }
  })
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('session.compact', (_: any, e: any) => (w.skipsCompaction ? { skip: 'no' } : { messages: e.messages }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer ?? '' }))
  on('agent.spawn', (_: any, e: any) => { w.spawns.push(e); return { model: e.model ?? e.parentModel, agentId: 'a1' } })
  on('turn.step', async function* (_: any, e: any) {
    w.steps.push(e)
    yield { kind: 'stop', stopReason: 'end_turn', usage: null }
    return { turnId: e.turnId, index: e.index, answer: w.reply, toolUses: [], stopReason: 'end_turn', usage: w.usage }
  })
  return Object.assign(w, { clock })
}
const start = ($: any) => $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
const send = ($: any, text: string, rest: object = {}) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' }, ...rest })
async function step($: any, rest: object = {}) {
  const s = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-6', effort: 'high', messageCount: 1, ...rest })
  for await (const _ of s) void _
}
const last = (w: any) => w.steps.at(-1)

test('logic: limits, unsureness and upper bound', () => {
  expect(effortFrom(verdict({ effort: 'max' }), 'low', 'xhigh')).toBe('xhigh')
  expect(effortFrom(verdict({ effort: 'low', sure: 0.4 }), 'low', 'xhigh')).toBe('medium')
  expect(effortFrom(verdict({ effort: 'high', sure: 0.4 }), 'low', 'xhigh')).toBe('high')
  expect(modelFrom(verdict({ model: 'fable' }), 'opus', 'sonnet')).toBe('opus')
  expect(modelFrom(verdict({ model: 'haiku' }), 'opus', 'sonnet')).toBe('sonnet')
  expect(modelFrom(verdict({ model: 'haiku', sure: 0.5 }), 'opus', 'sonnet')).toBe('opus')
  expect(modelFrom(verdict({ model: 'haiku' }), 'haiku', 'sonnet')).toBe('haiku')
})

test('logic: effort changes only where the cache survives', () => {
  for (const id of ['claude-opus-5-6', 'claude-opus-5-5', 'claude-sonnet-5-6[1m]', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-opus-6', 'sonnet', 'opus[1m]']) expect(canSwitchEffort(id)).toBe(true)
  for (const id of ['claude-opus-4-8', 'claude-opus-5', 'claude-sonnet-5', 'claude-fable-5', 'claude-haiku-4-5-20251001', 'gpt-x']) expect(canSwitchEffort(id)).toBe(false)
})

test('logic: reads answers, strips app blocks, prices', () => {
  expect(parse('```json\n' + answer('opus', 'high') + '\n```')?.model).toBe('opus')
  expect(parse('{"model":"gpt","effort":"high"}')).toBe(null)
  expect(parse('broken')).toBe(null)
  expect(ownWords('<system-reminder>much text</system-reminder>\nHello')).toBe('Hello')
  expect(listPrice({ model: 'claude-opus-5-6', input_tokens: 0, output_tokens: 1_000_000 })).toBe(20)
})

test('the first prompt sets model and effort, later ones only the effort', async ($, on) => {
  const w = world(on)
  await start($)
  await send($, 'Write tests for date.ts')
  await step($)
  expect(last(w).model).toBe('sonnet')
  expect(last(w).effort).toBe('low')
  w.answer = answer('haiku', 'medium')
  await send($, 'and now the docs')
  await step($, { turnId: 't2' })
  expect(last(w).model).toBe('sonnet')
  expect(last(w).effort).toBe('medium')
})

test('a harder task later, but unsure: only a suggestion, the switch on command', async ($, on) => {
  const w = world(on)
  await start($)
  await send($, 'Write tests')
  w.answer = answer('opus', 'high', { sure: 0.6 })
  await send($, 'Find the sporadic data loss')
  await step($)
  expect(last(w).model).toBe('sonnet')
  await ($ as any).command.run({ command: 'auto-model', args: 'switch' })
  await step($)
  expect(last(w).model).toBe('claude-opus-5-6')
})

test('a greeting settles no model', async ($, on) => {
  const w = world(on, { answer: answer('haiku', 'low', { clear: false }) })
  await start($)
  await send($, 'hi')
  await step($)
  expect(last(w).model).toBe('claude-opus-5-6')
  w.answer = answer('sonnet', 'medium')
  w.history = [{ role: 'user', text: 'hi', toolUses: [] }, { role: 'assistant', text: 'Hello!', toolUses: [] }]
  await send($, 'Write tests')
  await step($, { turnId: 't2' })
  expect(last(w).model).toBe('sonnet')
})

test('a resumed chat keeps the app model', async ($, on) => {
  const w = world(on, { history: [{ role: 'user', text: 'old', toolUses: [] }, { role: 'assistant', text: 'Reply', toolUses: [] }] })
  await start($)
  await send($, 'Write tests')
  await step($)
  expect(last(w).model).toBe('claude-opus-5-6')
  expect(last(w).effort).toBe('low')
})

test('a pick in the app wins: model and effort', async ($, on) => {
  const w = world(on)
  await start($)
  await send($, 'Write tests')
  await step($)
  await step($, { turnId: 't2', effort: 'max' })
  expect(last(w).effort).toBe('max')
  w.model = 'claude-fable-5-2'
  await send($, 'go on')
  await step($, { turnId: 't3', model: 'claude-fable-5-2', effort: 'max' })
  expect(last(w).model).toBe('claude-fable-5-2')
  await ($ as any).command.run({ command: 'auto-model', args: 'on' })
  await step($, { turnId: 't4', model: 'claude-fable-5-2', effort: 'max' })
  expect(last(w).effort).toBe('low')
})

test('without a judgement the app settings hold', async ($, on) => {
  const w = world(on)
  await start($)
  await send($, 'Write tests')
  w.answer = null
  await send($, 'one more thing')
  await step($)
  expect(last(w).effort).toBe('high')
})

test('a background notice inherits no low effort', async ($, on) => {
  const w = world(on)
  await start($)
  await send($, 'thanks')
  await $.prompt.submit({ text: 'finished', wait: false, origin: { kind: 'task-notification' } })
  await step($)
  expect(last(w).effort).toBe('high')
  expect(w.questions.length).toBe(1)
})

test('a message typed mid-turn only raises the effort', async ($, on) => {
  const w = world(on, { answer: answer('opus', 'high') })
  await start($)
  await send($, 'hard')
  w.answer = answer('haiku', 'low')
  await send($, 'oh, thanks', { turnId: 't1' })
  await step($, { index: 1 })
  expect(last(w).effort).toBe('high')
})

test('off stays off, after a restart too', async ($, on) => {
  const w = world(on, { store: { isOn: false } })
  await start($)
  await send($, 'Write tests')
  await step($)
  expect(w.questions.length).toBe(0)
  expect(last(w).model).toBe('claude-opus-5-6')
  expect(last(w).effort).toBe('high')
})

const START = { tool_use_id: 'u1', prompt: 'List all files', description: 'List files', subagentType: 'general-purpose', provider: { plugin: 'engine', tier: 'core' }, parentModel: 'claude-opus-5-6', background: true, fork: false }

test('a subagent gets its own model and effort', async ($, on) => {
  const w = world(on, { answer: answer('haiku', 'low') })
  await start($)
  await ($ as any).agent.spawn(START)
  expect(w.spawns[0].model).toBe('haiku')
  w.agents = [{ id: 'a1', description: 'List files' }]
  await step($, { agentId: 'a1', model: 'claude-haiku-5-5' })
  expect(last(w).effort).toBe('low')
  expect(last(w).model).toBe('claude-haiku-5-5')
})

test('subagent: a named model, an own effort and forks stay untouched', async ($, on) => {
  const w = world(on, { answer: answer('haiku', 'low') })
  await start($)
  await ($ as any).agent.spawn({ ...START, model: 'opus' })
  expect(w.spawns[0].model).toBe('opus')
  w.agents = [{ id: 'a1', description: 'List files', effort: 'xhigh' }]
  await step($, { agentId: 'a1', effort: 'xhigh' })
  expect(last(w).effort).toBe('xhigh')
  const before = w.questions.length
  await ($ as any).agent.spawn({ ...START, fork: true })
  expect(w.questions.length).toBe(before)
})

test('the footer shows the pick', async ($, on) => {
  world(on)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await start($)
  await send($, 'Write tests')
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ plugin: 'auto-model', component: 'SessionMode', surface, props: { modes: [] } } as any)
    expect((await ui.find({ key: 'toggle' } as any) as any)?.props?.label ?? (await ui.find({ key: 'toggle' } as any))?.text).toMatch(/Sonnet · Low/)
    await ui.unmount()
  }
})

const command = async ($: any, args: string) => (await $.command.run({ command: 'auto-model', args })).text as string
const end = ($: any, rest: object = {}) => $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer', turnId: 't1', ...rest })
const SPENT = { model: 'claude-sonnet-5-6', input_tokens: 1_000_000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

test('log: credentials are masked', () => {
  expect(masked('take example-abcdefghijklmnop0123456789 please')).toBe('take [masked] please')
  expect(masked('password: Hunter123 and go')).toBe('password: [masked] and go')
  expect(masked('Write tests for date.ts')).toBe('Write tests for date.ts')
})

test('log: own rating with a note, use and comparison', async ($, on) => {
  world(on)
  await start($)
  expect(await command($, 'zu-schwach')).toMatch(/no pick/)
  await send($, 'Write tests')
  await step($)
  await end($, { usage: SPENT })
  expect(await command($, 'too-weak missed a bug')).toMatch(/Sonnet · Low was too weak/)
  const a = await command($, 'report')
  expect(a).toMatch(/Wrong picks for messages: 1/)
  expect(a).toMatch(/missed a bug/)
  expect(a).toMatch(/\$4\.00 instead of \$2\.00/)
})

test('log: a repeat and an interrupt land on the right pick', async ($, on) => {
  const w = world(on)
  await start($)
  await send($, 'first task')
  await end($)
  w.answer = answer('sonnet', 'high', { redo: true })
  await send($, 'that is wrong')
  await end($, { isAborted: true, reason: 'aborted' })
  const p = (await command($, 'log')).split('\n')
  expect(p[0]).toMatch(/first task.*asked again/)
  expect(p[1]).toMatch(/that is wrong.*interrupted/)
  expect(p[1]).not.toMatch(/asked again/)
})

test('log: a switch in the app is noted with its direction', async ($, on) => {
  const w = world(on)
  await start($)
  await send($, 'first task')
  await step($)
  await send($, 'second task')
  await step($, { turnId: 't2', effort: 'max' })
  w.model = 'claude-fable-5-2'
  await send($, 'third task')
  const p = (await command($, 'log')).split('\n')
  expect(p[0]).not.toMatch(/\[/)
  expect(p[1]).toMatch(/effort raised, larger model picked/)
})

test('log: an outage is counted, but is no wrong pick', async ($, on) => {
  world(on, { answer: null })
  await start($)
  await send($, 'Write tests')
  expect(await command($, 'report')).toMatch(/No answer from Haiku: 1 \(100 %\)/)
  expect(await command($, 'too-strong')).toMatch(/no pick/)
})

test('log: use of subagents, even if the end is told before the start', async ($, on) => {
  world(on, { answer: answer('haiku', 'low') })
  await start($)
  await end($, { agentId: 'a1', usage: SPENT })
  await ($ as any).agent.spawn(START)
  await end($, { agentId: 'a1', usage: SPENT })
  expect(await command($, 'report')).toMatch(/subagents \$4\.00/)
})

test('log: entries older than 90 days are dropped', async ($, on) => {
  world(on, { store: { 'day:1969-01-01': [{ id: '0-x', time: 0, chat: '', kind: 'chat', text: 'ancient', model: 'Sonnet', effort: 'low', reason: 'r', sure: 0.9, ms: 5, rules: 1 }] } })
  await start($)
  expect(await command($, 'log')).toMatch(/No picks/)
})

test('German setting: texts, reasons and commands', async ($, on) => {
  const w = world(on)
  await start($)
  await send($, 'Write tests')
  expect(await command($, 'zu-schwach')).toMatch(/was too weak/)
  expect(w.questions[0].system).toMatch(/in English/)
  expect(textsFor('de').effort.low).toBe('Niedrig')
  expect(Object.keys(textsFor('de'))).toEqual(Object.keys(textsFor('en')))
})

test('report: a rating by hand wins, a pick that stands out is flagged', () => {
  const e = (x: Partial<Entry> = {}): Entry => ({ id: '1-a', time: 1000, chat: 's', kind: 'chat', text: 't', model: 'Sonnet', effort: 'low', reason: 'g', sure: 0.9, ms: 1, rules: 2, ...x })
  expect(finding(e({ rating: 'too-strong', marks: ['model-hoch'] }))).toBe('strong')
  expect(finding(e({ marks: ['redo'] }))).toBe('hint')
  expect(finding(e({ marks: ['suggestion-taken'] }))).toBe(null)
  const many = [...Array(8)].map(() => e())
  expect(report(textsFor('en'), [...many, e({ rating: 'too-weak' }), e({ rating: 'too-weak' })])).toMatch(/! Chat {2}Sonnet · Low: 10x, too weak 2/)
  expect(report(textsFor('en'), many)).not.toMatch(/! Chat/)
  expect(report(textsFor('en'), [])).toBe('No data yet.')
})

test('messages from the app are neither judged nor logged', async ($, on) => {
  const w = world(on)
  await start($)
  await send($, '<system-reminder>Note</system-reminder>\n<side-sessions-event>None of the sessions is working</side-sessions-event>')
  await step($)
  expect(w.questions.length).toBe(0)
  expect(last(w).effort).toBe('high')
  expect(await command($, 'log')).toMatch(/No picks/)
})

const ENTRY: Entry = { id: '1-a', time: 1, chat: 's1', kind: 'chat', text: 'Yes', model: 'Sonnet', effort: 'low', reason: 'r', sure: 0.9, ms: 5, rules: 3 }
/** The engine's own drawing beneath the mod's. */
const engine = (on: any) =>
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine row</Text>
  })
const row = ($: any, requestId: string, text: string, surface = 'desktop', kind = 'composer') =>
  $.ui.mount({ plugin: 'auto-model', component: 'UserMessage', requestId, surface, props: { text, origin: { kind }, isExpanded: false } } as any)
const textOf = async (ui: any, text: RegExp) => ((await ui.find({ type: 'Text', text } as any)) as any)?.text ?? null

test('marker: every message shows its pick, and the row itself stays', async ($, on) => {
  world(on)
  engine(on)
  await start($)
  await send($, 'Write tests')
  for (const surface of ['desktop', 'terminal', 'vscode', 'mobile']) {
    const ui = await row($, 'm1', 'Write tests', surface)
    expect(await textOf(ui, /engine row/)).toBe('engine row')
    expect(await textOf(ui, /Sonnet/)).toBe('Sonnet · Low')
    expect(await textOf(ui, /picked for this chat/)).toBe('picked for this chat')
    await ui.unmount()
  }
  for (const other of [await row($, 'm2', 'never judged'), await row($, 'm3', 'Write tests', 'desktop', 'task-notification')]) {
    expect(await textOf(other, /engine row/)).toBe('engine row')
    expect(await textOf(other, /Sonnet/)).toBe(null)
    await other.unmount()
  }
})

test('marker: the same words sent twice keep their own picks', async ($, on) => {
  const w = world(on)
  engine(on)
  await start($)
  await send($, 'Yes')
  w.history = [{ role: 'user', text: 'Yes', toolUses: [], uuid: 'u1' }]
  await step($)
  w.answer = answer('sonnet', 'high')
  await send($, 'Yes')
  w.history = [...w.history, { role: 'assistant', text: 'ok', toolUses: [], uuid: 'x' }, { role: 'user', text: 'Yes', toolUses: [], uuid: 'u2' }]
  await step($)
  // a version that names no row ids shows no marker here rather than a wrong one
  const a = await row($, 'u1', 'Yes')
  expect(await textOf(a, /Sonnet/)).toBe(w.hasIds ? 'Sonnet · Low' : null)
  if (!w.hasIds) return a.unmount()
  await a.unmount()
  const b = await row($, 'u2', 'Yes')
  expect(await textOf(b, /Sonnet/)).toBe('Sonnet · High')
  expect(await textOf(b, /effort raised/)).toBe('effort raised')
  await b.unmount()
})

test('marker: without a row id, two different picks for the same words show none', () => {
  const list = fromEntries([ENTRY, { ...ENTRY, id: '2-b', time: 2, effort: 'high' }])
  expect(pickFor(list, 'u9', 'Yes')).toBe(null)
  expect(pickFor(list.slice(0, 1), 'u9', 'Yes')?.effort).toBe('low')
  expect(pickFor(list, 'u9', 'No')).toBe(null)
})

test('marker: a subagent shows its own model on its call', async ($, on) => {
  const w = world(on)
  engine(on)
  await start($)
  w.answer = answer('haiku', 'low')
  await $.agent.spawn({ tool_use_id: 'tu1', prompt: 'List all files', description: 'List files', subagentType: 'general-purpose', parentModel: 'claude-opus-5-6', provider: { plugin: 'engine', tier: 'builtin' } } as any)
  const mount = (id: string, tool: string) => $.ui.mount({ plugin: 'auto-model', component: 'ToolUse', requestId: id, surface: 'desktop', props: { tool_use_id: id, tool, input: {}, isRunning: false, isErrored: false, isInterrupted: false } } as any)
  const ui = await mount('tu1', 'Agent')
  expect(await textOf(ui, /engine row/)).toBe('engine row')
  expect(await textOf(ui, /Haiku/)).toBe('Haiku · Low')
  await ui.unmount()
  const other = await mount('tu1', 'Bash')
  expect(await textOf(other, /Haiku/)).toBe(null)
  await other.unmount()
})

test('marker: a resumed chat gets its markers back from the log', async ($, on) => {
  world(on, { store: { 'day:1970-01-01': [{ ...ENTRY, text: 'Write tests', row: 'u1' }, { ...ENTRY, id: '1-z', chat: 'other', text: 'Not mine' }] } })
  engine(on)
  await start($)
  const ui = await row($, 'u1', 'Write tests')
  expect(await textOf(ui, /Sonnet/)).toBe('Sonnet · Low')
  await ui.unmount()
  const other = await row($, 'u2', 'Not mine')
  expect(await textOf(other, /Sonnet/)).toBe(null)
  await other.unmount()
})

test('history: groups the log by chat, newest first', () => {
  const chats = chatsOf([ENTRY, { ...ENTRY, id: '3', time: 3, chat: 's2', text: 'Newer', model: 'Opus' }, { ...ENTRY, id: '2', time: 2, kind: 'subagent', model: 'Haiku' }, { ...ENTRY, id: '0', chat: '' }])
  expect(chats.map(c => c.title)).toEqual(['Newer', 'Yes'])
  expect(chats[1]?.bars.map(b => b.model)).toEqual(['Sonnet', 'Haiku'])
  const many = chatsOf(Array.from({ length: 30 }, (_, i) => ({ ...ENTRY, id: String(i), time: i })))
  expect([many[0]?.bars.length, many[0]?.hidden]).toEqual([24, 6])
})

test('history: the pane opens on command, draws on every surface and follows new picks', async ($, on) => {
  const opened: any[] = []
  on('ui.open', (_: any, e: any) => { opened.push(e); return { value: { isPlaced: true } } })
  const w = world(on)
  await start($)
  await send($, 'Write tests')
  expect(await command($, 'verlauf')).toMatch(/history is open/)
  expect(opened[0]?.id).toBe('auto-model-history')
  w.answer = answer('sonnet', 'high')
  await send($, 'and now the docs')
  for (const surface of ['desktop', 'terminal', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ plugin: 'auto-model', component: 'Pane', requestId: 'auto-model-history', surface, props: { title: 'x', isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} } } as any)
    expect(await textOf(ui, /Sonnet/)).toBe('Sonnet 2x')
    expect(await textOf(ui, /Write tests/)).toBe('Write tests')
    await ui.unmount()
  }
})

test('history: without a pane the same comes as text', async ($, on) => {
  on('ui.open', () => ({ value: { isPlaced: false, reason: 'none' } }))
  world(on)
  await start($)
  expect(await command($, 'history')).toMatch(/No picks yet/)
  await send($, 'Write tests')
  expect(await command($, 'history')).toMatch(/"Write tests": Sonnet · Low/)
})

test('marker: a picture without text shows its pick above the reply, a text message does not', async ($, on) => {
  const w = world(on)
  engine(on)
  await start($)
  const reply = async (text: string) => {
    const ui = await $.ui.mount({ plugin: 'auto-model', component: 'AssistantMessage', requestId: 'msg_1', surface: 'desktop', props: { text, isFirstOfReply: true } } as any)
    const found = [await textOf(ui, /engine row/), await textOf(ui, /Sonnet/)]
    await ui.unmount()
    return found
  }
  w.reply = 'I see a cat.'
  await send($, '', { attachments: [{ kind: 'image' }] })
  await step($)
  w.reply = 'Here is more.'
  await step($, { index: 1 })
  expect(await reply('I see a cat.')).toEqual(['engine row', 'Sonnet · Low'])
  expect(await reply('Here is more.')).toEqual(['engine row', null])
  await end($)
  w.reply = 'Tests are written.'
  await send($, 'Write tests')
  await step($)
  expect(await reply('Tests are written.')).toEqual(['engine row', null])
})

const compact = ($: any, rest: object = {}) => $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'Summary', toolUses: [] }], ...rest })
const HOUR = 3_600_000

test('logic: up at once, down only where it is cheap', () => {
  const at = { current: 'opus', top: 'opus', min: 'sonnet', isByHand: false, isCheap: false, isMidTurn: false } as const
  const next = (v: Partial<Verdict>, s: object = {}) => nextModel(verdict(v), { ...at, ...s })
  expect(next({ model: 'sonnet' }).model).toBe('opus')
  expect(next({ model: 'sonnet' }, { isCheap: true }).model).toBe('sonnet')
  expect(next({ model: 'haiku' }, { isCheap: true }).model).toBe('sonnet')
  for (const v of [{ sure: 0.6 }, { isClear: false }, { isRedo: true }]) expect(next({ model: 'sonnet', ...v }, { isCheap: true }).model).toBe('opus')
  expect(next({ model: 'sonnet' }, { isCheap: true, isMidTurn: true }).model).toBe('opus')
  expect(next({ model: 'sonnet' }, { isCheap: true, isByHand: true }).model).toBe('opus')
  expect(next({ model: 'opus' }, { current: 'sonnet' })).toEqual({ model: 'opus', suggestion: null })
  expect(next({ model: 'opus' }, { current: 'sonnet', isMidTurn: true }).model).toBe('opus')
  expect(next({ model: 'opus', sure: 0.6 }, { current: 'sonnet' })).toEqual({ model: 'sonnet', suggestion: 'opus' })
  expect(next({ model: 'opus', sure: 0.3 }, { current: 'sonnet' })).toEqual({ model: 'sonnet', suggestion: null })
  expect(next({ model: 'opus' }, { current: 'sonnet', isByHand: true })).toEqual({ model: 'sonnet', suggestion: 'opus' })
  expect(next({ model: 'fable' }, { current: 'sonnet' })).toEqual({ model: 'opus', suggestion: 'fable' })
})

test('switch: a clearly harder task moves up, easy ones after it stay there', async ($, on) => {
  const w = world(on)
  engine(on)
  await start($)
  await send($, 'Write tests')
  await step($)
  await end($)
  w.answer = answer('opus', 'high')
  w.usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 100_000 }
  await send($, 'Find the data loss')
  await step($)
  await end($)
  expect(last(w).model).toBe('claude-opus-5-6')
  const ui = await row($, 'm1', 'Find the data loss')
  expect(await textOf(ui, /model changed/)).toBe('model changed')
  await ui.unmount()
  w.answer = answer('sonnet', 'low')
  await send($, 'Yes, fine')
  await step($)
  expect(last(w).model).toBe('claude-opus-5-6')
  expect(last(w).effort).toBe('low')
  expect(await command($, 'report')).toMatch(/up 1, down after a compaction 0, down after a pause 0\n {2}soon taken back 0, reading the chat into the new model cost \$0\.50/)
})

test('switch: harder words typed into a running turn move it up', async ($, on) => {
  const w = world(on)
  await start($)
  await send($, 'Write tests')
  await step($)
  w.answer = answer('opus', 'high')
  await send($, 'and find the data loss', { turnId: 't1' })
  await step($, { index: 1 })
  expect(last(w).model).toBe('claude-opus-5-6')
})

/** A chat that settled on Opus, its last turn ended. */
async function onOpus($: any, w: any) {
  await start($)
  w.answer = answer('opus', 'high')
  await send($, 'Find the data loss')
  await step($)
  await end($)
  w.answer = answer('sonnet', 'low')
}

test('switch: after /compact an easy prompt moves down, once', async ($, on) => {
  const w = world(on)
  await onOpus($, w)
  await compact($)
  await send($, 'Rename foo')
  await step($)
  expect(last(w).model).toBe('sonnet')
  expect(await command($, 'report')).toMatch(/after a compaction 1/)
})

test('switch: a compaction that is used up, skipped, precomputed or of a subagent moves nothing', async ($, on) => {
  const w = world(on)
  await onOpus($, w)
  await compact($, { trigger: 'precompute' })
  await compact($, { agentId: 'a1' })
  w.skipsCompaction = true
  await compact($)
  w.skipsCompaction = false
  await send($, 'Rename foo')
  await step($)
  expect(last(w).model).toBe('claude-opus-5-6')
  await end($)
  await compact($)
  w.answer = answer('opus', 'high')
  await send($, 'Find the other data loss')
  await step($)
  await end($)
  w.answer = answer('sonnet', 'low')
  await send($, 'Rename foo')
  await step($)
  expect(last(w).model).toBe('claude-opus-5-6')
})

test('switch: compacted during an easy task, that task goes on smaller', async ($, on) => {
  const w = world(on)
  await onOpus($, w)
  await send($, 'Rename foo')
  await step($)
  expect(last(w).model).toBe('claude-opus-5-6')
  await compact($, { trigger: 'auto' })
  await step($, { index: 1 })
  expect(last(w).model).toBe('sonnet')
  await end($)
  w.answer = answer('opus', 'high')
  await send($, 'Find the data loss')
  await compact($, { trigger: 'auto' })
  await step($)
  expect(last(w).model).toBe('claude-opus-5-6')
})

test('switch: after a pause of over an hour an easy prompt moves down, after a short one not', async ($, on) => {
  const w = world(on)
  await onOpus($, w)
  await w.clock.advance(HOUR / 2)
  await send($, 'Rename foo')
  await step($)
  expect(last(w).model).toBe('claude-opus-5-6')
  await end($)
  await w.clock.advance(HOUR + 1)
  await send($, 'Rename bar')
  await step($)
  expect(last(w).model).toBe('sonnet')
})

test('switch: a model picked in the app or by suggestion stays', async ($, on) => {
  const w = world(on)
  await start($)
  await send($, 'Write tests')
  await step($)
  w.model = 'claude-fable-5-2'
  await send($, 'Rename foo')
  await step($, { model: 'claude-fable-5-2' })
  await end($)
  await compact($)
  await w.clock.advance(2 * HOUR)
  await send($, 'Rename bar')
  await step($, { model: 'claude-fable-5-2' })
  expect(last(w).model).toBe('claude-fable-5-2')
  await end($)
  await command($, 'on')
  await compact($)
  await send($, 'Rename baz')
  await step($, { model: 'claude-fable-5-2' })
  expect(last(w).model).toBe('sonnet')
})

const TALK = [{ role: 'user', text: 'old', toolUses: [] }, { role: 'assistant', text: 'Reply', toolUses: [] }]
const FORMER: Entry = { ...ENTRY, time: 900, limit: 'Opus' }
for (const [name, former, model] of [
  ['goes on with its model', [FORMER], 'sonnet'],
  ['whose limit was changed keeps the app model', [{ ...FORMER, limit: 'Sonnet' }], 'claude-opus-5-6'],
  ['with an old log keeps the app model', [ENTRY], 'claude-opus-5-6'],
] as [string, Entry[], string][])
  test(`switch: a resumed chat ${name}`, async ($, on) => {
    const w = world(on, { history: TALK, store: { 'day:1970-01-01': former } })
    await start($)
    await send($, 'Rename foo')
    await step($)
    expect(last(w).model).toBe(model)
  })

test('report: a move down that is soon taken back is counted', () => {
  const at = (time: number, x: Partial<Entry> = {}): Entry => ({ ...ENTRY, id: String(time), time, ...x })
  expect(takenBack([at(1, { switched: 'compacted' }), at(2), at(3, { switched: 'up' })])).toBe(1)
  expect(takenBack([at(1, { switched: 'pause' }), at(2, { chat: 'other', switched: 'up' })])).toBe(0)
  expect(takenBack([at(1, { switched: 'up' }), at(2, { switched: 'up' })])).toBe(0)
})
