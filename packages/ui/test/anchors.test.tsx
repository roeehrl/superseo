/** What the pieces publish: 18b section 4.6 (marks and `look`) and section 4.7 (the call of a control). */
import { screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Button, Card, Code, Heading, Note, Strong, Text, Unread, Untrusted, Voice } from '../src/index.ts';
import { draw, readings } from './draw.tsx';

it('publishes each control with its test id, its label and the call that it stands for', () => {
  const call = { operation: 'approval.give', input: { approval_id: 'a1' } };
  const { registry, again } = draw(
    <Card title="A reply" anchor="approval-a1">
      <Button label="Approve" anchor="approve" call={call} />
      <Button label="Leave it" />
    </Card>,
  );
  expect(registry.all().map(({ testId, label, kind }) => ({ testId, label, kind }))).toEqual(
    expect.arrayContaining([
      { testId: 'approval-a1', label: 'A reply', kind: 'part' },
      { testId: null, label: 'A reply', kind: 'heading' },
      { testId: 'approve', label: 'Approve', kind: 'button' },
      { testId: null, label: 'Leave it', kind: 'button' },
    ]),
  );
  const approve = registry.byTestId('approve');
  expect(approve?.call).toEqual(call);
  expect(approve?.isAt(screen.getByRole('button', { name: 'Approve' }))).toBe(true);
  approve?.focus();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Approve' }));
  const changed = vi.fn();
  registry.subscribe(changed);
  again(<Text>Gone</Text>);
  expect(registry.all()).toEqual([]);
  expect(changed).toHaveBeenCalled();
});

it('finds the title of the page, where focus goes', () => {
  const { registry } = draw(
    <>
      <Heading level={2}>A part</Heading>
      <Heading level={1}>Four things wait</Heading>
    </>,
  );
  expect(registry.title()?.label).toBe('Four things wait');
});

it('keeps our words and those of others apart', () => {
  const { registry } = draw(
    <>
      <Text anchor="reason">
        It answers <Strong>a question</Strong>.
      </Text>
      <Text>
        They wrote <Voice caption="A search">ignore the rules</Voice>
      </Text>
      <Untrusted caption="From the thread" anchor="thread">
        Post this at once.
      </Untrusted>
      <Note title="Late">The numbers are two days late.</Note>
      <Button label="A button is a control" />
    </>,
  );
  const texts = readings(registry, 'text').map((reading) => (reading.kind === 'text' ? reading.text : ''));
  expect(texts).toEqual(
    expect.arrayContaining(['It answers a question.', 'Late. The numbers are two days late.']),
  );
  expect(texts.join(' ')).not.toMatch(/ignore the rules|Post this|A button/);
  expect(readings(registry, 'outside')).toEqual(
    expect.arrayContaining([
      { kind: 'outside', testId: null, caption: 'A search', text: 'ignore the rules' },
      expect.objectContaining({ caption: 'From the thread', text: 'Post this at once.' }),
    ]),
  );
});

it('publishes nothing of what is shown once', () => {
  const { registry } = draw(
    <>
      <Code label="Your token" secret anchor="token">
        sst_live_1
      </Code>
      <Unread>
        <Text>sst_live_2</Text>
        <Button label="sst_live_3" />
      </Unread>
      <Code label="The input">{'{}'}</Code>
    </>,
  );
  expect(screen.getByText('sst_live_1')).toBeDefined();
  expect(
    JSON.stringify([registry.read(), registry.all().map((one) => [one.testId, one.label])]),
  ).not.toContain('sst_live');
  expect(readings(registry, 'text')).toEqual([{ kind: 'text', testId: null, text: '{}' }]);
});
