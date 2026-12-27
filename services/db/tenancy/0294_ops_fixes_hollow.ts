import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: {
    'app.is_edge_host(text)': ['superseo_api'],
    'app.note_security_event(text)': ['superseo_api', 'superseo_admin', 'superseo_system'],
  },
} satisfies TenancyPart;
