/** `notification` of the main registry: Notices, their rules and deliveries, and devices */
import contracts from '@superseo/api-contract/ops/main/notification';
import { mainRoutes } from '../../declare.ts';
import devices from './notification/devices.ts';
import notices from './notification/notices.ts';
import sent from './notification/sent.ts';
import settings from './notification/settings.ts';

export default mainRoutes(contracts, { ...notices, ...settings, ...devices, ...sent });
