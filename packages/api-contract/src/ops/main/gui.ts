/**
 * `gui` of the main registry: The screen list, views and intents. Chapter 01 section 11, chapter 18b
 * section 4.6. The admin server has the same lines, and its file takes from here what the two share.
 */
import { z } from 'zod';
import { type MainRole, mainRoles } from '../../manifest/access.ts';
import { outsideTextSchema } from '../../primitives/answer.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { shownOnce } from '../tags.ts';

/* The screen list. */

const screenParamSchema = z.strictObject({
  name: z.string(),
  in: z.enum(['path', 'query']),
  type: z.enum(['id', 'key', 'text', 'enum', 'boolean', 'date', 'number', 'window']),
  values: z.array(z.string()).optional(),
  /** What a missing or a wrong value opens. */
  default: z.string().optional(),
  /** Two dates may stand in place of a listed window. */
  two_dates: z.boolean().optional(),
  required: z.boolean().optional(),
});

/** What `gui.manifest` answers. `role` says who may open a screen, in the roles of that app. */
export const screenManifestOf = <Role extends z.ZodType<string>>(role: Role) =>
  z.strictObject({
    /** A client that has this hash has this list. */
    hash: z.string(),
    screens: z.array(
      z.strictObject({
        name: z.string(),
        sentence: z.string(),
        address: z.string(),
        other_addresses: z.array(z.string()),
        menu_path: z.array(z.string()),
        params: z.array(screenParamSchema),
        role,
        shell: z.enum(['desktop', 'phone']),
        power_mode: z.boolean(),
        can_be_shown: z.boolean(),
        /** The test ids that a mark may anchor to. */
        marks: z.array(z.string()),
        /** What the agent bar adds after "is showing you". */
        agent_bar: z.string().nullable(),
        operations: z.array(z.string()),
      }),
    ),
    shell_operations: z.array(z.string()),
    pages_outside: z.array(z.string()),
    states: z.array(z.string()),
  });

/* A view: one open tab of a person, in one app and one organization. */

export const screenParamsSchema = z.record(z.string().min(1).max(100), z.string().max(500));

/** What a page reports of itself, with `gui.view_register` and `gui.view_state_put`. Never what it shows. */
export const viewStateSchema = z.strictObject({
  screen: z.string().min(1).max(100),
  params: screenParamsSchema,
  /** In front, and not hidden behind another tab. */
  focused: z.boolean(),
  /** It holds unsaved edits. */
  dirty: z.boolean(),
});

export const viewSchema = z.strictObject({
  id: idSchema,
  ...viewStateSchema.shape,
  reported_at: timestampSchema,
  /** When it was last in front. Null: not since it was opened. */
  focused_at: timestampSchema.nullable(),
  /** The agent that the bar names. A tab has one at a time. */
  link: z
    .strictObject({
      name: z.string(),
      /** Null for a script's token. */
      login_id: idSchema.nullable(),
      linked_at: timestampSchema,
      /** It is the caller's own. */
      is_yours: z.boolean(),
    })
    .nullable(),
  /** The person pressed Stop showing in this tab. The work goes on (D43). */
  stopped: z.boolean(),
});

/* Marks. Chapter 18b section 4.6. */

export const markLimits = { per_call: 12, stroke_points: 300, text: 200 } as const;

const fraction = z.number().min(0).max(1);
/** A place, as fractions of the page. */
const placeSchema = z.strictObject({ x: fraction, y: fraction, width: fraction, height: fraction });

const markAnchorSchema = z.union([
  z.strictObject({ testid: z.string().min(1).max(200) }),
  /** The visible label of a thing. */
  z.strictObject({
    text: z.string().min(1).max(markLimits.text),
    kind: z.string().max(40).optional(),
    nth: z.int().min(1).optional(),
    exact: z.boolean().optional(),
  }),
  z.strictObject({ x: fraction, y: fraction, width: fraction.optional(), height: fraction.optional() }),
]);
const markFields = {
  /** Drawn as plain text, and never as markup. */
  text: z.string().max(markLimits.text).optional(),
  /** Left out: the agent's own. None is the colour that means "a person must act". */
  colour: z.enum(['agent', 'blue', 'green', 'purple', 'grey']).optional(),
  /** Its own time. Left out: until the page moves on. */
  seconds: z.int().min(1).max(600).optional(),
};
export const markSchema = z.discriminatedUnion('shape', [
  z.strictObject({
    shape: z.enum(['pointer', 'outline', 'circle', 'highlight', 'underline']),
    anchor: markAnchorSchema,
    ...markFields,
  }),
  z.strictObject({
    shape: z.literal('note'),
    anchor: markAnchorSchema,
    ...markFields,
    text: z.string().min(1).max(markLimits.text),
  }),
  z.strictObject({
    shape: z.literal('step'),
    anchor: markAnchorSchema,
    number: z.int().min(1).max(99),
    ...markFields,
  }),
  z.strictObject({ shape: z.literal('arrow'), from: markAnchorSchema, to: markAnchorSchema, ...markFields }),
  z.strictObject({
    shape: z.literal('stroke'),
    points: z
      .array(z.strictObject({ x: fraction, y: fraction }))
      .min(2)
      .max(markLimits.stroke_points),
    ...markFields,
  }),
]);

