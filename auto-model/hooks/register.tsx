import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Chat, Effort, Model } from '../types'
import { amend, append, excerpt, lastPick, load, mark, newId, prune, withMark, type Entry, type Rating, type Switch } from './log'
import {
  alias, canSwitchEffort, CASES, effortFrom, EFFORTS, enoughFor, family, isFromApp, judgePrompt, listPrice, MODEL_NAME, modelFrom, nextModel, ownWords, parse, question, rank,
  RULES, SCHEMA, shortened, SURE, withoutWindow, type Kind, type Usage, type Verdict,
} from './logic'
import { effortName, pickLine, pickOf, ratingName, remarks, report } from './report'
import { textsFor, verb, type Texts } from './texts'
import { chatsOf, colorOf, countOf, fingerprint, fromEntries, MODELS_SHOWN, pickFor, pickForReply, widthOf, withEntry } from './view'

const EMPTY: Chat = {
  model: null, isSettled: false, effort: null, reason: '', prompts: 0, appModel: '', appEffort: '', isEffortByHand: false, suggestion: null, isJudging: false,
}
const chat = atom({ plugin: 'auto-model', key: 'chat' } as const, EMPTY, { shape: 'chat-1' })
const isOn = atom({ plugin: 'auto-model', key: 'isOn' } as const, true)
const shown = atom({ plugin: 'auto-model', key: 'shown' } as const, [], { shape: 'shown-1' })
const past = atom({ plugin: 'auto-model', key: 'past' } as const, [], { shape: 'past-1' })
const PANE = 'auto-model-history'
const PAST_DAYS = 14

const PERSON = new Set(['composer', 'bridge', 'sdk'])
const JUDGE_MS = 6000
/** After this many prompts a chat that never showed what it is about stays on the app's model. */
const OPEN_UNTIL = 3
/** The longest a prompt cache lives without use. */
const CACHE_MS = 3_600_000

async function judge($: EngineInterface, t: Texts, text: string, history: string, kind: Kind): Promise<Verdict | null> {
  const r = await $.model
    .complete({ model: 'haiku', system: judgePrompt(t.judgeLanguage), prompt: question(text, history, kind), maxTokens: 300, effort: 'low', schema: SCHEMA, timeoutMs: JUDGE_MS })
    .catch(() => null)
  return r?.isAnswered ? parse(r.text) : null
}

/** The last exchange, the reply by its end: that is where a question or a proposal sits. */
async function lastExchange($: EngineInterface): Promise<{ text: string; hasReply: boolean }> {
  const held = await $.session.messages().catch(() => null)
  const rows = held ?? []
  const last = (role: 'user' | 'assistant') => [...rows].reverse().find(m => m.role === role && ownWords(m.text))
  const user = last('user')
  const reply = last('assistant')
  return {
    // unread, the chat may be long: then it keeps the app's model
    hasReply: held === null || rows.some(m => m.role === 'assistant'),
    text: [user && `User: ${shortened(ownWords(user.text), 600)}`, reply && `Assistant: ${ownWords(reply.text).slice(-1800)}`].filter(Boolean).join('\n\n'),
  }
}

async function sessionId($: EngineInterface): Promise<string> {
  return $.session.id().catch(() => '')
}

/** Logs a pick and shows it: on its row, and in the pane where that was opened. */
async function record($: EngineInterface, e: Entry) {
  await update($, shown, list => withEntry(list, e))
  await append($, e)
  if ((await read($, past)).length > 0) await refreshPast($)
}
async function refreshPast($: EngineInterface) {
  const chats = chatsOf(await load($, PAST_DAYS))
  await update($, past, () => chats)
}

/** Ties the running prompt's pick to its row, so the same words sent again keep their own marker. */
async function tieToRow($: EngineInterface, id: string) {
  const pick = (await read($, shown)).find(s => s.id === id)
  if (!pick || pick.row) return
  // older versions read no part of the chat: the marker goes by the text there
  const held = await $.session.messages({ last: 8 }).catch(() => null)
  const rows = Array.isArray(held) ? held : []
  for (const m of [...rows].reverse()) {
    if (m.role !== 'user' || !m.uuid || (await excerpt($, ownWords(m.text), 60)) !== pick.text) continue
    const row = m.uuid
    await update($, shown, list => list.map(s => (s.id === id ? { ...s, row } : s)))
    await amend($, id, x => ({ ...x, row }))
    return
  }
}

