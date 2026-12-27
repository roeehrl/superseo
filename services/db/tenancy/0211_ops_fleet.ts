import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: {
    'app.runner_sessions(uuid[], timestamptz, timestamptz)': ['superseo_admin'],
  },
} satisfies TenancyPart;
