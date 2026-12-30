/** Your handwriting samples: only in this app's own database on the tablet. Nothing here may ever talk to a network. */
import { checked, type Samples, type Variant } from './model';

const STORE = 'glyphs';
let opened: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((ok, no) => {
    const ask = indexedDB.open('ultron-hand', 1);
    ask.onupgradeneeded = () => ask.result.createObjectStore(STORE, { keyPath: 'char' });
    ask.onsuccess = () => {
      ask.result.onclose = () => (opened = null); // Android closed it: the next call opens it again
      ok(ask.result);
    };
    ask.onerror = () => no(ask.error);
  }).catch((e) => {
    opened = null;
    throw e;
  });
  return opened;
}

/** Done once it is really on the tablet, not when the request was taken. */
async function run<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction(STORE, mode);
    const ask = act(t.objectStore(STORE));
    t.oncomplete = () => ok(ask.result);
    t.onabort = t.onerror = () => no(t.error ?? ask.error);
  });
}

export async function loadSamples(): Promise<{ samples: Samples; broken: string[] }> {
  const rows = await run<unknown[]>('readonly', (s) => s.getAll());
  void navigator.storage?.persist?.().catch(() => undefined); // not to be thrown away when the tablet is full
  return checked(rows);
}
export const saveSample = (char: string, variants: Variant[]) => run<unknown>('readwrite', (s) => (variants.length ? s.put({ char, variants }) : s.delete(char)));
export const deleteSamples = () => run<unknown>('readwrite', (s) => s.clear());
