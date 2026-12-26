/** The links of a text or of markup, and which host each goes to. */

export interface Link {
  /** As it stands in the text. */
  readonly words: string;
  readonly url: string;
  readonly host: string;
}

const endOfLink = /[.,;:!?'"”’)\]}>]+$/;

/** The top names of a bare "example.com": every country's, and the open ones that links are seen under. */
const topNames = new Set(
  `ac ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bm bn bo br bs bt bv bw by bz
  ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg er es et eu fi fj fk fm
  fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is
  it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mg mh mk ml mm
  mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr
  ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st su sv sx sy sz tc td tf tg
  th tj tk tl tm tn to tr tt tv tw tz ua ug uk us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw
  com org net edu gov mil int info biz name pro mobi asia jobs tel travel museum aero coop cat post arpa
  academy accountant accountants actor adult agency ai apartments app art associates attorney auction audio
  author auto autos baby band bank bar bargains beauty beer best bet bid bike bingo bio black blog blue boats
  boo book boutique box broker builders business buy buzz cab cafe cam camera camp capital car cards care
  career careers cars cash casino catering center ceo cfd channel charity chat cheap christmas church city
  claims cleaning click clinic clothing cloud club coach codes coffee college community company computer condos
  construction consulting contact contractors cooking cool country coupons courses credit creditcard cricket
  cruises cyou dad dance date dating day deal deals degree delivery democrat dental dentist design dev diamonds
  diet digital direct directory discount diy doctor dog domains download earth eat education email energy
  engineer engineering enterprises equipment esq estate events example exchange expert exposed express fail
  faith family fan fans farm fashion feedback film finance financial fish fishing fit fitness flights florist
  flowers fly foo food football forsale forum foundation free fun fund furniture futbol fyi gallery game games
  garden gay gdn gift gifts gives giving glass global gmbh gold golf goog google graphics gratis green gripe
  grocery group guide guitars guru hair health healthcare help here hiphop hockey holdings holiday homes horse
  hospital host hosting hot hotels house how icu immo immobilien inc industries ing ink institute insurance
  insure international investments jetzt jewelry juegos kaufen kids kim kitchen kiwi land lat law lawyer lease
  legal lgbt life lifestyle lighting limited limo link live living llc loan loans locker lol london lotto love
  ltd luxe luxury maison makeup management map market marketing markets mba meme memorial men menu miami moda
  moe mom money monster mortgage motorcycles mov movie music navy network new news nexus ngo ninja now nyc
  observer one ong onl online ooo organic page paris partners parts party pay pet pharmacy phd phone photo
  photography photos pics pictures pink pizza place play plumbing plus poker porn press prod productions prof
  promo properties property protection pub quest racing radio realestate realtor realty recipes red rehab reise
  reisen rent rentals repair report republican rest restaurant review reviews rich rip rocks rodeo room rsvp
  run sale salon save sbs school science secure security services sex sexy shoes shop shopping show site skin
  sky soccer social software solar solutions spa space spot storage store stream studio study style sucks
  supplies supply support surf surgery sydney systems talk tattoo tax taxi team tech technology tennis test
  theater tickets tips tires today tokyo tools top tours town toys trade trading training tube university uno
  vacations vegas ventures vet viajes video villas vin vip vision vodka vote voting voyage wang watch watches
  web webcam website wedding whoswho wiki win wine work works world wow wtf xyz yachts yoga you zone zip
  рф укр рус бел срб мон бг мкд ελ ευ`
    .split(/\s+/)
    .filter(Boolean)
    // Three times x is one too. Written out, it reads as a mark of unfinished work.
    .concat('x'.repeat(3)),
);
/** Top names that are more often how a file ends. Bare, "setup.py" is a file; "setup.py/x" is an address. */
const fileEndings = new Set(
  'md py rs sh pl cc ps zip mov ai app so js ts tsx jsx json html htm css scss xml yml yaml toml txt csv pdf png jpg jpeg gif svg webp mp3 mp4 php rb go java kt swift cs cpp exe dmg pkg apk ipa doc docx xls xlsx ppt pptx epub log ini cfg lock sql vue svelte astro mdx'.split(
    ' ',
  ),
);
/** Those of the file endings under which many products live, so that a bare one is an address. */
const alsoAddresses = new Set(['ai', 'app', 'so', 'sh', 'cc']);

const label = String.raw`(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?|[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Latin}0-9](?:[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Latin}0-9-]*[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Latin}0-9])?)`;
const addressPattern = new RegExp(
  String.raw`\bhttps?:\/\/[^\s<>"'\x60]+|(?:(?<![\p{L}\p{N}:/\\.])\/\/|(?<![@\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}0-9_./\\-]))(?:${label}\.)+(xn--[a-z0-9-]+|[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]{2,})(?![\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}0-9_])(?::\d{2,5})?(?:[/?#][^\s<>"'\x60]*)?`,
  'giu',
);

/** Whether a bare "name.end" is a web address, and no file, no end of a sentence and no shortened word. */
function isAddress(words: string, top: string): boolean {
  const name = top.toLowerCase();
  const host = /^[^/?#:]+/.exec(words)?.[0] ?? '';
  if (/^www\./i.test(host) || name.startsWith('xn--')) return true;
  // "It works.So do I": the next sentence starts with a capital and follows with small letters.
  if (/^\p{Lu}\p{Ll}$/u.test(top) && words === host && !/^\p{Lu}/u.test(host.slice(0, 1))) return false;
  if (words.length > host.length && /^[:/?#]./.test(words.slice(host.length)))
    return topNames.has(name) || !fileEndings.has(name);
  if (/^(?:e\.g|i\.e|a\.m|p\.m|z\.b|d\.h)$/i.test(host)) return false;
  return topNames.has(name) && (!fileEndings.has(name) || alsoAddresses.has(name));
}

/** Every web address in the text, also a bare "example.com/page", each once for each time it stands there. */
export function linksOf(text: string): Link[] {
  const links: Link[] = [];
  for (const [match, top] of text.matchAll(addressPattern)) {
    let words = match.replace(endOfLink, '');
    // A closing bracket belongs to the address when it opened inside it.
    if (match.includes('(') && match[words.length] === ')') words += ')';
    // "//host/path" is an address with the scheme left out.
    const plain = words.replace(/^\/\//, '');
    if (top !== undefined && !isAddress(plain, top)) continue;
    const url = /^https?:/i.test(words) ? words : `https://${plain}`;
    const host = hostOf(url);
    if (host !== null) links.push({ words, url, host });
  }
  return links;
}

/** The host in lower case with no "www.", or null when it is no web address. */
export function hostOf(address: string): string | null {
  const url = URL.parse(
    /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(address) ? address : `https://${address.replace(/^[/\\]{2,}/, '')}`,
  );
  if (url === null || !/^https?:$/.test(url.protocol) || url.hostname === '') return null;
  return url.hostname
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^www\./, '');
}

/** Whether the host is one of these or stands under one of them. */
export const isUnder = (host: string, hosts: Iterable<string>): boolean => {
  for (const one of hosts) if (host === one || host.endsWith(`.${one}`)) return true;
  return false;
};

/** The two addresses with nothing in them that a browser does not tell apart. */
export function sameAddress(a: string, b: string): boolean {
  const plain = (address: string) => {
    const url = URL.parse(address);
    if (url === null) return address;
    url.hash = '';
    return `${hostOf(url.href)}${url.pathname.replace(/\/$/, '')}${url.search}`;
  };
  return plain(a) === plain(b);
}

export const withoutLinks = (text: string): string =>
  linksOf(text).reduce((left, { words }) => left.replace(words, ' '), text);

/** What the link and source attributes of markup hold, quoted, in braces or bare. */
export const addressAttributes = (markup: string): string[] =>
  [
    ...markup.matchAll(
      /\b(?:href|src|action|formaction|poster)\s*=\s*(?:"([^"]+)"|'([^']+)'|\{\s*["'`]([^"'`]+)["'`]\s*\}|([^\s"'<>{}]+))/gi,
    ),
  ].map(([, ...held]) => (held.find(Boolean) ?? '').trim());
