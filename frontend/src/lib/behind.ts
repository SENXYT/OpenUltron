/**
 * Is another app in front of Ultron? In the tablet app the page counts as "visible" while it answers from the
 * background (MainActivity.kt, work), or Android would freeze it: so the app says itself whether you can see it.
 */
export const behind = (): boolean => (globalThis as { ultronBehind?: boolean }).ultronBehind ?? (typeof document !== 'undefined' && document.hidden);
