The rows that ship with a release. One file is `NN_words.ts` and exports a `Seed` as default:

    import type { Seed } from '../src/seed.ts';

    const seed: Seed = async (trx) => {
      await trx.insertInto('plans').values(rows).onConflict((c) => c.column('key').doUpdateSet(...)).execute();
    };
    export default seed;

Every seed runs after the migrations, on every deploy, in the order of the names and in one transaction, so
it must be able to run again. Test databases hold no seed. A test that needs one calls it.

The files from 60 on load the day-one data of `knowledge/`: they insert what is missing and never change a row
that is there, because its later versions belong to the platform's team. `runSeeds({ before: 60 })` leaves them
out, and `createTestApp` of the API passes that. The deploy, `db scratch` and `db seed` pass nothing and run all.

A seed whose rows belong to a package that stands on this one (`packages/llm`, `packages/agents`) lives there,
and a file here hands it on by its path.
