/**
 * What is written to dev.to: an article, and a change of one. Chapter 13 section 5.4 and chapter 12: comments
 * go out by hand, and the API has no way to write one.
 *
 * dev.to asks that help from AI is disclosed. The line in the text is the guardrails' (chapter 13 section
 * 5.6). Beside it an article has a field of its own for it, and whoever publishes has to say what is true.
 */
import { z } from 'zod';
import { write } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { api, provider } from './client.ts';
import { articleId, articleRef, named } from './posts.ts';
import { ownArticles } from './reads.ts';

const answer = z.strictObject({ ref: z.string(), url: z.url() });
const madeSchema = z.object({ id: z.int(), url: z.url() });
const toAnswer = ({ id, url }: z.infer<typeof madeSchema>) => ({ ref: String(id), url });

const longestTitle = 128;
const mostBytes = 800 * 1024;

const fields = {
  title: z
    .string()
    .trim()
    .min(1)
    .refine(
      (given) => given.replace(/\s+/gu, '').length <= longestTitle,
      `dev.to takes a title of ${longestTitle} characters`,
    ),
  body_markdown: z
    .string()
    .min(1)
    .refine((given) => Buffer.byteLength(given) <= mostBytes, 'dev.to takes 800 KB of text')
    // It would set the title, the tags and whether it is published, over what was approved.
    .refine(
      (given) => !/^\s*---[^\S\n]*\r?\n/.test(given),
      'A text may not begin with a block of settings (---)',
    ),
  tags: z
    .array(
      z
        .string()
        .max(30)
        .regex(/^[\p{L}\p{N}]+$/u, 'A tag of dev.to has letters and digits only'),
    )
    .max(4),
  /** Shown under the title in lists and by search engines. */
  description: z.string().trim().min(1),
  /** Where the article was first, when it is published elsewhere too. */
  canonical_url: z.url({ protocol: /^https?$/ }),
  /** Articles with the same series are shown together. */
  series: z.string().trim().min(1),
  /** The address of a picture that dev.to can fetch. */
  cover_image: z.url({ protocol: /^https?$/ }),
  /** What help from AI there was. `not_disclosed` leaves the question open where everyone can see it. */
  ai_disclosure: z.enum(['no_ai', 'some_ai', 'fully_autonomous', 'not_disclosed']),
} as const;
const { title, body_markdown, ai_disclosure, ...others } = fields;

type Given = { readonly [Name in keyof typeof fields]?: z.infer<(typeof fields)[Name]> | undefined };

const bodyOf = ({ cover_image, ai_disclosure: level, ...given }: Given, published?: true) => ({
  article: {
    ...given,
    ...(cover_image === undefined ? {} : { main_image: cover_image }),
    ...(level === undefined ? {} : { ai_disclosure_level: level }),
    ...(published === undefined ? {} : { published }),
  },
});

/** dev.to folds the spaces of a title, and the clocks of the two may differ by a minute. */
const folded = (text: string) => text.normalize('NFC').replace(/\s+/gu, ' ').trim();
const slack = 60_000;

const send_article = write({
  capability: 'posts.write',
  args: z.strictObject({ ...z.object(others).partial().shape, title, body_markdown, ai_disclosure }),
  answer,
  repeat: 'find',
  /** An author has no two articles of one title in a few minutes: dev.to itself refuses the second. */
  async find(context, given, { since }) {
    const from = new Date(since.getTime() - slack);
    const { items } = await ownArticles(context, { since: from.toISOString() });
    const ours = items.find(
      (one) =>
        Date.parse(one.posted_at) >= from.getTime() &&
        (folded(one.title) === folded(given.title) || folded(one.text) === folded(given.body_markdown)),
    );
    return ours === undefined ? null : { ref: ours.ref, url: ours.url };
  },
  async run(context, given) {
    const { body } = await context.http.send({
      method: 'POST',
      url: `${api}/articles`,
      json: bodyOf(given, true),
      answer: madeSchema,
    });
    return toAnswer(body);
  },
});

const changedSchema = madeSchema.extend({
  title: z.string(),
  description: z.string().nullish(),
  canonical_url: z.string().nullish(),
  /** One article alone has its list here, and the same as text in `tag_list`. */
  tags: z.array(z.string()),
  ai_disclosure_level: z.string().optional(),
  body_markdown: z.string().nullish(),
});

