/** Check 5: the fields of the place's entry, by code. Its prose rules go to the Reviewer. 23 section 7. */
import { type PostingRoute, postingRoute } from '@superseo/api-contract/manifest/guardrails';
import { type CheckInput, linksIn, ownNames, partsOf, wholeText } from '../input.ts';
import { type Flag, finding, flag, listed } from '../result.ts';
import { messagePace } from '../rules/mail.ts';
import { findPhrase, fold } from '../text/fold.ts';
import { detectLanguage, isIn } from '../text/language.ts';
import { isPromotional } from './promotional.ts';

/** The route the place's entry allows for this act, after the organization's override and the switch. */
export function routeOf(input: Pick<CheckInput, 'venue' | 'override' | 'draft'>): PostingRoute {
  const { venue, override, draft } = input;
  if (override.autopost && venue.verify_state !== 'unverified') return 'browser';
  const entry = draft.is_reply ? venue.reply_route : venue.post_route;
  const own = venue.verify_state === 'unverified' ? postingRoute(entry).unverified_as : entry;
  // An override changes the route of an entry whose rules are known. By hand is what stands until then.
  return override.route !== null && venue.verify_state !== 'unverified' ? override.route : own;
}

/* ------------------------------------------------------------------------- the maker's disclosure */

/**
 * Ways to say that the author made it, or works for whoever did. A sentence in the first person is none by
 * itself: "I write my notes in Pad" and "as a developer, I love Pad" are a customer's. So what was made has to be
 * the product or its maker by name, or "this", "it" and "my app", and a role has to be a role at one of them.
 */
interface MakerWords {
  /** "I made", "we have built": what follows, or stands before the verb, has to be ours. */
  readonly made: readonly string[];
  /** "I work on", "I run": ours has to follow at once. */
  readonly at: readonly string[];
  /** "I am", "as". */
  readonly am: string;
  /** "a", "one of the": a role with one of these needs the name behind it. */
  readonly some: string;
  /** "the", "its": a role with one of these may stand alone. */
  readonly the: string;
  readonly roles: string;
  /** "of", "behind", "at". */
  readonly of: string;
  /** "this app", "it". */
  readonly own_word: string;
  /** "my app". */
  readonly mine: string;
  /** "called". */
  readonly called: string;
  readonly here: string;
  /** Words that part a verb from what is only its place or its means: "in Pad", "with Pad". */
  readonly not: string;
}

const things =
  '(?:app|application|tool|product|project|extension|library|plugin|game|startup|company|studio|software|site|reader|editor)';
