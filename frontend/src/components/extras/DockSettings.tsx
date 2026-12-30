import { DEVICE } from '../../lib/device';
import { useState } from 'react';
import { dockChoice, setDock, type DockChoice } from '../../lib/extras/dock';
import { Card, Switch } from '../PhoneSettings';

export function DockSettings() {
  const [c, setC] = useState(dockChoice);
  const set = (change: Partial<DockChoice>) => {
    const next = { ...c, ...change };
    setDock(next);
    setC(next);
  };
  return (
    <fieldset>
      <legend>Ladegerät-Modus</legend>
      <Card>
        <Switch name="Von selbst beim Laden" now="Steckst du das Ladegerät ein, während Ultron offen ist, erscheint die Uhr" on={c.auto} onFlip={(auto) => set({ auto })} />
        <Switch name="Nachts dunkel" now="Von 22 bis 6 Uhr ganz dunkel und nur die Uhr" on={c.night} onFlip={(night) => set({ night })} />
        <Switch name="Termine zeigen" now={`Die nächsten Termine unter der Uhr. Wer am ${DEVICE} vorbeigeht, kann sie lesen`} on={c.events} onFlip={(events) => set({ events })} />
      </Card>
    </fieldset>
  );
}
