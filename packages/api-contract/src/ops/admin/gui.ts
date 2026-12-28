/**
 * `gui` of the admin registry: The screen list, views and intents of the admin app. The schemas are those of the
 * main file. What differs is D35: a page of the admin app is read by its controls, and never by its content.
 */
import { z } from 'zod';
import { adminRoleSchema } from '../../manifest/access.ts';
import { adminContracts, operation } from '../contract.ts';
import {
  endedLinkSchema,
  intentFields,
  oneViewInput,
  oneViewSchema,
  pageControlsSchema,
  pageResultOf,
  screenManifestOf,
  seenViewOf,
  sentIntentOf,
  showingLevelSchema,
  viewIdField,
  viewRegisterInput,
  viewResultInputOf,
  viewResultTakenSchema,
  viewSchema,
  viewStatePutInput,
} from '../main/gui.ts';

/** The admin app has no mode, and always wears the night chart (17 section 3), so it has no more than this. */
export const adminPrefsSchema = z.strictObject({ showing_level: showingLevelSchema });

/** The `result` that a page of the admin app sends. One with content does not fit, and is not read. */
export const adminPageResultSchema = pageResultOf(pageControlsSchema);

export default adminContracts('gui', {
  'gui.manifest': operation({
    input: z.strictObject({}),
    output: screenManifestOf(adminRoleSchema),
  }),

  'gui.view_list': operation({
    input: z.strictObject({}),
    output: z.strictObject({ views: z.array(viewSchema) }),
  }),

  'gui.view_state_get': operation({
    input: z.strictObject(viewIdField),
    output: seenViewOf(pageControlsSchema),
  }),

  'gui.intent_send': operation({
    input: z.strictObject(intentFields),
    output: sentIntentOf(pageControlsSchema),
  }),

  'gui.link_set': operation({
    input: z.strictObject(viewIdField),
    output: oneViewSchema,
  }),

  'gui.link_remove': operation({
    input: z.strictObject(viewIdField),
    output: endedLinkSchema,
  }),

  'gui.prefs_get': operation({
    input: z.strictObject({}),
    output: adminPrefsSchema,
  }),

  'gui.prefs_set': operation({
    input: adminPrefsSchema,
    output: adminPrefsSchema,
  }),

  'gui.view_register': operation({
    input: viewRegisterInput,
    /** Its id is what the page opens its stream with, and what it names from then on. */
    output: oneViewSchema,
  }),

  'gui.view_state_put': operation({ input: viewStatePutInput, output: oneViewSchema }),

  'gui.view_result_post': operation({
    input: viewResultInputOf(adminPageResultSchema),
    output: viewResultTakenSchema,
  }),

  'gui.showing_stop': operation({ input: oneViewInput, output: oneViewSchema }),
  'gui.showing_resume': operation({ input: oneViewInput, output: oneViewSchema }),
});
