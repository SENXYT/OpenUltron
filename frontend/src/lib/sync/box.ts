/** Locks what goes to the shared store: packed small, then AES-256-GCM. The key is only ever on your devices. */
const b64 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0));
export const toBase64 = b64;
export const fromBase64 = bytes;

/** 32 random bytes, as text that fits into a code. */
export const newKey = (): string => b64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const isKey = (k: string): boolean => /^[\w-]{43}$/.test(k);
const load = (k: string) => crypto.subtle.importKey('raw', bytes(k.replace(/-/g, '+').replace(/_/g, '/') + '='), 'AES-GCM', false, ['encrypt', 'decrypt']);

const through = async (b: Uint8Array, s: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(s as unknown as TransformStream<Uint8Array, Uint8Array>)).arrayBuffer());

/** name: what this is. It is sealed in, so nobody can swap two boxes. */
export async function lock(data: Uint8Array, key: string, name: string): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const packed = await through(data, new CompressionStream('gzip'));
  const shut = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(name) }, await load(key), packed as BufferSource));
  const out = new Uint8Array(1 + iv.length + shut.length);
  out[0] = 1; // how it is packed
  out.set(iv, 1);
  out.set(shut, 13);
  return out;
}
/** Throws when the key is another one or somebody changed it. */
export async function unlock(box: Uint8Array, key: string, name: string): Promise<Uint8Array> {
  if (box[0] !== 1 || box.length < 30) throw new Error('box');
  const open = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.slice(1, 13), additionalData: new TextEncoder().encode(name) }, await load(key), box.slice(13) as BufferSource);
  return through(new Uint8Array(open), new DecompressionStream('gzip'));
}
