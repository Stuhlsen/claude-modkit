import type { Effort, PastChat, Shown } from '../types'
import { EFFORTS } from './logic'
import type { Entry } from './log'

/** Dark enough for white text on them, in light and dark mode alike. */
const COLORS: Record<string, string> = { Haiku: '#5e5e5e', Sonnet: '#0f6e56', Opus: '#534ab7', Fable: '#993c1d' }
export const MODELS_SHOWN = Object.keys(COLORS)
export const colorOf = (model: string) => COLORS[model] ?? '#444444'

const step = (effort: string) => EFFORTS.indexOf(effort as Effort)
/** What a bar's width stands for; an effort the mod left alone is drawn in the middle. */
export const widthOf = (effort: string) => [2, 4, 6, 8, 10][step(effort)] ?? 4

/** What changed against the message before, in the words the marker shows. */
function changeOf(x: Entry, before: Shown | undefined): Shown['change'] {
  if (x.isOutage) return 'outage'
  if (x.kind === 'subagent') return 'subagent'
  if (!before) return 'first'
  if (before.model !== x.model) return 'model'
  const a = step(before.effort)
  const b = step(x.effort)
  return a < 0 || b < 0 || a === b ? 'same' : b > a ? 'up' : 'down'
}

const KEPT = 200
export function withEntry(list: Shown[], x: Entry): Shown[] {
  const before = list.filter(s => s.kind === 'chat').at(-1)
  const shown: Shown = { id: x.id, row: x.row ?? '', reply: x.reply ?? '', kind: x.kind, text: x.text, model: x.model, effort: x.effort, change: changeOf(x, before) }
  return [...list.filter(s => s.id !== x.id), shown].slice(-KEPT)
}
export const fromEntries = (entries: Entry[]): Shown[] => entries.reduce(withEntry, [])

/** The pick of a transcript row: by its id, else by its text where that leaves no doubt. */
export function pickFor(list: Shown[], row: string, text: string): Shown | null {
  const exact = list.find(s => s.row === row && row !== '')
  if (exact) return exact
  const same = list.filter(s => s.kind === 'chat' && s.row === '' && s.text === text && text !== '')
  const one = same[0]
  // the same words sent twice with different picks: no marker rather than a wrong one
  return one && same.every(s => s.model === one.model && s.effort === one.effort) ? { ...one, change: same.length > 1 ? 'same' : one.change } : null
}

/** A short number for a reply's opening: enough to know it again, nothing to read. */
export function fingerprint(text: string): string {
  const head = text.replace(/\s+/g, ' ').trim().slice(0, 200)
  let h = 5381
  for (let i = 0; i < head.length; i++) h = (h * 33 + head.charCodeAt(i)) % 4294967291
  return head ? h.toString(36) : ''
}
export const pickForReply = (list: Shown[], text: string): Shown | null => {
  const print = fingerprint(text)
  return (print && list.find(s => s.reply === print)) || null
}

const CHATS = 12
const BARS = 24
/** The latest chats, newest first. */
export function chatsOf(entries: Entry[]): PastChat[] {
  const by = new Map<string, Entry[]>()
  for (const x of entries) if (x.chat) by.set(x.chat, [...(by.get(x.chat) ?? []), x])
  return [...by.entries()]
    .map(([chat, xs]) => ({
      chat,
      title: (xs.find(x => x.kind === 'chat') ?? xs[0])?.text ?? '',
      time: xs.at(-1)?.time ?? 0,
      hidden: Math.max(0, xs.length - BARS),
      bars: xs.slice(-BARS).map(x => ({ model: x.model, effort: x.effort, isSubagent: x.kind === 'subagent' })),
    }))
    .sort((a, b) => b.time - a.time)
    .slice(0, CHATS)
}
export const countOf = (chats: PastChat[], model: string) => chats.reduce((n, c) => n + c.bars.filter(b => b.model === model).length, 0)
