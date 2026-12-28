/** What a catalog holds, and what a caller has to give for each message. */

/**
 * One text, or one text for each plural form that the language has (`Intl.PluralRules`), chosen by `count`.
 * A place for a value is `{name}`.
 */
export type Message =
  | string
  | {
      readonly zero?: string;
      readonly one?: string;
      readonly two?: string;
      readonly few?: string;
      readonly many?: string;
      readonly other: string;
    };

type Names<Text> = Text extends `${string}{${infer Name}}${infer Rest}` ? Name | Names<Rest> : never;

/** The names of the values that a message has places for. A plural one always takes `count`. */
export type ParamNames<Entry> = Entry extends string ? Names<Entry> : 'count' | Names<Entry[keyof Entry]>;

export type Params<Entry> = {
  readonly [Name in ParamNames<Entry>]: Name extends 'count' ? number : string | number;
};

/** The places of a message, for a check that two catalogs ask for the same. */
export function placesOf(message: Message): string[] {
  const texts = typeof message === 'string' ? [message] : Object.values(message);
  const found = new Set(texts.flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map((hit) => hit[1] ?? '')));
  if (typeof message !== 'string') found.add('count');
  return [...found].sort();
}
