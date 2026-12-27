import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: {
    'app.answer_venue_requests_by(uuid[], uuid, text, text, uuid, text, text)': ['superseo_admin'],
  },
} satisfies TenancyPart;
