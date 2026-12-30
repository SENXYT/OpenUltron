/** Reminders for when you open an app or come to a place (Remind.kt keeps them and watches). */
import { DEVICE } from '../device';
import { invoke } from '@tauri-apps/api/core';
import { isNo, isYes } from '../notices';
import { onNativePhone } from '../phone';
import { bare, type Answer, type Extra, type PageId } from './types';

const PAGES = new Set<string>(['calendar', 'tasks', 'homework', 'school', 'focus']); // what a notification may open

export type Rule = { id: string; text: string; name: string; place: boolean; leave: boolean; always: boolean };
export type Kept = { rules: Rule[]; places: string[] };
/** notes: may notify. place: may see where you are, "rough" is too little. pilot: sees which app you open. live: runs in the background. */
export type May = { notes: boolean; place: 'ready' | 'rough' | 'ask'; pilot: boolean; live: boolean };

const call = <T,>(what: string, args: object = {}) => invoke<T>(`plugin:ultronremind|${what}`, { ...args });
export const readRules = (): Promise<Kept> => call<Kept>('list').catch(() => ({ rules: [], places: [] }));
export const removeRule = (id: string): Promise<void> => call<void>('remove', { id });
export const removePlace = (place: string): Promise<void> => call<void>('remove', { place });
export const mayRemind = (): Promise<May> => call<May>('state').catch(() => ({ notes: true, place: 'ask', pilot: false, live: false }));

type Wish = { app?: string; maybe?: string; place?: string; leave?: boolean; always?: boolean };
const own = (said: string, next?: Answer['next']): Answer => ({ said, own: true, next });
const up = (s: string) => s.charAt(0).toLocaleUpperCase('de') + s.slice(1);
const HOME = 'Zuhause';

// ------------------------------------------------------------------- understanding

/** "die Arbeit", "bei der Arbeit", "nach Hause": the place's name. */
export function placeName(said: string): string {
  const t = said.replace(/^(?:(?:wieder|gerade|jetzt|hier) )+/iu, '').replace(/^(?:nach|zu[rm]?|bei[m]?|auf|i[nm]s?|a[nm]s?|von|vom|aus|der|die|das|dem|den) /iu, '').replace(/^(?:der|die|das|dem|den|meine[rnm]?|mein|unsere[rnm]?) /iu, '').trim();
  return /^(?:zuhause|zu hause|hause|daheim|heim|haus|wohnung|bude)$/iu.test(t) ? HOME : up(t).slice(0, 40);
}

const WHEN = String.raw`(?:(immer|jedes ?mal),? )?(?:das nächste mal,? )?(?:wenn|sobald|falls) ich (?:(?:das nächste mal|nächstes mal|mal|wieder|dann|heute(?: (?:früh|mittag|nachmittag|abend|nacht))?) )*`;
const APP = String.raw`(?:die app |die )?(.+?)(?:[- ]app)? (?:öffne|aufmache|auf mache|starte|benutze|nutze|aufrufe|reingehe)`;
const IN_APP = String.raw`(?:in|auf|zu) (?!(?:der|die|das|dem|den|einer?|einem|meine[rmn]?|hause)(?!\p{L})|\d)((?:(?!nicht )\S+ ){0,2}\S+) (?:bin|gehe|reingehe)`;
const GO = String.raw`(?:(.+?) )?(?:verlasse|weggehe|weg gehe|losgehe|los gehe|rausgehe|raus gehe|wegfahre|losfahre|rauskomme)`;
const FROM = String.raw`((?:von|vom|aus) .+?) (?:komme|gehe|fahre)`;
const COME = String.raw`((?:(?:nach|zu[rm]?|bei[m]?|auf|i[nm]s?|a[nm]s?) .+?|zuhause|daheim|heim)) (?:ankomme|an komme|komme|bin|gehe|fahre)`;
const HERE = String.raw`(zu ?hause|daheim|(?:bei der|auf der|in der|an der|im|beim) (?:arbeit|schule|uni|büro|training|fitnessstudio|gym|supermarkt|garten|werkstatt|laden)|bei (?:oma|opa|mama|papa))`;
const END = String.raw`(?!\p{L})`;
const CASES: [RegExp, (m: RegExpMatchArray) => Wish][] = [
  [new RegExp(`^${WHEN}${APP}${END}`, 'iu'), (m) => ({ always: !!m[1], app: m[2] })],
  [new RegExp(String.raw`^(?:(immer) )?beim (?:öffnen|start|starten) (?:von )?(\S+)${END}`, 'iu'), (m) => ({ always: !!m[1], app: m[2] })],
  [new RegExp(`^${WHEN}${GO}${END}`, 'iu'), (m) => ({ always: !!m[1], place: m[2] ? placeName(m[2]) : HOME, leave: true })],
  [new RegExp(`^${WHEN}${FROM}${END}`, 'iu'), (m) => ({ always: !!m[1], place: placeName(m[2]), leave: true })],
  [new RegExp(`^${WHEN}${IN_APP}${END}`, 'iu'), (m) => ({ always: !!m[1], app: m[2], maybe: placeName(m[2]) })], // "in Berlin", "auf Arbeit"
  [new RegExp(`^${WHEN}${COME}${END}`, 'iu'), (m) => ({ always: !!m[1], place: placeName(m[2]) })],
  [new RegExp(String.raw`^(?:(immer) )?${HERE}${END}`, 'iu'), (m) => ({ always: !!m[1], place: placeName(m[2]) })],
];