/** What became of one mark. The others are drawn although one is not found. */
export const markAnswerSchema = z.strictObject({
  /** Its place in the call, from 1. */
  number: z.int().min(1).max(markLimits.per_call),
  /** `unsupported`: the page is an older build that does not know the shape. */
  answer: z.enum(['ok', 'not_found', 'unsupported']),
  /** Where it was drawn. */
  place: placeSchema.nullable(),
});

/* What a page reads of itself for a `look`. Every count and length has an end. */

/** What a thing on the screen is called, and never what it holds. The admin app gives no more (D35). */
export const seenControlSchema = z.strictObject({
  kind: z.enum(['heading', 'button', 'link', 'tab', 'field', 'column']),
  label: z.string().max(200),
  testid: z.string().max(200).nullable(),
  place: placeSchema.nullable(),
});
export const pageControlsSchema = z.strictObject({ controls: z.array(seenControlSchema).max(500) });

/**
 * How long the content of a page may be in all, as `JSON.stringify` writes it. In no alphabet is it then more than
 * the server takes in one request (2 MB), so a page that cuts its content to this is always heard.
 */
export const pageContentLimit = 600_000;

/**
 * The content on screen, in the main app alone (D35). A field has one of these kinds or is left out: a password
 * and a chosen file have none. All of it is text, and no HTML.
 */
export const pageContentSchema = z
  .strictObject({
    ...pageControlsSchema.shape,
    fields: z
      .array(
        z.strictObject({
          label: z.string().max(200),
          testid: z.string().max(200).nullable(),
          kind: z.enum(['text', 'number', 'date', 'choice', 'checkbox']),
          value: z.string().max(5000),
        }),
      )
      .max(200),
    texts: z
      .array(z.strictObject({ testid: z.string().max(200).nullable(), text: z.string().max(5000) }))
      .max(300),
    tables: z
      .array(
        z.strictObject({
          label: z.string().max(200),
          columns: z.array(z.string().max(200)).max(50),
          rows: z
            .array(
              z.strictObject({
                testid: z.string().max(200).nullable(),
                cells: z.array(z.string().max(1000)).max(50),
              }),
            )
            .max(200),
        }),
      )
      .max(20),
    /**
     * What the screen draws as text from outside: a thread, a reply, an answer of an engine. It is data, and is
     * in none of the lists above.
     */
    outside: z.array(outsideTextSchema).max(100),
  })
  .refine((content) => JSON.stringify(content).length <= pageContentLimit, {
    message: `The content of a page has ${pageContentLimit} characters at most. Cut it.`,
  });

/* Intents. */

export const intentKindSchema = z.enum(['show', 'mark', 'clear', 'look']);
/** The one word that a page answers. `no_view` and `timeout` are said by the server in its place. */
export const pageWordSchema = z.enum(['ok', 'held', 'stopped', 'not_found', 'forbidden', 'unsupported']);
export const intentWordSchema = z.enum([...pageWordSchema.options, 'no_view', 'timeout']);

export const intentFields = {
  kind: intentKindSchema,
  /** For `show` alone, as `gui.manifest` lists them. */
  screen: z.string().min(1).max(100).optional(),
  params: screenParamsSchema.optional(),
  /** For `mark` alone. */
  marks: z.array(markSchema).min(1).max(markLimits.per_call).optional(),
  /** Left out: the tab that the caller is linked to. */
  view_id: idSchema.optional(),
};

/** What a page sends with its word, as `result` of `gui.view_result_post`. */
export const pageResultOf = <Content extends z.ZodType>(content: Content) =>
  z.strictObject({
    /** Its state after the intent. */
    state: viewStateSchema.optional(),
    /** Why it holds still, or what was not found. */
    why: z.string().max(300).optional(),
    marks: z.array(markAnswerSchema).max(markLimits.per_call).optional(),
    /** For a `look`. */
    content: content.optional(),
  });

/** The `result` that a page of the main app sends, and of which nothing else is read. */
export const mainPageResultSchema = pageResultOf(pageContentSchema);

