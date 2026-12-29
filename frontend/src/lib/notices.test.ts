import { beforeEach, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ list: { state: 'ready', items: [] as object[] }, sent: [] as object[], calls: [] as string[], gone: false }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (c: string, a?: object) => {
    phone.calls.push(c.split('|')[1]);
    if (c.endsWith('list')) return phone.list;
    if (c.endsWith('reply')) {
      if (phone.gone) throw new Error('gone');
      phone.sent.push(a!);
    }
  },
}));
import { dropReply, isNo, isYes, noticeAsk, noticeCommand, readOut, replyWaits } from './notices';

const n = (x: object) => ({ key: 'k', app: 'WhatsApp', who: 'Ravi Kumar', text: 'I am outside', code: false, chat: true, canReply: true, ...x });
const MAIL = n({ key: 'm', app: 'Gmail', who: 'City Power', text: 'Your bill is ready https://x.org/b', chat: false, canReply: false });
beforeEach(() => Object.assign(phone, { list: { state: 'ready', items: [n({}), MAIL] }, sent: [], calls: [], gone: false }));

it.each([
  ['Read my notifications.', { do: 'read', chats: false, from: '' }],
  ['Hey Ultron, can you read out my new messages please?', { do: 'read', chats: true, from: '' }],
  ['Any messages from Ravi?', { do: 'read', chats: true, from: 'Ravi' }],
  ['do I have any new notifications', { do: 'read', chats: false, from: '' }],
  ['read my WhatsApp messages', { do: 'read', chats: true, from: 'WhatsApp' }],
  ['check my text messages', { do: 'read', chats: true, from: '' }],
  ['read the notifications from Gmail', { do: 'read', chats: false, from: 'Gmail' }],
  ['Did Ravi text me?', { do: 'read', chats: true, from: 'Ravi' }],
  ['What did I miss?', { do: 'read', chats: false, from: '' }],
  ["Reply to Ravi that I'm on my way", { do: 'reply', to: 'Ravi', text: "I'm on my way" }],
  ['Ultron, reply to Ravi: can you call me please?', { do: 'reply', to: 'Ravi', text: 'can you call me please?' }],
  ['reply to Ravi Kumar: see you at 8', { do: 'reply', to: 'Ravi Kumar', text: 'see you at 8' }],
])('understands: %s', (said, want) => expect(noticeAsk(said)).toEqual(want));

it.each(['read the text', 'open notification settings', 'send a message to Ravi', 'what is a notification', 'write a message', 'did you write this', 'read my mind', 'yes'])('leaves alone: %s', (said) => expect(noticeAsk(said)).toBeNull());

it('leaves it to a linked PC, unless you say on my phone', () => {
  expect(noticeAsk('read my messages', true)).toBeNull();
  expect(noticeAsk('read my messages on my phone', true)).toEqual({ do: 'read', chats: true, from: '' });
});

it('reads them out, the newest first', () => {
  expect(readOut([n({}), MAIL], { chats: false, from: '' })).toBe('2 Benachrichtigungen. WhatsApp: Ravi Kumar schreibt, I am outside. Gmail: City Power, Your bill is ready ein Link.');
  expect(readOut([n({}), MAIL], { chats: true, from: '' })).toBe('Eine Nachricht. WhatsApp: Ravi Kumar schreibt, I am outside.');
  expect(readOut([n({ who: 'Travis' })], { chats: true, from: 'ravi' })).toBe('Keine neuen Nachrichten von ravi.');
  expect(readOut([n({ app: 'Messages', who: 'VM-BANK', text: '', code: true })], { chats: false, from: '' })).toBe('Eine Benachrichtigung. Messages: ein Code. Den lese ich nicht vor.');
  expect(readOut(Array.from({ length: 7 }, () => MAIL), { chats: false, from: '' })).toMatch(/^7 Benachrichtigungen\..* Und 2 weitere\./);
  expect(readOut([n({ text: 'word '.repeat(100) })], { chats: false, from: '' }).length).toBeLessThan(260);
});

it('says it when Android hides a message, never the placeholder', () => {
  const secret = n({ app: 'Messages', who: '', text: '', hidden: true, canReply: false });
  const all = { chats: false, from: '' };
  expect(readOut([secret], all)).toBe('Eine Benachrichtigung. Messages: Android verbirgt diese Nachricht vor mir. Öffne Messages, um sie zu lesen.');
  expect(readOut([secret, n({}), secret], all)).toBe('3 Benachrichtigungen. Messages: Android verbirgt 2 Nachrichten vor mir. Öffne Messages, um sie zu lesen. WhatsApp: Ravi Kumar schreibt, I am outside.');
  expect(readOut([secret], { chats: true, from: 'Meera' })).toBe('Keine neuen Nachrichten von Meera. Aber Android verbirgt in Messages eine Nachricht vor mir, auch von wem sie ist. Öffne Messages, um nachzusehen.');
  expect(readOut([secret], { chats: true, from: 'messages' })).toContain('Öffne Messages, um sie zu lesen.');
});

it('does not reply to a hidden message', async () => {
  phone.list.items = [n({ app: 'Messages', who: '', text: '', hidden: true, canReply: true })];
  expect(await noticeCommand('reply to Ravi: hello')).toContain('Von Ravi sehe ich keine. Aber Android verbirgt in Messages');
  expect(await noticeCommand('reply to Messages: hello')).toContain('Von Messages sehe ich keine');
  expect(phone.sent).toEqual([]);
});

