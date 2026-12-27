import { useWords } from '@superseo/screens/define';
import { Col, Link, Text } from '@superseo/ui';
import type { Place } from './place.ts';

/** A screen as a link. One that needs a record is named, and the link is to the page that it is opened from. */
export function PlaceLink({ place: { label, href, via }, align }: { place: Place; align?: 'end' }) {
  const { t } = useWords();
  if (href === null)
    return (
      <Text size="small" tone="dim">
        {label}
      </Text>
    );
  if (via === null)
    return (
      <Link size="small" href={href}>
        {label}
      </Link>
    );
  return (
    <Col gap={2} {...(align === undefined ? {} : { align })}>
      <Text size="small">{label}</Text>
      <Link size="small" href={href}>
        {t('operations.place.from', { screen: via })}
      </Link>
    </Col>
  );
}
