The rows that ship with a release. One file is `NN_words.ts` and exports a `Seed` as default:

    import type { Seed } from '../src/seed.ts';

    const seed: Seed = async (trx) => {
      await trx.insertInto('plans').values(rows).onConflict((c) => c.column('key').doUpdateSet(...)).execute();
    };
    export default seed;

Every seed runs after the migrations, on every deploy, in the order of the names and in one transaction, so
it must be able to run again. Test databases hold no seed. A test that needs one calls it.
