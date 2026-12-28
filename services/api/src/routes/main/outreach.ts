import contracts from '@superseo/api-contract/ops/main/outreach';
import { mainRoutes } from '../../declare.ts';
import { mailboxes } from './outreach/mailbox.ts';
import { note } from './outreach/note.ts';
import { people } from './outreach/people.ts';
import { release } from './outreach/release.ts';
import { sequences } from './outreach/sequence.ts';

export default mainRoutes(contracts, {
  ...mailboxes,
  ...sequences,
  ...people,
  ...release,
  ...note,
});
