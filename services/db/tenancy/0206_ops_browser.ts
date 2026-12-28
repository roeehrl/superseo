import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: { 'app.cloud_profiles_to_forget(uuid[])': ['superseo_api'] },
} satisfies TenancyPart;