/** What to remind of, as Ultron will say it. '' when it isn't a thing to remind of. */
export function thought(said: string): string {
  const x = said.replace(/^[\s,:]+|[\s,:]+$/g, '').replace(/(?<!\p{L})mein(?=(?:e[rnms]?)?(?!\p{L}))/giu, 'dein').replace(/(?<!\p{L})mich(?!\p{L})/giu, 'dich');
  const to = x.match(/^(?:daran|dran),? (?:zu denken,? )?(.+)$/iu)?.[1];
  if (/^dass(?!\p{L})/iu.test(to ?? x)) return `Erinnerung: ${to ?? x}`;
  if (to) return `Denk daran, ${to}`;
  if (/^ans? \S/iu.test(x)) return `Denk ${x.replace(/^A/, 'a')}`;
  return /(?: zu |\p{L}zu)\p{L}+n$/iu.test(x) ? `Denk daran, ${x}` : '';
}

/** "erinnere mich" with an app or a place, in either order. */
export function wish(said: string): (Wish & { text: string }) | null {
  const q = bare(said).replace(/^(?:kannst|könntest|würdest) du mich (.+?),? erinnern(?!\p{L}),? ?(.*)$/iu, 'erinnere mich $1, $2').replace(/, $/, '');
  // "Wenn ich YouTube öffne, erinnere mich an …"
  const front = q.match(/^(.+?),? (?:dann )?erinner[e]? mich,? ?(?:bitte )?(.*)$/iu);
  const plain = q.match(/^erinner[e]? mich,? (?:bitte )?(.+)$/iu)?.[1].replace(/^daran,? (?=(?:wenn|sobald) ich )/iu, '');
  const parts: [string, string][] = front ? [[front[1], front[2]]] : [];
  if (plain) {
    parts.push([plain, '']);
    // "… an die Hausaufgaben, wenn ich YouTube öffne"
    for (const m of plain.matchAll(/,? (?=(?:(?:immer|jedes ?mal|das nächste mal),? )?(?:(?:wenn|sobald|falls) ich |beim (?:öffnen|start)|zu ?hause|daheim))/giu)) parts.push([plain.slice(m.index + m[0].length), plain.slice(0, m.index)]);
  }
  for (const [when, before] of parts)
    for (const [r, to] of CASES) {
      const m = when.match(r);
      if (!m) continue;
      const after = when.slice(m[0].length).replace(/^[\s,]+/, '');
      if (before && after) continue; // words on both sides: not understood
      if (/(?<!\p{L})(?:um|gegen) \S+ uhr/iu.test(before + after)) continue; // a time as well: too much for one
      const text = thought(before || after);
      const w = to(m);
      if (/(?<!\p{L})(?:nicht|fertig|minuten?|stunden?)(?!\p{L})/iu.test(w.app ?? w.place ?? '')) continue;
      if (text || !(before || after)) return { ...w, text };
    }
  return null;
}

