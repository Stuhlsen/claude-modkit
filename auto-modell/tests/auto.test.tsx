import { expect, mock, test } from 'claude-code/testing'

import { auswerten, befund } from '../hooks/auswertung'
import { verdeckt, type Eintrag } from '../hooks/tagebuch'
import { effortAus, eigeneWorte, kannEffortWechseln, lies, listenpreis, modellAus, type Urteil } from '../hooks/logik'

const urteil = (x: Partial<Urteil> = {}): Urteil => ({ modell: 'sonnet', effort: 'medium', istKlar: true, istNachgehakt: false, sicher: 0.9, grund: 'x', ...x })
const antwort = (model: string, effort: string, rest: object = {}) => JSON.stringify({ model, effort, clear: true, redo: false, sure: 0.9, reason: 'Testgrund', ...rest })
const NUTZUNG = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

/** The engine beneath the mod: what the judge answers, what the app is set to, what each request went out as. */
function welt(on: any, start: { antwort?: string | null; modell?: string; verlauf?: any[]; store?: Record<string, unknown> } = {}) {
  const w = { antwort: start.antwort === undefined ? antwort('sonnet', 'low') : start.antwort, modell: start.modell ?? 'claude-opus-5-6', verlauf: start.verlauf ?? [], agenten: [] as any[], fragen: [] as any[], schritte: [] as any[], starts: [] as any[], toasts: [] as string[] }
  mock.clock(on, { now: 1000 })
  mock.store(on, start.store ?? {})
  on('command.register', () => ({ value: { command: 'auto-modell' } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.model', () => ({ value: w.modell }))
  on('session.id', () => ({ value: 's1' }))
  on('session.messages', () => ({ value: w.verlauf }))
  on('agent.list', () => ({ value: w.agenten }))
  on('ui.toast', (_: any, e: any) => { w.toasts.push(e.text ?? String(e)); return { value: undefined } })
  on('model.complete', (_: any, e: any) => {
    w.fragen.push(e)
    return { value: w.antwort === null ? { isAnswered: false, reason: 'aborted', usage: NUTZUNG } : { isAnswered: true, text: w.antwort, usage: NUTZUNG } }
  })
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer ?? '' }))
  on('agent.spawn', (_: any, e: any) => { w.starts.push(e); return { model: e.model ?? e.parentModel, agentId: 'a1' } })
  on('turn.step', async function* (_: any, e: any) {
    w.schritte.push(e)
    yield { kind: 'stop', stopReason: 'end_turn', usage: null }
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  return w
}
const starte = ($: any) => $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
const sende = ($: any, text: string, rest: object = {}) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' }, ...rest })
async function schritt($: any, rest: object = {}) {
  const s = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-6', effort: 'high', messageCount: 1, ...rest })
  for await (const _ of s) void _
}
const letzter = (w: any) => w.schritte.at(-1)

test('Logik: Grenzen, Unsicherheit und Obergrenze', () => {
  expect(effortAus(urteil({ effort: 'max' }), 'low', 'xhigh')).toBe('xhigh')
  expect(effortAus(urteil({ effort: 'low', sicher: 0.4 }), 'low', 'xhigh')).toBe('medium')
  expect(effortAus(urteil({ effort: 'high', sicher: 0.4 }), 'low', 'xhigh')).toBe('high')
  expect(modellAus(urteil({ modell: 'fable' }), 'opus', 'sonnet')).toBe('opus')
  expect(modellAus(urteil({ modell: 'haiku' }), 'opus', 'sonnet')).toBe('sonnet')
  expect(modellAus(urteil({ modell: 'haiku', sicher: 0.5 }), 'opus', 'sonnet')).toBe('opus')
  expect(modellAus(urteil({ modell: 'haiku' }), 'haiku', 'sonnet')).toBe('haiku')
})

test('Logik: Effort-Wechsel nur wo der Cache hält', () => {
  for (const id of ['claude-opus-5-6', 'claude-opus-5', 'claude-sonnet-5-6[1m]', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-opus-6', 'sonnet', 'opus[1m]']) expect(kannEffortWechseln(id)).toBe(true)
  for (const id of ['claude-opus-4-8', 'claude-sonnet-5', 'claude-fable-5', 'claude-haiku-4-5-20251001', 'gpt-x']) expect(kannEffortWechseln(id)).toBe(false)
})

test('Logik: Antworten lesen, App-Blöcke entfernen, Preis', () => {
  expect(lies('```json\n' + antwort('opus', 'high') + '\n```')?.modell).toBe('opus')
  expect(lies('{"model":"gpt","effort":"high"}')).toBe(null)
  expect(lies('kaputt')).toBe(null)
  expect(eigeneWorte('<system-reminder>viel Text</system-reminder>\nHallo')).toBe('Hallo')
  expect(listenpreis({ model: 'claude-opus-5-6', input_tokens: 0, output_tokens: 1_000_000 })).toBe(20)
})

test('erster Prompt legt Modell und Effort fest, danach wechselt nur der Effort', async ($, on) => {
  const w = welt(on)
  await starte($)
  await sende($, 'Schreib Tests für date.ts')
  await schritt($)
  expect(letzter(w).model).toBe('sonnet')
  expect(letzter(w).effort).toBe('low')
  w.antwort = antwort('haiku', 'medium')
  await sende($, 'und jetzt die Doku')
  await schritt($, { turnId: 't2' })
  expect(letzter(w).model).toBe('sonnet')
  expect(letzter(w).effort).toBe('medium')
})

test('schwerere Aufgabe später: nur ein Vorschlag, Wechsel erst auf Befehl', async ($, on) => {
  const w = welt(on)
  await starte($)
  await sende($, 'Schreib Tests')
  w.antwort = antwort('opus', 'high')
  await sende($, 'Finde den sporadischen Datenverlust')
  await schritt($)
  expect(letzter(w).model).toBe('sonnet')
  await ($ as any).command.run({ command: 'auto-modell', args: 'wechseln' })
  await schritt($)
  expect(letzter(w).model).toBe('claude-opus-5-6')
})

test('Begrüßung legt noch kein Modell fest', async ($, on) => {
  const w = welt(on, { antwort: antwort('haiku', 'low', { clear: false }) })
  await starte($)
  await sende($, 'hi')
  await schritt($)
  expect(letzter(w).model).toBe('claude-opus-5-6')
  w.antwort = antwort('sonnet', 'medium')
  w.verlauf = [{ role: 'user', text: 'hi', toolUses: [] }, { role: 'assistant', text: 'Hallo!', toolUses: [] }]
  await sende($, 'Schreib Tests')
  await schritt($, { turnId: 't2' })
  expect(letzter(w).model).toBe('sonnet')
})

test('fortgesetzter Chat behält das Modell der App', async ($, on) => {
  const w = welt(on, { verlauf: [{ role: 'user', text: 'alt', toolUses: [] }, { role: 'assistant', text: 'Antwort', toolUses: [] }] })
  await starte($)
  await sende($, 'Schreib Tests')
  await schritt($)
  expect(letzter(w).model).toBe('claude-opus-5-6')
  expect(letzter(w).effort).toBe('low')
})

test('Wahl in der App hat Vorrang: Modell und Effort', async ($, on) => {
  const w = welt(on)
  await starte($)
  await sende($, 'Schreib Tests')
  await schritt($)
  await schritt($, { turnId: 't2', effort: 'max' })
  expect(letzter(w).effort).toBe('max')
  w.modell = 'claude-fable-5-2'
  await sende($, 'weiter')
  await schritt($, { turnId: 't3', model: 'claude-fable-5-2', effort: 'max' })
  expect(letzter(w).model).toBe('claude-fable-5-2')
  await ($ as any).command.run({ command: 'auto-modell', args: 'an' })
  await schritt($, { turnId: 't4', model: 'claude-fable-5-2', effort: 'max' })
  expect(letzter(w).effort).toBe('low')
})

test('ohne Einschätzung bleibt alles wie in der App', async ($, on) => {
  const w = welt(on)
  await starte($)
  await sende($, 'Schreib Tests')
  w.antwort = null
  await sende($, 'noch was')
  await schritt($)
  expect(letzter(w).effort).toBe('high')
})

test('Hintergrundmeldung erbt keinen niedrigen Effort', async ($, on) => {
  const w = welt(on)
  await starte($)
  await sende($, 'danke')
  await $.prompt.submit({ text: 'fertig', wait: false, origin: { kind: 'task-notification' } })
  await schritt($)
  expect(letzter(w).effort).toBe('high')
  expect(w.fragen.length).toBe(1)
})

test('Nachricht mitten im Lauf hebt den Effort nur an', async ($, on) => {
  const w = welt(on, { antwort: antwort('opus', 'high') })
  await starte($)
  await sende($, 'schwer')
  w.antwort = antwort('haiku', 'low')
  await sende($, 'ach ja, danke', { turnId: 't1' })
  await schritt($, { index: 1 })
  expect(letzter(w).effort).toBe('high')
})

test('aus heißt aus, auch nach einem Neustart', async ($, on) => {
  const w = welt(on, { store: { istAn: false } })
  await starte($)
  await sende($, 'Schreib Tests')
  await schritt($)
  expect(w.fragen.length).toBe(0)
  expect(letzter(w).model).toBe('claude-opus-5-6')
  expect(letzter(w).effort).toBe('high')
})

const START = { tool_use_id: 'u1', prompt: 'Liste alle Dateien', description: 'Dateien listen', subagentType: 'general-purpose', provider: { plugin: 'engine', tier: 'core' }, parentModel: 'claude-opus-5-6', background: true, fork: false }

test('Subagent bekommt eigenes Modell und eigenen Effort', async ($, on) => {
  const w = welt(on, { antwort: antwort('haiku', 'low') })
  await starte($)
  await ($ as any).agent.spawn(START)
  expect(w.starts[0].model).toBe('haiku')
  w.agenten = [{ id: 'a1', description: 'Dateien listen' }]
  await schritt($, { agentId: 'a1', model: 'claude-haiku-5-5' })
  expect(letzter(w).effort).toBe('low')
  expect(letzter(w).model).toBe('claude-haiku-5-5')
})

test('Subagent: genanntes Modell, eigener Effort und Forks bleiben unberührt', async ($, on) => {
  const w = welt(on, { antwort: antwort('haiku', 'low') })
  await starte($)
  await ($ as any).agent.spawn({ ...START, model: 'opus' })
  expect(w.starts[0].model).toBe('opus')
  w.agenten = [{ id: 'a1', description: 'Dateien listen', effort: 'xhigh' }]
  await schritt($, { agentId: 'a1', effort: 'xhigh' })
  expect(letzter(w).effort).toBe('xhigh')
  const vorher = w.fragen.length
  await ($ as any).agent.spawn({ ...START, fork: true })
  expect(w.fragen.length).toBe(vorher)
})

test('Fußzeile zeigt die Wahl und schaltet um', async ($, on) => {
  welt(on)
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await starte($)
  await sende($, 'Schreib Tests')
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ plugin: 'auto-modell', component: 'SessionMode', surface, props: { modes: [] } } as any)
    expect((await ui.find({ key: 'schalter' } as any) as any)?.props?.label ?? (await ui.find({ key: 'schalter' } as any))?.text).toMatch(/Sonnet · Niedrig/)
    await ui.unmount()
  }
})

const befehl = async ($: any, args: string) => (await $.command.run({ command: 'auto-modell', args })).text as string
const ende = ($: any, rest: object = {}) => $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer', turnId: 't1', ...rest })
const VERBRAUCH = { model: 'claude-sonnet-5-6', input_tokens: 1_000_000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

test('Tagebuch: Zugangsdaten werden verdeckt', () => {
  expect(verdeckt('nimm beispiel-abcdefghijklmnop0123456789 bitte')).toBe('nimm [verdeckt] bitte')
  expect(verdeckt('passwort: Geheim123 und los')).toBe('passwort: [verdeckt] und los')
  expect(verdeckt('Schreib Tests für date.ts')).toBe('Schreib Tests für date.ts')
})

test('Tagebuch: eigene Bewertung mit Notiz, Verbrauch und Vergleich', async ($, on) => {
  welt(on)
  await starte($)
  expect(await befehl($, 'zu-schwach')).toMatch(/noch keine/)
  await sende($, 'Schreib Tests')
  await schritt($)
  await ende($, { usage: VERBRAUCH })
  expect(await befehl($, 'zu-schwach Fehler übersehen')).toMatch(/Sonnet · Niedrig war zu schwach/)
  const a = await befehl($, 'auswertung')
  expect(a).toMatch(/Fehlgriffe bei Nachrichten: 1/)
  expect(a).toMatch(/Fehler übersehen/)
  expect(a).toMatch(/4\.00 \$ statt 2\.00 \$/)
})

test('Tagebuch: Nachhaken und Abbruch zählen zur vorigen Einschätzung', async ($, on) => {
  const w = welt(on)
  await starte($)
  await sende($, 'erste Aufgabe')
  await ende($)
  w.antwort = antwort('sonnet', 'high', { redo: true })
  await sende($, 'stimmt nicht')
  await ende($, { isAborted: true, reason: 'aborted' })
  const p = (await befehl($, 'protokoll')).split('\n')
  expect(p[0]).toMatch(/erste Aufgabe.*nachgehakt/)
  expect(p[1]).toMatch(/stimmt nicht.*abgebrochen/)
  expect(p[1]).not.toMatch(/nachgehakt/)
})

test('Tagebuch: Wechsel in der App wird mit Richtung vermerkt', async ($, on) => {
  const w = welt(on)
  await starte($)
  await sende($, 'erste Aufgabe')
  await schritt($)
  await sende($, 'zweite Aufgabe')
  await schritt($, { turnId: 't2', effort: 'max' })
  w.modell = 'claude-fable-5-2'
  await sende($, 'dritte Aufgabe')
  const p = (await befehl($, 'protokoll')).split('\n')
  expect(p[0]).not.toMatch(/\[/)
  expect(p[1]).toMatch(/Effort erhöht, größeres Modell gewählt/)
})

test('Tagebuch: Ausfall wird gezählt, ist aber kein Fehlgriff', async ($, on) => {
  welt(on, { antwort: null })
  await starte($)
  await sende($, 'Schreib Tests')
  expect(await befehl($, 'auswertung')).toMatch(/Ohne Antwort von Haiku: 1 \(100 %\)/)
  expect(await befehl($, 'zu-stark')).toMatch(/noch keine/)
})

test('Tagebuch: Verbrauch der Subagents, auch wenn das Ende vor dem Start gemeldet wird', async ($, on) => {
  welt(on, { antwort: antwort('haiku', 'low') })
  await starte($)
  await ende($, { agentId: 'a1', usage: VERBRAUCH })
  await ($ as any).agent.spawn(START)
  await ende($, { agentId: 'a1', usage: VERBRAUCH })
  expect(await befehl($, 'auswertung')).toMatch(/Subagents 4\.00 \$/)
})

test('Tagebuch: altes Protokoll wird übernommen, Einträge über 90 Tage fallen weg', async ($, on) => {
  const alt = { zeit: 1000, art: 'chat', text: 'von früher', modell: 'Sonnet', effort: 'low', grund: 'g', sicher: 0.9, ms: 5 }
  welt(on, { store: { protokoll: [alt], 'tag:1969-01-01': [{ ...alt, id: '0-x', text: 'uralt', chat: '', regeln: 1 }] } })
  await starte($)
  const p = await befehl($, 'protokoll')
  expect(p).toMatch(/von früher/)
  expect(p).not.toMatch(/uralt/)
  await starte($)
  expect((await befehl($, 'protokoll')).split('\n').length).toBe(1)
})

test('Auswertung: deine Bewertung geht vor, auffällige Wahl wird markiert', () => {
  const e = (x: Partial<Eintrag> = {}): Eintrag => ({ id: '1-a', zeit: 1000, chat: 's', art: 'chat', text: 't', modell: 'Sonnet', effort: 'low', grund: 'g', sicher: 0.9, ms: 1, regeln: 2, ...x })
  expect(befund(e({ rueckmeldung: 'zu-stark', signale: ['modell-hoch'] }))).toBe('stark')
  expect(befund(e({ signale: ['nachgehakt'] }))).toBe('hinweis')
  expect(befund(e({ signale: ['vorschlag-angenommen'] }))).toBe(null)
  const viele = [...Array(8)].map(() => e())
  expect(auswerten([...viele, e({ rueckmeldung: 'zu-schwach' }), e({ rueckmeldung: 'zu-schwach' })])).toMatch(/! Chat {2}Sonnet · Niedrig: 10x, zu schwach 2/)
  expect(auswerten(viele)).not.toMatch(/! Chat/)
  expect(auswerten([])).toBe('Noch keine Daten.')
})

test('Meldungen der App werden weder eingeschätzt noch protokolliert', async ($, on) => {
  const w = welt(on)
  await starte($)
  await sende($, '<system-reminder>Notiz</system-reminder>\n<side-sessions-event>None of the sessions is working</side-sessions-event>')
  await schritt($)
  expect(w.fragen.length).toBe(0)
  expect(letzter(w).effort).toBe('high')
  expect(await befehl($, 'protokoll')).toMatch(/Noch keine/)
})
