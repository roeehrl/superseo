/** An app that answers and is near the end of a quota, one that fails its check, and the others with no key. */
import { codonic, type Fill, tidewater } from '../support/index.ts';

const fill: Fill = async ({ app }) => {
  const pool = app.database.pool('superseo_owner');
  const give = async (provider: string, health: string, detail: string | null, failures: object[]) => {
    const { rows } = await pool.query<{ id: string }>(
      `update provider_apps set ciphertext = '\\x01', wrapped_key = '\\x01', master_key_id = 'sample',
         set_at = $2 where provider = $1 and host = '' returning id`,
      [provider, app.build.at(-71 * 86_400_000)],
    );
    const id = rows[0]?.id;
    if (id === undefined) throw new Error(`The seed has no app of ${provider}`);
    const days = [{ day: '2027-01-12', checks: 54, failures }];
    await pool.query('select app.record_provider_app_check($1, $2, $3, 212, $4::jsonb)', [
      id,
      health,
      detail,
      JSON.stringify(days),
    ]);
    return id;
  };
  const google = await give('google', 'answering', null, []);
  const refused = 'The key was refused with 401';
  await give('github', 'failing', refused, [{ at: '2027-01-12T09:00:00.000Z', what: refused }]);
  const use = {
    name: 'YouTube',
    used: 8_500,
    limit: 10_000,
    unit: 'units today',
    resets_at: '2027-01-13T08:00:00.000Z',
    top: [
      { org_id: codonic.id, used: 5_000 },
      { org_id: tidewater.id, used: 3_500 },
    ],
  };
  await pool.query('select app.record_provider_app_quota($1, $2::jsonb)', [google, JSON.stringify([use])]);
  // This connection is outside the programs, whose clock stands on the day of the sample world.
  await pool.query(
    `update provider_apps set last_checked_at = $1, quota_read_at = case when id = $2 then $1::timestamptz end
      where last_checked_at is not null`,
    [app.build.at(), google],
  );
};
export default fill;
