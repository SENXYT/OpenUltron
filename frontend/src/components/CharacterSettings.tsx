/** Settings, "Charakter": what Ultron is called, how he talks, his voice and his colour. */
import { DEVICE } from '../lib/device';
import { useEffect, useState } from 'react';
import { nameOf, tidyName, TONES, type Tone } from '../lib/character';
import { nativeVoices, type NativeVoice } from '../lib/phone';
import type { Settings } from '../pages/UltronPage';
import { Card, Colours, Pick } from './PhoneSettings';

type Props = { settings: Settings; update: (patch: Partial<Settings>) => void; accents: Record<Settings['accent'], { label: string; c: string }>; onTry: () => void };

export function CharacterSettings({ settings: s, update, accents, onTry }: Props) {
  const [voices, setVoices] = useState<NativeVoice[]>([]);
  useEffect(() => void nativeVoices(s.lang).then(setVoices), [s.lang]);
  const male = s.kokoroVoice[1] === 'm';
  const some = voices.filter((v) => (v.male ?? male) === male);
  const pick = (patch: Partial<Settings>) => (update(patch), setTimeout(onTry, 50)); // hear it at once
  return (
    <>
      <label>
        Name
        <input value={s.botName} onChange={(e) => update({ botName: tidyName(e.target.value) })} placeholder="Ultron" autoComplete="off" />
      </label>
      {nameOf(s) !== 'Ultron' && <p className="jv-hint">In der App hört er auf {nameOf(s)}. Aus anderen Apps rufst du ihn weiter mit „Ultron“: Nur dieses Wort erkennt das {DEVICE} ohne Internet.</p>}
      <fieldset>
        <legend>So redet er</legend>
        <Card>
          {(Object.keys(TONES) as Tone[]).map((t) => (
            <label key={t} className="ps-row">
              <span><b>{TONES[t].name}</b><small>{TONES[t].about}</small></span>
              <input type="radio" name="tone" checked={s.tone === t} onChange={() => update({ tone: t })} />
            </label>
          ))}
        </Card>
      </fieldset>
      <Pick name="Stimme" now={male ? 'bm_george' : 'bf_emma'} from={[['bm_george', 'Männlich'], ['bf_emma', 'Weiblich']]} onPick={(v) => pick({ kokoroVoice: v, voiceName: '' })} />
      {some.length > 1 && (
        <label>
          Welche Stimme
          <select value={some.some((v) => v.name === s.voiceName) ? s.voiceName : ''} onChange={(e) => pick({ voiceName: e.target.value })}>
            <option value="">Automatisch, die beste</option>
            {some.map((v, i) => <option key={v.name} value={v.name}>Stimme {i + 1}{v.online ? ' (braucht Internet)' : ''}</option>)}
          </select>
        </label>
      )}
      <button className="jv-reset" onClick={onTry}>Probe hören</button>
      <Colours s={s} accents={accents} update={update} />
      <p className="jv-hint">Du kannst es auch sagen: „Du heißt ab jetzt Jarvis“, „Sei witziger“, „Rede wie ein Butler“, „Deine Farbe soll blau sein“ oder „Sei wieder normal“.</p>
    </>
  );
}
