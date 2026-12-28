/** The platform's layers as a release ships them, and layers of the organization as somebody saved them. */
import { loadDefinitions } from '@superseo/agents/load';
import { agentSeed } from '@superseo/agents/seed';
import { codonic, type TestApp } from '@superseo/api/testing';
import type { ObservabilityLevel } from '@superseo/api-contract/manifest/guardrails';
import type { MainInput } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import { buildInstruction, buildInstructionVersion } from '@superseo/testing/builders/knowledge_agents';
import { stored } from '../run/world.ts';

const org_id = codonic.id;

export async function seedLayers(app: TestApp): Promise<void> {
  const seed = agentSeed(await loadDefinitions());
  await app.owner.transaction({ kind: 'job', app: 'admin' }, seed);
}

export const setLevel = (app: TestApp, level_ceiling: ObservabilityLevel) =>
  app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
    trx
      .updateTable('org_settings')
      .set({ level_ceiling, level_ceiling_overrides: json({}) })
      .where('org_id', '=', org_id)
      .execute(),
  );

export type Save = MainInput<'instruction.save'>;
export const add = (...texts: string[]): Save['items'] => texts.map((text) => ({ do: 'add' as const, text }));

/** Makes a version current, as `instruction.activate` leaves it. */
export async function makeCurrent(app: TestApp, versionId: string, at = app.clock.now()): Promise<void> {
  await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    const { instruction_id } = await trx
      .selectFrom('instruction_versions')
      .select('instruction_id')
      .where('id', '=', versionId)
      .executeTakeFirstOrThrow();
    await trx
      .updateTable('instruction_versions')
      .set({ state: 'superseded' })
      .where('instruction_id', '=', instruction_id)
      .where('state', '=', 'current')
      .execute();
    await trx
      .updateTable('instruction_versions')
      .set({ state: 'current', made_current_at: at })
      .where('id', '=', versionId)
      .execute();
    await trx
      .updateTable('instructions')
      .set({ current_version_id: versionId })
      .where('id', '=', instruction_id)
      .execute();
  });
}

/** A layer of the organization with rules in force. */
export async function layerOf(
  app: TestApp,
  whose: Parameters<typeof buildInstruction>[1],
  rules: readonly (string | { id: string; text: string; [key: string]: unknown })[],
  values: Partial<Parameters<typeof buildInstructionVersion>[1]> = {},
) {
  const layer = await buildInstruction(app.build, { org_id, ...whose });
  const version = await buildInstructionVersion(app.build, {
    org_id,
    instruction_id: layer.id,
    version: 1,
    items: stored(
      rules.map((rule, at) =>
        typeof rule === 'string' ? { id: `rule-${at + 1}`, version: 1, text: rule } : rule,
      ),
    ),
    ...values,
  });
  await makeCurrent(app, version.id);
  return { layer, version };
}
