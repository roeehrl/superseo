/**
 * What the query console takes: one SELECT over the reporting views. Chapter 18b section 3.5, `Data`.
 *
 * The text is read token by token and refused where it holds anything that is not known here. The database
 * holds the rest: the transaction is read-only, the views carry the organization, and the policies hold
 * under them (src/domain/org_data/query.ts). So this list is what may be used, and never what may not.
 */
import { refuse } from '@superseo/api-contract/ops';

type Kind = 'word' | 'quoted' | 'text' | 'number' | 'sign';
interface Token {
  readonly kind: Kind;
  /** An unquoted word in lower case, as the database reads it. */
  readonly value: string;
  readonly at: number;
}

const no = (text: string) => refuse.invalid('sql', `${text} Nothing ran.`);

/** Words that change something or take a lock, wherever they stand. Another spelling is a quoted name. */
const changing = new Set(
  `insert update delete merge truncate create alter drop grant revoke copy call do execute prepare deallocate
   listen notify unlisten lock vacuum analyze cluster reindex refresh set reset begin commit rollback savepoint
   into share`.split(/\s+/),
);

/** Words of the language, and types that take a size. A bracket after one of them calls no function. */
const beforeBracket = new Set(
  `select from join lateral on using where and or not in any some all exists values as having by case when then
   else union except intersect distinct filter over within group partition limit offset fetch first next between
   like ilike similar to is array row rollup cube grouping sets materialized with recursive only order interval
   numeric decimal varchar char character varying timestamp timestamptz time timetz escape return end`.split(
    /\s+/,
  ),
);

const functions = new Set(
  `count sum avg min max bool_and bool_or every string_agg array_agg json_agg jsonb_agg stddev stddev_pop
   stddev_samp variance var_pop var_samp corr mode percentile_cont percentile_disc
   row_number rank dense_rank percent_rank cume_dist ntile lag lead first_value last_value nth_value
   date_trunc date_part date_bin extract to_char to_date to_timestamp to_number age now make_date make_interval
   lower upper initcap length char_length octet_length trim btrim ltrim rtrim substring substr left right
   replace translate split_part concat concat_ws position strpos starts_with reverse overlay md5
   regexp_replace regexp_match regexp_count regexp_like regexp_substr
   round ceil ceiling floor abs trunc mod div power sqrt exp ln log sign width_bucket
   coalesce nullif greatest least cast
   generate_series unnest array_length array_position array_to_string string_to_array cardinality
   jsonb_array_length jsonb_array_elements jsonb_array_elements_text jsonb_each jsonb_each_text
   jsonb_object_keys jsonb_extract_path jsonb_extract_path_text jsonb_typeof jsonb_build_object jsonb_build_array
   to_jsonb`.split(/\s+/),
);

