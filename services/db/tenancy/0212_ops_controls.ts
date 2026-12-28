import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: {
    'app.outbound_counts(uuid[], date, date)': ['superseo_admin'],
    'app.mailbox_labels(uuid[])': ['superseo_admin'],
    'app.waiting_mail(uuid[])': ['superseo_admin'],
    'app.read_provider_notices(uuid[])': ['superseo_admin'],
    'app.keep_plan_terms(text, jsonb)': ['superseo_admin'],
    'app.assign_plan(text, text[])': ['superseo_api', 'superseo_admin'],
  },
} satisfies TenancyPart;
