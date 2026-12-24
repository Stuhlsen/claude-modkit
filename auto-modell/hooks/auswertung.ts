import { EFFORT_NAME, SICHER } from './logik'
import type { Eintrag, Signal } from './tagebuch'
import type { Effort } from '../types'

export const effortName = (e: string) => EFFORT_NAME[e as Effort] ?? e
export const wahlVon = (x: Eintrag) => `${x.art === 'helfer' ? 'Subagent' : 'Chat'}  ${x.modell} · ${effortName(x.effort)}`

const SIGNAL_NAME: Record<Signal, string> = {
  'modell-hoch': 'größeres Modell gewählt',
  'modell-runter': 'kleineres Modell gewählt',
  'effort-hoch': 'Effort erhöht',
  'effort-runter': 'Effort gesenkt',
  'vorschlag-angenommen': 'Vorschlag angenommen',
  nachgehakt: 'nachgehakt',
  abgebrochen: 'abgebrochen',
}
export const zeichen = (x: Eintrag) => [x.rueckmeldung, ...(x.signale ?? []).map(s => SIGNAL_NAME[s]), x.notiz && `„${x.notiz}“`].filter(Boolean).join(', ')

/** The person's word decides; without one, what they changed; a repeat or an interrupt is only a hint. */
export function befund(x: Eintrag): 'schwach' | 'stark' | 'hinweis' | null {
  if (x.rueckmeldung) return x.rueckmeldung === 'zu-schwach' ? 'schwach' : 'stark'
  const s = x.signale ?? []
  if (s.includes('modell-hoch') || s.includes('effort-hoch')) return 'schwach'
  if (s.includes('modell-runter') || s.includes('effort-runter')) return 'stark'
  return s.includes('nachgehakt') || s.includes('abgebrochen') ? 'hinweis' : null
}

const prozent = (n: number, von: number) => `${von ? Math.round((100 * n) / von) : 0} %`
const datum = (zeit: number) => new Date(zeit).toISOString().slice(5, 10)

/** From this many picks on a rate says something; below, it is a handful of cases. */
const GENUG = 10
function gruppen(liste: Eintrag[], nach: (x: Eintrag) => string): string[] {
  const g = new Map<string, Eintrag[]>()
  for (const x of liste) g.set(nach(x), [...(g.get(nach(x)) ?? []), x])
  return [...g].sort((a, b) => b[1].length - a[1].length).map(([name, xs]) => {
    const n = (b: ReturnType<typeof befund>) => xs.filter(x => befund(x) === b).length
    const daneben = n('schwach') + n('stark')
    const auffaellig = xs.length >= GENUG && daneben / xs.length >= 0.2
    return `${auffaellig ? '! ' : '  '}${name}: ${xs.length}x, zu schwach ${n('schwach')}, zu stark ${n('stark')}, Hinweise ${n('hinweis')}`
  })
}

export function auswerten(alle: Eintrag[]): string {
  const erster = alle[0]
  if (!erster) return 'Noch keine Daten.'
  const liste = alle.filter(x => !x.ausfall)
  const chats = liste.filter(x => x.art === 'chat')
  const ausfaelle = alle.length - liste.length
  const daneben = chats.filter(x => befund(x) === 'schwach' || befund(x) === 'stark')
  const mittel = liste.length ? Math.round(liste.reduce((s, x) => s + x.ms, 0) / liste.length) : 0
  const summe = (xs: Eintrag[], f: (x: Eintrag) => number | undefined) => xs.reduce((s, x) => s + (f(x) ?? 0), 0)
  const vergleichbar = chats.filter(x => x.preis !== undefined && x.ohne !== undefined)
  const faelle = alle.filter(x => befund(x) !== null).slice(-12)
  return [
    `Zeitraum ${datum(erster.zeit)} bis ${datum(alle.at(-1)?.zeit ?? erster.zeit)}: ${chats.length} Nachrichten, ${liste.length - chats.length} Subagents`,
    `Ohne Antwort von Haiku: ${ausfaelle} (${prozent(ausfaelle, alle.length)}), Einschätzung im Mittel ${mittel} ms`,
    `Fehlgriffe bei Nachrichten: ${daneben.length} (${prozent(daneben.length, chats.length)})`,
    chats.length < 50 ? 'Noch wenige Daten: Die Quoten sind erst ab etwa 50 Nachrichten aussagekräftig.' : '',
    '',
    'Nach Wahl (! = auffällig):',
    ...gruppen(chats, wahlVon),
    '',
    'Nach Sicherheit der Einschätzung:',
    ...gruppen(chats, x => (x.sicher < SICHER ? 'unsicher' : 'sicher')),
    '',
    'Nach Version der Regeln:',
    ...gruppen(chats, x => `Regeln ${x.regeln}`),
    '',
    'Verbrauch zu API-Listenpreisen (zum Vergleichen, keine Rechnung):',
    `  Nachrichten ${summe(chats, x => x.preis).toFixed(2)} $, Subagents ${summe(liste.filter(x => x.art === 'helfer'), x => x.preis).toFixed(2)} $`,
    vergleichbar.length ? `  Dieselben Tokens auf dem Modell der App: ${summe(vergleichbar, x => x.ohne).toFixed(2)} $ statt ${summe(vergleichbar, x => x.preis).toFixed(2)} $ (grobe Schätzung, ohne Effort und Subagents)` : '',
    ...(faelle.length ? ['', 'Letzte auffällige Fälle:', ...faelle.map(x => `  ${datum(x.zeit)}  ${wahlVon(x)}  „${x.text}“: ${zeichen(x)}`)] : []),
  ].filter((z, i, a) => z !== '' || (i > 0 && a[i - 1] !== '')).join('\n')
}
