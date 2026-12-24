import type { EngineInterface } from 'claude-code'

/** What showed, without the person being asked, that a pick may have been off. */
export type Signal = 'modell-hoch' | 'modell-runter' | 'effort-hoch' | 'effort-runter' | 'vorschlag-angenommen' | 'nachgehakt' | 'abgebrochen'
export type Rueckmeldung = 'zu-schwach' | 'zu-stark'
export type Eintrag = {
  id: string
  zeit: number
  /** The session's id, so a case can be looked up in its transcript later. */
  chat: string
  art: 'chat' | 'helfer'
  text: string
  modell: string
  effort: string
  grund: string
  sicher: number
  ms: number
  regeln: number
  /** The judge gave no answer: the app's settings held. */
  ausfall?: boolean
  vorschlag?: string
  preis?: number
  /** The same tokens at the app model's list price. */
  ohne?: number
  signale?: Signal[]
  rueckmeldung?: Rueckmeldung
  notiz?: string
}

const TAG_MS = 86_400_000
const TAGE = 90
/** The store holds 4 MiB in all; pruning below that leaves room for a busy day. */
const PLATZ = 3_000_000
const VOR = 'tag:'
const tagVon = (zeit: number) => VOR + new Date(zeit).toISOString().slice(0, 10)
export const neueId = (zeit: number) => `${zeit}-${Math.random().toString(36).slice(2, 8)}`
const zeitVon = (id: string) => Number(id.split('-')[0])

/** Masks what looks like a credential; the engine's own mask runs first where this version has one. */
export const verdeckt = (text: string) =>
  text
    .replace(/((?:passwor[dt]|kennwort|token|secret|api[-_ ]?key)\s*(?:[:=]|ist|is|lautet)\s*)\S+/gi, '$1[verdeckt]')
    .replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{24,}/gi, '[verdeckt]')
export async function auszug($: EngineInterface, text: string, max: number): Promise<string> {
  // masked before it is cut: half a key is not recognised as one
  const anfang = text.replace(/\s+/g, ' ').trim().slice(0, 4000)
  const maskiert = await Promise.resolve().then(() => $.session.redact(anfang)).catch(() => anfang)
  return verdeckt(maskiert).slice(0, max)
}

const alsListe = (v: unknown): Eintrag[] => (Array.isArray(v) ? (v as Eintrag[]) : [])

// one after the other here; against other sessions the version guards the day
let schreibt: Promise<unknown> = Promise.resolve()
async function schreibe($: EngineInterface, tag: string, fn: (alt: Eintrag[]) => Eintrag[]) {
  for (let versuch = 0; versuch < 6; versuch++) {
    const gehalten: unknown = await $.store.get(tag, { isVersioned: true })
    // older versions know no versions: they hand back the bare value
    if (gehalten === undefined || Array.isArray(gehalten)) return void (await $.store.set(tag, fn(alsListe(gehalten))))
    const { value, version } = gehalten as { value?: unknown; version: number }
    const r = await $.store.set(tag, fn(alsListe(value)), { ifVersion: version })
    if (r?.isSet !== false) return
  }
}
function reihe($: EngineInterface, tag: string, fn: (alt: Eintrag[]) => Eintrag[]) {
  schreibt = schreibt.then(() => schreibe($, tag, fn)).catch(() => undefined)
  return schreibt
}

export function notiere($: EngineInterface, e: Eintrag) {
  return reihe($, tagVon(e.zeit), alt => [...alt, e])
}
export function ergaenze($: EngineInterface, id: string, fn: (e: Eintrag) => Eintrag) {
  return reihe($, tagVon(zeitVon(id)), alt => alt.map(x => (x.id === id ? fn(x) : x)))
}

export async function lade($: EngineInterface, seitTagen = TAGE): Promise<Eintrag[]> {
  const ab = tagVon((await $.clock.now()) - seitTagen * TAG_MS)
  const tage = (await $.store.keys().catch(() => [] as string[])).filter(k => k.startsWith(VOR) && k >= ab).sort()
  const listen = await Promise.all(tage.map(k => $.store.get(k).catch(() => null)))
  return listen.flatMap(alsListe)
}

/** The last judged message of this chat, today's or yesterday's. */
export async function letzter($: EngineInterface, chat: string): Promise<Eintrag | undefined> {
  await schreibt
  const e = (await lade($, 1)).filter(x => x.chat === chat && x.art === 'chat').at(-1)
  // nothing was picked there, so there is nothing to judge
  return e?.ausfall ? undefined : e
}
export const mitSignal = (e: Eintrag, s: Signal): Eintrag => (e.signale?.includes(s) ? e : { ...e, signale: [...(e.signale ?? []), s] })
export async function markiere($: EngineInterface, chat: string, s: Signal) {
  const e = await letzter($, chat).catch(() => undefined)
  if (e) await ergaenze($, e.id, x => mitSignal(x, s))
}

/** Once a day: takes over the first version's list, drops what is older than 90 days or over the space. */
export async function raeumeAuf($: EngineInterface) {
  const jetzt = await $.clock.now()
  const gehalten: unknown = await $.store.get('protokoll', { isVersioned: true })
  const nackt = gehalten === undefined || Array.isArray(gehalten)
  const { value, version } = nackt ? { value: gehalten, version: 0 } : (gehalten as { value?: unknown; version: number })
  if (Array.isArray(value)) {
    // several chats may start at once: only the one whose delete counts takes the list over
    const r = nackt ? await $.store.delete('protokoll') : await $.store.delete('protokoll', { ifVersion: version })
    const istMeins = (r as { isDeleted?: boolean } | undefined)?.isDeleted !== false
    for (const x of istMeins ? (value as Eintrag[]) : []) await notiere($, { ...x, id: neueId(x.zeit), chat: '', regeln: 1 })
  }
  const heute = tagVon(jetzt)
  if ((await $.store.get('geraeumt')) === heute) return
  await $.store.set('geraeumt', heute)
  const grenze = tagVon(jetzt - TAGE * TAG_MS)
  let platz = 0
  for (const k of (await $.store.keys()).filter(x => x.startsWith(VOR)).sort().reverse()) {
    platz += JSON.stringify((await $.store.get(k)) ?? '').length
    if (k < grenze || (platz > PLATZ && k !== heute)) await $.store.delete(k)
  }
}
