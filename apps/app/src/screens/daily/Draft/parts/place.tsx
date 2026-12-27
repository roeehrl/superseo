/** Where the text goes: how it will look there, the rules of the place, the account, and the link. Chapter 18a section 8.4. */
import { stateWord } from '@superseo/i18n';
import { Reading } from '@superseo/screens/answer';
import type { Read } from '@superseo/screens/data';
import { type DataOf, screenHooks, useWords } from '@superseo/screens/define';
import { CopyButton, RouteMark, TierMark } from '@superseo/screens/records';
import { useProducts } from '@superseo/screens/shell';
import {
  Avatar,
  Button,
  Card,
  Chip,
  Code,
  type CodePart,
  Col,
  Facts,
  Link,
  Mono,
  Panel,
  Progress,
  Prose,
  Row,
  Stack,
  type State,
  Strong,
  Tag,
  Text,
} from '@superseo/ui';
import { countWords, type Draft, fieldsOf, type Venue, type Version } from './draft.ts';

const { useRead, useGo } = screenHooks('Draft');

export type Account = DataOf<'main', 'account.get'>;

const placeName = ({ name, community }: Pick<Venue, 'name' | 'community'>) => community ?? name;

/** The room that the text takes of the most that the place allows. */
function Length({ label, text, limit }: { label: string; text: string; limit: Venue['fields'][string] }) {
  const { t, format } = useWords();
  const of = (used: number, most: number, value: string) => (
    <Stack gap={4}>
      <Row justify="spread">
        <Text size="small" tone="dim">
          {label}
        </Text>
        <Mono size="small">{value}</Mono>
      </Row>
      <Progress
        label={label}
        share={most === 0 ? 1 : used / most}
        value={value}
        state={used > most ? 'foul' : 'sea'}
      />
    </Stack>
  );
  const { characters_most, words_most } = limit;
  return (
    <Stack gap={8}>
      {characters_most === undefined
        ? null
        : of(
            text.length,
            characters_most,
            t('draft.preview.limit', { used: text.length, most: format.number(characters_most) }),
          )}
      {words_most === undefined
        ? null
        : of(
            countWords(text),
            words_most,
            t('draft.preview.words', { used: countWords(text), most: format.number(words_most) }),
          )}
    </Stack>
  );
}

export function Preview({
  draft,
  version,
  venue,
  account,
}: {
  draft: Draft;
  version: Version;
  venue: Venue | null;
  account: Account | null;
}) {
  const { t } = useWords();
  const fields = fieldsOf(version);
  const texts = [...(version.body === null ? [] : [['body', version.body] as const]), ...fields];
  const limited = texts.flatMap(([name, text]) => {
    const limit = venue?.fields[name];
    const hasLimit = limit?.characters_most !== undefined || limit?.words_most !== undefined;
    return hasLimit && limit !== undefined ? [{ name, text, limit }] : [];
  });
  return (
    <Card
      title={t('draft.preview.title')}
      anchor="preview"
      actions={<Tag>{t('draft.preview.tag')}</Tag>}
      footer={
        <Stack gap={8} grow>
          {limited.length === 0 ? (
            <Text size="small">{t('draft.preview.no_limit')}</Text>
          ) : (
            limited.map(({ name, text, limit }) => (
              <Length
                key={name}
                label={limit.label ?? (name === 'body' ? t('draft.text.body') : name)}
                text={text}
                limit={limit}
              />
            ))
          )}
          {venue?.title_form == null ? null : (
            <Text size="small">{t('draft.preview.form', { form: venue.title_form })}</Text>
          )}
          {venue?.links_max == null ? null : (
            <Text size="small">{t('draft.preview.links', { count: venue.links_max })}</Text>
          )}
        </Stack>
      }
    >
      <Panel look="well" gap={12}>
        <Row gap={12}>
          {account === null ? null : <Avatar name={account.label} beside />}
          <Col gap={0}>
            <Strong>{account?.label ?? t('draft.preview.nobody')}</Strong>
            <Text size="small" tone="faint">
              {t('draft.preview.of', { venue: placeName(draft.venue) })}
            </Text>
          </Col>
        </Row>
        <Strong>{draft.title}</Strong>
        {version.body === null ? null : <Prose>{version.body}</Prose>}
        {fields.map(([name, value]) => (
          <Stack key={name} gap={4}>
            <Text size="small" tone="faint">
              {venue?.fields[name]?.label ?? name}
            </Text>
            <Text>{value}</Text>
          </Stack>
        ))}
      </Panel>
    </Card>
  );
}

const standings = {
  good: 'fair',
  new: 'watch',
  limited: 'watch',
  restricted: 'foul',
  unknown: 'plain',
} as const satisfies Record<Account['standing'], State>;

function Pace({ label, used, most }: { label: string; used: number; most: number }) {
  const { t } = useWords();
  const value = t('draft.venue.used', { used, most });
  return (
    <Stack gap={4}>
      <Row justify="spread">
        <Text size="small" tone="dim">
          {label}
        </Text>
        <Mono size="small">{value}</Mono>
      </Row>
      <Progress
        label={label}
        share={most === 0 ? 1 : used / most}
        value={value}
        state={used >= most ? 'watch' : 'sea'}
      />
    </Stack>
  );
}

