import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Chat, Effort, Modell } from '../types'
import { auswerten, effortName, wahlVon, zeichen } from './auswertung'
import {
  alias, effortAus, EFFORT_NAME, EFFORTS, eigeneWorte, FAELLE, familie, frage, gekuerzt, istVonApp, kannEffortWechseln, lies, listenpreis,
  MODELL_NAME, modellAus, ohneFenster, rang, REGELN, RICHTER, SCHEMA, SICHER, type Urteil, type Verbrauch,
} from './logik'
import { auszug, ergaenze, lade, letzter, markiere, mitSignal, neueId, notiere, raeumeAuf, type Rueckmeldung } from './tagebuch'

const LEER: Chat = {
  modell: null, istEntschieden: false, effort: null, grund: '', prompts: 0, appModell: '', appEffort: '', istEffortVonHand: false, vorschlag: null, prueft: false,
}
const chat = atom({ plugin: 'auto-modell', key: 'chat' } as const, LEER, { shape: 'chat-1' })
const istAn = atom({ plugin: 'auto-modell', key: 'istAn' } as const, true)

const PERSON = new Set(['composer', 'bridge', 'sdk'])
const RICHTER_MS = 6000
/** After this many prompts a chat that never showed what it is about stays on the app's model. */
const OFFEN_BIS = 3

async function urteile($: EngineInterface, text: string, verlauf: string, art: 'chat' | 'helfer'): Promise<Urteil | null> {
  const r = await $.model
    .complete({ model: 'haiku', system: RICHTER, prompt: frage(text, verlauf, art), maxTokens: 300, effort: 'low', schema: SCHEMA, timeoutMs: RICHTER_MS })
    .catch(() => null)
  return r?.isAnswered ? lies(r.text) : null
}

/** The last exchange, the reply by its end: that is where a question or a proposal sits. */
async function verlauf($: EngineInterface): Promise<{ text: string; hatAntwort: boolean }> {
  const gelesen = await $.session.messages().catch((err: unknown) => ($.ui.log(`Verlauf nicht lesbar: ${String(err)}`), null))
  const zeilen = gelesen ?? []
  const letzte = (rolle: 'user' | 'assistant') => [...zeilen].reverse().find(m => m.role === rolle && eigeneWorte(m.text))
  const nutzer = letzte('user')
  const antwort = letzte('assistant')
  return {
    // unread, the chat may be long: then it keeps the app's model
    hatAntwort: gelesen === null || zeilen.some(m => m.role === 'assistant'),
    text: [nutzer && `User: ${gekuerzt(eigeneWorte(nutzer.text), 600)}`, antwort && `Assistant: ${eigeneWorte(antwort.text).slice(-1800)}`].filter(Boolean).join('\n\n'),
  }
}

async function schalte($: EngineInterface, an: boolean) {
  await update($, istAn, () => an)
  await $.store.set('istAn', an).catch(() => undefined)
  // turned on again, the effort the person set earlier in this chat no longer holds the mod back
  if (an) await update($, chat, c => ({ ...c, istEffortVonHand: false, appEffort: '' }))
}

async function wechsle($: EngineInterface): Promise<string> {
  const c = await read($, chat)
  if (!c.vorschlag) return 'Es gibt gerade keinen Vorschlag.'
  await markiere($, await sitzung($), 'vorschlag-angenommen')
  const zu = c.vorschlag
  await update($, chat, x => ({ ...x, vorschlag: null, istEntschieden: true, modell: zu === familie(x.appModell) ? null : zu }))
  return `Dieser Chat läuft ab der nächsten Nachricht auf ${MODELL_NAME[zu]}. Sie liest den Verlauf dabei einmal neu ein.`
}

async function status($: EngineInterface): Promise<string> {
  const c = await read($, chat)
  if (!(await read($, istAn))) return 'Die Automatik ist aus. /auto-modell an schaltet sie ein.'
  const app = familie(c.appModell)
  const modell = c.modell ?? app
  return [
    `Modell: ${modell ? MODELL_NAME[modell] : 'wie in der App'}${c.modell ? ' (automatisch gewählt)' : ' (App-Einstellung)'}`,
    `Effort: ${c.istEffortVonHand ? 'von dir in der App gewählt' : c.effort ? `${EFFORT_NAME[c.effort]} (automatisch)` : 'wie in der App'}`,
    c.grund && `Grund: ${c.grund}`,
    c.vorschlag && `Vorschlag: ${MODELL_NAME[c.vorschlag]}. /auto-modell wechseln übernimmt ihn.`,
    'Bewerten: zu-schwach oder zu-stark, gern mit kurzem Grund dahinter',
    'Weitere Befehle: an, aus, wechseln, protokoll, statistik, auswertung, test',
  ].filter(Boolean).join('\n')
}

