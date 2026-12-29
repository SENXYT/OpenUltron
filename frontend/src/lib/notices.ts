/**
 * "Lies meine Benachrichtigungen vor", "Habe ich Nachrichten von Ravi?" and "Antworte Ravi: …" (English too), without an AI:
 * the words stay between this phone and its voice (NoticePlugin.kt). A reply goes out only after your yes.
 */
import { invoke } from '@tauri-apps/api/core';

type Notice = { key: string; app: string; who: string; text: string; code: boolean; hidden?: boolean; chat: boolean; canReply: boolean };
type Ask = { do: 'read'; chats: boolean; from: string } | { do: 'reply'; to: string; text: string };

// Not \W: that also strips Hindi letters.
const START = /^[^\p{L}\p{M}\p{N}]*(?:(?:hey|ok|okay|hallo)[\s,]+)?(?:ultron[\s,.!]+)?(?:(?:please|can you|could you|bitte|(?:kannst|könntest|würdest) du(?: mir)?|mal|eben)[\s,]+)*/iu;
const END = /(?:[\s,]+(?:please|ultron|sir|bitte|mal|danke|für mich))*[\s.!?।]*$/iu;
const WHAT = '(?:text )?(notifications?|messages?|texts)'; // not "text": "read the text" is for the camera
const FROM = '(?: (?:from|on|in) (?:my )?(.{2,40}?))?';
const READ: [RegExp, (m: RegExpMatchArray) => [string, string | undefined]][] = [
  [new RegExp(`^(?:read|check|tell me)(?: out)?(?: me)?(?: all)?(?: of)?(?: (?:my|the|any))?(?: (?:new|latest|last|unread|recent))? ${WHAT}(?: (?:aloud|out loud|to me|out))?${FROM}$`, 'i'), (m) => [m[1], m[2]]],
  [new RegExp(`^(?:(?:do i have|have i got|did i get|are there|is there) )?any (?:new |unread )?${WHAT}${FROM}$`, 'i'), (m) => [m[1], m[2]]],
  [new RegExp(`^(?:read|check)(?: out)?(?: me)? my (?:new |latest |unread )?(.{2,30}?) ${WHAT}$`, 'i'), (m) => [m[2], m[1]]],
  [/^did (?!you\b|i\b|we\b|they\b|it\b)(.{2,40}?) (?:text|message|write to|write)(?: me)?(?: back)?$/i, (m) => ['messages', m[1]]],
  [/^(?:what did i miss|what have i missed|did i miss anything)$/i, () => ['notifications', '']],
  // German. "die Nachrichten" alone is the news, so it takes "meine", "neue" or a sender.
  [/^(?:lies|les|lese|zeig|zeige|check|prüfe?) (?:(?:mir|mal|bitte|doch) )*(?:(?:alle )?(?:meine )(?:(?:neuen|neuesten|letzten|ungelesenen) )?|(?:die )?(?:neuen|neuesten|ungelesenen) )(benachrichtigungen|mitteilungen|nachrichten|sms)(?: (?:von|aus|bei|auf|in) (?!heute$|gestern$)(.{2,40}?))?(?: (?:laut )?(?:vor|an))?$/i, (m) => [m[1], m[2]]],
  [/^(?:(?:mir|mal|bitte) )*meine (?:(?:neuen|letzten|ungelesenen) )?(benachrichtigungen|mitteilungen|nachrichten|sms)(?: (?:von|aus|bei) (.{2,40}?))? (?:laut )?(?:vorlesen|zeigen)$/i, (m) => [m[1], m[2]]],
  [/^(?:lies|zeig|zeige) (?:(?:mir|mal|bitte|doch) )*die (benachrichtigungen) (?:vor|an)$/i, (m) => [m[1], '']],
  [/^(?:lies|zeig|zeige) (?:(?:mir|mal|bitte|doch) )*(?:die )?(nachrichten|sms) (?:von|aus) (?!heute|gestern|der |dem )(.{2,40}?)(?: (?:vor|an))?$/i, (m) => [m[1], m[2]]],
  [/^(?:lies|zeig|zeige) (?:(?:mir|mal|bitte|doch) )*meine (?:(?:neuen|letzten) )?(.{2,30}?)[ -](nachrichten|benachrichtigungen)(?: (?:vor|an))?$/i, (m) => [m[2], m[1]]],
  [/^(?:habe|hab) ich (?:irgendwelche )?(?:neuen? )?(nachrichten|benachrichtigungen|mitteilungen)(?: (?:von|auf|bei|in) (.{2,40}?))?(?: (?:bekommen|erhalten|da))?$/i, (m) => [m[1], m[2]]],
  [/^hat (?!(?:du|er|sie|es|ich|man|jemand|mir jemand)\s)(mir .{2,40}?|.{2,40}? mir|\S{2,40}) (?:geschrieben|geantwortet|zurückgeschrieben|eine nachricht (?:geschickt|geschrieben))$/i, (m) => ['messages', m[1].replace(/^mir | mir$/i, '')]],
  [/^was hat (?!(?:du|er|sie|es|ich|man)\s)(mir .{2,40}?|.{2,40}? mir) (?:geschrieben|geschickt)$/i, (m) => ['messages', m[1].replace(/^mir | mir$/i, '')]],
  [/^(?:was (?:habe|hab) ich verpasst|(?:habe|hab) ich (?:was|etwas) verpasst)$/i, () => ['notifications', '']],
];
const REPLY = /^(?:reply|answer|respond|write back) to (.{2,40}?)(?:\s*[:,]\s*|\s+(?:that|saying|and say|and tell (?:him|her|them)(?: that)?)\s+)(.{1,500})$/i;

