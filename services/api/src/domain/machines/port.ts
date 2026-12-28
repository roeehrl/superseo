/** The machines of chapter 21, for every handler and every job. */
import { definePort } from '../../wiring/define.ts';
import { createMachines } from './transition.ts';

export default definePort(['machines'], ({ config }) => ({
  machines: createMachines({ hard: config.hard }),
}));