async function protokoll($: EngineInterface): Promise<string> {
  const alle = (await lade($)).slice(-15)
  if (alle.length === 0) return 'Noch keine Entscheidungen protokolliert.'
  return alle
    .map(x => `${new Date(x.zeit).toISOString().slice(5, 16).replace('T', ' ')} UTC  ${wahlVon(x)}  ${x.grund}${x.ausfall ? '' : ` (${Math.round(x.sicher * 100)} %)`}  „${x.text}“${zeichen(x) ? `  [${zeichen(x)}]` : ''}`)
    .join('\n')
}

async function statistik($: EngineInterface): Promise<string> {
  const summe = new Map<string, { n: number; preis: number }>()
  for (const x of await lade($)) {
    const s = summe.get(wahlVon(x)) ?? { n: 0, preis: 0 }
    summe.set(wahlVon(x), { n: s.n + 1, preis: s.preis + (x.preis ?? 0) })
  }
  if (summe.size === 0) return 'Noch keine Daten.'
  return ['Anzahl und Verbrauch zu API-Listenpreisen (nur zum Vergleichen, keine Rechnung):', ...[...summe].map(([k, s]) => `${k}: ${s.n}x${s.preis > 0 ? `, ${s.preis.toFixed(2)} $` : ''}`)].join('\n')
}

async function sitzung($: EngineInterface): Promise<string> {
  return $.session.id().catch(() => '')
}

/** The person's own verdict on this chat's last pick, with a note if they gave one. */
async function melde($: EngineInterface, rueckmeldung: Rueckmeldung, notiz: string): Promise<string> {
  const e = await letzter($, await sitzung($))
  if (!e) return 'In diesem Chat gibt es noch keine Einschätzung, die du bewerten kannst.'
  const kurz = notiz ? await auszug($, notiz, 200) : ''
  await ergaenze($, e.id, x => ({ ...x, rueckmeldung, ...(kurz ? { notiz: kurz } : {}) }))
  return `Vermerkt: ${e.modell} · ${effortName(e.effort)} war ${rueckmeldung === 'zu-schwach' ? 'zu schwach' : 'zu stark'} für „${e.text}“.`
}

async function test($: EngineInterface): Promise<string> {
  const zeilen = await Promise.all(
    FAELLE.map(async f => {
      const von = await $.clock.now()
      const u = await urteile($, f.text, f.verlauf ?? '', 'chat')
      const ms = (await $.clock.now()) - von
      const passt = !!u && f.modelle.includes(u.modell) && f.efforts.includes(u.effort) && (f.klar === undefined || f.klar === u.istKlar) && (f.nachgehakt === undefined || f.nachgehakt === u.istNachgehakt)
      return { passt, zeile: `${passt ? '✓' : '✗'} ${u ? `${u.modell}/${u.effort} ${u.sicher}${u.istKlar ? '' : ' unklar'}${u.istNachgehakt ? ' nachgehakt' : ''} (${u.grund})` : 'keine Antwort'} ${ms} ms  „${f.text.slice(0, 60)}“${passt ? '' : `  erwartet ${f.modelle.join('|')}/${f.efforts.join('|')}`}` }
    }),
  )
  return [`${zeilen.filter(z => z.passt).length} von ${zeilen.length} passend`, ...zeilen.map(z => z.zeile)].join('\n')
}

// the effort picked for each subagent; null: leave it alone
const helfer = new Map<string, Effort | null>()
const geprueft = new Set<string>()
let wartend: { beschreibung: string; effort: Effort }[] = []
// a subagent's log entry; a run that ended before its spawn was answered leaves its price here
const helferEintrag = new Map<string, string>()
const offenerPreis = new Map<string, number>()
async function helferEffort($: EngineInterface, id: string): Promise<Effort | null> {
  const bekannt = helfer.get(id)
  if (bekannt !== undefined && geprueft.has(id)) return bekannt
  const zeile = (await $.agent.list().catch(() => [])).find(a => a.id === id)
  // its first request can come before the spawn has told its id: found by its description then
  const gefunden = bekannt ?? wartend.find(x => x.beschreibung === zeile?.description)?.effort ?? null
  // an effort set for this very agent (its definition's or the call's) stands
  const effort = zeile?.effort === undefined ? gefunden : null
  helfer.set(id, effort)
  geprueft.add(id)
  return effort
}

