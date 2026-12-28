import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: {
    'app.connection_counts(uuid[], text[], text)': ['superseo_admin'],
    'app.log_provider_app_share(uuid, uuid[], text, uuid, text)': ['superseo_admin'],
  },
} satisfies TenancyPart;
