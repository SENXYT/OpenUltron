import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ calls: [] as [string, unknown][], state: 'done', fail: false, wait: null as Promise<void> | null }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (c: string, a: unknown) => {
    native.calls.push([c, a]);
    if (c.endsWith('|halt')) return undefined;
    await native.wait;
    if (native.fail) throw { message: 'no' };
    return { state: native.state };
  },
}));

import { parseCommand } from './commands';
import { noticeAsk } from './notices';
import { copyText, parseLoose, parseWriting, write, type Writing } from './write';

const LIST = 'Einkaufsliste\n- Milch\n- Eier\n- Brot';
const list = (...things: string[]) => ['Einkaufsliste', ...things.map((t) => `- ${t}`)].join('\n');

/** What you say, and what it becomes. All of these must reach parseWriting: no other instant command may take them first. */
const SAID: [string, Writing][] = [
  ['Schreib in Notes eine Einkaufsliste mit Milch, Eiern und Brot', { app: 'notes', title: 'Einkaufsliste', text: LIST }],
  ['schreib in notes eine einkaufsliste mit milch eiern und brot', { app: 'notes', title: 'Einkaufsliste', text: LIST }],
  ['schreib mir eine einkaufsliste mit milch eier brot in notes', { app: 'notes', title: 'Einkaufsliste', text: LIST }],
  ['Schreib eine Einkaufsliste in Notes mit Milch, Eiern und Brot.', { app: 'notes', title: 'Einkaufsliste', text: LIST }],
  ['Hey Ultron, kannst du mir bitte in Samsung Notes eine Einkaufsliste mit Milch Eiern und Brot schreiben?', { app: 'notes', title: 'Einkaufsliste', text: LIST }],
  ['Erstelle in Notizen eine Einkaufsliste: Milch, Eier, Brot', { app: 'notes', title: 'Einkaufsliste', text: LIST }],
  ['mach in den notizen eine einkaufsliste mit milch eiern und brot bitte', { app: 'notes', title: 'Einkaufsliste', text: LIST }],
  ['schreib in notes einen einkaufszettel mit zwei liter milch 6 eier rote paprika und eine packung nudeln', { app: 'notes', title: 'Einkaufszettel', text: 'Einkaufszettel\n- Zwei Liter Milch\n- 6 Eier\n- Rote Paprika\n- Eine Packung Nudeln' }],
  ['Schreib in Notes eine Einkaufsliste mit zwei Liter Milch, 1,5 Kilo Kartoffeln, Coca Cola und einem Brot', { app: 'notes', title: 'Einkaufsliste', text: list('Zwei Liter Milch', '1,5 Kilo Kartoffeln', 'Coca Cola', 'Ein Brot') }],
  ['schreib in notes eine einkaufsliste mit milch coca cola und brot', { app: 'notes', title: 'Einkaufsliste', text: list('Milch', 'Coca', 'Cola', 'Brot'), ask: 'milch coca cola und brot' }],
  ['schreib in notes eine packliste mit socken zahnbürste ladekabel', { app: 'notes', title: 'Packliste', text: 'Packliste\n- Socken\n- Zahnbürste\n- Ladekabel', ask: 'socken zahnbürste ladekabel' }],
  ['Schreib in Notes eine to do Liste mit Wäsche waschen, Müll rausbringen und Mama anrufen', { app: 'notes', title: 'To-do-Liste', text: 'To-do-Liste\n- Wäsche waschen\n- Müll rausbringen\n- Mama anrufen' }],
  ['Schreib in Notes eine Einkaufsliste für Lasagne', { app: 'notes', title: 'Einkaufsliste', ask: 'eine Einkaufsliste für Lasagne' }],
  ['Schreib in Notes eine Liste mit zehn guten Filmen', { app: 'notes', title: 'Liste', ask: 'eine Liste mit zehn guten Filmen' }],
  ['Schreib in Notes eine Einkaufsliste', { app: 'notes', title: 'Einkaufsliste', text: 'Einkaufsliste' }],
  ['Notier in Notizen: Zahnarzt am Freitag um 10', { app: 'notes', text: 'Zahnarzt am Freitag um 10' }],
  ['notier in notizen zahnarzt am freitag um 10', { app: 'notes', text: 'Zahnarzt am freitag um 10' }],
  ['notiere mir zahnarzt am freitag um 10', { app: 'notes', text: 'Zahnarzt am freitag um 10' }],
  ['Schreib in meine Notizen, der Schlüssel liegt bei Tom', { app: 'notes', text: 'Der Schlüssel liegt bei Tom' }],
  ['Mach eine Notiz: Paket bei Müller abholen', { app: 'notes', text: 'Paket bei Müller abholen' }],
  ['mach mir eine neue notiz paket bei müller abholen', { app: 'notes', text: 'Paket bei müller abholen' }],
  ['Kannst du eine Notiz machen: Paket abholen', { app: 'notes', text: 'Paket abholen' }],
  ['kannst du in notes schreiben dass der müll raus muss', { app: 'notes', text: 'Dass der müll raus muss', ask: 'eine kurze Notiz, dass der müll raus muss' }],
  ['schreib mir ne einkaufsliste in die notizen milch eier brot', { app: 'notes', title: 'Einkaufsliste', text: LIST }],
  ['Schreibe einen Einkaufszettel in Samsung Notes: Milch, Käse', { app: 'notes', title: 'Einkaufszettel', text: 'Einkaufszettel\n- Milch\n- Käse' }],
  ['Schreib hier ein kurzes Gedicht über Katzen', { app: 'hier', ask: 'ein kurzes Gedicht über Katzen' }],
  ['Schreib hier: Ruf mich an, bitte.', { app: 'hier', text: 'Ruf mich an, bitte.' }],
  ['Schreib in WhatsApp ruf mich an bitte', { app: 'WhatsApp', text: 'Ruf mich an bitte' }],
  ['Neue Notiz: Paket abholen', { app: 'notes', text: 'Paket abholen' }],
  ['Schreib in Notes: eine Tüte mit Pfand steht im Keller', { app: 'notes', text: 'Eine Tüte mit Pfand steht im Keller' }],
  ['Schreib in Notes einen Brief an meinen Vermieter wegen der Heizung', { app: 'notes', ask: 'einen Brief an meinen Vermieter wegen der Heizung' }],
  ['schreib einen brief an meinen vermieter wegen der heizung in notes', { app: 'notes', ask: 'einen brief an meinen vermieter wegen der heizung' }],
  ['Schreib in Notes ein kurzes Gedicht über den Herbst', { app: 'notes', ask: 'ein kurzes Gedicht über den Herbst' }],
  ['Mach eine Notiz, dass der Müll raus muss', { app: 'notes', text: 'Dass der Müll raus muss', ask: 'eine kurze Notiz, dass der Müll raus muss' }],
  ['Mach eine Notiz über Katzen', { app: 'notes', ask: 'über Katzen' }],
  ['Schreib hier: Ich komme später', { app: 'hier', text: 'Ich komme später' }],
  ['schreib hier ich komme später', { app: 'hier', text: 'Ich komme später' }],
  ['Tippe hier rein ich komme später', { app: 'hier', text: 'Ich komme später' }],
  ['schreib ich komme später hier rein', { app: 'hier', text: 'Ich komme später' }],
  ['Schreib in dieses Feld: Musterstraße 5', { app: 'hier', text: 'Musterstraße 5' }],
  ['Schreib hier eine Antwort, dass ich keine Zeit habe', { app: 'hier', ask: 'eine Antwort, dass ich keine Zeit habe' }],
  ['Schreib in WhatsApp: Bin gleich da', { app: 'WhatsApp', text: 'Bin gleich da' }],
  ['schreib in whatsapp bin gleich da', { app: 'WhatsApp', text: 'Bin gleich da' }],
  ['Schreib in WhatsApp an Mama: Bin gleich da', { app: 'WhatsApp', to: 'Mama', text: 'Bin gleich da' }],
  ['Schreib in WhatsApp Mama, dass ich später komme', { app: 'WhatsApp', to: 'Mama', ask: 'eine kurze Nachricht an Mama, dass ich später komme' }],
  ['Schreib in WhatsApp eine Nachricht an Mama, dass ich später komme', { app: 'WhatsApp', to: 'Mama', ask: 'eine Nachricht an Mama, dass ich später komme' }],
  ['Schreib in Google Docs eine Zusammenfassung über Photosynthese', { app: 'Google Docs', ask: 'eine Zusammenfassung über Photosynthese' }],
  ['schreib in google docs heute war ein guter tag', { app: 'Google Docs', text: 'Heute war ein guter tag' }],
  ['Schreib in Gmail eine Mail, dass ich krank bin', { app: 'Gmail', ask: 'eine Mail, dass ich krank bin' }],
  ['Schreib eine Mail in Gmail, dass ich krank bin', { app: 'Gmail', ask: 'eine Mail, dass ich krank bin' }],
  ['Schreib in der App Obsidian heute war gut', { app: 'Obsidian', text: 'Heute war gut' }],
  ['Schreib in Obsidian: heute war gut', { app: 'Obsidian', text: 'Heute war gut', maybe: true }],
  ['schreib in whatsapp an mama ich komme später', { app: 'WhatsApp', to: 'Mama', text: 'Ich komme später' }],
  ['schreib in whatsapp mama ich komme später', { app: 'WhatsApp', to: 'Mama', text: 'Ich komme später' }],
  ['schreib bei whatsapp der gruppe familie dass wir um acht da sind', { app: 'WhatsApp', to: 'Familie', ask: 'eine kurze Nachricht an familie, dass wir um acht da sind' }],
  ...['Schreib das in Notes', 'schreib es in notes', 'schreib deine antwort in notes', 'schreib das gedicht in notes', 'schreib das rezept in notes', 'schreib das von eben in meine notizen', 'schreib in notes was du gerade gesagt hast', 'schreib mir das bitte in notes auf', 'notier das', 'notier mir das bitte', 'Schreib in Notes: deine letzte Antwort']
    .map((s): [string, Writing] => [s, { app: 'notes', last: true }]),
  ['Schreib Milch, Eier und Brot in Notes', { app: 'notes', text: 'Milch, Eier und Brot' }],
  ['schreib ich rufe an weil es dringend ist in notes', { app: 'notes', text: 'Ich rufe an weil es dringend ist' }],
  ['mach eine einkaufsliste in notes mit milch eiern und brot', { app: 'notes', title: 'Einkaufsliste', text: LIST }],
  ['schreib das hier rein', { app: 'hier', last: true }],
  ['schreib deine letzte antwort in word', { app: 'Word', last: true }],
  ['schreib den text in whatsapp', { app: 'WhatsApp', last: true }],
  ['Öffne Notes und schreib eine Einkaufsliste mit Milch, Eiern und Brot', { app: 'notes', title: 'Einkaufsliste', text: LIST }],
  ['öffne samsung notes und schreib hallo welt', { app: 'notes', text: 'Hallo welt' }],
  ['Öffne Notes, mach eine neue Notiz und schreib da rein: Zahnarzt am Freitag', { app: 'notes', text: 'Zahnarzt am Freitag' }],
  ['öffne notes und erstelle ein neues dokument und schreib zahnarzt am freitag', { app: 'notes', text: 'Zahnarzt am freitag' }],
  ['Mach ein neues Dokument auf und schreib Hallo Welt rein', { app: 'notes', text: 'Hallo Welt' }],
  ['erstelle in notes eine neue notiz und schreib hallo welt', { app: 'notes', text: 'Hallo welt' }],
  ['Kannst du Notes öffnen und ein Gedicht über Katzen schreiben', { app: 'notes', ask: 'ein Gedicht über Katzen' }],
  ['schreib hier mal was über photosynthese', { app: 'hier', ask: 'was über photosynthese' }],
];

