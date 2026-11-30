import type { OverdubExerciseTemplate } from '../../types.js';
import { FABER_NO_1 } from './faberNo1.js';
import { FABER_NO_2 } from './faberNo2.js';
import { FABER_NOS_3_TO_10 } from './faberNos3To10.js';

export { FABER_NO_1, FABER_NO_2 };

export const ALL_BICINIA: OverdubExerciseTemplate[] = [FABER_NO_1, FABER_NO_2, ...FABER_NOS_3_TO_10];
