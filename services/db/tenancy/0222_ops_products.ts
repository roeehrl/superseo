import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: { 'app.delete_product(uuid)': ['superseo_api'] },
} satisfies TenancyPart;
