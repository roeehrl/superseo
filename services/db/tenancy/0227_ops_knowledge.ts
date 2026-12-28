import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: {
    'app.knowledge_touches(uuid[], uuid[])': ['superseo_admin'],
    'app.knowledge_version_origins(uuid)': ['superseo_api'],
    'app.reasons_on_shared_lessons()': ['superseo_api'],
  },
} satisfies TenancyPart;
