import type { TenancyPart } from '../src/tenancy.ts';

export default {
  tables: {},
  functions: {
    'app.forget_shadow_answers(uuid)': ['superseo_admin'],
    'app.model_task_signals(text, timestamptz, timestamptz)': ['superseo_admin'],
    'app.platform_route_limits(text)': ['superseo_admin'],
  },
} satisfies TenancyPart;
