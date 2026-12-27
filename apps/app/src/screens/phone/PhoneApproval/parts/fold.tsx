/** A long payload is folded, and every part of it opens in full. Chapter 18b section 6.2. */
import { useWords } from '@superseo/screens/define';
import { Button, Row, Stack } from '@superseo/ui';
import { type ReactNode, useState } from 'react';

export function Fold({ label, anchor, children }: { label: string; anchor: string; children: ReactNode }) {
  const { t } = useWords();
  const [isOpen, setOpen] = useState(false);
  return (
    <Stack gap={12}>
      {isOpen ? children : null}
      <Row justify="center">
        <Button
          label={isOpen ? t('phoneApproval.goes.fold') : label}
          size="small"
          icon={isOpen ? 'up' : 'down'}
          expanded={isOpen}
          anchor={anchor}
          onPress={() => setOpen(!isOpen)}
        />
      </Row>
    </Stack>
  );
}
