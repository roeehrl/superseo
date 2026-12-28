import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: {
    'app.create_organization(uuid, uuid, text, text, text)': ['superseo_api'],
    'app.count_data(text)': ['superseo_api', 'superseo_admin'],
    'app.data_file_keys(uuid, text, timestamptz)': ['superseo_system'],
    'app.delete_data(uuid, text, timestamptz)': ['superseo_system'],
    'app.delete_organization(uuid, text, uuid)': ['superseo_system'],
  },
} satisfies TenancyPart;
