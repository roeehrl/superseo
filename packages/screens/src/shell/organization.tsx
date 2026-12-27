/** The organization that the person works in, and the way to another of theirs. */

import { ApiFault } from '@superseo/api-client';
import type { Refusal } from '@superseo/api-contract/primitives';
import { Avatar, Button, IconButton, Menu, Row, Text } from '@superseo/ui';
import { useRef, useState } from 'react';
import { type HostInstance, View } from 'react-native';
import { useAgentPage, useAgentState } from '../agent/context.tsx';
import { FaultNote, RefusalNote } from '../answer/refusal.tsx';
import { useEngine } from '../define/engine.ts';
import { useSession, useSwitchOrganization } from '../session/use-session.ts';
import { useFrameWords } from './words.ts';

export function OrganizationSwitch({ narrow }: { narrow: boolean }) {
  const { words } = useEngine();
  const { t } = useFrameWords();
  const session = useSession();
  const agent = useAgentPage();
  const { link } = useAgentState();
  const change = useSwitchOrganization();
  const [isOpen, setOpen] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [failed, setFailed] = useState<{ readonly fault: ApiFault; readonly to: string } | null>(null);
  const button = useRef<HostInstance>(null);
  if (session.state !== 'signed_in') return null;
  const { org_id, organizations, view_as } = session.person;
  const now = organizations.find((one) => one.org_id === org_id);
  if (now === undefined) return null;

  async function to(id: string): Promise<void> {
    setOpen(false);
    setRefusal(null);
    setFailed(null);
    try {
      // A login belongs to one organization and never follows (D41), so its link is taken back first.
      const answer = await change(id, async () => void (await agent?.disconnect().catch(() => {})));
      if (answer?.status === 'refused') setRefusal(answer.refusal);
    } catch (error) {
      if (!(error instanceof ApiFault)) throw error;
      setFailed({ fault: error, to: id });
    }
  }
  // Support reads one customer as that customer sees it, and goes nowhere else from there.
  const canChange = organizations.length > 1 && view_as === null;
  const label = `${now.org_name}. ${t('shell.organization.switch')}`;
  const open = () => setOpen(true);
  return (
    <View>
      {canChange ? (
        <View ref={button}>
          {narrow ? (
            <IconButton
              icon="building"
              label={label}
              anchor="organization"
              expanded={isOpen}
              onPress={open}
            />
          ) : (
            <Button
              label={now.org_name}
              hint={t('shell.organization.switch')}
              icon="building"
              iconEnd="down"
              block
              anchor="organization"
              expanded={isOpen}
              onPress={open}
            />
          )}
        </View>
      ) : (
        <Row gap={8}>
          <Avatar name={now.org_name} size="small" beside={!narrow} />
          {narrow ? null : (
            <Text weight={600} lines={1}>
              {now.org_name}
            </Text>
          )}
        </Row>
      )}
      <Menu
        open={isOpen}
        onClose={() => setOpen(false)}
        beside={button}
        side="start"
        label={t('shell.organization.switch')}
        closeLabel={words('answer.close')}
        items={organizations.map(({ org_id: id, org_name, role }) => ({
          key: id,
          label: org_name,
          chosen: id === org_id,
          detail: link === null || id === org_id ? words.role(role) : t('shell.organization.ends_showing'),
          onPress: () => {
            if (id === org_id) setOpen(false);
            else void to(id);
          },
        }))}
      />
      {refusal === null ? null : <RefusalNote refusal={refusal} />}
      {failed === null ? null : <FaultNote fault={failed.fault} onRetry={() => void to(failed.to)} />}
    </View>
  );
}