const NOT = [
  'Schreib mir ein Gedicht', 'Schreib ein Gedicht über Katzen', 'Schreib mir eine Einkaufsliste', 'Schreib Mama eine Nachricht', 'Schreib Mama eine Nachricht, dass ich später komme', 'Schreib Anna, ich komme später',
  'Schreib ins Tagebuch', 'Schreib ins Tagebuch: heute war schön', 'Schreib in mein Tagebuch: heute war schön', 'Schreib in mein Tagebuch heute war schön', 'Notiere ins Tagebuch: heute war schön',
  'Wie schreibt man Rhythmus?', 'Wie schreibt man eine Notiz?', 'Erinnere mich an den Zahnarzt', 'Erinnere mich um 10 an die Notizen', 'Merk dir, dass ich Tee mag', 'Notier dir, dass ich Tee mag',
  'Schreib in zwei Sätzen, was Photosynthese ist', 'Schreib in Stichpunkten: was ist Photosynthese', 'Schreib auf Englisch: ich bin krank', 'Schreib in Englisch: ich bin krank', 'Schreib in einer Mail: ich bin krank',
  'Schreib Mama in WhatsApp, dass ich später komme', 'Schreib Mama in WhatsApp bin gleich da', 'Schreib hier nicht so viel', 'Schreib weniger', 'Schreib', 'Schreib in Notes', 'Schreib hier', 'Öffne Notes', 'Öffne WhatsApp', 'Mach Notes auf', 'Lies meine Notizen vor', 'Mach die Musik aus', 'Mach die Notiz weg', 'Lösche die Notiz',
  'Was steht in Notes?', 'Hallo', '', 'Mach das Licht an', 'Stell einen Timer auf 5 Minuten', 'Antworte Mama: bin gleich da', 'Mach eine private Notiz: heute war schön', 'Spiel Notes ab', 'Was ist WhatsApp?',
  'Tippe in WhatsApp auf den Chat mit Mama', 'Tippe hier auf Weiter', 'tipp in notes auf das plus',
  ...['Python', 'Java', 'JavaScript', 'HTML', 'LaTeX', 'C++', 'Dialekt', 'Plattdeutsch', 'Schweizerdeutsch', 'Prosa', 'Emojis', 'Rot', 'Fett', 'Kursiv', 'der Vergangenheit'].map((s) => `Schreib in ${s}: ich habe Hunger`),
  'schreib hier bitte kürzer', 'schreib hier bitte auf deutsch', 'schreib hier nichts mehr', 'schreib hier bitte nicht so viel', 'schreib hier niemals englisch', 'schreib hier auf deutsch weiter',
  'schreib mir eine Erklärung, wie man Bilder in WhatsApp verschickt', 'schreib eine geschichte über eine reise in die docs',
  'mach in notes die schrift größer', 'mach in notes den dunklen modus an', 'erstelle einen ordner in notes', 'mach die notiz größer', 'mach die notiz rot', 'neue notiz öffnen', 'mach eine notiz und erinnere mich morgen daran', 'notiere dich',
];