const SAVE = [
  /^(?:das )?hier ist (?:jetzt )?((?:mein|meine|unser|unsere|die|das|der) (?:zu ?hause|haus|wohnung|arbeit|schule|uni|büro|training|fitnessstudio|gym|werkstatt|garten)|zu ?hause|daheim)$/iu,
  /^(?:merk|merke|speicher|speichere) (?:dir )?(?:(?:diesen|den) (?:ort|standort)|die stelle|hier) (?:hier )?(?:als|unter) (.+?)(?: ab)?$/iu,
  /^(?:ich bin (?:gerade|jetzt|hier) )(.+?),? (?:merk|speicher)(?:e)? (?:dir )?(?:den|diesen) (?:ort|standort)$/iu,
];
const SHOW = /^(?:(?:zeige?|öffne|lies|nenn|nenne) (?:mir )?)?(?:meine |alle |die )?(?:orts-?|app-?)?erinnerungen(?: (?:an|vor|anzeigen))?$|^(?:welche|was für) erinnerungen (?:habe|hab) ich(?: noch)?$|^woran (?:erinnerst du mich|sollst du mich erinnern)$|^(?:zeige?|öffne) (?:mir )?meine (?:gespeicherten )?orte$/iu;
const DROP = /^(?!lösche? alle (?:meine )?erinnerungen$)(?:lösche?|entferne?) (?:mir )?(?:die|alle|meine|eine) (?:\S+ )?(?:erinnerung(?:en)?|gespeicherten? orte?)(?: .+)?$/iu;

// -------------------------------------------------------------------------- doing

const describe = (w: Wish, name = w.app ?? w.place!) => {
  const word = w.always ? 'immer wenn du' : 'wenn du';
  if (w.app) return `${word} ${name} öffnest`;
  if (name === HOME) return w.leave ? `${word} zu Hause weggehst` : `${word} nach Hause kommst`;
  return w.leave ? `${word} hier weggehst: ${name}` : `${word} hier ankommst: ${name}`;
};
const DENIED = `Ohne die Berechtigung weiß ich nicht, wo das ${DEVICE} ist. Du kannst sie in den Android-Einstellungen unter Apps, Ultron erlauben, und zwar den genauen Standort.`;

/** Asks for the place permission in plain words first. */
async function withPlace(then: () => Promise<Answer>): Promise<Answer> {
  const may = await mayRemind();
  if (may.place === 'ready') return then();
  return own(
    may.place === 'rough'
      ? 'Ich kenne den Standort nur ungefähr, das reicht dafür nicht. Darf ich nach dem genauen fragen?'
      : `Dafür muss ich wissen, wo das ${DEVICE} ist. Das bleibt auf dem ${DEVICE}, und ich schaue nur nach, solange eine Erinnerung auf einen Ort wartet. Soll ich Android danach fragen?`,
    async (said) => {
      if (isNo(said)) return own('Okay, dann ohne Orte.');
      if (!isYes(said)) return null;
      return (await call<May>('allow', { place: '1' }).catch(() => null))?.place === 'ready' ? then() : own(DENIED);
    },
  );
}

const WHERE: Record<string, string> = {
  off: `Der Standort ist am ${DEVICE} ausgeschaltet. Schalte ihn oben in den Schnelleinstellungen ein und versuch es noch einmal.`,
  nowhere: 'Ich konnte gerade nicht genau genug feststellen, wo wir sind. Versuch es am Fenster noch einmal.',
  old: 'Dafür ist dieses Android zu alt.',
  ask: DENIED,
};
/** '' when it worked, else why not. */
export const savePlace = async (name: string): Promise<string> => {
  const state = (await call<{ state: string }>('here', { place: name }).catch(() => null))?.state;
  return state === 'done' ? '' : (WHERE[state ?? ''] ?? 'Den Ort konnte ich nicht speichern.');
};

