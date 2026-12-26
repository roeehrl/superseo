import { placeCases } from './places.ts';
import { textCases } from './text.ts';

export const cases = { ...textCases, ...placeCases };
