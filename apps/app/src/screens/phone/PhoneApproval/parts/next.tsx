/** What a yes starts and when, and what happens with no answer: never a yes. Chapter 18b section 6.2. */
import { useWords } from '@superseo/screens/define';
import { Card, Note, Stack, Text, Timeline } from '@superseo/ui';
import type { Request } from './request.ts';

export function Next({ request }: { request: Request }) {
  const { t, format } = useWords();
  const { after_yes: after, if_nobody: nobody } = request;
  if (after === null && nobody === null) return null;
  return (
    <Card title={t('phoneApproval.next.title')} level={2} anchor="next">
      <Stack gap={12}>
        <Timeline
          label={t('phoneApproval.next.title')}
          items={[
            ...(after === null
              ? []
              : [
                  {
                    key: 'yes',
                    when: format.dateTime(after.leaves_at),
                    title: t('phoneApproval.next.yes'),
                    detail: after.says,
                  },
                ]),
            ...(nobody === null
              ? []
              : [
                  {
                    key: 'nobody',
                    when: format.dateTime(nobody.at),
                    title: t('phoneApproval.next.nobody'),
                    detail: nobody.says,
                  },
                ]),
          ]}
        />
        {after === null || after.paused === null ? null : (
          <Note state="watch" icon="pause" title={after.paused} anchor="paused">
            <Text size="small">{t('phoneApproval.next.paused')}</Text>
          </Note>
        )}
      </Stack>
    </Card>
  );
}
