import type { TenancyPart } from '../src/tenancy.ts';

/** Two columns of tables that have their shape: `organizations.billing_paid` and `drafts.missed_at`. */
export default { tables: {}, functions: {} } satisfies TenancyPart;
