/** What is on all your devices. */
import { agenda } from '../extras/agenda';
import { taskShelf } from '../extras/tasks';
import { factShelf } from '../skills';
import { share } from './sync';

[taskShelf, agenda, factShelf].forEach(share);
export { startSync } from './sync';
