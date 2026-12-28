import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Col, Heading, Row, Text } from '../src/index.ts';

/** One piece of the kit with all its states. `also` files next to a piece's source export a list of these. */
export interface GalleryPart {
  readonly name: string;
  readonly note?: string;
  readonly Show: () => ReactNode;
}

export function Shown({ name, note, Show }: GalleryPart) {
  return (
    <View role="region" aria-label={name} testID={`part-${name.toLowerCase().replaceAll(' ', '-')}`}>
      <Col gap={12}>
        <Row gap={8} align="baseline" wrap>
          <Heading level={2}>{name}</Heading>
          {note ? (
            <Text size="small" tone="faint">
              {note}
            </Text>
          ) : null}
        </Row>
        <Show />
      </Col>
    </View>
  );
}