/** A picture alone has no row the app would let a mod draw on: its marker goes above the reply. */
async function tieToReply($: EngineInterface, id: string, answer: string) {
  const reply = fingerprint(answer)
  const pick = (await read($, shown)).find(s => s.id === id)
  if (!reply || !pick || pick.text || pick.reply) return
  await update($, shown, list => list.map(s => (s.id === id ? { ...s, reply } : s)))
  await amend($, id, x => ({ ...x, reply }))
}

/** What this chat ran on before it was closed, from the log: its cache may still be warm there. */
async function formerPick($: EngineInterface, id: string, top: Model | null): Promise<Partial<Chat>> {
  const own = id ? (await load($).catch(() => [])).filter(x => x.chat === id && x.kind === 'chat') : []
  const former = own.at(-1)
  if (!former || !top) return {}
  const isByHand = own.some(x => x.marks?.some(m => m === 'model-up' || m === 'model-down' || m === 'suggestion-taken'))
  const isSameLimit = former.limit === MODEL_NAME[top]
  const ranOn = family(former.model)
  return {
    lastTurn: former.time,
    isModelByHand: isByHand || (former.limit !== undefined && !isSameLimit),
    model: isSameLimit && ranOn && ranOn !== top ? ranOn : null,
  }
}

async function openHistory($: EngineInterface, t: Texts): Promise<string> {
  await refreshPast($)
  const chats = await read($, past)
  const opened = await $.ui.open({ id: PANE, title: t.history }).catch(() => null)
  if (opened?.isPlaced) return t.historyOpened
  if (chats.length === 0) return t.historyEmpty
  return [t.historyText, ...chats.map(c => `"${c.title}": ${c.bars.map(b => `${b.model} · ${effortName(t, b.effort)}`).join(', ')}`)].join('\n')
}

async function turn($: EngineInterface, isWanted: boolean) {
  await update($, isOn, () => isWanted)
  await $.store.set('isOn', isWanted).catch(() => undefined)
  // turned on again, the model and effort the person set earlier in this chat no longer holds the mod back
  if (isWanted) await update($, chat, c => ({ ...c, isEffortByHand: false, isModelByHand: false, appEffort: '' }))
}

async function takeSuggestion($: EngineInterface, t: Texts): Promise<string> {
  const c = await read($, chat)
  if (!c.suggestion) return t.noSuggestion
  const to = c.suggestion
  await mark($, await sessionId($), 'suggestion-taken')
  await update($, chat, x => ({ ...x, suggestion: null, isSettled: true, isModelByHand: true, model: to === family(x.appModel) ? null : to }))
  return t.switched(MODEL_NAME[to])
}

async function status($: EngineInterface, t: Texts): Promise<string> {
  const c = await read($, chat)
  if (!(await read($, isOn))) return t.off
  const model = c.model ?? family(c.appModel)
  return [
    `${t.model}: ${model ? MODEL_NAME[model] : t.asInApp} (${c.model ? t.picked : t.fromApp})`,
    `Effort: ${c.isEffortByHand ? t.effortByYou : c.effort ? `${t.effort[c.effort]} (${t.automatic})` : t.asInApp}`,
    c.reason && `${t.reason}: ${c.reason}`,
    c.suggestion && t.suggestion(MODEL_NAME[c.suggestion]),
    t.rate,
    t.commands,
  ].filter(Boolean).join('\n')
}

async function showLog($: EngineInterface, t: Texts): Promise<string> {
  const all = (await load($)).slice(-15)
  if (all.length === 0) return t.emptyLog
  return all
    .map(x => `${new Date(x.time).toISOString().slice(5, 16).replace('T', ' ')} UTC  ${pickLine(t, x)}  ${x.isOutage ? t.noVerdict : `${x.reason} (${Math.round(x.sure * 100)} %)`}  "${x.text}"${remarks(t, x) ? `  [${remarks(t, x)}]` : ''}`)
    .join('\n')
}