/** The names and the values of the settings that a text begins with, or null when it has none. */
function settingsOf(text: string): ReadonlyMap<string, string> | null {
  const [, block] = /^\s*---[^\S\n]*\r?\n([\s\S]*?)\r?\n---/.exec(text) ?? [];
  if (block === undefined) return null;
  const lines = [...block.matchAll(/^([\w-]+)[^\S\n]*:[^\S\n]*(.*)$/gm)];
  return new Map(
    lines.map(([, name = '', value = '']) => [name, value.trim().replace(/^(['"])(.*)\1$/, '$2')]),
  );
}

const sameTags = (one: readonly string[], other: readonly string[]) => {
  const sorted = (tags: readonly string[]) => tags.map((tag) => tag.toLowerCase()).sort();
  return JSON.stringify(sorted(one)) === JSON.stringify(sorted(other));
};
const sameAddress = (one: string, other: string | null | undefined) =>
  typeof other === 'string' && URL.canParse(other) && new URL(one).href === new URL(other).href;

/**
 * What did not become as it was asked. An article that a person wrote in the basic editor of dev.to begins
 * with a block of settings. dev.to applies it at every change, over the fields that were sent, and answers
 * that all is well. Without such a block it may write a tag by its other name, which is no refusal.
 * https://github.com/forem/forem/blob/main/app/models/article.rb (`evaluate_front_matter`)
 */
function notTaken(given: Given, now: z.infer<typeof changedSchema>): string[] {
  const { title, description, canonical_url, tags, series, cover_image, ai_disclosure: level } = given;
  const wrong: string[] = [];
  const { ai_disclosure_level } = now;
  if (level !== undefined && ai_disclosure_level !== undefined && ai_disclosure_level !== level)
    wrong.push('ai_disclosure');
  const settings = settingsOf(now.body_markdown ?? '');
  if (settings === null) return wrong;
  // A block with a title sets the description and the series too, also to nothing.
  const sets = (name: string) => Boolean(settings.get(name)) || Boolean(settings.get('title'));
  if (title !== undefined && settings.get('title') && folded(now.title) !== folded(title))
    wrong.push('title');
  if (
    description !== undefined &&
    sets('description') &&
    folded(now.description ?? '') !== folded(description)
  )
    wrong.push('description');
  if (
    canonical_url !== undefined &&
    settings.get('canonical_url') &&
    !sameAddress(canonical_url, now.canonical_url)
  )
    wrong.push('canonical_url');
  if (tags !== undefined && settings.get('tags') && !sameTags(tags, now.tags)) wrong.push('tags');
  // The answer names neither of the two as they were given.
  if (series !== undefined && sets('series') && settings.get('series') !== series) wrong.push('series');
  if (cover_image !== undefined && settings.has('cover_image') && settings.get('cover_image') !== cover_image)
    wrong.push('cover_image');
  return wrong;
}

const update_article = write({
  capability: 'posts.write',
  args: z
    .strictObject({ ref: articleRef, ...z.object(fields).partial().shape })
    .refine((given) => Object.keys(given).length > 1, 'Nothing is changed'),
  answer,
  /** It sets values: the same request again leaves the article as it is. What is left out stays. */
  repeat: 'safe',
  async run(context, { ref, ...given }) {
    const at = named(ref);
    if (at.kind === 'comment') throw new Error('The reference was not checked');
    const { body } = await context.http.send({
      method: 'PUT',
      url: `${api}/articles/${await articleId(context, at)}`,
      json: bodyOf(given),
      repeat: 'safe',
      answer: changedSchema,
    });
    const wrong = notTaken(given, body);
    if (wrong.length > 0) {
      const has = settingsOf(body.body_markdown ?? '') !== null;
      throw new ConnectorError(
        'invalid',
        `dev.to did not take the change of ${wrong.join(', ')}. ${
          has
            ? 'The text of the article begins with a block of settings (---) that goes over it. Change it there, or send the text without the block'
            : 'The article still has the old value'
        }`,
        { provider },
      );
    }
    return toAnswer(body);
  },
});

export const writes = { send_article, update_article };
