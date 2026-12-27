/** The picture and the recordings of `browser`. Chapter 24 section 10: a reading is on the access log. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/browser';
import { json } from '@superseo/db';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { readLog } from '../../../domain/browser/action-log.ts';
import { isOutOfReach, removeOnRunner } from '../../../domain/browser/door.ts';
import { keepingOf } from '../../../domain/browser/keeping.ts';
import { askBroker } from '../../../domain/browser/protocol.ts';
import {
  findRecording,
  holdsOf,
  type RecordingRow,
  showRecordings,
} from '../../../domain/browser/recordings.ts';
import { findSession, type SessionRow, tellElements } from '../../../domain/browser/records.ts';
import { downloadAddress, type FoundFile, findFile, logReading } from '../../../files/index.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

/** A connected agent's answer is cut at 20,000 characters, and a picture that is cut is none. */
const agentPictureBytes = 13_500;
/** What a tool takes in one image, before Base64. */
const pictureBytes = 3 * 1024 * 1024;

const oneOf = async (ctx: ReadContext, recording: RecordingRow, session: SessionRow) => {
  const [shown] = await showRecordings(ctx, [{ recording, session }]);
  if (shown === undefined) throw new Error('One recording is one line');
  return shown;
};

const titleOf = (session: SessionRow): string =>
  session.goal === '' ? 'The recording of a browser session' : session.goal.slice(0, 120);

/** The one who watches is logged, wherever the film lies and also when only its log is read. */
async function filmOf(ctx: ReadContext, recording: RecordingRow, isKept: boolean) {
  const call = { ...ctx, operation: 'browser.recording_get' };
  const file = isKept ? await findFile(call, recording.id) : null;
  const address = file === null ? null : await downloadAddress(call, file);
  if (address !== null) {
    return {
      link: address.link,
      link_expires_at: address.expires_at,
      content_type: file?.content_type ?? null,
    };
  }
  const read: FoundFile = file ?? {
    source: 'recording',
    id: recording.id,
    name: `recording-${recording.id}`,
    kind: 'recording',
    state: 'preparing',
    content_type: 'application/octet-stream',
    size_bytes: null,
    key: '',
    product_id: null,
    made_by: null,
    expires_at: null,
    created_at: recording.created_at,
  };
  await logReading(call, read);
  return { link: null, link_expires_at: null, content_type: null };
}

async function deletable(ctx: ReadContext, id: string, lock = false) {
  const found = await findRecording(ctx, id, lock);
  if (found.recording.state === 'recording') {
    throw refuse.state(
      'recording',
      'Its session still runs. Stop the session first.',
      'browser.session_close',
    );
  }
  return found;
}

