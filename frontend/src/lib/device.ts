/** What Ultron calls the device it runs on. Both words are neuter, so the sentences around them stay the same. */
export const DEVICE = typeof screen !== 'undefined' && Math.min(screen.width, screen.height) < 600 ? 'Handy' : 'Tablet';
