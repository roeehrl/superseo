/**
 * The organizations that this page can name. No operation of the screen lists them, so they are those of its jobs, its
 * notices, its switches and its workers. Any other one is given by its id, which Customers shows.
 */
import { useEngine, useWords } from '@superseo/screens/define';
import { Col, Field, Input, Select } from '@superseo/ui';
import { useState } from 'react';
import type { Job, Notifier, SwitchState, Worker } from './operations.ts';

export interface Organization {
  readonly id: string;
  readonly name: string;
}

export function knownOrganizations({
  jobs,
  notifier,
  switches,
  workers,
}: {
  jobs: readonly Job[];
  notifier: Notifier | null;
  switches: readonly SwitchState[];
  workers: readonly Worker[];
}): Organization[] {
  const found = new Map<string, string>();
  for (const { org_id, org_name } of [
    ...jobs,
    ...(notifier?.reached_nobody ?? []),
    ...switches,
    ...workers.flatMap(({ running }) => running),
  ])
    if (org_id !== null && org_name !== null) found.set(org_id, org_name);
  return [...found]
    .map(([id, name]) => ({ id, name }))
    .sort((one, other) => one.name.localeCompare(other.name));
}

const byId = 'by-id';

/** One of those that the page knows, or another one by its id. */
export function OrganizationField({
  organizations,
  field,
}: {
  organizations: readonly Organization[];
  field: {
    readonly value: string | undefined;
    readonly onChange: (value: string) => void;
    readonly error: string | undefined;
  };
}) {
  const { t } = useWords();
  const { words } = useEngine();
  const [isOther, setOther] = useState(false);
  const isTyped = isOther || organizations.length === 0;
  return (
    <Col gap={12}>
      {organizations.length === 0 ? null : (
        <Field label={t('adminOperations.switches.organization')} error={isTyped ? undefined : field.error}>
          <Select
            options={[
              ...organizations.map(({ id, name }) => ({ value: id, label: name })),
              { value: byId, label: t('adminOperations.switches.by_id') },
            ]}
            value={isTyped ? byId : (field.value ?? null)}
            empty={t('adminOperations.switches.choose')}
            onChange={(value) => {
              setOther(value === byId);
              field.onChange(value === byId ? '' : value);
            }}
            closeLabel={words('answer.close')}
            anchor="agents-organization"
          />
        </Field>
      )}
      {isTyped ? (
        <Field
          label={t('adminOperations.switches.id')}
          hint={t('adminOperations.switches.id_hint')}
          error={field.error}
        >
          <Input
            type="code"
            value={field.value ?? ''}
            onChange={(value) => field.onChange(value.trim())}
            anchor="agents-organization-id"
          />
        </Field>
      ) : null}
    </Col>
  );
}
