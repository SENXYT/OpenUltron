/** What Ultron calls the device it runs on. Both words are neuter, so the sentences around them stay the same. */
const side = typeof screen === 'undefined' ? 0 : Math.min(screen.width, screen.height); // 0: a test
export const DEVICE = side > 0 && side < 600 ? 'Handy' : 'Tablet';
