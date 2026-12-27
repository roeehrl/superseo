/** One request on a phone: `/approvals/:approval`, and the Approvals tab. Chapter 18b section 6.2. */
import { Reading } from '@superseo/screens/answer';
import { defineScreen, screenHooks, useWords } from '@superseo/screens/define';
import { PhonePage, useProducts } from '@superseo/screens/shell';
import { Col, Eyebrow, Heading, ProductDot, productColor, Row, Stack } from '@superseo/ui';
import { readPayload } from '../../daily/ApprovalDetail/parts/payload.ts';
import { About, Why } from './parts/about.tsx';
import { Checks, Newer } from './parts/checks.tsx';
import { Foot } from './parts/decide.tsx';
import { Ended } from './parts/ended.tsx';
import { First } from './parts/first.tsx';
import { Goes } from './parts/goes.tsx';
import { Next } from './parts/next.tsx';
import { type Request, separator } from './parts/request.ts';

const { useRead, useParams } = screenHooks('PhoneApproval');

const isEnded = (request: Request): request is Request & { state: Exclude<Request['state'], 'pending'> } =>
  request.state !== 'pending';

/** Whose it is, by the point of the product, and what it is called. */
function Named({ request }: { request: Request }) {
  const products = useProducts();
  const { product, campaign, title, product_id } = request;
  const place =
    products.state === 'ready' ? products.data.items.find(({ id }) => id === product_id)?.place : undefined;
  const of = [product?.name, campaign?.name].filter((name) => name !== undefined);
  return (
    <Col gap={4}>
      {of.length === 0 ? null : (
        <Row gap={6}>
          {place === undefined ? null : <ProductDot color={productColor(place)} />}
          <Eyebrow>{of.join(separator)}</Eyebrow>
        </Row>
      )}
      <Heading level={2} size="heading">
        {title}
      </Heading>
    </Col>
  );
}

function Opened({ id }: { id: string }) {
  const { t, format } = useWords();
  const read = useRead('approval.get', { approval_id: id }, { events: ['approval.*', 'standing.*'] });
  const request = read.state === 'ready' ? read.data : null;
  const position = request?.position ?? null;
  const asked = request?.asked;
  return (
    <PhonePage
      title={
        position === null
          ? t('phoneApproval.title')
          : t('phoneApproval.title.position', { n: position.number, of: position.of })
      }
      sub={
        asked === undefined
          ? undefined
          : asked.by === null
            ? t('phoneApproval.asked.nobody', { at: format.day(asked.at) })
            : t('phoneApproval.asked', { name: asked.by.name, at: format.day(asked.at) })
      }
      foot={request === null ? undefined : <Foot request={request} />}
    >
      <Reading read={read}>
        {(one) => {
          const payload = readPayload(one.operation, one.payload);
          return (
            <Stack gap={12}>
              <Named request={one} />
              {isEnded(one) ? <Ended request={one} /> : null}
              <About request={one} payload={payload} />
              {isEnded(one) ? null : <Why request={one} />}
              <Newer request={one} />
              <Goes request={one} payload={payload} />
              <Checks request={one} />
              <Next request={one} />
            </Stack>
          );
        }}
      </Reading>
    </PhonePage>
  );
}

function PhoneApproval() {
  const [{ approval }] = useParams();
  return approval === null ? <First /> : <Opened key={approval} id={approval} />;
}

export default defineScreen('PhoneApproval', {
  Component: PhoneApproval,
  title: (t) => t('screen.PhoneApproval'),
});
