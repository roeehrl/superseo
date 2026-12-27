import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: {
    'app.venue_override_counts(uuid[])': ['superseo_admin'],
    'app.tell_tied_of_venue(uuid, text, text, text)': ['superseo_admin'],
    'app.answer_venue_requests(uuid[], uuid, text)': ['superseo_admin'],
  },
} satisfies TenancyPart;
