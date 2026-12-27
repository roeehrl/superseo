import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: { 'app.move_digest(uuid, timestamptz)': ['superseo_api'] },
} satisfies TenancyPart;
