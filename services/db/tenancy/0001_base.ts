import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: {
    'app.ensure_partitions(timestamptz, integer)': ['superseo_system'],
    'app.expire_monthly(timestamptz)': ['superseo_system'],
  },
} satisfies TenancyPart;