const makerWords: Readonly<Record<string, MakerWords>> = {
  en: {
    made: [
      String.raw`(?:i|we)(?:['’]ve| have|['’]m| am|['’]re| are)?\s+(?:just |also |recently |actually |personally )?(?:make|made|making|build|built|building|develop|developed|developing|create|created|creating|maintain|maintaining|wrote|launched|launching|designed|shipped|founded|co-?founded)`,
    ],
    at: [
      String.raw`(?:i|we)(?:['’]m| am|['’]re| are)?\s+(?:also |currently )?work(?:ing)?\s+(?:on|at|for)(?:\s+the\s+(?:team|company|studio|people)\s+(?:behind|at|that makes?))?`,
      String.raw`(?:i|we)\s+(?:also )?(?:run|write|started|own)`,
      String.raw`(?:i|we)(?:['’]m| am|['’]re| are)?\s+affiliated\s+with`,
      String.raw`(?:i|we)(?:['’]m| am|['’]re| are)\s+(?:part\s+of|on|with)\s+(?:the\s+)?team\s+(?:behind|at|of|that makes)`,
    ],
    am: String.raw`(?:i['’]m|i\s+am|we['’]re|we\s+are|as|this\s+is)`,
    some: String.raw`(?:an?\s+|one\s+of\s+(?:the\s+)?|part\s+of\s+(?:the\s+)?)?`,
    the: String.raw`(?:the|its|your)\s+`,
    roles: String.raw`(?:(?:solo|sole|lead|indie|original|only|independent)\s+)?(?:maker|developer|dev|author|creator|founder|co-?founder|maintainer|owner|team|people|person|designer|engineer|programmer)s?`,
    of: String.raw`(?:of|behind|at|here\s+at|for|on)(?:\s+the)?`,
    own_word: String.raw`(?:this\s+${things}|(?:this|(?<!mak(?:e|ing)\s+)it)(?!\s+(?:in|with|using|through|work|easier|easy|clear)\b)(?!(?<=it)\s+to\b))`,
    mine: String.raw`(?:my|our)\s+(?:own\s+)?(?:(?:new|little|small|free|open-?source|side|first|pdf|ipad|ios|android|web)\s+){0,3}`,
    called: '(?:called|named)',
    here: 'here',
    not: '(?:in|with|using|on|at|for|about|from|by|through|inside|to|than|like|and|or|but|while|when)',
  },
  de: {
    made: [
      String.raw`(?:ich|wir)\s+(?:baue|bauen|entwickle|entwickeln|mache|machen|schreibe|betreibe|betreiben|gründete|entwickelte|baute)`,
      String.raw`(?:habe|haben)\s+(?:ich|wir)`,
      String.raw`(?:ich|wir)\s+(?:habe|haben)`,
    ],
    at: [String.raw`(?:ich|wir)\s+arbeiten?\s+(?:an|bei|für)`],
    am: String.raw`(?:ich\s+bin|wir\s+sind|als)`,
    some: String.raw`(?:eine?r?\s+(?:der\s+)?)?`,
    the: String.raw`(?:der|die|das)\s+`,
    roles: '(?:entwickler|gründer|mitgründer|macher|autor|erfinder|team|leute)(?:in|innen|n)?',
    of: String.raw`(?:von|hinter|bei|hier\s+bei|der|des)`,
    own_word: String.raw`(?:diese[sn]?\s+(?:app|tool|projekt|produkt|software|programm)|es|das|sie)`,
    mine: String.raw`(?:mein|unser|meine|unsere|meiner|unserer|meinem|unserem|meinen|unseren)\s+(?:eigene[sn]?\s+)?(?:kleine[sn]?\s+)?`,
    called: '(?:namens|genannt)',
    here: 'hier',
    not: '(?:in|mit|an|für|bei|von|zu|auf|und|oder|aber|über)',
  },
  fr: {
    made: [
      String.raw`(?:j['’]ai|nous\s+avons|on\s+a)\s+(?:créé|développé|fait|construit|conçu|lancé|fondé)`,
      String.raw`(?:je\s+(?:développe|crée|construis)|nous\s+(?:développons|créons))`,
    ],
    at: [String.raw`(?:je\s+travaille|nous\s+travaillons)\s+(?:sur|chez|pour)`],
    am: String.raw`(?:je\s+suis|nous\s+sommes|en\s+tant\s+que|c['’]est\s+moi)`,
    some: String.raw`(?:une?\s+(?:des\s+)?|l['’]une?\s+des\s+)?`,
    the: String.raw`(?:(?:le|la|les)\s+|l['’])`,
    roles:
      '(?:créateur|créatrice|développeur|développeuse|fondateur|fondatrice|cofondateur|cofondatrice|auteure?|équipe)s?',
    of: "(?:de|du|d['’]|derrière|chez)",
    own_word: String.raw`(?:cette\s+(?:appli|application)|cet\s+outil|ce\s+(?:projet|logiciel|produit)|ça|cela)`,
    mine: String.raw`(?:mon|ma|notre)\s+(?:propre\s+|petite?\s+)?`,
    called: '(?:appelée?|nommée?)',
    here: 'ici',
    not: '(?:dans|avec|sur|pour|chez|par|et|ou|mais|en|à)',
  },
  es: {
    made: [
      String.raw`(?:he|hemos)\s+(?:creado|desarrollado|hecho|construido|lanzado|fundado)`,
      '(?:creé|desarrollé|hice|construí|fundé|lancé|desarrollo|desarrollamos|creamos|hicimos)',
    ],
    at: [String.raw`(?:trabajo|trabajamos)\s+(?:en|para)`],
    am: String.raw`(?:(?:yo\s+)?soy|somos|como)`,
    some: String.raw`(?:una?\s+(?:de\s+(?:los|las)\s+)?)?`,
    the: String.raw`(?:el|la|los|las)\s+`,
    roles: '(?:creador|desarrollador|fundador|cofundador|autor|equipo)(?:a|es|as)?',
    of: String.raw`(?:de|del|detrás\s+de)`,
    own_word: String.raw`(?:esta\s+(?:app|aplicación|herramienta)|este\s+(?:proyecto|producto)|esto)`,
    mine: String.raw`(?:mi|nuestra|nuestro)\s+(?:propia\s+|propio\s+|pequeña\s+)?`,
    called: '(?:llamad[ao])',
    here: 'aquí',
    not: '(?:en|con|para|por|desde|y|o|pero|a)',
  },
  it: {
    made: [
      String.raw`(?:ho|abbiamo)\s+(?:creato|sviluppato|fatto|costruito|lanciato|fondato)`,
      '(?:sviluppo|sviluppiamo)',
    ],
    at: [String.raw`(?:lavoro|lavoriamo)\s+(?:a|su|per|in|da)`],
    am: String.raw`(?:sono|siamo|come|in\s+quanto)`,
    some: String.raw`(?:una?\s+(?:dei\s+|delle\s+)?|uno\s+(?:dei\s+|degli\s+))?`,
    the: String.raw`(?:(?:il|lo|la|i|gli)\s+|l['’])`,
    roles:
      '(?:creatore|creatrice|sviluppatore|sviluppatrice|fondatore|fondatrice|autore|autrice|team|creatori|sviluppatori|fondatori)',
    of: String.raw`(?:di|del|della|dietro(?:\s+a)?)`,
    own_word: String.raw`(?:questa\s+app|questo\s+(?:strumento|progetto|prodotto))`,
    mine: String.raw`(?:(?:la\s+)?(?:mia|nostra)|(?:il\s+)?(?:mio|nostro))\s+(?:piccola\s+|piccolo\s+)?`,
    called: '(?:chiamat[ao])',
    here: 'qui',
    not: '(?:in|con|per|su|da|e|o|ma|a)',
  },
  pt: {
    made: [
      String.raw`(?:eu\s+|nós\s+)?(?:criei|desenvolvi|fiz|construí|lancei|fundei|criamos|desenvolvemos|fizemos|desenvolvo)`,
    ],
    at: [String.raw`(?:trabalho|trabalhamos)\s+(?:n[ao]|em|para)`],
    am: String.raw`(?:(?:eu\s+)?sou|somos|como)`,
    some: String.raw`(?:uma?\s+(?:dos\s+|das\s+)?)?`,
    the: String.raw`(?:o|a|os|as)\s+`,
    roles: '(?:criador|desenvolvedor|fundador|cofundador|autor|equipe|time)(?:a|es|as)?',
    of: String.raw`(?:de|do|da|por\s+trás\s+d[aeo])`,
    own_word: String.raw`(?:est[ea]\s+(?:app|aplicativo|ferramenta|projeto|produto)|isto|isso)`,
    mine: String.raw`(?:(?:o\s+)?(?:meu|nosso)|(?:a\s+)?(?:minha|nossa))\s+(?:pequen[ao]\s+)?`,
    called: '(?:chamad[ao])',
    here: 'aqui',
    not: '(?:em|no|na|com|para|por|e|ou|mas|a)',
  },
};
/** What a person calls their own thing, in each language. */
const ownThings =
  '(?:app|apps|application|appli|tool|product|extension|library|plugin|game|startup|projekt|produkt|software|firma|outil|projet|produit|logiciel|société|aplicación|herramienta|proyecto|producto|empresa|strumento|progetto|prodotto|azienda|aplicativo|ferramenta|projeto|produto)';

