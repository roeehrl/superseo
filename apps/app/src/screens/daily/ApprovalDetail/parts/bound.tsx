/** What the yes is bound to: the fingerprint, and how much stands behind it. */
import { useWords } from '@superseo/screens/define';
import {
  Card,
  Col,
  Cols,
  Display,
  Eyebrow,
  MainAside,
  Mono,
  Panel,
  Row,
  Stack,
  Tag,
  Text,
} from '@superseo/ui';
import type { Payload } from './payload.ts';
import type { Request } from './request.ts';

const algorithm = 'SHA-256';
const more = ' …';
const wordsIn = (text: string) => text.split(/\s+/).filter((word) => word !== '').length;

interface Figure {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly about: string | null;
}

function useFigures(request: Request, payload: Payload): readonly Figure[] {
  const { t, format } = useWords();
  if (payload.kind === 'sequence')
    return [
      {
        key: 'texts',
        label: t('approvalDetail.bound.texts'),
        value: format.number(payload.steps.length),
        about: t('approvalDetail.bound.words', {
          counts: format.list(payload.steps.map(({ body }) => format.number(wordsIn(body)))),
        }),
      },
      {
        key: 'recipients',
        label: t('approvalDetail.bound.recipients'),
        value: format.number(payload.people.length),
        about: t('approvalDetail.bound.emails', { count: payload.messages.length }),
      },
      {
        key: 'a_day',
        label: t('approvalDetail.bound.a_day'),
        value: format.number(payload.cap_per_day),
        about: t('approvalDetail.bound.a_day_about'),
      },
      {
        key: 'until',
        label: t('approvalDetail.bound.until'),
        value: format.day(payload.not_after),
        about:
          payload.not_before === null
            ? null
            : t('approvalDetail.bound.from', { day: format.day(payload.not_before) }),
      },
    ];
  if (payload.kind !== 'text') return [];
  const { text, fields, files } = payload;
  return [
    ...(text === null
      ? []
      : [
          {
            key: 'length',
            label: t('approvalDetail.bound.length'),
            value: format.number(text.length),
            about: t('approvalDetail.bound.length_words', { count: wordsIn(text) }),
          },
        ]),
    ...(fields.length === 0
      ? []
      : [
          {
            key: 'fields',
            label: t('approvalDetail.bound.fields'),
            value: format.number(fields.length),
            about: null,
          },
        ]),
    ...(files.length === 0
      ? []
      : [
          {
            key: 'files',
            label: t('approvalDetail.bound.files'),
            value: format.number(files.length),
            about: null,
          },
        ]),
    ...(request.sends.total <= 1
      ? []
      : [
          {
            key: 'sends',
            label: t('approvalDetail.bound.sends'),
            value: format.number(request.sends.total),
            about: null,
          },
        ]),
  ];
}

export function Bound({ request, payload }: { request: Request; payload: Payload }) {
  const { t } = useWords();
  const figures = useFigures(request, payload);
  const card = (
    <Card label={t('approvalDetail.bound.title')} edge={request.state === 'void' ? 'foul' : 'line'}>
      <Stack gap={12}>
        <Eyebrow>{t('approvalDetail.bound.title')}</Eyebrow>
        <Row wrap gap={12} anchor="fingerprint" label={t('approvalDetail.bound.fingerprint')}>
          <Text size="large" weight={600} face="mono">
            {request.fingerprint}
            {more}
          </Text>
          <Tag>{algorithm}</Tag>
        </Row>
        <Text tone="dim">
          {t(payload.kind === 'sequence' ? 'approvalDetail.bound.sequence' : 'approvalDetail.bound.item')}
        </Text>
        <Text size="small" tone="faint">
          {t('approvalDetail.bound.only')}
        </Text>
      </Stack>
    </Card>
  );
  if (figures.length === 0) return card;
  return (
    <MainAside
      width="wide"
      aside={
        <Cols min={160} gap={12}>
          {figures.map(({ key, label, value, about }) => (
            <Panel key={key}>
              <Col gap={4}>
                <Eyebrow>{label}</Eyebrow>
                <Display>{value}</Display>
                {about === null ? null : <Mono size="tiny">{about}</Mono>}
              </Col>
            </Panel>
          ))}
        </Cols>
      }
    >
      {card}
    </MainAside>
  );
}