// "Antworte Anna, dass ich …", "schreib Anna zurück …", "kannst du Anna antworten: …". "dass" stays in
// the message: without it the German word order would be wrong.
const WHO = String.raw`(?!(?:mir|uns|bitte|auf|in|mit|kurz|knapp|nur|immer|ab|so|nicht|ich|wie|was|warum|du|er|sie|man|jetzt|sofort|direkt|schnell|genau|einfach|trotzdem|ohne|doch|erst|dann|noch\p{L}*|möglichst|als|deutsch|englisch|\p{L}+lich|in \p{L}+)(?![\p{L}]))(.{2,40}?)`;
const SEP = String.raw`(?:\s*[:,]\s*|\s+(?=(?:dass|ich) )|\s+und sag(?: ihr| ihm)?(?: dass)?\s+)`;
const ANTWORT = [
  new RegExp(String.raw`^(?:antworte|antwort) (?:(?:an|auf die nachricht von) )?${WHO}${SEP}(.{1,500})$`, 'iu'),
  new RegExp(String.raw`^(?:schreib|schreibe) (?:an )?${WHO} (?:zurück|wieder)(?:\s*[:,]\s*|\s+)(.{1,500})$`, 'iu'),
  new RegExp(String.raw`^(?!(?:antworte|schreib))${WHO} (?:antworten|zurückschreiben)(?:\s*[:,]\s*|\s+(?=dass ))(.{1,500})$`, 'iu'),
];

const ON_PHONE = /\s+(?:(?:on|from) (?:my|the|this) phone|(?:auf|von) (?:dem|diesem|meinem) (?:tablet|handy|gerät))$/i;

/** What you want with your notifications, or null: then it is something else. *linked*: the PC answers, unless you say "on my phone". */
export function noticeAsk(said: string, linked = false): Ask | null {
  const all = said.replace(/’/g, "'").trim().replace(START, '');
  const words = all.replace(END, '');
  if (linked && !ON_PHONE.test(words)) return null;
  const text = words.replace(ON_PHONE, '');
  // Your words as you said them: a "?" or a "please" at the end belongs to the message.
  const back = (linked ? text : all).match(REPLY);
  if (back) return { do: 'reply', to: back[1], text: back[2] };
  for (const pattern of ANTWORT) {
    const m = (linked ? text : all).match(pattern);
    if (m) return { do: 'reply', to: m[1], text: m[2].replace(/^dass /i, 'Dass ') };
  }
  for (const [pattern, take] of READ) {
    const m = text.match(pattern);
    if (!m) continue;
    const [what, from = ''] = take(m);
    return { do: 'read', chats: !/^(?:notif|benachrichtig|mitteil)/i.test(what), from };
  }
  return null;
}

