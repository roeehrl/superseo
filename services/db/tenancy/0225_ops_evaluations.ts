import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: {
    'app.is_platform_owners_run(uuid)': ['superseo_admin'],
    'app.products_by_type()': ['superseo_admin'],
    'app.playbook_signals(text, timestamptz, timestamptz)': ['superseo_admin'],
  },
} satisfies TenancyPart;
