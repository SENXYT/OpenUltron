/** What is on all your devices. */
import { agenda } from '../extras/agenda';
import { thingShelf } from '../extras/bag';
import { studyShelf } from '../extras/focus';
import { taskShelf } from '../extras/tasks';
import { courseShelf, gradeShelf } from '../school/grades';
import { factShelf } from '../skills';
import { share } from './sync';

[taskShelf, agenda, factShelf, gradeShelf, courseShelf, studyShelf, thingShelf].forEach(share);
export { startSync } from './sync';
