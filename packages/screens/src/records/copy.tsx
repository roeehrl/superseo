/** Copies a text, and says whether it did. */
import { Announce, Button, Row, Text } from '@superseo/ui';
import { useState } from 'react';
import { useWords } from '../define/use-words.ts';
import { copyText } from '../platform/index.ts';

export interface CopyButtonProps {
  text: string;
  /** "Copy the address", where the page has more than one to copy. "Copy" without it. */
  label?: string | undefined;
  anchor?: string | undefined;
}

export function CopyButton({ text, label, anchor }: CopyButtonProps) {
  const { t } = useWords();
  const [state, setState] = useState<'none' | 'copied' | 'failed'>('none');
  return (
    <Row>
      <Announce>
        {state === 'none' ? null : (
          <Text size="small" tone="faint">
            {t(state === 'copied' ? 'call.copied' : 'call.not_copied')}
          </Text>
        )}
      </Announce>
      <Button
        label={label ?? t('call.copy')}
        size="small"
        icon="copy"
        {...(anchor === undefined ? {} : { anchor })}
        onPress={() =>
          void copyText(text).then(
            () => setState('copied'),
            () => setState('failed'),
          )
        }
      />
    </Row>
  );
}
