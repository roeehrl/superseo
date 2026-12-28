/**
 * The model layer of the main server and of the worker. The admin server has none: it can write a provider's
 * key and has no way to open one (chapter 24 section 8), so what needs a model there is a job.
 */
import { definePort } from '../../wiring/define.ts';
import { notOnAdmin } from '../../wiring/unbuilt.ts';
import { createLayer } from './layer.ts';

export default definePort(['model'], (parts) => ({
  model: parts.server === 'admin' ? notOnAdmin('model') : createLayer(parts),
}));