async function showStats($: EngineInterface, t: Texts): Promise<string> {
  const sums = new Map<string, { n: number; price: number }>()
  for (const x of await load($)) {
    const s = sums.get(pickLine(t, x)) ?? { n: 0, price: 0 }
    sums.set(pickLine(t, x), { n: s.n + 1, price: s.price + (x.price ?? 0) })
  }
  if (sums.size === 0) return t.noData
  return [t.statsHead, ...[...sums].map(([k, s]) => `${k}: ${s.n}x${s.price > 0 ? `, $${s.price.toFixed(2)}` : ''}`)].join('\n')
}

/** The person's own verdict on this chat's last pick, with a note if they gave one. */
async function rate($: EngineInterface, t: Texts, rating: Rating, note: string): Promise<string> {
  const e = await lastPick($, await sessionId($))
  if (!e) return t.nothingToRate
  const short = note ? await excerpt($, note, 200) : ''
  await amend($, e.id, x => ({ ...x, rating, ...(short ? { note: short } : {}) }))
  return t.rated(pickOf(t, e), ratingName(t, rating), e.text)
}

async function selfTest($: EngineInterface, t: Texts): Promise<string> {
  const rows = await Promise.all(
    CASES.map(async c => {
      const start = await $.clock.now()
      const v = await judge($, t, c.text, c.history ?? '', 'chat')
      const ms = (await $.clock.now()) - start
      const isRight = !!v && c.models.includes(v.model) && c.efforts.includes(v.effort) && (c.clear === undefined || c.clear === v.isClear) && (c.redo === undefined || c.redo === v.isRedo)
      const got = v ? `${v.model}/${v.effort} ${v.sure}${v.isClear ? '' : ' unclear'}${v.isRedo ? ' redo' : ''} (${v.reason})` : t.noAnswer
      return { isRight, line: `${isRight ? '✓' : '✗'} ${got} ${ms} ms  "${c.text.slice(0, 60)}"${isRight ? '' : `  ${t.expected} ${c.models.join('|')}/${c.efforts.join('|')}`}` }
    }),
  )
  return [t.passed(rows.filter(r => r.isRight).length, rows.length), ...rows.map(r => r.line)].join('\n')
}

// the effort picked for each subagent; null: leave it alone
const agentEffort = new Map<string, Effort | null>()
const checked = new Set<string>()
let waiting: { description: string; effort: Effort }[] = []
// a subagent's log entry; a run that ended before its spawn was answered leaves its price here
const agentEntry = new Map<string, string>()
const openPrice = new Map<string, number>()
async function effortOfAgent($: EngineInterface, id: string): Promise<Effort | null> {
  const known = agentEffort.get(id)
  if (known !== undefined && checked.has(id)) return known
  const row = (await $.agent.list().catch(() => [])).find(a => a.id === id)
  // its first request can come before the spawn has told its id: found by its description then
  const found = known ?? waiting.find(x => x.description === row?.description)?.effort ?? null
  // an effort set for this very agent (its definition's or the call's) stands
  const effort = row?.effort === undefined ? found : null
  agentEffort.set(id, effort)
  checked.add(id)
  return effort
}

const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => list.find(x => x === v) ?? fallback