const MOST = 5;
const plain = (s: string) => s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
/** Of that app or person: "ravi" is "Ravi Kumar", not "Travis". */
const isOf = (n: Notice, name: string) => [n.app, n.who].some((x) => ` ${plain(x)} `.includes(` ${plain(name)} `));
const short = (s: string, most: number) => (s.length > most ? `${s.slice(0, most).replace(/\s+\S*$/, '')}…` : s);
const speakable = (s: string) => s.replace(/https?:\/\/\S+/gi, 'ein Link').replace(/\s+/g, ' ').trim();
const stop = (s: string) => (/[.!?…।]$/.test(s) ? s : `${s}.`);

/** Android 15 and newer hide some messages from apps like Ultron, and who wrote them. */
const secret = (app: string, many: number, chat: boolean) => {
  const [what, it] = many > 1 ? [`${many} ${chat ? 'Nachrichten' : 'Benachrichtigungen'}`, 'sie'] : [`diese ${chat ? 'Nachricht' : 'Benachrichtigung'}`, 'sie'];
  return `Android verbirgt ${what} vor mir. Öffne ${app || 'die App'}, um ${it} zu lesen.`;
};
/** After "none from Ravi": one of these could be his. */
const couldBe = (all: Notice[]) => {
  const apps = [...new Set(all.filter((n) => n.hidden && n.chat).map((n) => n.app || 'einer anderen App'))];
  return apps.length ? ` Aber Android verbirgt in ${apps.join(' und ')} eine Nachricht vor mir, auch von wem sie ist. Öffne ${apps.length > 1 ? 'die Apps' : apps[0] === 'einer anderen App' ? 'deine Apps' : apps[0]}, um nachzusehen.` : '';
};

function line(n: Notice): string {
  const who = speakable(n.who);
  const text = short(speakable(n.text), 200);
  if (n.code) return `${n.app || 'Eine App'}: ein Code. Den lese ich nicht vor.`;
  return stop([n.app, n.chat && who && text ? `${who} schreibt, ${text}` : [who, text].filter(Boolean).join(', ')].filter(Boolean).join(': '));
}

/** The notifications in words, the newest first. */
export function readOut(all: Notice[], ask: { chats: boolean; from: string }): string {
  const of = all.filter((n) => (!ask.chats || n.chat) && (!ask.from || isOf(n, ask.from)));
  const what = ask.chats ? 'Nachricht' : 'Benachrichtigung';
  const plural = ask.chats ? 'Nachrichten' : 'Benachrichtigungen';
  if (!of.length) return `Keine neuen ${plural}${ask.from ? ` von ${ask.from}` : ''}.${ask.from ? couldBe(all) : ''}`;
  // What an app has hidden is said once, not once for each.
  const same = (a: Notice, b: Notice) => a.hidden && b.hidden && a.app === b.app && a.chat === b.chat;
  const lines = of.filter((n, i) => !n.hidden || of.findIndex((x) => same(x, n)) === i).slice(0, MOST)
    .map((n) => (n.hidden ? { many: of.filter((x) => same(x, n)).length, say: `${n.app ? `${n.app}: ` : ''}${secret(n.app, of.filter((x) => same(x, n)).length, n.chat)}` } : { many: 1, say: line(n) }));
  const more = of.length - lines.reduce((sum, l) => sum + l.many, 0);
  const count = of.length === 1 ? `Eine ${what}.` : `${of.length} ${plural}.`;
  return [count, ...lines.map((l) => l.say), more > 0 ? `Und ${more} weitere. Nenn eine App oder einen Namen, um die zu hören.` : ''].filter(Boolean).join(' ');
}

