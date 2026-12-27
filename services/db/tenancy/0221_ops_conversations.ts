import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: {
    'app.agent_thread_about(uuid)': ['superseo_api'],
    'app.open_agent_thread(uuid, uuid, uuid, text, text, text, uuid)': ['superseo_api'],
    'app.say_in_agent_thread(uuid, uuid, text, jsonb, boolean)': ['superseo_api'],
  },
} satisfies TenancyPart;