export const recordings = mainPart(contracts, {
  'browser.frame_get': {
    async run(ctx, { session_id }) {
      const session = await findSession(ctx, session_id);
      if (session.state === 'handoff') {
        const taken = await ctx.trx
          .selectFrom('handoffs')
          .select('id')
          .where('org_id', '=', ctx.orgId)
          .where('session_id', '=', session.id)
          .where('state', '=', 'taken')
          .executeTakeFirst();
        if (taken !== undefined) {
          throw refuse.state(
            'a person has the keyboard',
            'No picture is taken while a person is in the session. Ask again after it is handed back.',
            'browser.session_get',
          );
        }
      } else if (session.state !== 'running') {
        throw refuse.state(
          session.state,
          'Only a session that runs has a page. What it did is in its recording.',
          'browser.recording_list',
        );
      }
      const picture = await askBroker(ctx, session.id, 'frame', {
        bytes_most: ctx.caller.kind === 'person_agent' ? agentPictureBytes : pictureBytes,
      });
      ctx.show({ session: session.id });
      return { session_id: session.id, ...picture };
    },
  },

  'browser.recording_list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const productId = input.product_id ?? ctx.productId;
      const { days } = await keepingOf(ctx);
      const endedAfter = new Date(ctx.now.getTime() - (days ?? 0) * 86_400_000);
      const rows = await ctx.trx
        .selectFrom('recordings')
        .innerJoin('browser_sessions as session', (join) =>
          join
            .onRef('session.id', '=', 'recordings.session_id')
            .onRef('session.org_id', '=', 'recordings.org_id'),
        )
        .selectAll('recordings')
        .where('recordings.org_id', '=', ctx.orgId)
        .$if(productId !== null, (query) => query.where('session.product_id', '=', productId))
        .$if(input.account_id !== undefined, (query) =>
          query.where('session.account_id', '=', input.account_id ?? null),
        )
        .$if(input.session_id !== undefined, (query) =>
          query.where('session.id', '=', input.session_id ?? ''),
        )
        .$if(input.only_kept === true, (query) =>
          query
            .where('recordings.state', 'in', ['recording', 'stored'])
            .where((eb) =>
              eb.or([eb('recordings.kept_until', 'is', null), eb('recordings.kept_until', '>', ctx.now)]),
            )
            .$if(days !== null, (kept) =>
              kept.where((eb) =>
                eb.or([eb('recordings.ended_at', 'is', null), eb('recordings.ended_at', '>', endedAfter)]),
              ),
            ),
        )
        .where(isAfter('recordings.started_at', 'recordings.id', readCursor(input.cursor)))
        .orderBy('recordings.started_at', 'desc')
        .orderBy('recordings.id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const shown = rows.slice(0, input.limit);
      const sessions =
        shown.length === 0
          ? []
          : await ctx.trx
              .selectFrom('browser_sessions')
              .selectAll()
              .where('org_id', '=', ctx.orgId)
              .where(
                'id',
                'in',
                shown.map((row) => row.session_id),
              )
              .execute();
      const sessionOf = new Map(sessions.map((session) => [session.id, session]));
      const lines = await showRecordings(
        ctx,
        shown.map((recording) => ({
          recording,
          session: sessionOf.get(recording.session_id) as SessionRow,
        })),
      );
      const lineOf = new Map(lines.map((line) => [line.id, line]));
      return toPage(
        rows,
        input.limit,
        (row) => [row.started_at, row.id],
        (row) => lineOf.get(row.id) as (typeof lines)[number],
      );
    },
  },

  'browser.recording_get': {
    leaves_log: true,
    async run(ctx, { recording_id }) {
      const { recording, session } = await findRecording(ctx, recording_id);
      const line = await oneOf(ctx, recording, session);
      const { logIsKept } = await keepingOf(ctx);
      const { actions, gaps } = readLog(logIsKept(recording) ? recording : undefined);
      tellElements(ctx, session, actions);
      ctx.show({ session: session.id });
      return {
        ...line,
        actions: actions.map(({ element: _element, once: _once, ...action }) => action),
        gaps,
        holds: await holdsOf(ctx, session.id),
        frames: actions.flatMap(({ n, at, frame }) =>
          frame === null
            ? []
            : [
                {
                  frame,
                  n,
                  at,
                  offset_ms: Math.max(0, new Date(at).getTime() - recording.started_at.getTime()),
                },
              ],
        ),
        ...(await filmOf(ctx, recording, line.is_kept)),
      };
    },
  },

  'browser.recording_delete': {
    async would(ctx, { recording_id }) {
      const { recording, session } = await deletable(ctx, recording_id);
      const what = `the recording of "${titleOf(session)}"`;
      if (recording.state === 'deleted') return { what: `Nothing: ${what} is deleted already.` };
      if (await isOutOfReach(ctx, recording.runner_id)) {
        return {
          what: `Deletes the action log of ${what} here. Its film is on a runner that was revoked, which nothing reaches any more: delete it on that machine by hand. It cannot be brought back.`,
        };
      }
      const where = recording.place === 'cloud' ? '' : ' on its runner';
      return { what: `Deletes ${what}${where}, with its action log. It cannot be brought back.` };
    },
    async run(ctx, { recording_id }) {
      const { recording, session } = await deletable(ctx, recording_id, true);
      ctx.show({ session: session.id });
      if (recording.state === 'deleted') {
        ctx.unchanged();
        return { ...(await oneOf(ctx, recording, session)), on_runner: null };
      }
      const deleted = await ctx.trx
        .updateTable('recordings')
        .set({
          state: 'deleted',
          file_key: null,
          action_log: json([]),
          deleted_at: ctx.now,
          deleted_by: ctx.who.membership_id,
          deleted_via_login_id: ctx.who.login_id,
        })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', recording.id)
        .returningAll()
        .executeTakeFirstOrThrow();
      ctx.record({
        kind: 'recording',
        id: recording.id,
        name: titleOf(session),
        product_id: session.product_id,
      });
      const shown = await oneOf(ctx, deleted, session);
      // Last, because it cannot be undone. When it fails, the row stays and the deletion is asked for again.
      if (recording.place === 'cloud' && recording.file_key !== null) {
        await ctx.files.remove(recording.file_key);
      }
      const on_runner = await removeOnRunner(ctx, recording.runner_id, {
        kind: 'recording_delete',
        recording_id: recording.id,
      });
      return { ...shown, on_runner };
    },
  },
});