it('opens Android’s page when it is not allowed yet', async () => {
  phone.list = { state: 'off', items: [] };
  expect(await noticeCommand('read my notifications')).toContain('Erlaube Ultron');
  expect(phone.calls).toEqual(['list', 'allow']);
});

it('replies only after a yes', async () => {
  expect(await noticeCommand("reply to Ravi that I'm on my way")).toBe('An Ravi Kumar über WhatsApp: „I\'m on my way“ Soll ich das senden?');
  expect([phone.sent, replyWaits()]).toEqual([[], true]);
  expect(await noticeCommand('Yes, send it.')).toBe('An Ravi Kumar gesendet.');
  expect([phone.sent, replyWaits()]).toEqual([[{ key: 'k', text: "I'm on my way" }], false]);
  expect(await noticeCommand('yes')).toBeNull(); // once
  await noticeCommand('reply to Ravi: ठीक है');
  expect(await noticeCommand('हाँ')).toBe('An Ravi Kumar gesendet.');
});

it('does not send on a no, on something else, or much later', async () => {
  for (const [said, answer] of [['No', 'Nicht gesendet.'], ['Don’t send', 'Nicht gesendet.'], ['Nein', 'Nicht gesendet.'], ['Nicht senden', 'Nicht gesendet.'], ['volume 40', null], ['ja aber später', null]] as const) {
    await noticeCommand('reply to Ravi: hello');
    expect(await noticeCommand(said)).toBe(answer);
    expect(await noticeCommand('yes')).toBeNull();
  }
  await noticeCommand('reply to Ravi: hello');
  dropReply(); // "stop", while listening
  expect(await noticeCommand('yes')).toBeNull();
  await noticeCommand('reply to Ravi: hello');
  vi.useFakeTimers({ now: Date.now() + 61_000 });
  expect(await noticeCommand('yes')).toContain('eine Weile her');
  vi.useRealTimers();
  expect(phone.sent).toEqual([]);
});

it('says so when it can’t', async () => {
  expect(await noticeCommand('reply to City Power: thanks')).toContain('Von City Power sehe ich keine');
  phone.list.items = [n({}), n({ key: 'j', who: 'Ravi Shah' })];
  expect(await noticeCommand('reply to Ravi: hello')).toBe('Wen meinst du: Ravi Kumar, oder Ravi Shah? Sag die Antwort noch einmal mit dem ganzen Namen.');
  phone.list.items = [n({})];
  phone.gone = true;
  await noticeCommand('reply to Ravi: hello');
  expect(await noticeCommand('send it')).toContain('nicht senden');
});

it.each([
  ['Lies meine Benachrichtigungen vor', { do: 'read', chats: false, from: '' }],
  ['Hey Ultron, lies mir bitte meine neuen Nachrichten vor', { do: 'read', chats: true, from: '' }],
  ['kannst du meine Nachrichten vorlesen', { do: 'read', chats: true, from: '' }],
  ['Habe ich neue Nachrichten?', { do: 'read', chats: true, from: '' }],
  ['Habe ich neue Nachrichten von Anna?', { do: 'read', chats: true, from: 'Anna' }],
  ['lies die Nachrichten von Anna vor', { do: 'read', chats: true, from: 'Anna' }],
  ['Was habe ich verpasst?', { do: 'read', chats: false, from: '' }],
  ['Lies meine WhatsApp-Nachrichten', { do: 'read', chats: true, from: 'WhatsApp' }],
  ['Hat Ravi mir geschrieben?', { do: 'read', chats: true, from: 'Ravi' }],
  ['Antworte Anna, dass ich später komme', { do: 'reply', to: 'Anna', text: 'Dass ich später komme' }],
  ['Antworte Ravi Kumar: bis um 8', { do: 'reply', to: 'Ravi Kumar', text: 'bis um 8' }],
  ['antworte Anna ich bin unterwegs', { do: 'reply', to: 'Anna', text: 'ich bin unterwegs' }],
  ['Schreib Anna zurück, ich komme gleich', { do: 'reply', to: 'Anna', text: 'ich komme gleich' }],
  ['kannst du Anna antworten: alles klar', { do: 'reply', to: 'Anna', text: 'alles klar' }],
])('Deutsch: %s', (said, want) => expect(noticeAsk(said)).toEqual(want));

it.each(['lies die Nachrichten vor', 'was gibt es Neues', 'lies den Text vor', 'schreib eine Nachricht an Ravi', 'antworte mir auf Deutsch', 'antworte auf Englisch: was heißt Haus', 'antworte Anna', 'ja'])('Deutsch, keine Benachrichtigung: %s', (said) =>
  expect(noticeAsk(said)).toBeNull(),
);

it.each(['ja', 'Ja.', 'jawohl', 'jep', 'klar', 'okay', 'senden', 'Senden', 'abschicken', 'ja bitte', 'schick es ab', 'mach das', 'ja, Ultron', 'yes'])('Ja: %s', (s) => expect([isYes(s), isNo(s)]).toEqual([true, false]));
it.each(['nein', 'Nee.', 'nö', 'nicht senden', 'Nicht senden', 'abbrechen', 'stopp', 'stop', 'lass es', 'doch nicht', 'nein danke', 'no'])('Nein: %s', (s) => expect([isYes(s), isNo(s)]).toEqual([false, true]));
it.each(['ja aber', 'ja nein', 'nein senden', 'ja nicht senden', 'vielleicht', 'klar ist der Himmel blau', 'mach das Licht an', 'schick Anna ein Foto', ''])('weder noch: %s', (s) => expect([isYes(s), isNo(s)]).toEqual([false, false]));
