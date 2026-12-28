/** A link to a record of another organization of the person. Chapter 18a section 4. */
import { fixedId } from '@superseo/testing/ids';
import { act, screen as page } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Reading } from '../src/answer/index.ts';
import { useReadOperation } from '../src/data/read.ts';
import { usePlace } from '../src/define/place.tsx';
import { away, codonic, ok, personOf, refused, tidewater } from '../src/testing/index.ts';
import { main, mainAnswers, pages } from './frames.tsx';

const lead = fixedId('lead', 'theirs');
const other = fixedId('lead', 'other');
function LeadPage() {
  const read = useReadOperation('lead.get', { lead_id: usePlace().raw.lead ?? lead }, { events: [] });
  return <Reading read={read}>{() => <h1>The lead of Tidewater</h1>}</Reading>;
}
afterEach(() => {
  delete pages.LeadDetail;
});

const notHere = refused('not_found', 'There is no such lead.');
async function open(options: { found?: string | null | 'away'; person?: ReturnType<typeof personOf> } = {}) {
  pages.LeadDetail = LeadPage;
  const { found = tidewater, person = personOf('main', 'owner') } = options;
  let current: string | null = codonic;
  const here = () => ({ ...person, org_id: current });
  const drawn = await main.renderScreen('LeadDetail', {
    framed: true,
    person,
    params: { lead } as never,
    answers: {
      ...mainAnswers,
      // The contract of a lead is long, and what counts here is that it is not refused.
      'lead.get': () => (current === tidewater ? { stuck: true } : notHere),
    } as never,
    auth: {
      session: () => ok(here()),
      'organization/of': () => (found === 'away' ? away : ok({ org_id: found })),
      organization: ({ org_id }) => {
        current = String(org_id);
        return ok({});
      },
    },
  });
  return {
    ...drawn,
    org: () => {
      const now = drawn.engine.session.get();
      return now.state === 'signed_in' ? now.person.org_id : null;
    },
  };
}
const asked = (drawn: { api: { authCalls: readonly { path: string; body: unknown }[] } }) =>
  drawn.api.authCalls.filter(({ path }) => path === 'organization/of');

describe('a link to a record of another organization of the person', () => {
  it('switches to it, stays at the address and says so', async () => {
    const drawn = await open();
    expect(asked(drawn)).toEqual([{ path: 'organization/of', body: { id: lead } }]);
    expect(drawn.org()).toBe(tidewater);
    expect(drawn.address()).toBe(`/leads/${lead}`);
    expect(page.getByText('You are now in Tidewater')).not.toBeNull();
    expect(drawn.api.callsOf('lead.get').length).toBeGreaterThan(1);
  });

  it.each([[null], ['away'], [fixedId('organization', 'of others')]] as const)(
    'says that the record is not there when the server answers %s, and asks once',
    async (found) => {
      const drawn = await open({ found });
      expect(drawn.org()).toBe(codonic);
      expect(document.body.textContent).toContain('There is no such lead.');
      await act(async () => drawn.engine.cache.refresh(['lead.get']));
      await drawn.settle();
      expect(asked(drawn)).toHaveLength(1);
      expect(drawn.address()).toBe(`/leads/${lead}`);
    },
  );

  it('is not asked about by a person of one organization', async () => {
    const alone = personOf('main', 'owner');
    const drawn = await open({
      person: { ...alone, organizations: alone.organizations.filter(({ org_id }) => org_id === codonic) },
    });
    expect(asked(drawn)).toEqual([]);
  });

  it('is never followed for an agent that opened the page', async () => {
    const drawn = await open({ found: null });
    await act(async () => drawn.engine.go(`/leads/${other}`, { by: 'agent' }));
    await drawn.settle();
    expect(drawn.address()).toBe(`/leads/${other}`);
    expect(asked(drawn)).toHaveLength(1);
  });
});
