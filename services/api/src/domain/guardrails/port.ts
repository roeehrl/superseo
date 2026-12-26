/** The checks of chapter 23 over the model layer, the file store and the machines of this program. */
import { createGuardrails } from '@superseo/guardrails';
import { definePort, laterPort } from '../../wiring/define.ts';
import { createFramesOf } from './frames.ts';

export default definePort(['guardrails'], (parts) => {
  const machines = laterPort(parts, 'machines');
  return {
    guardrails: createGuardrails({
      model: laterPort(parts, 'model'),
      machines,
      framesOf: createFramesOf({ files: laterPort(parts, 'files'), machines }),
    }),
  };
});
