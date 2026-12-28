import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildLead } from '@superseo/testing/builders/outreach';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

let app: TestApp;
let pad: string;
const org_id = codonic.id;
const page = 'https://nordlys.example/about';
beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
});
afterAll(() => app.close());

const read = { city: 'Bergen', city_source_url: page, people_count: 11, people_count_source_url: page };
const said = { city: 'Bergen', city_source_url: null, people_count: 11, people_count_source_url: null };

describe('the place and the size of a lead', () => {
  test('stand on the row of the list, each with the page that says it', async () => {
    const run = await buildRun(app.build, { org_id, product_id: pad, agent_type: 'outreach' });
    const agent = app.platformAgent('supervisor', { productId: pad });
    const { lead } = await agent.ok('lead.add', {
      product_id: pad,
      name: 'Nordlys Arkitekter',
      domain: 'nordlys.example',
      source: 'found',
      source_url: page,
      run_id: run.id,
      ...read,
    });
    expect(lead).toMatchObject(read);
    const { items } = await app.as.viewer.ok('lead.list', { product_id: pad });
    expect(items.find(({ id }) => id === lead.id)).toMatchObject(read);
  });

  test('need their page from an agent, and a person may just know', async () => {
    const agent = app.platformAgent('supervisor', { productId: pad });
    const input = { product_id: pad, name: 'Fjord', source_note: 'A talk' };
    expect(await agent.refused('lead.add', { ...input, people_count: 4 })).toMatchObject({
      field: 'people_count_source_url',
    });
    expect(await app.as.member.refused('lead.add', { ...input, city_source_url: page })).toMatchObject({
      field: 'city',
    });
    const { lead } = await app.as.member.ok('lead.add', { ...input, city: 'Bergen', people_count: 11 });
    expect(lead).toMatchObject(said);
  });

  test('are filled in by a later reading, which never writes over what a person said', async () => {
    const lead = await buildLead(app.build, {
      org_id,
      product_id: pad,
      name: 'Havblik',
      domain: 'havblik.example',
      city: 'Odense',
    });
    const again = await app.as.member.ok('lead.add', {
      product_id: pad,
      name: 'Havblik',
      domain: 'havblik.example',
      source_note: 'A list',
      ...read,
    });
    expect(again.not_taken).toEqual(['city']);
    const kept = { city: 'Odense', city_source_url: null, people_count: 11, people_count_source_url: page };
    expect(again.was_there).toBe(true);
    expect(await app.as.viewer.ok('lead.get', { lead_id: lead.id })).toMatchObject(kept);
    // A second reading of the page finds more people there.
    const agent = app.platformAgent('supervisor', { productId: pad });
    const qualified = await agent.ok('lead.qualify', { lead_id: lead.id, ...read, people_count: 14 });
    expect(qualified.lead).toMatchObject({ ...kept, people_count: 14 });
  });

  test('are changed and emptied by a person, and join when two records do', async () => {
    const lead = await buildLead(app.build, { org_id, product_id: pad, ...read });
    const update = (input: object) => app.as.member.ok('lead.update', { lead_id: lead.id, ...input });
    expect(await update({ city: 'Oslo' })).toMatchObject({
      city: 'Oslo',
      city_source_url: null,
      people_count: 11,
    });
    expect(await update({ city: null, people_count: null })).toMatchObject({
      city: null,
      city_source_url: null,
      people_count: null,
      people_count_source_url: null,
    });
    const other = await buildLead(app.build, { org_id, product_id: pad, ...read });
    await app.as.member.ok('lead.merge', { lead_id: lead.id, other_lead_id: other.id });
    expect(await app.as.viewer.ok('lead.get', { lead_id: lead.id })).toMatchObject(read);
  });
});
