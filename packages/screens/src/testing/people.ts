import { SAMPLE_NOW } from '@superseo/api-contract/primitives';
import { fixedId } from '@superseo/testing/ids';
import type { Server } from '../define/types.ts';
import type { Person } from '../session/session.ts';

const after = (minutes: number) => new Date(new Date(SAMPLE_NOW).getTime() + minutes * 60_000).toISOString();

/** The sample organizations. The person of the tests belongs to both. */
export const codonic = fixedId('organization', 'codonic');
export const tidewater = fixedId('organization', 'tidewater');

/** Someone who signed in an hour ago, with a role in Codonic, or on the platform's team for the admin app. */
export function personOf(server: Server, role: string, more: Partial<Person> = {}): Person {
  return {
    person: { identity_id: fixedId('identity', role), name: `Sample ${role}` },
    session_id: fixedId('session', role),
    role,
    org_id: server === 'main' ? codonic : null,
    organizations:
      server === 'main'
        ? [
            { org_id: codonic, org_name: 'Codonic', membership_id: fixedId('membership', role), role },
            {
              org_id: tidewater,
              org_name: 'Tidewater',
              membership_id: fixedId('membership', 'tidewater'),
              role: 'viewer',
            },
          ]
        : [],
    signed_in_at: after(-60),
    // A sensitive act needs a new sign-in. A test of one gives `signedInJustNow`.
    fresh_until: after(-45),
    view_as: null,
    ...more,
  };
}

export const signedInJustNow = { signed_in_at: after(-1), fresh_until: after(14) } satisfies Partial<Person>;
