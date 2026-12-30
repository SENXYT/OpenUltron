/** Out of the app only when you tap Save or Share (SharePlugin.kt). */
import { invoke } from '@tauri-apps/api/core';

export type Out = { name: string; mime: 'image/png' | 'application/pdf' | 'text/plain'; data: string }; // data: base64

/** Into the tablet's gallery (PNG) or its downloads (the rest). `where`: the folder, to tell you. */
export const saveFile = (file: Out) => invoke<{ where: string }>('plugin:ultronshare|save', file);
/** `to`: where it went. Without Samsung Notes Android's share menu opens instead. */
export const shareFiles = (files: Out[], to: 'notes' | '') => invoke<{ to: 'notes' | 'menu' }>('plugin:ultronshare|share', { files, to });

export const base64 = (b: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok((r.result as string).split(',', 2)[1]);
    r.onerror = () => no(r.error);
    r.readAsDataURL(b);
  });