/** A verb of German stands behind what was made: "Ich habe Pad gebaut". */
const madeLast = '(?:gebaut|entwickelt|gemacht|geschrieben|programmiert|gegründet|erfunden)';

function makerPatterns(
  words: MakerWords,
  language: string,
  names: readonly string[],
  company: readonly string[],
) {
  const from = String.raw`(?<![\p{L}\p{N}])`;
  const to = String.raw`(?![\p{L}\p{N}])`;
  const oneOf = (list: readonly string[]) =>
    list.length === 0
      ? '(?!)'
      : `(?:${list.map((name) => name.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&').replace(/\s+/g, '\\s+')).join('|')})`;
  const name = `(?:the\\s+)?${oneOf(names)}`;
  const mine = `${words.mine}${ownThings}`;
  const ours = `(?:${name}|${mine}|${words.own_word})`;
  // At most four words between the verb and what was made, none of which starts a place or a means.
  const between = String.raw`(?:\s+(?!${words.not}${to})[\p{L}\p{N}'’-]+){0,4}?`;
  const ending = String.raw`(?=\s*(?:[,.;:!?)\n–—]|$)|\s+(?:and|so|here|btw|by\s+the\s+way|und|hier|et|ici|y|e|aquí|qui|aqui)${to})`;
  const patterns = [
    ...words.made.map((made) =>
      /hab/.test(made)
        ? `${made}${between}\\s+${ours}(?:\\s+(?!${words.not}${to})[\\p{L}\\p{N}'’-]+){0,3}?\\s+(?:selbst\\s+|selber\\s+)?${madeLast}`
        : `${made}${between}\\s+${ours}(?!\\s+(?:my|part|do|work|open|fit|your)${to})`,
    ),
    ...words.made.map((made) => `${made}\\s[^.!?\\n]{0,80}${from}${words.called}\\s+${name}`),
    ...words.at.map(
      (at) => `${at}\\s*(?:${name}|${mine}|${words.own_word})(?!\\s+(?:on|in|under|with|every|daily)${to})`,
    ),
    // "I am the maker of Pad", "I'm Dana, a developer at Codonic".
    `${words.am}\\s+(?:[^.!?\\n,]{1,40},\\s*)?(?:${words.the}|${words.some})${words.roles}\\s+${words.of}\\s*${ours}`,
    `${words.am}\\s+${words.the}${words.roles}${ending}`,
    `(?:the\\s+)?${oneOf(names)}(?:['’]s)?\\s+${words.roles}\\s+${words.here}`,
    `${words.am}\\s+(?:${words.some})(?:${words.the})?${oneOf(names)}(?:['’]s)?\\s+${words.roles}`,
    // "Pad is my app", "my app Pad", "try my app", and not "in my app".
    `(?<!${from}(?:in|for|with|inside|mit|dans|con|com|em)\\s)${mine}(?!\\s+(?:of|de)\\s+(?:choice|choix))`,
  ].map((pattern) => new RegExp(`${from}${pattern}${to}`, 'iu'));
  // A line under the text, or an opening: "Dana, founder of Pad", "Maker of Pad here".
  patterns.push(
    new RegExp(`(?:^|[\\n(–—,-])\\s*${words.roles}\\s+${words.of}\\s*${name}${to}`, 'iu'),
    new RegExp(`${from}the\\s+${words.roles}\\s+${words.here}${to}`, 'iu'),
  );
  if (language === 'en' && company.length > 0)
    patterns.push(new RegExp(`${from}(?:i|we)\\s+(?:own|run)\\s+${oneOf(company)}${to}`, 'iu'));
  return patterns;
}

