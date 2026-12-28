import type { TenancyPart } from '../src/tenancy.ts';

/**
 * Two columns of a table that has its shape, `organizations.billing_state` and `organizations.billing_contact`, and
 * another guard in `app.assign_plan`, which is in the map of 0212.
 */
export default { tables: {}, functions: {} } satisfies TenancyPart;
