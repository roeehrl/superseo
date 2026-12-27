import contracts from '@superseo/api-contract/ops/main/browser';
import { mainRoutes } from '../../declare.ts';
import { handoffs } from './browser/handoffs.ts';
import { page } from './browser/page.ts';
import { profiles } from './browser/profiles.ts';
import { recordings } from './browser/recordings.ts';
import { sessions } from './browser/sessions.ts';
import { vault } from './browser/vault.ts';
import { web } from './browser/web.ts';

export default mainRoutes(contracts, {
  ...sessions,
  ...web,
  ...page,
  ...handoffs,
  ...recordings,
  ...vault,
  ...profiles,
});
