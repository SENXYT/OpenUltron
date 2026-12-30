/** Photos of your books and of the board: only in this app's own database on the tablet. */
const STORE = 'files';
let opened: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((ok, no) => {
    const ask = indexedDB.open('ultron-school', 1);
    ask.onupgradeneeded = () => ask.result.createObjectStore(STORE);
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

export async function putFile(id: string, file: Blob): Promise<void> {
  await run('readwrite', (s) => s.put(file, id));
  void navigator.storage?.persist?.().catch(() => undefined); // not to be thrown away when the tablet is full
}
export const getFile = async (id: string): Promise<Blob | null> => (await run<Blob | undefined>('readonly', (s) => s.get(id))) ?? null;
export const dropFile = (id: string) => run<unknown>('readwrite', (s) => s.delete(id));
export const fileIds = () => run<string[]>('readonly', (s) => s.getAllKeys());

const LONGEST = 1600; // px: small print is still readable, and it is quickly sent
/** Small enough to send and to keep. Drawn anew: where and when it was taken is not in it any more. */
export async function shrink(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file);
  const by = Math.min(1, LONGEST / Math.max(image.width, image.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(image.width * by), height: Math.round(image.height * by) });
  try {
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; // under a picture that lets light through
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(image, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('no memory'))), 'image/jpeg', 0.85));
  } finally {
    image.close();
    c.width = c.height = 0;
  }
}
export const dataUrl = (b: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as string);
    r.onerror = () => no(r.error);
    r.readAsDataURL(b);
  });