/** The tokens without white space and comments. */
function tokensOf(sql: string): Token[] {
  if (sql.includes('\0')) throw no('The text holds a character that ends it.');
  const tokens: Token[] = [];
  let at = 0;
  const closing = (quote: string): number => {
    for (let end = at + 1; end < sql.length; end += 1) {
      if (sql[end] !== quote) continue;
      if (sql[end + 1] !== quote) return end;
      end += 1;
    }
    throw no(`A ${quote === "'" ? 'text' : 'name'} is opened with ${quote} and never closed.`);
  };
  while (at < sql.length) {
    const rest = sql.slice(at, at + 64);
    const char = sql[at] as string;
    if (/[ \t\r\n\f\v]/.test(char)) at += 1;
    else if (rest.startsWith('--')) {
      while (at < sql.length && sql[at] !== '\n' && sql[at] !== '\r') at += 1;
    } else if (rest.startsWith('/*')) throw no('Write a comment with -- and not with /*.');
    else if (char === "'" || char === '"') {
      const end = closing(char);
      const value = sql.slice(at + 1, end).replaceAll(char + char, char);
      tokens.push({ kind: char === '"' ? 'quoted' : 'text', value, at });
      at = end + 1;
    } else if (/[A-Za-z_]/.test(char)) {
      const start = at;
      const word = (/^[A-Za-z_][A-Za-z0-9_]*/.exec(sql.slice(at)) as RegExpExecArray)[0];
      at += word.length;
      // E'..', B'..', X'..', N'..' and U&'..' are read by other rules than a plain text.
      const next = sql.slice(at, at + 2);
      if (/^(e|b|x|n)$/i.test(word) && next.startsWith("'")) throw no("Write a text in plain '...'.");
      if (/^u$/i.test(word) && /^&['"]/.test(next)) throw no("Write a text in plain '...'.");
      tokens.push({ kind: 'word', value: word.toLowerCase(), at: start });
    } else if (/[0-9]/.test(char) || /^\.[0-9]/.test(rest)) {
      const number = (/^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(rest) as RegExpExecArray)[0];
      tokens.push({ kind: 'number', value: number, at });
      at += number.length;
      if (/[A-Za-z0-9_.$"]/.test(sql[at] ?? '')) throw no(`"${rest.slice(0, 20)}" is no number.`);
    } else if (/[-+*/<>=~!@#?%^&|(),.[\]:;]/.test(char)) {
      tokens.push({ kind: 'sign', value: char, at });
      at += 1;
    } else throw no(`The character ${char} has no place outside a text.`);
  }
  return tokens;
}

/** Whether the name at `n` is a query of a WITH that lists its columns: `, t (a, b) as (select`. */
function namesQuery(tokens: readonly Token[], n: number): boolean {
  let end = n + 2;
  while (tokens[end]?.kind === 'word' || tokens[end]?.kind === 'quoted' || tokens[end]?.value === ',')
    end += 1;
  const [close, as, open, first] = tokens.slice(end, end + 4);
  return (
    close?.value === ')' &&
    as?.value === 'as' &&
    open?.value === '(' &&
    first?.kind === 'word' &&
    ['select', 'with', 'values'].includes(first.value)
  );
}

export interface ReadQuery {
  /** The text to run, without a semicolon at its end. It is one statement and closes what it opens. */
  readonly sql: string;
  /** Every name in it, which are more than those of its tables. */
  readonly names: ReadonlySet<string>;
}

/** Refuses what is no single SELECT of what is allowed. `schemas` are those of the database. */
export function readQuery(text: string, schemas: ReadonlySet<string>): ReadQuery {
  const tokens = tokensOf(text);
  const isSign = (token: Token | undefined, value: string) => token?.kind === 'sign' && token.value === value;
  const last = isSign(tokens.at(-1), ';') ? tokens.pop() : undefined;
  if (tokens.some((token) => isSign(token, ';'))) throw no('Run one statement at a time.');
  const [start] = tokens;
  if (start === undefined) throw no('There is no statement.');

  let depth = 0;
  for (const [n, token] of tokens.entries()) {
    const next = tokens[n + 1];
    if (isSign(token, '(')) depth += 1;
    else if (isSign(token, ')')) depth -= 1;
    if (depth < 0) throw no('A bracket is closed that was never opened.');
    if (token.kind === 'number' && isSign(next, '(')) throw no('A number stands before a bracket.');
    if (token.kind !== 'word' && token.kind !== 'quoted') continue;
    const { kind, value } = token;
    if (kind === 'word' && changing.has(value)) {
      throw no(
        `This console only reads: "${value}" has no place in it. Put a name like this in double quotes.`,
      );
    }
    if (
      /^(pg_.*|reg(class|collation|config|dictionary|namespace|oper|operator|proc|procedure|role|type))$/.test(
        value,
      ) ||
      (isSign(next, '.') && schemas.has(value))
    ) {
      throw no(`A query reads the reporting views alone, by their plain names, and not "${value}".`);
    }
    if (!isSign(next, '(')) continue;
    if (kind === 'word' && (beforeBracket.has(value) || functions.has(value))) continue;
    // The names of the columns of an alias: `as t (a, b)`, `with t (a, b) as`.
    const before = tokens[n - 1];
    if (before?.kind === 'word' && ['as', 'with', 'recursive'].includes(before.value)) continue;
    if (before?.value === ',' && namesQuery(tokens, n)) continue;
    throw no(`The function "${value}" cannot be used here.`);
  }
  if (depth > 0) throw no('A bracket is opened and never closed.');
  if (start.kind !== 'word' || !['select', 'with', 'values'].includes(start.value)) {
    if (!isSign(start, '(')) throw no('A query begins with SELECT or WITH.');
  }
  return {
    sql: text.slice(0, last?.at),
    names: new Set(
      tokens.filter(({ kind }) => kind === 'word' || kind === 'quoted').map(({ value }) => value),
    ),
  };
}