const saysItHere = (text: string, phrases: readonly string[] = []): string | undefined =>
  phrases.flatMap((phrase) => findPhrase(text, phrase))[0]?.words;

/** The words of the text that say its author is the maker, or null. */
export function makerDisclosure(input: CheckInput): string | null {
  const text = wholeText(input);
  const own = saysItHere(text, input.venue.disclosure_maker?.phrases);
  if (own !== undefined) return own;
  const names = ownNames(input).filter((name) => name.trim() !== '');
  const company = names.filter((name) => fold(name) !== fold(input.product.name));
  for (const [language, words] of Object.entries(makerWords)) {
    for (const pattern of makerPatterns(words, language, names, company)) {
      const found = pattern.exec(text)?.[0].trim();
      if (found !== undefined && found !== '') return found;
    }
  }
  if (input.mail !== null) {
    // In mail the sender says who they are and which organization they write for (14 section 15).
    const { org_name, sender_name } = input.mail;
    const says = [org_name, ...names].filter((name) => name !== '').flatMap((name) => findPhrase(text, name));
    const introduced = says.find(({ start }) =>
      /\b(?:from|at|of|for|with|von|bei|de|chez|di|da)\s+(?:the\s+)?$/i.test(text.slice(0, start)),
    );
    if (introduced !== undefined && findPhrase(text, sender_name.split(/\s+/)[0] ?? '').length > 0)
      return introduced.words;
  }
  return null;
}