/** What `gui.intent_send` answers. A word other than `ok` is no refusal: showing never blocks the work. */
export const sentIntentOf = <Content extends z.ZodType>(content: Content) =>
  z.strictObject({
    answer: intentWordSchema,
    why: z.string().nullable(),
    /** The tab as it is now. Null: there is none. */
    view: viewSchema.nullable(),
    marks: z.array(markAnswerSchema).nullable(),
    /**
     * What a `look` read. The platform keeps nothing that a page shows (02 section 4), so it is taken out of the
     * answer that is stored for the key, and a repeated call does not have it.
     */
    content: shownOnce(content.nullable()),
  });

/** What `gui.view_state_get` answers. */
export const seenViewOf = <Content extends z.ZodType>(content: Content) =>
  z.strictObject({
    view: viewSchema,
    /** Read from the page now, while the bar in the tab names the reader. Nothing of it is kept. */
    content: content.nullable(),
    /** Why there is none. */
    content_missing: z.string().nullable(),
  });

/** Of the link and the state of a tab. Left out: the tab that the person looked at last. */
export const viewIdField = { view_id: idSchema.optional() };

export const endedLinkSchema = z.strictObject({
  /** The tabs whose link ended. Empty: there was none. */
  ended_view_ids: z.array(idSchema),
});

/* A person's own settings in one app. */

export const showingLevelSchema = z.enum(['off', 'result', 'checkpoints', 'steps']);
export type ShowingLevel = z.infer<typeof showingLevelSchema>;
export const appModeSchema = z.enum(['simple', 'power']);
export const appThemeSchema = z.enum(['day', 'night']);

export const mainPrefsSchema = z.strictObject({
  showing_level: showingLevelSchema,
  mode: appModeSchema,
  theme: appThemeSchema,
});

/** Of `gui.prefs_set`. What is left out stays as it is. */
const mainPrefsInput = mainPrefsSchema.partial();

/* What the page itself calls. No agent does: it could say for the person what they saw. 20 section 6. */

export const viewRegisterInput = z.strictObject({
  ...viewStateSchema.shape,
  /**
   * The person had pressed Stop in this tab, and it registers again because it slept or was reloaded. Only the
   * person lets the showing go on, so it stays stopped (D43).
   */
  stopped: z.boolean().optional(),
});
export const viewStatePutInput = z.strictObject({ view_id: idSchema, ...viewStateSchema.shape });
export const viewResultInputOf = <Result extends z.ZodType>(result: Result) =>
  z.strictObject({
    view_id: idSchema,
    /** The id that came with the intent over the stream. */
    intent_id: idSchema,
    answer: pageWordSchema,
    result: result.optional(),
  });
/** The page acts only when its answer was taken. False: the time was up, or the person stopped the showing. */
export const viewResultTakenSchema = z.strictObject({ taken: z.boolean() });
export const oneViewInput = z.strictObject({ view_id: idSchema });
export const oneViewSchema = z.strictObject({ view: viewSchema });

const openingRoles = [...mainRoles.map((role): MainRole => role.key), 'signed_in', 'anyone'] as const;

export default mainContracts('gui', {
  'gui.manifest': operation({
    input: z.strictObject({}),
    output: screenManifestOf(z.enum(openingRoles)),
  }),

  'gui.view_list': operation({
    input: z.strictObject({}),
    /** The one that the person looked at last comes first. */
    output: z.strictObject({ views: z.array(viewSchema) }),
  }),

  'gui.view_state_get': operation({
    input: z.strictObject(viewIdField),
    output: seenViewOf(pageContentSchema),
  }),

  'gui.intent_send': operation({
    input: z.strictObject(intentFields),
    output: sentIntentOf(pageContentSchema),
  }),

  'gui.link_set': operation({
    input: z.strictObject(viewIdField),
    output: oneViewSchema,
  }),

  'gui.link_remove': operation({
    /** Left out: the caller's own link. The bar's Disconnect names its tab. */
    input: z.strictObject(viewIdField),
    output: endedLinkSchema,
  }),

  'gui.prefs_get': operation({
    input: z.strictObject({}),
    output: mainPrefsSchema,
    show: { result: { screen: 'Settings' } },
  }),

  'gui.prefs_set': operation({
    input: mainPrefsInput,
    output: mainPrefsSchema,
    show: { result: { screen: 'Settings' } },
  }),

  'gui.view_register': operation({
    input: viewRegisterInput,
    /** Its id is what the page opens its stream with, and what it names from then on. */
    output: oneViewSchema,
  }),

  'gui.view_state_put': operation({ input: viewStatePutInput, output: oneViewSchema }),

  'gui.view_result_post': operation({
    input: viewResultInputOf(mainPageResultSchema),
    output: viewResultTakenSchema,
  }),

  'gui.showing_stop': operation({ input: oneViewInput, output: oneViewSchema }),
  'gui.showing_resume': operation({ input: oneViewInput, output: oneViewSchema }),
});
