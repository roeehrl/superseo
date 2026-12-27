import contracts from '@superseo/api-contract/ops/main/venue';
import { mainRoutes } from '../../declare.ts';
import { listings } from './venue/listings.ts';
import { opportunities } from './venue/opportunities.ts';
import { places } from './venue/places.ts';
import { rulebook } from './venue/rulebook.ts';

export default mainRoutes(contracts, {
  ...rulebook,
  ...places,
  ...opportunities,
  ...listings,
});