describe('what you want written', () => {
  it.each(SAID)('%s', (said, want) => {
    expect(parseWriting(said)).toEqual(want);
    expect(parseCommand(said)).toBeNull();
    expect(noticeAsk(said)).toBeNull();
  });
  it.each(NOT)('not: %s', (said) => expect(parseWriting(said)).toBeNull());
  it('keeps up with very long sentences', () => {
    const start = performance.now();
    parseWriting(`Schreib ${'eine Notiz in der App hier '.repeat(200)}`);
    parseWriting(`Schreib in Notes eine Einkaufsliste mit ${'milch und eier '.repeat(200)}`);
    parseWriting(`Schreib ${'a '.repeat(3000)}`);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe('without a place, while a page to write on is in front', () => {
  it.each<[string, string, Writing]>([
    ['Schreib Hallo Welt', 'field', { app: 'hier', text: 'Hallo Welt' }],
    ['schreib noch butter dazu', 'field', { app: 'hier', text: 'Butter' }],
    ['Schreib eine Einkaufsliste mit Milch, Eiern und Brot', 'field', { app: 'hier', title: 'Einkaufsliste', text: LIST }],
    ['Schreib mir ein Gedicht über Katzen', 'notes', { app: 'notes', ask: 'ein Gedicht über Katzen' }],
    ['schreib das auf', 'notes', { app: 'notes', last: true }],
  ])('%s (%s)', async (said, at, want) => {
    const got = await parseLoose(said, async () => at);
    expect(got).toEqual(want);
    expect(await parseLoose(said, async () => '')).toBeNull();
  });
  it.each(['Schreib weniger', 'Schreib auf Englisch: ich bin krank', 'Schreib ins Tagebuch: heute war schön', 'Schreib Mama eine Nachricht, dass ich später komme', 'Wie spät ist es?', 'Tippe auf Weiter', 'Schreib', 'Stell einen Timer', 'Schreib bitte kürzer', 'schreib wie ein pirat'])('not: %s', async (said) => {
    const where = vi.fn(async () => 'field');
    expect(await parseLoose(said, where)).toBeNull();
    expect(where).not.toHaveBeenCalled();
  });
});

describe('writes it', () => {
  const never = async () => { throw new Error('no AI needed'); };
  const on = () => new AbortController().signal;
  beforeEach(() => void Object.assign(native, { calls: [], state: 'done', fail: false, wait: null }));

  it('hands Notes the finished list, without an AI', async () => {
    expect(await write({ app: 'notes', title: 'Einkaufsliste', text: LIST }, never, on())).toEqual({ ok: true, said: 'Deine Einkaufsliste steht in Notes.', text: LIST, copy: false, state: 'done' });
    expect(native.calls).toEqual([['plugin:ultronwrite|notes', { title: 'Einkaufsliste', text: LIST }]]);
  });

  it('types here and into other apps, and says that nothing was sent', async () => {
    expect((await write({ app: 'hier', text: 'Hallo' }, never, on())).said).toBe('Der Text steht im Feld. Gesendet habe ich nichts.');
    expect((await write({ app: 'WhatsApp', text: 'Hallo' }, never, on())).said).toBe('Der Text steht in WhatsApp. Schau, ob es der richtige Chat ist. Gesendet habe ich nichts.');
    expect(native.calls.map(([, a]) => a)).toEqual([{ app: '', text: 'Hallo', to: '' }, { app: 'WhatsApp', text: 'Hallo', to: '' }]);
  });

  it.each([
    ['sent', /Schau bitte kurz nach/, true], ['noservice', /Bedienungshilfen.*Ultron Pilot.*kopieren/, true], ['nofield', /kein Feld.*kopieren/, true], ['self', /Öffne zuerst die App.*kopieren/, true],
    ['blocked', /Geld, Passwörter/, true], ['password', /Passwörter, Codes/, true], ['noapp', /WhatsApp finde ich.*nicht.*kopieren/, true], ['locked', /gesperrt/, true], ['stopped', /aufgehört/, false],
    ['busy', /Pilot arbeitet/, true], ['behind', /Über anderen Apps einblenden/, true], ['failed', /nicht geklappt.*kopieren/, true], ['etwas neues', /nicht geklappt/, true],
  ] as const)('says honestly: %s', async (state, said, copy) => {
    native.state = state;
    const got = await write({ app: 'WhatsApp', text: 'Hallo' }, never, on());
    expect(got).toMatchObject({ ok: false, text: 'Hallo', copy });
    expect(got.said).toMatch(said);
    expect((await write({ app: 'notes', text: 'Hallo' }, never, on())).ok).toBe(false);
  });

  it('writes to somebody only in their chat', async () => {
    const w: Writing = { app: 'WhatsApp', to: 'Mama', text: 'Hallo' };
    expect((await write(w, never, on())).said).toBe('Der Text steht in WhatsApp, im Chat mit Mama. Gesendet habe ich nichts.');
    expect(native.calls).toEqual([['plugin:ultronwrite|type', { app: 'WhatsApp', text: 'Hallo', to: 'Mama' }]]);
    native.state = 'nochat';
    expect(await write(w, never, on())).toMatchObject({ ok: false, copy: true, said: expect.stringContaining('Den Chat mit Mama habe ich nicht gesehen') });
    native.state = 'pasted';
    expect(await write(w, never, on())).toMatchObject({ ok: true, copy: false, said: expect.stringContaining('kopiere es noch einmal') });
  });

  it('offers a copy when the plugin fails', async () => {
    native.fail = true;
    expect(await write({ app: 'notes', text: 'Hallo' }, never, on())).toMatchObject({ ok: false, copy: true, said: expect.stringContaining('Notes hat nicht geklappt') });
  });

  it('lets the AI compose, and takes only the text', async () => {
    const compose = vi.fn(async () => 'Klar! Hier ist der Brief:\n\n**Sehr geehrter Herr Muster,**\n\ndie Heizung ist kalt.');
    const got = await write({ app: 'notes', ask: 'einen Brief wegen der Heizung' }, compose, on());
    expect(got.text).toBe('Sehr geehrter Herr Muster,\n\ndie Heizung ist kalt.');
    expect(compose).toHaveBeenCalledWith(expect.stringMatching(/einen Brief wegen der Heizung.*nur mit dem Text.*keine Einleitung.*kein Markdown/));
    expect((await write({ app: 'hier', ask: 'x' }, async () => '„Bin krank.“', on())).text).toBe('Bin krank.');
  });

  it('writes nothing when no AI answers, or your words when it only had to polish them', async () => {
    for (const none of [async () => '', async () => '  ', never]) expect(await write({ app: 'notes', ask: 'einen Brief' }, none, on())).toMatchObject({ ok: false, text: '', copy: false });
    expect(native.calls).toEqual([]);
    expect(await write({ app: 'notes', text: 'Dass Müll ist', ask: 'eine Notiz' }, async () => '', on())).toMatchObject({ ok: true, text: 'Dass Müll ist' });
  });

  it('lets the AI separate a list, but not change it', async () => {
    const w = parseWriting('schreib in notes eine einkaufsliste mit milch coca cola und brot')!;
    expect((await write(w, async () => '- Milch\n- Coca Cola\n- Brot', on())).text).toBe(list('Milch', 'Coca Cola', 'Brot'));
    for (const wrong of ['- Milch\n- Coca Cola\n- Brot\n- Butter', 'Milch\nBrot', 'Gerne!', '']) expect((await write(w, async () => wrong, on())).text).toBe(w.text);
  });

  it('stops: before, while the AI writes, and while the tablet does', async () => {
    const gone = new AbortController();
    gone.abort();
    expect(await write({ app: 'notes', text: 'x' }, never, gone.signal)).toMatchObject({ ok: false, copy: false });
    const during = new AbortController();
    await write({ app: 'notes', ask: 'x' }, async () => (during.abort(), 'Text'), during.signal);
    expect(native.calls).toEqual([]);

    const typing = new AbortController();
    let end = () => {};
    native.wait = new Promise((r) => (end = r));
    native.state = 'stopped';
    const got = write({ app: 'hier', text: 'x' }, never, typing.signal);
    await Promise.resolve();
    typing.abort();
    end();
    expect(await got).toMatchObject({ ok: false, copy: false, said: 'Okay, ich habe aufgehört.' });
    expect(native.calls.map(([c]) => c)).toEqual(['plugin:ultronwrite|type', 'plugin:ultronwrite|halt']);
  });

  it('copies for the card', async () => {
    expect(await copyText('Hallo')).toBe(true);
    expect(native.calls).toEqual([['plugin:ultronwrite|copy', { text: 'Hallo' }]]);
    native.fail = true;
    expect(await copyText('Hallo')).toBe(false);
  });
});
