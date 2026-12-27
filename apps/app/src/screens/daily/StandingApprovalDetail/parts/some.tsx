/** The first of a long list, and all of it when a person asks. */
import { useWords } from '@superseo/screens/define';
import { Button, Row } from '@superseo/ui';
import { type ReactNode, useState } from 'react';

export function useSome<Item>(
  items: readonly Item[],
  most: number,
): { readonly shown: readonly Item[]; readonly more: ReactNode } {
  const { t, format } = useWords();
  const [isAll, setAll] = useState(false);
  if (items.length <= most) return { shown: items, more: null };
  return {
    shown: isAll ? items : items.slice(0, most),
    more: (
      <Row pad={12}>
        <Button
          label={
            isAll
              ? t('standingApprovalDetail.show.fewer')
              : t('standingApprovalDetail.show.all', { n: format.number(items.length) })
          }
          kind="ghost"
          size="small"
          expanded={isAll}
          onPress={() => setAll(!isAll)}
        />
      </Row>
    ),
  };
}
