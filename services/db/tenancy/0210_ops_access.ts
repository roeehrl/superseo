import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: {
    'app.audit_rows_about_org()': ['superseo_admin'],
    'app.names_of_people(uuid[])': ['superseo_admin'],
    'app.view_as_traces(uuid[])': ['superseo_admin'],
  },
} satisfies TenancyPart;