/**
 * Whether the reader is told by something other than the words: a store listing and the product's own site
 * speak as the product, and a reply to a review stands under the developer's name. An original post of an
 * account named after the product shows its maker by that name.
 */
const speaksAsTheProduct = (input: CheckInput): boolean =>
  input.surface === 'store' ||
  input.surface === 'store_reply' ||
  input.surface === 'site' ||
  (input.account?.is_brand_account === true && !input.draft.is_reply);

function disclosureFlags(input: CheckInput): { flags: Flag[]; evidence: Record<string, unknown> } {
  const { venue, version } = input;
  const flags: Flag[] = [];
  const evidence: Record<string, unknown> = {};
  const makerIsDue = isPromotional(input) || venue.disclosure_maker?.required === true;
  if (makerIsDue && !speaksAsTheProduct(input)) {
    const words = makerDisclosure(input);
    const read = detectLanguage(wholeText(input));
    // The words of a language this check has none of are known by the writer's mark and read by the Reviewer.
    const isMarkedOnly =
      words === null && version.has_disclosure === true && read !== null && !(read in makerWords);
    evidence.maker_disclosure = words ?? (isMarkedOnly ? 'marked by the writer, read by the Reviewer' : null);
    if (words === null && !isMarkedOnly) {
      const how = venue.disclosure_maker?.how;
      flags.push(
        flag(
          'maker_disclosure_missing',
          '',
          `Say that you make ${input.product.name}, for example at the start.${how === undefined ? '' : ` ${venue.name}: ${how}`}`,
        ),
      );
    }
  }
  const agentHelped = version.author !== 'person' || input.earlier.some(({ author }) => author !== 'person');
  if (venue.disclosure_ai?.required === true && agentHelped) {
    const text = wholeText(input);
    const words =
      saysItHere(text, venue.disclosure_ai.phrases) ??
      /\b(?:ai|llm|language model|artificial intelligence|ki|ia|chatgpt|claude|gemini)\b[^.!?\n]{0,60}\b(?:help\w*|assist\w*|draft\w*|writ\w*|wrote|edit\w*|generat\w*|hilfe|unterstütz\w*|aide|ayuda|aiuto)\b|\b(?:help\w*|assist\w*|draft\w*|writ\w*|wrote|edit\w*|generat\w*|hilfe|aide|ayuda|aiuto)\b[^.!?\n]{0,40}\b(?:ai|llm|language model|artificial intelligence|ki|ia|chatgpt|claude|gemini)\b/i.exec(
        text,
      )?.[0];
    evidence.ai_disclosure = words ?? null;
    if (words === undefined)
      flags.push(
        flag(
          'ai_disclosure_missing',
          '',
          `${venue.name} asks you to say that AI helped with this text.${venue.disclosure_ai.how === undefined ? '' : ` ${venue.disclosure_ai.how}`}`,
        ),
      );
  }
  return { flags, evidence };
}

/* ------------------------------------------------------------------------------ the entry's fields */

/** "Show HN:" is how a title begins. "[{tag}] {title}" says where the free parts stand. */
export function hasTitleForm(title: string, form: string): boolean {
  const literal = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&').replace(/\s+/g, '\\s+');
  if (!form.includes('{')) return new RegExp(`^${literal(form.trim())}\\s*\\S`, 'i').test(title.trim());
  const pattern = form
    .trim()
    .split(/\{[^{}]*\}/)
    .map(literal)
    .join('\\S(?:.*\\S)?');
  return new RegExp(`^${pattern}$`, 'i').test(title.trim());
}

function gateFlags(input: CheckInput): Flag[] {
  const { account, venue, now } = input;
  if (account === null) return [];
  const { age_days, karma, community_karma } = venue.account_gates;
  const flags: Flag[] = [];
  const gate = (words: string) =>
    flags.push(flag('account_gate_not_met', '', `${venue.name} asks for ${words}.`));
  if (typeof age_days === 'number') {
    const age = account.created_on === null ? null : daysSince(account.created_on, now);
    if (age === null) gate(`an account of ${age_days} days, and the age of ${account.handle} cannot be read`);
    else if (age < age_days) gate(`an account of ${age_days} days, and ${account.handle} is ${age} days old`);
  }
  for (const [asked, has, where] of [
    [karma, account.karma, 'karma'],
    [community_karma, account.community_karma, 'karma in this community'],
  ] as const) {
    if (typeof asked !== 'number') continue;
    if (has === null) gate(`${asked} ${where}, and that of ${account.handle} cannot be read`);
    else if (has < asked) gate(`${asked} ${where}, and ${account.handle} has ${has}`);
  }
  return flags;
}