const OFF = 'Erlaube Ultron den Zugriff auf der Seite, die ich geöffnet habe, und frag mich dann noch einmal. Android nennt das Benachrichtigungszugriff. Ich lese sie nur, wenn du fragst, und keine KI sieht sie.';
const WAIT = 60_000;
// The whole sentence, or it is neither: something unclear must never send a message.
const YES = /^(?:yes|yeah|yep|sure|ok|okay|send|send it|yes send it|go ahead|हाँ|हां|भेजो|haan|sim|sí|ja|jawohl|jep|klar|na klar|senden|abschicken|absenden|ja bitte|ja klar|ja genau|ja gerne|ja senden|bitte senden|ja abschicken|sende es|ja sende es|ja mach das|mach das|(?:ja )?(?:schick|schicke)(?: es| das)?(?: ab| los)?)$/;
const NO = /^(?:no|nope|cancel|stop|don t(?: send(?: it)?)?|do not send(?: it)?|नहीं|नही|nahi|nahin|não|nein|nee|nö|nein danke|nicht senden|nein nicht senden|nicht abschicken|nicht schicken|nein nicht|abbrechen|nein abbrechen|abbruch|brich ab|stopp|lass es|lass das|nein lass es|(?:nein )?(?:lieber )?(?:doch )?nicht|lieber nicht|nein lieber nicht|auf keinen fall)$/;
const bare = (said: string) => plain(said.replace(START, '').replace(END, ''));
/** A clear yes or no, in German and the languages from before. Anything unclear is neither. */
export const isYes = (said: string): boolean => YES.test(bare(said));
export const isNo = (said: string): boolean => NO.test(bare(said));
/** The reply that waits for your yes. */
let waiting: { key: string; to: string; text: string; until: number } | null = null;
export const replyWaits = (): boolean => !!waiting;
/** "Stop" and "cancel" silence Ultron before anything else hears them: they are a no as well. */
export const dropReply = (): void => void (waiting = null);

async function notices(): Promise<Notice[] | string> {
  for (let i = 0; ; i++) {
    const got = await invoke<{ state: string; items: Notice[] }>('plugin:ultronnotice|list');
    if (got.state === 'ready') return got.items;
    if (got.state === 'old') return 'Das Android auf diesem Gerät ist dafür zu alt.';
    if (got.state === 'off') {
      await invoke('plugin:ultronnotice|allow').catch(() => undefined);
      return OFF;
    }
    // Allowed, and Android is still connecting it.
    if (i >= 5) return 'Android hat mir deine Benachrichtigungen noch nicht gegeben. Versuch es gleich noch einmal.';
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** Your yes or no to a reply, or null when none waits. Anything else you say drops it. */
async function decide(said: string): Promise<string | null> {
  const r = waiting;
  waiting = null;
  if (!r) return null;
  if (isNo(said)) return 'Nicht gesendet.';
  if (!isYes(said)) return null;
  if (Date.now() > r.until) return 'Das ist eine Weile her, deshalb habe ich nichts gesendet. Sag mir die Antwort noch einmal.';
  return invoke('plugin:ultronnotice|reply', { key: r.key, text: r.text }).then(
    () => `An ${r.to} gesendet.`,
    () => `Ich konnte es nicht senden. Die Nachricht von ${r.to} ist nicht mehr in deinen Benachrichtigungen.`,
  );
}

/** Does it: what Ultron says, or null when it was about something else. */
export async function noticeCommand(said: string, linked = false): Promise<string | null> {
  const decided = await decide(said);
  if (decided) return decided;
  const ask = noticeAsk(said, linked);
  if (!ask) return null;
  const got = await notices().catch(() => null);
  if (!got || typeof got === 'string') return got;
  if (ask.do === 'read') return readOut(got, ask);
  const from = got.filter((n) => n.canReply && !n.code && !n.hidden && isOf(n, ask.to));
  if (!from.length) return `Ich kann nur auf eine Nachricht antworten, die noch in deinen Benachrichtigungen ist. Von ${ask.to} sehe ich keine.${couldBe(got)}`;
  const people = [...new Set(from.map((n) => n.who))];
  if (people.length > 1) return `Wen meinst du: ${people.slice(0, 4).join(', oder ')}? Sag die Antwort noch einmal mit dem ganzen Namen.`;
  const n = from[0];
  waiting = { key: n.key, to: n.who, text: ask.text, until: Date.now() + WAIT };
  return `An ${n.who}${n.app ? ` über ${n.app}` : ''}: „${ask.text}“ Soll ich das senden?`;
}
