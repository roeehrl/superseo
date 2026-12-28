import contracts from '@superseo/api-contract/ops/admin/customer';
import { adminRoutes, person } from '../../declare.ts';
import { askDeletion, deleteApproved, deletionPayload } from '../../domain/people/closing.ts';
import { listCustomers, readCustomer } from '../../domain/people/customers.ts';
import { inviteFirstOwner } from '../../domain/people/first-owner.ts';
import { addNote } from '../../domain/people/notes.ts';

export default adminRoutes(contracts, {
  'customer.list': { run: (ctx, input) => listCustomers(ctx, input) },
  'customer.get': { run: (ctx) => readCustomer(ctx) },
  'customer.note_add': { run: (ctx, { note }) => addNote(ctx, note) },
  'customer.invite': { run: (ctx, input) => inviteFirstOwner(ctx, input) },
  'customer.delete': person({
    payload: deletionPayload,
    request: (ctx, input) => askDeletion(ctx, input),
    run: (ctx, item) => deleteApproved(ctx, item),
  }),
});
