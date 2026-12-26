import contracts from '@superseo/api-contract/ops/main/billing';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'billing.get': unbuilt,
  'billing.invoice_list': unbuilt,
  'billing.portal_open': unbuilt,
  'billing.plan_change': unbuilt,
  'billing.cancel': unbuilt,
});
