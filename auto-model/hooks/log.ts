import type { EngineInterface } from 'claude-code'

import type { Kind } from './logic'

/** What showed, without the person being asked, that a pick may have been off. */
export type Mark = 'model-up' | 'model-down' | 'effort-up' | 'effort-down' | 'suggestion-taken' | 'redo' | 'aborted'
export type Switch = 'up' | 'compacted' | 'pause'
export type Rating = 'too-weak' | 'too-strong'
export type Entry = {
  id: string
  time: number
  /** The session's id, so a case can be looked up in its transcript later. */
  chat: string
  kind: Kind
  /** The transcript row: the message's id, or the call that started the subagent. */
  row?: string
  /** A fingerprint of the reply's opening, kept only for a message without text (a picture alone). */
  reply?: string
  text: string
  model: string
  effort: string
  reason: string
  sure: number
  ms: number
  rules: number
  /** The judge gave no answer: the app's settings held. */
  isOutage?: boolean
  suggestion?: string
  /** The model set in the app, the upper limit then. */
  limit?: string
  /** The chat's model changed here: up for a harder task, down after a compaction or a long pause. */
  switched?: Switch
  /** What reading the conversation into the new model's cache cost. */
  switchPrice?: number
  price?: number
  /** The same tokens at the app model's list price. */
  priceOnAppModel?: number
  marks?: Mark[]
  rating?: Rating
  note?: string
}

const DAY_MS = 86_400_000
const DAYS = 90
/** The store holds 4 MiB in all; pruning below that leaves room for a busy day. */
const SPACE = 3_000_000
const PREFIX = 'day:'
const dayOf = (time: number) => PREFIX + new Date(time).toISOString().slice(0, 10)
export const newId = (time: number) => `${time}-${Math.random().toString(36).slice(2, 8)}`
const timeOf = (id: string) => Number(id.split('-')[0])

/** Masks what looks like a credential; the engine's own mask runs first where this version has one. */
export const masked = (text: string) =>
  text
    .replace(/((?:passwor[dt]|kennwort|token|secret|api[-_ ]?key)\s*(?:[:=]|ist|is|lautet)\s*)\S+/gi, '$1[masked]')
    .replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{24,}/gi, '[masked]')
export async function excerpt($: EngineInterface, text: string, max: number): Promise<string> {
  // masked before it is cut: half a key is not recognised as one
  const head = text.replace(/\s+/g, ' ').trim().slice(0, 4000)
  const clean = await Promise.resolve().then(() => $.session.redact(head)).catch(() => head)
  return masked(clean).slice(0, max)
}

const asList = (v: unknown): Entry[] => (Array.isArray(v) ? (v as Entry[]) : [])

// one after the other here; against other sessions the version guards the day
let writing: Promise<unknown> = Promise.resolve()
async function write($: EngineInterface, day: string, fn: (old: Entry[]) => Entry[]) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const held: unknown = await $.store.get(day, { isVersioned: true })
    // older versions know no versions: they hand back the bare value
    if (held === undefined || Array.isArray(held)) return void (await $.store.set(day, fn(asList(held))))
    const { value, version } = held as { value?: unknown; version: number }
    const r = await $.store.set(day, fn(asList(value)), { ifVersion: version })
    if (r?.isSet !== false) return
  }
}
function enqueue($: EngineInterface, day: string, fn: (old: Entry[]) => Entry[]) {
  writing = writing.then(() => write($, day, fn)).catch(() => undefined)
  return writing
}

export function append($: EngineInterface, e: Entry) {
  return enqueue($, dayOf(e.time), old => [...old, e])
}
export function amend($: EngineInterface, id: string, fn: (e: Entry) => Entry) {
  return enqueue($, dayOf(timeOf(id)), old => old.map(x => (x.id === id ? fn(x) : x)))
}

export async function load($: EngineInterface, days = DAYS): Promise<Entry[]> {
  const from = dayOf((await $.clock.now()) - days * DAY_MS)
  const keys = (await $.store.keys().catch(() => [] as string[])).filter(k => k.startsWith(PREFIX) && k >= from).sort()
  const lists = await Promise.all(keys.map(k => $.store.get(k).catch(() => null)))
  return lists.flatMap(asList)
}

/** The last judged message of this chat, today's or yesterday's. */
export async function lastPick($: EngineInterface, chat: string): Promise<Entry | undefined> {
  await writing
  const e = (await load($, 1)).filter(x => x.chat === chat && x.kind === 'chat').at(-1)
  // nothing was picked there, so there is nothing to judge
  return e?.isOutage ? undefined : e
}
export const withMark = (e: Entry, s: Mark): Entry => (e.marks?.includes(s) ? e : { ...e, marks: [...(e.marks ?? []), s] })
export async function mark($: EngineInterface, chat: string, s: Mark) {
  const e = await lastPick($, chat).catch(() => undefined)
  if (e) await amend($, e.id, x => withMark(x, s))
}

/** Once a day: drops what is older than 90 days or over the space. */
export async function prune($: EngineInterface) {
  const now = await $.clock.now()
  const today = dayOf(now)
  if ((await $.store.get('pruned')) === today) return
  await $.store.set('pruned', today)
  const limit = dayOf(now - DAYS * DAY_MS)
  let space = 0
  for (const k of (await $.store.keys()).filter(x => x.startsWith(PREFIX)).sort().reverse()) {
    space += JSON.stringify((await $.store.get(k)) ?? '').length
    if (k < limit || (space > SPACE && k !== today)) await $.store.delete(k)
  }
}
