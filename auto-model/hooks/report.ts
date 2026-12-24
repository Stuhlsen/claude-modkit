import { SURE } from './logic'
import type { Entry } from './log'
import type { Texts } from './texts'
import type { Effort } from '../types'

export const effortName = (t: Texts, e: string) => t.effort[e as Effort] ?? (e === 'hand' ? t.byHand : t.asInApp)
export const pickOf = (t: Texts, x: Entry) => `${x.model} · ${effortName(t, x.effort)}`
export const pickLine = (t: Texts, x: Entry) => `${x.kind === 'subagent' ? t.subagent : t.chat}  ${pickOf(t, x)}`
export const ratingName = (t: Texts, r: Entry['rating']) => (r === 'too-weak' ? t.tooWeak : t.tooStrong)
export const remarks = (t: Texts, x: Entry) => [x.rating && ratingName(t, x.rating), ...(x.marks ?? []).map(m => t.marks[m]), x.note && `"${x.note}"`].filter(Boolean).join(', ')

/** The person's word decides; without one, what they changed; a repeat or an interrupt is only a hint. */
export function finding(x: Entry): 'weak' | 'strong' | 'hint' | null {
  if (x.rating) return x.rating === 'too-weak' ? 'weak' : 'strong'
  const m = x.marks ?? []
  if (m.includes('model-up') || m.includes('effort-up')) return 'weak'
  if (m.includes('model-down') || m.includes('effort-down')) return 'strong'
  return m.includes('redo') || m.includes('aborted') ? 'hint' : null
}

const percent = (n: number, of: number) => `${of ? Math.round((100 * n) / of) : 0} %`
const date = (time: number) => new Date(time).toISOString().slice(0, 10)

/** From this many picks on a rate says something; below, it is a handful of cases. */
const ENOUGH = 10
function groups(t: Texts, list: Entry[], by: (x: Entry) => string): string[] {
  const g = new Map<string, Entry[]>()
  for (const x of list) g.set(by(x), [...(g.get(by(x)) ?? []), x])
  return [...g]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([name, xs]) => {
      const n = (f: ReturnType<typeof finding>) => xs.filter(x => finding(x) === f).length
      const standsOut = xs.length >= ENOUGH && (n('weak') + n('strong')) / xs.length >= 0.2
      return `${standsOut ? '! ' : '  '}${name}: ${t.group(xs.length, n('weak'), n('strong'), n('hint'))}`
    })
}

export function report(t: Texts, all: Entry[]): string {
  const first = all[0]
  if (!first) return t.noData
  const list = all.filter(x => !x.isOutage)
  const chats = list.filter(x => x.kind === 'chat')
  const outages = all.length - list.length
  const misses = chats.filter(x => finding(x) === 'weak' || finding(x) === 'strong').length
  const mean = list.length ? Math.round(list.reduce((s, x) => s + x.ms, 0) / list.length) : 0
  const sum = (xs: Entry[], f: (x: Entry) => number | undefined) => xs.reduce((s, x) => s + (f(x) ?? 0), 0).toFixed(2)
  const comparable = chats.filter(x => x.price !== undefined && x.priceOnAppModel !== undefined)
  const cases = all.filter(x => finding(x) !== null).slice(-12)
  return [
    t.period(date(first.time), date(all.at(-1)?.time ?? first.time), chats.length, list.length - chats.length),
    t.outages(outages, percent(outages, all.length), mean),
    t.misses(misses, percent(misses, chats.length)),
    chats.length < 50 ? t.fewData : '',
    '',
    t.byPick,
    ...groups(t, chats, x => pickLine(t, x)),
    '',
    t.bySureness,
    ...groups(t, chats, x => (x.sure < SURE ? t.unsure : t.sure)),
    '',
    t.byRules,
    ...groups(t, chats, x => `${t.rules} ${x.rules}`),
    '',
    t.use,
    `  ${t.useLine(sum(chats, x => x.price), sum(list.filter(x => x.kind === 'subagent'), x => x.price))}`,
    comparable.length ? `  ${t.compare(sum(comparable, x => x.priceOnAppModel), sum(comparable, x => x.price))}` : '',
    ...(cases.length ? ['', t.lastCases, ...cases.map(x => `  ${date(x.time)}  ${pickLine(t, x)}  "${x.text}": ${remarks(t, x)}`)] : []),
  ].filter((z, i, a) => z !== '' || (i > 0 && a[i - 1] !== '')).join('\n')
}
