/**
 * Text from outside: an engine's answer, a thread, a reply, a review, a search query. It is drawn as plain text in
 * the serif voice, long ones in a dashed box with where it is from and when it was read, and a link in it is not
 * live until the person opens it. Chapter 18a section 5, chapter 24 section 9.1.
 */
import { isolate } from '@superseo/i18n';
import { Button, Col, Mono, Row, Untrusted, Voice } from '@superseo/ui';
import { useState } from 'react';
import { Platform } from 'react-native';
import { useEngine } from '../define/engine.ts';
import { useFrameWords } from '../shell/words.ts';

export interface OutsideText {
  readonly from: string;
  readonly source: string;
  readonly read_at: string;
  readonly text: string;
}

export interface OutsideProps {
  /** One of `outside` of an answer. */
  readonly text: OutsideText;
  /** Its language, where the record says it. It is seldom the page's own. */
  readonly language?: string | undefined;
  /** In a row or a sentence, with no box. */
  readonly short?: boolean | undefined;
  readonly anchor?: string | undefined;
}

const links = /https?:\/\/[^\s<>"')\]]+/g;
const mostLinks = 5;

export function Outside({ text, language, short = false, anchor }: OutsideProps) {
  const { words } = useEngine();
  const { t } = useFrameWords();
  const caption = t('records.outside', {
    from: text.from,
    source: text.source,
    at: words.format.dateTime(text.read_at),
  });
  const content = Platform.OS === 'web' ? text.text : isolate(text.text);
  const said = {
    ...(language === undefined ? {} : { language }),
    ...(anchor === undefined ? {} : { anchor }),
    ...(content === text.text ? {} : { text: text.text }),
  };
  if (short)
    return (
      <Voice caption={caption} size="small" {...said}>
        {content}
      </Voice>
    );
  const found = [...new Set(text.text.match(links) ?? [])]
    .filter((link) => URL.canParse(link))
    .slice(0, mostLinks);
  return (
    <Untrusted
      caption={caption}
      {...said}
      after={
        found.length === 0 ? null : (
          <Col gap={4}>
            {found.map((link) => (
              <OutsideLink key={link} link={link} />
            ))}
          </Col>
        )
      }
    >
      {content}
    </Untrusted>
  );
}

/** The whole address is shown first, and only a second press leaves for it. */
function OutsideLink({ link }: { link: string }) {
  const { platform } = useEngine();
  const { t } = useFrameWords();
  const [isShown, setShown] = useState(false);
  const { host } = new URL(link);
  return (
    <Row wrap gap={8}>
      {isShown ? (
        <>
          <Mono>{link}</Mono>
          <Button
            label={t('records.link_open', { host })}
            size="small"
            iconEnd="open"
            onPress={() => void platform.outside.open(link)}
          />
        </>
      ) : (
        <Button
          label={t('records.link_show', { host })}
          size="small"
          kind="ghost"
          icon="link"
          onPress={() => setShown(true)}
        />
      )}
    </Row>
  );
}
