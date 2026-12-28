import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: {
    'app.instruction_signals(uuid, text, timestamptz, timestamptz)': ['superseo_admin'],
  },
} satisfies TenancyPart;
