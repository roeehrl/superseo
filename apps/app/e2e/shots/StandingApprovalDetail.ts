/** The proposal of the sample week, which the page opens: it is the oldest record, so that the picture finds it. */
import { days, type Fill } from '../support/index.ts';
import { runAlone } from './StandingApprovals.ts';

const fill: Fill = async (platform) => {
  const { change, proposed } = await runAlone(platform);
  await change('standing_approvals', proposed.id, { created_at: platform.app.build.at(-days(13)) });
};
export default fill;
