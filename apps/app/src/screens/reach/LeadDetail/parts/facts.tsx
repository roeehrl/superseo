/** Public facts ("Why it fits") and private Notes cards on LeadDetail. Chapter 18a section 11.4. */
import { ActAnswer, ActButton } from '@superseo/screens/answer';
import { screenHooks, useHold, useWords } from '@superseo/screens/define';
import { Outside } from '@superseo/screens/records';
import {
  Card,
  Chip,
  Col,
  Empty,
  Field,
  List,
  ListRow,
  Note,
  Row,
  Stack,
  Tag,
  Text,
  Textarea,
} from '@superseo/ui';
import { useState } from 'react';
import { factResultWords, factUseWords, type LeadFull } from './shared.ts';

const { useAct } = screenHooks('LeadDetail');

export function FactsAndNotes({
  lead,
  outside,
}: {
  lead: LeadFull;
  outside: readonly { from: string; source: string; read_at: string; text: string }[];
}) {
  const { t, format } = useWords();
  const [noteText, setNoteText] = useState('');
  useHold('dirty', noteText.trim() !== '');

  const removeFact = useAct('lead.fact_remove', { refresh: ['lead.get'] });
  const addNote = useAct('lead.note_add', {
    refresh: ['lead.get'],
    onDone: () => setNoteText(''),
  });

  const notes = lead.events.filter((ev) => ev.kind === 'note' && ev.note !== null);

  return (
    <Stack gap={16}>
      <Card
        level={2}
        title={t('leadDetail.facts.title')}
        note={
          lead.fit.score === null
            ? t('leadDetail.facts.no_fit')
            : t('leadDetail.facts.fit', { score: format.number(lead.fit.score) })
        }
        body="flush"
      >
        <Stack gap={8}>
          <ActAnswer
            act={removeFact}
            label={t('leadDetail.facts.remove')}
            done={
              removeFact.now.state === 'ok'
                ? removeFact.now.data.sequences_returned.length > 0 ||
                  removeFact.now.data.drafts_stale.length > 0
                  ? t('leadDetail.facts.remove_done_full', {
                      held: format.number(removeFact.now.data.messages_held),
                      sequences: format.number(removeFact.now.data.sequences_returned.length),
                      drafts: format.number(removeFact.now.data.drafts_stale.length),
                    })
                  : t('leadDetail.facts.remove_done', {
                      held: format.number(removeFact.now.data.messages_held),
                    })
                : undefined
            }
          />
          {lead.unknown.length === 0 ? null : (
            <Note state="watch" title={t('leadDetail.facts.unknown_title')}>
              {t('leadDetail.facts.unknown_prose', { items: format.list(lead.unknown) })}
            </Note>
          )}
          {lead.facts.length === 0 ? (
            <Empty icon="doc">{t('leadDetail.facts.empty')}</Empty>
          ) : (
            <List label={t('leadDetail.facts.title')}>
              {lead.facts.map((fact, idx) => {
                const quote = outside.find((entry) => entry.source === `lead_fact ${fact.id}`);
                return (
                  <ListRow
                    key={fact.id}
                    anchor={`fact-${fact.id}`}
                    title={fact.claim}
                    top
                    last={idx === lead.facts.length - 1}
                    meta={
                      <Row wrap gap={8}>
                        <Tag>{t(factUseWords[fact.used_for])}</Tag>
                        {fact.result === null ? null : (
                          <Chip
                            state={
                              fact.result === 'met' ? 'fair' : fact.result === 'not_met' ? 'foul' : 'plain'
                            }
                          >
                            {t(factResultWords[fact.result])}
                          </Chip>
                        )}
                        {fact.changed_at === null ? null : (
                          <Chip state="watch">{t('leadDetail.facts.changed')}</Chip>
                        )}
                        <Text size="tiny" tone="faint">
                          {t('leadDetail.facts.read', { day: format.day(fact.read_at) })}
                        </Text>
                      </Row>
                    }
                    trail={
                      <ActButton
                        act={removeFact}
                        input={{ fact_id: fact.id }}
                        label={t('leadDetail.facts.remove')}
                        name={t('leadDetail.facts.remove_name', { claim: fact.claim })}
                        size="small"
                        kind="ghost"
                        elsewhere
                      />
                    }
                  >
                    <Col gap={4}>
                      <Text size="tiny" face="mono" tone="faint">
                        {fact.source_url}
                      </Text>
                      {quote === undefined ? null : <Outside text={quote} short />}
                    </Col>
                  </ListRow>
                );
              })}
            </List>
          )}
        </Stack>
      </Card>

      <Card
        level={2}
        title={t('leadDetail.notes.title')}
        note={t('leadDetail.notes.sub')}
        footer={t('leadDetail.notes.footer')}
      >
        <Stack gap={12}>
          {notes.length === 0 ? (
            <Text size="small" tone="faint">
              {t('leadDetail.notes.empty')}
            </Text>
          ) : (
            <List label={t('leadDetail.notes.title')}>
              {notes.map((entry, idx) => (
                <ListRow
                  key={entry.id}
                  title={entry.by?.name ?? t('leadDetail.notes.sub')}
                  meta={format.dateTime(entry.at)}
                  last={idx === notes.length - 1}
                >
                  <Text size="small">{entry.note ?? ''}</Text>
                </ListRow>
              ))}
            </List>
          )}
          <Field label={t('leadDetail.notes.label')}>
            <Textarea
              value={noteText}
              onChange={setNoteText}
              rows={3}
              placeholder={t('leadDetail.notes.placeholder')}
              anchor="lead-note-input"
            />
          </Field>
          <Row gap={8}>
            <ActButton
              act={addNote}
              input={{ lead_id: lead.id, note: noteText.trim() }}
              label={t('leadDetail.notes.save')}
              kind="ink"
              anchor="lead-note-submit"
            />
          </Row>
          <ActAnswer act={addNote} label={t('leadDetail.notes.save')} done={t('leadDetail.notes.saved')} />
        </Stack>
      </Card>
    </Stack>
  );
}
