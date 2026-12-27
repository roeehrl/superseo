import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: {
    'app.staff_by_address(citext)': ['superseo_admin'],
    'app.sign_ins_of_org()': ['superseo_api'],
    'app.customer_counts(uuid[])': ['superseo_admin'],
    'app.customer_walled_counts()': ['superseo_admin'],
    'app.acting_staff_owners()': ['superseo_admin'],
    'app.log_request_read(uuid, uuid, text, text)': ['superseo_admin'],
    'app.open_organization(uuid, text, text, text, text, text[], uuid, citext, bytea, timestamptz, uuid, text, text)':
      ['superseo_admin'],
  },
} satisfies TenancyPart;
