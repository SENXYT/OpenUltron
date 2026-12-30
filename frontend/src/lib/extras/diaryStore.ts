/** The diary: only in this app's own database on the tablet. Nothing here may ever talk to a network or a log. */
export type Entry = { id: string; at: number; text: string; mood?: number; kind?: 'evening' };

const STORE = 'entries';
let opened: Promise<IDBDatabase> | null = null;
const watching = new Set<() => void>();

function open(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((ok, no) => {
    const ask = indexedDB.open('ultron-diary', 1);
    ask.onupgradeneeded = () => ask.result.createObjectStore(STORE, { keyPath: 'id' });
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
async function write(act: (s: IDBObjectStore) => IDBRequest): Promise<void> {
  await run('readwrite', act);
  void navigator.storage?.persist?.().catch(() => undefined); // not to be thrown away when the tablet is full
  watching.forEach((f) => f());
}

const isEntry = (e: Partial<Entry> | null): e is Entry => !!e && typeof e.id === 'string' && typeof e.at === 'number' && typeof e.text === 'string';

/** Newest first. Throws when the diary can't be read. */
export const loadEntries = async (): Promise<Entry[]> => (await run<Entry[]>('readonly', (s) => s.getAll())).filter(isEntry).sort((a, b) => b.at - a.at);
export const putEntry = (e: Entry) => write((s) => s.put(e));
export const deleteEntry = (id: string) => write((s) => s.delete(id));
export const clearEntries = () => write((s) => s.clear());
/** Told after every change, also one by voice while the page is open. */
export const onDiary = (f: () => void): (() => void) => {
  watching.add(f);
  return () => void watching.delete(f);
};