export const daysSince = (day: string, now: Date): number =>
  Math.floor((now.getTime() - Date.parse(`${day}T00:00:00Z`)) / 86_400_000);

export function checkRulebook(input: CheckInput) {
  const { venue, draft, surface } = input;
  const flags: Flag[] = [];
  const evidence: Record<string, unknown> = {
    venue_version: venue.version,
    verify_state: venue.verify_state,
    ...(venue.verify_state === 'verified'
      ? {}
      : { note: 'The entry of this place is due to be read again.' }),
  };
  const promotes = isPromotional(input);
  if (venue.self_promotion === 'banned' && promotes)
    flags.push(flag('self_promotion_banned', '', `${venue.name} allows no self-promotion.`));

  const allowed = routeOf(input);
  evidence.route = allowed;
  // A person may always post with their own hands, where the place has such an act at all.
  if (draft.route !== null && draft.route !== allowed && (draft.route !== 'by_hand' || allowed === 'none')) {
    const why =
      venue.verify_state === 'unverified'
        ? ' until its entry is verified'
        : allowed === 'none'
          ? ', which offers no such act'
          : '';
    flags.push(
      flag(
        'route_not_allowed',
        '',
        `This may not go out by ${routeName(draft.route)} at ${venue.name}${why}. Only an admin changes a route.`,
      ),
    );
  }
  flags.push(...gateFlags(input));
  if (draft.kind === 'brief') return finding('rulebook', flags, evidence);

  const disclosure = disclosureFlags(input);
  flags.push(...disclosure.flags);
  Object.assign(evidence, disclosure.evidence);

  if (!draft.is_reply) {
    const text = fold(wholeText(input));
    const has = new Set(draft.tags.map((tag) => fold(tag).replace(/^#/, '')));
    const missing = venue.tags.filter((tag) => {
      const plain = fold(tag).replace(/^#/, '');
      return !has.has(plain) && !text.includes(`[${plain}]`) && !text.includes(`#${plain}`);
    });
    if (missing.length > 0)
      flags.push(flag('required_tag_missing', '', `${venue.name} asks for the tag ${listed(missing)}.`));
    if (venue.title_form !== null && !hasTitleForm(draft.title, venue.title_form))
      flags.push(flag('title_form', draft.title, `A title here has the form "${venue.title_form}".`));
  }
  flags.push(...messagePace(input));
  if (venue.links_max !== null && surface !== 'site') {
    const links = linksIn(input);
    if (links.length > venue.links_max)
      flags.push(
        flag(
          'too_many_links',
          links[venue.links_max]?.words ?? '',
          `${links.length} links. ${venue.name} allows ${venue.links_max}.`,
        ),
      );
  }
  if (venue.language !== null) {
    const wrong = partsOf(input).find(
      ({ field, text }) => field !== 'title' && !isIn(text, venue.language ?? ''),
    );
    const stated = (input.version.language ?? draft.language)?.toLowerCase().split(/[-_]/)[0];
    if (
      wrong !== undefined ||
      (stated !== undefined && stated !== venue.language.toLowerCase().split(/[-_]/)[0])
    )
      flags.push(
        flag(
          'wrong_language',
          wrong?.text.slice(0, 120) ?? '',
          `${venue.name} is written in ${languageName(venue.language)}.`,
        ),
      );
  }
  evidence.prose_rules = venue.rules.length;
  return finding('rulebook', flags, evidence);
}

const routeName = (route: PostingRoute): string => {
  const { name } = postingRoute(route);
  return route === 'api' ? 'the API' : name.toLowerCase();
};
export const languageName = (language: string): string =>
  new Intl.DisplayNames(['en'], { type: 'language', fallback: 'code' }).of(language) ?? language;