function TheAccount({ account }: { account: Account }) {
  const { t, format, locale } = useWords();
  const { pacing, owner, standing, promotional_share, promotional_limit } = account;
  return (
    <Stack gap={12}>
      <Facts
        termWidth={96}
        items={[
          {
            key: 'as',
            term: t('draft.venue.as'),
            value: (
              <Stack gap={0}>
                <Text size="control">{`${account.label} · ${account.handle}`}</Text>
                {owner === null ? null : (
                  <Text size="small" tone="faint">
                    {t('draft.venue.owner', { name: owner.name })}
                  </Text>
                )}
              </Stack>
            ),
          },
          {
            key: 'standing',
            term: t('draft.venue.standing'),
            value: (
              <Row>
                <Chip state={standings[standing]}>{stateWord(locale, 'accounts', standing)}</Chip>
              </Row>
            ),
          },
          ...(promotional_share === null
            ? []
            : [
                {
                  key: 'share',
                  term: t('draft.venue.share'),
                  value: t('draft.venue.share_of', {
                    share: format.percent(promotional_share),
                    most: format.percent(promotional_limit.percent / 100),
                  }),
                },
              ]),
        ]}
      />
      <Pace label={t('draft.venue.day')} used={pacing.day.used} most={pacing.day.most} />
      <Pace label={t('draft.venue.week')} used={pacing.week.used} most={pacing.week.most} />
      {pacing.next_free_at === null ? null : (
        <Text size="small" tone="dim">
          {t('draft.venue.free', { at: format.dateTime(pacing.next_free_at) })}
        </Text>
      )}
    </Stack>
  );
}

export function ThePlace({
  draft,
  venue: read,
  account,
}: {
  draft: Draft;
  venue: Read<Venue>;
  account: Read<Account>;
}) {
  const { t, format } = useWords();
  const go = useGo();
  return (
    <Card
      title={t('draft.venue.title')}
      actions={
        <Button
          label={t('draft.venue.open')}
          kind="ghost"
          size="small"
          iconEnd="right"
          href={go.to('VenueDetail', { venue: draft.venue_id })}
        />
      }
    >
      <Reading read={read}>
        {(venue) => (
          <Stack gap={12}>
            <Row wrap gap={8}>
              <Strong>{placeName(venue)}</Strong>
              {draft.route === null ? null : (
                <RouteMark
                  route={draft.route}
                  postsAsYou={draft.route === 'browser' && venue.posts_as_you === true}
                />
              )}
              <TierMark tier={venue.text_tier} />
            </Row>
            <Text size="small" tone="dim">
              {venue.tier_reason}
            </Text>
            <Reading read={account}>{(one) => <TheAccount account={one} />}</Reading>
            {venue.rules.length === 0 ? null : (
              <Stack gap={8}>
                <Text size="small" weight={600}>
                  {t('draft.venue.rules')}
                </Text>
                {venue.rules.map(({ text, source_url }) => (
                  <Text key={text} size="small">
                    {text}
                    {source_url === null ? null : ' '}
                    {source_url === null ? null : (
                      <Link size="small" href={source_url}>
                        {t('draft.venue.rule_source')}
                      </Link>
                    )}
                  </Text>
                ))}
              </Stack>
            )}
            <Text size="tiny" tone="faint">
              {venue.verification.last_verified_at === null
                ? t('draft.venue.unverified')
                : t('draft.venue.verified', { at: format.date(venue.verification.last_verified_at) })}
            </Text>
          </Stack>
        )}
      </Reading>
    </Card>
  );
}

/** The address with its parameters set apart, so that a person sees what is counted by. */
function partsOf({ url, parameters }: DataOf<'main', 'link.get'>): readonly CodePart[] {
  const [address = url, query] = url.split('?');
  if (query === undefined) return [{ kind: 'text', text: url }];
  const pairs = query.split('&').flatMap((pair, at): CodePart[] => {
    const [name = '', value = ''] = pair.split('=');
    const isOurs = Object.hasOwn(parameters, decodeURIComponent(name));
    return [
      { kind: 'comment', text: `${at === 0 ? '?' : '&'}${name}=` },
      { kind: isOurs ? 'string' : 'text', text: value },
    ];
  });
  return [{ kind: 'text', text: address }, ...pairs];
}

export function TheLink({ draft }: { draft: Draft }) {
  const { t } = useWords();
  const go = useGo();
  const products = useProducts();
  const link = useRead('link.get', draft.link_id === null ? null : { link_id: draft.link_id }, {
    events: ['placement.*'],
  });
  const product =
    products.state === 'ready' ? products.data.items.find(({ id }) => id === draft.product_id) : undefined;
  return (
    <Card
      title={t('draft.link.title')}
      actions={
        link.state === 'ready' ? <CopyButton text={link.data.url} label={t('draft.link.copy')} /> : null
      }
    >
      {draft.link_id === null ? (
        <Text size="small" tone="dim">
          {t('draft.link.none')}
        </Text>
      ) : (
        <Reading read={link}>
          {(data) => (
            <Stack gap={12}>
              <Code label={t('draft.link.title')} anchor="link">
                {partsOf(data)}
              </Code>
              <Text size="small" tone="dim">
                {t('draft.link.about', { tag: data.tag })}
              </Text>
              <Stack gap={4}>
                <Text size="small" weight={600}>
                  {t('draft.link.clicks')}
                </Text>
                {product === undefined ? null : (
                  <Link size="small" href={go.to('ProductNumbers', { product: product.key })}>
                    {t('draft.link.numbers', { product: product.name })}
                  </Link>
                )}
                <Link
                  size="small"
                  href={go.to('Placements', data.placement === null ? {} : { placement: data.placement.id })}
                >
                  {t('draft.link.placements')}
                </Link>
              </Stack>
            </Stack>
          )}
        </Reading>
      )}
    </Card>
  );
}