async function put(w: Wish & { text: string }, asked = false): Promise<Answer> {
  const may = await mayRemind();
  if (!may.notes && !asked)
    return own('Dafür schicke ich dir eine Benachrichtigung, und das ist noch nicht erlaubt. Soll ich Android danach fragen?', async (said) => {
      if (isYes(said)) await call<May>('allow').catch(() => undefined);
      else if (!isNo(said)) return null;
      return put(w, true);
    });
  const got = await call<{ state: string; name?: string }>('put', { text: w.text, app: w.app ?? '', place: w.place ?? '', leave: !!w.leave, always: !!w.always }).catch(() => ({ state: 'failed', name: '' }));
  if (got.state === 'noapp' && w.maybe) return withPlace(() => put({ ...w, app: undefined, maybe: undefined, place: w.maybe }, asked));
  if (got.state === 'noapp') return own(`Eine App namens ${w.app} finde ich auf dem ${DEVICE} nicht.`);
  if (got.state === 'noplace')
    return own(`Den Ort ${w.place} kenne ich noch nicht. Bist du gerade dort?`, async (said) => {
      if (isYes(said)) return own((await savePlace(w.place!)) || (await put(w, true)).said);
      return isNo(said) ? own(`Okay. Wenn du dort bist, sag: Merk dir diesen Ort als ${w.place}. Danach kann ich dich dort erinnern.`) : null;
    });
  if (got.state !== 'done') return own('Die Erinnerung konnte ich nicht speichern.');
  const missing = [
    w.app && !may.pilot && 'Aber noch sehe ich nicht, welche App du öffnest. Schalte dafür den Pilot ein: Einstellungen, Pilot.',
    w.place && !may.live && 'Das klappt nur, solange Ultron im Hintergrund läuft. Schalte das in den Einstellungen ein.',
    !may.notes && 'Benachrichtigungen sind für Ultron aus, du hörst mich also nur.',
  ].filter(Boolean);
  return own([`Okay, ${describe(w, got.name)}, sage ich: ${w.text}.`, ...missing].join(' '));
}

const take = (w: Wish & { text: string }): Promise<Answer> => (w.place ? withPlace(() => put(w)) : put(w));

const saved = (said: string): string | null => {
  const q = bare(said);
  for (const r of SAVE) {
    const m = q.match(r);
    if (m) return placeName(m[1]);
  }
  return null;
};

export const remind: Extra = {
  hears: (said) => !!wish(said) || !!saved(said) || SHOW.test(bare(said)) || DROP.test(bare(said)),
  async answer(said, ctx) {
    if (!onNativePhone()) return own(`Das geht nur in der App auf dem ${DEVICE}.`);
    const place = saved(said);
    if (place) return withPlace(async () => own((await savePlace(place)) || `Gemerkt: Hier ist ${place}. Jetzt kannst du sagen: Erinnere mich an etwas, ${place === HOME ? 'wenn ich nach Hause komme' : 'wenn ich dort bin'}.`));
    if (!wish(said)) {
      ctx.show('reminders');
      const { rules } = await readRules();
      if (DROP.test(bare(said))) return own('Hier sind deine Erinnerungen. Tippe auf das Kreuz neben der, die weg soll.');
      return own(rules.length ? `Du hast ${rules.length === 1 ? 'eine Erinnerung' : `${rules.length} Erinnerungen`} für Apps und Orte. Wecker und Timer stehen in deiner Uhr-App.` : 'Für Apps und Orte hast du keine Erinnerungen. Wecker und Timer stehen in deiner Uhr-App.');
    }
    const w = wish(said)!;
    if (w.text) return take(w);
    return own('Woran soll ich dich erinnern?', async (more) => {
      const x = bare(more);
      if (isNo(more)) return own('Okay.');
      return x ? take({ ...w, text: thought(x) || `Erinnerung: ${x}` }) : null;
    });
  },
  listen(h) {
    if (!onNativePhone()) return () => undefined;
    let dead = false;
    void (async () => {
      while (!dead) {
        const e = await call<{ kind?: string; text?: string; id?: string }>('next').catch(() => null);
        if (dead || !e || e.kind === 'gone') return;
        if (e.kind === 'reminder' && e.text) h.answer({ said: e.text, own: true });
        if (e.kind === 'page' && PAGES.has(e.id ?? '')) h.show(e.id as PageId);
        if (e.kind === 'page' && e.id === 'week') h.ask('Wochenrückblick');
        if (e.kind === 'daily') h.ask(e.id === 'evening' ? 'Abend-Check' : 'Morgenbriefing');
      }
    })();
    return () => void (dead = true);
  },
};

export const sayRule = (r: Rule): string => up(describe(r.place ? { place: r.name, leave: r.leave, always: r.always } : { app: r.name, always: r.always }));