export const register: Register = (on, options) => {
  const t = textsFor(options?.language)
  const effortMin = oneOf<Effort>(options?.effortMin, EFFORTS, 'low')
  const effortMax = oneOf<Effort>(options?.effortMax, EFFORTS, 'xhigh')
  const chatMin = oneOf<Model>(options?.chatMin, ['haiku', 'sonnet', 'opus'], 'sonnet')
  const steersAgents = options?.subagents !== false

  // the judged prompt whose turn runs now, so its cost lands on its entry
  let running: string | null = null
  let hasStepped = false
  // the entry whose switch has not been paid for yet: its next request reads the chat anew
  let unpaid: string | null = null
  // a skill or command may carry an effort of its own: such a turn says nothing about the person's pick
  let isCommand = false

  on('session.start', async ($, e, next) => {
    await update($, chat, c => ({ ...c, isJudging: false }))
    const stored = await $.store.get('isOn').catch(() => null)
    await update($, isOn, () => stored !== false)
    await prune($).catch(() => undefined)
    // a resumed chat gets its markers back from the log
    const id = await sessionId($)
    const own = id ? (await load($).catch(() => [])).filter(x => x.chat === id) : []
    await update($, shown, list => (list.length > 0 ? list : fromEntries(own)))
    await $.command.register({ name: 'auto-model', description: t.description, argumentHint: 'on | off | switch | history | too-weak | too-strong | log | stats | report | test' })
    return next(e)
  })

  on('command.run', { command: 'auto-model' }, async ($, e) => {
    const [first = '', ...rest] = e.args.trim().split(/\s+/)
    const word = verb(first)
    const text =
      word === 'on' ? (await turn($, true), t.turnedOn)
      : word === 'off' ? (await turn($, false), t.turnedOff)
      : word === 'switch' ? await takeSuggestion($, t)
      : word === 'history' ? await openHistory($, t)
      : word === 'log' ? await showLog($, t)
      : word === 'stats' ? await showStats($, t)
      : word === 'report' ? report(t, await load($))
      : word === 'too-weak' || word === 'too-strong' ? await rate($, t, word, rest.join(' '))
      : word === 'test' ? await selfTest($, t)
      : await status($, t)
    return { text, isTextDisplayOnly: true as const }
  })

  on('prompt.submit', async ($, e, next) => {
    if (!(await read($, isOn))) return next(e)
    const isMidTurn = e.turnId !== undefined
    if (!PERSON.has(e.origin.kind) || e.isMeta || isFromApp(ownWords(e.text))) {
      // a notification or a schedule starts work nobody judged: the last prompt's "low" must not carry over to it
      if (!isMidTurn) {
        running = null
        await update($, chat, c => ({ ...c, effort: null, reason: '', enough: null }))
      }
      return next(e)
    }
    const text = e.command ? `/${e.command.name} ${e.command.args}`.trim() : ownWords(e.text)
    if (!text && !e.attachments?.length) return next(e)
    if (!isMidTurn) {
      isCommand = e.command !== undefined
      running = null
      hasStepped = false
    }

    const appModel = await $.session.model()
    const top = family(appModel)
    const history = await lastExchange($)
    const chatId = await sessionId($)
    const before = await read($, chat)
    const ranOn = before.model ?? family(before.appModel)
    if (ranOn && top && ranOn !== top && withoutWindow(before.appModel) !== withoutWindow(appModel)) await mark($, chatId, rank(top) > rank(ranOn) ? 'model-up' : 'model-down')
    const former = before.prompts === 0 && history.hasReply ? await formerPick($, chatId, top) : {}
    await update($, chat, c => {
      const fresh = { ...c, isJudging: true, appModel, prompts: c.prompts + 1 }
      // the person switched the model in the app: that is the chat's model now
      if (c.appModel && withoutWindow(c.appModel) !== withoutWindow(appModel)) return { ...fresh, model: null, isSettled: true, isModelByHand: true, suggestion: null }
      // a chat already under way: resumed it goes on where it was, without a log it has its cache on the app's model
      return c.prompts === 0 && history.hasReply ? { ...fresh, ...former, isSettled: true } : fresh
    })
    const start = await $.clock.now()
    const attached = e.attachments?.length ? `\n[${e.attachments.length} attachment(s), not shown to you]` : ''
    const v = await judge($, t, text + attached, history.text, 'chat').catch(() => null)
    const now = await $.clock.now()

    let switched: Switch | null = null
    await update($, chat, c => {
      switched = null
      const fresh: Chat = { ...c, isJudging: false }
      const enough = v && top ? enoughFor(v, top, chatMin) : null
      // typed into a running turn it can only ask for more than the task under way
      fresh.enough = !isMidTurn ? enough : enough && c.enough ? (rank(enough) > rank(c.enough) ? enough : c.enough) : null
      // no answer: the app's own effort, never a leftover from the last prompt
      if (!v) return isMidTurn ? fresh : { ...fresh, effort: null, reason: t.noVerdict }
      const effort = effortFrom(v, effortMin, effortMax)
      // typed into a running turn it may only raise the effort: the task under way still needs what it had
      if (!isMidTurn || c.effort === null || EFFORTS.indexOf(effort) > EFFORTS.indexOf(c.effort)) Object.assign(fresh, { effort: isMidTurn && c.effort === null ? null : effort, reason: v.reason })
      if (!top || (isMidTurn && !c.isSettled)) return fresh
      if (!c.isSettled) {
        if (v.isClear) {
          const m = modelFrom(v, top, chatMin)
          return { ...fresh, isSettled: true, model: m === top ? null : m }
        }
        return { ...fresh, isSettled: c.prompts >= OPEN_UNTIL }
      }
      const current = c.model ?? top
      const isLongAgo = c.lastTurn !== undefined && start - c.lastTurn > CACHE_MS
      const { model, suggestion } = nextModel(v, { current, top, min: chatMin, isByHand: c.isModelByHand === true, isCheap: c.isCompacted === true || isLongAgo, isMidTurn })
      if (model !== current) switched = rank(model) > rank(current) ? 'up' : c.isCompacted ? 'compacted' : 'pause'
      return { ...fresh, model: model === top ? null : model, suggestion: isMidTurn ? c.suggestion : suggestion }
    })
    const c = await read($, chat)
    if (v?.isRedo) await mark($, chatId, 'redo')
    const runsOn = c.model ?? top
    const id = newId(now)
    if (!isMidTurn) running = id
    if (switched) unpaid = id
    await record($, {
      id, time: now, chat: chatId, kind: 'chat', text: await excerpt($, text, 60), model: runsOn ? MODEL_NAME[runsOn] : appModel, effort: c.isEffortByHand ? 'hand' : (c.effort ?? 'app'),
      reason: v?.reason ?? '', sure: v?.sure ?? 0, ms: now - start, rules: RULES, ...(v ? {} : { isOutage: true }), ...(c.suggestion ? { suggestion: MODEL_NAME[c.suggestion] } : {}),
      ...(top ? { limit: MODEL_NAME[top] } : {}), ...(switched ? { switched } : {}),
    })
    if (v && c.suggestion && !isMidTurn) $.ui.toast(t.suggests(MODEL_NAME[c.suggestion], v.reason))
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    // forks and teammates share a context or a role, a workflow or a plugin's agent brings its own settings
    const hasOwnSettings = e.fork || e.isTeammate || e.workflow || e.resume || e.provider.plugin !== 'engine'
    const top = family(e.parentModel)
    if (!steersAgents || hasOwnSettings || !top || !(await read($, isOn))) return next(e)
    const start = await $.clock.now()
    const v = await judge($, t, `${e.description}\n\n${e.prompt}`, '', 'subagent').catch(() => null)
    // a model the call names is a decision already made
    const m = v ? modelFrom(v, top, 'haiku') : top
    const model = e.model ?? (m === top ? undefined : m)
    const effort = v ? effortFrom(v, effortMin, effortMax) : null
    const judged = await $.clock.now()
    const entry = effort ? { description: e.description, effort } : null
    if (entry) waiting = [...waiting, entry].slice(-30)
    try {
      const r = await next(model === e.model ? e : { ...e, model })
      if (r.deny !== undefined) return r
      const text = await excerpt($, e.description, 60)
      const chatId = await sessionId($)
      const id = newId(judged)
      if (r.agentId) {
        if (effort && !agentEffort.has(r.agentId)) agentEffort.set(r.agentId, effort)
        agentEntry.set(r.agentId, id)
      }
      const price = r.agentId ? openPrice.get(r.agentId) : undefined
      const ranOn = family(r.model)
      await record($, {
        id, time: judged, chat: chatId, kind: 'subagent', ...(e.tool_use_id ? { row: e.tool_use_id } : {}), text, model: ranOn ? MODEL_NAME[ranOn] : r.model, effort: effort ?? 'app', reason: v?.reason ?? '', sure: v?.sure ?? 0,
        ms: judged - start, rules: RULES, ...(v ? {} : { isOutage: true }), ...(price === undefined ? {} : { price }),
      })
      return r
    } finally {
      waiting = waiting.filter(x => x !== entry)
    }
  })

  // compacted, the chat is read anew on any model: the running task moves down if less is enough, else the next prompt decides
  on('session.compact', async ($, e, next) => {
    const r = await next(e)
    if (e.agentId !== undefined || e.trigger === 'precompute' || r.skip !== undefined || !(await read($, isOn))) return r
    const c = await read($, chat)
    const top = family(c.appModel)
    const to = c.enough
    const id = running
    if (id === null || !top || !to || !c.isSettled || c.isModelByHand || rank(to) >= rank(c.model ?? top)) {
      await update($, chat, x => ({ ...x, isCompacted: true }))
      return r
    }
    await update($, chat, x => ({ ...x, model: to }))
    unpaid = id
    // part of the message already ran on the larger model: then its marker stays, and the next one shows the change
    const model = hasStepped ? {} : { model: MODEL_NAME[to] }
    if (!hasStepped) await update($, shown, list => list.map(x => (x.id === id ? { ...x, ...model, change: 'model' as const } : x)))
    await amend($, id, x => ({ ...x, ...model, switched: 'compacted' as const }))
    return r
  })

  on('turn.step', async function* ($, e, next) {
    if (!(await read($, isOn))) return yield* next(e)
    if (e.agentId !== undefined) {
      const effort = canSwitchEffort(e.model) && e.effort !== undefined ? await effortOfAgent($, e.agentId) : null
      return yield* next(effort ? { ...e, effort } : e)
    }
    if (e.index === 0 && running !== null) await tieToRow($, running).catch(() => undefined)
    let c = await read($, chat)
    const isAppSwitch = c.appModel !== '' && withoutWindow(c.appModel) !== withoutWindow(e.model)
    const seen = e.effort === undefined ? '' : String(e.effort)
    const isNewEffort = e.index === 0 && !isCommand && seen !== '' && seen !== c.appEffort
    const isHandEffort = isNewEffort && !isAppSwitch && c.appEffort !== ''
    if (isAppSwitch || isNewEffort) {
      const ranOn = c.model ?? family(c.appModel)
      const to = family(e.model)
      if (isAppSwitch && ranOn && to && ranOn !== to) await mark($, await sessionId($), rank(to) > rank(ranOn) ? 'model-up' : 'model-down')
      const byHand = EFFORTS.indexOf(seen as Effort)
      const byMod = c.effort === null ? -1 : EFFORTS.indexOf(c.effort)
      if (isHandEffort && !c.isEffortByHand && byHand >= 0 && byMod >= 0 && byHand !== byMod) await mark($, await sessionId($), byHand > byMod ? 'effort-up' : 'effort-down')
      await update($, chat, x => ({
        ...x,
        ...(isAppSwitch ? { appModel: e.model, model: null, isSettled: true, isModelByHand: true, suggestion: null } : {}),
        ...(isNewEffort ? { appEffort: seen } : {}),
        ...(isHandEffort ? { isEffortByHand: true } : {}),
      }))
      if (isHandEffort) $.ui.toast(t.handEffort)
      c = await read($, chat)
    }
    const model = c.model ? alias(c.model, e.model) : e.model
    const maySet = c.effort !== null && !c.isEffortByHand && e.effort !== undefined && canSwitchEffort(model)
    if (c.isCompacted) await update($, chat, x => ({ ...x, isCompacted: false }))
    hasStepped = true
    const judged = running
    const paying = unpaid
    unpaid = null
    const done = yield* next(model === e.model && !maySet ? e : { ...e, model, ...(maySet && c.effort ? { effort: c.effort } : {}) })
    const written = done.usage?.cache_creation_input_tokens
    const switchPrice = paying !== null && written ? listPrice({ ...(done.usage as Usage), model, input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0 }) : undefined
    if (paying !== null && switchPrice !== undefined) await amend($, paying, x => ({ ...x, switchPrice }))
    if (judged !== null) await tieToReply($, judged, done.answer ?? '').catch(() => undefined)
    return done
  })

  on('turn.complete', async ($, e, next) => {
    const price = e.usage ? listPrice(e.usage as Usage) : undefined
    if (e.agentId !== undefined) {
      const agent = e.agentId
      agentEffort.delete(agent)
      checked.delete(agent)
      const id = agentEntry.get(agent)
      if (price !== undefined) {
        if (id) await amend($, id, x => ({ ...x, price: (x.price ?? 0) + price }))
        else openPrice.set(agent, (openPrice.get(agent) ?? 0) + price)
      }
      return next(e)
    }
    const now = await $.clock.now()
    await update($, chat, c => ({ ...c, lastTurn: now }))
    const id = running
    running = null
    if (id !== null) {
      const { appModel } = await read($, chat)
      const priceOnAppModel = e.usage && family(appModel) ? listPrice({ ...(e.usage as Usage), model: appModel }) : undefined
      await amend($, id, x => {
        const y = { ...x, ...(price === undefined ? {} : { price }), ...(priceOnAppModel === undefined ? {} : { priceOnAppModel }) }
        return e.isAborted ? withMark(y, 'aborted') : y
      })
    }
    return next(e)
  })

  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const c = await read($, chat)
    const isActive = await read($, isOn)
    const below = await next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const model = c.model ?? family(c.appModel)
    const parts = [model && MODEL_NAME[model], c.isEffortByHand ? t.footerHand : c.effort && t.effort[c.effort]].filter(Boolean)
    const text = !isActive ? t.footerOff : c.isJudging ? t.footerJudging : parts.length ? `Auto: ${parts.join(' · ')}` : t.footerReady
    return (
      <Box flexDirection="row" alignItems="center" gap={1}>
        <Button key="toggle" plain dimColor={!isActive} label={text} onPress={() => turn($, !isActive)} />
        {isActive && c.suggestion ? <Button key="switch" plain label={`→ ${MODEL_NAME[c.suggestion]}?`} onPress={async () => $.ui.toast(await takeSuggestion($, t))} /> : null}
        {below ?? <Text>{''}</Text>}
      </Box>
    )
  })

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const list = await read($, shown)
    if (list.length === 0 || !PERSON.has(e.props.origin.kind)) return next(e)
    const pick = pickFor(list, e.requestId, await excerpt($, ownWords(e.props.text), 60))
    if (!pick) return next(e)
    const below = await next(e)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {below ?? <Text>{''}</Text>}
        <Box flexDirection="row" justifyContent="flex-end" alignItems="center" gap={1}>
          <Text dimColor size="caption">{t.changes[pick.change]}</Text>
          <Box backgroundColor={colorOf(pick.model)} paddingX={1}>
            <Text color="#ffffff" size="caption">{`${pick.model} · ${effortName(t, pick.effort)}`}</Text>
          </Box>
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const pick = pickForReply(await read($, shown), e.props.text)
    if (!pick) return next(e)
    const below = await next(e)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" alignItems="center" gap={1}>
          <Box backgroundColor={colorOf(pick.model)} paddingX={1}>
            <Text color="#ffffff" size="caption">{`${pick.model} · ${effortName(t, pick.effort)}`}</Text>
          </Box>
          <Text dimColor size="caption">{t.changes[pick.change]}</Text>
        </Box>
        {below ?? <Text>{''}</Text>}
      </Box>
    )
  })

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    if (e.props.tool !== 'Agent') return next(e)
    const pick = pickFor(await read($, shown), e.requestId, '')
    if (!pick) return next(e)
    const below = await next(e)
    const { Box, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {below ?? <Text>{''}</Text>}
        <Box flexDirection="row" alignItems="center" gap={1}>
          <Box backgroundColor={colorOf(pick.model)} paddingX={1}>
            <Text color="#ffffff" size="caption">{`${pick.model} · ${effortName(t, pick.effort)}`}</Text>
          </Box>
          <Text dimColor size="caption">{t.changes[pick.change]}</Text>
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const chats = await read($, past)
    const { Box, Text } = $.ui.resolve(e)
    if (chats.length === 0) return <Text dimColor>{t.historyEmpty}</Text>
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
          {MODELS_SHOWN.filter(m => countOf(chats, m) > 0).map(m => (
            <Box key={`key:${m}`} flexDirection="row" alignItems="center" gap={1}>
              <Box backgroundColor={colorOf(m)} width={2} height={1} />
              <Text>{`${m} ${countOf(chats, m)}x`}</Text>
            </Box>
          ))}
        </Box>
        <Text dimColor size="caption">{t.historyKey}</Text>
        {chats.map(c => (
          <Box key={c.chat} flexDirection="column">
            <Text>{c.title}</Text>
            <Box flexDirection="row" flexWrap="wrap" alignItems="flex-end" columnGap={1}>
              {c.hidden > 0 ? <Text dimColor size="caption">{t.earlier(c.hidden)}</Text> : null}
              {c.bars.map((b, i) => (
                <Box key={`${c.chat}:${i}`} backgroundColor={colorOf(b.model)} width={b.isSubagent ? Math.ceil(widthOf(b.effort) / 2) : widthOf(b.effort)} height={b.isSubagent && e.surface !== 'terminal' ? 0.5 : 1} />
              ))}
            </Box>
          </Box>
        ))}
      </Box>
    )
  })
}