const wahl = <T extends string>(v: unknown, liste: readonly T[], sonst: T): T => liste.find(x => x === v) ?? sonst

export const register: Register = (on, options) => {
  const effortMin = wahl<Effort>(options?.effortMin, EFFORTS, 'low')
  const effortMax = wahl<Effort>(options?.effortMax, EFFORTS, 'xhigh')
  const chatMin = wahl<Modell>(options?.chatMin, ['haiku', 'sonnet', 'opus'], 'sonnet')
  const steuertHelfer = options?.helfer !== false

  // the judged prompt whose turn runs now, so its cost lands on its entry
  let laufend: string | null = null
  // a skill or command may carry an effort of its own: such a turn says nothing about the person's pick
  let istBefehl = false

  on('session.start', async ($, e, next) => {
    await update($, chat, c => ({ ...c, prueft: false }))
    const gespeichert = await $.store.get('istAn').catch(() => null)
    await update($, istAn, () => gespeichert !== false)
    await raeumeAuf($).catch(() => undefined)
    await $.command.register({ name: 'auto-modell', description: 'Automatische Wahl von Modell und Effort', argumentHint: 'an | aus | wechseln | zu-schwach | zu-stark | protokoll | statistik | auswertung | test' })
    return next(e)
  })

  on('command.run', { command: 'auto-modell' }, async ($, e) => {
    const [erstes = '', ...rest] = e.args.trim().split(/\s+/)
    const wort = erstes.toLowerCase()
    const text =
      wort === 'an' ? (await schalte($, true), 'Automatik ist an.')
      : wort === 'aus' ? (await schalte($, false), 'Automatik ist aus. Es gelten Modell und Effort aus der App.')
      : wort === 'wechseln' ? await wechsle($)
      : wort === 'protokoll' ? await protokoll($)
      : wort === 'statistik' ? await statistik($)
      : wort === 'auswertung' ? auswerten(await lade($))
      : wort === 'zu-schwach' || wort === 'zu-stark' ? await melde($, wort, rest.join(' '))
      : wort === 'test' ? await test($)
      : await status($)
    return { text, isTextDisplayOnly: true as const }
  })

  on('prompt.submit', async ($, e, next) => {
    if (!(await read($, istAn))) return next(e)
    const mitten = e.turnId !== undefined
    if (!PERSON.has(e.origin.kind) || e.isMeta || istVonApp(eigeneWorte(e.text))) {
      // a notification or a schedule starts work nobody judged: the last prompt's "low" must not carry over to it
      if (!mitten) {
        laufend = null
        await update($, chat, c => ({ ...c, effort: null, grund: '' }))
      }
      return next(e)
    }
    const text = e.command ? `/${e.command.name} ${e.command.args}`.trim() : eigeneWorte(e.text)
    if (!text && !e.attachments?.length) return next(e)
    if (!mitten) {
      istBefehl = e.command !== undefined
      laufend = null
    }

    const appModell = await $.session.model()
    const oben = familie(appModell)
    const vor = await verlauf($)
    const chatId = await sitzung($)
    const bisher = await read($, chat)
    const lief = bisher.modell ?? familie(bisher.appModell)
    if (lief && oben && lief !== oben && ohneFenster(bisher.appModell) !== ohneFenster(appModell)) await markiere($, chatId, rang(oben) > rang(lief) ? 'modell-hoch' : 'modell-runter')
    await update($, chat, c => {
      const neu = { ...c, prueft: true, appModell, prompts: c.prompts + 1 }
      // the person switched the model in the app: that is the chat's model now
      if (c.appModell && ohneFenster(c.appModell) !== ohneFenster(appModell)) return { ...neu, modell: null, istEntschieden: true, vorschlag: null }
      // a chat already under way (resumed, or the mod came later) has its cache on the app's model
      return c.prompts === 0 && vor.hatAntwort ? { ...neu, istEntschieden: true } : neu
    })
    const von = await $.clock.now()
    const anhang = e.attachments?.length ? `\n[${e.attachments.length} attachment(s), not shown to you]` : ''
    const u = await urteile($, text + anhang, vor.text, 'chat').catch(() => null)
    const jetzt = await $.clock.now()

    await update($, chat, c => {
      const neu = { ...c, prueft: false }
      // no answer: the app's own effort, never a leftover from the last prompt
      if (!u) return mitten ? neu : { ...neu, effort: null, grund: 'keine Einschätzung' }
      const effort = effortAus(u, effortMin, effortMax)
      // typed into a running turn it may only raise the effort: the task under way still needs what it had
      if (!mitten || c.effort === null || EFFORTS.indexOf(effort) > EFFORTS.indexOf(c.effort)) Object.assign(neu, { effort: mitten && c.effort === null ? null : effort, grund: u.grund })
      if (!oben || mitten) return neu
      if (!c.istEntschieden) {
        if (u.istKlar) {
          const m = modellAus(u, oben, chatMin)
          return { ...neu, istEntschieden: true, modell: m === oben ? null : m }
        }
        return { ...neu, istEntschieden: c.prompts >= OFFEN_BIS }
      }
      const auf = c.modell ?? oben
      return { ...neu, vorschlag: u.sicher >= SICHER && rang(u.modell) > rang(auf) ? u.modell : null }
    })
    const c = await read($, chat)
    if (u?.istNachgehakt) await markiere($, chatId, 'nachgehakt')
    const auf = c.modell ?? oben
    const id = neueId(jetzt)
    if (!mitten) laufend = id
    await notiere($, {
      id, zeit: jetzt, chat: chatId, art: 'chat', text: await auszug($, text, 60), modell: auf ? MODELL_NAME[auf] : appModell, effort: c.istEffortVonHand ? 'von Hand' : (c.effort ?? 'App'),
      grund: u?.grund ?? 'keine Einschätzung', sicher: u?.sicher ?? 0, ms: jetzt - von, regeln: REGELN, ...(u ? {} : { ausfall: true }), ...(c.vorschlag ? { vorschlag: MODELL_NAME[c.vorschlag] } : {}),
    })
    if (u && c.vorschlag) $.ui.toast(`Auto-Modell: ${MODELL_NAME[c.vorschlag]} würde besser passen (${u.grund}). /auto-modell wechseln übernimmt es.`)
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    // forks and teammates share a context or a role, a workflow or a plugin's agent brings its own settings
    const eigen = e.fork || e.isTeammate || e.workflow || e.resume || e.provider.plugin !== 'engine'
    const oben = familie(e.parentModel)
    if (!steuertHelfer || eigen || !oben || !(await read($, istAn))) return next(e)
    const von = await $.clock.now()
    const u = await urteile($, `${e.description}\n\n${e.prompt}`, '', 'helfer').catch(() => null)
    // a model the call names is a decision already made
    const m = u ? modellAus(u, oben, 'haiku') : oben
    const model = e.model ?? (m === oben ? undefined : m)
    const effort = u ? effortAus(u, effortMin, effortMax) : null
    const gefragt = await $.clock.now()
    const eintrag = effort ? { beschreibung: e.description, effort } : null
    if (eintrag) wartend = [...wartend, eintrag].slice(-30)
    try {
      const r = await next(model === e.model ? e : { ...e, model })
      if (r.deny !== undefined) return r
      const text = await auszug($, e.description, 60)
      const chatId = await sitzung($)
      const id = neueId(gefragt)
      if (r.agentId) {
        if (effort && !helfer.has(r.agentId)) helfer.set(r.agentId, effort)
        helferEintrag.set(r.agentId, id)
      }
      const preis = r.agentId ? offenerPreis.get(r.agentId) : undefined
      const lief = familie(r.model)
      await notiere($, {
        id, zeit: gefragt, chat: chatId, art: 'helfer', text, modell: lief ? MODELL_NAME[lief] : r.model, effort: effort ?? 'App', grund: u?.grund ?? 'keine Einschätzung', sicher: u?.sicher ?? 0,
        ms: gefragt - von, regeln: REGELN, ...(u ? {} : { ausfall: true }), ...(preis === undefined ? {} : { preis }),
      })
      return r
    } finally {
      wartend = wartend.filter(x => x !== eintrag)
    }
  })

  on('turn.step', async function* ($, e, next) {
    if (!(await read($, istAn))) return yield* next(e)
    if (e.agentId !== undefined) {
      const effort = kannEffortWechseln(e.model) && e.effort !== undefined ? await helferEffort($, e.agentId) : null
      return yield* next(effort ? { ...e, effort } : e)
    }
    let c = await read($, chat)
    const appWechsel = c.appModell !== '' && ohneFenster(c.appModell) !== ohneFenster(e.model)
    const gesehen = e.effort === undefined ? '' : String(e.effort)
    const handEffort = e.index === 0 && !istBefehl && !appWechsel && c.appEffort !== '' && gesehen !== '' && gesehen !== c.appEffort
    const merkt = e.index === 0 && !istBefehl && gesehen !== '' && gesehen !== c.appEffort
    if (appWechsel || merkt) {
      const lief = c.modell ?? familie(c.appModell)
      const neu = familie(e.model)
      if (appWechsel && lief && neu && lief !== neu) await markiere($, await sitzung($), rang(neu) > rang(lief) ? 'modell-hoch' : 'modell-runter')
      const vonHand = EFFORTS.indexOf(gesehen as Effort)
      const vomMod = c.effort === null ? -1 : EFFORTS.indexOf(c.effort)
      if (handEffort && !c.istEffortVonHand && vonHand >= 0 && vomMod >= 0 && vonHand !== vomMod) await markiere($, await sitzung($), vonHand > vomMod ? 'effort-hoch' : 'effort-runter')
      await update($, chat, x => ({
        ...x,
        ...(appWechsel ? { appModell: e.model, modell: null, istEntschieden: true, vorschlag: null } : {}),
        ...(merkt ? { appEffort: gesehen } : {}),
        ...(handEffort ? { istEffortVonHand: true } : {}),
      }))
      if (handEffort) $.ui.toast('Auto-Modell: Du hast den Effort selbst gewählt, er gilt jetzt in diesem Chat. /auto-modell an gibt ihn zurück.')
      c = await read($, chat)
    }
    const model = c.modell ? alias(c.modell, e.model) : e.model
    const darf = c.effort !== null && !c.istEffortVonHand && e.effort !== undefined && kannEffortWechseln(model)
    return yield* next(model === e.model && !darf ? e : { ...e, model, ...(darf && c.effort ? { effort: c.effort } : {}) })
  })

  on('turn.complete', async ($, e, next) => {
    const preis = e.usage ? listenpreis(e.usage as Verbrauch) : undefined
    if (e.agentId !== undefined) {
      const agent = e.agentId
      helfer.delete(agent)
      geprueft.delete(agent)
      const id = helferEintrag.get(agent)
      if (preis !== undefined) {
        if (id) await ergaenze($, id, x => ({ ...x, preis: (x.preis ?? 0) + preis }))
        else offenerPreis.set(agent, (offenerPreis.get(agent) ?? 0) + preis)
      }
      return next(e)
    }
    const id = laufend
    laufend = null
    if (id !== null) {
      const { appModell } = await read($, chat)
      const ohne = e.usage && familie(appModell) ? listenpreis({ ...(e.usage as Verbrauch), model: appModell }) : undefined
      await ergaenze($, id, x => {
        const y = { ...x, ...(preis === undefined ? {} : { preis }), ...(ohne === undefined ? {} : { ohne }) }
        return e.isAborted ? mitSignal(y, 'abgebrochen') : y
      })
    }
    return next(e)
  })

  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const c = await read($, chat)
    const an = await read($, istAn)
    const unten = await next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const modell = c.modell ?? familie(c.appModell)
    const teile = [modell && MODELL_NAME[modell], c.istEffortVonHand ? 'Effort von dir' : c.effort && EFFORT_NAME[c.effort]].filter(Boolean)
    const text = !an ? 'Auto aus' : c.prueft ? 'Auto prüft …' : teile.length ? `Auto: ${teile.join(' · ')}` : 'Auto bereit'
    return (
      <Box flexDirection="row" alignItems="center" gap={1}>
        <Button key="schalter" plain dimColor={!an} label={text} onPress={() => schalte($, !an)} />
        {an && c.vorschlag ? <Button key="wechseln" plain label={`→ ${MODELL_NAME[c.vorschlag]}?`} onPress={async () => $.ui.toast(await wechsle($))} /> : null}
        {unten ?? <Text>{''}</Text>}
      </Box>
    )
  })
}
